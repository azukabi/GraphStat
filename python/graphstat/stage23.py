"""0.23: MANOVA, ordinal regression, zero-inflated counts, mediation, parametric survival models,
linear discriminant analysis and factor analysis."""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, _index, design, is_categorical, levels_of, variables
from .survival import groups_from


def _ci(lo, hi):
    return {"low": num(lo), "high": num(hi)}


def _pct(level):
    return f"{level * 100:g}%"


def _numeric_vars(vars_, names, exclude=()):
    if names:
        idx = [_index(vars_, n) for n in names]
    else:
        idx = [j for j, v in enumerate(vars_) if j not in exclude and not is_categorical(v)]
    for j in idx:
        if is_categorical(vars_[j]):
            raise ValueError(f"{vars_[j]['name']} holds text: choose numeric variables.")
    return idx


def _group_var(vars_, key):
    """The grouping variable: the one named, else the first text column."""
    if key not in (None, ""):
        return _index(vars_, key)
    for j, v in enumerate(vars_):
        if is_categorical(v):
            return j
    raise ValueError("Choose the variable that names the groups (a column of group names).")


# ---------------------------------------------------------------- MANOVA


def run_manova(data, params):
    """One-way MANOVA: do the groups differ on several outcomes at once?"""
    from statsmodels.multivariate.manova import MANOVA

    vars_, n = variables(data)
    gi = _group_var(vars_, params.get("group"))
    yi = _numeric_vars(vars_, params.get("outcomes"), exclude=(gi,))
    if len(yi) < 2:
        raise ValueError("MANOVA needs at least two numeric outcome variables.")
    cells = _cells(vars_[gi])
    Y = np.column_stack([vars_[j]["num"] for j in yi])
    ok = np.array([c is not None for c in cells]) & ~np.isnan(Y).any(axis=1)
    g = [c for c, k in zip(cells, ok) if k]
    Y = Y[ok]
    lev = []
    for c in g:
        if c not in lev:
            lev.append(c)
    k, p, N = len(lev), Y.shape[1], len(g)
    if k < 2:
        raise ValueError("MANOVA needs at least two groups.")
    if N - k < p:
        raise ValueError("There are too few subjects for this many outcomes: each group needs more rows.")
    X = np.column_stack([np.ones(N)] + [np.array([1.0 if c == L else 0.0 for c in g]) for L in lev[1:]])
    L = np.zeros((k - 1, k))
    L[:, 1:] = np.eye(k - 1)
    res = MANOVA(Y, X).mv_test(hypotheses=[("groups", L)])
    tab = res.results["groups"]["stat"]
    names = {"Wilks' lambda": "Wilks' lambda", "Pillai's trace": "Pillai's trace", "Hotelling-Lawley trace": "Hotelling-Lawley trace",
             "Roy's greatest root": "Roy's largest root"}
    rows = [row(f"{vars_[gi]['name']}: {k} groups, {N} subjects, {p} outcomes", section=True)]
    values = {"tests": {}}
    for key, lab in names.items():
        r = tab.loc[key]
        pv = float(r["Pr > F"])
        rows.append(row_cells(lab, [num(r["Value"]), num(r["F Value"]), num(r["Num DF"]), num(r["Den DF"]), num(pv), p_summary(pv)],
                              ["sig4", "sig4", "sig4", "sig4", "p", "text"]))
        values["tests"][lab] = {"value": num(r["Value"]), "F": num(r["F Value"]), "df1": num(r["Num DF"]), "df2": num(r["Den DF"]), "p": num(pv)}
    values["p"] = values["tests"]["Pillai's trace"]["p"]
    # Follow-up: one-way ANOVA on each outcome.
    uni = []
    for col, j in enumerate(yi):
        parts = [Y[[i for i, c in enumerate(g) if c == Lv], col] for Lv in lev]
        F, pv = stats.f_oneway(*parts)
        uni.append(row_cells(vars_[j]["name"], [num(F), k - 1, N - k, num(pv), p_summary(num(pv))], ["sig4", "int", "int", "p", "text"]))
    means = [row_cells(Lv, [int(sum(1 for c in g if c == Lv))] + [num(np.mean(Y[[i for i, c in enumerate(g) if c == Lv], col])) for col in range(p)],
                       ["int"] + ["sig4"] * p) for Lv in lev]
    return {"tabs": [
        {"title": "MANOVA", "columns": ["", "Value", "F", "DFn", "DFd", "P value", "Summary"], "rows": rows},
        {"title": "Each outcome", "columns": ["", "F", "DFn", "DFd", "P value", "Summary"], "rows": [row("One-way ANOVA of each outcome (no correction for multiple outcomes)", section=True)] + uni},
        {"title": "Group means", "columns": ["", "n"] + [vars_[j]["name"] for j in yi], "rows": means},
    ], "values": values}


# ---------------------------------------------------------------- ordinal regression


def _ordered_levels(v, order):
    lev = levels_of(v)
    if order:
        want = [s.strip() for s in str(order).split(",") if s.strip()]
        missing = [L for L in lev if L not in want]
        if missing:
            raise ValueError(f"The order leaves out {', '.join(missing)}.")
        return [w for w in want if w in lev]
    try:
        return sorted(lev, key=float)
    except ValueError:
        pass
    low = [L.strip().lower() for L in lev]
    for scale in SCALES:
        if all(x in scale for x in low):
            return [lev[low.index(w)] for w in scale if w in low]
    return lev


# Common ordered answer scales, lowest first, for outcomes given as words.
SCALES = [
    ["none", "mild", "moderate", "severe"],
    ["none", "some", "good", "complete"],
    ["none", "low", "medium", "high"],
    ["low", "medium", "high"],
    ["never", "rarely", "sometimes", "often", "always"],
    ["poor", "fair", "good", "very good", "excellent"],
    ["strongly disagree", "disagree", "neutral", "agree", "strongly agree"],
    ["worse", "same", "better"],
]


def run_ordinal(data, params):
    """Proportional-odds (ordinal logistic) or ordinal probit regression."""
    from statsmodels.miscmodels.ordinal_model import OrderedModel

    vars_, n = variables(data)
    yi = _index(vars_, params.get("outcome"), 0)
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j != yi]
    if not idx:
        raise ValueError("Choose at least one predictor.")
    link = params.get("link", "logit")
    if link not in ("logit", "probit"):
        raise ValueError("Unknown link.")
    level = float(params.get("ciLevel", 0.95))
    X, names, ok, _ = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    lev = _ordered_levels(vars_[yi], params.get("order"))
    if len(lev) < 3:
        raise ValueError("An ordinal outcome needs at least three ordered levels. With two, use logistic regression.")
    yc = _cells(vars_[yi])
    ok &= np.array([c is not None for c in yc])
    y = np.array([lev.index(c) if c is not None else -1 for c in yc], float)[ok]
    X = X[ok]
    if len(y) <= X.shape[1] + len(lev):
        raise ValueError("There are too few rows with complete data for this many predictors.")
    try:
        res = OrderedModel(y, X, distr=link).fit(method="bfgs", disp=False, maxiter=2000)
    except Exception as e:  # noqa: BLE001 - shown to the user
        raise ValueError(f"The model could not be fitted: {e}")
    b, se = np.asarray(res.params), np.asarray(res.bse)
    kx = X.shape[1]
    # Thresholds: statsmodels stores the first cut point, then log increments.
    cuts = res.model.transform_threshold_params(b)[1:-1]
    pct = _pct(level)
    z = stats.norm.ppf(1 - (1 - level) / 2)
    rows = []
    for j in range(kx):
        zz = b[j] / se[j]
        p = 2 * stats.norm.sf(abs(zz))
        cells = [num(b[j]), num(se[j]), _ci(b[j] - z * se[j], b[j] + z * se[j]), num(p), p_summary(num(p))]
        fmts = ["sig4", "sig4", "ci", "p", "text"]
        if link == "logit":
            cells += [num(math.exp(b[j])), _ci(math.exp(b[j] - z * se[j]), math.exp(b[j] + z * se[j]))]
            fmts += ["sig4", "ci"]
        rows.append(row_cells(names[j], cells, fmts))
    cols = ["", "Estimate", "Std. Error", f"{pct} CI", "P value", "Summary"] + (["Odds ratio", f"{pct} CI of OR"] if link == "logit" else [])
    thr = [row_cells(f"{lev[i]} | {lev[i + 1]}", [num(c)], ["sig4"]) for i, c in enumerate(cuts)]
    ll0 = float(np.sum([np.log(np.mean(y == i)) * np.sum(y == i) for i in range(len(lev)) if np.sum(y == i)]))
    lr = 2 * (res.llf - ll0)
    plr = stats.chi2.sf(lr, kx)
    fit = [row("Model", section=True),
           row_cells("Rows used", [len(y)], ["int"]),
           row_cells("Log-likelihood", [num(res.llf)], ["sig4"]),
           row_cells("AIC", [num(res.aic)], ["sig4"]),
           row_cells(f"Likelihood ratio test (chi-square {lr:.4g}, df {kx})", [num(plr)], ["p"]),
           row_cells("McFadden pseudo R²", [num(1 - res.llf / ll0)], ["sig4"])]
    what = "odds of a higher category" if link == "logit" else "probit scale"
    return {"tabs": [
        {"title": "Coefficients", "columns": cols, "rows": [row(f"Effects on the {what} of {vars_[yi]['name']}", section=True)] + rows},
        {"title": "Cut points", "columns": ["", "Estimate"], "rows": [row(f"Order: {' < '.join(lev)}", section=True)] + thr + fit},
    ], "values": {"coef": [num(v) for v in b[:kx]], "se": [num(v) for v in se[:kx]], "cuts": [num(c) for c in cuts], "aic": num(res.aic),
                  "p": num(plr), "names": names, "levels": lev}}


# ---------------------------------------------------------------- zero-inflated counts


def run_zeroinfl(data, params):
    """Zero-inflated Poisson or negative binomial regression: extra zeros from a separate process."""
    import statsmodels.api as sm
    from statsmodels.discrete.count_model import ZeroInflatedNegativeBinomialP, ZeroInflatedPoisson

    vars_, n = variables(data)
    yi = _index(vars_, params.get("outcome"), 0)
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j != yi]
    if not idx:
        raise ValueError("Choose at least one predictor.")
    dist = params.get("dist", "poisson")
    level = float(params.get("ciLevel", 0.95))
    X, names, ok, _ = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    y = vars_[yi]["num"].copy()
    ok &= ~np.isnan(y)
    y, X = y[ok], X[ok]
    if np.any((y < 0) | (y != np.floor(y))):
        raise ValueError(f"The outcome ({vars_[yi]['name']}) must be counts: whole numbers of 0 or more.")
    if not np.any(y == 0):
        raise ValueError("The outcome has no zeros, so there is nothing to inflate. Use Poisson or negative binomial regression.")
    m = len(y)
    Xd = np.column_stack([np.ones(m), X])
    infl_all = params.get("inflation", "const") == "same"
    Xi = Xd if infl_all else np.ones((m, 1))
    names_c = ["Intercept"] + names
    names_i = names_c if infl_all else ["Intercept"]
    Model = ZeroInflatedNegativeBinomialP if dist == "negbin" else ZeroInflatedPoisson
    try:
        res = Model(y, Xd, exog_infl=Xi, inflation="logit").fit(method="bfgs", maxiter=5000, disp=False)
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"The model could not be fitted: {e}")
    b, se = np.asarray(res.params), np.asarray(res.bse)
    ki, kc = Xi.shape[1], Xd.shape[1]
    z = stats.norm.ppf(1 - (1 - level) / 2)
    pct = _pct(level)

    def block(off, nm, kind):
        out = []
        for j, name in enumerate(nm):
            e, s = b[off + j], se[off + j]
            p = 2 * stats.norm.sf(abs(e / s)) if s > 0 else None
            out.append(row_cells(name, [num(e), num(s), num(p), p_summary(num(p)), num(math.exp(e)), _ci(math.exp(e - z * s), math.exp(e + z * s))],
                                 ["sig4", "sig4", "p", "text", "sig4", "ci"]))
        return out

    rows = [row("Count part (log link): rate ratios", section=True)] + block(ki, names_c, "rate")
    rows += [row("Zero part (logit link): odds ratios of being an extra zero", section=True)] + block(0, names_i, "odds")
    plain = (sm.NegativeBinomial(y, Xd).fit(disp=0, maxiter=500) if dist == "negbin" else sm.Poisson(y, Xd).fit(disp=0, maxiter=500))
    mu = np.asarray(plain.predict())
    p0_plain = float(np.mean(np.exp(-mu))) if dist == "poisson" else None
    fit = [row("Model", section=True),
           row_cells("Rows used", [m, None, None, None, None, None], ["int", "text", "text", "text", "text", "text"]),
           row_cells("Observed share of zeros", [num(np.mean(y == 0)), None, None, None, None, None], ["sig4", "text", "text", "text", "text", "text"])]
    if p0_plain is not None:
        fit.append(row_cells("Share of zeros a plain Poisson model expects", [num(p0_plain), None, None, None, None, None], ["sig4", "text", "text", "text", "text", "text"]))
    fit += [row_cells("AIC, zero-inflated", [num(res.aic), None, None, None, None, None], ["sig4", "text", "text", "text", "text", "text"]),
            row_cells("AIC, without zero inflation", [num(plain.aic), None, None, None, None, None], ["sig4", "text", "text", "text", "text", "text"])]
    if dist == "negbin":
        fit.append(row_cells("Dispersion (alpha)", [num(b[-1]), num(se[-1]), None, None, None, None], ["sig4", "sig4", "text", "text", "text", "text"]))
    return {"tabs": [{"title": "Zero-inflated model", "columns": ["", "Estimate", "Std. Error", "P value", "Summary", "Ratio", f"{pct} CI of ratio"],
                      "rows": rows + fit}],
            "values": {"count": [num(v) for v in b[ki:ki + kc]], "infl": [num(v) for v in b[:ki]], "aic": num(res.aic), "aicPlain": num(plain.aic),
                       "zeros": num(np.mean(y == 0))}}


# ---------------------------------------------------------------- mediation


def _ols(X, y):
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    r = y - X @ beta
    df = len(y) - X.shape[1]
    s2 = float(r @ r) / df
    cov = s2 * np.linalg.inv(X.T @ X)
    return beta, np.sqrt(np.diag(cov)), df


def mediation_core(x, m, y, nboot=5000, seed=1, level=0.95):
    n = len(x)
    one = np.ones(n)
    A = np.column_stack([one, x])
    B = np.column_stack([one, x, m])
    a, sa, dfa = _ols(A, m)
    bb, sb, dfb = _ols(B, y)
    c, sc, dfc = _ols(A, y)
    ind = a[1] * bb[2]
    rng = np.random.default_rng(seed)
    boots = np.empty(nboot)
    for i in range(nboot):
        k = rng.integers(0, n, n)
        aa = np.linalg.lstsq(A[k], m[k], rcond=None)[0][1]
        b2 = np.linalg.lstsq(B[k], y[k], rcond=None)[0][2]
        boots[i] = aa * b2
    lo, hi = np.percentile(boots, [(1 - level) / 2 * 100, (1 + level) / 2 * 100])
    sobel_se = math.sqrt(a[1] ** 2 * sb[2] ** 2 + bb[2] ** 2 * sa[1] ** 2)
    return {"a": (a[1], sa[1], dfa), "b": (bb[2], sb[2], dfb), "cprime": (bb[1], sb[1], dfb), "c": (c[1], sc[1], dfc),
            "indirect": ind, "lo": lo, "hi": hi, "sobelZ": ind / sobel_se, "sobelP": 2 * stats.norm.sf(abs(ind / sobel_se)), "boots": boots}


def run_mediation(data, params):
    """Simple mediation: X -> M -> Y, with a bootstrap interval for the indirect effect a×b."""
    vars_, n = variables(data)
    xi = _index(vars_, params.get("x"), 0)
    mi = _index(vars_, params.get("mediator"), 1)
    yi = _index(vars_, params.get("outcome"), 2)
    if len({xi, mi, yi}) < 3:
        raise ValueError("Choose three different variables for X, the mediator and the outcome.")
    def numeric(j):
        v = vars_[j]
        if is_categorical(v):
            lev = levels_of(v)
            if len(lev) != 2:
                raise ValueError(f"{v['name']} holds text with {len(lev)} values: mediation needs numbers or a two-level group.")
            return np.array([np.nan if c is None else float(lev.index(c)) for c in _cells(v)]), f"{v['name']} ({lev[1]} vs {lev[0]})"
        return v["num"], v["name"]
    (x, xn), (m, mn), (y, yn) = numeric(xi), numeric(mi), numeric(yi)
    ok = ~(np.isnan(x) | np.isnan(m) | np.isnan(y))
    x, m, y = x[ok], m[ok], y[ok]
    if len(x) < 6:
        raise ValueError("Mediation needs at least six complete rows.")
    level = float(params.get("ciLevel", 0.95))
    nboot = int(params.get("nboot", 5000))
    r = mediation_core(x, m, y, nboot=max(200, min(nboot, 50000)), seed=int(params.get("seed", 1)), level=level)
    pct = _pct(level)

    def path(lab, key):
        e, s, df = r[key]
        t = e / s
        p = 2 * stats.t.sf(abs(t), df)
        q = stats.t.ppf(1 - (1 - level) / 2, df)
        return row_cells(lab, [num(e), num(s), _ci(e - q * s, e + q * s), num(p), p_summary(num(p))], ["sig4", "sig4", "ci", "p", "text"])
    prop = r["indirect"] / r["c"][0] if r["c"][0] else None
    excl = not (r["lo"] <= 0 <= r["hi"])
    rows = [row(f"X = {xn}, mediator M = {mn}, outcome Y = {yn}; {len(x)} rows", section=True),
            path("a: X → M", "a"), path("b: M → Y (adjusting for X)", "b"), path("c′: direct effect of X on Y", "cprime"), path("c: total effect of X on Y", "c"),
            row("Indirect effect (a × b)", section=True),
            row_cells("Indirect effect", [num(r["indirect"]), num(float(np.std(r["boots"], ddof=1))), _ci(r["lo"], r["hi"]), None, "Interval excludes 0" if excl else "Interval includes 0"],
                      ["sig4", "sig4", "ci", "text", "text"]),
            row_cells("Sobel test", [num(r["sobelZ"]), None, None, num(r["sobelP"]), p_summary(num(r["sobelP"]))], ["sig4", "text", "text", "p", "text"]),
            row_cells("Proportion mediated (a×b / c)", [num(prop), None, None, None, None], ["sig4", "text", "text", "text", "text"]),
            row_cells(f"Bootstrap: {len(r['boots'])} resamples, percentile interval", [None, None, None, None, None], ["text"] * 5)]
    return {"tabs": [{"title": "Mediation", "columns": ["", "Estimate", "Std. Error", f"{pct} CI", "P value", "Summary"], "rows": rows}],
            "values": {"a": num(r["a"][0]), "b": num(r["b"][0]), "cprime": num(r["cprime"][0]), "c": num(r["c"][0]),
                       "indirect": num(r["indirect"]), "lo": num(r["lo"]), "hi": num(r["hi"]), "sobelP": num(r["sobelP"]), "prop": num(prop)}}


# ---------------------------------------------------------------- parametric survival


DISTS = {"weibull": "Weibull", "exponential": "Exponential", "lognormal": "Log-normal", "loglogistic": "Log-logistic"}


def _logS_logf(dist, w):
    """Log survival and log density of the standard error term W of log T = mu + sigma W."""
    if dist in ("weibull", "exponential"):
        return -np.exp(w), w - np.exp(w)
    if dist == "lognormal":
        return stats.norm.logsf(w), stats.norm.logpdf(w)
    if dist == "loglogistic":
        return -np.logaddexp(0, w), w - 2 * np.logaddexp(0, w)
    raise ValueError("Unknown distribution.")


def aft_fit(t, d, X, dist):
    """Accelerated failure time model by maximum likelihood. Returns beta, log sigma, covariance, log-likelihood."""
    t = np.asarray(t, float)
    d = np.asarray(d, float)
    lt = np.log(t)
    k = X.shape[1]
    fixed = dist == "exponential"

    def nll(th):
        beta = th[:k]
        ls = 0.0 if fixed else th[k]
        s = math.exp(ls)
        w = (lt - X @ beta) / s
        lS, lf = _logS_logf(dist, w)
        # log density of T: log f(w) - log sigma - log t
        return -float(np.sum(d * (lf - ls - lt) + (1 - d) * lS))
    b0 = np.zeros(k)
    b0[0] = float(np.mean(lt))
    th0 = b0 if fixed else np.append(b0, math.log(max(np.std(lt), 0.1)))
    res = optimize.minimize(nll, th0, method="BFGS", options={"gtol": 1e-8, "maxiter": 5000})
    res = optimize.minimize(nll, res.x, method="Nelder-Mead", options={"xatol": 1e-10, "fatol": 1e-12, "maxiter": 20000}) if not res.success else res
    th = res.x
    # Numerical Hessian for standard errors.
    h = 1e-4
    m = len(th)
    H = np.zeros((m, m))
    for i in range(m):
        for j in range(m):
            e_i = np.eye(m)[i] * h
            e_j = np.eye(m)[j] * h
            H[i, j] = (nll(th + e_i + e_j) - nll(th + e_i - e_j) - nll(th - e_i + e_j) + nll(th - e_i - e_j)) / (4 * h * h)
    cov = np.linalg.pinv(H)
    return th, cov, -nll(th)


def _median_w(dist):
    return {"weibull": math.log(math.log(2)), "exponential": math.log(math.log(2)), "lognormal": 0.0, "loglogistic": 0.0}[dist]


def run_parsurv(data, params):
    """Parametric survival regression (accelerated failure time) with one coefficient per group."""
    groups, titles, _ = groups_from(data)
    keep = [(ti, g) for ti, g in zip(titles, groups) if g]
    if not keep:
        raise ValueError("There are no subjects with a time and a 1 (event) or 0 (censored) code.")
    if any(t <= 0 for _, g in keep for t, _ in g):
        raise ValueError("Parametric survival models need every time to be more than 0.")
    level = float(params.get("ciLevel", 0.95))
    z = stats.norm.ppf(1 - (1 - level) / 2)
    pct = _pct(level)
    want = params.get("dist", "weibull")
    t = np.array([u for _, g in keep for u, _ in g])
    d = np.array([e for _, g in keep for _, e in g])
    G = len(keep)
    gi = np.concatenate([[i] * len(g) for i, (_, g) in enumerate(keep)])
    X = np.column_stack([np.ones(len(t))] + [(gi == i).astype(float) for i in range(1, G)])
    fits = {}
    for dist in DISTS:
        th, cov, ll = aft_fit(t, d, X, dist)
        npar = len(th)
        fits[dist] = (th, cov, ll, 2 * npar - 2 * ll)
    th, cov, ll, aic = fits[want]
    se = np.sqrt(np.maximum(np.diag(cov), 0))
    sigma = 1.0 if want == "exponential" else math.exp(th[G])
    rows = [row(f"{DISTS[want]} model, {len(t)} subjects, {int(d.sum())} events", section=True)]
    medw = _median_w(want)
    meds = []
    for i, (title, _) in enumerate(keep):
        mu = th[0] + (th[i] if i else 0.0)
        # Variance of mu for group i.
        v = cov[0, 0] + (cov[i, i] + 2 * cov[0, i] if i else 0.0)
        if want != "exponential":
            # d log median / d log sigma = sigma * medw
            dv = sigma * medw
            cv = cov[0, G] + (cov[i, G] if i else 0.0)
            v = v + dv * dv * cov[G, G] + 2 * dv * cv
        lm = mu + sigma * medw
        s_lm = math.sqrt(max(v, 0))
        meds.append(math.exp(lm))
        rows.append(row_cells(f"Median survival, {title}", [num(math.exp(lm)), None, _ci(math.exp(lm - z * s_lm), math.exp(lm + z * s_lm)), None], ["sig4", "text", "ci", "text"]))
    if G > 1:
        rows.append(row(f"Time ratio compared with {keep[0][0]} (above 1 = longer survival)", section=True))
        for i in range(1, G):
            e, s = th[i], se[i]
            p = 2 * stats.norm.sf(abs(e / s)) if s > 0 else None
            rows.append(row_cells(keep[i][0], [num(math.exp(e)), num(s), _ci(math.exp(e - z * s), math.exp(e + z * s)), num(p)], ["sig4", "sig4", "ci", "p"]))
            if want in ("weibull", "exponential"):
                hr = math.exp(-e / sigma)
                rows.append(row_cells(f"Hazard ratio, {keep[i][0]}", [num(hr), None, _ci(math.exp(-(e + z * s) / sigma), math.exp(-(e - z * s) / sigma)), None], ["sig4", "text", "ci", "text"]))
    rows.append(row("Shape", section=True))
    if want in ("weibull", "exponential"):
        rows.append(row_cells("Weibull shape (1/scale; 1 = constant hazard)", [num(1 / sigma), None, None, None], ["sig4", "text", "text", "text"]))
    else:
        rows.append(row_cells("Scale (sigma) of log time", [num(sigma), None, None, None], ["sig4", "text", "text", "text"]))
    cmp_rows = [row("Which distribution fits best (lowest AIC)", section=True)]
    best = min(fits, key=lambda k: fits[k][3])
    for k, (_, _, llk, aick) in fits.items():
        cmp_rows.append(row_cells(DISTS[k] + (" (best)" if k == best else ""), [num(llk), num(aick)], ["sig4", "sig4"]))
    # Curves for a graph: S(t) of each group.
    tmax = float(t.max())
    grid = np.linspace(0, tmax, 60)[1:]
    curves = []
    for i, (title, _) in enumerate(keep):
        mu = th[0] + (th[i] if i else 0.0)
        lS, _ = _logS_logf(want, (np.log(grid) - mu) / sigma)
        curves.append({"title": title, "x": [0.0] + [float(v) for v in grid], "y": [100.0] + [float(100 * math.exp(v)) for v in lS]})
    return {"tabs": [
        {"title": "Parametric survival", "columns": ["", "Estimate", "Std. Error", f"{pct} CI", "P value"], "rows": rows},
        {"title": "Compare distributions", "columns": ["", "Log-likelihood", "AIC"], "rows": cmp_rows},
    ], "values": {"dist": want, "medians": [num(v) for v in meds], "sigma": num(sigma), "aic": num(aic), "best": best,
                  "timeRatios": [num(math.exp(th[i])) for i in range(1, G)], "curves": curves}}


# ---------------------------------------------------------------- discriminant analysis


def lda_core(Y, g, lev):
    N, p = Y.shape
    k = len(lev)
    means = np.array([Y[[i for i, c in enumerate(g) if c == L]].mean(axis=0) for L in lev])
    ns = np.array([sum(1 for c in g if c == L) for L in lev])
    grand = Y.mean(axis=0)
    W = np.zeros((p, p))
    for i, c in enumerate(g):
        dv = Y[i] - means[lev.index(c)]
        W += np.outer(dv, dv)
    B = sum(ns[j] * np.outer(means[j] - grand, means[j] - grand) for j in range(k))
    S = W / (N - k)
    Si = np.linalg.inv(S)
    priors = ns / N
    # Classification functions: linear scores for each group.
    coef = (Si @ means.T).T
    const = -0.5 * np.einsum("ij,jk,ik->i", means, Si, means) + np.log(priors)
    # Canonical discriminant functions.
    ev, vec = np.linalg.eig(np.linalg.solve(W, B))
    order = np.argsort(-ev.real)
    ev, vec = ev.real[order][: min(p, k - 1)], vec.real[:, order][:, : min(p, k - 1)]
    # Scale so the within-group variance of each function is 1.
    for j in range(vec.shape[1]):
        vec[:, j] /= math.sqrt(vec[:, j] @ S @ vec[:, j])
        if vec[np.argmax(np.abs(vec[:, j])), j] < 0:
            vec[:, j] *= -1
    return {"means": means, "ns": ns, "coef": coef, "const": const, "ev": ev, "vec": vec, "S": S, "priors": priors}


def _classify(r, Y):
    sc = Y @ r["coef"].T + r["const"]
    return np.argmax(sc, axis=1)


def run_lda(data, params):
    """Linear discriminant analysis: which combination of variables separates the groups, and how well."""
    vars_, n = variables(data)
    gi = _group_var(vars_, params.get("group"))
    yi = _numeric_vars(vars_, params.get("predictors"), exclude=(gi,))
    if not yi:
        raise ValueError("Choose at least one numeric predictor.")
    cells = _cells(vars_[gi])
    Y = np.column_stack([vars_[j]["num"] for j in yi])
    ok = np.array([c is not None for c in cells]) & ~np.isnan(Y).any(axis=1)
    g = [c for c, k in zip(cells, ok) if k]
    Y = Y[ok]
    lev = []
    for c in g:
        if c not in lev:
            lev.append(c)
    k, p, N = len(lev), Y.shape[1], len(g)
    if k < 2:
        raise ValueError("Discriminant analysis needs at least two groups.")
    if any(sum(1 for c in g if c == L) < 2 for L in lev):
        raise ValueError("Every group needs at least two rows.")
    if N - k < p:
        raise ValueError("There are too few rows for this many predictors.")
    r = lda_core(Y, g, lev)
    true = np.array([lev.index(c) for c in g])
    pred = _classify(r, Y)
    # Leave-one-out (cross-validated) classification.
    loo = np.empty(N, int)
    for i in range(N):
        keep = np.arange(N) != i
        gk = [c for j, c in enumerate(g) if keep[j]]
        if any(sum(1 for c in gk if c == L) < 1 for L in lev):
            loo[i] = pred[i]
            continue
        rk = lda_core(Y[keep], gk, lev)
        loo[i] = _classify(rk, Y[i:i + 1])[0]
    names = [vars_[j]["name"] for j in yi]
    nf = r["vec"].shape[1]
    sd = np.sqrt(np.diag(r["S"]))
    ftab = [row("Standardized coefficients of each discriminant function", section=True)]
    ftab += [row_cells(nm, [num(r["vec"][i, f] * sd[i]) for f in range(nf)], ["sig4"] * nf) for i, nm in enumerate(names)]
    tot = float(np.sum(r["ev"])) or 1.0
    ftab += [row("Separation", section=True),
             row_cells("Eigenvalue", [num(v) for v in r["ev"]], ["sig4"] * nf),
             row_cells("Share of separation", [num(v / tot) for v in r["ev"]], ["sig4"] * nf),
             row_cells("Canonical correlation", [num(math.sqrt(v / (1 + v))) for v in r["ev"]], ["sig4"] * nf)]
    # Wilks' lambda for all functions together, with Bartlett's chi-square.
    wl = float(np.prod(1 / (1 + r["ev"])))
    chi = -(N - 1 - (p + k) / 2) * math.log(wl)
    pw = stats.chi2.sf(chi, p * (k - 1))
    ftab += [row_cells("Wilks' lambda (all functions)", [num(wl)] + [None] * (nf - 1), ["sig4"] + ["text"] * (nf - 1)),
             row_cells(f"P value (chi-square {chi:.4g}, df {p * (k - 1)})", [num(pw)] + [None] * (nf - 1), ["p"] + ["text"] * (nf - 1))]
    ctab = [row("Rows: actual group. Columns: predicted group", section=True)]
    for a, L in enumerate(lev):
        ctab.append(row_cells(L, [int(np.sum((true == a) & (pred == b))) for b in range(k)] + [num(np.mean(pred[true == a] == a))], ["int"] * k + ["sig4"]))
    acc, acc_cv = float(np.mean(pred == true)), float(np.mean(loo == true))
    ctab += [row("Accuracy", section=True),
             row_cells("Correctly classified", [num(acc)] + [None] * k, ["sig4"] + ["text"] * k),
             row_cells("Correctly classified, leave-one-out", [num(acc_cv)] + [None] * k, ["sig4"] + ["text"] * k)]
    scores = (Y - Y.mean(axis=0)) @ r["vec"]
    chart = None
    if nf >= 1:
        chart = {"kind": "clusterScatter", "xLabel": "Discriminant function 1", "yLabel": "Discriminant function 2" if nf > 1 else "", "names": lev,
                 "x": [num(v) for v in scores[:, 0]], "y": [num(v) for v in scores[:, 1]] if nf > 1 else [0.0] * N, "cluster": [int(v) + 1 for v in true]}
    tabs = [{"title": "Discriminant functions", "columns": [""] + [f"Function {f + 1}" for f in range(nf)], "rows": ftab},
            {"title": "Classification", "columns": [""] + lev + ["Correct"], "rows": ctab}]
    if chart:
        tabs.append({"title": "Scores plot", "columns": ["", ""], "rows": [], "chart": chart})
    return {"tabs": tabs, "values": {"accuracy": num(acc), "accuracyLoo": num(acc_cv), "eigen": [num(v) for v in r["ev"]], "wilks": num(wl), "p": num(pw),
                                     "classCoef": [[num(v) for v in c] for c in r["coef"]], "classConst": [num(v) for v in r["const"]]}}


# ---------------------------------------------------------------- factor analysis


def kmo(R):
    Ri = np.linalg.inv(R)
    d = np.sqrt(np.outer(np.diag(Ri), np.diag(Ri)))
    P = -Ri / d
    np.fill_diagonal(P, 0)
    R0 = R.copy()
    np.fill_diagonal(R0, 0)
    r2, p2 = R0 ** 2, P ** 2
    overall = r2.sum() / (r2.sum() + p2.sum())
    each = r2.sum(axis=0) / (r2.sum(axis=0) + p2.sum(axis=0))
    return float(overall), each


def run_factor(data, params):
    """Exploratory factor analysis with an optional rotation."""
    from statsmodels.multivariate.factor import Factor

    vars_, n = variables(data)
    yi = _numeric_vars(vars_, params.get("variables"))
    if len(yi) < 3:
        raise ValueError("Factor analysis needs at least three numeric variables.")
    Y = np.column_stack([vars_[j]["num"] for j in yi])
    Y = Y[~np.isnan(Y).any(axis=1)]
    N, p = Y.shape
    if N <= p:
        raise ValueError("Factor analysis needs more complete rows than variables.")
    R = np.corrcoef(Y, rowvar=False)
    eig = np.sort(np.linalg.eigvalsh(R))[::-1]
    nf = params.get("nfactors")
    nf = int(nf) if nf not in (None, "", 0, "0") else max(1, int(np.sum(eig > 1)))
    nf = max(1, min(nf, p - 1))
    method = params.get("method", "ml")
    rot = params.get("rotation", "varimax")
    try:
        res = Factor(Y, n_factor=nf, method="ml" if method == "ml" else "pa").fit()
        if rot in ("varimax", "promax", "quartimax", "oblimin") and nf > 1:
            res.rotate(rot)
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"The factor model could not be fitted: {e}")
    L = np.asarray(res.loadings)
    for f in range(nf):
        if L[np.argmax(np.abs(L[:, f])), f] < 0:
            L[:, f] *= -1
    names = [vars_[j]["name"] for j in yi]
    comm = np.sum(L ** 2, axis=1) if rot not in ("promax", "oblimin") else 1 - np.asarray(res.uniqueness)
    load_rows = [row_cells(nm, [num(L[i, f]) for f in range(nf)] + [num(comm[i]), num(1 - comm[i])], ["sig4"] * (nf + 2)) for i, nm in enumerate(names)]
    ss = np.sum(L ** 2, axis=0)
    load_rows += [row("", section=True),
                  row_cells("Sum of squared loadings", [num(v) for v in ss] + [None, None], ["sig4"] * nf + ["text", "text"]),
                  row_cells("Share of variance", [num(v / p) for v in ss] + [None, None], ["sig4"] * nf + ["text", "text"])]
    k_all, k_each = kmo(R)
    chi = -(N - 1 - (2 * p + 5) / 6) * math.log(max(np.linalg.det(R), 1e-300))
    dfb = p * (p - 1) / 2
    adequacy = [row("Is the data suitable?", section=True),
                row_cells("Kaiser-Meyer-Olkin measure (above 0.6 is usually wanted)", [num(k_all)], ["sig4"]),
                row_cells(f"Bartlett's test of sphericity (chi-square {chi:.4g}, df {dfb:g})", [num(stats.chi2.sf(chi, dfb))], ["p"]),
                row("Eigenvalues of the correlation matrix", section=True)]
    adequacy += [row_cells(f"Component {i + 1}", [num(v)], ["sig4"]) for i, v in enumerate(eig)]
    rot_word = {"none": "no rotation"}.get(rot, f"{rot} rotation")
    return {"tabs": [
        {"title": "Loadings", "columns": [""] + [f"Factor {f + 1}" for f in range(nf)] + ["Communality", "Uniqueness"],
         "rows": [row(f"{'Maximum likelihood' if method == 'ml' else 'Principal axis'} factoring, {nf} factor{'s' if nf > 1 else ''}, {rot_word}", section=True)] + load_rows},
        {"title": "Suitability", "columns": ["", "Value"], "rows": adequacy},
        {"title": "Scree plot", "columns": ["", ""], "rows": [], "chart": {"kind": "scree", "eigenvalues": [num(v) for v in eig], "selected": nf, "xLabel": "Component"}},
    ], "values": {"loadings": [[num(v) for v in r_] for r_ in L], "kmo": num(k_all), "nfactors": nf, "eigen": [num(v) for v in eig]}}
