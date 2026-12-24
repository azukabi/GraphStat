import numpy as np
import pytest

from graphstat.decision import run_dca


def made_up(n=600, seed=3, noise=0.25):
    rng = np.random.default_rng(seed)
    x = rng.normal(0, 1, n)
    p = 1 / (1 + np.exp(-(x - 1.2)))
    y = (rng.random(n) < p).astype(int)
    noisy = np.clip(p + rng.normal(0, noise, n), 0.001, 0.999)
    return {"columns": [
        {"title": "Actual", "values": [], "text": ["Yes" if v else "No" for v in y]},
        {"title": "Predicted", "values": [float(v) for v in p]},
        {"title": "Predicted 2", "values": [float(v) for v in noisy]},
    ]}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_a_good_model_beats_both_simple_strategies():
    res = run_dca(made_up(), {"threshold": 0.2})
    t = tab(res, "Net benefit")
    assert val(t, "Best strategy here") == "Predicted"
    assert val(t, "Predicted") > val(t, "Treat everybody") > val(t, "Treat nobody")


def test_treating_nobody_is_always_worth_nothing():
    t = tab(run_dca(made_up(), {"threshold": 0.3}), "Net benefit")
    assert val(t, "Treat nobody") == 0.0


def test_treating_everybody_turns_negative_above_how_often_it_happens():
    d = made_up()
    prev = run_dca(d, {"threshold": 0.2})["values"]["prevalence"]
    t = tab(run_dca(d, {"threshold": min(0.9, prev + 0.2), "highThreshold": 0.95}), "Net benefit")
    assert val(t, "Treat everybody") < 0


def test_the_curve_carries_both_simple_strategies_and_every_model():
    chart = tab(run_dca(made_up(), {}), "Net benefit")["chart"]
    titles = [c["title"] for c in chart["curves"]]
    assert titles[-2:] == ["Treat everybody", "Treat nobody"]
    assert "Predicted" in titles and "Predicted 2" in titles


def test_a_useless_prediction_is_called_useless():
    rng = np.random.default_rng(1)
    n = 500
    y = (rng.random(n) < 0.3).astype(int)
    d = {"columns": [
        {"title": "Actual", "values": [], "text": ["Yes" if v else "No" for v in y]},
        {"title": "Predicted", "values": [float(v) for v in rng.random(n) * 0.2]},
    ]}
    t = tab(run_dca(d, {"threshold": 0.4}), "Net benefit")
    said = [r["cells"][0] for r in t["rows"] if r["label"] == "Predicted" and isinstance(r["cells"][0], str)]
    assert any("not worth acting on" in s or "treating everybody" in s for s in said)


def test_people_spared_per_hundred_follows_the_net_benefit():
    res = run_dca(made_up(), {"threshold": 0.2})
    t = tab(res, "Net benefit")
    gain = val(t, "Predicted", 1)
    spared = val(tab(res, "People spared, per 100"), "Predicted", 2)
    assert abs(spared - 100 * gain / (0.2 / 0.8)) < 1e-6


def test_the_range_where_a_model_is_ahead_is_given():
    t = tab(run_dca(made_up(), {}), "Where each one wins")
    lo = val(t, "Predicted")
    hi = val(t, "Predicted", 1)
    assert 0.0 < lo <= hi <= 0.5


def test_the_lead_over_treating_everybody_is_resampled():
    t = tab(run_dca(made_up(), {"threshold": 0.2, "reps": 120}), "Net benefit")
    ci = next(r for r in t["rows"] if r["label"] == "Predicted" and isinstance(r["cells"][0], dict))["cells"][0]
    assert ci["low"] < ci["high"]


def test_percentages_are_accepted_as_well_as_chances():
    d = made_up()
    d["columns"][1]["values"] = [100 * v for v in d["columns"][1]["values"]]
    d["columns"][2]["values"] = [100 * v for v in d["columns"][2]["values"]]
    plain = run_dca(made_up(), {"threshold": 0.2, "bootstrap": False})
    pct = run_dca(d, {"threshold": 0.2, "bootstrap": False})
    assert abs(plain["values"]["netBenefit"] - pct["values"]["netBenefit"]) < 1e-9


def test_a_cost_of_doing_the_test_is_subtracted():
    a = run_dca(made_up(), {"threshold": 0.2, "bootstrap": False})["values"]["netBenefit"]
    b = run_dca(made_up(), {"threshold": 0.2, "harm": 0.03, "bootstrap": False})["values"]["netBenefit"]
    assert abs((a - b) - 0.03) < 1e-9


def test_an_outcome_with_only_one_kind_of_row_is_refused():
    d = made_up()
    d["columns"][0]["text"] = ["No"] * len(d["columns"][0]["text"])
    with pytest.raises(ValueError, match="both kinds of row"):
        run_dca(d, {})


def test_a_column_that_is_not_a_chance_is_refused():
    d = made_up()
    d["columns"][1]["values"] = [float(v) * 1000 for v in d["columns"][1]["values"]]
    with pytest.raises(ValueError, match="predicted chances"):
        run_dca(d, {})


def test_a_silly_threshold_is_refused():
    with pytest.raises(ValueError, match="threshold you care about"):
        run_dca(made_up(), {"threshold": 1.5})
