import random

import pytest

from graphstat import run


def questionnaire(n=150, k=6, load=1.0, noise=0.7, seed=3, flip=None):
    rnd = random.Random(seed)
    trait = [rnd.gauss(0, 1) for _ in range(n)]
    cols = []
    for i in range(k):
        s = -load if flip is not None and i == flip else load
        vals = [max(1, min(5, round(3 + s * t + rnd.gauss(0, noise)))) for t in trait]
        cols.append({"title": f"Q{i + 1}", "values": vals})
    return {"columns": cols}


def test_questions_that_measure_one_thing_hang_together():
    v = run("survey", questionnaire(), {})["values"]
    assert v["alpha"] > 0.85
    assert v["omega"] > 0.85
    assert v["items"] == 6 and v["people"] == 150


def test_unrelated_questions_do_not():
    v = run("survey", questionnaire(load=0.0, noise=1.2, seed=11), {})["values"]
    assert v["alpha"] < 0.3
    assert v["omega"] < 0.5


def test_a_reversed_question_is_named_as_the_weakest():
    v = run("survey", questionnaire(flip=2, seed=7), {})["values"]
    assert v["weakest"] == "Q3"


def test_the_item_table_has_a_row_for_each_question():
    out = run("survey", questionnaire(k=5), {})
    items = [t for t in out["tabs"] if t["title"] == "Question by question"][0]
    assert len(items["rows"]) == 5
    assert all(len(r["cells"]) == 8 for r in items["rows"])


def test_the_spread_of_answers_adds_to_a_hundred():
    out = run("survey", questionnaire(), {})
    spread = [t for t in out["tabs"] if t["title"] == "Who answered what"][0]
    for r in spread["rows"]:
        pct = [c["v"] if isinstance(c, dict) else c for c in r["cells"][:-1]]
        assert abs(sum(p for p in pct if isinstance(p, (int, float))) - 100) < 1e-6


def test_a_diverging_chart_is_offered_for_a_rating_scale():
    out = run("survey", questionnaire(), {})
    ch = [t for t in out["tabs"] if t["title"] == "Who answered what"][0]["chart"]
    assert ch["kind"] == "likert"
    assert ch["levels"] == ["1", "2", "3", "4", "5"]
    assert len(ch["items"]) == 6


def test_a_measured_score_gets_no_scale_chart():
    rnd = random.Random(1)
    cols = [{"title": f"M{i}", "values": [round(rnd.gauss(10, 3), 2) for _ in range(60)]} for i in range(4)]
    out = run("survey", {"columns": cols}, {})
    assert all(t["title"] != "Who answered what" for t in out["tabs"])


def test_blank_rows_are_counted_and_skipped():
    d = questionnaire(n=40)
    d["columns"][0]["values"][0] = None
    d["columns"][2]["values"][5] = None
    v = run("survey", d, {})["values"]
    assert v["people"] == 38


def test_one_column_is_not_a_questionnaire():
    with pytest.raises(ValueError, match="own column"):
        run("survey", {"columns": [{"title": "Q1", "values": [1, 2, 3, 4, 5]}]}, {})
