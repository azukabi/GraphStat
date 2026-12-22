"""0.20: mixed models with random slopes, GEE, Fine-Gray regression, quantile regression,
Passing-Bablok method comparison and multiple imputation (MICE)."""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, _index, default_positive, design, is_categorical, levels_of, variables


def _ci_cell(lo, hi):
    return {"low": num(lo), "high": num(hi)}


def _coef_tab(title, names, b, se, level, stat_name="z", df=None):
    """A table of estimates with SE, CI, test statistic and P value (normal, or t with df)."""
    b, se = np.asarray(b, float), np.asarray(se, float)
    q = stats.t.ppf(1 - (1 - level) / 2, df) if df else stats.norm.ppf(1 - (1 - level) / 2)
    zt = b / se
    pv = 2 * (stats.t.sf(np.abs(zt), df) if df else stats.norm.sf(np.abs(zt)))
    pct = f"{level * 100:g}%"
    rows = [row_cells(names[j], [num(b[j]), num(se[j]), _ci_cell(b[j] - q * se[j], b[j] + q * se[j]), num(zt[j]), num(pv[j]), p_summary(pv[j])],
                      ["sig4", "sig4", "ci", "sig4", "p", "text"]) for j in range(len(b))]
    return {"title": title, "columns": ["", "Estimate", "Std. Error", f"{pct} CI", stat_name, "P value", "Summary"], "rows": rows}


def _model_data(params, need_group=False, numeric_outcome=True):
    vars_, n = variables(params["__data"])
    # With a subject column, the defaults match the dialog: subject = first column, outcome = last.
    yi = _index(vars_, params.get("outcome"), len(vars_) - 1 if need_group else 0)
    gi = _index(vars_, params.get("group")) if params.get("group") not in (None, "") else (0 if need_group else None)
    if need_group and (gi is None or gi == yi):
        raise ValueError("Choose the column that identifies each subject (or cluster), different from the outcome.")
    preds = params.get("predictors")
    skip = {yi} | ({gi} if gi is not None else set())
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j not in skip]
    idx = [j for j in idx if j not in skip]
    if not idx:
        raise ValueError("Choose at least one predictor.")
    X, names, ok, terms = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    yv = vars_[yi]
    return vars_, n, yi, gi, idx, X, names, ok, terms, yv


def _groups(vars_, gi, ok):
    cells = _cells(vars_[gi])
    ok &= np.array([c is not None for c in cells])
    return np.array([c if c is not None else "" for c in cells], dtype=object), ok


# ---------------------------------------------------------------- linear mixed model with random slopes


def run_lmm(data, params):
    """Linear mixed-effects model: random intercepts per subject, and optionally a random slope for one predictor."""
    import statsmodels.api as sm

    level = float(params.get("ciLevel", 0.95))
    vars_, n, yi, gi, idx, X, names, ok, terms, yv = _model_data({**params, "__data": data}, need_group=True)
    y = yv["num"].copy()
    ok &= ~np.isnan(y)
    g, ok = _groups(vars_, gi, ok)
    slope = params.get("slope")
    zi = None
    if slope not in (None, "", "none"):
        zi = _index(vars_, slope)
        if is_categorical(vars_[zi], tuple(params.get("categorical") or ())):
            raise ValueError("The random slope must be a numeric predictor (such as time or dose).")
        ok &= ~np.isnan(vars_[zi]["num"])
    y, X, g = y[ok], X[ok], g[ok]
    m = len(y)
    Xd = np.column_stack([np.ones(m), X])
    fnames = ["Intercept"] + names
    if m <= Xd.shape[1] + 2:
        raise ValueError("There are too few rows with complete data for this model.")
    ng = len(set(g))
    if ng < 3:
        raise ValueError("A mixed model needs at least three subjects (groups).")
    Z = np.ones((m, 1)) if zi is None else np.column_stack([np.ones(m), vars_[zi]["num"][ok]])
    reml = params.get("method", "reml") == "reml"
    try:
        res = sm.MixedLM(y, Xd, groups=g, exog_re=Z).fit(reml=reml, method=["lbfgs", "powell"])
    except Exception as e:  # noqa: BLE001 - shown to the user
        raise ValueError(f"The model could not be fitted: {e}")
    kf = Xd.shape[1]
    b = np.asarray(res.fe_params)
    se = np.asarray(res.bse_fe)
    tabs = [_coef_tab("Fixed effects", fnames, b, se, level)]
    cov = np.asarray(res.cov_re)
    resid_var = float(res.scale)
    rr = [row("Random effects", section=True), row(f"Subjects ({vars_[gi]['name']})", ng, fmt="int"),
          row("SD of intercepts between subjects", num(math.sqrt(max(cov[0, 0], 0))), fmt="sig4")]
    if zi is not None:
        sd_s = math.sqrt(max(cov[1, 1], 0))
        rr.append(row(f"SD of slopes ({vars_[zi]['name']}) between subjects", num(sd_s), fmt="sig4"))
        den = math.sqrt(max(cov[0, 0], 0) * max(cov[1, 1], 0))
        rr.append(row("Correlation of intercepts and slopes", num(cov[0, 1] / den) if den > 0 else None, fmt="sig4"))
    rr.append(row("Residual SD", num(math.sqrt(resid_var)), fmt="sig4"))
    rr.append(row("Intraclass correlation (intercepts)", num(cov[0, 0] / (cov[0, 0] + resid_var)), fmt="sig4"))
    rr += [row("Fit", section=True), row("Method", "REML" if reml else "Maximum likelihood", fmt="text"), row("Rows analyzed", m, fmt="int"),
           row("Rows skipped (missing values)", int(n - m), fmt="int"), row("Log likelihood", num(res.llf), fmt="sig4")]
    if not reml:
        k = kf + Z.shape[1] * (Z.shape[1] + 1) // 2 + 1
        rr.append(row("AIC", num(-2 * res.llf + 2 * k), fmt="sig4"))
    lr_p = None
    if zi is not None:
        # Is the random slope needed? Compare with random intercepts only (same fixed effects, same method).
        try:
            r0 = sm.MixedLM(y, Xd, groups=g, exog_re=np.ones((m, 1))).fit(reml=reml, method=["lbfgs", "powell"])
            lr = max(0.0, 2 * (res.llf - r0.llf))
            # The variance sits on the edge of its range under the null: a 50:50 mixture of chi-square(1) and (2).
            lr_p = float(0.5 * stats.chi2.sf(lr, 1) + 0.5 * stats.chi2.sf(lr, 2))
            rr += [row("Is the random slope needed?", section=True), row("Likelihood ratio (vs random intercepts only)", num(lr), fmt="sig4"),
                   row("P value (mixture of chi-square 1 and 2 df)", num(lr_p), fmt="p"), row("P value summary", p_summary(lr_p), fmt="text")]
        except Exception:  # noqa: BLE001
            pass
    if not res.converged:
        rr.append(row("Note", "The fit did not fully converge; treat the results with care.", fmt="text"))
    tabs.append({"title": "Random effects and fit", "columns": ["", ""], "rows": rr})
    fitted = np.asarray(res.fittedvalues)
    tabs.append({"title": "Residuals", "columns": ["", ""], "rows": [], "chart": {"kind": "residuals", "sets": [{"title": "Residuals", "x": [num(v) for v in fitted], "r": [num(v) for v in y - fitted]}]}})
    return {"tabs": tabs, "values": {"coef": [num(v) for v in b], "se": [num(v) for v in se], "names": fnames, "cov_re": [[num(v) for v in r] for r in cov],
                                     "scale": num(resid_var), "lr_p": num(lr_p), "llf": num(res.llf)}}


# ---------------------------------------------------------------- GEE

GEE_FAMILIES = {"gaussian": "Normal (Gaussian)", "binomial": "Binomial (yes/no)", "poisson": "Poisson (counts)"}
GEE_CORR = {"exchangeable": "Exchangeable", "independence": "Independence", "ar1": "First-order autoregressive (AR1)"}


def run_gee(data, params):
    """Generalized estimating equations: a population-average regression for repeated or clustered rows, with robust SEs."""
    import statsmodels.api as sm
    from statsmodels.genmod import cov_struct

    level = float(params.get("ciLevel", 0.95))
    vars_, n, yi, gi, idx, X, names, ok, terms, yv = _model_data({**params, "__data": data}, need_group=True)
    fam = params.get("family", "gaussian")
    if fam not in GEE_FAMILIES:
        raise ValueError(f"Unknown family: {fam}")
    corr = params.get("corr", "exchangeable")
    if corr not in GEE_CORR:
        raise ValueError(f"Unknown working correlation: {corr}")
    if fam == "binomial":
        lev = levels_of(yv)
        if len(lev) != 2:
            raise ValueError(f"For a binomial model the outcome ({yv['name']}) must have exactly two values, such as 0 and 1.")
        pos = params.get("positive") or default_positive(lev)
        yc = _cells(yv)
        ok &= np.array([c is not None for c in yc])
        y = np.array([1.0 if c == str(pos) else 0.0 for c in yc])
    else:
        y = yv["num"].copy()
        ok &= ~np.isnan(y)
    g, ok = _groups(vars_, gi, ok)
    y, X, g = y[ok], X[ok], g[ok]
    m = len(y)
    Xd = np.column_stack([np.ones(m), X])
    fnames = ["Intercept"] + names
    if m <= Xd.shape[1]:
        raise ValueError("There are too few rows with complete data for this many predictors.")
    # Groups as integer codes; rows keep their order within each group (the time order for AR1).
    codes = {k: i for i, k in enumerate(dict.fromkeys(g))}
    gc = np.array([codes[k] for k in g])
    family = {"gaussian": sm.families.Gaussian(), "binomial": sm.families.Binomial(), "poisson": sm.families.Poisson()}[fam]
    cs = {"exchangeable": cov_struct.Exchangeable(), "independence": cov_struct.Independence(), "ar1": cov_struct.Autoregressive(grid=True)}[corr]
    kw = {}
    if corr == "ar1":
        t = np.zeros(m)
        seen = {}
        for i, k in enumerate(gc):
            t[i] = seen.get(k, 0)
            seen[k] = t[i] + 1
        kw["time"] = t
    try:
        res = sm.GEE(y, Xd, groups=gc, family=family, cov_struct=cs, **kw).fit(maxiter=200)
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"The model could not be fitted: {e}")
    b, se = np.asarray(res.params), np.asarray(res.bse)
    tabs = [_coef_tab("Coefficients (robust SE)", fnames, b, se, level)]
    if fam in ("binomial", "poisson"):
        what = "Odds ratio" if fam == "binomial" else "Rate ratio"
        q = stats.norm.ppf(1 - (1 - level) / 2)
        tabs.append({"title": what + "s", "columns": ["", what, f"{level * 100:g}% CI"], "rows": [
            row_cells(fnames[j], [num(math.exp(b[j])), _ci_cell(math.exp(b[j] - q * se[j]), math.exp(b[j] + q * se[j]))], ["sig4", "ci"]) for j in range(1, len(b))]})
    sizes = np.bincount(gc)
    info = [row("Model", section=True), row("Family", GEE_FAMILIES[fam], fmt="text"), row("Working correlation", GEE_CORR[corr], fmt="text"),
            row("Clusters (subjects)", len(sizes), fmt="int"), row("Rows per cluster (min to max)", f"{sizes.min()} to {sizes.max()}", fmt="text"),
            row("Rows analyzed", m, fmt="int"), row("Rows skipped (missing values)", int(n - m), fmt="int")]
    dep = cs.dep_params
    if corr != "independence" and dep is not None:
        info.append(row("Working correlation parameter", num(float(np.atleast_1d(dep)[0])), fmt="sig4"))
    info.append(row("Scale", num(res.scale), fmt="sig4"))
    try:
        qic = res.qic()
        info += [row("QIC", num(qic[0]), fmt="sig4"), row("QICu", num(qic[1]), fmt="sig4")]
    except Exception:  # noqa: BLE001
        pass
    if len(sizes) < 20:
        info.append(row("Note", "With fewer than about 20 clusters the robust standard errors can be too small.", fmt="text"))
    tabs.append({"title": "Model", "columns": ["", ""], "rows": info})
    return {"tabs": tabs, "values": {"coef": [num(v) for v in b], "se": [num(v) for v in se], "names": fnames}}


# ---------------------------------------------------------------- Fine-Gray subdistribution hazards regression


def _km_censor(time, status_censored):
    """Kaplan-Meier of the censoring distribution, as a function returning G(t-) (left limit)."""
    ts = np.unique(time[status_censored])
    surv = []
    s = 1.0
    for t in ts:
        at_risk = np.sum(time >= t)
        d = np.sum((time == t) & status_censored)
        s *= 1 - d / at_risk
        surv.append(s)
    ts = np.asarray(ts)
    surv = np.asarray(surv)

    def G_minus(t):
        k = np.searchsorted(ts, t, side="left")  # censoring times strictly before t
        return 1.0 if k == 0 else float(surv[k - 1])
    return G_minus


def finegray_fit(time, status, X, cause=1, censor=0, max_iter=60):
    """Fine-Gray regression by weighted partial likelihood (IPCW weights for subjects with the competing event).
    Returns (beta, model-based covariance, robust covariance, number of events)."""
    time = np.asarray(time, float)
    status = np.asarray(status)
    X = np.asarray(X, float)
    n, p = X.shape
    cens = status == censor
    ev = status == cause
    comp = ~cens & ~ev
    Gm = _km_censor(time, cens)
    etimes = np.unique(time[ev])
    Gi = np.array([Gm(t) for t in time])
    # Weight of each subject at each event time.
    W = np.zeros((len(etimes), n))
    for j, t in enumerate(etimes):
        Gt = Gm(t)
        at = time >= t
        W[j, at] = 1.0
        late = comp & (time < t)
        W[j, late] = Gt / Gi[late]
    D = np.array([[1.0 if (ev[i] and time[i] == t) else 0.0 for i in range(n)] for t in etimes])
    beta = np.zeros(p)

    def parts(beta):
        r = np.exp(X @ beta)
        ll, U, I = 0.0, np.zeros(p), np.zeros((p, p))
        for j in range(len(etimes)):
            w = W[j] * r
            S0 = w.sum()
            S1 = w @ X
            S2 = (X * w[:, None]).T @ X
            d = D[j].sum()
            xbar = S1 / S0
            ll += D[j] @ (X @ beta) - d * math.log(S0)
            U += D[j] @ X - d * xbar
            I += d * (S2 / S0 - np.outer(xbar, xbar))
        return ll, U, I

    ll_old = None
    for _ in range(max_iter):
        ll, U, I = parts(beta)
        try:
            step = np.linalg.solve(I, U)
        except np.linalg.LinAlgError:
            raise ValueError("The model could not be fitted (the information matrix is singular). Check for predictors with no variation.")
        # Step halving keeps the log likelihood rising.
        t = 1.0
        while t > 1e-4:
            nb = beta + t * step
            if parts(nb)[0] >= ll - 1e-10:
                break
            t /= 2
        beta = beta + t * step
        if ll_old is not None and abs(ll - ll_old) < 1e-10 and np.max(np.abs(t * step)) < 1e-8:
            break
        ll_old = ll
    ll, U, I = parts(beta)
    V = np.linalg.inv(I)
    # Robust (sandwich) variance from score residuals, clustered on subject (as coxph(robust = TRUE) on finegray() data).
    r = np.exp(X @ beta)
    resid = np.zeros((n, p))
    for j in range(len(etimes)):
        w = W[j] * r
        S0 = w.sum()
        xbar = (w @ X) / S0
        d = D[j].sum()
        resid += D[j][:, None] * (X - xbar)
        resid -= (d * w / S0)[:, None] * (X - xbar)
    Vr = V @ (resid.T @ resid) @ V
    return beta, V, Vr, int(ev.sum()), ll


def run_finegray(data, params):
    """Fine-Gray competing-risks regression: subdistribution hazard ratios for the event of interest."""
    level = float(params.get("ciLevel", 0.95))
    vars_, n = variables(data)
    ti = _index(vars_, params.get("time"), 0)
    si = _index(vars_, params.get("status"), 1)
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j not in (ti, si)]
    idx = [j for j in idx if j not in (ti, si)]
    if not idx:
        raise ValueError("Choose at least one predictor.")
    X, names, ok, terms = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    t = vars_[ti]["num"]
    st = vars_[si]["num"]
    ok &= ~np.isnan(t) & ~np.isnan(st)
    t, st, X = t[ok], st[ok], X[ok]
    if np.any(t < 0):
        raise ValueError("Times must be 0 or more.")
    cause = float(params.get("cause", 1))
    censor = float(params.get("censor", 0))
    if not np.any(st == cause):
        raise ValueError(f"No row has the event of interest (code {cause:g}) in {vars_[si]['name']}.")
    beta, V, Vr, nev, ll = finegray_fit(t, st, X, cause, censor)
    robust = params.get("se", "robust") == "robust"
    se = np.sqrt(np.diag(Vr if robust else V))
    q = stats.norm.ppf(1 - (1 - level) / 2)
    tabs = [_coef_tab("Coefficients", names, beta, se, level)]
    pct = f"{level * 100:g}%"
    tabs.append({"title": "Subdistribution hazard ratios", "columns": ["", "SHR", f"{pct} CI", "P value"], "rows": [
        row_cells(names[j], [num(math.exp(beta[j])), _ci_cell(math.exp(beta[j] - q * se[j]), math.exp(beta[j] + q * se[j])), num(2 * stats.norm.sf(abs(beta[j] / se[j])))], ["sig4", "ci", "p"])
        for j in range(len(beta))]})
    tabs.append({"title": "Forest plot", "columns": ["", ""], "rows": [], "chart": {"kind": "forest", "label": "Subdistribution hazard ratio", "ref": 1, "log": True,
                 "rows": [{"label": names[j], "est": num(math.exp(beta[j])), "lo": num(math.exp(beta[j] - q * se[j])), "hi": num(math.exp(beta[j] + q * se[j]))} for j in range(len(beta))]}})
    ncomp = int(np.sum((st != cause) & (st != censor)))
    tabs.append({"title": "Data summary", "columns": ["", ""], "rows": [
        row("Rows analyzed", int(len(t)), fmt="int"), row("Rows skipped (missing values)", int(n - len(t)), fmt="int"),
        row(f"Events of interest (code {cause:g})", nev, fmt="int"), row("Competing events (other codes)", ncomp, fmt="int"),
        row(f"Censored (code {censor:g})", int(np.sum(st == censor)), fmt="int"),
        row("Standard errors", "Robust (sandwich)" if robust else "Model-based", fmt="text"),
        row("Log partial likelihood", num(ll), fmt="sig4"),
        row("Note", "A subdistribution hazard ratio above 1 means a higher cumulative incidence of the event of interest. Weights for subjects with a competing event come from the Kaplan-Meier estimate of censoring.", fmt="text")]})
    return {"tabs": tabs, "values": {"coef": [num(v) for v in beta], "se": [num(v) for v in se], "names": names}}


# ---------------------------------------------------------------- quantile regression


def run_quantreg(data, params):
    """Quantile regression: how predictors shift the median (or any quantile) of the outcome."""
    import statsmodels.api as sm

    level = float(params.get("ciLevel", 0.95))
    vars_, n, yi, gi, idx, X, names, ok, terms, yv = _model_data({**params, "__data": data, "group": None})
    y = yv["num"].copy()
    ok &= ~np.isnan(y)
    y, X = y[ok], X[ok]
    m = len(y)
    Xd = np.column_stack([np.ones(m), X])
    fnames = ["Intercept"] + names
    if m <= Xd.shape[1] + 1:
        raise ValueError("There are too few rows with complete data for this many predictors.")
    qs = params.get("quantiles") or [0.5]
    qs = sorted({float(q) for q in qs})
    if any(not 0 < q < 1 for q in qs):
        raise ValueError("Quantiles must be between 0 and 1 (0.5 is the median).")
    tabs = []
    allb = {}
    for q in qs:
        try:
            res = sm.QuantReg(y, Xd).fit(q=q, max_iter=5000)
        except Exception as e:  # noqa: BLE001
            raise ValueError(f"The model could not be fitted at quantile {q:g}: {e}")
        b, se = np.asarray(res.params), np.asarray(res.bse)
        allb[q] = b
        t = _coef_tab(f"Quantile {q:g}" + (" (median)" if q == 0.5 else ""), fnames, b, se, level, "t", df=m - Xd.shape[1])
        tabs.append(t)
    if len(qs) > 1:
        tabs.append({"title": "Coefficients by quantile", "columns": ["", *[f"Q {q:g}" for q in qs]],
                     "rows": [row(fnames[j], *[num(allb[q][j]) for q in qs], fmt="sig4") for j in range(len(fnames))]})
    ols = np.linalg.lstsq(Xd, y, rcond=None)[0]
    tabs.append({"title": "Data summary", "columns": ["", ""], "rows": [
        row("Rows analyzed", m, fmt="int"), row("Rows skipped (missing values)", int(n - m), fmt="int"),
        row("For comparison: least-squares (mean) coefficients", section=True), *[row(fnames[j], num(ols[j]), fmt="sig4") for j in range(len(fnames))],
        row("Note", "Standard errors use the kernel (Hall-Sheather bandwidth) estimate of the sparsity.", fmt="text")]})
    return {"tabs": tabs, "values": {"quantiles": qs, "coef": {str(q): [num(v) for v in allb[q]] for q in qs}, "names": fnames}}


# ---------------------------------------------------------------- Passing-Bablok


def passing_bablok(x, y, level=0.95):
    x = np.asarray(x, float)
    y = np.asarray(y, float)
    n = len(x)
    S = []
    for i in range(n - 1):
        dx = x[i + 1:] - x[i]
        dy = y[i + 1:] - y[i]
        for a, b in zip(dx, dy):
            if a == 0 and b == 0:
                continue
            s = (math.inf if b > 0 else -math.inf) if a == 0 else b / a
            if s == -1:
                continue
            S.append(s)
    S = np.sort(np.asarray(S))
    N = len(S)
    if N < 3:
        raise ValueError("Too few distinct pairs of points to estimate the line.")
    K = int(np.sum(S < -1))
    if N % 2:
        b = S[(N + 1) // 2 + K - 1]
    else:
        b = 0.5 * (S[N // 2 + K - 1] + S[N // 2 + K])
    z = stats.norm.ppf(1 - (1 - level) / 2)
    C = z * math.sqrt(n * (n - 1) * (2 * n + 5) / 18)
    M1 = int(round((N - C) / 2))
    M2 = N - M1 + 1
    lo_i, hi_i = M1 + K - 1, M2 + K - 1
    b_lo = S[max(0, min(N - 1, lo_i))]
    b_hi = S[max(0, min(N - 1, hi_i))]
    a = float(np.median(y - b * x))
    a_lo = float(np.median(y - b_hi * x))
    a_hi = float(np.median(y - b_lo * x))
    # Cusum test for linearity (Passing & Bablok 1983).
    above = y > a + b * x
    below = y < a + b * x
    l, L = int(above.sum()), int(below.sum())
    r = np.zeros(n)
    if l and L:
        r[above] = math.sqrt(L / l)
        r[below] = -math.sqrt(l / L)
    dist = (y + x / b - a) / math.sqrt(1 + 1 / b ** 2) if b != 0 else x
    cus = np.cumsum(r[np.argsort(dist, kind="mergesort")])
    H = float(np.max(np.abs(cus)) / math.sqrt(L + 1)) if (l and L) else 0.0
    p_lin = float(stats.kstwobign.sf(H))
    return {"slope": float(b), "slope_ci": (float(b_lo), float(b_hi)), "intercept": a, "intercept_ci": (a_lo, a_hi), "cusum": H, "p_linear": p_lin, "n": n}


def run_passing_bablok(data, params):
    level = float(params.get("ciLevel", 0.95))
    cols = data["columns"]
    if len(cols) != 2:
        raise ValueError("Choose the two columns of measurements to compare: the reference method first (X), the new method second (Y).")
    a = [c.get("aligned") or c["values"] for c in cols]
    pairs = [(float(u), float(v)) for u, v in zip(a[0], a[1]) if u is not None and v is not None]
    if len(pairs) < 3:
        raise ValueError("Passing-Bablok regression needs at least three rows with values in both columns.")
    x = np.array([p[0] for p in pairs])
    y = np.array([p[1] for p in pairs])
    r = passing_bablok(x, y, level)
    pct = f"{level * 100:g}%"
    slope_ok = r["slope_ci"][0] <= 1 <= r["slope_ci"][1]
    int_ok = r["intercept_ci"][0] <= 0 <= r["intercept_ci"][1]
    xn, yn = cols[0].get("title", "X"), cols[1].get("title", "Y")
    rows = [
        row(f"{yn} = intercept + slope × {xn}", section=True),
        row_cells("Slope", [num(r["slope"]), _ci_cell(*r["slope_ci"])], ["sig4", "ci"]),
        row_cells("Intercept", [num(r["intercept"]), _ci_cell(*r["intercept_ci"])], ["sig4", "ci"]),
        row("Interpretation", section=True),
        row_cells("Proportional difference?", ["No: the CI of the slope includes 1" if slope_ok else "Yes: the CI of the slope excludes 1", None], ["text", "text"]),
        row_cells("Constant difference?", ["No: the CI of the intercept includes 0" if int_ok else "Yes: the CI of the intercept excludes 0", None], ["text", "text"]),
        row("Linearity (cusum test)", section=True),
        row_cells("Cusum statistic", [num(r["cusum"]), None], ["sig4", "text"]),
        row_cells("P value", [num(r["p_linear"]), None], ["p", "text"]),
        row_cells("Conclusion", ["The relationship departs from linearity (P < 0.05): Passing-Bablok is not appropriate" if r["p_linear"] < 0.05 else "No significant departure from linearity", None], ["text", "text"]),
        row_cells("Pairs analyzed", [r["n"], None], ["int", "text"]),
    ]
    lo, hi = float(min(x.min(), y.min())), float(max(x.max(), y.max()))
    xs = [lo, hi]
    chart = {"kind": "curves", "yLabel": yn, "points": [{"title": "Data", "x": [num(u) for u in x], "y": [num(v) for v in y]}],
             "curves": [{"title": "Passing-Bablok fit", "x": xs, "y": [num(r["intercept"] + r["slope"] * v) for v in xs]},
                        {"title": "Identity (Y = X)", "x": xs, "y": xs}]}
    return {"tabs": [{"title": "Passing-Bablok", "columns": ["", "Value", f"{pct} CI"], "rows": rows},
                     {"title": "Graph", "columns": ["", ""], "rows": [], "chart": chart, "xTitle": xn}],
            "values": {"slope": num(r["slope"]), "intercept": num(r["intercept"]), "slope_ci": [num(v) for v in r["slope_ci"]],
                       "intercept_ci": [num(v) for v in r["intercept_ci"]], "p_linear": num(r["p_linear"])}}


# ---------------------------------------------------------------- multiple imputation


def run_mice(data, params):
    """Multiple linear regression with missing values filled in by chained equations (MICE), pooled by Rubin's rules."""
    from statsmodels.imputation import mice

    level = float(params.get("ciLevel", 0.95))
    vars_, n = variables(data)
    yi = _index(vars_, params.get("outcome"), 0)
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j != yi]
    idx = [j for j in idx if j != yi]
    if not idx:
        raise ValueError("Choose at least one predictor.")
    use = [yi] + idx
    for j in use:
        if is_categorical(vars_[j]):
            raise ValueError(f"{vars_[j]['name']} holds text. Multiple imputation here works with numeric variables only (code categories as 0/1 columns).")
    import pandas as pd

    names = [f"v{k}" for k in range(len(use))]
    df = pd.DataFrame({nm: vars_[j]["num"] for nm, j in zip(names, use)})
    df = df[df.notna().any(axis=1)].reset_index(drop=True)
    miss = df.isna().sum()
    if df.dropna().shape[0] < len(use) + 2:
        raise ValueError("Too few complete rows to start the imputation.")
    m_imp = int(params.get("imputations", 20))
    burn = int(params.get("burnin", 10))
    np.random.seed(int(params.get("seed", 1)))
    imp = mice.MICEData(df)
    formula = f"{names[0]} ~ " + " + ".join(names[1:])
    res = mice.MICE(formula, __import__("statsmodels.api", fromlist=["OLS"]).OLS, imp).fit(n_burnin=burn, n_imputations=m_imp)
    b = np.asarray(res.params)
    se = np.asarray(res.bse)
    labels = ["Intercept"] + [vars_[j]["name"] for j in idx]
    tabs = [_coef_tab(f"Pooled coefficients ({m_imp} imputations)", labels, b, se, level)]
    fmi = np.asarray(getattr(res, "frac_miss_info", np.full(len(b), np.nan)))
    # Complete-case fit for comparison.
    cc = df.dropna()
    Xc = np.column_stack([np.ones(len(cc)), cc[names[1:]].to_numpy()])
    bc = np.linalg.lstsq(Xc, cc[names[0]].to_numpy(), rcond=None)[0]
    tabs.append({"title": "Missing data", "columns": ["", "Missing values"], "rows": [
        row_cells(vars_[j]["name"] + (" (outcome)" if k == 0 else ""), [int(miss.iloc[k])], ["int"]) for k, j in enumerate(use)]})
    tabs.append({"title": "Imputed vs complete cases", "columns": ["", "Pooled estimate", "Complete-case estimate", "Fraction of missing information"], "rows": [
        row_cells(lbl, [num(b[k]), num(bc[k]), num(fmi[k]) if k < len(fmi) else None], ["sig4", "sig4", "sig4"]) for k, lbl in enumerate(labels)]})
    tabs.append({"title": "Data summary", "columns": ["", ""], "rows": [
        row("Rows used", int(len(df)), fmt="int"), row("Complete rows", int(len(cc)), fmt="int"), row("Imputations", m_imp, fmt="int"),
        row("Burn-in cycles", burn, fmt="int"), row("Random seed", int(params.get("seed", 1)), fmt="int"),
        row("Method", "Chained equations with predictive mean matching; estimates pooled with Rubin's rules.", fmt="text")]})
    return {"tabs": tabs, "values": {"coef": [num(v) for v in b], "se": [num(v) for v in se], "names": labels, "cc": [num(v) for v in bc]}}
