import numpy as np
import pytest

from graphstat.recurrent import run_multistate, run_recurrent


def table(**cols):
    out = []
    for t, v in cols.items():
        title = t[0].upper() + t[1:]
        if any(isinstance(x, str) for x in v):
            out.append({"title": title, "values": [], "text": [str(x) for x in v]})
        else:
            out.append({"title": title, "values": [float(x) for x in v]})
    return {"columns": out}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def events(seed=1, n=40, end=5.0, rate_a=1.2, rate_b=0.5):
    rng = np.random.default_rng(seed)
    subj, time, ev, grp = [], [], [], []
    for i in range(n):
        g = "Drug" if i % 2 else "Placebo"
        rate = rate_b if g == "Drug" else rate_a
        t = 0.0
        while True:
            t += rng.exponential(1 / rate)
            if t > end:
                break
            subj.append(f"P{i}"); time.append(round(t, 2)); ev.append(1); grp.append(g)
        subj.append(f"P{i}"); time.append(end); ev.append(0); grp.append(g)
    return table(subject=subj, time=time, event=ev, group=grp)


def test_the_mean_cumulative_function_counts_every_event():
    d = events()
    res = run_recurrent(d, {})
    t = tab(res, "Repeated events")
    assert val(t, "People") == 40
    assert val(t, "Events per person") > 1
    assert abs(val(t, "Events per person") - val(t, "Expected events by time 5 (mean cumulative function)")) < 0.5


def test_the_curve_only_climbs():
    res = run_recurrent(events(), {})
    ys = tab(res, "Expected number of events")["chart"]["curves"][0]["y"]
    assert all(b >= a for a, b in zip(ys, ys[1:]))


def test_a_real_rate_difference_is_found():
    res = run_recurrent(events(), {})
    t = tab(res, "Rate ratio")
    rr = t["rows"][0]
    assert rr["label"] == "Placebo against Drug"
    assert rr["cells"][0] > 1.5
    assert rr["cells"][4] < 0.001


def test_no_difference_when_the_groups_are_alike():
    res = run_recurrent(events(seed=11, rate_a=0.8, rate_b=0.8), {})
    assert tab(res, "Rate ratio")["rows"][0]["cells"][4] > 0.05


def test_clustered_errors_are_wider_than_pretending_each_event_is_a_person():
    # One person with many events must not count as many independent people: the robust standard
    # error keeps the interval honest.
    res = run_recurrent(events(seed=4), {})
    rr = tab(res, "Rate ratio")["rows"][0]
    assert rr["cells"][2] > 0.05


def test_group_table_splits_the_events():
    res = run_recurrent(events(), {})
    t = tab(res, "By group")
    assert [r["label"] for r in t["rows"]] == ["Drug", "Placebo"]
    assert sum(r["cells"][1] for r in t["rows"]) == val(tab(res, "Repeated events"), "Events in all")


def test_too_few_rows_is_explained():
    with pytest.raises(ValueError, match="at least four"):
        run_recurrent(table(subject=["a", "a"], time=[1.0, 2.0], event=[1, 0]), {})


ILLNESS = [
    ("P1", 2.0, "Well", "Ill"), ("P1", 5.0, "Ill", "Well"), ("P1", 10.0, "Well", ""),
    ("P2", 1.0, "Well", "Ill"), ("P2", 4.0, "Ill", "Dead"),
    ("P3", 3.0, "Well", "Ill"), ("P3", 9.0, "Ill", ""),
    ("P4", 6.0, "Well", "Dead"),
    ("P5", 10.0, "Well", ""),
    ("P6", 2.5, "Well", "Ill"), ("P6", 7.0, "Ill", "Well"), ("P6", 10.0, "Well", ""),
]


def states_table(rows=ILLNESS):
    return table(subject=[r[0] for r in rows], time=[r[1] for r in rows], **{"from": [r[2] for r in rows], "to": [r[3] for r in rows]})


def test_every_move_is_counted():
    res = run_multistate(states_table(), {})
    t = tab(res, "Moves between states")
    counts = {r["label"]: r["cells"][0] for r in t["rows"] if "→" in r["label"]}
    assert counts == {"Well → Ill": 4, "Ill → Well": 2, "Ill → Dead": 1, "Well → Dead": 1}
    assert val(t, "People") == 6


def test_the_chances_of_being_somewhere_add_up_to_one():
    res = run_multistate(states_table(), {})
    curves = tab(res, "Where people are")["chart"]["curves"]
    for i in range(len(curves[0]["y"])):
        assert abs(sum(c["y"][i] for c in curves) - 1) < 1e-9


def test_time_spent_adds_up_to_the_follow_up():
    res = run_multistate(states_table(), {})
    t = tab(res, "Where people are")
    spent = sum(r["cells"][1] for r in t["rows"] if r["label"] in ("Well", "Ill", "Dead"))
    assert abs(spent - 10.0) < 1e-6


def test_a_horizon_can_be_set():
    res = run_multistate(states_table(), {"horizon": 5})
    assert val(tab(res, "Moves between states"), "Followed up to") == 5
    spent = sum(r["cells"][1] for r in tab(res, "Where people are")["rows"] if r["label"] in ("Well", "Ill", "Dead"))
    assert abs(spent - 5.0) < 1e-6


def test_states_need_a_move():
    with pytest.raises(ValueError):
        run_multistate(table(subject=["a", "b", "c"], time=[1.0, 2.0, 3.0], **{"from": ["Well", "Well", "Well"], "to": ["", "", ""]}), {})
