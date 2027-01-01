"""0.23 analyses, checked against statsmodels, scikit-learn, closed forms or simulated truths."""
import math
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from graphstat import stage23  # noqa: E402


def mv(**cols):
    out = []
    for name, v in cols.items():
        if v and isinstance(v[0], str):
            out.append({"title": name, "values": [None] * len(v), "text": list(v)})
        else:
            out.append({"title": name, "values": [None if x is None else float(x) for x in v]})
    return {"columns": out}


def test_manova_matches_statsmodels_formula():
    import pandas as pd
    from statsmodels.multivariate.manova import MANOVA

    rng = np.random.default_rng(3)
    g = ["A"] * 12 + ["B"] * 12 + ["C"] * 12
    y1 = rng.normal(0, 1, 36) + np.repeat([0, 0.8, 1.2], 12)
    y2 = rng.normal(0, 1, 36) + np.repeat([0, 0.2, -0.5], 12)
    y3 = rng.normal(0, 1, 36)
    r = stage23.run_manova(mv(Group=g, Y1=list(y1), Y2=list(y2), Y3=list(y3)), {})
    df = pd.DataFrame({"g": g, "y1": y1, "y2": y2, "y3": y3})
    ref = MANOVA.from_formula("y1 + y2 + y3 ~ g", df).mv_test().results["g"]["stat"]
    for key, lab in (("Pillai's trace", "Pillai's trace"), ("Wilks' lambda", "Wilks' lambda")):
        assert r["values"]["tests"][lab]["value"] == pytest.approx(float(ref.loc[key, "Value"]), rel=1e-8)
        assert r["values"]["tests"][lab]["p"] == pytest.approx(float(ref.loc[key, "Pr > F"]), rel=1e-6)


def test_ordinal_recovers_slope_and_matches_statsmodels():
    from statsmodels.miscmodels.ordinal_model import OrderedModel

    rng = np.random.default_rng(5)
    x = rng.normal(0, 1, 600)
    lat = 1.2 * x + rng.logistic(0, 1, 600)
    y = np.digitize(lat, [-1, 0.5, 2])
    labels = ["none", "mild", "moderate", "severe"]
    r = stage23.run_ordinal(mv(Severity=[labels[i] for i in y], Dose=list(x)), {"order": "none, mild, moderate, severe"})
    ref = OrderedModel(y.astype(float), x[:, None], distr="logit").fit(method="bfgs", disp=False, maxiter=2000)
    assert r["values"]["coef"][0] == pytest.approx(float(ref.params[0]), rel=1e-4)
    assert abs(r["values"]["coef"][0] - 1.2) < 0.25
    assert r["values"]["cuts"] == pytest.approx([-1, 0.5, 2], abs=0.3)


def test_zero_inflated_poisson_recovers_truth():
    rng = np.random.default_rng(7)
    n = 2000
    x = rng.normal(0, 1, n)
    mu = np.exp(0.5 + 0.4 * x)
    y = rng.poisson(mu)
    y[rng.random(n) < 0.3] = 0
    r = stage23.run_zeroinfl(mv(Count=list(y), X=list(x)), {})
    b0, b1 = r["values"]["count"]
    assert b0 == pytest.approx(0.5, abs=0.1)
    assert b1 == pytest.approx(0.4, abs=0.08)
    pi = 1 / (1 + math.exp(-r["values"]["infl"][0]))
    assert pi == pytest.approx(0.3, abs=0.05)
    assert r["values"]["aic"] < r["values"]["aicPlain"]


def test_mediation_paths_match_ols():
    import statsmodels.api as sm

    rng = np.random.default_rng(11)
    n = 200
    x = rng.normal(0, 1, n)
    m = 0.6 * x + rng.normal(0, 1, n)
    y = 0.5 * m + 0.2 * x + rng.normal(0, 1, n)
    r = stage23.run_mediation(mv(X=list(x), M=list(m), Y=list(y)), {"nboot": 2000})
    a = sm.OLS(m, sm.add_constant(x)).fit().params[1]
    fb = sm.OLS(y, sm.add_constant(np.column_stack([x, m]))).fit().params
    c = sm.OLS(y, sm.add_constant(x)).fit().params[1]
    v = r["values"]
    assert v["a"] == pytest.approx(a) and v["b"] == pytest.approx(fb[2]) and v["cprime"] == pytest.approx(fb[1]) and v["c"] == pytest.approx(c)
    assert v["indirect"] == pytest.approx(a * fb[2])
    assert v["indirect"] == pytest.approx(v["c"] - v["cprime"], rel=1e-8)
    assert v["lo"] < 0.3 < v["hi"] and v["lo"] > 0


def surv(groups):
    x, cols = [], []
    for title, rows in groups:
        start = len(x)
        x += [t for t, _ in rows]
        cols.append((title, start, rows))
    out = []
    for title, start, rows in cols:
        codes = [None] * len(x)
        for i, (_, e) in enumerate(rows):
            codes[start + i] = e
        out.append({"title": title, "reps": [codes]})
    return {"x": x, "columns": out}


def test_exponential_median_closed_form():
    rng = np.random.default_rng(2)
    t = rng.exponential(10, 80)
    cens = rng.random(80) < 0.25
    rows = [(float(u), 0 if c else 1) for u, c in zip(t, cens)]
    r = stage23.run_parsurv(surv([("All", rows)]), {"dist": "exponential"})
    rate = sum(e for _, e in rows) / sum(u for u, _ in rows)
    assert r["values"]["medians"][0] == pytest.approx(math.log(2) / rate, rel=1e-4)


def test_weibull_uncensored_matches_scipy_and_time_ratio():
    from scipy import stats

    rng = np.random.default_rng(4)
    t = stats.weibull_min.rvs(1.7, scale=12, size=300, random_state=rng)
    r = stage23.run_parsurv(surv([("All", [(float(u), 1) for u in t])]), {"dist": "weibull"})
    c, _, scale = stats.weibull_min.fit(t, floc=0)
    assert 1 / r["values"]["sigma"] == pytest.approx(c, rel=1e-3)
    assert r["values"]["medians"][0] == pytest.approx(scale * math.log(2) ** (1 / c), rel=1e-3)
    t2 = stats.weibull_min.rvs(1.7, scale=24, size=300, random_state=rng)
    r2 = stage23.run_parsurv(surv([("A", [(float(u), 1) for u in t]), ("B", [(float(u), 1) for u in t2])]), {"dist": "weibull"})
    assert r2["values"]["timeRatios"][0] == pytest.approx(2, rel=0.15)


def test_lda_matches_sklearn():
    from sklearn.discriminant_analysis import LinearDiscriminantAnalysis

    rng = np.random.default_rng(9)
    g = ["Alpha"] * 30 + ["Beta"] * 30 + ["Gamma"] * 30
    X = rng.normal(0, 1, (90, 3)) + np.repeat([[0, 0, 0], [1.5, 0.5, 0], [0, 1.8, 0.4]], 30, axis=0)
    r = stage23.run_lda(mv(Group=g, A=list(X[:, 0]), B=list(X[:, 1]), C=list(X[:, 2])), {})
    sk = LinearDiscriminantAnalysis(solver="svd").fit(X, g)
    assert r["values"]["accuracy"] == pytest.approx(sk.score(X, g))
    ev = np.array(r["values"]["eigen"])
    assert ev / ev.sum() == pytest.approx(sk.explained_variance_ratio_, rel=1e-6)


def test_factor_two_clear_factors():
    rng = np.random.default_rng(1)
    n = 400
    f1, f2 = rng.normal(0, 1, n), rng.normal(0, 1, n)
    cols = {f"V{i + 1}": list(0.8 * (f1 if i < 3 else f2) + rng.normal(0, 0.5, n)) for i in range(6)}
    r = stage23.run_factor(mv(**cols), {})
    assert r["values"]["nfactors"] == 2
    L = np.abs(np.array(r["values"]["loadings"]))
    assert all(L[i, 0] > 0.7 and L[i, 1] < 0.2 for i in range(3)) or all(L[i, 1] > 0.7 and L[i, 0] < 0.2 for i in range(3))
    assert r["values"]["kmo"] > 0.6
