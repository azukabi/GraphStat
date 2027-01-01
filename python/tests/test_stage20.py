"""0.20: random-slope mixed models, GEE, Fine-Gray, quantile regression, Passing-Bablok, MICE and
comparing a parameter between curves, checked against statsmodels, lifelines and direct formulas."""
import math
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from graphstat import run, stage20  # noqa: E402


def mv(**cols):
    out = []
    for k, v in cols.items():
        if isinstance(v[0], str):
            out.append({"title": k, "aligned": [None] * len(v), "text": list(v)})
        else:
            out.append({"title": k, "aligned": [None if (x is None or (isinstance(x, float) and math.isnan(x))) else float(x) for x in v]})
    return {"columns": out}


def growth():
    """Invented repeated measures: 12 subjects, 5 times, subject-specific intercepts and slopes."""
    rng = np.random.default_rng(7)
    subj, time, trt, y = [], [], [], []
    for s in range(12):
        a, b = rng.normal(0, 2), rng.normal(0, 0.6)
        for t in range(5):
            subj.append(f"S{s}")
            time.append(float(t))
            trt.append(float(s % 2))
            y.append(10 + a + (1.5 + b) * t + 2 * (s % 2) + rng.normal(0, 1))
    return subj, time, trt, y


def test_lmm_random_slope_matches_statsmodels():
    sm = pytest.importorskip("statsmodels.api")
    subj, time, trt, y = growth()
    r = run("lmm", mv(Subject=subj, Time=time, Treated=trt, Y=y), {"outcome": "Y", "group": "Subject", "predictors": ["Time", "Treated"], "slope": "Time"})
    X = np.column_stack([np.ones(len(y)), time, trt])
    ref = sm.MixedLM(np.array(y), X, groups=np.array(subj), exog_re=np.column_stack([np.ones(len(y)), time])).fit(reml=True, method=["lbfgs", "powell"])
    v = r["values"]
    assert np.allclose(v["coef"], ref.fe_params, rtol=1e-5)
    assert np.allclose(v["se"], ref.bse_fe, rtol=1e-4)
    assert v["scale"] == pytest.approx(ref.scale, rel=1e-4)
    assert 0 <= v["lr_p"] <= 1


def test_lmm_intercept_only():
    subj, time, trt, y = growth()
    r = run("lmm", mv(Subject=subj, Time=time, Y=y), {"outcome": "Y", "group": "Subject"})
    assert r["values"]["names"] == ["Intercept", "Time"]
    assert r["values"]["coef"][1] == pytest.approx(1.5, abs=0.5)


def test_gee_matches_statsmodels():
    sm = pytest.importorskip("statsmodels.api")
    from statsmodels.genmod import cov_struct
    subj, time, trt, y = growth()
    yb = [1.0 if v > 14 else 0.0 for v in y]
    r = run("gee", mv(Subject=subj, Time=time, Treated=trt, Y=yb), {"outcome": "Y", "group": "Subject", "predictors": ["Time", "Treated"], "family": "binomial", "corr": "exchangeable"})
    codes = {k: i for i, k in enumerate(dict.fromkeys(subj))}
    X = np.column_stack([np.ones(len(y)), time, trt])
    ref = sm.GEE(np.array(yb), X, groups=np.array([codes[k] for k in subj]), family=sm.families.Binomial(), cov_struct=cov_struct.Exchangeable()).fit()
    assert np.allclose(r["values"]["coef"], ref.params, rtol=1e-5)
    assert np.allclose(r["values"]["se"], ref.bse, rtol=1e-5)


def test_gee_ar1_runs():
    subj, time, trt, y = growth()
    r = run("gee", mv(Subject=subj, Time=time, Y=y), {"outcome": "Y", "group": "Subject", "corr": "ar1"})
    assert r["values"]["coef"][1] == pytest.approx(1.5, abs=0.5)


def cr_data():
    rng = np.random.default_rng(3)
    n = 120
    x = rng.integers(0, 2, n).astype(float)
    age = rng.normal(60, 8, n)
    t1 = rng.exponential(10 / np.exp(0.7 * x), n)
    t2 = rng.exponential(15, n)
    c = rng.uniform(2, 25, n)
    t = np.minimum(np.minimum(t1, t2), c)
    st = np.where(t == t1, 1, np.where(t == t2, 2, 0)).astype(float)
    return np.round(t, 3), st, x, np.round(age, 1)


def test_finegray_without_competing_events_is_cox():
    lifelines = pytest.importorskip("lifelines")
    import pandas as pd
    t, st, x, age = cr_data()
    st = np.where(st == 2, 0, st)  # no competing events: Fine-Gray is the Cox model
    r = run("finegray", mv(Time=t, Status=st, Group=x, Age=age), {"time": "Time", "status": "Status", "predictors": ["Group", "Age"], "se": "model"})
    cph = lifelines.CoxPHFitter().fit(pd.DataFrame({"T": t, "E": st, "Group": x, "Age": age}), "T", "E")
    assert np.allclose(r["values"]["coef"], cph.params_.values, rtol=1e-4)
    assert np.allclose(r["values"]["se"], cph.standard_errors_.values, rtol=1e-3)


def test_finegray_matches_weighted_time_varying_cox():
    """The Fine-Gray estimate equals a weighted Cox fit on the expanded data (the finegray() layout)."""
    lifelines = pytest.importorskip("lifelines")
    import pandas as pd
    t, st, x, age = cr_data()
    r = run("finegray", mv(Time=t, Status=st, Group=x), {"time": "Time", "status": "Status", "predictors": ["Group"]})
    G = stage20._km_censor(t, st == 0)
    ev_t = np.unique(t[st == 1])
    rows = []
    for i in range(len(t)):
        if st[i] != 2:
            rows.append((i, 0.0, t[i], 1.0 if st[i] == 1 else 0.0, 1.0, x[i]))
        else:
            rows.append((i, 0.0, t[i], 0.0, 1.0, x[i]))
            later = ev_t[ev_t > t[i]]
            prev = t[i]
            for e in later:
                rows.append((i, prev, e, 0.0, G(e) / G(t[i]), x[i]))
                prev = e
    df = pd.DataFrame(rows, columns=["id", "start", "stop", "E", "w", "Group"])
    df = df[df.stop > df.start]
    ctv = lifelines.CoxTimeVaryingFitter().fit(df, id_col="id", start_col="start", stop_col="stop", event_col="E", weights_col="w")
    assert r["values"]["coef"][0] == pytest.approx(float(ctv.params_.iloc[0]), rel=1e-3)
    assert 0.3 < r["values"]["coef"][0] < 1.2


def test_quantreg_matches_statsmodels():
    sm = pytest.importorskip("statsmodels.api")
    rng = np.random.default_rng(5)
    x = rng.uniform(0, 10, 80)
    y = 2 + 0.5 * x + rng.standard_t(3, 80) * (1 + 0.2 * x)
    r = run("quantreg", mv(X=list(x), Y=list(y)), {"outcome": "Y", "quantiles": [0.25, 0.5, 0.9]})
    for q in (0.25, 0.5, 0.9):
        ref = sm.QuantReg(y, np.column_stack([np.ones(80), x])).fit(q=q, max_iter=5000)
        assert np.allclose(r["values"]["coef"][str(q)], ref.params, rtol=1e-6, atol=1e-8)


def test_passing_bablok_exact_line_and_symmetry():
    x = np.array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10.0])
    r = stage20.passing_bablok(x, 2 * x + 1)
    assert r["slope"] == pytest.approx(2) and r["intercept"] == pytest.approx(1)
    rng = np.random.default_rng(11)
    a = rng.uniform(10, 100, 40)
    b = 1.05 * a + 2 + rng.normal(0, 3, 40)
    f = stage20.passing_bablok(a, b)
    g = stage20.passing_bablok(b, a)
    # Swapping the methods inverts the line (slope 1/b), a property of Passing-Bablok.
    assert g["slope"] == pytest.approx(1 / f["slope"], rel=0.02)
    assert f["slope_ci"][0] < f["slope"] < f["slope_ci"][1]
    out = run("passingBablok", {"columns": [{"title": "Old", "values": list(a)}, {"title": "New", "values": list(b)}]}, {})
    assert out["values"]["slope"] == pytest.approx(f["slope"])


def test_passing_bablok_slope_by_hand():
    x = np.array([1.0, 2, 3, 4, 5])
    y = np.array([1.1, 2.3, 2.9, 4.2, 5.0])
    S = sorted((y[j] - y[i]) / (x[j] - x[i]) for i in range(5) for j in range(i + 1, 5))
    r = stage20.passing_bablok(x, y)
    assert r["slope"] == pytest.approx(0.5 * (S[4] + S[5]))
    assert r["intercept"] == pytest.approx(float(np.median(y - r["slope"] * x)))


def test_mice_close_to_truth_and_complete_case():
    rng = np.random.default_rng(2)
    n = 200
    x1 = rng.normal(0, 1, n)
    x2 = 0.5 * x1 + rng.normal(0, 1, n)
    y = 1 + 2 * x1 - 1 * x2 + rng.normal(0, 1, n)
    x2m = x2.copy()
    x2m[rng.random(n) < 0.25] = np.nan
    r = run("mice", mv(Y=list(y), X1=list(x1), X2=list(x2m)), {"outcome": "Y", "imputations": 10})
    b = r["values"]["coef"]
    assert b[1] == pytest.approx(2, abs=0.3) and b[2] == pytest.approx(-1, abs=0.3)
    assert len(r["values"]["cc"]) == 3


def test_nonlin_compare_logec50_between_sets():
    x = [-9, -8.5, -8, -7.5, -7, -6.5, -6, -5.5, -5]
    def curve(logec, noise):
        return [0 + 100 / (1 + 10 ** ((logec - v))) + e for v, e in zip(x, noise)]
    rng = np.random.default_rng(4)
    a = curve(-7.5, rng.normal(0, 3, 9))
    b = curve(-6.5, rng.normal(0, 3, 9))
    data = {"kind": "xy", "x": x, "columns": [{"title": "A", "reps": [a]}, {"title": "B", "reps": [b]}]}
    r = run("nonlin", data, {"model": "logAgonist4", "compareParams": ["LogEC50"]})
    tab = next(t for t in r["tabs"] if t["title"] == "Compare data sets")
    p = next(rw for rw in tab["rows"] if rw["label"] == "P value")["cells"][0]
    assert p < 0.001
    ratio = next(rw for rw in tab["rows"] if rw["label"].startswith("EC50 ratio"))["cells"][0]
    assert ratio == pytest.approx(10, rel=0.4)
    same = run("nonlin", {**data, "columns": [data["columns"][0], {"title": "C", "reps": [curve(-7.5, rng.normal(0, 3, 9))]}]}, {"model": "logAgonist4", "compareParams": ["LogEC50"]})
    tab = next(t for t in same["tabs"] if t["title"] == "Compare data sets")
    assert next(rw for rw in tab["rows"] if rw["label"] == "P value")["cells"][0] > 0.05
