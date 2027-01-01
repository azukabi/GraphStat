import math

import numpy as np
import pytest

from graphstat.flexsurv import choose_knots, rcs_basis, run_flexsurv, run_frailty


def weibull_data(n=300, shape=1.5, scale=12.0, beta=0.5, seed=3, censor=40.0, groups=True):
    rng = np.random.default_rng(seed)
    g = rng.integers(0, 2, n)
    lam = np.exp(beta * g)
    t = scale * ((-np.log(rng.random(n)) / lam) ** (1 / shape))
    c = rng.exponential(censor, n)
    cols = [{"title": "Time", "values": [float(min(a, b)) for a, b in zip(t, c)]},
            {"title": "Event", "values": [int(a <= b) for a, b in zip(t, c)]}]
    if groups:
        cols.append({"title": "Group", "values": [], "text": ["Drug" if x else "Control" for x in g]})
    return {"columns": cols}


def bent_data(n=400, seed=4):
    """Times with an early rush and a late wave: no Weibull can hold both."""
    rng = np.random.default_rng(seed)
    early = rng.weibull(0.6, n) * 2.0
    late = 10 + rng.weibull(3.0, n) * 6.0
    t = np.where(rng.random(n) < 0.45, early, late)
    return {"columns": [{"title": "Time", "values": [float(max(x, 1e-3)) for x in t]},
                        {"title": "Event", "values": [1] * n}]}


def cluster_data(nc=40, per=30, theta=0.5, beta=0.7, shape=1.5, scale=12.0, seed=11, censor=None):
    rng = np.random.default_rng(seed)
    frail = rng.gamma(1 / theta, theta, nc) if theta > 0 else np.ones(nc)
    rows = []
    for c in range(nc):
        for j in range(per):
            g = j % 2
            lam = frail[c] * math.exp(beta * g)
            t = scale * ((-math.log(rng.random()) / lam) ** (1 / shape))
            e = 1
            if censor:
                cc = rng.exponential(censor)
                t, e = min(t, cc), int(t <= cc)
            rows.append((t, e, "Drug" if g else "Control", f"Site {c + 1}"))
    return {"columns": [{"title": "Time", "values": [float(r[0]) for r in rows]},
                        {"title": "Event", "values": [int(r[1]) for r in rows]},
                        {"title": "Group", "values": [], "text": [r[2] for r in rows]},
                        {"title": "Cluster", "values": [], "text": [r[3] for r in rows]}]}


def tab(res, part):
    return next(t for t in res["tabs"] if part in t["title"])


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_the_spline_basis_and_its_slope_agree_with_each_other():
    knots = np.array([0.0, 1.0, 2.0, 3.0])
    x = np.array([0.5, 1.5, 2.5])
    Z, dZ = rcs_basis(x, knots)
    h = 1e-6
    Z1, _ = rcs_basis(x + h, knots)
    Z0, _ = rcs_basis(x - h, knots)
    assert np.allclose((Z1 - Z0) / (2 * h), dZ, atol=1e-4)


def test_the_knots_sit_at_the_first_event_the_last_and_the_quantiles_between():
    x = np.log(np.arange(1, 101, dtype=float))
    k0 = choose_knots(x, 0)
    assert len(k0) == 2 and k0[0] == x.min() and k0[-1] == x.max()
    k2 = choose_knots(x, 2)
    assert len(k2) == 4
    assert k2[0] < k2[1] < k2[2] < k2[3]


def test_a_weibull_shape_needs_no_interior_knot():
    res = run_flexsurv(weibull_data(seed=8, groups=False), {})
    t = tab(res, "flexible")
    assert val(t, "Interior knots chosen") == 0
    assert val(t, "Verdict").startswith("A plain Weibull")


def test_a_bent_curve_earns_its_knots():
    res = run_flexsurv(bent_data(), {})
    t = tab(res, "flexible")
    assert val(t, "Interior knots chosen") >= 1
    assert val(t, "Verdict").startswith("The data want a bend")


def test_the_hazard_ratio_comes_back_near_the_truth():
    t = tab(run_flexsurv(weibull_data(n=600, beta=math.log(2), seed=12), {}), "groups compare")
    hr = val(t, "Drug against Control")
    ci = val(t, "Drug against Control", 1)
    assert 1.6 < hr < 2.5
    assert ci["low"] < hr < ci["high"]
    assert val(t, "Drug against Control", 2) < 0.001


def test_no_difference_is_not_claimed():
    t = tab(run_flexsurv(weibull_data(n=400, beta=0.0, seed=21), {}), "groups compare")
    assert val(t, "Drug against Control", 2) > 0.05


def test_the_curve_can_be_read_at_any_time_and_falls():
    res = run_flexsurv(weibull_data(groups=False, seed=8), {})
    chart = tab(res, "fitted curve")["chart"]
    assert chart["kind"] == "curves"
    y = chart["curves"][0]["y"]
    assert y[0] > y[-1]
    assert all(a >= b - 1e-9 for a, b in zip(y, y[1:]))


def test_the_number_of_knots_can_be_fixed_by_hand():
    t = tab(run_flexsurv(bent_data(), {"knots": 1}), "flexible")
    assert val(t, "Interior knots chosen") == 1


def test_too_few_subjects_or_events_are_refused():
    with pytest.raises(ValueError, match="at least twenty subjects"):
        run_flexsurv({"columns": [{"title": "Time", "values": [1.0] * 10}, {"title": "Event", "values": [1] * 10}]}, {})
    d = weibull_data(n=60, seed=5)
    d["columns"][1]["values"] = [0] * 60
    with pytest.raises(ValueError, match="had the event"):
        run_flexsurv(d, {})


def test_clusters_that_differ_are_found():
    t = tab(run_frailty(cluster_data(theta=0.6), {}), "clusters differ")
    assert val(t, "Frailty variance") > 0.2
    assert val(t, "P value") < 0.05
    assert val(t, "Verdict").startswith("The clusters really do differ")
    assert 0 < val(t, "Kendall's tau (agreement within a cluster)") < 1


def test_clusters_that_are_alike_are_left_alone():
    t = tab(run_frailty(cluster_data(theta=0.0001, nc=25, per=20, seed=19), {}), "clusters differ")
    assert val(t, "Frailty variance") < 0.15
    assert val(t, "Verdict").startswith("Nothing here says")


def test_the_within_cluster_hazard_ratio_comes_back_near_the_truth():
    t = tab(run_frailty(cluster_data(beta=0.7), {}), "within a cluster")
    hr = val(t, "Drug against Control")
    assert 1.6 < hr < 2.5
    assert val(t, "Drug against Control", 2) < 0.001


def test_the_baseline_shape_says_which_way_the_risk_moves():
    up = tab(run_frailty(cluster_data(shape=2.0), {}), "baseline")
    down = tab(run_frailty(cluster_data(shape=0.7, seed=13), {}), "baseline")
    assert val(up, "Weibull shape") > 1.3
    assert val(up, "What the shape says").startswith("The risk rises")
    assert val(down, "What the shape says").startswith("The risk falls")


def test_frailty_works_with_censored_subjects_too():
    t = tab(run_frailty(cluster_data(censor=20.0, seed=7), {}), "clusters differ")
    assert val(t, "Events") < val(t, "Subjects")
    assert val(t, "Frailty variance") > 0


def test_too_few_clusters_are_refused():
    d = cluster_data(nc=2, per=20)
    with pytest.raises(ValueError, match="at least three clusters"):
        run_frailty(d, {})
