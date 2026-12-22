"""0.17: Poisson regression and agreement statistics, checked against statsmodels and pingouin."""
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from graphstat import run  # noqa: E402

RNG = np.random.default_rng(7)


def mv(**cols):
    out = []
    for k, v in cols.items():
        if isinstance(v[0], str):
            out.append({"title": k, "aligned": [None] * len(v), "text": list(v)})
        else:
            out.append({"title": k, "aligned": [None if x is None else float(x) for x in v]})
    return {"columns": out}


def test_poisson_matches_statsmodels():
    sm = pytest.importorskip("statsmodels.api")
    n = 80
    x = RNG.normal(size=n)
    g = np.array(["a", "b"] * 40)
    t = RNG.uniform(1, 5, n)
    mu = t * np.exp(0.3 + 0.5 * x + 0.4 * (g == "b"))
    y = RNG.poisson(mu)
    r = run("poisson", mv(Count=list(y), X=list(x), Group=list(g), Time=list(t)), {"outcome": "Count", "exposure": "Time", "predictors": ["X", "Group"], "refs": {"Group": "a"}})
    v = r["values"]
    X = sm.add_constant(np.column_stack([x, (g == "b").astype(float)]))
    fit = sm.GLM(y, X, family=sm.families.Poisson(), offset=np.log(t)).fit()
    assert np.allclose(v["beta"], fit.params, atol=1e-6)
    assert np.allclose(v["se"], fit.bse, rtol=1e-5)
    assert abs(v["deviance"] - fit.deviance) < 1e-6 and abs(v["pearson"] - fit.pearson_chi2) < 1e-6
    assert any(t["title"] == "Forest plot" for t in r["tabs"])


def test_cohen_kappa_matches_statsmodels():
    ir = pytest.importorskip("statsmodels.stats.inter_rater")
    m = np.array([[20, 5, 1], [4, 15, 3], [1, 2, 9]], float)
    data = {"kind": "contingency", "rowTitles": ["Low", "Mid", "High"],
            "columns": [{"title": t, "reps": [list(m[:, j])]} for j, t in enumerate(["Low", "Mid", "High"])]}
    for w, sw in (("none", None), ("linear", "linear"), ("quadratic", "quadratic")):
        v = run("kappa", data, {"weights": w})["values"]
        ref = ir.cohens_kappa(m, wt=sw)
        assert abs(v["kappa"] - ref.kappa) < 1e-9
        assert abs(v["se"] - ref.std_kappa) < 1e-9
    # From two rating columns.
    a = ["y", "y", "n", "n", "y", "n", "y", "y", "n", "y"]
    b = ["y", "n", "n", "n", "y", "n", "y", "y", "y", "y"]
    v = run("kappa", mv(A=a, B=b), {})["values"]
    tab = np.array([[sum(1 for x, y in zip(a, b) if x == i and y == j) for j in "ny"] for i in "ny"], float)
    assert abs(v["kappa"] - ir.cohens_kappa(tab).kappa) < 1e-9


def test_fleiss_kappa_matches_statsmodels():
    ir = pytest.importorskip("statsmodels.stats.inter_rater")
    R = RNG.integers(0, 3, size=(30, 4))
    R[:, 1] = np.where(RNG.random(30) < 0.6, R[:, 0], R[:, 1])
    cats = np.array(["A", "B", "C"])
    v = run("fleiss", mv(**{f"R{j}": list(cats[R[:, j]]) for j in range(4)}), {})["values"]
    table, _ = ir.aggregate_raters(R)
    assert abs(v["kappa"] - ir.fleiss_kappa(table)) < 1e-9


def test_icc_and_alpha_match_pingouin():
    pg = pytest.importorskip("pingouin")
    import pandas as pd
    n, k = 15, 4
    s = RNG.normal(10, 3, n)
    X = s[:, None] + RNG.normal(0, 1.5, (n, k)) + np.array([0, 0.5, 1, -0.3])
    r = run("icc", mv(**{f"J{j}": list(X[:, j]) for j in range(k)}), {})["values"]
    long = pd.DataFrame([(i, j, X[i, j]) for i in range(n) for j in range(k)], columns=["s", "r", "y"])
    ref = pg.intraclass_corr(long, targets="s", raters="r", ratings="y").set_index("Type")
    names = {"ICC1": "ICC(1,1)", "ICC2": "ICC(A,1)", "ICC3": "ICC(C,1)", "ICC1k": "ICC(1,k)", "ICC2k": "ICC(A,k)", "ICC3k": "ICC(C,k)"}
    for t, pt in names.items():
        assert abs(r["icc"][t] - ref.loc[pt, "ICC"]) < 1e-9, t
        assert abs(r["F"][t] - ref.loc[pt, "F"]) < 1e-9, t
        lo, hi = ref.loc[pt, "CI95"]
        assert abs(r["ci"][t][0] - lo) < 0.006 and abs(r["ci"][t][1] - hi) < 0.006, t
    a = run("cronbach", mv(**{f"J{j}": list(X[:, j]) for j in range(k)}), {})["values"]
    ra, (lo, hi) = pg.cronbach_alpha(pd.DataFrame(X))
    assert abs(a["alpha"] - ra) < 1e-9 and abs(a["ci"][0] - lo) < 0.006 and abs(a["ci"][1] - hi) < 0.006
