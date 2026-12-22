"""0.18: bootstrap CIs, permutation tests and the aligned rank transform ANOVA."""
import os
import sys

import numpy as np
import pandas as pd
import pytest
from scipy import stats

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import graphstat  # noqa: E402


def _cols(*groups):
    return [{"title": f"G{i + 1}", "values": list(map(float, g)), "aligned": list(map(float, g))} for i, g in enumerate(groups)]


def test_bootstrap_matches_scipy():
    rng = np.random.default_rng(5)
    a = rng.normal(10, 2, 20)
    v = graphstat.run("bootstrap", {"columns": _cols(a)}, {"method": "percentile", "resamples": 5000, "seed": 7})["values"]
    ref = stats.bootstrap((a,), np.mean, n_resamples=5000, method="percentile", random_state=np.random.default_rng(7), vectorized=True)
    assert v["lo"][0] == pytest.approx(ref.confidence_interval.low, rel=1e-9)
    assert v["hi"][0] == pytest.approx(ref.confidence_interval.high, rel=1e-9)
    assert v["estimates"][0] == pytest.approx(a.mean())


def test_permutation_exact_two_groups():
    # 3 vs 3: the most extreme of 20 splits, two-tailed => 2/20.
    v = graphstat.run("permutation", {"columns": _cols([1, 2, 3], [4, 5, 6])}, {})["values"]
    assert v["exact"] and v["p"] == pytest.approx(0.1)
    # Paired sign flips, 4 pairs all positive: two-tailed 2/16.
    d = {"columns": _cols([1, 2, 3, 4], [2, 4, 6, 8])}
    v = graphstat.run("permutation", d, {"design": "paired"})["values"]
    assert v["p"] == pytest.approx(2 / 16)


def test_permutation_anova_close_to_f():
    rng = np.random.default_rng(3)
    g = [rng.normal(m, 1, 12) for m in (0, 0.5, 1.0)]
    v = graphstat.run("permutation", {"columns": _cols(*g)}, {"design": "anova", "permutations": 20000})["values"]
    assert v["statistic"] == pytest.approx(stats.f_oneway(*g).statistic)
    assert abs(v["p"] - stats.f_oneway(*g).pvalue) < 0.01


def _art_reference(df):
    """ART by hand with pandas + statsmodels (Type III, sum contrasts)."""
    import statsmodels.formula.api as smf
    from statsmodels.stats.anova import anova_lm
    gm = df.y.mean()
    cell = df.groupby(["A", "B"]).y.transform("mean")
    ma = df.groupby("A").y.transform("mean")
    mb = df.groupby("B").y.transform("mean")
    resid = df.y - cell
    out = {}
    for key, eff, term in (("row", ma - gm, "C(A, Sum)"), ("col", mb - gm, "C(B, Sum)"), ("inter", cell - ma - mb + gm, "C(A, Sum):C(B, Sum)")):
        d = df.assign(r=stats.rankdata(resid + eff))
        t = anova_lm(smf.ols("r ~ C(A, Sum) * C(B, Sum)", data=d).fit(), typ=3)
        out[key] = (t.loc[term, "F"], t.loc[term, "PR(>F)"])
    return out


@pytest.mark.parametrize("unbalanced", [False, True])
def test_art_matches_statsmodels(unbalanced):
    rng = np.random.default_rng(11)
    R, C, n = 3, 2, 5
    reps = []
    recs = []
    for c in range(C):
        sub = [[None] * R for _ in range(n)]
        for r in range(R):
            k = n - (1 if unbalanced and (r + c) % 2 else 0)
            for i in range(k):
                v = float(np.exp(rng.normal(r * 0.4 + c * 0.6, 0.8)))
                sub[i][r] = v
                recs.append({"A": r, "B": c, "y": v})
        reps.append(sub)
    data = {"columns": [{"title": f"D{c}", "reps": reps[c]} for c in range(C)], "rowTitles": [f"R{r}" for r in range(R)]}
    v = graphstat.run("art", data, {})["values"]
    ref = _art_reference(pd.DataFrame(recs))
    for key in ("row", "col", "inter"):
        assert v[key]["F"] == pytest.approx(ref[key][0], rel=1e-8)
        assert v[key]["p"] == pytest.approx(ref[key][1], rel=1e-6)
