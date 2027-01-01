import numpy as np
import pytest

from graphstat.multinom import run_multinom


def table(**cols):
    out = []
    for t, v in cols.items():
        title = t[0].upper() + t[1:]
        if any(isinstance(x, str) for x in v):
            out.append({"title": title, "values": [], "text": [None if x is None else str(x) for x in v]})
        else:
            out.append({"title": title, "values": [None if x is None else float(x) for x in v]})
    return {"columns": out}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def made(seed=3, n=180, effect=1.6):
    rng = np.random.default_rng(seed)
    x = rng.normal(0, 1, n)
    age = rng.uniform(20, 70, n)
    eta = np.column_stack([np.zeros(n), -0.2 + effect * x, 0.1 - effect * x])
    p = np.exp(eta) / np.exp(eta).sum(axis=1, keepdims=True)
    pick = [rng.choice(["Keep", "Switch", "Stop"], p=row) for row in p]
    return table(choice=pick, score=x, age=age)


def test_three_outcomes_give_two_comparisons():
    res = run_multinom(made(), {"outcome": "Choice", "predictors": ["Score", "Age"]})
    titles = [t["title"] for t in res["tabs"]]
    assert titles[:2] == ["Stop vs Keep", "Switch vs Keep"]
    assert res["values"]["reference"] == "Keep"
    assert res["values"]["levels"] == ["Keep", "Stop", "Switch"]


def test_the_effect_runs_the_right_way_in_each_equation():
    res = run_multinom(made(), {"outcome": "Choice", "predictors": ["Score", "Age"]})
    switch = next(r for r in tab(res, "Switch vs Keep")["rows"] if r["label"] == "Score")
    stop = next(r for r in tab(res, "Stop vs Keep")["rows"] if r["label"] == "Score")
    assert switch["cells"][5] > 1.5   # odds ratio above one
    assert stop["cells"][5] < 0.7
    assert switch["cells"][3] < 0.001


def test_the_reference_outcome_can_be_chosen():
    res = run_multinom(made(), {"outcome": "Choice", "predictors": ["Score"], "reference": "Stop"})
    assert [t["title"] for t in res["tabs"]][:2] == ["Keep vs Stop", "Switch vs Stop"]
    assert res["values"]["reference"] == "Stop"


def test_a_useless_predictor_is_not_significant():
    res = run_multinom(made(), {"outcome": "Choice", "predictors": ["Score", "Age"]})
    t = tab(res, "How good is it")
    assert val(t, "Age", 2) > 0.05
    assert val(t, "Score", 2) < 0.001


def test_the_model_beats_guessing():
    res = run_multinom(made(), {"outcome": "Choice", "predictors": ["Score"]})
    t = tab(res, "How good is it")
    assert val(t, "Right answers (on the rows it was fitted to)") > val(t, "Always guessing the commonest outcome would give")
    assert res["values"]["p"] < 0.001


def test_the_confusion_table_holds_every_row():
    res = run_multinom(made(), {"outcome": "Choice", "predictors": ["Score"]})
    t = tab(res, "Predicted against actual")
    total = sum(sum(r["cells"]) for r in t["rows"] if r["label"] in ("Keep", "Stop", "Switch"))
    assert total == res["values"]["rows"]


def test_a_text_predictor_becomes_its_levels():
    d = made()
    site = ["North" if i % 2 else "South" for i in range(len(d["columns"][1]["values"]))]
    d["columns"].append({"title": "Site", "values": [], "text": site})
    res = run_multinom(d, {"outcome": "Choice", "predictors": ["Score", "Site"]})
    labels = [r["label"] for r in tab(res, "Switch vs Keep")["rows"]]
    assert "Site[South]" in labels or "Site[North]" in labels


def test_rows_with_no_outcome_get_a_prediction():
    d = made()
    d["columns"][0]["text"][0] = None
    d["columns"][0]["text"][1] = None
    res = run_multinom(d, {"outcome": "Choice", "predictors": ["Score"]})
    t = tab(res, "Rows with no outcome")
    assert len(t["rows"]) == 2
    assert t["rows"][0]["cells"][0] in ("Keep", "Stop", "Switch")
    chances = t["rows"][0]["cells"][2:]
    assert abs(sum(chances) - 100) < 1e-6


def test_two_outcomes_are_sent_to_logistic_regression():
    with pytest.raises(ValueError, match="at least three"):
        run_multinom(table(choice=["a", "b", "a", "b"], score=[1.0, 2.0, 3.0, 4.0]), {"outcome": "Choice", "predictors": ["Score"]})


def test_too_few_rows_is_explained():
    with pytest.raises(ValueError, match="too few rows"):
        run_multinom(table(choice=["a", "b", "c", "a", "b", "c"], score=[1.0, 2, 3, 4, 5, 6], age=[2.0, 3, 4, 5, 6, 7]),
                     {"outcome": "Choice", "predictors": ["Score", "Age"]})
