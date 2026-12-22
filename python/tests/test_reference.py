"""Results checked against SciPy and statsmodels on invented data.

Every data set here is made up for these tests. Each expected value is computed by an
independent library in the test itself, so no reference numbers are copied from anywhere.
"""
import os
import sys

import numpy as np
import pytest
from scipy import stats

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import graphstat  # noqa: E402

A = [12.1, 14.3, 11.8, 15.2, 13.7, 12.9, 14.8, 13.1]
B = [15.4, 16.1, 14.2, 17.9, 16.6, 15.0, 18.2, 16.3]
C = [13.0, 12.2, 14.9, 13.8, 12.5, 15.1, 13.3, 14.0]


def col(title, values):
    return {"title": title, "values": values, "aligned": values}


def close(a, b, rel=1e-6):
    assert a == pytest.approx(b, rel=rel, abs=1e-12)


def test_descriptive_matches_numpy():
    s = graphstat.run("descriptive", {"columns": [col("A", A)]}, {})["summary"][0]
    x = np.array(A)
    close(s["mean"], x.mean())
    close(s["sd"], x.std(ddof=1))
    close(s["sem"], stats.sem(x))
    lo, hi = stats.t.interval(0.95, len(x) - 1, loc=x.mean(), scale=stats.sem(x))
    close(s["ci_low"], lo)
    close(s["ci_high"], hi)
    close(s["median"], np.median(x))


def test_welch_and_unpaired_t():
    data = {"columns": [col("A", A), col("B", B)]}
    w = graphstat.run("ttest", data, {"test": "welch"})["values"]
    close(w["p"], stats.ttest_ind(A, B, equal_var=False).pvalue)
    u = graphstat.run("ttest", data, {"test": "unpaired"})["values"]
    close(u["p"], stats.ttest_ind(A, B).pvalue)


def test_paired_t():
    v = graphstat.run("ttest", {"columns": [col("A", A), col("B", B)]}, {"test": "paired"})["values"]
    r = stats.ttest_rel(A, B)
    close(v["p"], r.pvalue)
    close(abs(v["t"]), abs(r.statistic))
    assert v["df"] == len(A) - 1


def test_mann_whitney_exact():
    v = graphstat.run("ttest", {"columns": [col("A", A), col("B", B)]}, {"test": "mannWhitney"})["values"]
    close(v["p"], stats.mannwhitneyu(A, B, method="exact").pvalue)


def test_wilcoxon_signed_rank_exact():
    v = graphstat.run("ttest", {"columns": [col("A", A), col("C", C)]}, {"test": "wilcoxon"})["values"]
    close(v["p"], stats.wilcoxon(A, C, method="exact").pvalue)


def test_one_way_anova_and_kruskal():
    data = {"columns": [col("A", A), col("B", B), col("C", C)]}
    v = graphstat.run("anova1", data, {"test": "ordinary", "posttest": "tukey"})["values"]
    f = stats.f_oneway(A, B, C)
    close(v["F"], f.statistic)
    close(v["p"], f.pvalue)
    k = graphstat.run("anova1", data, {"test": "kruskal"})["values"]
    close(k["p"], stats.kruskal(A, B, C).pvalue, rel=1e-4)


def test_tukey_matches_scipy():
    data = {"columns": [col("A", A), col("B", B), col("C", C)]}
    v = graphstat.run("anova1", data, {"test": "ordinary", "posttest": "tukey"})["values"]
    ref = stats.tukey_hsd(A, B, C).pvalue
    got = [c["p"] for c in v["comparisons"]]
    for g, (i, j) in zip(got, [(0, 1), (0, 2), (1, 2)]):
        close(g, ref[i, j], rel=1e-3)


def test_linear_regression():
    x = [1, 2, 3, 4, 5, 6, 7, 8]
    y = [2.3, 4.1, 5.8, 8.4, 9.9, 12.2, 13.8, 16.5]
    f = graphstat.run("linreg", {"kind": "xy", "x": x, "columns": [{"title": "Y", "reps": [y]}]}, {})["values"]["fits"][0]
    r = stats.linregress(x, y)
    close(f["slope"], r.slope)
    close(f["intercept"], r.intercept)
    close(f["r2"], r.rvalue ** 2)
    close(f["p"], r.pvalue)


def test_pearson_correlation():
    x = [3.1, 4.5, 2.2, 5.8, 6.1, 3.9, 7.4, 5.0, 4.2, 6.6]
    y = [10.2, 12.9, 9.1, 15.5, 14.8, 11.0, 18.3, 13.1, 12.5, 16.9]
    v = graphstat.run("correlation", {"kind": "xy", "x": x, "xTitle": "X", "columns": [{"title": "Y", "reps": [y]}]}, {})["values"]
    r = stats.pearsonr(x, y)
    close(v["r"][0], r.statistic)
    close(v["p"][0], r.pvalue)


def ctab(counts):
    return {"kind": "contingency", "rowTitles": ["Group 1", "Group 2"],
            "columns": [{"title": c, "reps": [[r[j] for r in counts]]} for j, c in enumerate(["Yes", "No"])]}


def test_chi_square_and_fisher():
    counts = [[34, 66], [18, 82]]
    v = graphstat.run("contingency", ctab(counts), {"test": "chi2"})["values"]
    ref = stats.chi2_contingency(counts, correction=False)
    close(v["chi2"], ref.statistic)
    f = graphstat.run("contingency", ctab(counts), {"test": "fisher", "effect": "or"})["values"]
    close(f["p"], stats.fisher_exact(counts).pvalue)


def test_logrank_matches_statsmodels():
    from statsmodels.duration.survfunc import survdiff
    g1 = [(5, 1), (8, 1), (12, 0), (15, 1), (21, 1), (27, 0), (33, 1), (40, 0)]
    g2 = [(11, 1), (19, 0), (24, 1), (31, 1), (38, 0), (45, 1), (52, 0), (60, 0)]
    x, c1, c2 = [], [], []
    for t, e in g1:
        x.append(t); c1.append(e); c2.append(None)
    for t, e in g2:
        x.append(t); c1.append(None); c2.append(e)
    data = {"kind": "survival", "x": x, "columns": [{"title": "One", "reps": [c1]}, {"title": "Two", "reps": [c2]}]}
    v = graphstat.run("survival", data, {})["values"]
    times = [t for t, _ in g1 + g2]
    status = [e for _, e in g1 + g2]
    group = [0] * len(g1) + [1] * len(g2)
    chi2, p = survdiff(times, status, group)
    close(v["logrankChi2"], chi2, rel=1e-6)
    close(v["logrankP"], p, rel=1e-6)


def test_shapiro_wilk():
    v = graphstat.run("normality", {"columns": [col("B", B)]}, {})["values"]
    close(v["shapiro"]["p"][0], stats.shapiro(B).pvalue, rel=1e-3)
    close(v["shapiro"]["stat"][0], stats.shapiro(B).statistic, rel=1e-4)
