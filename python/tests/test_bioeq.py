import math
import random

import pytest

from graphstat import run


def crossover(n=24, true_ratio=0.95, cv=0.2, seed=7):
    """An invented two-period, two-sequence crossover."""
    rnd = random.Random(seed)
    sub, per, trt, val = [], [], [], []
    for i in range(n):
        base = math.log(100) + rnd.gauss(0, 0.3)
        seq = ["R", "T"] if i % 2 == 0 else ["T", "R"]
        for k, t in enumerate(seq):
            eff = math.log(true_ratio) if t == "T" else 0.0
            sub.append(f"S{i + 1}")
            per.append(str(k + 1))
            trt.append("Test" if t == "T" else "Reference")
            val.append(math.exp(base + eff + rnd.gauss(0, cv)))
    return {"columns": [
        {"title": "Subject", "values": [], "text": sub},
        {"title": "Period", "values": [], "text": per},
        {"title": "Treatment", "values": [], "text": trt},
        {"title": "Value", "values": val},
    ]}


def test_crossover_ratio_is_near_the_truth():
    out = run("bioeq", crossover(), {})
    v = out["values"]
    assert v["test"] == "Test" and v["reference"] == "Reference"
    assert 85 < v["ratio"] < 105
    assert v["lo"] < v["ratio"] < v["hi"]
    # 48 measurements, less the subject, period and formulation terms: the usual n - 2.
    assert v["df"] == 22


def test_a_tight_study_passes_and_a_shifted_one_fails():
    good = run("bioeq", crossover(n=36, true_ratio=1.0, cv=0.12, seed=3), {})["values"]
    assert good["equivalent"] is True
    bad = run("bioeq", crossover(n=36, true_ratio=0.6, cv=0.12, seed=3), {})["values"]
    assert bad["equivalent"] is False
    assert bad["hi"] < 90


def test_within_subject_cv_is_recovered():
    v = run("bioeq", crossover(n=60, true_ratio=1.0, cv=0.25, seed=11), {})["values"]
    assert 18 < v["cv"] < 32


def test_limits_can_be_widened():
    data = crossover(n=20, true_ratio=0.85, cv=0.3, seed=5)
    narrow = run("bioeq", data, {})["values"]
    wide = run("bioeq", data, {"lower": 70, "upper": 143})["values"]
    assert wide["equivalent"] or not narrow["equivalent"]
    assert abs(wide["ratio"] - narrow["ratio"]) < 1e-9


def test_parallel_design():
    rnd = random.Random(2)
    trt, val = [], []
    for i in range(80):
        t = "Test" if i % 2 else "Reference"
        eff = math.log(0.98) if t == "Test" else 0.0
        trt.append(t)
        val.append(math.exp(math.log(50) + eff + rnd.gauss(0, 0.2)))
    data = {"columns": [{"title": "Treatment", "values": [], "text": trt}, {"title": "Value", "values": val}]}
    v = run("bioeq", data, {"design": "parallel"})["values"]
    assert v["design"] == "parallel"
    assert 85 < v["ratio"] < 112
    assert v["cv"] > 0


def test_a_sequence_effect_is_reported():
    out = run("bioeq", crossover(), {})
    model = [t for t in out["tabs"] if t["title"] == "The model"][0]
    labels = [r["label"] for r in model["rows"]]
    assert any("Sequence" in l for l in labels)


def test_values_must_be_positive():
    data = crossover(n=6)
    data["columns"][3]["values"][0] = -1
    with pytest.raises(ValueError, match="above zero"):
        run("bioeq", data, {})


def test_two_formulations_only():
    data = crossover(n=6)
    data["columns"][2]["text"][0] = "Third"
    with pytest.raises(ValueError, match="two formulations"):
        run("bioeq", data, {})


def test_the_measurement_column_may_be_named_for_what_it_is():
    data = crossover(n=12)
    data["columns"][3]["title"] = "AUC (ng.h/mL)"
    v = run("bioeq", data, {})["values"]
    assert 70 < v["ratio"] < 130
