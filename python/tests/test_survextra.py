import math

import numpy as np
import pytest

from graphstat import run


def tv_data(n=400, hr=0.4, seed=7):
    """Each subject may get a transplant at a random time; the hazard drops after it. Rows are
    periods: before the transplant and after it."""
    rng = np.random.default_rng(seed)
    start, stop, event, state, age = [], [], [], [], []
    base = 0.08
    for _ in range(n):
        a = float(rng.normal(55, 10))
        tx = float(rng.exponential(8)) if rng.random() < 0.6 else None
        # Time to the event before the transplant, and after it at the lower hazard.
        t0 = float(rng.exponential(1 / base))
        cens = float(rng.uniform(5, 60))
        if tx is None or t0 <= tx:
            T = min(t0, cens)
            ev = 1 if t0 <= cens else 0
            start.append(0.0); stop.append(T); event.append(ev); state.append("Waiting"); age.append(a)
        else:
            t1 = tx + float(rng.exponential(1 / (base * hr)))
            T = min(t1, cens)
            if cens <= tx:
                start.append(0.0); stop.append(cens); event.append(0); state.append("Waiting"); age.append(a)
            else:
                start.append(0.0); stop.append(tx); event.append(0); state.append("Waiting"); age.append(a)
                start.append(tx); stop.append(T); event.append(1 if t1 <= cens else 0); state.append("Transplanted"); age.append(a)
    return {"columns": [
        {"title": "Start", "values": start},
        {"title": "Stop", "values": stop},
        {"title": "Event", "values": [float(v) for v in event]},
        {"title": "State", "text": state},
        {"title": "Age", "values": age}]}


def test_time_varying_cox_recovers_the_hazard_ratio():
    v = run("tvcox", tv_data(), {"start": "Start", "stop": "Stop", "event": "Event",
                                 "predictors": ["State", "Age"]})["values"]
    i = v["terms"].index("State[Transplanted]")
    # The hazard falls to 0.4 of the waiting hazard once the transplant happens.
    assert 0.25 < v["hr"][i] < 0.6
    assert v["p"][i] < 0.01
    assert v["events"] > 50


def test_time_varying_cox_needs_periods_that_end_after_they_start():
    d = tv_data(n=40)
    d["columns"][1]["values"] = list(d["columns"][0]["values"])
    with pytest.raises(ValueError, match="At least two events"):
        run("tvcox", d, {"start": "Start", "stop": "Stop", "event": "Event", "predictors": ["Age"]})


def landmark_data(n=300, seed=11):
    """Responders reach their response at a random time; responding itself does nothing to the
    hazard, so the naive split flatters it and the landmark analysis should not."""
    rng = np.random.default_rng(seed)
    T, E, resp, status = [], [], [], []
    for _ in range(n):
        t = float(rng.exponential(12))
        cens = float(rng.uniform(4, 40))
        obs = min(t, cens)
        rt = float(rng.exponential(10))
        reached = rt < obs
        T.append(obs)
        E.append(1.0 if t <= cens else 0.0)
        resp.append(rt if reached else float("nan"))
        status.append("Responder" if reached else "Non-responder")
    return {"columns": [
        {"title": "Time", "values": T},
        {"title": "Event", "values": E},
        {"title": "Status at the end", "text": status},
        {"title": "Time of response", "values": resp}]}


def test_landmark_uses_the_status_at_the_landmark():
    v = run("landmark", landmark_data(), {"time": "Time", "event": "Event", "group": "Status at the end",
                                          "statusTime": "Time of response", "landmark": 6})["values"]
    assert v["landmark"] == 6
    assert v["dropped"] > 0 and v["kept"] > 50
    assert set(v["levels"]) == {"Reached by the landmark", "Not reached by the landmark"}
    # Responding does nothing in this simulation, so the landmark comparison should not find much.
    assert v["p"] > 0.01


def test_landmark_refuses_a_time_with_nobody_left():
    with pytest.raises(ValueError, match="Choose an earlier landmark"):
        run("landmark", landmark_data(n=60), {"time": "Time", "event": "Event",
                                              "group": "Status at the end", "landmark": 1000})


def test_landmark_without_a_status_time_splits_by_the_group_column():
    d = landmark_data()
    v = run("landmark", d, {"time": "Time", "event": "Event", "group": "Status at the end", "landmark": 5})["values"]
    assert set(v["levels"]) == {"Responder", "Non-responder"}


def roc_data(n=400, seed=3):
    rng = np.random.default_rng(seed)
    marker = rng.normal(0, 1, n)
    t = rng.exponential(1 / (0.05 * np.exp(0.9 * marker)))
    cens = rng.uniform(2, 40, size=n)
    obs = np.minimum(t, cens)
    ev = (t <= cens).astype(float)
    return {"columns": [
        {"title": "Time", "values": list(obs)},
        {"title": "Event", "values": list(ev)},
        {"title": "Marker", "values": list(marker)}]}


def test_time_dependent_roc_sees_a_real_marker():
    v = run("tdroc", roc_data(), {"time": "Time", "event": "Event", "marker": "Marker"})["values"]
    assert len(v["auc"]) >= 2
    assert all(a["auc"] > 0.6 for a in v["auc"])
    assert v["best"]["auc"] >= max(a["auc"] for a in v["auc"]) - 1e-9


def test_a_useless_marker_gives_an_area_near_a_half():
    d = roc_data()
    rng = np.random.default_rng(99)
    d["columns"][2]["values"] = list(rng.normal(0, 1, len(d["columns"][0]["values"])))
    v = run("tdroc", d, {"time": "Time", "event": "Event", "marker": "Marker"})["values"]
    assert all(abs(a["auc"] - 0.5) < 0.12 for a in v["auc"])


def test_the_direction_can_be_turned_round():
    d = roc_data()
    up = run("tdroc", d, {"time": "Time", "event": "Event", "marker": "Marker"})["values"]
    down = run("tdroc", d, {"time": "Time", "event": "Event", "marker": "Marker", "higherIsWorse": False})["values"]
    assert up["auc"][0]["auc"] > 0.6 and down["auc"][0]["auc"] < 0.4
    assert math.isclose(up["auc"][0]["auc"] + down["auc"][0]["auc"], 1.0, abs_tol=0.05)


def test_chosen_horizons_are_used():
    v = run("tdroc", roc_data(), {"time": "Time", "event": "Event", "marker": "Marker", "horizons": [5, 10, 20]})["values"]
    assert [a["time"] for a in v["auc"]] == [5, 10, 20]
