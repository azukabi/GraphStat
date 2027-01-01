import random

import pytest

from graphstat import run


def patients(n=400, sens=0.9, spec=0.95, prev=0.25, seed=4, second=None):
    rnd = random.Random(seed)
    truth, test, test2 = [], [], []
    for _ in range(n):
        d = rnd.random() < prev
        truth.append("Yes" if d else "No")
        hit = rnd.random() < (sens if d else 1 - spec)
        test.append("Positive" if hit else "Negative")
        if second is not None:
            hit2 = rnd.random() < (second[0] if d else 1 - second[1])
            test2.append("Positive" if hit2 else "Negative")
    cols = [{"title": "Disease", "values": [], "text": truth}, {"title": "Test", "values": [], "text": test}]
    if second is not None:
        cols.append({"title": "Second test", "values": [], "text": test2})
    return {"columns": cols}


def test_it_recovers_the_sensitivity_and_specificity_it_was_given():
    v = run("diagnostic", patients(n=2000), {})["values"]
    assert 0.85 < v["sensitivity"] < 0.95
    assert 0.92 < v["specificity"] < 0.98


def test_the_four_counts_add_up_to_the_patients():
    out = run("diagnostic", patients(n=300), {})
    v = out["values"]
    assert v["tp"] + v["fp"] + v["fn"] + v["tn"] == 300
    counts = [t for t in out["tabs"] if t["title"] == "The four counts"][0]
    assert counts["rows"][2]["cells"][2] == 300


def test_a_rare_disease_makes_a_positive_result_mean_little():
    v = run("diagnostic", patients(n=1000), {"prevalence": 1})["values"]
    assert v["ppv"] > 0.7          # in this sample, where a quarter are ill
    assert v["ppvAt"] < 0.25       # at a prevalence of 1%
    assert v["npvAt"] > 0.99


def test_the_prevalence_setting_is_a_percentage():
    v = run("diagnostic", patients(n=400), {"prevalence": 50})["values"]
    assert abs(v["atPrevalence"] - 0.5) < 1e-9
    assert v["ppvAt"] > v["ppv"]  # commoner than in this sample, so a positive result means more


def test_likelihood_ratios_point_the_right_way():
    v = run("diagnostic", patients(n=1000), {})["values"]
    assert v["lrPlus"] > 5
    assert v["lrMinus"] < 0.3
    assert v["dor"] > 20


def test_a_useless_test_lands_near_one():
    v = run("diagnostic", patients(n=1500, sens=0.5, spec=0.5, seed=8), {})["values"]
    assert 0.6 < v["lrPlus"] < 1.6
    assert 0.5 < v["dor"] < 2.0


def test_the_curve_of_predictive_values_is_drawn():
    out = run("diagnostic", patients(), {})
    tab = [t for t in out["tabs"] if t["title"] == "As the disease gets rarer"][0]
    assert tab["chart"]["kind"] == "curves"
    assert len(tab["chart"]["curves"]) == 2
    ppv = tab["chart"]["curves"][0]["y"]
    assert ppv[0] < ppv[-1]  # the rarer the disease, the less a positive result means


def test_a_second_test_is_compared_where_the_two_disagree():
    out = run("diagnostic", patients(n=800, second=(0.7, 0.99)), {})
    v = out["values"]
    assert v["sensitivity"] > v["sensitivity2"]
    assert v["specificity2"] > v["specificity"]
    comp = [t for t in out["tabs"] if t["title"] == "The second test"][0]
    labels = [r["label"] for r in comp["rows"]]
    assert "Only the first test was right" in labels
    assert "P value (exact McNemar)" in labels


def test_planning_says_how_many_patients_a_study_needs():
    out = run("diagnostic", patients(), {"precision": 5})
    plan = [t for t in out["tabs"] if t["title"] == "Planning the next study"][0]
    needed = [r for r in plan["rows"] if "sensitivity" in r["label"]][0]["cells"][0]
    assert 100 < needed < 200


def test_words_other_than_yes_and_no_are_understood():
    d = patients(n=200)
    d["columns"][0]["text"] = ["Case" if t == "Yes" else "Control" for t in d["columns"][0]["text"]]
    d["columns"][1]["text"] = ["Detected" if t == "Positive" else "Clear" for t in d["columns"][1]["text"]]
    v = run("diagnostic", d, {})["values"]
    assert v["sensitivity"] > 0.8


def test_a_table_with_almost_nothing_in_it_is_refused():
    d = {"columns": [{"title": "Disease", "values": [], "text": ["Yes", "No"]}, {"title": "Test", "values": [], "text": ["Positive", "Negative"]}]}
    with pytest.raises(ValueError, match="four patients"):
        run("diagnostic", d, {})
