import math
import warnings

import numpy as np
import pytest

from graphstat.crt import clusters_needed, design_effect, icc_anova, icc_interval, run_crt

warnings.filterwarnings("ignore")


def trial(n_clusters=24, effect=3.0, between=2.0, within=5.0, lo=12, hi=28, seed=31, split=False):
    rng = np.random.default_rng(seed)
    rows = []
    for c in range(n_clusters):
        arm = "New programme" if c % 2 else "Usual care"
        u = rng.normal(0, between)
        size = int(rng.integers(lo, hi + 1))
        for j in range(size):
            a = arm if not split else ("New programme" if j % 2 else "Usual care")
            y = 50 + u + (effect if a == "New programme" else 0) + rng.normal(0, within)
            rows.append((float(y), a, f"School {c + 1}"))
    return {"columns": [{"title": "Outcome", "values": [r[0] for r in rows]},
                        {"title": "Group", "values": [], "text": [r[1] for r in rows]},
                        {"title": "Cluster", "values": [], "text": [r[2] for r in rows]}]}


def tab(res, part):
    return next(t for t in res["tabs"] if part in t["title"])


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_the_icc_comes_back_near_the_truth():
    # between 2, within 5: icc = 4 / 29 = 0.138
    t = tab(run_crt(trial(n_clusters=40, seed=3), {"reps": 199}), "clustering costs")
    icc = val(t, "Intraclass correlation")
    assert 0.07 < icc < 0.25
    ci = val(t, "Intraclass correlation", 1)
    assert ci["low"] < icc < ci["high"]


def test_no_clustering_leaves_the_icc_near_zero():
    t = tab(run_crt(trial(between=0.001, effect=0.0, n_clusters=30, seed=4), {"reps": 199}), "clustering costs")
    assert val(t, "Intraclass correlation") < 0.05
    assert val(t, "Design effect") < 1.5


def test_the_design_effect_and_what_the_trial_is_worth_are_reported():
    t = tab(run_crt(trial(), {"reps": 199}), "clustering costs")
    de = val(t, "Design effect")
    assert de > 1.5
    assert val(t, "Worth this many independent subjects") == pytest.approx(val(t, "Subjects") / de, rel=1e-6)


def test_the_design_effect_grows_with_the_spread_of_cluster_sizes():
    even, m1, cv1 = design_effect(0.05, np.array([20.0] * 10))
    uneven, m2, cv2 = design_effect(0.05, np.array([5.0] * 5 + [35.0] * 5))
    assert m1 == m2 == 20
    assert cv1 == 0 and cv2 > 0.5
    assert uneven > even


def test_the_four_answers_sit_side_by_side_and_the_naive_one_is_overconfident():
    t = tab(run_crt(trial(), {"reps": 299}), "What the trial found")
    safe = val(t, "Cluster-level summary (the safe answer)", 1)
    naive = val(t, "Ignoring the clusters (do not report this)", 1)
    assert naive < safe
    assert val(t, "Ignoring the clusters (do not report this)", 2) < val(t, "Cluster-level summary (the safe answer)", 2)


def test_the_mixed_model_agrees_with_the_cluster_level_answer():
    t = tab(run_crt(trial(), {"reps": 199}), "What the trial found")
    a = val(t, "Cluster-level summary (the safe answer)")
    b = val(t, "Random-intercept mixed model")
    assert abs(a - b) < 0.5 * abs(a)
    assert np.isfinite(val(t, "Random-intercept mixed model", 1))


def test_the_permutation_test_follows_what_was_randomised():
    t = tab(run_crt(trial(), {"reps": 999}), "What the trial found")
    p = val(t, "Permutation of the arms between clusters", 2)
    assert 0 < p < 0.1


def test_a_real_effect_is_found_and_no_effect_is_not_claimed():
    big = tab(run_crt(trial(effect=5.0, n_clusters=30, seed=6), {"reps": 199}), "What the trial found")
    none = tab(run_crt(trial(effect=0.0, n_clusters=30, seed=6), {"reps": 199}), "What the trial found")
    assert val(big, "Verdict").startswith("The arms differ")
    assert val(none, "Verdict").startswith("Nothing here says")


def test_the_number_of_clusters_needed_rises_with_the_icc():
    t = tab(run_crt(trial(), {"reps": 199}), "How many clusters")
    row20 = next(r for r in t["rows"] if r["label"] == "20 per cluster")["cells"]
    assert row20[0] <= row20[1] <= row20[2]


def test_the_sample_size_formula_matches_a_hand_computation():
    n = clusters_needed(0.5, 1.0, 20, 0.02, power=0.8, alpha=0.05)
    de = 1 + (20 - 1) * 0.02
    expect = math.ceil(2 * ((1.959963985 + 0.8416212336) ** 2) * 1.0 / 0.25 * de / 20)
    assert n == expect


def test_bigger_clusters_help_less_and_less():
    few = clusters_needed(0.5, 1.0, 10, 0.05)
    many = clusters_needed(0.5, 1.0, 100, 0.05)
    assert many < few
    assert many * 100 > few * 10


def test_the_icc_estimator_agrees_with_its_own_definition_on_balanced_data():
    rng = np.random.default_rng(2)
    k, m = 30, 20
    u = rng.normal(0, 2, k)
    y = np.concatenate([u[c] + rng.normal(0, 5, m) for c in range(k)])
    cl = np.repeat(np.arange(k), m)
    icc, msb, msw, m0, kk, sizes = icc_anova(y, cl, k)
    assert m0 == pytest.approx(m, rel=1e-9)
    assert icc == pytest.approx((msb - msw) / (msb + (m - 1) * msw), rel=1e-9)
    assert kk == k


def test_the_icc_interval_widens_with_fewer_clusters():
    lo_a, hi_a = icc_interval(0.1, 40, 20)
    lo_b, hi_b = icc_interval(0.1, 6, 20)
    assert (hi_b - lo_b) > (hi_a - lo_a)


def test_a_cluster_holding_both_arms_is_flagged():
    t = tab(run_crt(trial(split=True, seed=8), {"reps": 199}), "clustering costs")
    assert "cluster(s) hold subjects from both arms" in val(t, "Careful")


def test_the_chart_shows_one_bar_per_cluster():
    chart = tab(run_crt(trial(), {"reps": 199}), "What the trial found")["chart"]
    assert chart["kind"] == "bars"
    assert len(chart["bars"]) == 24


def test_too_few_clusters_or_arms_are_refused():
    d = trial(n_clusters=2)
    with pytest.raises(ValueError, match="at least four clusters"):
        run_crt(d, {"reps": 99})
    one = trial()
    one["columns"][1]["text"] = ["Only arm"] * len(one["columns"][1]["text"])
    with pytest.raises(ValueError, match="exactly two arms"):
        run_crt(one, {"reps": 99})
