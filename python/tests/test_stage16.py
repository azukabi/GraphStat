"""0.16: effect sizes, equivalence tests, ANCOVA and repeated-measures corrections, checked against
statsmodels and pingouin (when installed)."""
import math
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from graphstat import run  # noqa: E402
from graphstat.anova import _gg_epsilon, _hf_epsilon, mauchly  # noqa: E402

rng = np.random.default_rng(16)


def col(title, xs):
    v = [float(x) for x in xs]
    return {"title": title, "values": v, "aligned": v}


def labels(res, tab=0):
    return {r["label"]: (r["cells"][0] if r.get("cells") else None) for r in res["tabs"][tab]["rows"]}


def test_cohen_d_and_ci_match_pingouin():
    pg = pytest.importorskip("pingouin")
    a, b = rng.normal(10, 2, 12), rng.normal(12, 2.5, 15)
    r = run("ttest", {"columns": [col("A", a), col("B", b)]}, {"test": "unpaired", "welch": False})
    L = labels(r)
    d = pg.compute_effsize(b, a, eftype="cohen")
    assert L["Cohen's d (difference / pooled SD)"] == pytest.approx(d, rel=1e-9)
    ci = L["95% CI of Cohen's d"]
    # The interval inverts the noncentral t: at each end, the observed t sits at the 2.5% tail.
    from scipy import stats
    k = math.sqrt(1 / len(a) + 1 / len(b))
    t, df = d / k, len(a) + len(b) - 2
    assert stats.nct.sf(t, df, ci["low"] / k) == pytest.approx(0.025, abs=1e-6)
    assert stats.nct.cdf(t, df, ci["high"] / k) == pytest.approx(0.025, abs=1e-6)
    lo, hi = pg.compute_esci(stat=d, nx=len(b), ny=len(a), eftype="cohen", confidence=0.95)
    assert ci["low"] == pytest.approx(lo, abs=0.1) and ci["high"] == pytest.approx(hi, abs=0.1)
    assert ci["low"] < d < ci["high"]


def test_tost_matches_pingouin():
    pg = pytest.importorskip("pingouin")
    a, b = rng.normal(10, 2, 30), rng.normal(10.3, 2, 30)
    r = run("tost", {"columns": [col("A", a), col("B", b)]}, {"design": "unpaired", "lower": -1.5, "upper": 1.5, "welch": False})
    ref = pg.tost(b, a, bound=1.5, paired=False, correction=False)
    assert r["values"]["p"] == pytest.approx(float(ref["pval"].iloc[0]), rel=1e-6)


def test_tost_paired_and_verdicts():
    x = rng.normal(5, 1, 25)
    y = x + rng.normal(0.05, 0.3, 25)
    r = run("tost", {"columns": [col("Before", x), col("After", y)]}, {"design": "paired", "lower": -0.5, "upper": 0.5})
    assert r["values"]["equivalent"] is True
    r2 = run("tost", {"columns": [col("Before", x), col("After", y + 3)]}, {"design": "paired", "lower": -0.5, "upper": 0.5})
    assert r2["values"]["equivalent"] is False
    assert labels(r2)["Conclusion"].startswith("Not equivalent")


def test_ancova_matches_statsmodels_type3():
    sm = pytest.importorskip("statsmodels.formula.api")
    from statsmodels.stats.anova import anova_lm
    import pandas as pd
    n = 36
    grp = np.repeat(["Low", "Mid", "High"], 12)
    age = rng.uniform(20, 60, n)
    yv = 3 + 0.2 * age + np.select([grp == "Low", grp == "Mid"], [0, 1.5], 3) + rng.normal(0, 1, n)
    data = {"columns": [{"title": "Group", "values": [None] * n, "text": list(grp)},
                        {"title": "Age", "values": list(map(float, age))},
                        {"title": "Score", "values": list(map(float, yv))}]}
    r = run("ancova", data, {"response": "Score", "factor": "Group", "covariates": ["Age"]})
    df = pd.DataFrame({"g": grp, "age": age - age.mean(), "y": yv})
    fit = sm.ols("y ~ C(g, Sum) + age", df).fit()
    a3 = anova_lm(fit, typ=3)
    assert r["values"]["p"] == pytest.approx(a3.loc["C(g, Sum)", "PR(>F)"], rel=1e-6)
    assert r["values"]["F"] == pytest.approx(a3.loc["C(g, Sum)", "F"], rel=1e-9)
    # Adjusted means are the predictions at the mean age.
    for lev, m in zip(r["values"]["levels"], r["values"]["adjusted"]):
        pred = fit.predict(pd.DataFrame({"g": [lev], "age": [0.0]}))[0]
        assert m == pytest.approx(pred, rel=1e-9)
    assert r["values"]["pSlopes"] is not None


def test_rm_corrections_and_mauchly_match_pingouin():
    pg = pytest.importorskip("pingouin")
    import pandas as pd
    n, k = 14, 4
    subj = rng.normal(0, 2, n)[:, None]
    mat = 10 + subj + np.array([0, 0.5, 1.5, 1.0]) + rng.normal(0, 1, (n, k)) * np.array([0.5, 1, 1.5, 2.5])
    gg = _gg_epsilon(mat)
    long = pd.DataFrame({"s": np.repeat(np.arange(n), k), "t": np.tile(np.arange(k), n), "y": mat.ravel()})
    assert gg == pytest.approx(pg.epsilon(long, dv="y", within="t", subject="s", correction="gg"), rel=1e-9)
    assert _hf_epsilon(gg, n, k) == pytest.approx(min(1.0, pg.epsilon(long, dv="y", within="t", subject="s", correction="hf")), rel=1e-9)
    sp = pg.sphericity(long, dv="y", within="t", subject="s")
    m = mauchly(mat)
    assert m["W"] == pytest.approx(sp.W, rel=1e-9)
    assert m["p"] == pytest.approx(sp.pval, rel=1e-6)
    cols = [col(f"T{j}", mat[:, j]) for j in range(k)]
    r = run("anova1", {"columns": cols}, {"test": "rm", "correction": "hf"})
    assert r["values"]["epsilon"] == pytest.approx(_hf_epsilon(gg, n, k))


def test_omega_squared():
    groups = [rng.normal(m, 1, 8) for m in (0, 0.5, 1.2)]
    r = run("anova1", {"columns": [col(f"G{i}", g) for i, g in enumerate(groups)]}, {"test": "ordinary"})
    L = labels(r)
    allv = np.concatenate(groups)
    ssb = sum(len(g) * (g.mean() - allv.mean()) ** 2 for g in groups)
    ssw = sum(((g - g.mean()) ** 2).sum() for g in groups)
    msw = ssw / (len(allv) - 3)
    assert L["Omega squared (ω²)"] == pytest.approx(max(0, (ssb - 2 * msw) / (ssb + ssw + msw)))
    assert math.isclose(L["Eta squared (η²)"], ssb / (ssb + ssw))


def test_new_chart_tabs():
    # Q-Q plot tab on normality tests.
    x = [4.1, 5.2, 3.9, 6.0, 5.5, 4.8, 5.1, 4.4]
    r = run("normality", {"columns": [{"title": "A", "values": x, "aligned": x}]}, {})
    qq = next(t for t in r["tabs"] if t["title"] == "Q-Q plot")["chart"]["sets"][0]
    assert len(qq["z"]) == 8 and qq["y"] == sorted(x) and abs(qq["z"][0] + qq["z"][-1]) < 1e-12
    # Density curve on a histogram, off when cumulative or turned off.
    v = [21, 34, 15, 27, 40, 18, 29, 52, 11, 36, 24, 47, 9, 31, 58, 26, 43, 13, 38, 22]
    c = {"columns": [{"title": "F", "values": v, "aligned": v}]}
    ch = run("freq", c, {"binWidth": 10})["tabs"]
    assert any((t.get("chart") or {}).get("density") for t in ch)
    ch = run("freq", c, {"binWidth": 10, "density": False})["tabs"]
    assert not any((t.get("chart") or {}).get("density") for t in ch)
    # Forest plot on Cox regression: hazard ratios with CIs around them.
    d = {"columns": [{"title": "T", "aligned": [5, 8, 12, 3, 9, 15, 7, 11, 6, 14]}, {"title": "E", "aligned": [1, 0, 1, 1, 0, 1, 1, 0, 1, 0]},
                     {"title": "Age", "aligned": [50, 60, 55, 70, 40, 65, 58, 45, 62, 48]}]}
    r = run("cox", d, {"time": "T", "event": "E"})
    f = next(t for t in r["tabs"] if t["title"] == "Forest plot")["chart"]
    assert f["kind"] == "forest" and len(f["rows"]) == 1 and f["rows"][0]["lo"] <= f["rows"][0]["est"] <= f["rows"][0]["hi"]
