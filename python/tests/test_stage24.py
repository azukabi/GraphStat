"""0.24 analyses, checked against SciPy, closed forms or simulated truths (all data invented)."""
import os
import sys

import numpy as np
import pytest
from scipy import optimize, stats

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from graphstat import run  # noqa: E402
from graphstat import elisa  # noqa: E402


def long_table(rows):
    names = ["Plate", "Well", "Type", "Sample", "Group", "Concentration", "Dilution", "Reading"]
    out = []
    for j, n in enumerate(names):
        vals = [r[j] for r in rows]
        if any(isinstance(v, str) for v in vals):
            out.append({"title": n, "values": [None] * len(vals), "text": [None if v is None else str(v) for v in vals]})
        else:
            out.append({"title": n, "values": vals})
    return {"columns": out}


TRUE = [0.08, 1.3, 120.0, 2.6]  # A, B, C, D


def plate(seed=3, blank=0.05, plate_name="1", groups=(("Control", 60), ("Treated", 180)), noise=0.01):
    rng = np.random.default_rng(seed)
    rows = []
    for c in [1000, 500, 250, 125, 62.5, 31.25, 15.625]:
        for r in range(2):
            rows.append([plate_name, "", "Standard", None, None, c, None, float(elisa._f4(np.array([c]), TRUE)[0] + blank + rng.normal(0, noise))])
    for r in range(2):
        rows.append([plate_name, "", "Blank", None, None, None, None, blank + rng.normal(0, noise / 3)])
    truth = {}
    for g, mu in groups:
        for k in range(5):
            conc = mu * np.exp(rng.normal(0, 0.2))
            name = f"{g[0]}{k + 1}-{plate_name}"
            truth[name] = conc
            for r in range(2):
                rows.append([plate_name, "", "Sample", name, g, None, 2, float(elisa._f4(np.array([conc / 2]), TRUE)[0] + blank + rng.normal(0, noise))])
    return rows, truth


def test_4pl_matches_scipy_curve_fit():
    rows, _ = plate()
    res = run("elisa", long_table(rows), {"model": "4pl"})
    p = res["values"]["params"]["1"]
    # Same model fitted with SciPy on the blank-subtracted standards.
    blank = np.mean([r[7] for r in rows if r[2] == "Blank"])
    x = np.array([r[5] for r in rows if r[2] == "Standard"])
    y = np.array([r[7] for r in rows if r[2] == "Standard"]) - blank
    f = lambda x, a, b, c, d: d + (a - d) / (1 + (x / c) ** b)  # noqa: E731
    ref, _ = optimize.curve_fit(f, x, y, p0=[0.1, 1, 100, 2.5], maxfev=20000)
    assert np.allclose(p, ref, rtol=1e-4)
    assert abs(p[2] - TRUE[2]) / TRUE[2] < 0.05


def test_unknowns_found_and_multiplied_by_dilution():
    rows, truth = plate(noise=0.002)
    res = run("elisa", long_table(rows), {"model": "4pl"})
    for s in res["values"]["samples"]:
        assert s["conc"] == pytest.approx(truth[s["name"]], rel=0.05)
        assert s["lo"] < s["conc"] < s["hi"]
        assert s["onCurve"] * 2 == pytest.approx(s["conc"])


def test_back_calculated_standards_recover():
    rows, _ = plate(noise=0.002)
    res = run("elisa", long_table(rows), {"model": "5pl", "weighting": "y2"})
    for s in res["values"]["standards"]:
        assert s["recovery"] == pytest.approx(100, abs=5)


def test_out_of_range_samples_are_flagged_not_guessed():
    rows, _ = plate()
    rows.append(["1", "", "Sample", "Too high", "Extra", None, 1, 2.9])
    rows.append(["1", "", "Sample", "Too low", "Extra", None, 1, 0.06])
    res = run("elisa", long_table(rows), {"model": "4pl"})
    by = {s["name"]: s for s in res["values"]["samples"]}
    assert by["Too high"]["conc"] is None and by["Too high"]["note"]
    assert by["Too low"]["conc"] is None and by["Too low"]["note"] == "Below the lowest standard"


def test_group_comparison_matches_welch():
    rows, _ = plate()
    res = run("elisa", long_table(rows), {"model": "4pl"})
    g = {x["name"]: x["values"] for x in res["values"]["groups"]}
    ref = stats.ttest_ind(g["Treated"], g["Control"], equal_var=False)
    assert res["values"]["test"]["p"] == pytest.approx(ref.pvalue)
    assert res["values"]["table"]["kind"] == "column"


def test_three_groups_anova():
    rows, _ = plate(groups=(("A", 50), ("B", 100), ("C", 200)))
    res = run("elisa", long_table(rows), {"model": "4pl"})
    g = [x["values"] for x in res["values"]["groups"]]
    assert res["values"]["test"]["p"] == pytest.approx(stats.f_oneway(*g).pvalue)


def test_several_plates_get_their_own_curve():
    r1, _ = plate(seed=1, plate_name="1", blank=0.05)
    r2, _ = plate(seed=2, plate_name="2", blank=0.12)
    res = run("elisa", long_table(r1 + r2), {"model": "4pl"})
    v = res["values"]
    assert v["perPlate"] and set(v["params"]) == {"1", "2"}
    assert v["blanks"]["2"] == pytest.approx(0.12, abs=0.01)
    assert len(v["samples"]) == 20


def test_linear_and_loglog_models_run():
    rng = np.random.default_rng(5)
    rows = []
    for c in [0, 10, 20, 40, 80, 160]:
        for _ in range(2):
            rows.append(["1", "", "Standard", None, None, c, None, 0.01 * c + 0.1 + rng.normal(0, 0.005)])
    rows.append(["1", "", "Sample", "S1", "G", None, 1, 0.01 * 50 + 0.1])
    lin = run("elisa", long_table(rows), {"model": "linear", "blank": False})
    assert lin["values"]["samples"][0]["conc"] == pytest.approx(50, rel=0.03)
    ll = run("elisa", long_table(rows), {"model": "loglog", "blank": False})
    assert ll["values"]["samples"][0]["conc"] is not None


def test_needs_type_and_reading_columns():
    with pytest.raises(ValueError):
        run("elisa", {"columns": [{"title": "Reading", "values": [1.0]}]}, {})
