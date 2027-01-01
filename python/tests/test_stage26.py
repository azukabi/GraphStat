"""0.26 lab assays: drug combinations, colony formation and wound healing.

Every value here is invented, and the expected numbers are worked out by hand in the test.
"""
import math

import numpy as np
import pytest

from graphstat.assays2 import run_clonogenic, run_combo, run_scratch


def table(cols):
    out = []
    n = max(len(v) for _, v in cols)
    for t, v in cols:
        nums = [None] * n
        txt = [None] * n
        for i, x in enumerate(v):
            if isinstance(x, str):
                txt[i] = x
            else:
                nums[i] = float(x)
        out.append({"title": t, "values": nums, "text": txt})
    return {"columns": out}


def combo_table(extra, noise=0.0, seed=1):
    """Readings of a 5 × 5 block of two drugs, with `extra` fraction of effect above Bliss."""
    rng = np.random.default_rng(seed)
    doses = [0, 0.3, 1, 3, 10]
    rows = []
    for a in doses:
        for b in doses:
            ea = a / (a + 2.0)
            eb = b / (b + 3.0)
            e = ea + eb - ea * eb + (extra * min(ea, eb) if a and b else 0.0)
            rows.append((a, b, 100 * (1 - e) + rng.normal(0, noise)))
    return table([("Drug A", [r[0] for r in rows]), ("Drug B", [r[1] for r in rows]), ("Reading", [r[2] for r in rows])])


def loewe_table():
    """Readings where the two drugs are Loewe-additive: with E = a/(a+2) and b/(b+3) alone,
    a/Dx(A) + b/Dx(B) = 1 works out to E = s / (1 + s) with s = a/2 + b/3."""
    doses = [0, 0.3, 1, 3, 10]
    rows = []
    for a in doses:
        for b in doses:
            s = a / 2.0 + b / 3.0
            rows.append((a, b, 100 * (1 - s / (1 + s))))
    return table([("Drug A", [r[0] for r in rows]), ("Drug B", [r[1] for r in rows]), ("Reading", [r[2] for r in rows])])


def test_combo_additive_scores_zero():
    v = run_combo(combo_table(0.0), {})["values"]
    assert abs(v["bliss"]) < 0.5
    assert v["verdict"] == "Close to additive"
    # Bliss-additive drugs with hyperbolic curves are synergistic by Loewe: the two references
    # really do disagree, so the combination index is well below 1 here.
    assert v["ci"] < 0.9


def test_combo_loewe_additive_gives_index_one():
    v = run_combo(loewe_table(), {})["values"]
    assert v["ci"] == pytest.approx(1.0, abs=0.08)


def test_combo_finds_synergy():
    v = run_combo(combo_table(0.6), {})["values"]
    assert v["bliss"] > 10
    assert v["verdict"] == "Synergy"
    assert v["ci"] < 0.9
    assert v["zip"] > 5
    # The strongest synergy is where both drugs bite.
    assert v["best"]["a"] >= 3 and v["best"]["b"] >= 3


def test_combo_finds_antagonism():
    v = run_combo(combo_table(-0.5), {})["values"]
    assert v["bliss"] < -10
    assert v["verdict"] == "Antagonism"
    assert v["ci"] > 1.1


def test_combo_needs_both_drugs():
    with pytest.raises(ValueError):
        run_combo(table([("Drug A", [0, 1, 3]), ("Drug B", [0, 0, 0]), ("Reading", [100, 70, 40])]), {})


def clono_table(factors, alpha=0.3, beta=0.03, pe=0.4, seeded=1000):
    rows = []
    for g, f in factors.items():
        for rep in ("E1", "E2"):
            for d in (0, 2, 4, 6, 8):
                sf = math.exp(-(alpha * f * d + beta * f * f * d * d))
                rows.append((g, rep, d, seeded, round(seeded * pe * sf)))
    return table([("Group", [r[0] for r in rows]), ("Experiment", [r[1] for r in rows]), ("Dose", [r[2] for r in rows]),
                  ("Seeded", [r[3] for r in rows]), ("Colonies", [r[4] for r in rows])])


def test_clonogenic_recovers_alpha_beta():
    v = run_clonogenic(clono_table({"Control": 1.0}), {})["values"]
    f = v["fits"]["Control"]
    assert f["alpha"] == pytest.approx(0.3, abs=0.02)
    assert f["beta"] == pytest.approx(0.03, abs=0.005)
    # SF at 2 Gy = exp(-(0.3*2 + 0.03*4)) = 0.4868
    assert f["sf2"] == pytest.approx(math.exp(-(0.3 * 2 + 0.03 * 4)), rel=0.05)
    # The dose leaving 10%: 0.03 D² + 0.3 D = ln 10 → D = 5.70
    assert f["d10"] == pytest.approx((-0.3 + math.sqrt(0.09 + 4 * 0.03 * math.log(10))) / (2 * 0.03), rel=0.05)


def test_clonogenic_compares_two_groups():
    out = run_clonogenic(clono_table({"Control": 1.0, "Sensitised": 1.6}), {})
    labels = [r["label"] for r in out["tabs"][0]["rows"]]
    assert "Do the groups share one curve?" in labels
    p = next(r["cells"][0] for r in out["tabs"][0]["rows"] if r["label"] == "P value")
    assert p < 0.05
    reading = next(r["cells"][0] for r in out["tabs"][0]["rows"] if r["label"] == "Reading")
    assert reading == "The curves differ"
    dmf = next(r["cells"][0] for r in out["tabs"][0]["rows"] if r["label"].startswith("Dose modifying factor"))
    assert dmf > 1.2


def test_clonogenic_needs_an_untreated_plate():
    t = table([("Group", ["A", "A"]), ("Dose", [2, 4]), ("Seeded", [500, 500]), ("Colonies", [100, 40])])
    with pytest.raises(ValueError):
        run_clonogenic(t, {})


def scratch_table(rates, noise=0.0, seed=3):
    rng = np.random.default_rng(seed)
    rows = []
    for g, rate in rates.items():
        for w in range(1, 5):
            for t in (0, 6, 12, 24):
                closed = min(100.0, rate * t) + (rng.normal(0, noise) if t else 0)
                rows.append((f"{g} {w}", g, t, 1000 * (1 - closed / 100)))
    return table([("Well", [r[0] for r in rows]), ("Group", [r[1] for r in rows]), ("Time", [r[2] for r in rows]), ("Area", [r[3] for r in rows])])


def test_scratch_rate_and_half_time():
    out = run_scratch(scratch_table({"Control": 3.0}), {})
    w = out["values"]["wells"][0]
    assert w["rate"] == pytest.approx(3.0, rel=1e-6)
    # Half closed at 50 / 3 = 16.67 h, read between the 12 h and 24 h readings.
    assert w["t50"] == pytest.approx(50.0 / 3.0, rel=1e-6)
    assert w["final"] == pytest.approx(72.0, rel=1e-6)


def test_scratch_compares_groups():
    out = run_scratch(scratch_table({"Control": 3.0, "Treated": 1.5}, noise=0.8), {})
    t = out["values"]["test"]
    assert t["p"] < 0.001
    assert t["names"] == ["Control", "Treated"]
    assert out["tabs"][0]["chart"]["refY"] == 50


def test_scratch_needs_a_wound_at_time_zero():
    t = table([("Well", ["W1", "W1"]), ("Time", [0, 6]), ("Area", [0, 0])])
    with pytest.raises(ValueError):
        run_scratch(t, {})
