"""0.21: Bayesian t test and ANOVA, robust regression, RMST, repeated-measures correlation and qPCR.

All data are invented. Each check uses an independent route to the same number."""
import math
import os
import sys

import numpy as np
import pytest
from scipy import integrate, stats

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from graphstat import run, stage21  # noqa: E402


def col(title, values):
    return {"title": title, "values": [v for v in values if v is not None], "aligned": values}


def mv(**cols):
    out = []
    for k, v in cols.items():
        if isinstance(v[0], str):
            out.append({"title": k, "aligned": [None] * len(v), "text": list(v)})
        else:
            out.append({"title": k, "aligned": [None if x is None else float(x) for x in v]})
    return {"columns": out}


def bf10_by_effect_size(t, n_eff, df, r):
    """BF10 as the average likelihood of t over a Cauchy prior on the effect size, by direct integration."""
    like = lambda d: stats.nct.pdf(t, df, d * math.sqrt(n_eff)) * stats.cauchy.pdf(d, 0, r)  # noqa: E731
    return integrate.quad(like, -np.inf, np.inf, limit=400)[0] / stats.t.pdf(t, df)


@pytest.mark.parametrize("t,n1,n2", [(2.4, 12, None), (-0.8, 20, None), (3.1, 10, 14), (0.3, 25, 25)])
def test_jzs_bayes_factor_matches_direct_integration(t, n1, n2):
    r = math.sqrt(2) / 2
    got = stage21.jzs_bf10(t, n1, n2, r)
    n_eff, df = (n1, n1 - 1) if n2 is None else (n1 * n2 / (n1 + n2), n1 + n2 - 2)
    assert got == pytest.approx(bf10_by_effect_size(t, n_eff, df, r), rel=1e-4)


def test_bayes_t_runs_three_ways():
    a = [5.1, 6.0, 5.6, 6.3, 5.9, 6.8, 5.4, 6.1]
    b = [6.2, 7.1, 6.5, 7.4, 6.6, 7.9, 6.3, 7.0]
    data = {"columns": [col("A", a), col("B", b)]}
    u = run("bayesT", data, {"test": "unpaired"})["values"]
    assert u["p"] == pytest.approx(stats.ttest_ind(b, a).pvalue)
    assert u["bf10"] > 3 and u["bf01"] == pytest.approx(1 / u["bf10"])
    p = run("bayesT", data, {"test": "paired"})["values"]
    assert p["p"] == pytest.approx(stats.ttest_rel(b, a).pvalue)
    assert p["bf10"] > u["bf10"]  # pairing removes subject-to-subject scatter
    o = run("bayesT", {"columns": [col("A", a)]}, {"test": "oneSample", "hypothetical": 6})["values"]
    assert o["bf10"] < 1  # the mean is close to 6
    assert stage21.evidence_words(0.2).endswith("for no difference (H0)")


def test_bayes_anova_matches_bic_of_ols_models():
    import statsmodels.api as sm

    g = {"A": [3.1, 3.6, 2.9, 3.4, 3.8], "B": [4.0, 4.4, 3.9, 4.6, 4.2], "C": [3.3, 3.5, 3.0, 3.9, 3.6]}
    v = run("bayesAnova", {"columns": [col(k, x) for k, x in g.items()]}, {})["values"]
    y = np.concatenate(list(g.values()))
    X = np.column_stack([np.ones(len(y))] + [np.repeat([1.0 if j == i else 0.0 for j in range(3)], 5) for i in (1, 2)])
    full = sm.OLS(y, X).fit()
    null = sm.OLS(y, np.ones((len(y), 1))).fit()
    # BIC with sigma profiled out: N log(SSE/N) + k log N; the difference gives the Bayes factor.
    bic = lambda m, k: len(y) * math.log(m.ssr / len(y)) + k * math.log(len(y))  # noqa: E731
    assert v["bf10"] == pytest.approx(math.exp((bic(null, 1) - bic(full, 3)) / 2), rel=1e-9)
    assert v["p"] == pytest.approx(stats.f_oneway(*g.values()).pvalue)


def test_robust_regression_resists_an_outlier():
    x = list(range(1, 13))
    y = [2.1, 4.0, 6.2, 7.9, 10.1, 12.0, 13.8, 16.1, 18.0, 40.0, 22.1, 23.9]  # slope about 2, one wild point
    data = {"kind": "xy", "x": x, "columns": [{"title": "Y", "reps": [y]}]}
    f = run("robustReg", data, {"norm": "huber"})["values"]["fits"][0]
    assert abs(f["slope"] - 2) < abs(f["olsSlope"] - 2)
    assert f["slope"] == pytest.approx(2.0, abs=0.1)
    assert f["lowWeight"] >= 1
    t = run("robustReg", data, {"norm": "tukey"})["values"]["fits"][0]
    assert t["slope"] == pytest.approx(2.0, abs=0.1)


def surv(groups):
    x, cols = [], [[] for _ in groups]
    for gi, g in enumerate(groups):
        for t, e in g:
            x.append(t)
            for ci in range(len(groups)):
                cols[ci].append(e if ci == gi else None)
    return {"kind": "survival", "x": x, "columns": [{"title": f"G{i + 1}", "reps": [c]} for i, c in enumerate(cols)]}


def km_area(g, tau):
    """Area under the Kaplan-Meier curve up to tau, from a plain step-by-step product-limit estimate."""
    S, last, area = 1.0, 0.0, 0.0
    for t in sorted({t for t, e in g if e == 1 and t <= tau}):
        area += S * (t - last)
        n = sum(1 for u, _ in g if u >= t)
        d = sum(1 for u, e in g if u == t and e == 1)
        S *= 1 - d / n
        last = t
    return area + S * (tau - last)


def test_rmst_matches_km_area_and_plain_mean():
    times = [3, 5, 8, 9, 14, 20]
    v = run("rmst", surv([[(t, 1) for t in times]]), {"tau": 20})["values"]
    assert v["rmst"][0] == pytest.approx(np.mean(times))  # no censoring, tau at the last time: the mean
    g1 = [(4, 1), (6, 0), (9, 1), (12, 1), (15, 0), (21, 1), (25, 0)]
    g2 = [(7, 1), (11, 0), (16, 1), (19, 0), (24, 1), (30, 0), (33, 0)]
    v = run("rmst", surv([g1, g2]), {})["values"]
    assert v["tau"] == 25
    assert v["rmst"][0] == pytest.approx(km_area(g1, 25))
    assert v["rmst"][1] == pytest.approx(km_area(g2, 25))
    assert v["diff"] == pytest.approx(v["rmst"][1] - v["rmst"][0])
    assert all(s > 0 for s in v["se"])


def test_rm_correlation_matches_ancova_t():
    import statsmodels.api as sm

    rng = np.random.default_rng(3)
    subj, x, y = [], [], []
    for s in range(6):
        base_x, base_y = rng.normal(10, 3), rng.normal(50, 10)
        for _ in range(5):
            u = rng.normal(0, 1)
            subj.append(f"S{s}")
            x.append(base_x + u)
            y.append(base_y - 2 * u + rng.normal(0, 0.8))
    v = run("rmcorr", mv(Subject=subj, X=x, Y=y), {})["values"]
    levs = sorted(set(subj))
    D = np.column_stack([np.array(x)] + [[1.0 if s == L else 0.0 for s in subj] for L in levs])
    fit = sm.OLS(np.array(y), D).fit()
    t, df = fit.tvalues[0], fit.df_resid
    assert v["df"] == df
    assert v["r"] == pytest.approx(t / math.sqrt(t * t + df))
    assert v["p"] == pytest.approx(fit.pvalues[0])
    assert v["r"] < -0.8


def test_qpcr_delta_delta_ct():
    grp = ["Control"] * 3 + ["Treated"] * 3
    target = [24.0, 24.2, 23.8, 22.0, 22.3, 21.9]
    ref = [18.0, 18.1, 17.9, 18.0, 18.2, 17.9]
    v = run("qpcr", mv(Group=grp, Target=target, Ref=ref), {"control": "Control"})["values"]
    dct = np.array(target) - np.array(ref)
    ddct = dct[3:].mean() - dct[:3].mean()
    tr = next(s for s in v["groups"] if s["group"] == "Treated")
    assert tr["ddct"] == pytest.approx(ddct)
    assert tr["fold"] == pytest.approx(2 ** -ddct)
    assert tr["p"] == pytest.approx(stats.ttest_ind(dct[3:], dct[:3]).pvalue)
    ct = next(s for s in v["groups"] if s["group"] == "Control")
    assert ct["fold"] == pytest.approx(1.0)
    # With efficiencies (Pfaffl): log2 ratio = -dCt_target*log2(1+Et) + dCt_ref*log2(1+Er), per group mean.
    w = run("qpcr", mv(Group=grp, Target=target, Ref=ref), {"control": "Control", "effTarget": 95, "effRef": 100})["values"]
    lt = -np.array(target) * math.log2(1.95) + np.array(ref)
    expect = 2 ** (lt[3:].mean() - lt[:3].mean())
    assert next(s for s in w["groups"] if s["group"] == "Treated")["fold"] == pytest.approx(expect)
    assert v["table"]["kind"] == "column" and len(v["table"]["columns"]) == 2
