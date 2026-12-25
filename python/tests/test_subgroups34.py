import numpy as np
import pytest

from graphstat.subgroups import fit_mixture, run_latentclass, run_mixture


def numbers(cols):
    return {"kind": "multivar", "columns": [{"title": t, "values": [float(x) for x in v]} for t, v in cols]}


def two_lumps(n1=120, n2=90, gap=6.0, seed=1):
    rng = np.random.default_rng(seed)
    x = np.concatenate([rng.normal(5, 1, n1), rng.normal(5 + gap, 1.4, n2)])
    y = np.concatenate([rng.normal(2, 0.8, n1), rng.normal(6, 1.0, n2)])
    return numbers([("Size", x), ("Brightness", y)])


def answers(n=300, seed=2, share=0.4, strong=True):
    rng = np.random.default_rng(seed)
    cls = rng.random(n) < share
    probs = [(0.8, 0.2), (0.75, 0.15), (0.1, 0.85), (0.2, 0.9), (0.5, 0.5)] if strong else [(0.5, 0.5)] * 5
    cols = []
    for j, (p0, p1) in enumerate(probs):
        pr = np.where(cls, p1, p0)
        cols.append({"title": f"Q{j + 1}", "values": [], "text": ["Yes" if rng.random() < q else "No" for q in pr]})
    return {"kind": "multivar", "columns": cols}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_two_lumps_are_found_as_two_groups():
    res = run_mixture(two_lumps(), {"starts": 6})
    assert res["values"]["groups"] == 2
    assert res["values"]["clarity"] > 0.8


def test_one_lump_stays_one_group():
    rng = np.random.default_rng(4)
    res = run_mixture(numbers([("Size", rng.normal(5, 1, 200)), ("Brightness", rng.normal(2, 1, 200))]), {"starts": 6})
    assert res["values"]["groups"] == 1
    assert "nothing here says" in val(tab(res, "How many groups?"), "Verdict").lower()


def test_each_group_gets_its_average_and_spread():
    t = tab(run_mixture(two_lumps(), {"starts": 6}), "The groups")
    sizes = [r["cells"][0] for r in t["rows"] if r["label"] == "Size"]
    assert min(sizes) < 7 < max(sizes)
    assert sum(r["cells"][0] for r in t["rows"] if r["label"] == "Rows assigned") == 210


def test_the_groups_are_numbered_from_the_lowest_up():
    t = tab(run_mixture(two_lumps(), {"starts": 6}), "The groups")
    labels = [r["label"] for r in t["rows"] if r["label"] in ("Group 1", "Group 2", "Group 3")]
    assert labels == ["Group 1", "Group 2"]
    sizes = [r["cells"][0] for r in t["rows"] if r["label"] == "Size"]
    assert sizes[0] < sizes[1]


def test_how_far_apart_the_groups_sit_is_judged():
    t = tab(run_mixture(two_lumps(gap=8.0), {"starts": 6}), "The groups")
    assert val(t, "Group 1 and group 2", 1) == "Well apart."


def test_every_number_of_groups_tried_is_shown_with_its_bic():
    t = tab(run_mixture(two_lumps(), {"starts": 4, "mostGroups": 3}), "How many groups?")
    tried = [r["label"] for r in t["rows"] if r["label"][:1].isdigit()]
    assert tried == ["1 group", "2 groups", "3 groups"]
    assert any(r["cells"][3] == "chosen" for r in t["rows"] if r["label"][:1].isdigit())


def test_the_number_of_groups_can_be_fixed():
    assert run_mixture(two_lumps(), {"starts": 4, "groups": 3})["values"]["groups"] == 3


def test_each_row_is_placed_with_how_sure_the_fit_is():
    t = tab(run_mixture(two_lumps(), {"starts": 6}), "Which row went where")
    assert val(t, "Row 1") in (1, 2)
    assert 0.5 <= val(t, "Row 1", 1) <= 1.0
    assert val(t, "Rows that clearly belong to one group") > 80


def test_one_measurement_is_drawn_as_overlapping_bells():
    rng = np.random.default_rng(7)
    x = np.concatenate([rng.normal(0, 1, 150), rng.normal(6, 1, 150)])
    chart = tab(run_mixture(numbers([("Size", x)]), {"starts": 6}), "Which row went where")["chart"]
    assert chart["kind"] == "curves"
    assert chart["curves"][-1]["title"] == "All together"


def test_two_measurements_are_drawn_as_a_scatter():
    chart = tab(run_mixture(two_lumps(), {"starts": 4}), "Which row went where")["chart"]
    assert chart["kind"] == "clusterScatter"
    assert len(chart["cluster"]) == 210


def test_a_fit_improves_the_likelihood():
    rng = np.random.default_rng(9)
    X = np.column_stack([np.concatenate([rng.normal(0, 1, 80), rng.normal(5, 1, 80)])])
    one = fit_mixture(X, 1, np.random.default_rng(1))[3]
    two = fit_mixture(X, 2, np.random.default_rng(1))[3]
    assert two > one


def test_too_few_rows_is_refused():
    with pytest.raises(ValueError, match="at least twenty complete rows"):
        run_mixture(numbers([("Size", np.arange(5.0))]), {})


def test_people_who_answer_alike_form_a_class():
    res = run_latentclass(answers(), {"starts": 8})
    assert res["values"]["classes"] == 2
    assert res["values"]["clarity"] > 0.5


def test_random_answers_make_one_class():
    assert run_latentclass(answers(strong=False, seed=5), {"starts": 8})["values"]["classes"] == 1


def test_each_class_is_described_by_its_usual_answers():
    t = tab(run_latentclass(answers(), {"starts": 8}), "What each class looks like")
    first = [r for r in t["rows"] if r["label"] == "Q3"]
    assert len(first) == 2
    assert {first[0]["cells"][0], first[1]["cells"][0]} == {"Yes", "No"}


def test_the_class_sizes_are_drawn():
    chart = tab(run_latentclass(answers(), {"starts": 8}), "What each class looks like")["chart"]
    assert chart["kind"] == "bars"
    assert abs(sum(b["value"] for b in chart["bars"]) - 100) < 1e-6


def test_numbers_that_hold_only_a_few_values_count_as_answers():
    rng = np.random.default_rng(6)
    cls = rng.random(200) < 0.5
    cols = []
    for p0, p1 in [(0.8, 0.1), (0.75, 0.2), (0.15, 0.9)]:
        pr = np.where(cls, p1, p0)
        cols.append({"title": f"Item {len(cols) + 1}", "values": [1.0 if rng.random() < q else 0.0 for q in pr]})
    assert run_latentclass({"kind": "multivar", "columns": cols}, {"starts": 8})["values"]["questions"] == 3


def test_too_few_questions_is_refused():
    d = answers()
    d["columns"] = d["columns"][:2]
    with pytest.raises(ValueError, match="at least three questions"):
        run_latentclass(d, {})
