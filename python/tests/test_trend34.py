import numpy as np
import pytest

from graphstat.trend import jonckheere, pava, run_trend


def table(pairs, n=8, sd=0.9, seed=21):
    rng = np.random.default_rng(seed)
    dose, val = [], []
    for d, m in pairs:
        for _ in range(n):
            dose.append(float(d))
            val.append(float(rng.normal(m, sd)))
    return {"columns": [{"title": "Response", "values": val}, {"title": "Dose", "values": dose}]}


RISING = [(0, 10.0), (1, 10.1), (3, 10.4), (10, 12.5), (30, 16.0)]
FLAT = [(0, 10.0), (1, 10.0), (3, 10.0), (10, 10.0), (30, 10.0)]


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_pooling_puts_a_dip_back_in_order():
    assert pava([1.0, 3.0, 2.0, 5.0], [1, 1, 1, 1]) == pytest.approx([1.0, 2.5, 2.5, 5.0])
    assert pava([5.0, 2.0, 3.0], [1, 1, 1], increasing=False) == pytest.approx([5.0, 2.5, 2.5])


def test_pooling_leaves_an_ordered_series_alone():
    assert pava([1.0, 2.0, 3.0], [2, 2, 2]) == pytest.approx([1.0, 2.0, 3.0])


def test_the_trend_statistic_is_largest_when_every_group_beats_the_last():
    _, z_up = jonckheere([[1, 2], [3, 4], [5, 6]])
    _, z_flat = jonckheere([[1, 4], [2, 5], [3, 6]])
    assert z_up > z_flat > 0


def test_a_rising_series_is_found():
    res = run_trend(table(RISING), {"reps": 299})
    t = tab(res, "Is there a trend?")
    assert val(t, "P value, one-sided") < 0.001
    assert val(t, "Direction tested") == "rising with the dose"
    assert val(t, "Verdict").startswith("The response moves")


def test_a_flat_series_is_not_called_a_trend():
    t = tab(run_trend(table(FLAT, seed=3), {"reps": 299}), "Is there a trend?")
    assert val(t, "P value, one-sided") > 0.05
    assert val(t, "Verdict").startswith("Nothing here says")


def test_a_falling_series_is_found_too():
    res = run_trend(table([(0, 20.0), (1, 19.0), (3, 16.0), (10, 12.0)], seed=4), {"reps": 299})
    assert res["values"]["direction"] == "down"
    assert res["values"]["p"] < 0.001


def test_the_lowest_dose_with_an_effect_is_named():
    res = run_trend(table(RISING), {"reps": 499})
    assert res["values"]["loel"] == "3"
    assert res["values"]["noel"] == "1"


def test_a_bigger_jump_moves_the_lowest_effective_dose_up():
    res = run_trend(table([(0, 10.0), (1, 10.0), (3, 10.0), (10, 10.05), (30, 16.0)], seed=6), {"reps": 499})
    assert res["values"]["loel"] == "30"


def test_nothing_working_is_said_plainly():
    res = run_trend(table(FLAT, seed=7), {"reps": 299})
    assert res["values"]["loel"] is None
    assert "no lowest effective dose" in val(tab(res, "Lowest dose with an effect"), "Verdict")


def test_the_walk_stops_at_the_first_dose_that_does_nothing():
    t = tab(run_trend(table(RISING), {"reps": 299}), "Lowest dose with an effect")
    tested = [r["label"] for r in t["rows"] if r["label"] in ("1", "3", "10", "30")]
    assert tested == ["1", "3", "10", "30"]
    assert val(t, "30", 5) == "effect"


def test_the_fitted_averages_never_turn_back():
    t = tab(run_trend(table([(0, 10.0), (1, 12.0), (3, 11.0), (10, 15.0)], seed=8), {"reps": 199}), "The fitted shape")
    fitted = [r["cells"][1] for r in t["rows"] if r["label"] in ("0", "1", "3", "10")]
    assert fitted == sorted(fitted)


def test_the_chart_shows_the_measured_and_the_fitted_series():
    chart = tab(run_trend(table(RISING), {"reps": 199}), "The fitted shape")["chart"]
    assert [c["title"] for c in chart["curves"]] == ["Measured average", "Fitted, kept in order"]
    assert len(chart["points"][0]["x"]) == 40


def test_doses_given_as_words_keep_the_order_they_appear_in():
    rng = np.random.default_rng(9)
    names, vals = [], []
    for d, m in [("Control", 5.0), ("Low", 6.0), ("Medium", 8.0), ("High", 12.0)]:
        for _ in range(6):
            names.append(d)
            vals.append(float(rng.normal(m, 0.7)))
    res = run_trend({"columns": [{"title": "Response", "values": vals}, {"title": "Dose", "values": [], "text": names}]}, {"reps": 299})
    assert res["values"]["loel"] in ("Low", "Medium")
    assert res["values"]["p"] < 0.001


def test_the_direction_can_be_fixed():
    res = run_trend(table(RISING), {"reps": 199, "direction": "down"})
    assert res["values"]["direction"] == "down"
    assert res["values"]["p"] > 0.9


def test_two_doses_are_refused():
    with pytest.raises(ValueError, match="at least three doses"):
        run_trend(table([(0, 1.0), (1, 2.0)]), {})


def test_a_single_result_at_a_dose_is_refused():
    with pytest.raises(ValueError, match="at least two results"):
        run_trend(table(RISING, n=1), {})
