"""0.22: McNemar, association measures, Scheirer-Ray-Hare, Schild analysis, operational model, EC values.
All data are invented here; results are checked against statsmodels or against values built into the data."""
import math
import os
import sys

import numpy as np
import pandas as pd
import pytest
from scipy import stats

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import graphstat  # noqa: E402
from graphstat import nonlin, stage22  # noqa: E402


def ct(rows, titles=("Yes", "No")):
    return {"columns": [{"title": t, "reps": [[r[j] for r in rows]]} for j, t in enumerate(titles)], "rowTitles": [f"R{i}" for i in range(len(rows))]}


def test_mcnemar_matches_statsmodels():
    from statsmodels.stats.contingency_tables import mcnemar
    for t in ([[30, 12], [4, 20]], [[50, 31], [12, 40]]):
        out = graphstat.run("contingency", ct(t), {"test": "mcnemar"})
        v = out["values"]
        exact = mcnemar(t, exact=True).pvalue
        chi = mcnemar(t, exact=False, correction=True)
        assert v["pExact"] == pytest.approx(exact, rel=1e-10)
        assert v["chi2"] == pytest.approx(chi.statistic, rel=1e-10)
        disc = t[0][1] + t[1][0]
        assert v["p"] == pytest.approx(exact if disc < 25 else chi.pvalue, rel=1e-10)
        assert v["ratio"] == pytest.approx(t[0][1] / t[1][0])


def test_association_measures():
    t = np.array([[20, 15, 5], [10, 25, 25]])
    chi = stats.chi2_contingency(t, correction=False)[0]
    v = graphstat.run("contingency", ct(t.tolist(), ("A", "B", "C")), {"test": "chi2"})["values"]
    assert v["cramerV"] == pytest.approx(math.sqrt(chi / (t.sum() * 1)), rel=1e-10)
    t2 = [[18, 7], [9, 16]]
    v2 = graphstat.run("contingency", ct(t2), {"test": "chi2"})["values"]
    a, b, c, d = 18, 7, 9, 16
    assert v2["phi"] == pytest.approx((a * d - b * c) / math.sqrt((a + b) * (c + d) * (a + c) * (b + d)), rel=1e-10)


def test_scheirer_ray_hare_balanced():
    import statsmodels.formula.api as smf
    from statsmodels.stats.anova import anova_lm
    rng = np.random.default_rng(5)
    R, NC, n = 3, 2, 6
    reps, recs = [], []
    for c in range(NC):
        sub = [[None] * R for _ in range(n)]
        for r in range(R):
            for i in range(n):
                v = float(np.exp(rng.normal(r * 0.5 + c * 0.3, 1)))
                sub[i][r] = v
                recs.append({"A": r, "B": c, "y": v})
        reps.append(sub)
    data = {"columns": [{"title": f"D{c}", "reps": reps[c]} for c in range(NC)], "rowTitles": [f"R{r}" for r in range(R)]}
    v = graphstat.run("srh", data, {})["values"]
    df = pd.DataFrame(recs)
    df["rank"] = stats.rankdata(df["y"])
    N = len(df)
    tab = anova_lm(smf.ols("rank ~ C(A) * C(B)", data=df).fit(), typ=2)
    ms = N * (N + 1) / 12
    for key, term in (("row", "C(A)"), ("col", "C(B)"), ("inter", "C(A):C(B)")):
        H = tab.loc[term, "sum_sq"] / ms
        assert v[key]["H"] == pytest.approx(H, rel=1e-8)
        assert v[key]["p"] == pytest.approx(stats.chi2.sf(H, tab.loc[term, "df"]), rel=1e-6)


def test_schild_recovers_pa2():
    # Curves shifted by a competitive antagonist with pKB = 8: dose ratio = 1 + [B]/KB.
    rng = np.random.default_rng(3)
    x = list(np.arange(-10, -3.4, 0.5))
    concs = [0, 1e-8, 1e-7, 1e-6]
    cols = []
    for b in concs:
        log50 = -7 + math.log10(1 + b / 1e-8)
        y = [5 + 95 / (1 + 10 ** ((log50 - xi) * 1.0)) + rng.normal(0, 1) for xi in x]
        cols.append({"title": "Control" if b == 0 else f"{b * 1e9:g} nM", "reps": [y]})
    v = graphstat.run("schild", {"x": x, "columns": cols}, {})["values"]
    assert v["pA2"] == pytest.approx(8, abs=0.15)
    assert v["slope"] == pytest.approx(1, abs=0.1)
    assert v["pKB"] == pytest.approx(8, abs=0.1)


def test_ec_values_and_operational_model():
    m = nonlin.get_model("logAgonist4", {"ecList": "10, 90"})
    p = {"Bottom": 0, "Top": 100, "LogEC50": -6, "HillSlope": 1.5}
    d = {n: f(p) for n, f, _, _ in m.derived}
    for F in (10, 90):
        assert m.f(np.array([math.log10(d[f"EC{F}"])]), p)[0] == pytest.approx(F)
    m = nonlin.get_model("logInhibitor4", {"ecList": "80"})
    p = {"Bottom": 0, "Top": 100, "LogIC50": -6, "HillSlope": -1.2}
    d = {n: f(p) for n, f, _, _ in m.derived}
    assert m.f(np.array([math.log10(d["IC80"])]), p)[0] == pytest.approx(20)
    op = nonlin.MODELS["operational"]
    p = {"Basal": 0, "Em": 100, "LogKA": -5, "LogTau": 0.5}
    d = {n: f(p) for n, f, _, _ in op.derived}
    tau = 10 ** 0.5
    assert d["Emax (observed)"] == pytest.approx(100 * tau / (1 + tau))
    assert op.f(np.array([d["LogEC50"]]), p)[0] == pytest.approx(d["Emax (observed)"] / 2)


def test_power_new_designs():
    from graphstat import power
    # Fisher z approximation: n = ((z_a + z_b) / atanh(r))^2 + 3.
    z = stats.norm.ppf(0.975) + stats.norm.ppf(0.8)
    assert power.run({}, {"design": "corr", "r": 0.3, "power": 0.8})["values"]["n"] == math.ceil((z / math.atanh(0.3)) ** 2 + 3)
    # Connor (1987) closed form for McNemar.
    p10, p01 = 0.2, 0.08
    pd_, d = p10 + p01, p10 - p01
    n = ((stats.norm.ppf(0.975) * math.sqrt(pd_) + stats.norm.ppf(0.8) * math.sqrt(pd_ - d * d)) / d) ** 2
    assert power.run({}, {"design": "mcnemar", "p10": p10, "p01": p01, "power": 0.8})["values"]["n"] == math.ceil(n)
