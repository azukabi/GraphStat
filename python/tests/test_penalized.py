import random

import pytest

from graphstat import run


def wide(n=120, noise=1.0, seed=2, extra=8, binary=False):
    rnd = random.Random(seed)
    xs = [[rnd.gauss(0, 1) for _ in range(n)] for _ in range(2 + extra)]
    cols = []
    if binary:
        out = []
        for i in range(n):
            eta = 1.5 * xs[0][i] - 1.2 * xs[1][i]
            out.append("Yes" if rnd.random() < 1 / (1 + pow(2.718281828, -eta)) else "No")
        cols.append({"title": "Responded", "values": [], "text": out})
    else:
        cols.append({"title": "Yield", "values": [round(3 + 2 * xs[0][i] - 1.5 * xs[1][i] + rnd.gauss(0, noise), 4) for i in range(n)]})
    cols += [{"title": f"X{j + 1}", "values": [round(v, 4) for v in x]} for j, x in enumerate(xs)]
    return {"columns": cols}


def test_the_lasso_keeps_the_predictors_that_matter():
    v = run("penalized", wide(), {})["values"]
    assert v["offered"] == 10
    assert set(v["keptNames"]) >= {"X1", "X2"}
    assert v["kept"] <= 5
    assert v["explained"] > 0.6


def test_noise_alone_keeps_almost_nothing():
    d = wide(noise=12.0, seed=5)
    v = run("penalized", d, {})["values"]
    assert v["kept"] <= 3


def test_ridge_shrinks_but_drops_nobody():
    v = run("penalized", wide(), {"alpha": 0})["values"]
    assert v["kept"] == v["offered"]


def test_elastic_net_sits_between_the_two():
    lasso = run("penalized", wide(), {"alpha": 1})["values"]["kept"]
    net = run("penalized", wide(), {"alpha": 0.5})["values"]["kept"]
    assert lasso <= net <= 10


def test_the_smallest_error_keeps_at_least_as_much_as_one_standard_error():
    simple = run("penalized", wide(), {"choose": "oneSe"})["values"]["kept"]
    strong = run("penalized", wide(), {"choose": "min"})["values"]["kept"]
    assert strong >= simple


def test_a_yes_or_no_outcome_works_too():
    v = run("penalized", wide(binary=True, n=200), {})["values"]
    assert v["task"] == "class"
    assert set(v["keptNames"]) & {"X1", "X2"}


def test_the_path_and_the_cross_validation_curve_are_drawn():
    out = run("penalized", wide(), {})
    cv = [t for t in out["tabs"] if t["title"] == "Choosing the strength"][0]
    assert cv["chart"]["kind"] == "curves"
    path = [t for t in out["tabs"] if t["title"] == "The path"][0]
    assert len(path["chart"]["curves"]) >= 2
    assert len(path["chart"]["curves"][0]["x"]) == len(cv["rows"])


def test_coefficients_come_back_on_the_scale_of_the_columns():
    d = wide()
    # X1 in thousands: its coefficient should shrink by the same factor.
    big = {"columns": [dict(c) for c in d["columns"]]}
    big["columns"][1] = {"title": "X1", "values": [v * 1000 for v in d["columns"][1]["values"]]}
    a = run("penalized", d, {})
    b = run("penalized", big, {})
    ca = [r for r in a["tabs"][1]["rows"] if r["label"] == "X1"][0]["cells"][0]
    cb = [r for r in b["tabs"][1]["rows"] if r["label"] == "X1"][0]["cells"][0]
    assert abs(cb * 1000 - ca) < 0.2 * abs(ca)


def test_one_predictor_is_refused():
    d = {"columns": [{"title": "Y", "values": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}, {"title": "X", "values": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}]}
    with pytest.raises(ValueError, match="two or more predictor"):
        run("penalized", d, {})


def test_too_few_rows_is_refused():
    with pytest.raises(ValueError, match="eight complete rows"):
        run("penalized", wide(n=6), {})
