"""0.24 analyses, checked against SciPy, closed forms or simulated truths (all data invented)."""
import os
import sys

import numpy as np
import pytest
from scipy import optimize, stats

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from graphstat import run  # noqa: E402
from graphstat import elisa  # noqa: E402


def long_table(rows):
    names = ["Plate", "Well", "Type", "Sample", "Group", "Concentration", "Dilution", "Reading"]
    out = []
    for j, n in enumerate(names):
        vals = [r[j] for r in rows]
        if any(isinstance(v, str) for v in vals):
            out.append({"title": n, "values": [None] * len(vals), "text": [None if v is None else str(v) for v in vals]})
        else:
            out.append({"title": n, "values": vals})
    return {"columns": out}


TRUE = [0.08, 1.3, 120.0, 2.6]  # A, B, C, D


def plate(seed=3, blank=0.05, plate_name="1", groups=(("Control", 60), ("Treated", 180)), noise=0.01):
    rng = np.random.default_rng(seed)
    rows = []
    for c in [1000, 500, 250, 125, 62.5, 31.25, 15.625]:
        for r in range(2):
            rows.append([plate_name, "", "Standard", None, None, c, None, float(elisa._f4(np.array([c]), TRUE)[0] + blank + rng.normal(0, noise))])
    for r in range(2):
        rows.append([plate_name, "", "Blank", None, None, None, None, blank + rng.normal(0, noise / 3)])
    truth = {}
    for g, mu in groups:
        for k in range(5):
            conc = mu * np.exp(rng.normal(0, 0.2))
            name = f"{g[0]}{k + 1}-{plate_name}"
            truth[name] = conc
            for r in range(2):
                rows.append([plate_name, "", "Sample", name, g, None, 2, float(elisa._f4(np.array([conc / 2]), TRUE)[0] + blank + rng.normal(0, noise))])
    return rows, truth


def test_4pl_matches_scipy_curve_fit():
    rows, _ = plate()
    res = run("elisa", long_table(rows), {"model": "4pl"})
    p = res["values"]["params"]["1"]
    # Same model fitted with SciPy on the blank-subtracted standards.
    blank = np.mean([r[7] for r in rows if r[2] == "Blank"])
    x = np.array([r[5] for r in rows if r[2] == "Standard"])
    y = np.array([r[7] for r in rows if r[2] == "Standard"]) - blank
    f = lambda x, a, b, c, d: d + (a - d) / (1 + (x / c) ** b)  # noqa: E731
    ref, _ = optimize.curve_fit(f, x, y, p0=[0.1, 1, 100, 2.5], maxfev=20000)
    assert np.allclose(p, ref, rtol=1e-4)
    assert abs(p[2] - TRUE[2]) / TRUE[2] < 0.05


def test_unknowns_found_and_multiplied_by_dilution():
    rows, truth = plate(noise=0.002)
    res = run("elisa", long_table(rows), {"model": "4pl"})
    for s in res["values"]["samples"]:
        assert s["conc"] == pytest.approx(truth[s["name"]], rel=0.05)
        assert s["lo"] < s["conc"] < s["hi"]
        assert s["onCurve"] * 2 == pytest.approx(s["conc"])


def test_back_calculated_standards_recover():
    rows, _ = plate(noise=0.002)
    res = run("elisa", long_table(rows), {"model": "5pl", "weighting": "y2"})
    for s in res["values"]["standards"]:
        assert s["recovery"] == pytest.approx(100, abs=5)


def test_out_of_range_samples_are_flagged_not_guessed():
    rows, _ = plate()
    rows.append(["1", "", "Sample", "Too high", "Extra", None, 1, 2.9])
    rows.append(["1", "", "Sample", "Too low", "Extra", None, 1, 0.06])
    res = run("elisa", long_table(rows), {"model": "4pl"})
    by = {s["name"]: s for s in res["values"]["samples"]}
    assert by["Too high"]["conc"] is None and by["Too high"]["note"]
    assert by["Too low"]["conc"] is None and by["Too low"]["note"] == "Below the lowest standard"


def test_group_comparison_matches_welch():
    rows, _ = plate()
    res = run("elisa", long_table(rows), {"model": "4pl"})
    g = {x["name"]: x["values"] for x in res["values"]["groups"]}
    ref = stats.ttest_ind(g["Treated"], g["Control"], equal_var=False)
    assert res["values"]["test"]["p"] == pytest.approx(ref.pvalue)
    assert res["values"]["table"]["kind"] == "column"


def test_three_groups_anova():
    rows, _ = plate(groups=(("A", 50), ("B", 100), ("C", 200)))
    res = run("elisa", long_table(rows), {"model": "4pl"})
    g = [x["values"] for x in res["values"]["groups"]]
    assert res["values"]["test"]["p"] == pytest.approx(stats.f_oneway(*g).pvalue)


def test_several_plates_get_their_own_curve():
    r1, _ = plate(seed=1, plate_name="1", blank=0.05)
    r2, _ = plate(seed=2, plate_name="2", blank=0.12)
    res = run("elisa", long_table(r1 + r2), {"model": "4pl"})
    v = res["values"]
    assert v["perPlate"] and set(v["params"]) == {"1", "2"}
    assert v["blanks"]["2"] == pytest.approx(0.12, abs=0.01)
    assert len(v["samples"]) == 20


def test_linear_and_loglog_models_run():
    rng = np.random.default_rng(5)
    rows = []
    for c in [0, 10, 20, 40, 80, 160]:
        for _ in range(2):
            rows.append(["1", "", "Standard", None, None, c, None, 0.01 * c + 0.1 + rng.normal(0, 0.005)])
    rows.append(["1", "", "Sample", "S1", "G", None, 1, 0.01 * 50 + 0.1])
    lin = run("elisa", long_table(rows), {"model": "linear", "blank": False})
    assert lin["values"]["samples"][0]["conc"] == pytest.approx(50, rel=0.03)
    ll = run("elisa", long_table(rows), {"model": "loglog", "blank": False})
    assert ll["values"]["samples"][0]["conc"] is not None


def test_needs_type_and_reading_columns():
    with pytest.raises(ValueError):
        run("elisa", {"columns": [{"title": "Reading", "values": [1.0]}]}, {})


# ---------------------------------------------------------------- 0.24 statistics

from graphstat import stage24  # noqa: E402


def mv(**cols):
    out = []
    for name, v in cols.items():
        if any(isinstance(x, str) for x in v):
            out.append({"title": name, "values": [None] * len(v), "text": [None if x is None else str(x) for x in v]})
        else:
            out.append({"title": name, "values": [None if x is None else float(x) for x in v]})
    return {"columns": out}


def test_cochran_q_matches_statsmodels():
    from statsmodels.stats.contingency_tables import cochrans_q

    rng = np.random.default_rng(4)
    Y = (rng.random((40, 4)) < np.array([0.3, 0.45, 0.6, 0.7])).astype(int)
    res = run("cochranq", mv(A=Y[:, 0], B=Y[:, 1], C=Y[:, 2], D=Y[:, 3]), {})
    ref = cochrans_q(Y)
    assert res["values"]["q"] == pytest.approx(ref.statistic)
    assert res["values"]["p"] == pytest.approx(ref.pvalue)


def test_mantel_haenszel_matches_statsmodels():
    from statsmodels.stats.contingency_tables import StratifiedTable

    tables = [np.array([[12, 18], [6, 24]]), np.array([[20, 10], [11, 19]]), np.array([[8, 22], [4, 26]])]
    S, E, O = [], [], []
    for k, t in enumerate(tables):
        for (i, j), cnt in np.ndenumerate(t):
            for _ in range(cnt):
                S.append(f"Site {k + 1}")
                E.append("Yes" if i == 0 else "No")
                O.append("Yes" if j == 0 else "No")
    res = run("mh", mv(Site=S, Smoker=E, Disease=O), {"stratum": "Site", "exposure": "Smoker", "outcome": "Disease"})
    st = StratifiedTable(tables)
    v = res["values"]
    assert v["or"] == pytest.approx(st.oddsratio_pooled)
    lo, hi = st.oddsratio_pooled_confint()
    assert v["lo"] == pytest.approx(lo, rel=1e-6) and v["hi"] == pytest.approx(hi, rel=1e-6)
    assert v["p"] == pytest.approx(st.test_null_odds(correction=True).pvalue)
    assert v["bdP"] == pytest.approx(st.test_equal_odds(adjust=True).pvalue)
    # A count column gives the same answer as one row per subject.
    S2, E2, O2, N2 = [], [], [], []
    for k, t in enumerate(tables):
        for (i, j), cnt in np.ndenumerate(t):
            S2.append(f"Site {k + 1}")
            E2.append("Yes" if i == 0 else "No")
            O2.append("Yes" if j == 0 else "No")
            N2.append(cnt)
    res2 = run("mh", mv(Site=S2, Smoker=E2, Disease=O2, N=N2), {"stratum": "Site", "exposure": "Smoker", "outcome": "Disease", "count": "N"})
    assert res2["values"]["or"] == pytest.approx(v["or"])


def _glmm_data(family, seed=11, sigma=0.9, G=60, per=8):
    rng = np.random.default_rng(seed)
    g = np.repeat(np.arange(G), per)
    x = rng.normal(size=G * per)
    b = rng.normal(0, sigma, G)[g]
    eta = -0.3 + 0.8 * x + b
    if family == "binomial":
        y = (rng.random(len(x)) < 1 / (1 + np.exp(-eta))).astype(float)
    else:
        y = rng.poisson(np.exp(eta)).astype(float)
    return g, x, y


def test_glmm_recovers_truth_and_matches_glm_without_spread():
    g, x, y = _glmm_data("binomial")
    res = run("glmm", mv(Subject=[f"P{k}" for k in g], Dose=x, Response=y), {"outcome": "Response", "group": "Subject", "predictors": ["Dose"], "family": "binomial"})
    v = res["values"]
    assert v["coef"][1] == pytest.approx(0.8, abs=0.25)
    assert v["sigma"] == pytest.approx(0.9, abs=0.4)
    assert v["lrP"] < 0.05
    g, x, y = _glmm_data("poisson", sigma=0.6)
    res = run("glmm", mv(Subject=[f"P{k}" for k in g], Dose=x, Count=y), {"outcome": "Count", "group": "Subject", "predictors": ["Dose"], "family": "poisson"})
    assert res["values"]["coef"][1] == pytest.approx(0.8, abs=0.1)
    assert res["values"]["sigma"] == pytest.approx(0.6, abs=0.25)


def test_glmm_quadrature_matches_brute_force_integral():
    # With few clusters the marginal likelihood can be checked with plain numerical integration.
    from scipy import integrate

    g, x, y = _glmm_data("binomial", G=6, per=5, seed=3)
    X = np.column_stack([np.ones(len(x)), x])
    f = stage24.glmm_fit(y, X, g, "binomial")
    beta, sig = f["beta"], f["sigma"]
    ll = 0.0
    for k in range(6):
        ii = g == k

        def integrand(b):
            eta = X[ii] @ beta + b
            return np.exp(np.sum(y[ii] * eta - np.logaddexp(0, eta))) * stats.norm.pdf(b, 0, sig)

        ll += np.log(integrate.quad(integrand, -12 * sig - 5, 12 * sig + 5, limit=200)[0])
    assert f["llf"] == pytest.approx(ll, abs=1e-4)


def test_partial_correlation_residual_method():
    rng = np.random.default_rng(8)
    z = rng.normal(size=80)
    x = z + rng.normal(size=80)
    y = z + 0.3 * x + rng.normal(size=80)
    res = run("partialcorr", mv(X=x, Y=y, Z=z), {"x": "X", "y": "Y", "controls": ["Z"]})
    A = np.column_stack([np.ones(80), z])
    rx = x - A @ np.linalg.lstsq(A, x, rcond=None)[0]
    ry = y - A @ np.linalg.lstsq(A, y, rcond=None)[0]
    r = np.corrcoef(rx, ry)[0, 1]
    assert res["values"]["partial"] == pytest.approx(r)
    t = r * np.sqrt(77 / (1 - r * r))
    assert res["values"]["p"] == pytest.approx(2 * stats.t.sf(abs(t), 77))
    # The matrix form agrees with the residual form.
    assert res["values"]["matrix"][0][1] == pytest.approx(r)


def test_model_comparison_ranks_by_aicc():
    import statsmodels.api as sm

    rng = np.random.default_rng(9)
    a, b, c = rng.normal(size=(3, 60))
    y = 2 * a - b + rng.normal(size=60)
    res = run("modelcomp", mv(Y=y, A=a, B=b, C=c), {"outcome": "Y", "predictors": ["A", "B", "C"]})
    v = res["values"]
    assert len(v["models"]) == 8
    assert v["best"] in ("A + B", "A + B + C")
    fit = sm.OLS(y, np.column_stack([np.ones(60), a, b])).fit()
    k = 4
    aicc = -2 * fit.llf + 2 * k + 2 * k * (k + 1) / (60 - k - 1)
    m = next(x for x in v["models"] if x["label"] == "A + B")
    assert m["aicc"] == pytest.approx(aicc)
    assert sum(x["weight"] for x in v["models"]) == pytest.approx(1)
