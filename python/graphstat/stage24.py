"""0.24: Cochran's Q, the Mantel-Haenszel test for stratified 2x2 tables, mixed-effects logistic
and Poisson regression (random intercepts, adaptive Gauss-Hermite quadrature), partial
correlation, and a model comparison table (every subset of the chosen predictors, by AICc)."""
import itertools
import math

import numpy as np
from scipy import optimize, special, stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, _index, default_positive, design, is_categorical, levels_of, variables
from .stage20 import _ci_cell, _coef_tab, _groups, _model_data


def _pct(level):
    return f"{level * 100:g}%"


def _binary(v, positive=None):
    """A yes/no column as 1.0 / 0.0 (nan when blank); the positive value is chosen like elsewhere."""
    lev = levels_of(v)
    if len(lev) > 2:
        raise ValueError(f"{v['name']} has {len(lev)} different values; it needs two, such as 0 and 1 or Yes and No.")
    if not lev:
        raise ValueError(f"{v['name']} is empty.")
    pos = positive or default_positive(lev if len(lev) == 2 else lev + ["0"])
    return np.array([np.nan if c is None else (1.0 if c == str(pos) else 0.0) for c in _cells(v)]), pos


def _holm(p):
    p = np.asarray(p, float)
    order = np.argsort(p)
    m = len(p)
    adj = np.empty(m)
    run = 0.0
    for k, i in enumerate(order):
        run = max(run, min(1.0, (m - k) * p[i]))
        adj[i] = run
    return adj


# ---------------------------------------------------------------- Cochran's Q


def cochran_q(Y):
    """Cochran's Q for an n x k matrix of 0/1 answers (complete rows)."""
    Y = np.asarray(Y, float)
    k = Y.shape[1]
    col = Y.sum(0)
    rowt = Y.sum(1)
    N = Y.sum()
    den = k * N - np.sum(rowt ** 2)
    q = (k - 1) * (k * np.sum(col ** 2) - N ** 2) / den if den > 0 else float("nan")
    return float(q), k - 1, float(stats.chi2.sf(q, k - 1)) if np.isfinite(q) else None


def run_cochranq(data, params):
    vars_, n = variables(data)
    chosen = params.get("variables")
    idx = [_index(vars_, v) for v in chosen] if chosen else list(range(len(vars_)))
    if len(idx) < 3:
        raise ValueError("Cochran's Q compares three or more yes/no columns measured on the same subjects (for two, use McNemar's test).")
    cols, names = [], []
    pos = params.get("positive")
    for j in idx:
        y, _ = _binary(vars_[j], pos)
        cols.append(y)
        names.append(vars_[j]["name"])
    Y = np.column_stack(cols)
    ok = ~np.isnan(Y).any(1)
    Y = Y[ok]
    if len(Y) < 3:
        raise ValueError("Too few rows with an answer in every column.")
    q, df, p = cochran_q(Y)
    k = Y.shape[1]
    prop = Y.mean(0)
    # Effect size: Serlin, Carr and Marascuilo's eta squared for Cochran's Q.
    eta = q / (len(Y) * (k - 1)) if np.isfinite(q) else None
    rows = [row("Proportion with the answer", section=True)]
    for nm, pr, c in zip(names, prop, Y.sum(0)):
        rows.append(row_cells(nm, [f"{int(c)} of {len(Y)}", num(pr * 100)], ["text", "pct"]))
    rows += [row("Cochran's Q test", section=True), row("Q", num(q)), row("df", df, fmt="int"),
             {**row("P value", num(p), fmt="p"), "stars": p_summary(p)},
             row("Effect size (η² Q)", num(eta)),
             row("Subjects (complete rows)", len(Y), fmt="int"), row("Rows skipped", int(n - len(Y)), fmt="int")]
    # Pairwise: McNemar's exact test (two-sided binomial on the discordant pairs), Holm adjusted.
    pairs, praw = [], []
    for a, b in itertools.combinations(range(k), 2):
        n10 = int(np.sum((Y[:, a] == 1) & (Y[:, b] == 0)))
        n01 = int(np.sum((Y[:, a] == 0) & (Y[:, b] == 1)))
        pr = stats.binomtest(n10, n10 + n01, 0.5).pvalue if n10 + n01 else 1.0
        pairs.append((a, b, n10, n01))
        praw.append(pr)
    adj = _holm(praw) if praw else []
    prow = [row_cells(f"{names[b]} − {names[a]}", [num((prop[b] - prop[a]) * 100), f"{n01} / {n10}", num(pr), num(pa), p_summary(pa)], ["sig4", "text", "p", "p", "text"])
            for (a, b, n10, n01), pr, pa in zip(pairs, praw, adj)]
    tabs = [
        {"title": "Cochran's Q", "columns": ["", "Count", "Percent"], "rows": rows},
        {"title": "Pairwise comparisons", "columns": ["", "Difference (% points)", "Changed up / down", "P value (McNemar, exact)", "Holm-adjusted P", "Summary"], "rows": prow},
    ]
    return {"tabs": tabs, "values": {"q": num(q), "df": df, "p": num(p), "props": [num(v) for v in prop], "names": names, "n": len(Y)}}


# ---------------------------------------------------------------- Mantel-Haenszel (stratified 2x2)


def run_mh(data, params):
    vars_, n = variables(data)
    si = _index(vars_, params.get("stratum"), 0)
    ei = _index(vars_, params.get("exposure"), 1)
    oi = _index(vars_, params.get("outcome"), 2)
    ci = params.get("count")
    ci = _index(vars_, ci) if ci not in (None, "", "none") else None
    if len({si, ei, oi}) < 3:
        raise ValueError("Choose three different columns for the stratum, the exposure (or group) and the outcome.")
    level = float(params.get("ciLevel", 0.95))
    s_cells = _cells(vars_[si])
    e, epos = _binary(vars_[ei], params.get("exposed"))
    o, opos = _binary(vars_[oi], params.get("positive"))
    w = vars_[ci]["num"] if ci is not None else np.ones(n)
    strata = []
    for c in s_cells:
        if c is not None and c not in strata:
            strata.append(c)
    tables = []
    for s in strata:
        m = np.array([c == s for c in s_cells]) & ~np.isnan(e) & ~np.isnan(o) & ~np.isnan(w)
        t = np.zeros((2, 2))
        for ee, oo, ww in zip(e[m], o[m], w[m]):
            t[0 if ee == 1 else 1, 0 if oo == 1 else 1] += ww
        tables.append(t)
    keep = [i for i, t in enumerate(tables) if t.sum() > 0]
    tables = [tables[i] for i in keep]
    strata = [strata[i] for i in keep]
    if len(tables) < 2:
        raise ValueError("The Mantel-Haenszel test needs at least two strata with data.")
    T = np.array(tables)
    a, b, c, d = T[:, 0, 0], T[:, 0, 1], T[:, 1, 0], T[:, 1, 1]
    nk = T.sum((1, 2))
    # Pooled odds ratio and the Robins-Breslow-Greenland variance of its log.
    R, S = a * d / nk, b * c / nk
    or_mh = R.sum() / S.sum() if S.sum() > 0 else float("inf")
    P, Q = (a + d) / nk, (b + c) / nk
    var = np.sum(P * R) / (2 * R.sum() ** 2) + np.sum(P * S + Q * R) / (2 * R.sum() * S.sum()) + np.sum(Q * S) / (2 * S.sum() ** 2)
    z = stats.norm.ppf(1 - (1 - level) / 2)
    lo, hi = (math.exp(math.log(or_mh) - z * math.sqrt(var)), math.exp(math.log(or_mh) + z * math.sqrt(var))) if 0 < or_mh < float("inf") else (None, None)
    # Cochran-Mantel-Haenszel chi-square.
    ea = (a + b) * (a + c) / nk
    va = (a + b) * (c + d) * (a + c) * (b + d) / (nk ** 2 * (nk - 1))
    va = np.where(nk > 1, va, 0)
    cc = 0.5 if params.get("correction", True) else 0.0
    chi = (max(0.0, abs(a.sum() - ea.sum()) - cc)) ** 2 / va.sum() if va.sum() > 0 else float("nan")
    p = float(stats.chi2.sf(chi, 1)) if np.isfinite(chi) else None
    # Breslow-Day test of equal odds ratios, with Tarone's correction (via statsmodels).
    bd = bd_p = None
    try:
        from statsmodels.stats.contingency_tables import StratifiedTable

        st = StratifiedTable([t for t in T])
        r = st.test_equal_odds(adjust=True)
        bd, bd_p = float(r.statistic), float(r.pvalue)
    except Exception:  # noqa: BLE001
        pass
    # Pooled risk ratio (Mantel-Haenszel) for cohort designs.
    rr_num = np.sum(a * (c + d) / nk)
    rr_den = np.sum(c * (a + b) / nk)
    rr = rr_num / rr_den if rr_den > 0 else None
    pct = _pct(level)
    srows = []
    for s, t in zip(strata, T):
        aa, bb, cc_, dd = t[0, 0], t[0, 1], t[1, 0], t[1, 1]
        orr = (aa * dd) / (bb * cc_) if bb * cc_ > 0 else None
        srows.append(row_cells(str(s), [int(aa), int(bb), int(cc_), int(dd), num(orr)], ["int", "int", "int", "int", "sig4"]))
    crude = T.sum(0)
    crude_or = crude[0, 0] * crude[1, 1] / (crude[0, 1] * crude[1, 0]) if crude[0, 1] * crude[1, 0] > 0 else None
    srows.append(row_cells("All strata together (crude)", [int(crude[0, 0]), int(crude[0, 1]), int(crude[1, 0]), int(crude[1, 1]), num(crude_or)], ["int", "int", "int", "int", "sig4"]))
    rows = [row("Pooled odds ratio", section=True),
            row("Mantel-Haenszel odds ratio", num(or_mh)),
            row(f"{pct} confidence interval", _ci_cell(lo, hi), fmt="ci"),
            row("Crude odds ratio (strata ignored)", num(crude_or)),
            row("Mantel-Haenszel risk ratio", num(rr)),
            row("Is there an association, allowing for the strata?", section=True),
            row("Chi-square (Cochran-Mantel-Haenszel, 1 df)", num(chi)),
            {**row("P value", num(p), fmt="p"), "stars": p_summary(p)},
            row("Continuity correction", "Yes" if cc else "No")]
    if bd is not None:
        rows += [row("Is the odds ratio the same in every stratum?", section=True),
                 row("Breslow-Day chi-square (Tarone corrected)", num(bd)), row("df", len(T) - 1, fmt="int"),
                 {**row("P value", num(bd_p), fmt="p"), "stars": p_summary(bd_p)}]
    en, on = vars_[ei]["name"], vars_[oi]["name"]
    tabs = [
        {"title": "Mantel-Haenszel", "columns": ["", "Value"], "rows": rows},
        {"title": "Each stratum", "columns": [vars_[si]["name"], f"{en} = {epos}, {on} = {opos}", f"{en} = {epos}, {on} other", f"{en} other, {on} = {opos}", f"{en} other, {on} other", "Odds ratio"], "rows": srows},
    ]
    return {"tabs": tabs, "values": {"or": num(or_mh), "lo": num(lo), "hi": num(hi), "chi": num(chi), "p": num(p), "bd": num(bd), "bdP": num(bd_p), "rr": num(rr), "crude": num(crude_or), "strata": len(T)}}


# ---------------------------------------------------------------- mixed-effects logistic and Poisson (GLMM)


def glmm_fit(y, X, g, family="binomial", offset=None, nq=15):
    """Random-intercept GLMM by maximum likelihood with adaptive Gauss-Hermite quadrature.
    Returns beta, sigma, the covariance of (beta, log sigma) and the log likelihood."""
    y = np.asarray(y, float)
    X = np.asarray(X, float)
    off = np.zeros(len(y)) if offset is None else np.asarray(offset, float)
    codes = {k: i for i, k in enumerate(dict.fromkeys(g))}
    gc = np.array([codes[k] for k in g])
    G = len(codes)
    # Rows of each cluster in one padded matrix, so every cluster is handled at once.
    sizes = np.bincount(gc, minlength=G)
    L = int(sizes.max())
    pos = np.zeros(len(y), int)
    seen = np.zeros(G, int)
    for r, c in enumerate(gc):
        pos[r] = seen[c]
        seen[c] += 1
    mask = np.zeros((G, L))
    mask[gc, pos] = 1.0
    Yp = np.zeros((G, L))
    Yp[gc, pos] = y
    xs, ws = np.polynomial.hermite.hermgauss(nq)
    const = 0.0 if family == "binomial" else -np.sum(special.gammaln(y + 1))

    def padded_eta(beta):
        e = np.zeros((G, L))
        e[gc, pos] = X @ beta + off
        return e

    def cond_ll(eta):
        """Log likelihood of each cluster's rows given eta of shape (..., G, L)."""
        if family == "binomial":
            return np.sum(mask * (Yp * eta - np.logaddexp(0, eta)), axis=-1)
        return np.sum(mask * (Yp * eta - np.exp(eta)), axis=-1)

    def cluster_modes(base, sigma):
        b = np.zeros(G)
        h = np.ones(G)
        for _ in range(50):
            eta = base + b[:, None]
            mu = 1 / (1 + np.exp(-eta)) if family == "binomial" else np.exp(np.minimum(eta, 700))
            gr = np.sum(mask * (Yp - mu), 1) - b / sigma ** 2
            h = -np.sum(mask * (mu * (1 - mu) if family == "binomial" else mu), 1) - 1 / sigma ** 2
            step = gr / h
            b = b - step
            if np.max(np.abs(step)) < 1e-10:
                break
        return b, 1 / np.sqrt(-h)

    def negll(theta):
        beta, ls = theta[:-1], theta[-1]
        sigma = math.exp(ls)
        base = padded_eta(beta)
        modes, sds = cluster_modes(base, sigma)
        bn = modes[None, :] + math.sqrt(2) * sds[None, :] * xs[:, None]  # (nq, G)
        ll = cond_ll(base[None, :, :] + bn[:, :, None]) + stats.norm.logpdf(bn, 0, sigma) + (xs ** 2)[:, None]
        total = np.sum(special.logsumexp(ll, axis=0, b=ws[:, None]) + np.log(math.sqrt(2) * sds))
        return -(total + const)

    # Start from the ordinary GLM.
    import statsmodels.api as sm

    fam = sm.families.Binomial() if family == "binomial" else sm.families.Poisson()
    g0 = sm.GLM(y, X, family=fam, offset=off).fit()
    theta0 = np.concatenate([np.asarray(g0.params), [math.log(0.5)]])
    r = optimize.minimize(negll, theta0, method="BFGS", options={"gtol": 1e-6, "maxiter": 500})
    theta = r.x
    # Covariance from a numeric Hessian of the negative log likelihood.
    k = len(theta)
    H = np.zeros((k, k))
    hstep = 1e-4 * np.maximum(1, np.abs(theta))
    f0 = negll(theta)
    for i in range(k):
        for j in range(i, k):
            ei = np.zeros(k)
            ej = np.zeros(k)
            ei[i] = hstep[i]
            ej[j] = hstep[j]
            fpp = negll(theta + ei + ej)
            fpm = negll(theta + ei - ej)
            fmp = negll(theta - ei + ej)
            fmm = negll(theta - ei - ej)
            H[i, j] = H[j, i] = (fpp - fpm - fmp + fmm) / (4 * hstep[i] * hstep[j])
    try:
        cov = np.linalg.inv(H)
    except np.linalg.LinAlgError:
        cov = np.full((k, k), np.nan)
    return {"beta": theta[:-1], "sigma": math.exp(theta[-1]), "cov": cov, "llf": -f0, "llf_glm": float(g0.llf), "converged": bool(r.success), "groups": G}


def run_glmm(data, params):
    level = float(params.get("ciLevel", 0.95))
    fam = params.get("family", "binomial")
    if fam not in ("binomial", "poisson"):
        raise ValueError(f"Unknown family: {fam}")
    vars_, n, yi, gi, idx, X, names, ok, terms, yv = _model_data({**params, "__data": data}, need_group=True)
    if fam == "binomial":
        y, pos = _binary(yv, params.get("positive"))
    else:
        y = yv["num"].copy()
        if np.any(y[~np.isnan(y)] < 0) or np.any(np.abs(y[~np.isnan(y)] - np.round(y[~np.isnan(y)])) > 1e-9):
            raise ValueError(f"A Poisson model needs counts (whole numbers, 0 or more) in {yv['name']}.")
    ok &= ~np.isnan(y)
    off = None
    oi = params.get("exposure")
    if fam == "poisson" and oi not in (None, "", "none"):
        ev = vars_[_index(vars_, oi)]["num"]
        ok &= ~np.isnan(ev) & (ev > 0)
        off = np.log(np.where(ev > 0, ev, 1))
    g, ok = _groups(vars_, gi, ok)
    y, X, g = y[ok], X[ok], g[ok]
    off = off[ok] if off is not None else None
    m = len(y)
    Xd = np.column_stack([np.ones(m), X])
    fnames = ["Intercept"] + names
    if len(set(g)) < 5:
        raise ValueError("A mixed model needs at least five subjects (clusters).")
    if m <= Xd.shape[1] + 1:
        raise ValueError("There are too few rows with complete data for this many predictors.")
    try:
        f = glmm_fit(y, Xd, g, fam, off)
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"The model could not be fitted: {e}")
    kb = Xd.shape[1]
    se = np.sqrt(np.maximum(np.diag(f["cov"])[:kb], 0))
    b = f["beta"]
    tabs = [_coef_tab("Fixed effects (log scale)", fnames, b, se, level)]
    what = "Odds ratio" if fam == "binomial" else "Rate ratio"
    q = stats.norm.ppf(1 - (1 - level) / 2)
    tabs.append({"title": what + "s", "columns": ["", what, f"{_pct(level)} CI"], "rows": [
        row_cells(fnames[j], [num(math.exp(b[j])), _ci_cell(math.exp(b[j] - q * se[j]), math.exp(b[j] + q * se[j]))], ["sig4", "ci"]) for j in range(1, kb)]})
    sig = f["sigma"]
    se_ls = math.sqrt(max(f["cov"][-1, -1], 0)) if np.isfinite(f["cov"][-1, -1]) else None
    lr = max(0.0, 2 * (f["llf"] - f["llf_glm"]))
    lr_p = 0.5 * stats.chi2.sf(lr, 1) if lr > 0 else 1.0
    info = [row("Random intercepts", section=True), row(f"Subjects ({vars_[gi]['name']})", f["groups"], fmt="int"),
            row("SD of intercepts between subjects", num(sig)),
            row(f"{_pct(level)} CI of that SD", _ci_cell(sig * math.exp(-q * se_ls), sig * math.exp(q * se_ls)) if se_ls else None, fmt="ci")]
    if fam == "binomial":
        info.append(row("Intraclass correlation (latent scale)", num(sig ** 2 / (sig ** 2 + math.pi ** 2 / 3))))
    info += [row("Are the random intercepts needed?", section=True), row("Likelihood ratio (vs the model without them)", num(lr)),
             {**row("P value (half chi-square 1 df)", num(lr_p), fmt="p"), "stars": p_summary(lr_p)},
             row("Fit", section=True), row("Family", "Binomial (yes/no), logit link" if fam == "binomial" else "Poisson (counts), log link"),
             row("Method", "Maximum likelihood, adaptive Gauss-Hermite quadrature (15 points)"),
             row("Rows analyzed", m, fmt="int"), row("Rows skipped (missing values)", int(n - m), fmt="int"),
             row("Log likelihood", num(f["llf"])), row("AIC", num(-2 * f["llf"] + 2 * (kb + 1)))]
    if fam == "binomial":
        info.insert(0, row("Outcome counted as 1", f"{yv['name']} = {pos}"))
    if not f["converged"]:
        info.append(row("Note", "The fit did not fully converge; treat the results with care."))
    tabs.append({"title": "Random effects and fit", "columns": ["", ""], "rows": info})
    return {"tabs": tabs, "values": {"coef": [num(v) for v in b], "se": [num(v) for v in se], "names": fnames, "sigma": num(sig), "llf": num(f["llf"]), "lrP": num(lr_p), "family": fam}}


# ---------------------------------------------------------------- partial correlation


def partial_corr(x, y, Z, method="pearson"):
    x, y = np.asarray(x, float), np.asarray(y, float)
    Z = np.asarray(Z, float).reshape(len(x), -1)
    if method == "spearman":
        x, y = stats.rankdata(x), stats.rankdata(y)
        Z = np.column_stack([stats.rankdata(Z[:, j]) for j in range(Z.shape[1])]) if Z.shape[1] else Z
    A = np.column_stack([np.ones(len(x)), Z])
    rx = x - A @ np.linalg.lstsq(A, x, rcond=None)[0]
    ry = y - A @ np.linalg.lstsq(A, y, rcond=None)[0]
    r = float(np.sum(rx * ry) / math.sqrt(np.sum(rx ** 2) * np.sum(ry ** 2)))
    df = len(x) - 2 - Z.shape[1]
    t = r * math.sqrt(df / max(1e-300, 1 - r * r))
    p = float(2 * stats.t.sf(abs(t), df))
    return r, df, t, p


def run_partialcorr(data, params):
    vars_, n = variables(data)
    xi = _index(vars_, params.get("x"), 0)
    yi = _index(vars_, params.get("y"), 1)
    ctrl = params.get("controls")
    zi = [_index(vars_, c) for c in ctrl] if ctrl else [j for j in range(len(vars_)) if j not in (xi, yi) and not is_categorical(vars_[j])]
    zi = [j for j in zi if j not in (xi, yi)]
    if xi == yi:
        raise ValueError("Choose two different variables to correlate.")
    if not zi:
        raise ValueError("Choose at least one variable to control for.")
    for j in [xi, yi] + zi:
        if is_categorical(vars_[j]):
            raise ValueError(f"{vars_[j]['name']} holds text; partial correlation needs numbers.")
    method = params.get("method", "pearson")
    level = float(params.get("ciLevel", 0.95))
    M = np.column_stack([vars_[j]["num"] for j in [xi, yi] + zi])
    ok = ~np.isnan(M).any(1)
    M = M[ok]
    if len(M) < len(zi) + 4:
        raise ValueError("Too few complete rows for this many control variables.")
    r, df, t, p = partial_corr(M[:, 0], M[:, 1], M[:, 2:], method)
    r0 = (stats.spearmanr if method == "spearman" else stats.pearsonr)(M[:, 0], M[:, 1])
    r0v = float(r0[0])
    z = math.atanh(max(-0.999999, min(0.999999, r)))
    se = 1 / math.sqrt(len(M) - 3 - len(zi))
    q = stats.norm.ppf(1 - (1 - level) / 2)
    lo, hi = math.tanh(z - q * se), math.tanh(z + q * se)
    xn, yn = vars_[xi]["name"], vars_[yi]["name"]
    cn = ", ".join(vars_[j]["name"] for j in zi)
    rows = [row("Correlated", f"{xn} and {yn}"), row("Controlling for", cn),
            row("Method", "Spearman (ranks)" if method == "spearman" else "Pearson"),
            row("Partial correlation", section=True), row("r (partial)", num(r)), row(f"{_pct(level)} CI", _ci_cell(lo, hi), fmt="ci"),
            row("R squared (partial)", num(r * r)), row("t", num(t)), row("df", df, fmt="int"),
            {**row("P value", num(p), fmt="p"), "stars": p_summary(p)},
            row("Without the controls", section=True), row("r (ordinary)", num(r0v)),
            row("Change when controlling", num(r - r0v)),
            row("Rows analyzed", len(M), fmt="int"), row("Rows skipped (missing values)", int(n - len(M)), fmt="int")]
    tabs = [{"title": "Partial correlation", "columns": ["", "Value"], "rows": rows}]
    # Matrix of partial correlations among all numeric variables chosen, each controlling for the rest.
    allj = [xi, yi] + zi
    if len(allj) >= 3:
        A = np.column_stack([vars_[j]["num"] for j in allj])
        A = A[~np.isnan(A).any(1)]
        if method == "spearman":
            A = np.column_stack([stats.rankdata(A[:, j]) for j in range(A.shape[1])])
        P = np.linalg.pinv(np.corrcoef(A, rowvar=False))
        d = np.sqrt(np.diag(P))
        PC = -P / np.outer(d, d)
        np.fill_diagonal(PC, 1.0)
        nm = [vars_[j]["name"] for j in allj]
        tabs.append({"title": "All partial correlations", "columns": [""] + nm, "rows": [row_cells(nm[i], [num(v) for v in PC[i]], ["sig4"] * len(nm)) for i in range(len(nm))],
                     "chart": "corrMatrix"})
        values_r = [[num(v) for v in rr] for rr in PC]
    else:
        nm, values_r = [], []
    return {"tabs": tabs, "values": {"partial": num(r), "p": num(p), "lo": num(lo), "hi": num(hi), "r0": num(r0v), "names": nm, "r": values_r, "matrix": values_r}}


# ---------------------------------------------------------------- model comparison


def run_modelcomp(data, params):
    """Every subset of the chosen predictors (up to 8), ranked by AICc, with BIC, R² and Akaike weights."""
    import statsmodels.api as sm

    vars_, n = variables(data)
    yi = _index(vars_, params.get("outcome"), 0)
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j != yi]
    idx = [j for j in idx if j != yi]
    if not idx:
        raise ValueError("Choose at least one predictor.")
    if len(idx) > 8:
        raise ValueError("Choose up to 8 predictors: with more, the number of models grows too large.")
    fam = params.get("family", "linear")
    yv = vars_[yi]
    if fam == "logistic":
        y, _ = _binary(yv, params.get("positive"))
    else:
        if is_categorical(yv):
            raise ValueError(f"{yv['name']} holds text: choose logistic for a yes/no outcome.")
        y = yv["num"].copy()
    forced = tuple(params.get("categorical") or ())
    Xall, names_all, ok, terms = design(vars_, idx, params.get("refs") or {}, forced)
    ok &= ~np.isnan(y)
    y, Xall = y[ok], Xall[ok]
    m = len(y)
    # Which design columns belong to which predictor.
    owner = [t["cols"] for t in terms]
    fits = []
    family = {"linear": None, "logistic": sm.families.Binomial(), "poisson": sm.families.Poisson()}.get(fam, None)
    for r in range(0, len(idx) + 1):
        for combo in itertools.combinations(range(len(idx)), r):
            cols = sorted(c for k in combo for c in owner[k])
            X = np.column_stack([np.ones(m)] + [Xall[:, c] for c in cols]) if cols else np.ones((m, 1))
            try:
                if family is None:
                    res = sm.OLS(y, X).fit()
                    k = X.shape[1] + 1
                    r2 = float(res.rsquared)
                    r2a = float(res.rsquared_adj)
                else:
                    res = sm.GLM(y, X, family=family).fit()
                    k = X.shape[1]
                    null = sm.GLM(y, np.ones((m, 1)), family=family).fit()
                    r2 = 1 - res.llf / null.llf if null.llf != 0 else None  # McFadden
                    r2a = None
                ll = float(res.llf)
            except Exception:  # noqa: BLE001
                continue
            aic = -2 * ll + 2 * k
            aicc = aic + (2 * k * (k + 1) / (m - k - 1) if m - k - 1 > 0 else float("inf"))
            bic = -2 * ll + k * math.log(m)
            label = " + ".join(vars_[idx[q]]["name"] for q in combo) or "(intercept only)"
            fits.append({"label": label, "k": k, "ll": ll, "aic": aic, "aicc": aicc, "bic": bic, "r2": r2, "r2a": r2a, "terms": len(combo)})
    if not fits:
        raise ValueError("No model could be fitted.")
    fits.sort(key=lambda f: f["aicc"])
    best = fits[0]["aicc"]
    wsum = sum(math.exp(-(f["aicc"] - best) / 2) for f in fits)
    for f in fits:
        f["delta"] = f["aicc"] - best
        f["weight"] = math.exp(-f["delta"] / 2) / wsum
    shown = fits[: int(params.get("top", 20))]
    rows = [row_cells(f["label"], [f["terms"], num(f["ll"]), num(f["aicc"]), num(f["delta"]), num(f["weight"] * 100) if f["weight"] >= 1e-4 else "< 0.01%", num(f["bic"]), num(f["r2"]), num(f["r2a"])],
                      ["int", "sig4", "sig4", "sig4", "pct", "sig4", "sig4", "sig4"]) for f in shown]
    r2name = "R²" if family is None else "Pseudo R² (McFadden)"
    tabs = [{"title": "Models ranked by AICc", "columns": ["Model", "Predictors", "Log likelihood", "AICc", "ΔAICc", "Akaike weight", "BIC", r2name, "Adjusted R²"], "rows": rows}]
    # How often each predictor appears in the models, weighted (relative importance).
    imp = []
    for q, j in enumerate(idx):
        nm = vars_[j]["name"]
        w = sum(f["weight"] for f in fits if nm in f["label"].split(" + "))
        imp.append(row_cells(nm, [num(w * 100)], ["pct"]))
    tabs.append({"title": "Importance of each predictor", "columns": ["", "Sum of Akaike weights"], "rows": imp})
    info = [row("Outcome", yv["name"]), row("Model", {"linear": "Linear regression", "logistic": "Logistic regression", "poisson": "Poisson regression"}.get(fam, fam)),
            row("Models compared", len(fits), fmt="int"), row("Rows analyzed", m, fmt="int"), row("Rows skipped (missing values)", int(n - m), fmt="int"),
            row("Best model", fits[0]["label"]),
            row("Reading the table", "ΔAICc under 2: about as good as the best. 4 to 7: clearly less support. Over 10: essentially none.")]
    tabs.append({"title": "Summary", "columns": ["", ""], "rows": info})
    return {"tabs": tabs, "values": {"best": fits[0]["label"], "models": [{"label": f["label"], "aicc": num(f["aicc"]), "delta": num(f["delta"]), "weight": num(f["weight"])} for f in fits[:50]], "family": fam}}
