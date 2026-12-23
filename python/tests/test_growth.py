import math
import random

import pytest

from graphstat import run


def curve(A, mu, lam, points=24, step=0.5, noise=0.015, seed=7, y0=0.03):
    rnd = random.Random(seed)
    out = []
    for i in range(points):
        t = i * step
        z = 4 * mu / A * (lam - t) + 2
        out.append((t, round(y0 + (A - y0) / (1 + math.exp(z)) + rnd.gauss(0, noise), 4)))
    return out


def table(cultures, **kw):
    g, ts, ys = [], [], []
    for name, (A, mu, lam) in cultures.items():
        for t, y in curve(A, mu, lam, **kw):
            g.append(name)
            ts.append(t)
            ys.append(y)
    return {"columns": [
        {"title": "Culture", "values": [], "text": g},
        {"title": "Time", "values": ts},
        {"title": "Reading", "values": ys},
    ]}


def test_it_finds_the_lag_rate_and_ceiling_it_was_given():
    v = run("growth", table({"Wild type": (1.2, 0.32, 2.0)}), {})["values"]
    assert abs(v["lag"] - 2.0) < 0.3
    assert abs(v["rate"] - 0.32) < 0.05
    assert abs(v["capacity"] - 1.2) < 0.08


def test_the_doubling_time_follows_from_the_rate():
    v = run("growth", table({"A": (1.0, 0.25, 1.0)}), {})["values"]
    mid = v["capacity"] / 2
    assert abs(v["doubling"] - math.log(2) / (v["rate"] / mid)) < 0.3


def test_a_slower_culture_comes_out_slower():
    out = run("growth", table({"Fast": (1.2, 0.32, 2.0), "Slow": (1.0, 0.16, 4.0)}), {})
    rows = {r["label"]: r["cells"] for r in out["tabs"][0]["rows"]}
    assert rows["Fast"][1] > rows["Slow"][1]      # rate
    assert rows["Fast"][0] < rows["Slow"][0]      # lag


def test_two_different_cultures_are_told_apart():
    out = run("growth", table({"Fast": (1.2, 0.32, 2.0), "Slow": (1.0, 0.16, 4.0)}), {})
    tab = [t for t in out["tabs"] if t["title"] == "Do the cultures differ?"][0]
    p = [r["cells"][3] for r in tab["rows"] if "fastest rate" in r["label"]][0]
    assert p is not None and p < 0.01


def test_two_copies_of_the_same_culture_are_not():
    d = table({"Plate 1": (1.1, 0.25, 2.0)})
    d2 = table({"Plate 2": (1.1, 0.25, 2.0)}, seed=19)
    for k in range(3):
        d["columns"][k]["values"] = list(d["columns"][k]["values"]) + list(d2["columns"][k]["values"])
        if d["columns"][k].get("text") is not None:
            d["columns"][k]["text"] = list(d["columns"][k]["text"]) + list(d2["columns"][k]["text"])
    out = run("growth", d, {})
    tab = [t for t in out["tabs"] if t["title"] == "Do the cultures differ?"][0]
    p = [r["cells"][3] for r in tab["rows"] if "fastest rate" in r["label"]][0]
    assert p is None or p > 0.05


def test_the_model_can_be_named_instead_of_chosen():
    v = run("growth", table({"A": (1.2, 0.3, 2.0)}), {"model": "gompertz"})["values"]
    assert v["model"] == "Gompertz"


def test_readings_already_on_a_log_scale_are_handled():
    v = run("growth", table({"A": (1.2, 0.3, 2.0)}), {"logged": True})["values"]
    assert v["logged"] is True
    assert v["doubling"] > 0


def test_the_fitted_curves_are_drawn_with_the_readings():
    out = run("growth", table({"A": (1.2, 0.3, 2.0), "B": (0.9, 0.2, 3.0)}), {})
    ch = out["tabs"][0]["chart"]
    assert ch["kind"] == "fitCurves"
    assert len(ch["series"]) == 2
    assert len(ch["series"][0]["curve"]["x"]) == 120


def test_every_number_comes_with_an_interval():
    out = run("growth", table({"A": (1.2, 0.3, 2.0)}), {})
    detail = [t for t in out["tabs"] if t["title"] == "How sure each number is"][0]
    rate = [r for r in detail["rows"] if r["label"] == "Fastest rate"][0]
    assert rate["cells"][1]["low"] < rate["cells"][0] < rate["cells"][1]["high"]


def test_a_handful_of_readings_is_refused():
    with pytest.raises(ValueError, match="five readings"):
        run("growth", table({"A": (1.2, 0.3, 1.0)}, points=4), {})


def test_replicate_wells_at_the_same_times_still_fit():
    d = table({"A": (1.18, 0.31, 1.8)})
    d2 = table({"A": (1.18, 0.31, 1.8)}, seed=31)
    for k in range(3):
        d["columns"][k]["values"] = list(d["columns"][k]["values"]) + list(d2["columns"][k]["values"])
        if d["columns"][k].get("text") is not None:
            d["columns"][k]["text"] = list(d["columns"][k]["text"]) + list(d2["columns"][k]["text"])
    v = run("growth", d, {})["values"]
    assert abs(v["lag"] - 1.8) < 0.4
    assert abs(v["rate"] - 0.31) < 0.06
