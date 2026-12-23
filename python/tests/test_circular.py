import math
import random

import pytest

from graphstat import run


def bearings(center=40, spread=4.0, n=60, seed=11, unit=360.0):
    rnd = random.Random(seed)
    out = []
    for _ in range(n):
        a = rnd.vonmisesvariate(math.radians(center / 360 * 360), spread) * 180 / math.pi
        out.append(round(a % 360 / 360 * unit, 3))
    return out


def table(groups, unit=360.0, **kw):
    g, a = [], []
    for name, center in groups.items():
        vals = bearings(center=center, unit=unit, **kw)
        g += [name] * len(vals)
        a += vals
    cols = [{"title": "Angle", "values": a}]
    if len(groups) > 1 or list(groups) != ["All"]:
        cols.insert(0, {"title": "Group", "values": [], "text": g})
    return {"columns": cols}


def test_the_mean_direction_comes_back():
    v = run("circular", table({"All": 40}), {})["values"]
    assert abs(v["mean"] - 40) < 12
    assert v["R"] > 0.7


def test_readings_either_side_of_zero_average_near_zero():
    vals = [358, 359, 0.5, 1, 2, 357, 3, 359.5, 0.2, 1.5]
    v = run("circular", {"columns": [{"title": "Angle", "values": vals}]}, {})["values"]
    assert v["mean"] > 355 or v["mean"] < 5   # not the 180 an ordinary mean would give


def test_a_preferred_direction_is_found():
    v = run("circular", table({"All": 90}), {})["values"]
    assert v["p"] < 0.001


def test_readings_spread_evenly_are_not_called_directional():
    vals = [i * 7.2 for i in range(50)]
    v = run("circular", {"columns": [{"title": "Angle", "values": vals}]}, {})["values"]
    assert v["R"] < 0.1
    assert v["p"] > 0.2


def test_groups_pointing_different_ways_are_told_apart():
    v = run("circular", table({"Spring": 40, "Autumn": 220}), {})["values"]
    assert v["compareP"] < 0.001


def test_groups_pointing_the_same_way_are_not():
    v = run("circular", table({"A": 40, "B": 40}, seed=3), {})["values"]
    assert v["compareP"] > 0.05


def test_times_of_day_use_a_twenty_four_hour_circle():
    hours = [23.5, 23.9, 0.2, 0.6, 1.0, 23.0, 0.9, 23.7, 0.4, 1.2]
    v = run("circular", {"columns": [{"title": "Angle", "values": hours}]}, {"unit": "hours"})["values"]
    assert v["mean"] > 23 or v["mean"] < 1
    assert v["unit"] == "hours"


def test_the_rose_diagram_is_drawn():
    out = run("circular", table({"Spring": 40, "Autumn": 220}), {"bins": 12})
    ch = out["tabs"][0]["chart"]
    assert ch["kind"] == "rose"
    assert len(ch["series"]) == 2
    assert len(ch["series"][0]["bars"]) == 12
    assert sum(b["count"] for b in ch["series"][0]["bars"]) == 60


def test_an_expected_direction_can_be_tested():
    out = run("circular", table({"All": 90}), {"expected": 90})
    tab = [t for t in out["tabs"] if t["title"] == "Is there a direction?"][0]
    p = [r["cells"][1] for r in tab["rows"] if "pointing towards" in r["label"]][0]
    assert p < 0.001


def test_two_readings_are_not_enough():
    with pytest.raises(ValueError, match="three readings"):
        run("circular", {"columns": [{"title": "Angle", "values": [10, 20]}]}, {})
