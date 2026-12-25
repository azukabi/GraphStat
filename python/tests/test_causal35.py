import numpy as np
import pytest

from graphstat.causal import first_stage_f, local_linear, rd_bandwidth, run_iv, run_rdd, triangular


def iv_data(n=600, effect=1.5, strength=0.8, confound=0.9, seed=9, second=False, bad=0.0):
    rng = np.random.default_rng(seed)
    u = rng.normal(0, 1, n)
    z = rng.normal(0, 1, n)
    z2 = rng.normal(0, 1, n)
    d = strength * z + (0.6 * z2 if second else 0) + confound * u + rng.normal(0, 0.5, n)
    y = effect * d + 1.2 * u + bad * z2 + rng.normal(0, 1, n)
    cols = [{"title": "Outcome", "values": [float(v) for v in y]},
            {"title": "Treatment", "values": [float(v) for v in d]},
            {"title": "Instrument", "values": [float(v) for v in z]}]
    if second:
        cols.append({"title": "Instrument 2", "values": [float(v) for v in z2]})
    return {"columns": cols}


def rd_data(n=500, jump=4.0, slope=0.3, crowd=False, seed=9, noise=1.5):
    rng = np.random.default_rng(seed)
    x = rng.uniform(-10, 10, n)
    if crowd:
        x = np.where((x < 0) & (rng.random(n) < 0.6), -x, x)
    y = 2 + slope * x + jump * (x >= 0) + rng.normal(0, noise, n)
    return {"columns": [{"title": "Outcome", "values": [float(v) for v in y]},
                        {"title": "Running", "values": [float(v) for v in x]}]}


def tab(res, part):
    return next(t for t in res["tabs"] if part in t["title"])


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_two_stage_least_squares_finds_the_real_effect_where_plain_regression_cannot():
    t = tab(run_iv(iv_data(effect=1.5), {}), "What the treatment does")
    iv = val(t, "Two-stage least squares")
    ols = val(t, "Ordinary regression, for comparison")
    assert 1.3 < iv < 1.7
    assert ols > iv + 0.3
    ci = val(t, "Two-stage least squares", 3)
    assert ci["low"] < 1.5 < ci["high"]


def test_the_interval_is_wider_than_the_plain_regressions():
    t = tab(run_iv(iv_data(), {}), "What the treatment does")
    assert val(t, "Two-stage least squares", 1) > val(t, "Ordinary regression, for comparison", 1)


def test_a_strong_instrument_passes_the_strength_check():
    t = tab(run_iv(iv_data(strength=0.8), {}), "Does the instrument hold")
    assert val(t, "F for the instruments in the first stage") > 10
    assert val(t, "Verdict").startswith("Strong enough")


def test_a_weak_instrument_is_called_weak():
    t = tab(run_iv(iv_data(strength=0.03, n=300, seed=4), {}), "Does the instrument hold")
    assert val(t, "F for the instruments in the first stage") < 10
    assert "Weak instrument" in val(t, "Verdict")


def test_no_hidden_confounding_leaves_the_two_answers_agreeing():
    res = run_iv(iv_data(confound=0.0, seed=31), {})
    t = tab(res, "Does the instrument hold")
    assert val(t, "Test", 2) > 0.05
    assert val(tab(res, "What the treatment does"), "Verdict").startswith("The two answers agree")


def test_two_instruments_that_agree_pass_the_sargan_test():
    rows = tab(run_iv(iv_data(second=True), {}), "Does the instrument hold")["rows"]
    verdicts = [r["cells"][0] for r in rows if r["label"] == "Verdict"]
    assert any(v.startswith("They tell the same story") for v in verdicts)


def test_an_instrument_with_its_own_path_to_the_outcome_is_caught():
    rows = tab(run_iv(iv_data(second=True, bad=1.2, seed=6), {}), "Does the instrument hold")["rows"]
    verdicts = [r["cells"][0] for r in rows if r["label"] == "Verdict"]
    assert any(v.startswith("They disagree") for v in verdicts)


def test_the_first_stage_is_shown_row_by_row():
    t = tab(run_iv(iv_data(), {}), "The first stage")
    labels = [r["label"] for r in t["rows"]]
    assert "Instrument" in labels and "Constant" in labels


def test_the_first_stage_f_matches_a_hand_computed_one():
    rng = np.random.default_rng(2)
    z = rng.normal(0, 1, 200)
    d = 0.5 * z + rng.normal(0, 1, 200)
    f, q, df2, p = first_stage_f(d, z.reshape(-1, 1), np.zeros((200, 0)))
    r = np.corrcoef(z, d)[0, 1]
    expect = (r * r / (1 - r * r)) * (200 - 2)
    assert f == pytest.approx(expect, rel=1e-6)
    assert q == 1 and df2 == 198


def test_too_few_rows_for_an_instrument_are_refused():
    d = iv_data(n=15)
    with pytest.raises(ValueError, match="at least twenty complete rows"):
        run_iv(d, {})


def test_the_jump_at_the_cutoff_comes_back_near_the_truth():
    t = tab(run_rdd(rd_data(jump=4.0), {}), "The jump at the cutoff")
    est = val(t, "The jump")
    assert 3.3 < est < 4.7
    assert val(t, "The jump", 2) < 0.001
    assert val(t, "Verdict").startswith("The outcome jumps")


def test_no_jump_is_not_invented():
    t = tab(run_rdd(rd_data(jump=0.0, seed=17), {}), "The jump at the cutoff")
    assert val(t, "The jump", 2) > 0.05
    assert val(t, "Verdict").startswith("No jump")


def test_a_cutoff_somewhere_other_than_zero_is_handled():
    d = rd_data(jump=3.0)
    d["columns"][1]["values"] = [v + 50 for v in d["columns"][1]["values"]]
    t = tab(run_rdd(d, {"cutoff": 50}), "The jump at the cutoff")
    assert 2.3 < val(t, "The jump") < 3.7


def test_the_jump_is_shown_at_several_bandwidths():
    t = tab(run_rdd(rd_data(), {}), "other windows")
    labels = [r["label"] for r in t["rows"]]
    assert "0.5 \u00d7 the bandwidth" in labels and "2 \u00d7 the bandwidth" in labels


def test_the_pretend_cutoffs_do_not_pick_up_the_real_jump():
    t = tab(run_rdd(rd_data(jump=4.0), {}), "Checks on the design")
    assert val(t, "Verdict", 0).startswith("The two sides are evenly filled")
    verdicts = [r["cells"][0] for r in t["rows"] if r["label"] == "Verdict"]
    assert verdicts[-1].startswith("None of the pretend cutoffs")


def test_crowding_on_one_side_of_the_cutoff_is_reported():
    t = tab(run_rdd(rd_data(crowd=True, n=700, seed=3), {}), "Checks on the design")
    assert val(t, "P value for an even split") < 0.05
    assert val(t, "Verdict").startswith("One side is crowded")


def test_the_picture_has_a_line_each_side_and_the_binned_averages():
    chart = tab(run_rdd(rd_data(), {}), "The jump at the cutoff")["chart"]
    assert chart["kind"] == "curves"
    assert [c["title"] for c in chart["curves"]] == ["Below the cutoff", "Above the cutoff"]
    assert len(chart["points"][0]["x"]) > 5


def test_the_kernel_and_the_local_line_behave():
    assert triangular(np.array([0.0, 0.5, 1.0, 2.0])).tolist() == [1.0, 0.5, 0.0, 0.0]
    x = np.linspace(-1, 1, 101)
    y = 3 + 2 * x
    at, se, n = local_linear(x, y, 1.0, "right")
    assert at == pytest.approx(3.0, abs=1e-8)
    assert n > 10


def test_the_bandwidth_keeps_enough_rows_on_each_side():
    rng = np.random.default_rng(1)
    x = rng.uniform(-10, 10, 300)
    h = rd_bandwidth(x, x * 0)
    assert np.sum((x < 0) & (x > -h)) >= 20
    assert np.sum((x >= 0) & (x < h)) >= 20


def test_too_few_rows_on_one_side_are_refused():
    d = rd_data(n=200)
    d["columns"][1]["values"] = [abs(v) + 1 for v in d["columns"][1]["values"]]
    with pytest.raises(ValueError, match="ten rows on each side"):
        run_rdd(d, {})
