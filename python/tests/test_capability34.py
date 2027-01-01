import math

import numpy as np
import pytest

from graphstat.capability import k_one_sided, k_two_sided, rank_interval, run_capability, within_sigma


def table(values, groups=None):
    cols = [{"title": "Value", "values": [float(v) for v in values]}]
    if groups:
        cols.append({"title": "Subgroup", "values": [], "text": list(groups)})
    return {"columns": cols}


def batches(b=20, k=5, mean=50.2, drift=0.25, sd=0.9, seed=9):
    rng = np.random.default_rng(seed)
    vals, grp = [], []
    for i in range(b):
        shift = rng.normal(0, drift)
        for _ in range(k):
            vals.append(float(rng.normal(mean + shift, sd)))
            grp.append(f"Batch {i + 1}")
    return vals, grp


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_the_tolerance_interval_is_wider_than_a_confidence_interval():
    rng = np.random.default_rng(1)
    x = rng.normal(50, 1, 100)
    t = tab(run_capability(table(x), {}), "Where future results will fall")
    lo, hi = val(t, "Normal-based"), val(t, "Normal-based", 1)
    sem = 1.0 / math.sqrt(100)
    assert hi - lo > 4 * 1.96 * sem


def test_asking_for_more_confidence_widens_it():
    rng = np.random.default_rng(2)
    x = rng.normal(0, 1, 60)
    a = tab(run_capability(table(x), {"confidence": 0.9}), "Where future results will fall")
    b = tab(run_capability(table(x), {"confidence": 0.99}), "Where future results will fall")
    assert val(b, "Normal-based", 1) - val(b, "Normal-based") > val(a, "Normal-based", 1) - val(a, "Normal-based")


def test_the_factor_shrinks_towards_z_as_the_sample_grows():
    assert k_two_sided(20, 0.95, 0.95) > k_two_sided(500, 0.95, 0.95) > 1.96
    assert abs(k_two_sided(100000, 0.95, 0.95) - 1.96) < 0.05


def test_one_limit_needs_a_smaller_factor_than_two():
    assert k_one_sided(50, 0.95, 0.95) < k_two_sided(50, 0.95, 0.95)


def test_the_distribution_free_interval_comes_in_from_each_end():
    rng = np.random.default_rng(3)
    x = np.sort(rng.normal(0, 1, 200))
    got = rank_interval(x, 0.9, 0.95)
    assert got is not None
    lo, hi, keep = got
    assert keep >= 1 and lo == x[keep - 1] and hi == x[-keep]


def test_a_small_sample_cannot_give_a_distribution_free_interval():
    assert rank_interval(np.arange(20.0), 0.99, 0.95) is None
    t = tab(run_capability(table(np.random.default_rng(4).normal(0, 1, 20)), {}), "Where future results will fall")
    assert "Not possible with 20 results" in val(t, "Distribution-free")


def test_skewed_data_is_called_out():
    x = np.random.default_rng(5).lognormal(0, 1.0, 120)
    t = tab(run_capability(table(x), {}), "Where future results will fall")
    assert "do not look normal" in val(t, "Watch out")


def test_capability_waits_for_the_limits():
    t = tab(run_capability(table(np.random.default_rng(6).normal(0, 1, 40)), {}), "Capability")
    assert "Type the limits" in val(t, "No specification limits")


def test_cp_and_cpk_agree_when_the_process_sits_in_the_middle():
    vals, grp = batches(drift=0.0, mean=50.0)
    t = tab(run_capability(table(vals, grp), {"lower": 46, "upper": 54}), "Capability")
    assert abs(val(t, "Cp (would it fit at all)") - val(t, "Cpk (does it fit where it sits)")) < 0.15


def test_an_off_centre_process_loses_cpk_but_keeps_cp():
    vals, grp = batches(drift=0.0, mean=52.5)
    t = tab(run_capability(table(vals, grp), {"lower": 46, "upper": 54}), "Capability")
    assert val(t, "Cp (would it fit at all)") - val(t, "Cpk (does it fit where it sits)") > 0.4
    assert "off centre" in val(t, "Verdict")


def test_a_wide_spread_is_called_not_capable():
    vals, grp = batches(sd=3.0, drift=0.0, mean=50.0)
    t = tab(run_capability(table(vals, grp), {"lower": 46, "upper": 54}), "Capability")
    assert val(t, "Verdict").startswith("Not capable")


def test_the_short_term_spread_comes_from_the_subgroups():
    vals, grp = batches(drift=2.0, sd=0.5)
    t = tab(run_capability(table(vals, grp), {"lower": 40, "upper": 60}), "Capability")
    assert "average range of 20 subgroups" in val(t, "Taken from")
    assert val(t, "Short-term spread (SD)") < val(t, "Long-term spread (SD)")


def test_a_process_that_shifts_between_subgroups_is_flagged():
    vals, grp = batches(drift=2.5, sd=0.4)
    t = tab(run_capability(table(vals, grp), {"lower": 40, "upper": 60}), "Capability")
    assert "shifts between subgroups" in val(t, "Watch out")


def test_single_readings_use_the_moving_range():
    s, how = within_sigma([1.0, 2, 3, 4, 5], None)
    assert "moving range" in how
    assert abs(s - 1 / 1.128) < 1e-9


def test_cpm_takes_the_target_into_account():
    vals, grp = batches(drift=0.0, mean=52.0)
    plain = tab(run_capability(table(vals, grp), {"lower": 46, "upper": 54}), "Capability")
    with_t = tab(run_capability(table(vals, grp), {"lower": 46, "upper": 54, "target": 50}), "Capability")
    assert val(with_t, "Cpm (counts drift from the target as well)") < val(plain, "Pp")


def test_how_much_falls_outside_is_counted_and_predicted():
    vals, grp = batches(sd=2.0, drift=0.0, mean=50.0)
    t = tab(run_capability(table(vals, grp), {"lower": 48, "upper": 52}), "Capability")
    assert val(t, "Below the lower limit, seen") > 5
    assert val(t, "Expected outside, per million") > 1000


def test_limits_the_wrong_way_round_are_refused():
    with pytest.raises(ValueError, match="below the upper one"):
        run_capability(table(np.random.default_rng(7).normal(0, 1, 30)), {"lower": 10, "upper": 1})


def test_too_few_results_is_refused():
    with pytest.raises(ValueError, match="at least ten results"):
        run_capability(table([1.0, 2, 3]), {})
