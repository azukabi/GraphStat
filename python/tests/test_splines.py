import math
import random

import pytest

from graphstat import run


def xy(xs, series):
    """An XY table: one X column and one column per data set."""
    cols = [{"title": name, "values": vals} for name, vals in series]
    return {"kind": "xy", "x": xs, "columns": cols}


def bell(n=40, seed=3, noise=0.4):
    rnd = random.Random(seed)
    xs = [i / (n - 1) * 10 for i in range(n)]
    ys = [10 * math.exp(-((x - 6) ** 2) / 6) + rnd.gauss(0, noise) for x in xs]
    return xs, ys


def test_it_finds_the_peak_of_a_hump():
    xs, ys = bell()
    v = run("pspline", xy(xs, [("Response", ys)]), {})["values"]
    assert abs(v["peak"] - 6) < 0.8


def test_a_straight_run_of_points_is_not_called_bent():
    xs = [i / 2 for i in range(24)]
    rnd = random.Random(5)
    ys = [2 + 1.5 * x + rnd.gauss(0, 0.3) for x in xs]
    v = run("pspline", xy(xs, [("Line", ys)]), {})["values"]
    assert v["bendP"] > 0.05


def test_a_hump_is_called_bent():
    xs, ys = bell()
    v = run("pspline", xy(xs, [("Hump", ys)]), {})["values"]
    assert v["bendP"] < 0.001
    assert v["bendy"] == ["Hump"]


def test_more_smoothing_makes_a_simpler_curve():
    xs, ys = bell(noise=1.2, seed=8)
    loose = run("pspline", xy(xs, [("R", ys)]), {"smooth": 0})["values"]["edf"]
    tight = run("pspline", xy(xs, [("R", ys)]), {"smooth": 1e6})["values"]["edf"]
    assert tight < loose
    assert tight < 2.5


def test_the_curve_comes_with_a_band_when_there_is_one_data_set():
    xs, ys = bell()
    chart = run("pspline", xy(xs, [("R", ys)]), {})["tabs"][0]["chart"]
    titles = [c["title"] for c in chart["curves"]]
    assert titles == ["R", "R: lower", "R: upper"]
    lo = chart["curves"][1]["y"]
    hi = chart["curves"][2]["y"]
    assert all(a < b for a, b in zip(lo, hi))


def test_two_data_sets_each_get_their_own_curve():
    xs, ys = bell()
    other = [v * 0.5 for v in ys]
    out = run("pspline", xy(xs, [("A", ys), ("B", other)]), {})
    assert [c["title"] for c in out["tabs"][0]["chart"]["curves"]] == ["A", "B"]
    assert len(out["values"]["sets"]) == 2


def test_the_halfway_point_of_a_rising_curve_sits_in_the_middle():
    rnd = random.Random(2)
    xs = [i / 3 for i in range(31)]
    ys = [10 / (1 + math.exp(-(x - 5))) + rnd.gauss(0, 0.2) for x in xs]
    v = run("pspline", xy(xs, [("Rise", ys)]), {})["values"]
    assert 4 < v["half"] < 6


def test_doses_can_be_fitted_on_a_log_axis():
    rnd = random.Random(4)
    xs = [10 ** (i / 4 - 2) for i in range(24)]
    ys = [100 / (1 + (0.1 / x) ** 1.3) + rnd.gauss(0, 2) for x in xs]
    v = run("pspline", xy(xs, [("Dose"), ] and [("Dose", ys)]), {"logX": True})["values"]
    assert v["logX"] is True
    assert 0.02 < v["half"] < 0.5


def test_too_few_points_are_refused():
    with pytest.raises(ValueError):
        run("pspline", xy([1.0, 2.0, 3.0], [("R", [1.0, 2.0, 3.0])]), {})


def test_a_table_of_groups_is_refused():
    with pytest.raises(ValueError):
        run("pspline", {"columns": [{"title": "A", "values": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]}]}, {})
