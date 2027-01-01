"""0.19: meta-analysis, GLMs, two ROC curves, competing risks and ART post-hoc comparisons,
checked against statsmodels, lifelines and direct formulas."""
import math
import os
import sys

import numpy as np
import pytest
from scipy import optimize, stats

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import graphstat  # noqa: E402
from graphstat import run, stage19  # noqa: E402


def mv(**cols):
    out = []
    for k, v in cols.items():
        if isinstance(v[0], str):
            out.append({"title": k, "aligned": [None] * len(v), "text": list(v)})
        else:
            out.append({"title": k, "aligned": [None if x is None else float(x) for x in v]})
    return {"columns": out}


# Invented studies: an estimate (a mean difference) and its standard error.
Y = np.array([0.42, 0.10, 0.65, -0.05, 0.31, 0.55, 0.20, 0.80])
SE = np.array([0.15, 0.20, 0.25, 0.18, 0.12, 0.30, 0.10, 0.35])


def test_version():
    assert graphstat.VERSION.count(".") == 2


@pytest.mark.parametrize("method,sm_method", [("dl", "chi2"), ("pm", "iterated")])
def test_meta_matches_statsmodels(method, sm_method):
    meta = pytest.importorskip("statsmodels.stats.meta_analysis")
    r = run("meta", mv(Study=[f"S{i}" for i in range(len(Y))], Est=list(Y), SE=list(SE)), {"model": "random", "tau2": method})
    ref = meta.combine_effects(Y, SE ** 2, method_re=sm_method)
    v = r["values"]
    tol = 1e-8 if method == "dl" else 1e-4  # statsmodels stops its Paule-Mandel iteration early; ours solves Q = k - 1 exactly
    assert v["tau2"] == pytest.approx(ref.tau2, rel=tol * 10)
    assert v["pooled"] == pytest.approx(ref.mean_effect_re, rel=tol)
    lo, hi = ref.mean_effect_re - 1.959963984540054 * ref.sd_eff_w_re, ref.mean_effect_re + 1.959963984540054 * ref.sd_eff_w_re
    assert v["lo"] == pytest.approx(lo, rel=tol) and v["hi"] == pytest.approx(hi, rel=tol)
    assert v["Q"] == pytest.approx(ref.q, rel=1e-8)
    fixed = run("meta", mv(Study=[f"S{i}" for i in range(len(Y))], Est=list(Y), SE=list(SE)), {"model": "fixed"})["values"]
    assert fixed["pooled"] == pytest.approx(ref.mean_effect_fe, rel=1e-8)


def test_meta_reml_maximizes_the_restricted_likelihood():
    def nll(t):
        w = 1 / (SE ** 2 + t)
        mu = np.sum(w * Y) / np.sum(w)
        return 0.5 * (np.sum(np.log(SE ** 2 + t)) + math.log(np.sum(w)) + np.sum(w * (Y - mu) ** 2))

    best = optimize.minimize_scalar(nll, bounds=(0, 5), method="bounded", options={"xatol": 1e-12}).x
    assert stage19._tau2_reml(Y, SE ** 2) == pytest.approx(best, abs=1e-6)


def test_meta_ratio_from_confidence_limits_and_egger():
    sm = pytest.importorskip("statsmodels.api")
    rr = np.exp(Y)
    lo, hi = np.exp(Y - 1.959963984540054 * SE), np.exp(Y + 1.959963984540054 * SE)
    r = run("meta", mv(Study=[f"S{i}" for i in range(len(Y))], RR=list(rr), Lower=list(lo), Upper=list(hi)), {"input": "ci", "measure": "ratio", "model": "fixed"})
    w = 1 / SE ** 2
    assert r["values"]["pooled"] == pytest.approx(math.exp(np.sum(w * Y) / np.sum(w)), rel=1e-8)
    small = next(t for t in r["tabs"] if t["title"] == "Small-study effects")
    ols = sm.OLS(Y / SE, sm.add_constant(1 / SE)).fit()
    assert small["rows"][1]["cells"][0] == pytest.approx(ols.params[0], rel=1e-8)
    assert small["rows"][5]["cells"][0] == pytest.approx(ols.pvalues[0], rel=1e-8)
    forest = next(t for t in r["tabs"] if t["title"] == "Forest plot")["chart"]
    assert forest["log"] and forest["rows"][-1]["pooled"]


@pytest.mark.parametrize("family,link", [("gaussian", None), ("binomial", None), ("poisson", None), ("gamma", "log"), ("binomial", "probit")])
def test_glm_matches_statsmodels(family, link):
    sm = pytest.importorskip("statsmodels.api")
    rng = np.random.default_rng(19)
    n = 120
    x = rng.normal(size=n)
    g = np.array(["ctl", "trt"] * 60)
    eta = 0.3 + 0.6 * x + 0.5 * (g == "trt")
    y = {"gaussian": eta + rng.normal(size=n), "binomial": (rng.uniform(size=n) < 1 / (1 + np.exp(-eta))).astype(float),
         "poisson": rng.poisson(np.exp(eta)).astype(float), "gamma": rng.gamma(2.0, np.exp(eta) / 2.0)}[family]
    params = {"outcome": "Y", "predictors": ["X", "G"], "family": family, "refs": {"G": "ctl"}}
    if link:
        params["link"] = link
    r = run("glm", mv(Y=list(y), X=list(x), G=list(g)), params)
    L = sm.families.links
    lk = {"probit": L.Probit(), "log": L.Log()}.get(link)
    fam = {"gaussian": sm.families.Gaussian, "binomial": sm.families.Binomial, "poisson": sm.families.Poisson, "gamma": sm.families.Gamma}[family]
    ref = sm.GLM(y, sm.add_constant(np.column_stack([x, (g == "trt").astype(float)])), family=fam(lk) if lk else fam()).fit()
    assert np.allclose(r["values"]["coef"], ref.params, atol=1e-6)
    assert np.allclose(r["values"]["se"], ref.bse, rtol=1e-5)
    assert r["values"]["aic"] == pytest.approx(ref.aic, rel=1e-8)


def _delong_bruteforce(s1, s2, y):
    pos, neg = y == 1, y == 0

    def psi(a, b):
        return (a > b) + 0.5 * (a == b)

    out = []
    for s in (s1, s2):
        M = psi(s[pos][:, None], s[neg][None, :])
        out.append((M.mean(), M.mean(axis=1), M.mean(axis=0)))
    (A, v10a, v01a), (B, v10b, v01b) = out
    m, n = pos.sum(), neg.sum()
    s10 = np.cov(v10a, v10b)
    s01 = np.cov(v01a, v01b)
    var = (s10[0, 0] + s10[1, 1] - 2 * s10[0, 1]) / m + (s01[0, 0] + s01[1, 1] - 2 * s01[0, 1]) / n
    return A, B, var


def test_two_roc_curves_paired_delong():
    rng = np.random.default_rng(5)
    n = 90
    y = (rng.uniform(size=n) < 0.4).astype(int)
    s1 = np.round(y * 1.2 + rng.normal(size=n), 1)  # rounded, so there are ties
    s2 = np.round(y * 0.5 + 0.6 * s1 + rng.normal(size=n), 1)
    r = run("rocCompare", {**mv(Disease=list(y.astype(float)), TestA=list(s1), TestB=list(s2)), "tableKind": "multivar"}, {})
    A, B, var = _delong_bruteforce(s1, s2, y)
    v = r["values"]
    assert v["A"] == pytest.approx(A, rel=1e-12) and v["B"] == pytest.approx(B, rel=1e-12)
    assert v["se"] == pytest.approx(math.sqrt(var), rel=1e-10)
    assert v["p"] == pytest.approx(2 * stats.norm.sf(abs(A - B) / math.sqrt(var)), rel=1e-8)


def test_two_roc_curves_unpaired():
    rng = np.random.default_rng(6)
    cols = [rng.normal(0, 1, 30), rng.normal(1.2, 1, 25), rng.normal(0, 1, 40), rng.normal(0.4, 1, 35)]
    data = {"columns": [{"title": t, "values": list(map(float, c))} for t, c in zip(["Ctl A", "Pat A", "Ctl B", "Pat B"], cols)]}
    v = run("rocCompare", data, {})["values"]
    a, sa = stage19.delong_single(cols[1], cols[0])
    b, sb = stage19.delong_single(cols[3], cols[2])
    assert v["diff"] == pytest.approx(a - b) and v["se"] == pytest.approx(math.sqrt(sa ** 2 + sb ** 2))


def _cr_data(rng, n, shift, digits=2):
    t1 = rng.exponential(1 / (0.10 * shift), n)
    t2 = rng.exponential(1 / 0.07, n)
    c = rng.uniform(0, 25, n)
    t = np.minimum.reduce([t1, t2, c])
    code = np.where(t == t1, 1, np.where(t == t2, 2, 0))
    return (np.round(t, digits) if digits else t), code


def test_cumulative_incidence_matches_lifelines():
    lifelines = pytest.importorskip("lifelines")
    rng = np.random.default_rng(3)
    t, code = _cr_data(rng, 150, 1.0, digits=None)  # no tied times: lifelines jitters ties
    tt, f, se, _ = stage19.aalen_johansen(t, code, 1)
    ajf = lifelines.AalenJohansenFitter(calculate_variance=False).fit(t, code, event_of_interest=1)
    ref = ajf.cumulative_density_
    times = ref.index.values
    vals = ref.iloc[:, 0].values
    ours = np.array([f[np.searchsorted(tt, x, "right") - 1] for x in times])
    assert np.allclose(ours, vals, atol=1e-10)
    assert np.all(np.diff(f) >= -1e-15) and f[-1] < 1


def test_cumulative_incidence_se_matches_direct_sum():
    rng = np.random.default_rng(4)
    t, code = _cr_data(rng, 60, 1.0)
    tt, f, se, _ = stage19.aalen_johansen(t, code, 1)
    # The same Marubini-Valsecchi variance, summed term by term.
    times = np.unique(t[code != 0])
    S, F, hist = 1.0, 0.0, []
    for j, tj in enumerate(times):
        Yk = np.sum(t >= tj)
        da = np.sum((t == tj) & (code != 0))
        dc = np.sum((t == tj) & (code == 1))
        F += S * dc / Yk
        hist.append((S, dc, da, Yk, F))
        var = 0.0
        for Sp, c, a, Yy, Fk in hist:
            if Yy - a > 0:
                var += (F - Fk) ** 2 * a / (Yy * (Yy - a))
            var += Sp ** 2 * c * (Yy - c) / Yy ** 3 - 2 * (F - Fk) * Sp * c / Yy ** 2
        S *= 1 - da / Yk
        assert se[j + 1] == pytest.approx(math.sqrt(max(var, 0)), rel=1e-9, abs=1e-12)


def test_competing_risks_test_detects_a_difference_and_holds_its_level():
    rng = np.random.default_rng(8)
    ta, ca = _cr_data(rng, 120, 1.0)
    tb, cb = _cr_data(rng, 120, 2.5)
    data = mv(Time=list(np.concatenate([ta, tb])), Status=list(np.concatenate([ca, cb]).astype(float)), Group=["A"] * 120 + ["B"] * 120)
    v = run("cmprisk", data, {"permutations": 500})["values"]
    assert v["p"] < 0.01 and v["pAsym"] < 0.01
    # Under the null the asymptotic P values should be roughly uniform: few below 0.05.
    hits = 0
    for k in range(60):
        r2 = np.random.default_rng(100 + k)
        t1, c1 = _cr_data(r2, 80, 1.0)
        t2, c2 = _cr_data(r2, 80, 1.0)
        z, V = stage19.gray_stat(np.concatenate([t1, t2]), np.concatenate([c1, c2]).astype(float), np.repeat([0, 1], 80), 1.0, 2)
        hits += stats.chi2.sf(z[1] ** 2 / V[1, 1], 1) < 0.05
    assert hits <= 9


def test_art_posthoc_matches_contrasts_on_aligned_ranks():
    sm = pytest.importorskip("statsmodels.formula.api")
    import pandas as pd

    rng = np.random.default_rng(12)
    R, NC, n = 3, 2, 6
    reps, recs = [], []
    for c in range(NC):
        sub = [[None] * R for _ in range(n)]
        for r in range(R):
            for i in range(n):
                v = float(np.exp(rng.normal(r * 0.5 + c * 0.3, 0.7)))
                sub[i][r] = v
                recs.append({"A": r, "B": c, "y": v})
        reps.append(sub)
    data = {"columns": [{"title": f"D{c}", "reps": reps[c]} for c in range(NC)], "rowTitles": [f"R{r}" for r in range(R)]}
    res = run("art", data, {"posthoc": "bonferroni"})
    tab = next(t for t in res["tabs"] if t["title"] == "Multiple comparisons")
    df = pd.DataFrame(recs)
    gm = df.y.mean()
    cell = df.groupby(["A", "B"]).y.transform("mean")
    ma = df.groupby("A").y.transform("mean")
    d = df.assign(r=stats.rankdata(df.y - cell + ma - gm))
    fit = sm.ols("r ~ C(A, Sum) * C(B, Sum)", data=d).fit()
    # R0 vs R1 on the row factor's aligned ranks: marginal means from the cell means model.
    cm = d.groupby(["A", "B"]).r.mean().unstack()
    diff = cm.loc[0].mean() - cm.loc[1].mean()
    se = math.sqrt(fit.mse_resid * (NC * (1 / n + 1 / n)) / NC ** 2)  # each level mean averages NC cells of n values
    p = min(1.0, 2 * stats.t.sf(abs(diff / se), fit.df_resid) * 3)
    first = next(rw for rw in tab["rows"] if rw["label"] == "R0 vs. R1")
    assert first["cells"][0] == pytest.approx(diff, rel=1e-10)
    assert first["cells"][1] == pytest.approx(p, rel=1e-8)
    anova_tab = res["tabs"][0]
    assert anova_tab["columns"][-1].startswith("Partial")
