import math

import numpy as np
import pytest

from graphstat.predictcalc import run_predict


def _tab(res, name):
    for t in res["tabs"]:
        if t["title"] == name:
            return t
    raise AssertionError(f"no tab {name}: {[t['title'] for t in res['tabs']]}")


def _cell(tab, label, i=0):
    for r in tab["rows"]:
        if r["label"] == label:
            return r["cells"][i]
    raise AssertionError(f"no row {label}: {[r['label'] for r in tab['rows']]}")


def linear_data(n=120, seed=4):
    rng = np.random.default_rng(seed)
    x = rng.uniform(0, 10, n)
    z = rng.normal(40, 8, n)
    y = 5 + 2 * x - 0.1 * z + rng.normal(0, 1.2, n)
    return {"columns": [
        {"title": "Yield", "values": [float(v) for v in y]},
        {"title": "Dose", "values": [float(v) for v in x]},
        {"title": "Age", "values": [float(v) for v in z]},
    ]}


def test_linear_prediction_matches_the_equation():
    res = run_predict(linear_data(), {"outcome": "Yield", "predictors": ["Dose", "Age"], "family": "linear", "at": {"col1": 5, "col2": 40}})
    tab = _tab(res, "Your prediction")
    model = _tab(res, "The model behind it")
    b0 = _cell(model, "Constant")
    b1 = _cell(model, "Dose")
    b2 = _cell(model, "Age")
    assert _cell(tab, "Predicted value") == pytest.approx(b0 + 5 * b1 + 40 * b2, rel=1e-9)
    assert b1 == pytest.approx(2, abs=0.08)


def test_the_new_observation_range_is_wider_than_the_average_interval():
    res = run_predict(linear_data(), {"outcome": "Yield", "predictors": ["Dose"], "family": "linear", "at": {"col1": 5}})
    tab = _tab(res, "Your prediction")
    avg = _cell(tab, "95% CI for the average at these values")
    one = _cell(tab, "95% range for one new observation")
    assert one["low"] < avg["low"] < avg["high"] < one["high"]


def test_a_blank_value_falls_back_to_the_average():
    data = linear_data()
    both = run_predict(data, {"outcome": "Yield", "predictors": ["Dose", "Age"], "family": "linear", "at": {"col1": 5}})
    mean_age = float(np.mean(data["columns"][2]["values"]))
    typed = run_predict(data, {"outcome": "Yield", "predictors": ["Dose", "Age"], "family": "linear", "at": {"col1": 5, "col2": mean_age}})
    assert _cell(_tab(both, "Your prediction"), "Predicted value") == pytest.approx(_cell(_tab(typed, "Your prediction"), "Predicted value"), rel=1e-9)
    assert "average" in _cell(_tab(both, "Your prediction"), "Age")


def test_a_narrower_interval_is_asked_for_and_given():
    wide = run_predict(linear_data(), {"outcome": "Yield", "predictors": ["Dose"], "family": "linear", "at": {"col1": 5}, "conf": 95})
    tight = run_predict(linear_data(), {"outcome": "Yield", "predictors": ["Dose"], "family": "linear", "at": {"col1": 5}, "conf": 80})
    a = _cell(_tab(wide, "Your prediction"), "95% CI for the average at these values")
    b = _cell(_tab(tight, "Your prediction"), "80% CI for the average at these values")
    assert (b["high"] - b["low"]) < (a["high"] - a["low"])


def test_the_printable_table_covers_the_range_of_the_first_number():
    data = linear_data()
    res = run_predict(data, {"outcome": "Yield", "predictors": ["Dose", "Age"], "family": "linear", "at": {"col1": 5, "col2": 40}})
    tab = _tab(res, "A table to print")
    assert len(tab["rows"]) == 9
    first = float(tab["rows"][0]["label"])
    last = float(tab["rows"][-1]["label"])
    assert first == pytest.approx(min(data["columns"][1]["values"]), rel=1e-6)
    assert last == pytest.approx(max(data["columns"][1]["values"]), rel=1e-6)
    assert last > first


def test_the_printed_predictions_rise_with_a_positive_slope():
    res = run_predict(linear_data(), {"outcome": "Yield", "predictors": ["Dose"], "family": "linear", "at": {"col1": 5}})
    vals = [r["cells"][0] for r in _tab(res, "A table to print")["rows"]]
    assert vals == sorted(vals)


def test_a_standard_deviation_step_moves_the_answer_by_the_slope():
    data = linear_data()
    res = run_predict(data, {"outcome": "Yield", "predictors": ["Dose", "Age"], "family": "linear", "at": {"col1": 5, "col2": 40}})
    model = _tab(res, "The model behind it")
    moves = _tab(res, "What moves the answer")
    sd = float(np.std(data["columns"][1]["values"], ddof=1))
    assert _cell(moves, "Dose", 0) == pytest.approx(sd, rel=1e-9)
    assert _cell(moves, "Dose", 2) == pytest.approx(sd * _cell(model, "Dose"), rel=1e-9)
    assert _cell(moves, "Dose", 1) == pytest.approx(-sd * _cell(model, "Dose"), rel=1e-9)


def grouped_data(n=150, seed=7):
    rng = np.random.default_rng(seed)
    x = rng.uniform(0, 10, n)
    site = rng.choice(["North", "South", "East"], n)
    y = 4 + 1.5 * x + np.where(site == "South", 6.0, 0.0) + rng.normal(0, 1.0, n)
    return {"columns": [
        {"title": "Yield", "values": [float(v) for v in y]},
        {"title": "Dose", "values": [float(v) for v in x]},
        {"title": "Site", "values": [], "text": list(site)},
    ]}


def test_a_group_column_gets_one_term_per_level_but_the_first():
    res = run_predict(grouped_data(), {"outcome": "Yield", "predictors": ["Dose", "Site"], "family": "linear", "at": {"col1": 5, "col2": "South"}})
    names = [r["label"] for r in _tab(res, "The model behind it")["rows"]]
    assert sum(1 for s in names if s.startswith("Site: ")) == 2
    assert "Constant" in names


def test_the_group_chosen_changes_the_prediction():
    south = run_predict(grouped_data(), {"outcome": "Yield", "predictors": ["Dose", "Site"], "family": "linear", "at": {"col1": 5, "col2": "South"}})
    north = run_predict(grouped_data(), {"outcome": "Yield", "predictors": ["Dose", "Site"], "family": "linear", "at": {"col1": 5, "col2": "North"}})
    assert _cell(_tab(south, "Your prediction"), "Predicted value") - _cell(_tab(north, "Your prediction"), "Predicted value") == pytest.approx(6, abs=0.6)


def test_the_group_row_names_the_lowest_and_the_highest():
    res = run_predict(grouped_data(), {"outcome": "Yield", "predictors": ["Dose", "Site"], "family": "linear", "at": {"col1": 5, "col2": "South"}})
    moves = _tab(res, "What moves the answer")
    assert _cell(moves, "Site", 0).endswith("South")
    assert _cell(moves, "Site", 1) < 0
    assert _cell(moves, "Site", 2) == pytest.approx(0, abs=1e-9)


def logistic_data(n=200, seed=11):
    rng = np.random.default_rng(seed)
    x = rng.normal(0, 1, n)
    p = 1 / (1 + np.exp(-(0.3 + 1.4 * x)))
    y = ["Yes" if rng.random() < pi else "No" for pi in p]
    return {"columns": [
        {"title": "Cured", "values": [], "text": y},
        {"title": "Score", "values": [float(v) for v in x]},
    ]}


def test_a_chance_is_given_as_a_percentage_inside_its_interval():
    res = run_predict(logistic_data(), {"outcome": "Cured", "predictors": ["Score"], "family": "logistic", "event": "Yes", "at": {"col1": 1.0}})
    tab = _tab(res, "Your prediction")
    p = _cell(tab, "Predicted chance")
    ci = _cell(tab, "95% CI for the chance")
    assert 0 < ci["low"] < p < ci["high"] < 100
    assert _cell(tab, "Odds at these values") == pytest.approx((p / 100) / (1 - p / 100), rel=1e-9)


def test_the_logistic_slope_is_recovered():
    res = run_predict(logistic_data(), {"outcome": "Cured", "predictors": ["Score"], "family": "logistic", "event": "Yes", "at": {"col1": 0}})
    assert _cell(_tab(res, "The model behind it"), "Score") == pytest.approx(1.4, abs=0.45)


def test_choosing_the_other_answer_flips_the_chance():
    yes = run_predict(logistic_data(), {"outcome": "Cured", "predictors": ["Score"], "family": "logistic", "event": "Yes", "at": {"col1": 1.0}})
    no = run_predict(logistic_data(), {"outcome": "Cured", "predictors": ["Score"], "family": "logistic", "event": "No", "at": {"col1": 1.0}})
    a = _cell(_tab(yes, "Your prediction"), "Predicted chance")
    b = _cell(_tab(no, "Your prediction"), "Predicted chance")
    assert a + b == pytest.approx(100, abs=1e-6)


def test_an_outcome_with_three_answers_is_refused():
    data = logistic_data()
    data["columns"][0]["text"][0] = "Maybe"
    with pytest.raises(ValueError, match="two different answers"):
        run_predict(data, {"outcome": "Cured", "predictors": ["Score"], "family": "logistic"})


def count_data(n=160, seed=13):
    rng = np.random.default_rng(seed)
    x = rng.uniform(0, 3, n)
    y = rng.poisson(np.exp(0.5 + 0.8 * x))
    return {"columns": [
        {"title": "Visits", "values": [float(v) for v in y]},
        {"title": "Years", "values": [float(v) for v in x]},
    ]}


def test_a_count_model_predicts_a_positive_number_with_its_interval():
    res = run_predict(count_data(), {"outcome": "Visits", "predictors": ["Years"], "family": "poisson", "at": {"col1": 2}})
    tab = _tab(res, "Your prediction")
    c = _cell(tab, "Predicted count")
    ci = _cell(tab, "95% CI for the count")
    assert 0 < ci["low"] < c < ci["high"]
    assert _cell(_tab(res, "The model behind it"), "Years") == pytest.approx(0.8, abs=0.2)


def test_a_negative_count_is_refused():
    data = count_data()
    data["columns"][0]["values"][0] = -1.0
    with pytest.raises(ValueError, match="cannot be negative"):
        run_predict(data, {"outcome": "Visits", "predictors": ["Years"], "family": "poisson"})


def test_too_few_rows_is_refused():
    data = {"columns": [{"title": "Y", "values": [1.0, 2.0, 3.0]}, {"title": "X", "values": [1.0, 2.0, 3.0]}]}
    with pytest.raises(ValueError, match="Too few"):
        run_predict(data, {"outcome": "Y", "predictors": ["X"], "family": "linear"})


def test_rows_with_a_blank_anywhere_are_left_out():
    data = linear_data()
    data["columns"][2]["values"][0] = None
    res = run_predict(data, {"outcome": "Yield", "predictors": ["Dose", "Age"], "family": "linear", "at": {"col1": 5}})
    assert _cell(_tab(res, "Your prediction"), "Rows the model was fitted to") == 119


def test_the_values_carried_back_match_the_tab():
    res = run_predict(linear_data(), {"outcome": "Yield", "predictors": ["Dose"], "family": "linear", "at": {"col1": 5}})
    tab = _tab(res, "Your prediction")
    assert res["values"]["predicted"] == pytest.approx(_cell(tab, "Predicted value"), rel=1e-12)
    ci = _cell(tab, "95% CI for the average at these values")
    assert res["values"]["lowCI"] == pytest.approx(ci["low"], rel=1e-12)
    assert res["values"]["highCI"] == pytest.approx(ci["high"], rel=1e-12)


def test_every_number_crosses_the_bridge():
    res = run_predict(grouped_data(), {"outcome": "Yield", "predictors": ["Dose", "Site"], "family": "linear", "at": {"col1": 5, "col2": "South"}})
    def check(x):
        if isinstance(x, dict):
            for v in x.values():
                check(v)
        elif isinstance(x, (list, tuple)):
            for v in x:
                check(v)
        else:
            assert not isinstance(x, np.generic), f"numpy scalar left in: {x!r}"
            if isinstance(x, float):
                assert math.isfinite(x)
    check(res)
