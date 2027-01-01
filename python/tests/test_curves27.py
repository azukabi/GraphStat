import numpy as np

from graphstat import run


def _xy(x, cols):
    return {"kind": "xy", "x": list(x), "columns": [{"title": t, "reps": [list(v)]} for t, v in cols]}


def test_linear_bands_hold_the_line_and_widen_at_the_ends():
    x = np.arange(1, 13, dtype=float)
    rng = np.random.default_rng(4)
    y = 2.5 * x + 1 + rng.normal(0, 1.2, len(x))
    c = run("linreg", _xy(x, [("Y", y)]), {})["values"]["curves"][0]
    assert len(c["x"]) == 80
    for i in range(len(c["x"])):
        assert c["plo"][i] < c["lo"][i] <= c["y"][i] <= c["hi"][i] < c["phi"][i]
    mid = len(c["x"]) // 2
    assert c["hi"][0] - c["lo"][0] > c["hi"][mid] - c["lo"][mid]


def test_prediction_band_covers_most_points():
    x = np.arange(1, 31, dtype=float)
    rng = np.random.default_rng(9)
    y = 0.8 * x + rng.normal(0, 2, len(x))
    c = run("linreg", _xy(x, [("Y", y)]), {})["values"]["curves"][0]
    inside = 0
    for xi, yi in zip(x, y):
        k = int(np.argmin(np.abs(np.array(c["x"]) - xi)))
        inside += c["plo"][k] <= yi <= c["phi"][k]
    assert inside >= len(x) - 2


def test_nonlinear_curve_carries_both_bands():
    x = np.array([-1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3])
    rng = np.random.default_rng(2)
    y = 5 + 75 / (1 + 10 ** ((0.6 - x) * 1.2)) + rng.normal(0, 1.5, len(x))
    c = run("nonlin", _xy(x, [("Y", y)]), {"model": "logAgonist4"})["values"]["curves"][0]
    assert "lo" in c and "phi" in c
    for i in range(len(c["x"])):
        assert c["plo"][i] <= c["lo"][i] <= c["hi"][i] <= c["phi"][i]


def _three_sets(shifts, seed=3, noise=1.5):
    x = np.array([-1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3])
    rng = np.random.default_rng(seed)
    cols = []
    for name, sh in zip("ABC", shifts):
        y = 5 + 75 / (1 + 10 ** ((0.6 + sh - x) * 1.2)) + rng.normal(0, noise, len(x))
        cols.append((name, y))
    return _xy(x, cols)


def test_chosen_comparisons_find_the_set_that_moved():
    data = _three_sets([0, 0.8, 0.02])
    r = run("nonlin", data, {"model": "logAgonist4", "compareParams": ["LogEC50"], "comparePairs": "all"})
    tab = [t for t in r["tabs"] if t["title"] == "Chosen comparisons"][0]
    got = {row["label"]: row["cells"] for row in tab["rows"] if " vs " in str(row["label"])}
    assert set(got) == {"B vs A", "C vs A", "C vs B"}
    assert got["B vs A"][3] == "Yes"
    assert got["C vs A"][3] == "No"


def test_against_the_first_set_only():
    r = run("nonlin", _three_sets([0, 0.8, 0.02]), {"model": "logAgonist4", "compareParams": ["LogEC50"], "comparePairs": "first"})
    tab = [t for t in r["tabs"] if t["title"] == "Chosen comparisons"][0]
    labels = [row["label"] for row in tab["rows"] if " vs " in str(row["label"])]
    assert labels == ["B vs A", "C vs A"]


def test_no_chosen_comparisons_tab_when_not_asked():
    r = run("nonlin", _three_sets([0, 0.8, 0.02]), {"model": "logAgonist4", "compareParams": ["LogEC50"]})
    assert all(t["title"] != "Chosen comparisons" for t in r["tabs"])


def test_shared_parameters_still_fit_every_set():
    r = run("nonlin", _three_sets([0, 0.3, 0.1]), {"model": "logAgonist4", "shared": ["Top", "Bottom"]})
    fits = r["values"]["fits"]
    assert len(fits) == 3
    tops = {round(f["params"]["Top"], 6) for f in fits}
    assert len(tops) == 1
