import math

import numpy as np
import pytest

from graphstat.matched import run_clogit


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


P = {"set": "Set", "outcome": "Case", "predictors": ["Exposed"]}


def pairs(b_exposed=10, c_exposed=30):
    """b discordant pairs with only the control exposed, c with only the case exposed."""
    s, y, x = [], [], []
    i = 0
    for _ in range(b_exposed):
        s += [f"S{i}", f"S{i}"]; y += [1, 0]; x += [0, 1]; i += 1
    for _ in range(c_exposed):
        s += [f"S{i}", f"S{i}"]; y += [1, 0]; x += [1, 0]; i += 1
    for _ in range(20):  # concordant pairs carry no information
        s += [f"S{i}", f"S{i}"]; y += [1, 0]; x += [1, 1]; i += 1
    return table(set=s, case=y, exposed=x)


def test_matched_pairs_give_the_mcnemar_odds_ratio():
    res = run_clogit(pairs(10, 30), P)
    assert abs(val(tab(res, "Odds ratios"), "Exposed") - 3.0) < 1e-3
    assert val(tab(res, "Odds ratios"), "Exposed", 4) < 0.01


def test_discordant_pairs_the_other_way_give_the_reciprocal():
    res = run_clogit(pairs(30, 10), P)
    assert abs(val(tab(res, "Odds ratios"), "Exposed") - 1 / 3) < 1e-3


def test_an_even_split_gives_an_odds_ratio_of_one():
    res = run_clogit(pairs(20, 20), P)
    assert abs(val(tab(res, "Odds ratios"), "Exposed") - 1.0) < 1e-6
    assert val(tab(res, "Odds ratios"), "Exposed", 4) > 0.9


def test_the_design_is_recognised_and_the_mcnemar_note_appears():
    res = run_clogit(pairs(), P)
    t = tab(res, "How it was fitted")
    assert val(t, "Design").startswith("1 case to 1 control")
    assert any(r["label"] == "Same as McNemar" for r in t["rows"])
    assert val(t, "Matched sets used") == 60


def test_one_case_to_several_controls():
    s, y, x = [], [], []
    rng = np.random.default_rng(2)
    for i in range(60):
        s += [f"S{i}"] * 4
        y += [1, 0, 0, 0]
        x += [1.0 if rng.random() < 0.6 else 0.0] + [1.0 if rng.random() < 0.25 else 0.0 for _ in range(3)]
    res = run_clogit(table(set=s, case=y, exposed=x), P)
    assert val(tab(res, "How it was fitted"), "Design") == "1 case to several controls"
    assert val(tab(res, "Odds ratios"), "Exposed") > 1.5
    assert next(r for r in tab(res, "The sets")["rows"] if r["label"] == "1 case to 3 controls")["cells"][0] == 60


def test_sets_with_no_control_are_left_out_and_counted():
    d = pairs(10, 20)
    d["columns"][1]["values"] += [1.0, 1.0]
    d["columns"][0]["text"] += ["Z", "Z"]
    d["columns"][2]["values"] += [1.0, 0.0]
    res = run_clogit(d, P)
    t = tab(res, "How it was fitted")
    assert val(t, "Sets with no case or no control, left out") == 1
    assert any(r["label"] == "Why they are left out" for r in t["rows"])


def test_a_second_variable_is_adjusted_for():
    rng = np.random.default_rng(11)
    s, y, x, age = [], [], [], []
    for i in range(120):
        s += [f"S{i}", f"S{i}"]
        y += [1, 0]
        x += [1.0 if rng.random() < 0.55 else 0.0, 1.0 if rng.random() < 0.3 else 0.0]
        age += [float(rng.normal()), float(rng.normal())]
    res = run_clogit(table(set=s, case=y, exposed=x, weight=age), {**P, "predictors": ["Exposed", "Weight"]})
    labels = [r["label"] for r in tab(res, "Odds ratios")["rows"]]
    assert labels[1:] == ["Exposed", "Weight"]
    assert val(tab(res, "Odds ratios"), "Weight", 4) > 0.05


def test_which_value_marks_a_case_can_be_chosen():
    d = pairs(10, 30)
    d["columns"][1] = {"title": "Case", "values": [], "text": ["Case" if v else "Control" for v in d["columns"][1]["values"]]}
    res = run_clogit(d, {**P, "case": "Case"})
    assert abs(val(tab(res, "Odds ratios"), "Exposed") - 3.0) < 1e-3


def test_a_study_with_no_usable_set_is_explained():
    d = table(set=["A", "A", "B", "B"], case=[1, 1, 0, 0], exposed=[1.0, 0.0, 1.0, 0.0])
    with pytest.raises(ValueError, match="both a case and a control"):
        run_clogit(d, P)


def test_the_likelihood_ratio_test_agrees_with_the_coefficient():
    res = run_clogit(pairs(10, 30), P)
    lr = next(r for r in tab(res, "How it was fitted")["rows"] if r["label"].startswith("Likelihood ratio test"))
    assert "df 1" in lr["label"]
    assert lr["cells"][0] < 0.01
    assert res["values"]["p"] == lr["cells"][0]
