import numpy as np
import pytest

from graphstat.beforeafter import run_did, run_its


def panel(effect=6.0, pre_drift=0.0, seed=12, units=20, times=8, start=5):
    rng = np.random.default_rng(seed)
    y, g, t, u = [], [], [], []
    for unit in range(units):
        grp = "Treated" if unit % 2 else "Control"
        base = rng.normal(50, 5)
        for time in range(1, times + 1):
            extra = effect if (grp == "Treated" and time >= start) else 0.0
            drift = pre_drift * time if grp == "Treated" else 0.0
            y.append(base + 0.5 * time + extra + drift + rng.normal(0, 2))
            g.append(grp)
            t.append(float(time))
            u.append(f"U{unit}")
    return {"columns": [
        {"title": "Outcome", "values": y},
        {"title": "Group", "values": [], "text": g},
        {"title": "Time", "values": t},
        {"title": "Unit", "values": [], "text": u},
    ]}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def series(start=12, n=24, jump=-20.0, slope_change=2.0, seed=4):
    rng = np.random.default_rng(seed)
    ts = list(range(1, n + 1))
    ys = [100 + 1.5 * i + ((jump + slope_change * (i - start)) if i >= start else 0.0) + float(rng.normal(0, 3)) for i in ts]
    return {"columns": [{"title": "Time", "values": [float(v) for v in ts]}, {"title": "Outcome", "values": ys}]}


def test_the_difference_in_differences_finds_the_size_of_the_change():
    res = run_did(panel(effect=6.0), {"start": 5, "treated": "Treated"})
    assert 4.5 < res["values"]["did"] < 7.5
    assert res["values"]["p"] < 0.001


def test_a_change_of_nothing_is_not_called_a_change():
    res = run_did(panel(effect=0.0), {"start": 5, "treated": "Treated"})
    assert res["values"]["p"] > 0.05


def test_both_groups_moving_the_same_way_cancels_out():
    # Both groups jump by 6 after the change, so the difference in differences is nothing.
    d = panel(effect=6.0)
    g = d["columns"][1]["text"]
    t = d["columns"][2]["values"]
    d["columns"][0]["values"] = [
        v + (6.0 if (g[i] == "Control" and t[i] >= 5) else 0.0) for i, v in enumerate(d["columns"][0]["values"])
    ]
    res = run_did(d, {"start": 5, "treated": "Treated"})
    assert abs(res["values"]["did"]) < 2.0


def test_the_four_cell_means_and_their_changes_are_shown():
    t = tab(run_did(panel(), {"start": 5, "treated": "Treated"}), "Difference in differences")
    assert abs(val(t, "Treated", 2) - val(t, "Control", 2) - val(t, "Difference in differences")) < 1e-6


def test_drifting_apart_beforehand_is_called_out():
    t = tab(run_did(panel(effect=6.0, pre_drift=1.5), {"start": 5, "treated": "Treated"}), "Before the change")
    assert "already drifting apart" in val(t, "Verdict")


def test_moving_in_step_beforehand_passes_the_check():
    t = tab(run_did(panel(effect=6.0, pre_drift=0.0), {"start": 5, "treated": "Treated"}), "Before the change")
    assert val(t, "Verdict").startswith("Nothing says")  # moving in step


def test_the_standard_errors_are_grouped_by_unit():
    t = tab(run_did(panel(), {"start": 5, "treated": "Treated"}), "Difference in differences")
    assert "grouped by unit" in val(t, "Standard errors")


def test_three_groups_is_refused_with_a_reason():
    d = panel()
    d["columns"][1]["text"] = ["Other" if i % 7 == 0 else g for i, g in enumerate(d["columns"][1]["text"])]
    with pytest.raises(ValueError, match="exactly two groups"):
        run_did(d, {"start": 5})


def test_the_interrupted_series_finds_the_jump_and_the_bend():
    res = run_its(series(jump=-20.0, slope_change=2.0), {"start": 12})
    assert -25 < res["values"]["jump"] < -15
    assert 1.0 < res["values"]["slopeChange"] < 3.0


def test_a_series_with_no_interruption_shows_neither():
    res = run_its(series(jump=0.0, slope_change=0.0), {"start": 12})
    t = tab(res, "Interrupted time series")
    assert val(t, "Jump at the change", 3) > 0.05
    assert val(t, "Change in slope after", 3) > 0.05


def test_where_it_would_have_been_is_compared_with_where_it_is():
    res = run_its(series(), {"start": 12})
    t = tab(res, "Interrupted time series")
    end = val(t, "Where it is at time 24")
    old = val(t, "Where the old path would have put it")
    assert abs((end - old) - res["values"]["difference"]) < 1e-9


def test_the_counterfactual_is_drawn_as_well_as_the_fit():
    chart = tab(run_its(series(), {"start": 12})["tabs"][0] if False else run_its(series(), {"start": 12}), "Interrupted time series")["chart"]
    assert [c["title"] for c in chart["curves"]] == ["Before the change", "After the change", "If nothing had changed"]
    assert chart["points"][0]["title"] == "Readings"


def test_readings_alike_from_one_to_the_next_are_allowed_for():
    t = tab(run_its(series(), {"start": 12}), "Interrupted time series")
    assert "Newey-West" in val(t, "Standard errors")


def test_a_change_outside_the_times_is_refused():
    with pytest.raises(ValueError, match="outside the times"):
        run_its(series(), {"start": 99})


def test_a_missing_change_time_is_asked_for():
    with pytest.raises(ValueError, match="when the change happened"):
        run_its(series(), {})
