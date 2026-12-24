import math

import numpy as np
import pytest

from graphstat.hierarchy import run_hiercurve


DOSES = [1e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-4]


def table(sub, dose, resp, group=None):
    cols = [
        {"title": "Subject", "values": [], "text": [str(s) for s in sub]},
        {"title": "Dose", "values": [float(d) for d in dose]},
        {"title": "Response", "values": [float(r) for r in resp]},
    ]
    if group:
        cols.append({"title": "Group", "values": [], "text": [str(g) for g in group]})
    return {"columns": cols}


def plate(seed=5, n=8, ec50=3e-7, spread=0.3, noise=4.0, shift=None):
    rng = np.random.default_rng(seed)
    sub, dose, resp, grp = [], [], [], []
    for i in range(n):
        g = "Treated" if (shift is not None and i % 2) else "Control"
        centre = math.log10(ec50) + (math.log10(shift) if g == "Treated" else 0.0)
        le = centre + rng.normal(0, spread)
        top = 100 + rng.normal(0, 5)
        hill = 1.0 + rng.normal(0, 0.1)
        for d in DOSES:
            x = math.log10(d)
            y = top / (1 + 10 ** ((le - x) * hill)) + rng.normal(0, noise)
            sub.append(f"Well {i + 1}"); dose.append(d); resp.append(y); grp.append(g)
    return table(sub, dose, resp, grp if shift is not None else None)


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_the_population_ec50_is_near_the_truth():
    res = run_hiercurve(plate(), {})
    t = tab(res, "Population curve")
    ec = val(t, "EC50 (or IC50)")
    assert 1.5e-7 < ec < 6e-7
    ci = val(t, "95% confidence interval")
    assert ci["low"] < ec < ci["high"]


def test_every_subject_keeps_its_own_curve():
    res = run_hiercurve(plate(), {})
    t = tab(res, "Each subject")
    names = [r["label"] for r in t["rows"] if r["label"].startswith("Well")]
    assert len(names) == 8
    assert len({r["cells"][2] for r in t["rows"] if r["label"].startswith("Well")}) == 8


def test_the_pulled_estimates_sit_between_their_own_and_the_middle():
    res = run_hiercurve(plate(), {})
    mid = val(tab(res, "Population curve"), "EC50 (or IC50)")
    for r in tab(res, "Each subject")["rows"]:
        if not r["label"].startswith("Well"):
            continue
        own, pulled = r["cells"][1], r["cells"][2]
        assert min(own, mid) - 1e-12 <= pulled <= max(own, mid) + 1e-12
        assert 0 <= r["cells"][3] <= 100


def test_a_noisy_plate_is_pulled_harder_than_a_clean_one():
    clean = run_hiercurve(plate(seed=2, noise=1.0), {})
    noisy = run_hiercurve(plate(seed=2, noise=20.0), {})
    pull = lambda res: np.mean([r["cells"][3] for r in tab(res, "Each subject")["rows"] if r["label"].startswith("Well")])
    assert pull(noisy) > pull(clean)


def test_the_spread_between_subjects_is_reported_as_a_fold():
    wide = run_hiercurve(plate(seed=8, spread=0.6), {})
    narrow = run_hiercurve(plate(seed=8, spread=0.05), {})
    assert val(tab(wide, "Population curve"), "Spread between subjects (fold)") > val(tab(narrow, "Population curve"), "Spread between subjects (fold)")
    assert wide["values"]["foldSpread"] > 1


def test_the_chart_draws_the_population_and_each_subject():
    res = run_hiercurve(plate(), {})
    ch = tab(res, "Each subject")["chart"]
    assert ch["curves"][0]["title"] == "Population"
    assert len(ch["curves"]) == 9
    assert len(ch["points"]) == 8


def test_two_groups_of_subjects_are_compared():
    res = run_hiercurve(plate(seed=4, n=12, shift=10.0), {})
    t = tab(res, "By group")
    assert [r["label"] for r in t["rows"][:2]] == ["Control", "Treated"]
    assert val(t, "Fold difference in EC50") < 0.5
    assert val(t, "P value") < 0.05


def test_a_subject_that_cannot_be_fitted_is_named_and_left_out():
    d = plate()
    flat = [("Dud", x, 50.0) for x in DOSES]
    d["columns"][0]["text"] += [f[0] for f in flat]
    d["columns"][1]["values"] += [f[1] for f in flat]
    d["columns"][2]["values"] += [f[2] for f in flat]
    res = run_hiercurve(d, {})
    assert res["values"]["subjects"] == 8
    assert res["values"]["left_out"] == 1
    assert "Dud" in val(tab(res, "Population curve"), "Subjects left out")


def test_doses_can_be_given_already_logged():
    d = plate()
    d["columns"][1]["values"] = [math.log10(v) for v in d["columns"][1]["values"]]
    res = run_hiercurve(d, {"logDose": True})
    assert -7 < res["values"]["logec50"] < -6


def test_two_subjects_are_too_few():
    d = plate(n=2)
    with pytest.raises(ValueError, match="at least three subjects"):
        run_hiercurve(d, {})
