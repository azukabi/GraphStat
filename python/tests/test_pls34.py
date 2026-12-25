import numpy as np
import pytest

from graphstat.pls import coefficients, nipals, run_pls, vip


def spectra(n=60, p=40, noise=0.3, seed=12, signal=(3.0, -1.5)):
    rng = np.random.default_rng(seed)
    t1, t2 = rng.normal(0, 1, n), rng.normal(0, 1, n)
    load1 = np.exp(-((np.arange(p) - 10) ** 2) / 40)
    load2 = np.exp(-((np.arange(p) - 28) ** 2) / 60)
    X = np.outer(t1, load1) + np.outer(t2, load2) + rng.normal(0, 0.08, (n, p))
    y = signal[0] * t1 + signal[1] * t2 + rng.normal(0, noise, n) + 20
    cols = [{"title": f"W{j + 1}", "values": [float(v) for v in X[:, j]]} for j in range(p)]
    cols.append({"title": "Yield", "values": [float(v) for v in y]})
    return {"kind": "multivar", "columns": cols}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_it_predicts_well_when_the_signal_is_there():
    res = run_pls(spectra(), {"outcome": "Yield"})
    assert res["values"]["q2"] > 0.8
    assert res["values"]["components"] >= 1


def test_it_admits_when_there_is_nothing_to_find():
    rng = np.random.default_rng(3)
    cols = [{"title": f"W{j + 1}", "values": [float(v) for v in rng.normal(0, 1, 40)]} for j in range(12)]
    cols.append({"title": "Yield", "values": [float(v) for v in rng.normal(0, 1, 40)]})
    t = tab(run_pls({"kind": "multivar", "columns": cols}, {"outcome": "Yield"}), "How many components?")
    assert val(t, "Cross-validated R² (Q²)") < 0.3


def test_more_predictors_than_rows_is_fine():
    res = run_pls(spectra(n=14, p=60, seed=4), {"outcome": "Yield"})
    assert res["values"]["rows"] == 14
    assert res["values"]["predictors"] == 60


def test_every_number_of_components_is_scored():
    t = tab(run_pls(spectra(), {"outcome": "Yield", "mostComponents": 5}), "How many components?")
    assert [r["label"] for r in t["rows"]][:6] == ["No components (the average)", "1 component", "2 components", "3 components", "4 components", "5 components"]
    assert any(r["cells"][2] == "chosen" for r in t["rows"] if r["label"].endswith("component") or r["label"].endswith("components"))


def test_the_number_of_components_can_be_fixed():
    assert run_pls(spectra(), {"outcome": "Yield", "components": 3})["values"]["components"] == 3


def test_the_predictors_that_matter_rise_to_the_top():
    t = tab(run_pls(spectra(), {"outcome": "Yield", "components": 2}), "What matters")
    import re
    top = [r["label"] for r in t["rows"] if re.fullmatch(r"W\d+", r["label"])][:8]
    near = [f"W{j}" for j in range(5, 16)] + [f"W{j}" for j in range(24, 34)]
    assert sum(1 for nm in top if nm in near) >= 6


def test_importance_above_one_is_marked():
    t = tab(run_pls(spectra(), {"outcome": "Yield", "components": 2}), "What matters")
    import re
    marked = [r for r in t["rows"] if re.fullmatch(r"W\d+", r["label"]) and r["cells"][3] == "Yes"]
    assert all(r["cells"][2] >= 1 for r in marked)
    assert marked


def test_how_much_of_the_predictors_each_component_holds():
    t = tab(run_pls(spectra(), {"outcome": "Yield", "components": 2}), "What matters")
    held = [r["cells"][0] for r in t["rows"] if r["label"].startswith("Component ")]
    assert len(held) == 2 and all(0 < v <= 100 for v in held)


def test_measured_against_predicted_is_drawn():
    chart = tab(run_pls(spectra(), {"outcome": "Yield"}), "How well it predicts")["chart"]
    assert chart["curves"][0]["title"] == "Perfect agreement"
    assert len(chart["points"][0]["x"]) == 60


def test_rows_with_no_outcome_are_predicted():
    d = spectra()
    d["columns"][-1]["values"][0] = float("nan")
    d["columns"][-1]["values"][1] = float("nan")
    t = tab(run_pls(d, {"outcome": "Yield"}), "How well it predicts")
    assert isinstance(val(t, "Row 1"), float)
    assert isinstance(val(t, "Row 2"), float)


def test_a_map_of_the_rows_once_there_are_two_components():
    chart = tab(run_pls(spectra(), {"outcome": "Yield", "components": 2}), "Map of the rows")["chart"]
    assert chart["kind"] == "clusterScatter"
    assert len(chart["x"]) == 60


def test_overfitting_is_called_out():
    t = tab(run_pls(spectra(n=12, p=40, noise=3.0, seed=8), {"outcome": "Yield", "components": 6}), "How many components?")
    labels = [r["label"] for r in t["rows"]]
    assert "Watch out" in labels or "Verdict" in labels


def test_the_fit_reproduces_a_plain_regression_when_every_component_is_kept():
    rng = np.random.default_rng(5)
    X = rng.normal(0, 1, (40, 3))
    y = 2 * X[:, 0] - X[:, 1] + 0.5 * X[:, 2] + rng.normal(0, 0.01, 40)
    W, P, T, q = nipals(X - X.mean(axis=0), y - y.mean(), 3)
    b = coefficients(W, P, q)
    ols, *_ = np.linalg.lstsq(X - X.mean(axis=0), y - y.mean(), rcond=None)
    assert np.allclose(b, ols, atol=1e-6)


def test_importance_is_zero_where_nothing_was_fitted():
    assert np.all(vip(np.zeros((4, 0)), np.zeros((10, 0)), np.zeros(0)) == 0)


def test_text_as_the_outcome_is_refused():
    d = spectra()
    d["columns"][-1] = {"title": "Yield", "values": [], "text": ["High"] * 60}
    with pytest.raises(ValueError, match="needs a number to predict"):
        run_pls(d, {"outcome": "Yield"})


def test_too_few_predictors_is_refused():
    d = {"kind": "multivar", "columns": [{"title": "A", "values": [1.0, 2, 3, 4, 5, 6, 7]}, {"title": "Y", "values": [1.0, 2, 3, 4, 5, 6, 8]}]}
    with pytest.raises(ValueError, match="at least two columns of numbers"):
        run_pls(d, {"outcome": "Y"})


def test_too_few_rows_is_refused():
    d = spectra(n=5, p=10)
    with pytest.raises(ValueError, match="at least six rows"):
        run_pls(d, {"outcome": "Yield"})
