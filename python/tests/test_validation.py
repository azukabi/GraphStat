import random

import pytest

from graphstat import run


def linear_data(n_levels=5, reps=3, runs=2, slope=2.0, intercept=0.0, noise=0.5, seed=4):
    rnd = random.Random(seed)
    nominal, run_col, measured = [], [], []
    for lv in [10, 20, 40, 60, 80][:n_levels]:
        for r in range(runs):
            day_shift = rnd.gauss(0, 0.4)
            for _ in range(reps):
                nominal.append(lv)
                run_col.append(f"Day {r + 1}")
                measured.append(intercept + slope * lv + day_shift + rnd.gauss(0, noise))
    return {"columns": [
        {"title": "Nominal", "values": nominal},
        {"title": "Run", "values": [], "text": run_col},
        {"title": "Measured", "values": measured},
    ]}


def test_a_straight_method_gives_back_its_slope():
    v = run("validation", linear_data(), {})["values"]
    assert 1.95 < v["slope"] < 2.05
    assert v["r2"] > 0.999
    assert abs(v["intercept"]) < 2


def test_recovery_is_near_a_hundred_when_the_slope_is_one():
    v = run("validation", linear_data(slope=1.0), {})["values"]
    assert 95 < v["recovery"] < 105


def test_a_curved_method_is_caught_by_the_lack_of_fit_test():
    data = linear_data(noise=0.2)
    # Bend the top of the range: the straight line no longer follows it.
    for i, nom in enumerate(data["columns"][0]["values"]):
        if nom >= 60:
            data["columns"][2]["values"][i] -= 0.02 * (nom - 40) ** 2
    v = run("validation", data, {})["values"]
    assert v["lackOfFit"] is not None and v["lackOfFit"] < 0.01


def test_intermediate_precision_is_at_least_repeatability():
    out = run("validation", linear_data(noise=0.3), {})
    prec = [t for t in out["tabs"] if t["title"] == "Precision"][0]
    seen = 0
    for r in prec["rows"]:
        cells = r.get("cells") or []
        if len(cells) >= 4 and isinstance(cells[0], (int, float)) and isinstance(cells[2], (int, float)):
            assert cells[2] >= cells[0] - 1e-9
            seen += 1
    assert seen >= 3


def test_uncertainty_is_reported_and_grows_with_noise():
    quiet = run("validation", linear_data(slope=1.0, noise=0.2, seed=2), {})["values"]
    noisy = run("validation", linear_data(slope=1.0, noise=2.0, seed=2), {})["values"]
    assert noisy["expanded"] > quiet["expanded"]


def test_nominal_must_be_a_number():
    data = linear_data()
    data["columns"][0] = {"title": "Nominal", "values": [], "text": ["low"] * len(data["columns"][2]["values"])}
    with pytest.raises(ValueError, match="number in every row"):
        run("validation", data, {})


def gage_data(parts=10, opers=3, reps=3, part_sd=5.0, repeat_sd=0.5, oper_sd=0.3, seed=9):
    rnd = random.Random(seed)
    true = {f"P{i + 1}": rnd.gauss(50, part_sd) for i in range(parts)}
    bias = {f"Operator {chr(65 + j)}": rnd.gauss(0, oper_sd) for j in range(opers)}
    pcol, ocol, y = [], [], []
    for p, tv in true.items():
        for o, b in bias.items():
            for _ in range(reps):
                pcol.append(p)
                ocol.append(o)
                y.append(tv + b + rnd.gauss(0, repeat_sd))
    return {"columns": [
        {"title": "Part", "values": [], "text": pcol},
        {"title": "Operator", "values": [], "text": ocol},
        {"title": "Measured", "values": y},
    ]}


def test_gage_separates_the_parts_from_the_measuring():
    v = run("gagerr", gage_data(), {})["values"]
    assert v["parts"] == 10 and v["operators"] == 3 and v["replicates"] == 3
    assert v["part"] > v["repeatability"] * 3
    assert v["rr"] < 30
    assert v["ndc"] >= 5


def test_a_noisy_gauge_is_called_out():
    v = run("gagerr", gage_data(repeat_sd=6.0, part_sd=2.0), {})["values"]
    assert v["rr"] > 30
    assert v["verdict"] == "not good enough"
    assert v["ndc"] <= 2


def test_operator_differences_show_up_as_reproducibility():
    tight = run("gagerr", gage_data(oper_sd=0.0, seed=1), {})["values"]
    spread = run("gagerr", gage_data(oper_sd=4.0, seed=1), {})["values"]
    assert spread["reproducibility"] > tight["reproducibility"] * 2


def test_each_part_needs_two_measurements():
    with pytest.raises(ValueError, match="at least twice"):
        run("gagerr", gage_data(reps=1), {})
