"""0.15: more curve-fit models and checks on fits."""
import math

import numpy as np
import pytest

from graphstat import run

X = list(np.linspace(-9, -3, 13))


def _hill(x, bottom, top, logec, h):
    return bottom + (top - bottom) / (1 + 10 ** ((logec - np.asarray(x)) * h))


def _data(y, x=X):
    return {"kind": "xy", "x": list(x), "columns": [{"title": "Y", "reps": [list(map(float, y))]}]}


def test_ec_anything_matches_ec50_shift():
    g = np.random.default_rng(2)
    y = _hill(X, 0, 100, -6, 1.3) + g.normal(0, 2, len(X))
    a = run("nonlin", _data(y), {"model": "logAgonist4"})["values"]["fits"][0]["params"]
    for F in (80, 20):
        b = run("nonlin", _data(y), {"model": "logAgonistF", "ecF": F})["values"]["fits"][0]
        shift = math.log10(F / (100 - F)) / a["HillSlope"]
        assert b["params"]["LogECF"] == pytest.approx(a["LogEC50"] + shift, abs=1e-4)
        assert b["derived"]["LogEC50"] == pytest.approx(a["LogEC50"], abs=1e-4)


def test_rout_removes_planted_outlier_and_refits():
    g = np.random.default_rng(4)
    y = _hill(X, 0, 100, -6, 1) + g.normal(0, 2, len(X))
    y[11] -= 40
    r = run("nonlin", _data(y), {"model": "logAgonist4", "outliers": "remove", "routQ": 1})
    assert [o["x"] for o in r["values"]["outliers"]] == [pytest.approx(X[11])]
    clean = run("nonlin", _data(np.delete(y, 11), np.delete(X, 11)), {"model": "logAgonist4"})["values"]["fits"][0]["params"]
    assert r["values"]["fits"][0]["params"]["LogEC50"] == pytest.approx(clean["LogEC50"], abs=1e-6)
    none = run("nonlin", _data(_hill(X, 0, 100, -6, 1) + g.normal(0, 2, len(X))), {"model": "logAgonist4", "outliers": "remove"})
    assert "outliers" not in none["values"]


def test_runs_test_exact_distribution():
    from graphstat.nonlin import runs_test
    # + + + - - - : 2 runs with n1 = n2 = 3. P(R <= 2) = 2 / C(6,3) = 0.1
    t = runs_test([1, 2, 3, 4, 5, 6], [1, 1, 1, -1, -1, -1])
    assert t["runs"] == 2 and t["p"] == pytest.approx(0.1)
    # alternating: 6 runs, P = 1
    assert runs_test([1, 2, 3, 4, 5, 6], [1, -1, 1, -1, 1, -1])["p"] == pytest.approx(1.0)


def test_straight_line_through_curve_fails_runs_test():
    x = np.linspace(0, 10, 20)
    y = x ** 2
    r = run("nonlin", _data(y, x), {"model": "line"})
    rows = {row["label"]: row["cells"][0] for row in r["tabs"][0]["rows"] if row["cells"]}
    assert rows["P value (runs test)"] < 0.01


def test_interpolated_x_has_ci_containing_it():
    g = np.random.default_rng(5)
    xs = X + [None]
    y = list(_hill(X, 0, 100, -6, 1) + g.normal(0, 2, len(X))) + [50.0]
    r = run("nonlin", {"kind": "xy", "x": xs, "columns": [{"title": "Y", "reps": [y]}]}, {"model": "logAgonist4"})
    u = r["values"]["interpolated"][0]
    assert u["lo"] < u["x"] < u["hi"] and u["x"] == pytest.approx(-6, abs=0.1)


# ---------------------------------------------------------------------------
# Power and sample size


def test_power_t_matches_statsmodels():
    sm = pytest.importorskip("statsmodels.stats.power")
    r = run("power", {}, {"design": "ttest2", "delta": 5, "sd": 10, "power": 0.8})["values"]
    exact = sm.TTestIndPower().solve_power(effect_size=0.5, alpha=0.05, power=0.8)
    assert r["n"] == math.ceil(exact) == 64
    p = run("power", {}, {"design": "paired", "delta": 5, "sd": 10, "find": "power", "n": 30})["values"]["power"]
    assert p == pytest.approx(sm.TTestPower().power(effect_size=0.5, nobs=30, alpha=0.05), rel=1e-6)


def test_power_anova_matches_statsmodels():
    sm = pytest.importorskip("statsmodels.stats.power")
    means, sd = [10, 12, 15], 5
    f = float(np.std(means)) / sd
    p = run("power", {}, {"design": "anova1", "means": "10, 12, 15", "sd": sd, "find": "power", "n": 20})["values"]["power"]
    assert p == pytest.approx(sm.FTestAnovaPower().power(effect_size=f, nobs=60, alpha=0.05, k_groups=3), rel=1e-4)


def test_power_proportions_and_logrank():
    r = run("power", {}, {"design": "prop2", "p1": 0.2, "p2": 0.35, "power": 0.8})["values"]
    assert 130 <= r["n"] <= 145  # textbook value about 138 per group
    s = run("power", {}, {"design": "logrank", "hr": 0.5, "pevent": 0.6, "power": 0.8})["values"]
    # Schoenfeld: 4 * (1.96 + 0.8416)^2 / ln(0.5)^2 = 65.3 events -> 55 per group at 60% events
    assert s["n"] == math.ceil(65.35 / (2 * 0.6)) or abs(s["n"] - 55) <= 1
