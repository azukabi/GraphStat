import numpy as np

from graphstat import run


def _col(title, values=None, text=None):
    c = {"title": title}
    if values is not None:
        c["values"] = values
    if text is not None:
        c["text"] = text
    return c


def _class_data(n=200, seed=3):
    rng = np.random.default_rng(seed)
    age = rng.uniform(20, 80, n)
    dose = rng.uniform(0, 10, n)
    noise = rng.uniform(0, 10, n)
    good = (age < 50) & (dose > 5)
    label = ["Responds" if g else "No change" for g in good]
    return {"columns": [
        _col("Outcome", text=label),
        _col("Age", list(age)),
        _col("Dose", list(dose)),
        _col("Noise", list(noise)),
    ]}


def test_tree_finds_the_two_columns_that_matter():
    r = run("tree", _class_data(), {"outcome": "Outcome", "predictors": ["Age", "Dose", "Noise"], "depth": 3})
    v = r["values"]
    assert v["accuracy"] > 95
    assert v["cvAccuracy"] > 90
    names = [i["name"] for i in v["importance"] if i["share"] > 1]
    assert set(names) == {"Age", "Dose"}
    assert any(t["title"] == "The tree" for t in r["tabs"])


def test_tree_chart_is_a_tree():
    r = run("tree", _class_data(), {"outcome": "Outcome"})
    tab = [t for t in r["tabs"] if t["title"] == "The tree"][0]
    assert tab["chart"]["kind"] == "tree"
    assert len(tab["chart"]["nodes"]) >= 3


def test_tree_predicts_rows_with_no_outcome():
    data = _class_data()
    data["columns"][0]["text"] = list(data["columns"][0]["text"])
    data["columns"][0]["text"][0] = ""
    data["columns"][0]["text"][1] = ""
    r = run("tree", data, {"outcome": "Outcome"})
    preds = r["values"]["predictions"]
    assert len(preds) == 2
    assert preds[0]["value"] in ("Responds", "No change")
    assert 0 <= preds[0]["chance"] <= 100


def test_tree_on_a_measurement_reports_r2():
    rng = np.random.default_rng(5)
    x = rng.uniform(0, 10, 150)
    z = rng.uniform(0, 10, 150)
    y = 3 * x + rng.normal(0, 1, 150)
    data = {"columns": [_col("Y", list(y)), _col("X", list(x)), _col("Z", list(z))]}
    r = run("tree", data, {"outcome": "Y", "depth": 4})
    assert r["values"]["task"] == "regress"
    assert r["values"]["r2"] > 0.9
    assert r["values"]["importance"][0]["name"] == "X"


def test_forest_out_of_bag_beats_guessing():
    r = run("forest", _class_data(n=150), {"outcome": "Outcome", "trees": 60})
    v = r["values"]
    assert v["oobAccuracy"] > v["baseline"]
    assert v["oobAccuracy"] > 90


def test_forest_on_a_measurement():
    rng = np.random.default_rng(11)
    a = rng.uniform(0, 1, 120)
    b = rng.uniform(0, 1, 120)
    y = 5 * a + 2 * b + rng.normal(0, 0.2, 120)
    data = {"columns": [_col("Y", list(y)), _col("A", list(a)), _col("B", list(b))]}
    r = run("forest", data, {"outcome": "Y", "trees": 80})
    assert r["values"]["oobR2"] > 0.7
    assert r["values"]["importance"][0]["name"] == "A"


def test_forest_handles_a_text_predictor():
    rng = np.random.default_rng(7)
    n = 120
    site = ["North" if i % 2 else "South" for i in range(n)]
    x = rng.uniform(0, 1, n)
    label = ["Yes" if (s == "North") == (v > 0.5) else "No" for s, v in zip(site, x)]
    data = {"columns": [_col("Result", text=label), _col("Site", text=site), _col("Level", list(x))]}
    r = run("forest", data, {"outcome": "Result", "trees": 60})
    assert r["values"]["oobAccuracy"] > 85
