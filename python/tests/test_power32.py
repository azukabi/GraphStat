"""0.32: the designs and the questions added to the power calculator."""
import pytest

from graphstat import run


def power(**p):
    q = {"design": "ttest2", "find": "n", "alpha": 0.05, "tails": 2, "power": 0.8}
    q.update(p)
    return run("power", {}, q)


def test_one_group_against_a_known_value_matches_the_textbook():
    # d = 0.5, two-sided alpha 0.05, 80% power: 34 subjects.
    v = power(design="onemean", delta=0.5, sd=1.0)["values"]
    assert v["n"] == 34


def test_one_proportion_against_a_known_one():
    v = power(design="oneprop", p0=0.5, p1=0.65)["values"]
    assert 80 <= v["n"] <= 90
    smaller = power(design="oneprop", p0=0.5, p1=0.8)["values"]
    assert smaller["n"] < v["n"]


def test_predictors_added_to_a_regression_match_the_usual_table():
    # f² = 0.15, 3 predictors tested in a model of 5, 80% power: 77 subjects.
    v = power(design="regress", f2=0.15, tested=3, predictors=5)["values"]
    assert v["n"] == 77


def test_a_bigger_model_needs_a_few_more_subjects():
    small = power(design="regress", f2=0.15, tested=1, predictors=1)["values"]["n"]
    large = power(design="regress", f2=0.15, tested=1, predictors=30)["values"]["n"]
    assert large > small


def test_an_unequal_split_costs_more_people_in_all():
    even = power(design="ttest2", delta=5, sd=10)["values"]
    lopsided = power(design="ttest2", delta=5, sd=10, ratio=3)["values"]
    assert lopsided["n"] < even["n"]          # fewer in the small group
    assert lopsided["total"] > even["total"]  # but more people in all


def test_dropout_is_added_to_what_must_be_recruited():
    out = power(design="ttest2", delta=5, sd=10, dropout=20)
    labels = {r["label"]: r for r in out["tabs"][0]["rows"]}
    assert any("dropout" in s for s in labels)
    recruit = [r for k, r in labels.items() if "dropout" in k][0]
    assert recruit["cells"][0] > out["values"]["total"]


def test_what_a_study_of_this_size_could_have_seen():
    v = power(design="ttest2", find="effect", n=20, sd=10, delta=5)["values"]
    # 20 per group sees about 0.91 SD, so about 9.1 units with an SD of 10.
    assert 8 < v["detect"] < 10
    bigger = power(design="ttest2", find="effect", n=80, sd=10, delta=5)["values"]
    assert bigger["detect"] < v["detect"]


def test_the_detectable_effect_is_given_for_a_correlation_and_a_hazard_ratio():
    r = power(design="corr", find="effect", n=50, r=0.3)["values"]["detect"]
    assert 0.3 < r < 0.45
    hr = power(design="logrank", find="effect", n=100, hr=0.7, pevent=0.6)["values"]["detect"]
    assert 0 < hr < 1


def test_a_design_described_by_its_means_says_so_instead_of_guessing():
    with pytest.raises(ValueError):
        power(design="anova1", find="effect", n=20, means="10, 12, 15", sd=3)


def test_the_plan_is_shown_at_other_effect_sizes_too():
    out = power(design="ttest2", delta=5, sd=10)
    grid = [t for t in out["tabs"] if t["title"] == "At other effect sizes"][0]
    rows = [r for r in grid["rows"] if r.get("cells")]
    assert len(rows) == 5
    ns = [r["cells"][0] for r in rows]
    assert ns == sorted(ns, reverse=True)      # a bigger effect needs fewer people
    assert all(r["cells"][1] > r["cells"][0] for r in rows)   # 90% power costs more than 80%


def test_there_is_a_sentence_to_paste_into_the_protocol():
    out = power(design="ttest2", delta=5, sd=10, dropout=10)
    said = [t for t in out["tabs"] if t["title"] == "How to say it"][0]["rows"][0]["cells"][0]
    assert "80% power" in said and "two-sided" not in said.lower() or "alpha" in said
    assert "recruited" in said


def test_the_older_designs_still_answer_as_they_did():
    assert power(design="ttest2", delta=5, sd=10)["values"]["n"] == 64
    assert power(design="corr", r=0.3)["values"]["n"] == 85
