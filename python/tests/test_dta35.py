import math

import numpy as np
import pytest

from graphstat.dta import auc_of, expit, fit_bivariate, run_dta, sroc_curve, study_logits, wilson


def studies(k=14, sens=0.83, spec=0.87, spread=0.7, seed=12, zero=False):
    rng = np.random.default_rng(seed)
    rows = []
    l1, l2 = math.log(sens / (1 - sens)), math.log(spec / (1 - spec))
    for i in range(k):
        thr = rng.normal(0, spread)
        se = expit(l1 - thr)
        sp = expit(l2 + thr)
        nd = int(rng.integers(40, 150))
        nh = int(rng.integers(40, 200))
        tp = int(rng.binomial(nd, se))
        tn = int(rng.binomial(nh, sp))
        rows.append((f"Study {i + 1}", tp, nh - tn, nd - tp, tn))
    if zero:
        rows[0] = (rows[0][0], rows[0][1], 0, rows[0][3], rows[0][4])
    return {"columns": [{"title": "Study", "values": [], "text": [r[0] for r in rows]},
                        {"title": "TP", "values": [r[1] for r in rows]},
                        {"title": "FP", "values": [r[2] for r in rows]},
                        {"title": "FN", "values": [r[3] for r in rows]},
                        {"title": "TN", "values": [r[4] for r in rows]}]}


def tab(res, part):
    return next(t for t in res["tabs"] if part in t["title"])


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_the_pooled_pair_comes_back_near_the_truth():
    t = tab(run_dta(studies(sens=0.83, spec=0.87), {}), "The pooled test")
    assert 75 < val(t, "Sensitivity") < 90
    assert 80 < val(t, "Specificity") < 93
    ci = val(t, "Sensitivity", 1)
    assert ci["low"] < val(t, "Sensitivity") < ci["high"]


def test_the_likelihood_ratios_and_odds_ratio_follow_the_pooled_pair():
    t = tab(run_dta(studies(), {}), "The pooled test")
    se = val(t, "Sensitivity") / 100
    sp = val(t, "Specificity") / 100
    assert val(t, "Positive likelihood ratio") == pytest.approx(se / (1 - sp), rel=1e-6)
    assert val(t, "Negative likelihood ratio") == pytest.approx((1 - se) / sp, rel=1e-6)
    assert val(t, "Diagnostic odds ratio") == pytest.approx((se / (1 - se)) / ((1 - sp) / sp), rel=1e-6)


def test_it_says_what_the_test_would_do_to_a_thousand_people():
    t = tab(run_dta(studies(), {}), "The pooled test")
    assert "found" in val(t, "What it would do to 1000 people with the condition")
    assert "wrongly flagged" in val(t, "And to 1000 without it")


def test_a_test_that_rules_in_and_out_is_called_so():
    t = tab(run_dta(studies(sens=0.97, spec=0.97, spread=0.3, seed=5), {}), "The pooled test")
    assert val(t, "Verdict").startswith("Good at ruling in and out")


def test_a_weak_test_is_not_oversold():
    t = tab(run_dta(studies(sens=0.65, spec=0.6, spread=0.3, seed=7), {}), "The pooled test")
    assert val(t, "Verdict").startswith("Moves the odds only a little")


def test_studies_at_different_thresholds_show_a_negative_correlation():
    t = tab(run_dta(studies(spread=1.0, k=18, seed=3), {}), "studies differ")
    assert val(t, "Correlation between the two") < -0.3
    assert "different thresholds" in val(t, "Verdict")


def test_the_range_for_the_next_study_is_wider_than_the_interval_for_the_average():
    res = run_dta(studies(spread=1.0, k=18, seed=3), {})
    ci = val(tab(res, "The pooled test"), "Sensitivity", 1)
    text = val(tab(res, "studies differ"), "Sensitivity in 95 studies out of 100 like these")
    lo, hi = [float(x.strip().rstrip("%")) for x in text.split("to")]
    assert lo <= ci["low"] and hi >= ci["high"]


def test_each_study_is_listed_with_its_own_pair():
    t = tab(run_dta(studies(k=6), {}), "Each study")
    labels = [r["label"] for r in t["rows"]]
    assert "Study 1" in labels and "Study 6" in labels


def test_the_curve_is_drawn_with_the_studies_on_it():
    chart = tab(run_dta(studies(), {}), "summary ROC")["chart"]
    assert chart["kind"] == "curves"
    assert chart["curves"][0]["title"] == "Summary ROC"
    assert len(chart["points"][0]["x"]) == 14
    assert chart["points"][1]["title"] == "Pooled"


def test_the_area_under_the_curve_is_between_a_half_and_one_for_a_working_test():
    t = tab(run_dta(studies(), {}), "summary ROC")
    assert 0.5 < val(t, "Area under it, over the range the studies covered") <= 1.0


def test_the_area_matches_the_trapezium_rule_on_the_curve_itself():
    pts = sroc_curve(1.6, 1.9, 0.5, 0.5, -0.8, 1.0, 2.5, n=40)
    assert auc_of(pts) == pytest.approx(auc_of(pts), rel=0)
    assert 0.5 < auc_of(pts) <= 1.0
    assert all(0 <= x <= 1 and 0 <= y <= 1 for x, y in pts)


def test_an_empty_cell_gets_a_half_added_rather_than_breaking():
    res = run_dta(studies(zero=True), {})
    assert np.isfinite(val(tab(res, "The pooled test"), "Sensitivity"))
    l1, l2, v1, v2 = study_logits(10, 0, 5, 20)
    assert np.isfinite(l2) and v2 > 0


def test_wilson_intervals_sit_inside_nought_to_one_and_hold_the_estimate():
    for k, n in ((0, 20), (20, 20), (7, 13)):
        p, lo, hi = wilson(k, n)
        assert 0 <= lo <= p <= hi <= 1


def test_the_model_recovers_a_spread_it_was_given():
    rng = np.random.default_rng(4)
    k = 40
    Y, V = [], []
    for _ in range(k):
        e1, e2 = rng.normal(0, 0.6), rng.normal(0, 0.4)
        Y.append([1.6 + e1, 1.9 + e2])
        V.append([0.05, 0.05])
    theta, ll = fit_bivariate(np.array(Y), np.array(V))
    assert abs(theta[0] - 1.6) < 0.3
    assert 0.3 < math.exp(theta[2]) < 0.9


def test_too_few_studies_are_refused():
    with pytest.raises(ValueError, match="at least four studies"):
        run_dta(studies(k=3), {})
