import math
import random

import pytest

from graphstat import run


def table(cols):
    return {"columns": [{"title": name, "values": vals} for name, vals in cols]}


def simulate(n=500, diffs=(-1.5, -0.5, 0.0, 0.8, 1.6), disc=None, seed=7):
    """Invented answers from a known model, so the fit can be checked against the truth."""
    rnd = random.Random(seed)
    disc = disc or [1.0] * len(diffs)
    cols = [(f"Q{j + 1}", []) for j in range(len(diffs))]
    for _ in range(n):
        th = rnd.gauss(0, 1)
        for j, b in enumerate(diffs):
            p = 1 / (1 + math.exp(-disc[j] * (th - b)))
            cols[j][1].append(1 if rnd.random() < p else 0)
    return table(cols)


def test_it_recovers_the_difficulties_it_was_given():
    out = run("irt", simulate(), {"model": "rasch"})
    rows = [r for r in out["tabs"][1]["rows"] if r.get("cells")]
    got = {r["label"]: r["cells"][0] for r in rows}
    for name, want in zip(["Q1", "Q2", "Q3", "Q4", "Q5"], [-1.5, -0.5, 0.0, 0.8, 1.6]):
        assert abs(got[name] - want) < 0.35, (name, got[name])


def test_the_questions_come_out_easiest_first():
    out = run("irt", simulate(), {"model": "rasch"})
    labels = [r["label"] for r in out["tabs"][1]["rows"] if r.get("cells")]
    assert labels == ["Q1", "Q2", "Q3", "Q4", "Q5"]
    v = run("irt", simulate(), {"model": "rasch"})["values"]
    assert v["easiest"] == "Q1" and v["hardest"] == "Q5"


def test_the_two_parameter_model_finds_a_question_that_separates_poorly():
    data = simulate(disc=[1.2, 1.2, 0.3, 1.2, 1.2], seed=11)
    out = run("irt", data, {"model": "twopl"})
    rows = {r["label"]: r["cells"] for r in out["tabs"][1]["rows"] if r.get("cells")}
    assert rows["Q3"][2] < rows["Q1"][2]
    assert rows["Q3"][2] < 0.8


def test_the_likelihood_ratio_prefers_the_simpler_model_when_it_is_true():
    v = run("irt", simulate(seed=3), {"model": "rasch"})["values"]
    assert v["lrP"] > 0.05
    worse = run("irt", simulate(disc=[2.2, 0.3, 1.0, 2.0, 0.4], seed=5), {"model": "rasch"})["values"]
    assert worse["lrP"] < 0.01


def test_a_stronger_person_gets_a_higher_ability():
    out = run("irt", simulate(seed=9), {"model": "rasch"})
    rows = [r for r in out["tabs"][3]["rows"] if r.get("cells")]
    scores = [r["cells"][0] for r in rows]
    abilities = [r["cells"][1] for r in rows]
    assert scores[0] >= scores[-1]
    assert abilities[0] > abilities[-1]


def test_every_question_gets_a_curve_and_the_test_gets_an_information_curve():
    out = run("irt", simulate(), {"model": "rasch"})
    icc = out["tabs"][1]["chart"]
    assert icc["kind"] == "curves" and len(icc["curves"]) == 5
    assert all(0 <= y <= 1 for y in icc["curves"][0]["y"])
    info = out["tabs"][2]["chart"]
    assert info["kind"] == "curves" and len(info["curves"]) == 2


def test_a_question_everyone_got_right_is_left_out_and_said_so():
    data = simulate(seed=13)
    data["columns"].append({"title": "Q6", "values": [1] * len(data["columns"][0]["values"])})
    v = run("irt", data, {"model": "rasch"})["values"]
    assert v["droppedItems"] == ["Q6"]
    assert v["items"] == 5


def test_answers_marked_in_other_ways_are_read_as_right_and_wrong():
    data = simulate(seed=17)
    for c in data["columns"]:
        c["values"] = [v * 2 for v in c["values"]]
    v = run("irt", data, {"model": "rasch"})["values"]
    assert v["items"] == 5
    assert v["reliability"] > 0.3


def test_a_test_of_one_question_is_refused():
    with pytest.raises(ValueError):
        run("irt", table([("Q1", [1, 0, 1, 0, 1])]), {})


def test_a_longer_test_measures_more_exactly():
    short = run("irt", simulate(diffs=(-0.5, 0.0, 0.5), seed=21), {"model": "rasch"})["values"]
    long = run("irt", simulate(diffs=(-1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0), seed=21), {"model": "rasch"})["values"]
    assert long["reliability"] > short["reliability"]
