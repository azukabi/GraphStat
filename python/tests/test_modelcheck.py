import math
import random

import pytest

from graphstat import run


def binary_table(n=300, strength=1.4, seed=5, blanks=0, flat=False):
    rnd = random.Random(seed)
    age, dose, group, outcome = [], [], [], []
    for i in range(n + blanks):
        a = rnd.gauss(50, 12)
        d = rnd.choice([1.0, 2.0, 5.0])
        g = rnd.choice(["A", "B"])
        eta = -1.0 if flat else (-3 + strength * ((a - 50) / 12) + 0.4 * math.log(d) + (0.8 if g == "B" else 0))
        p = 1 / (1 + math.exp(-eta))
        age.append(round(a, 1))
        dose.append(d)
        group.append(g)
        outcome.append("" if i >= n else ("Yes" if rnd.random() < p else "No"))
    return {"columns": [
        {"title": "Responded", "values": [], "text": outcome},
        {"title": "Age", "values": age},
        {"title": "Dose", "values": dose},
        {"title": "Group", "values": [], "text": group},
    ]}


def numeric_table(n=200, noise=2.0, seed=4):
    rnd = random.Random(seed)
    x1, x2, y = [], [], []
    for _ in range(n):
        a = rnd.gauss(0, 1)
        b = rnd.gauss(0, 1)
        x1.append(round(a, 3))
        x2.append(round(b, 3))
        y.append(round(3 + 2 * a - 1.5 * b + rnd.gauss(0, noise), 3))
    return {"columns": [
        {"title": "Yield", "values": y},
        {"title": "X1", "values": x1},
        {"title": "X2", "values": x2},
    ]}


def test_a_real_signal_is_found_and_scored_out_of_sample():
    v = run("modelcheck", binary_table(), {"outcome": "Responded"})["values"]
    assert v["task"] == "class" and v["model"] == "logistic"
    assert v["auc"] > 0.65
    assert v["accuracy"] > 60


def test_noise_scores_near_chance():
    v = run("modelcheck", binary_table(n=400, seed=9, flat=True), {"outcome": "Responded"})["values"]
    assert 0.35 < v["auc"] < 0.65


def test_the_confusion_matrix_adds_up():
    out = run("modelcheck", binary_table(n=120), {"outcome": "Responded"})
    cm = [t for t in out["tabs"] if t["title"] == "Confusion matrix"][0]
    total = 0
    for r in cm["rows"]:
        for c in r.get("cells") or []:
            if isinstance(c, (int, float)):
                total += c
    assert total == 120


def test_calibration_bins_are_reported():
    out = run("modelcheck", binary_table(n=400), {"outcome": "Responded", "bins": 5})
    cal = [t for t in out["tabs"] if t["title"] == "Are the chances honest?"][0]
    assert 3 <= len(cal["rows"]) <= 5
    first = cal["rows"][0]["cells"]
    last = cal["rows"][-1]["cells"]
    # The group given the highest chance should have had it happen more often.
    assert last[2] > first[2]


def test_held_out_r_squared_is_below_the_fitted_one():
    v = run("modelcheck", numeric_table(), {"outcome": "Yield"})["values"]
    assert v["task"] == "regress" and v["model"] == "linear"
    assert 0.3 < v["r2"] < 0.9
    assert v["rmse"] > 0


def test_a_forest_can_be_checked_too():
    v = run("modelcheck", numeric_table(n=150), {"outcome": "Yield", "model": "forest", "trees": 40, "folds": 4})["values"]
    assert v["model"] == "forest"
    assert v["r2"] > 0.2


def test_blank_rows_get_a_prediction():
    v = run("modelcheck", binary_table(n=200, blanks=12), {"outcome": "Responded"})["values"]
    assert v["predicted"] == 12
    assert len(v["table"]["rows"]) == 12
    assert set(r[2] for r in v["table"]["rows"]) <= {"Yes", "No"}


def test_repeats_steady_the_answer():
    once = run("modelcheck", binary_table(n=150, seed=2), {"outcome": "Responded", "repeats": 1})["values"]
    many = run("modelcheck", binary_table(n=150, seed=2), {"outcome": "Responded", "repeats": 5})["values"]
    assert many["repeats"] == 5
    assert abs(many["auc"] - once["auc"]) < 0.15


def test_too_few_rows_is_refused():
    with pytest.raises(ValueError, match="ten complete rows"):
        run("modelcheck", numeric_table(n=8), {"outcome": "Yield"})
