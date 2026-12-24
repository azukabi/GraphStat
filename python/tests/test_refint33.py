import math

import numpy as np
import pytest

from graphstat.refint import robust_centre, run_refint


def table(values, groups=None):
    cols = [{"title": "Value", "values": [float(v) for v in values]}]
    if groups:
        cols.append({"title": "Group", "values": [], "text": [str(g) for g in groups]})
    return {"columns": cols}


def tab(res, title=None):
    return res["tabs"][0] if title is None else next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def normal(n=200, mean=140.0, sd=12.0, seed=3):
    return list(np.random.default_rng(seed).normal(mean, sd, n))


def test_a_normal_sample_gives_about_mean_plus_minus_two_sd():
    res = run_refint(table(normal()), {})
    lo, hi = res["values"]["low"], res["values"]["high"]
    assert 110 < lo < 122
    assert 158 < hi < 170


def test_a_big_sample_uses_the_rank_method():
    res = run_refint(table(normal(n=200)), {})
    assert res["values"]["method"].startswith("Rank-based")
    assert "120 results or more" in val(tab(res), "How firm is it")


def test_a_small_sample_uses_the_robust_method_and_says_so():
    res = run_refint(table(normal(n=30)), {})
    assert res["values"]["method"].startswith("Robust")
    assert "120" in val(tab(res), "How firm is it")


def test_a_middling_sample_is_parametric():
    res = run_refint(table(normal(n=60)), {})
    assert res["values"]["method"].startswith("Parametric")


def test_the_method_can_be_chosen():
    d = table(normal(n=200))
    assert run_refint(d, {"method": "parametric"})["values"]["method"].startswith("Parametric")
    assert run_refint(d, {"method": "robust"})["values"]["method"].startswith("Robust")


def test_each_limit_gets_a_confidence_interval_around_it():
    res = run_refint(table(normal()), {})
    lo_ci = res["values"]["lowCI"]
    hi_ci = res["values"]["highCI"]
    assert lo_ci[0] <= res["values"]["low"] <= lo_ci[1]
    assert hi_ci[0] <= res["values"]["high"] <= hi_ci[1]


def test_a_skewed_sample_is_worked_out_on_the_logarithm():
    x = list(np.random.default_rng(5).lognormal(3.0, 0.6, 60))
    res = run_refint(table(x), {"method": "parametric"})
    assert "logarithm" in res["values"]["method"]
    assert res["values"]["low"] > 0
    assert any("skewed" in str(r["cells"][0]) for r in tab(res)["rows"] if r["label"] == "Note")


def test_about_five_percent_of_the_sample_falls_outside():
    res = run_refint(table(normal(n=400)), {})
    t = tab(res, "Checks")
    outside = val(t, "Below the lower limit") + val(t, "Above the upper limit")
    assert 10 <= outside <= 30


def test_groups_that_differ_a_lot_are_told_to_split():
    g = ["Men" if i % 2 else "Women" for i in range(240)]
    x = [v + (10 if g[i] == "Men" else 0) for i, v in enumerate(normal(n=240))]
    t = tab(run_refint(table(x, g), {}), "By group")
    assert val(t, "Verdict").startswith("Give each group")
    assert val(t, "Harris and Boyd's z*") > val(t, "Above this, split them")


def test_groups_that_barely_differ_keep_one_interval():
    g = ["Men" if i % 2 else "Women" for i in range(240)]
    x = [v + (0.3 if g[i] == "Men" else 0) for i, v in enumerate(normal(n=240))]
    t = tab(run_refint(table(x, g), {}), "By group")
    assert val(t, "Verdict").startswith("One interval")


def test_a_wild_value_is_flagged_with_what_it_costs():
    x = normal(n=150) + [400.0]
    t = tab(run_refint(table(x), {}), "Checks")
    assert val(t, "Values more than three box-widths beyond the quartiles") == 1
    assert "to" in val(t, "Without them the limits would be")


def test_robust_centre_ignores_a_wild_value():
    x = np.array(normal(n=40) + [900.0])
    T, S = robust_centre(x)
    assert abs(T - 140) < 6
    assert S < 25


def test_too_few_results_is_explained():
    with pytest.raises(ValueError, match="at least 20"):
        run_refint(table([1.0, 2.0, 3.0]), {})
