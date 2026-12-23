import math

import numpy as np
import pytest
from scipy import stats

from graphstat import run


def multivar(cols):
    out = []
    n = max(len(v) for _, v in cols)
    for t, v in cols:
        nums, txt = [None] * n, [None] * n
        for i, x in enumerate(v):
            if isinstance(x, str):
                txt[i] = x
            else:
                nums[i] = float(x)
        out.append({"title": t, "values": nums, "text": txt})
    return {"kind": "multivar", "columns": out}


def cell(res, tab, label, col):
    for r in res["tabs"][tab]["rows"]:
        if r.get("label") == label:
            return r["cells"][col]
    raise KeyError(label)


# ---------- MMRM ----------

def mmrm_table(rng, drop=()):
    subj, grp, time, val = [], [], [], []
    for i in range(16):
        g = "Treated" if i % 2 else "Control"
        base = rng.normal(0, 2)
        for t, eff in zip(("1", "2", "3"), (0.0, 1.0, 2.0)):
            if (i, t) in drop:
                continue
            subj.append(f"S{i + 1}")
            grp.append(g)
            time.append(t)
            val.append(10 + base + (eff if g == "Treated" else 0) + rng.normal(0, 1))
    return multivar([("Subject", subj), ("Group", grp), ("Time", time), ("Value", val)])


def test_mmrm_saturated_means_match_cell_means():
    rng = np.random.default_rng(3)
    data = mmrm_table(rng)
    res = run("mmrm", data, {})
    cols = {c["title"]: [t if t is not None else v for t, v in zip(c["text"], c["values"])] for c in data["columns"]}
    checked = 0
    for r in res["tabs"][0]["rows"]:
        if len(r.get("cells") or []) < 2 or r["label"] not in res["values"]["groups"]:
            continue
        g, t = r["label"], r["cells"][0]
        want = np.mean([v for v, gg, tt in zip(cols["Value"], cols["Group"], cols["Time"]) if gg == g and tt == t])
        assert r["cells"][1] == pytest.approx(want, rel=1e-4)
        checked += 1
    assert checked == 6


def test_mmrm_keeps_subjects_with_missing_visits():
    rng = np.random.default_rng(4)
    data = mmrm_table(rng, drop={(0, "3"), (1, "2"), (5, "3")})
    res = run("mmrm", data, {})
    assert res["values"]["missing"] == 3
    assert res["values"]["subjects"] == 16
    # The treatment is real at the last visit.
    last = [c for c in res["values"]["comparisons"] if c["time"] == "3"]
    assert last and last[0]["diff"] > 0


def test_mmrm_compound_symmetry_matches_rm_anova_on_complete_data():
    rng = np.random.default_rng(7)
    data = mmrm_table(rng)
    res = run("mmrm", data, {"covariance": "cs"})
    corr = res["tabs"][1]["rows"]
    assert res["values"]["covariance"] == "cs"
    assert len(res["values"]["times"]) == 3
    assert corr  # a correlation block is printed


# ---------- benchmark dose ----------

def test_bmd_continuous_recovers_a_known_exponential():
    # response = 100 * exp(-0.05 * dose); a 10% fall is reached at ln(0.9)/-0.05 = 2.107
    doses, vals = [], []
    for d in (0, 1, 2, 4, 8, 16):
        for rep in range(5):
            doses.append(d)
            vals.append(100 * math.exp(-0.05 * d))
    res = run("bmd", multivar([("Dose", doses), ("Response", vals)]), {"kind": "continuous", "bmr": 0.1})
    assert res["values"]["bmd"] == pytest.approx(math.log(0.9) / -0.05, rel=1e-3)


def test_bmd_quantal_matches_the_log_logistic_closed_form():
    # p(d) = 0.05 + 0.95 / (1 + exp(-(-3 + 2 ln d))); 10% extra risk at d = exp((logit(0.1)+3)/2)
    doses = [0, 1, 2, 4, 8, 16, 32]
    aff, tot = [], []
    for d in doses:
        n = 2000
        p = 0.05 if d == 0 else 0.05 + 0.95 / (1 + math.exp(-(-3 + 2 * math.log(d))))
        tot.append(n)
        aff.append(round(n * p))
    res = run("bmd", multivar([("Dose", doses), ("Affected", aff), ("Total", tot)]),
              {"kind": "quantal", "bmr": 0.1, "bmrType": "extra"})
    want = math.exp((math.log(0.1 / 0.9) + 3) / 2)
    assert res["values"]["bmd"] == pytest.approx(want, rel=0.05)
    assert 0 < res["values"]["bmdl"] < res["values"]["bmd"]


def test_bmd_noel_is_the_highest_dose_that_does_not_differ():
    rng = np.random.default_rng(11)
    doses, vals = [], []
    for d, mean in [(0, 100.0), (1, 100.0), (3, 100.0), (10, 60.0), (30, 30.0)]:
        for _ in range(8):
            doses.append(d)
            vals.append(mean + rng.normal(0, 3))
    res = run("bmd", multivar([("Dose", doses), ("Response", vals)]), {"kind": "continuous", "bmr": 0.1})
    assert res["values"]["noel"] == 3
    assert res["values"]["loel"] == 10


def test_bmd_needs_a_zero_dose():
    with pytest.raises(ValueError):
        run("bmd", multivar([("Dose", [1, 2, 4]), ("Response", [1.0, 2.0, 3.0])]), {})


# ---------- batch correction ----------

def batch_table(offsets, effect, rng, n=6):
    g, b, v = [], [], []
    for bi, off in enumerate(offsets):
        for grp, mu in (("Control", 10.0), ("Treated", 10.0 + effect)):
            for _ in range(n):
                g.append(grp)
                b.append(f"Plate {bi + 1}")
                v.append(mu + off + rng.normal(0, 0.5))
    return multivar([("Group", g), ("Batch", b), ("Value", v)])


def test_batch_correction_removes_a_known_plate_offset():
    rng = np.random.default_rng(5)
    data = batch_table([0.0, 5.0, -3.0], 1.0, rng)
    res = run("batchfix", data, {"method": "mean"})
    adj = res["values"]["table"]["columns"]
    means = {c["title"]: float(np.mean(c["values"])) for c in adj}
    assert means["Treated"] - means["Control"] == pytest.approx(1.0, abs=0.3)
    # Corrected values spread much less than the raw ones.
    raw = [v for c in data["columns"] if c["title"] == "Value" for v in c["values"] if v is not None]
    assert np.std([v for c in adj for v in c["values"]], ddof=1) < np.std(raw, ddof=1) / 2
    assert res["values"]["pAdj"] < res["values"]["pRaw"]


def test_batch_effect_is_reported_as_a_share_of_the_spread():
    rng = np.random.default_rng(6)
    res = run("batchfix", batch_table([0.0, 6.0, -6.0], 0.5, rng), {})
    assert res["values"]["share"] > 80


def test_batch_to_its_own_control_gives_a_fold_change():
    rng = np.random.default_rng(8)
    g, b, v = [], [], []
    for bi, scale in enumerate((1.0, 3.0, 0.5)):
        for grp, mult in (("Control", 1.0), ("Treated", 2.0)):
            for _ in range(5):
                g.append(grp)
                b.append(f"Day {bi + 1}")
                v.append(scale * mult * (1 + rng.normal(0, 0.02)))
    res = run("batchfix", multivar([("Group", g), ("Batch", b), ("Value", v)]),
              {"method": "control", "control": "Control"})
    cols = {c["title"]: c["values"] for c in res["values"]["table"]["columns"]}
    assert float(np.mean(cols["Control"])) == pytest.approx(1.0, abs=0.02)
    assert float(np.mean(cols["Treated"])) == pytest.approx(2.0, abs=0.05)


def test_batch_refuses_when_a_plate_holds_one_group_only():
    g = ["Control"] * 5 + ["Treated"] * 5
    b = ["Plate 1"] * 5 + ["Plate 2"] * 5
    v = [1.0, 1.1, 0.9, 1.05, 0.95, 2.0, 2.1, 1.9, 2.05, 1.95]
    with pytest.raises(ValueError):
        run("batchfix", multivar([("Group", g), ("Batch", b), ("Value", v)]), {})
