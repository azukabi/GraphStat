import math
import random

import pytest

from graphstat import run


def series(values, x=None):
    data = {"kind": "column", "columns": [{"title": "Reading", "values": list(values)}]}
    if x is not None:
        data["kind"] = "xy"
        data["x"] = list(x)
    return data


def ar1(n=120, phi=0.7, sd=1.0, seed=3):
    rnd = random.Random(seed)
    y, v = [], 0.0
    for _ in range(n):
        v = phi * v + rnd.gauss(0, sd)
        y.append(10 + v)
    return y


def seasonal(n=72, period=12, amp=5.0, slope=0.1, sd=0.5, seed=8):
    rnd = random.Random(seed)
    return [20 + slope * i + amp * math.sin(2 * math.pi * i / period) + rnd.gauss(0, sd) for i in range(n)]


def test_memory_is_found_in_a_series_that_has_it():
    v = run("acf", series(ar1()), {})["values"]
    assert v["acf"][0] > 0.5
    assert v["p"] < 0.001


def test_no_memory_in_independent_readings():
    rnd = random.Random(1)
    v = run("acf", series([rnd.gauss(0, 1) for _ in range(150)]), {})["values"]
    assert abs(v["acf"][0]) < 0.2
    assert v["p"] > 0.05


def test_partial_autocorrelation_cuts_off_after_lag_one():
    v = run("acf", series(ar1(n=300, phi=0.6, seed=12)), {"lags": 6})["values"]
    assert v["pacf"][0] > 0.4
    assert abs(v["pacf"][2]) < 0.2


def test_the_season_and_the_trend_come_back_out():
    v = run("decompose", series(seasonal()), {"period": 12})["values"]
    assert v["seasonStrength"] > 0.8
    assert v["trendStrength"] > 0.3
    assert max(v["season"]) > 3 and min(v["season"]) < -3


def test_a_season_needs_enough_readings():
    with pytest.raises(ValueError, match="at least"):
        run("decompose", series(seasonal(n=15)), {"period": 12})


def test_a_step_is_found_where_it_happens():
    rnd = random.Random(5)
    y = [10 + rnd.gauss(0, 0.5) for _ in range(40)] + [15 + rnd.gauss(0, 0.5) for _ in range(40)]
    v = run("changepoint", series(y), {})["values"]
    assert v["count"] == 1
    assert 38 <= v["changes"][0] <= 43
    assert v["means"][1] - v["means"][0] > 4


def test_no_change_is_reported_in_a_flat_series():
    rnd = random.Random(6)
    v = run("changepoint", series([7 + rnd.gauss(0, 1) for _ in range(80)]), {})["values"]
    assert v["count"] == 0


def test_a_forecast_follows_a_trend():
    y = [5 + 2 * i for i in range(30)]
    v = run("forecast", series(y), {"horizon": 4})["values"]
    assert v["forecast"][0] == pytest.approx(5 + 2 * 30, abs=1.5)
    assert v["forecast"][3] > v["forecast"][0]
    assert v["hi"][3] - v["lo"][3] >= v["hi"][0] - v["lo"][0]


def test_a_seasonal_forecast_repeats_the_shape():
    v = run("forecast", series(seasonal(n=96)), {"horizon": 12, "period": 12, "seasonal": True})["values"]
    assert v["seasonal"] is True
    f = v["forecast"]
    assert max(f) - min(f) > 5


def test_times_come_from_an_xy_table():
    y = [5 + 2 * i for i in range(30)]
    x = [2000 + i for i in range(30)]
    v = run("forecast", series(y, x), {"horizon": 3})["values"]
    assert v["times"][0] == 2030


def test_a_short_series_is_refused():
    with pytest.raises(ValueError, match="six readings"):
        run("acf", series([1, 2, 3]), {})
