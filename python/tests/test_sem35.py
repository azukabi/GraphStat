import numpy as np
import pytest

from graphstat.sem import fit_indices, latent_cov, run_sem, srmr, topological


def make(n=400, seed=7, path=0.6, cross=0.0, shared=0.0, names=("Skill", "Score")):
    rng = np.random.default_rng(seed)
    f1 = rng.normal(0, 1, n)
    f2 = path * f1 + rng.normal(0, np.sqrt(max(1 - path * path, 0.01)), n)
    extra = rng.normal(0, 1, n)
    cols = {}
    for i in range(3):
        cols[f"{names[0]} {i + 1}"] = 0.8 * f1 + (cross * f2 if i == 0 else 0) + (shared * extra if i == 0 else 0) + rng.normal(0, 0.6, n)
    for i in range(3):
        cols[f"{names[1]} {i + 1}"] = 0.75 * f2 + (shared * extra if i == 0 else 0) + rng.normal(0, 0.65, n)
    return {"columns": [{"title": k, "values": [float(x) for x in v]} for k, v in cols.items()]}


def params(paths=("1>2",), names=("Skill", "Exam")):
    out = {"itemFactor": {}, "factorNames": {"1": names[0], "2": names[1]}, "paths": list(paths)}
    for i in range(3):
        out["itemFactor"][f"Skill {i + 1}"] = 1
        out["itemFactor"][f"Score {i + 1}"] = 2
    return out


def tab(res, part):
    return next(t for t in res["tabs"] if part in t["title"])


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_the_loadings_come_back_standardised_and_strong():
    t = tab(run_sem(make(), params()), "What each measure")
    for i in range(3):
        assert 0.6 < val(t, f"Skill {i + 1}  \u2190  Skill", 3) < 0.95
        assert val(t, f"Skill {i + 1}  \u2190  Skill", 2) < 0.001


def test_it_finds_the_path_between_the_factors():
    t = tab(run_sem(make(path=0.6), params()), "act on one another")
    assert 0.45 < val(t, "Skill  \u2192  Exam", 3) < 0.7
    assert val(t, "Skill  \u2192  Exam", 2) < 0.001
    assert 0.2 < val(t, "Share of Exam accounted for") < 0.5


def test_a_weak_path_is_not_claimed():
    t = tab(run_sem(make(path=0.03, seed=11), params()), "act on one another")
    assert abs(val(t, "Skill  \u2192  Exam", 3)) < 0.25
    assert val(t, "Skill  \u2192  Exam", 2) > 0.05


def test_a_model_that_is_right_fits():
    t = tab(run_sem(make(), params()), "Does the model fit")
    assert val(t, "CFI") > 0.95
    assert val(t, "RMSEA") < 0.06
    assert val(t, "SRMR") < 0.08
    assert val(t, "Verdict").startswith("The model fits well")


def test_the_degrees_of_freedom_are_counted_right():
    t = tab(run_sem(make(), params()), "Does the model fit")
    # six measures: 21 moments, less 6 loadings, 1 path and 6 leftover variances.
    assert val(t, "Chi-square", 1) == 8
    assert val(t, "Numbers estimated") == 13


def test_two_measures_that_share_something_extra_show_up_as_misfit():
    bad = run_sem(make(shared=0.9, seed=5), params())
    good = run_sem(make(shared=0.0, seed=5), params())
    assert val(tab(bad, "Does the model fit"), "SRMR") > val(tab(good, "Does the model fit"), "SRMR")
    worst = tab(bad, "misfits")["rows"][0]["label"]
    assert worst == "Score 1 and Skill 1"


def test_two_factors_with_no_arrow_are_simply_correlated():
    res = run_sem(make(path=0.6), params(paths=()))
    t = tab(res, "act on one another")
    assert 0.4 < val(t, "Skill with Exam") < 0.85


def test_the_reliability_of_each_factor_is_reported():
    t = tab(run_sem(make(), params()), "reliable")
    assert val(t, "Skill", 0) == 3
    assert 0.7 < val(t, "Skill", 1) < 0.95
    assert 0.4 < val(t, "Skill", 2) < 0.9


def test_the_worst_pairs_are_listed_where_it_misfits():
    t = tab(run_sem(make(shared=0.9, seed=5), params()), "misfits")
    first = t["rows"][0]
    assert abs(first["cells"][0]) >= abs(t["rows"][1]["cells"][0])
    assert "agree" in first["cells"][1]


def test_the_picture_has_a_box_for_every_factor_and_measure():
    chart = tab(run_sem(make(), params()), "What each measure")["chart"]
    assert chart["kind"] == "path"
    assert len(chart["nodes"]) == 8
    assert len(chart["edges"]) == 7


def test_factors_in_a_circle_are_refused():
    with pytest.raises(ValueError, match="circle"):
        run_sem(make(), params(paths=("1>2", "2>1")))


def test_too_few_measures_are_refused():
    d = make()
    d["columns"] = d["columns"][:2]
    with pytest.raises(ValueError, match="at least three measures"):
        run_sem(d, {"itemFactor": {"Skill 1": 1, "Skill 2": 1}})


def test_too_few_rows_are_refused():
    with pytest.raises(ValueError, match="about ten rows per measure"):
        run_sem(make(n=20), params())


def test_a_column_that_is_a_copy_of_another_is_refused():
    d = make()
    d["columns"][1]["values"] = list(d["columns"][0]["values"])
    d["columns"].append({"title": "Score 4", "values": list(d["columns"][3]["values"])})
    p = params()
    p["itemFactor"]["Score 4"] = 2
    with pytest.raises(ValueError, match="move together too exactly|copy"):
        run_sem(d, p)


def test_the_factors_are_ordered_so_predictors_come_first():
    assert topological(3, [(2, 1), (1, 0)]) == [2, 1, 0]
    with pytest.raises(ValueError, match="circle"):
        topological(2, [(0, 1), (1, 0)])


def test_every_factor_keeps_a_variance_of_one():
    C, psi, _ = latent_cov(3, [(0, 1), (1, 2)], np.array([0.5, 0.4]), np.zeros(0), [0, 1, 2], [0])
    assert np.allclose(np.diag(C), 1.0, atol=1e-9)
    assert 0 < psi[1] < 1


def test_the_fit_indices_follow_their_definitions():
    S = np.array([[1.0, 0.5], [0.5, 1.0]])
    fi = fit_indices(0.0, 200, 2, 3, S)
    assert fi["df"] == 0
    fi2 = fit_indices(0.05, 200, 6, 13, S)
    assert fi2["df"] == 8
    assert fi2["chi2"] == pytest.approx(0.05 * 199)


def test_srmr_is_zero_when_the_model_reproduces_the_data():
    S = np.array([[2.0, 0.6], [0.6, 1.5]])
    assert srmr(S, S) == pytest.approx(0.0, abs=1e-12)
