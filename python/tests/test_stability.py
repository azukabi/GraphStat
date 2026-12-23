import numpy as np
import pytest

from graphstat import run


def stability(slopes=(-0.22, -0.25, -0.20), starts=(100.5, 99.8, 100.2), sd=0.35, seed=6,
              times=(0, 3, 6, 9, 12, 18, 24)):
    rng = np.random.default_rng(seed)
    B, T, V = [], [], []
    for i, (s0, s1) in enumerate(zip(starts, slopes)):
        for t in times:
            B.append(f"Batch {i + 1}")
            T.append(t)
            V.append(round(s0 + s1 * t + float(rng.normal(0, sd)), 3))
    return {"columns": [
        {"title": "Batch", "text": B},
        {"title": "Time", "values": T},
        {"title": "Value", "values": V}]}


def test_shelf_life_is_before_the_line_itself_reaches_the_limit():
    v = run("shelflife", stability(), {"limit": 95})["values"]
    # The line from about 100 falling 0.22 a month reaches 95 at about 23 months; the bound is sooner.
    assert 10 < v["shelfLife"] < 23
    assert v["worst"] is not None


def test_a_batch_that_falls_fastest_decides():
    v = run("shelflife", stability(slopes=(-0.2, -0.6, -0.2)), {"limit": 95})["values"]
    lives = {b["name"]: b["life"] for b in v["batches"]}
    assert lives["Batch 2"] < lives["Batch 1"]
    assert v["shelfLife"] <= lives["Batch 2"] + 1e-9


def test_batches_that_behave_alike_are_pooled():
    v = run("shelflife", stability(slopes=(-0.22, -0.22, -0.22), starts=(100.0, 100.0, 100.0), sd=0.2, seed=3), {"limit": 95})["values"]
    assert v["pooled"] is True


def test_batches_that_differ_are_not_pooled():
    v = run("shelflife", stability(slopes=(-0.1, -0.8, -0.2), sd=0.2), {"limit": 95})["values"]
    assert v["pooled"] is False


def test_a_rising_measurement_uses_an_upper_limit():
    rng = np.random.default_rng(11)
    times = [0, 3, 6, 9, 12, 18, 24]
    B, T, V = [], [], []
    for i in range(2):
        for t in times:
            B.append(f"Batch {i + 1}")
            T.append(t)
            V.append(round(0.1 + 0.02 * t + float(rng.normal(0, 0.01)), 4))
    d = {"columns": [{"title": "Batch", "text": B}, {"title": "Time", "values": T}, {"title": "Value", "values": V}]}
    v = run("shelflife", d, {"limit": 0.5, "upperLimit": True})["values"]
    assert v["upper"] is True
    assert 5 < v["shelfLife"] < 24


def test_a_flat_product_has_no_shelf_life_inside_the_search():
    v = run("shelflife", stability(slopes=(0.0, 0.0, 0.0), sd=0.05, seed=5), {"limit": 95})["values"]
    assert v["shelfLife"] is None or v["shelfLife"] > 100


def test_too_little_data_is_refused():
    d = stability(times=(0, 6))
    d["columns"][0]["text"] = d["columns"][0]["text"][:3]
    d["columns"][1]["values"] = d["columns"][1]["values"][:3]
    d["columns"][2]["values"] = d["columns"][2]["values"][:3]
    with pytest.raises(ValueError, match="At least four readings"):
        run("shelflife", d, {"limit": 95})
