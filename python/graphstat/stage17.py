"""0.17: Poisson regression, and agreement and reliability: Cohen's kappa, Fleiss' kappa, intraclass
correlation (ICC) and Cronbach's alpha."""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells, yes_no
from .contingency import table_from
from .mvmodels import _cells, _fixed_fit, _index, _newton, _profile, design, forest_tab, levels_of, variables


# ---------- Poisson regression ----------

def _poisson_nll(X, y, off):
    lg = np.array([math.lgamma(v + 1) for v in y])

    def f(b, value_only=False):
        eta = X @ b + off
        mu = np.exp(np.clip(eta, -700, 700))
        ll = float(np.sum(y * eta - mu - lg))
        if value_only:
            return -ll
        g = X.T @ (y - mu)
        H = X.T @ (X * mu[:, None])
        return -ll, -g, H

    return f


def run_poisson(data, params):
    vars_, n = variables(data)
    yi = _index(vars_, params.get("outcome"), 0)
    oi = _index(vars_, params.get("exposure")) if params.get("exposure") else None
    preds = params.get("predictors")
    skip = {yi} | ({oi} if oi is not None else set())
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j not in skip]
    level = float(params.get("ciLevel", 0.95))
    X, names, ok, _ = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    y = vars_[yi]["num"]
    ok &= ~np.isnan(y)
    if np.any((y[ok] < 0) | (y[ok] != np.floor(y[ok]))):
        raise ValueError(f"The outcome ({vars_[yi]['name']}) must be counts: whole numbers of 0 or more.")
    off = np.zeros(n)
    if oi is not None:
        e = vars_[oi]["num"]
        ok &= ~np.isnan(e)
        if np.any(e[ok] <= 0):
            raise ValueError(f"The exposure ({vars_[oi]['name']}) must be above 0, such as time at risk or population size.")
        off = np.where(ok, np.log(np.where(e > 0, e, 1)), 0)
    y, X, off = y[ok], X[ok], off[ok]
    m = len(y)
    Xd = np.column_stack([np.ones(m), X])
    names = ["Intercept"] + names
    k = Xd.shape[1]
    if m <= k:
        raise ValueError("There are too few rows with complete data for this many predictors.")
    f = _poisson_nll(Xd, y, off)
    b0 = np.zeros(k)
    b0[0] = math.log(max(y.mean(), 1e-8)) - (off.mean() if oi is not None else 0)
    b = _newton(f, b0)
    nll, _, H = f(b)
    cov = np.linalg.inv(H)
    se = np.sqrt(np.diag(cov))
    cis = [_profile(nll, lambda v, j=j: _fixed_fit(f, b, j, v), b[j], se[j], level) for j in range(k)]
    mu = np.exp(Xd @ b + off)
    with np.errstate(divide="ignore", invalid="ignore"):
        dev_terms = 2 * (np.where(y > 0, y * np.log(y / mu), 0) - (y - mu))
    dev = float(dev_terms.sum())
    pearson = float(np.sum((y - mu) ** 2 / mu))
    dfr = m - k
    # Intercept-only model, for the likelihood ratio test.
    f0 = _poisson_nll(np.ones((m, 1)), y, off)
    b00 = _newton(f0, np.array([b0[0]]))
    nll0 = f0(b00, value_only=True)
    lr = 2 * (nll0 - nll)

    def aicc(nl, kk):
        return 2 * nl + 2 * kk + (2 * kk * (kk + 1)) / (m - kk - 1) if m - kk - 1 > 0 else None

    S = ["text", "sig4", "ci"]
    zs = b / se
    est = [row_cells(f"β{j}", [names[j], num(b[j]), {"low": num(cis[j][0]), "high": num(cis[j][1])}], S) for j in range(k)]
    rrs = [row_cells(f"β{j}", [names[j], num(math.exp(b[j])), {"low": num(math.exp(cis[j][0])) if cis[j][0] is not None else None,
                                                             "high": num(math.exp(cis[j][1])) if cis[j][1] is not None else None}], S) for j in range(k)]
    wald = [row_cells(f"β{j}", [names[j], num(se[j]), num(zs[j]), num(2 * stats.norm.sf(abs(zs[j]))), p_summary(2 * stats.norm.sf(abs(zs[j])))],
                      ["text", "sig4", "sig4", "p", "text"]) for j in range(k)]
    disp = pearson / dfr
    model = [
        row("Goodness of fit", section=True),
        row("Deviance", num(dev), fmt="sig4"),
        row("Pearson chi-square", num(pearson), fmt="sig4"),
        row("Degrees of freedom", dfr, fmt="int"),
        row("Dispersion (Pearson chi-square / df)", num(disp), fmt="sig4"),
        row("Overdispersed (dispersion > 1.5)?", yes_no(disp > 1.5), fmt="text"),
        row("Deviance goodness-of-fit P value", num(stats.chi2.sf(dev, dfr)), fmt="p"),
        row("Likelihood ratio test (vs. intercept only)", section=True),
        row("G squared", num(lr), fmt="sig4"),
        row("P value", num(stats.chi2.sf(lr, k - 1)) if k > 1 else None, fmt="p"),
        row("Pseudo R squared (deviance explained)", num(1 - nll / nll0) if nll0 else None, fmt="sig4"),
        row("AICc", num(aicc(nll, k)), fmt="sig4"),
        row("Data summary", section=True),
        row("Rows in table", n, fmt="int"),
        row("Rows skipped (missing data)", int(n - m), fmt="int"),
        row("Rows analyzed", m, fmt="int"),
        row("Total count", num(y.sum()), fmt="sig4"),
        row("Exposure (offset)", vars_[oi]["name"] if oi is not None else "None", fmt="text"),
    ]
    head_ci = f"{level * 100:g}% CI (profile likelihood)"
    what = "Rate ratio" if oi is not None else "Count ratio"
    tabs = [
        {"title": "Parameter estimates", "columns": ["Parameter estimates", "Variable", "Estimate", head_ci], "rows": est},
        {"title": f"{what}s", "columns": [f"{what}s", "Variable", "Estimate", head_ci], "rows": rrs},
        forest_tab(names, b, cis, f"{what} with {level * 100:g}% CI", start=1 if k > 1 else 0),
        {"title": "Wald tests", "columns": ["Wald tests", "Variable", "SE", "Z", "P value", "Summary"], "rows": wald},
        {"title": "Model", "columns": ["", ""], "rows": model},
    ]
    return {"tabs": tabs, "values": {"names": names, "beta": [num(v) for v in b], "se": [num(v) for v in se],
                                     "ci": [[num(c[0]), num(c[1])] for c in cis], "deviance": num(dev), "pearson": num(pearson),
                                     "dispersion": num(disp), "lr": num(lr), "p": num(stats.chi2.sf(lr, k - 1)) if k > 1 else None}}


# ---------- agreement: Cohen's kappa ----------

def _pairs_matrix(data, params):
    """A square table of counts: from a contingency table (rows = rater 1, columns = rater 2),
    or from two columns of a multiple variables table (one rating per subject each)."""
    vars_, _ = variables(data)
    a = _index(vars_, params.get("rater1"), 0)
    b = _index(vars_, params.get("rater2"), 1 if len(vars_) > 1 else 0)
    if a == b:
        raise ValueError("Choose two different raters.")
    ca, cb = _cells(vars_[a]), _cells(vars_[b])
    pairs = [(x, y) for x, y in zip(ca, cb) if x is not None and y is not None]
    if len(pairs) < 2:
        raise ValueError("Cohen's kappa needs at least two subjects rated by both raters.")
    lev = _sorted_levels({x for x, _ in pairs} | {y for _, y in pairs})
    ix = {L: i for i, L in enumerate(lev)}
    m = np.zeros((len(lev), len(lev)))
    for x, y in pairs:
        m[ix[x], ix[y]] += 1
    return m, lev, lev


def _sorted_levels(s):
    def key(v):
        try:
            return (0, float(v), "")
        except ValueError:
            return (1, 0.0, v)

    return sorted(s, key=key)


def _kappa(m, weights="none"):
    """Cohen's kappa (unweighted, linear or quadratic weights) with the large-sample SE
    of Fleiss, Cohen and Everitt (1969), for the CI, and the SE under kappa = 0 for the test."""
    k = m.shape[0]
    N = m.sum()
    p = m / N
    pr, pc = p.sum(1), p.sum(0)
    i, j = np.meshgrid(np.arange(k), np.arange(k), indexing="ij")
    if weights == "linear":
        w = 1 - np.abs(i - j) / max(1, k - 1)
    elif weights == "quadratic":
        w = 1 - ((i - j) / max(1, k - 1)) ** 2
    else:
        w = (i == j).astype(float)
    po = float((w * p).sum())
    pe = float((w * np.outer(pr, pc)).sum())
    kap = (po - pe) / (1 - pe) if pe < 1 else float("nan")
    wr = (w * pc[None, :]).sum(1)  # weighted column marginals by row
    wc = (w * pr[:, None]).sum(0)
    a = float((p * (w - (wr[:, None] + wc[None, :]) * (1 - kap)) ** 2).sum())
    var = (a - (kap - pe * (1 - kap)) ** 2) / (N * (1 - pe) ** 2)
    var0 = (float((np.outer(pr, pc) * (w - (wr[:, None] + wc[None, :])) ** 2).sum()) - pe ** 2) / (N * (1 - pe) ** 2)
    return kap, po, pe, math.sqrt(max(var, 0)), math.sqrt(max(var0, 0))


def _strength(k):
    # Landis and Koch (1977)
    if k is None or not math.isfinite(k):
        return ""
    if k < 0:
        return "Poor"
    for cut, word in ((0.2, "Slight"), (0.4, "Fair"), (0.6, "Moderate"), (0.8, "Substantial")):
        if k <= cut:
            return word
    return "Almost perfect"


def run_kappa(data, params):
    if data.get("kind") == "contingency":
        m, rlab, clab = _contingency_square(data)
    else:
        m, rlab, clab = _pairs_matrix(data, params)
    if m.shape[0] != m.shape[1]:
        raise ValueError(f"Kappa needs the same categories for both raters: this table has {m.shape[0]} rows and {m.shape[1]} columns.")
    level = float(params.get("ciLevel", 0.95))
    weights = str(params.get("weights", "none"))
    kap, po, pe, se, se0 = _kappa(m, weights)
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    zt = kap / se0 if se0 > 0 else float("nan")
    pval = float(2 * stats.norm.sf(abs(zt))) if math.isfinite(zt) else None
    wname = {"linear": "Linear weights", "quadratic": "Quadratic weights"}.get(weights, "Unweighted")
    rows = [
        row("Kappa", section=True),
        row("Weighting", wname, fmt="text"),
        row("Kappa", num(kap), fmt="sig4"),
        row("SE of kappa", num(se), fmt="sig4"),
        row(f"{level * 100:g}% CI", {"low": num(max(-1, kap - z * se)), "high": num(min(1, kap + z * se))}, fmt="ci"),
        row("Strength of agreement (Landis and Koch)", _strength(kap), fmt="text"),
        row("Test of kappa = 0", section=True),
        row("z", num(zt), fmt="sig4"),
        row("P value", num(pval), fmt="p"),
        row("P value summary", p_summary(pval), fmt="text"),
        row("Agreement", section=True),
        row("Observed agreement (%)", num(100 * po), fmt="sig4"),
        row("Agreement expected by chance (%)", num(100 * pe), fmt="sig4"),
        row("Subjects", int(m.sum()), fmt="int"),
        row("Categories", m.shape[0], fmt="int"),
    ]
    tab = [row_cells(str(rlab[i]), [int(v) for v in m[i]], ["int"] * m.shape[1]) for i in range(m.shape[0])]
    return {"tabs": [{"title": "Kappa", "columns": ["", ""], "rows": rows},
                     {"title": "Agreement table", "columns": ["Rater 1 \\ Rater 2", *[str(c) for c in clab]], "rows": tab}],
            "values": {"kappa": num(kap), "se": num(se), "po": num(po), "pe": num(pe), "p": num(pval),
                       "ci": [num(max(-1, kap - z * se)), num(min(1, kap + z * se))]}}


def _contingency_square(data):
    m, rlab, clab = table_from(data)
    return np.asarray(m, float), rlab, clab


# ---------- agreement: Fleiss' kappa ----------

def run_fleiss(data, params):
    """Each row a subject; each column one rater's category (text or number). Raters may differ
    between subjects, but every subject needs the same number of ratings."""
    vars_, n = variables(data)
    cols = [_cells(v) for v in vars_]
    subj = []
    for i in range(n):
        r = [c[i] for c in cols if c[i] is not None]
        if r:
            subj.append(r)
    if len(subj) < 2:
        raise ValueError("Fleiss' kappa needs at least two subjects (rows).")
    counts = {len(r) for r in subj}
    if len(counts) != 1:
        raise ValueError("Every subject (row) needs the same number of ratings. Fill in or remove the rows with blanks.")
    nr = counts.pop()
    if nr < 2:
        raise ValueError("Fleiss' kappa needs at least two raters (columns).")
    lev = _sorted_levels({x for r in subj for x in r})
    ix = {L: i for i, L in enumerate(lev)}
    M = np.zeros((len(subj), len(lev)))
    for s, r in enumerate(subj):
        for x in r:
            M[s, ix[x]] += 1
    N = len(subj)
    pj = M.sum(0) / (N * nr)
    Pi = (np.sum(M * M, 1) - nr) / (nr * (nr - 1))
    Pbar = float(Pi.mean())
    Pe = float(np.sum(pj ** 2))
    kap = (Pbar - Pe) / (1 - Pe) if Pe < 1 else float("nan")
    # SE under kappa = 0 (Fleiss, Nee and Landis 1979)
    q = 1 - pj
    s = float(np.sum(pj * q))
    se0 = math.sqrt(2 / (N * nr * (nr - 1))) * math.sqrt(max(s ** 2 - float(np.sum(pj * q * (q - pj))), 0)) / s if s > 0 else float("nan")
    zt = kap / se0 if se0 > 0 else float("nan")
    pval = float(2 * stats.norm.sf(abs(zt))) if math.isfinite(zt) else None
    # Kappa for each category
    cat = []
    for j, L in enumerate(lev):
        pjq = pj[j] * (1 - pj[j])
        kj = 1 - float(np.sum(M[:, j] * (nr - M[:, j]))) / (N * nr * (nr - 1) * pjq) if pjq > 0 else None
        sej = math.sqrt(2 / (N * nr * (nr - 1))) if pjq > 0 else None
        pj_p = float(2 * stats.norm.sf(abs(kj / sej))) if kj is not None and sej else None
        cat.append(row_cells(str(L), [num(100 * pj[j]), num(kj), num(pj_p)], ["sig4", "sig4", "p"]))
    rows = [
        row("Fleiss' kappa", section=True),
        row("Kappa", num(kap), fmt="sig4"),
        row("SE (under kappa = 0)", num(se0), fmt="sig4"),
        row("z", num(zt), fmt="sig4"),
        row("P value", num(pval), fmt="p"),
        row("P value summary", p_summary(pval), fmt="text"),
        row("Strength of agreement (Landis and Koch)", _strength(kap), fmt="text"),
        row("Agreement", section=True),
        row("Observed agreement (%)", num(100 * Pbar), fmt="sig4"),
        row("Agreement expected by chance (%)", num(100 * Pe), fmt="sig4"),
        row("Subjects", N, fmt="int"),
        row("Ratings per subject", nr, fmt="int"),
        row("Categories", len(lev), fmt="int"),
    ]
    return {"tabs": [{"title": "Fleiss' kappa", "columns": ["", ""], "rows": rows},
                     {"title": "By category", "columns": ["Category", "% of ratings", "Kappa", "P value"], "rows": cat}],
            "values": {"kappa": num(kap), "se0": num(se0), "p": num(pval), "pbar": num(Pbar), "pe": num(Pe)}}


# ---------- reliability: intraclass correlation ----------

def _complete_matrix(data, params, what):
    vars_, _ = variables(data)
    keep = params.get("columns")
    idx = [_index(vars_, c) for c in keep] if keep else list(range(len(vars_)))
    if len(idx) < 2:
        raise ValueError(f"{what} needs at least two columns.")
    X = np.column_stack([vars_[j]["num"] for j in idx])
    ok = ~np.isnan(X).any(1)
    X = X[ok]
    if len(X) < 2:
        raise ValueError(f"{what} needs at least two rows with a value in every column.")
    return X, [vars_[j]["name"] for j in idx], int((~ok).sum())


def icc_table(X, level=0.95):
    """The six ICCs of Shrout and Fleiss (1979) / McGraw and Wong (1996), with F tests and CIs."""
    n, k = X.shape
    gm = X.mean()
    ssr = k * float(np.sum((X.mean(1) - gm) ** 2))
    ssc = n * float(np.sum((X.mean(0) - gm) ** 2))
    sst = float(np.sum((X - gm) ** 2))
    sse = sst - ssr - ssc
    msr = ssr / (n - 1)
    msw = (ssc + sse) / (n * (k - 1))
    msc = ssc / (k - 1)
    mse = sse / ((n - 1) * (k - 1))
    a = 1 - level
    out = []
    # ICC1: one-way random
    f1 = msr / msw
    df1, df2 = n - 1, n * (k - 1)
    fl, fu = f1 / stats.f.ppf(1 - a / 2, df1, df2), f1 * stats.f.ppf(1 - a / 2, df2, df1)
    out.append(("ICC1", "Single rater, absolute agreement (one-way random)", (msr - msw) / (msr + (k - 1) * msw), f1, df1, df2,
                (fl - 1) / (fl + k - 1), (fu - 1) / (fu + k - 1)))
    out.append(("ICC1k", "Average of raters, absolute agreement (one-way random)", (msr - msw) / msr, f1, df1, df2, 1 - 1 / fl, 1 - 1 / fu))
    # ICC2: two-way random, absolute agreement
    f2 = msr / mse
    df2b = (n - 1) * (k - 1)
    icc2 = (msr - mse) / (msr + (k - 1) * mse + k * (msc - mse) / n)
    fj = msc / mse
    vn = (k - 1) * (n - 1) * (k * icc2 * fj + n * (1 + (k - 1) * icc2) - k * icc2) ** 2
    vd = (n - 1) * k ** 2 * icc2 ** 2 * fj ** 2 + (n * (1 + (k - 1) * icc2) - k * icc2) ** 2
    v = vn / vd
    fs = stats.f.ppf(1 - a / 2, n - 1, v)
    fs2 = stats.f.ppf(1 - a / 2, v, n - 1)
    lo2 = n * (msr - fs * mse) / (fs * (k * msc + (k * n - k - n) * mse) + n * msr)
    hi2 = n * (fs2 * msr - mse) / (k * msc + (k * n - k - n) * mse + n * fs2 * msr)
    out.append(("ICC2", "Single rater, absolute agreement (two-way random)", icc2, f2, n - 1, df2b, lo2, hi2))
    out.append(("ICC2k", "Average of raters, absolute agreement (two-way random)", (msr - mse) / (msr + (msc - mse) / n), f2, n - 1, df2b,
                lo2 * k / (1 + lo2 * (k - 1)), hi2 * k / (1 + hi2 * (k - 1))))
    # ICC3: two-way mixed, consistency
    fl3, fu3 = f2 / stats.f.ppf(1 - a / 2, n - 1, df2b), f2 * stats.f.ppf(1 - a / 2, df2b, n - 1)
    out.append(("ICC3", "Single rater, consistency (two-way mixed)", (msr - mse) / (msr + (k - 1) * mse), f2, n - 1, df2b,
                (fl3 - 1) / (fl3 + k - 1), (fu3 - 1) / (fu3 + k - 1)))
    out.append(("ICC3k", "Average of raters, consistency (two-way mixed)", (msr - mse) / msr, f2, n - 1, df2b, 1 - 1 / fl3, 1 - 1 / fu3))
    res = []
    for name, desc, icc, F, d1, d2, lo, hi in out:
        res.append({"name": name, "desc": desc, "icc": icc, "F": F, "df1": d1, "df2": d2, "p": float(stats.f.sf(F, d1, d2)), "lo": lo, "hi": hi})
    return res, {"msr": msr, "msw": msw, "msc": msc, "mse": mse}


def _icc_word(v):
    # Koo and Li (2016)
    if v is None or not math.isfinite(v):
        return ""
    return "Poor" if v < 0.5 else "Moderate" if v < 0.75 else "Good" if v < 0.9 else "Excellent"


def run_icc(data, params):
    X, names, dropped = _complete_matrix(data, params, "The intraclass correlation")
    level = float(params.get("ciLevel", 0.95))
    res, ms = icc_table(X, level)
    pick = str(params.get("model", "ICC2"))
    rows = []
    for r in res:
        rows.append(row_cells(r["name"], [r["desc"], num(r["icc"]), {"low": num(r["lo"]), "high": num(r["hi"])}, num(r["F"]),
                                          f"{r['df1']:g}, {r['df2']:g}", num(r["p"]), _icc_word(r["icc"])],
                              ["text", "sig4", "ci", "sig4", "text", "p", "text"]))
    main = next((r for r in res if r["name"] == pick), res[2])
    summary = [
        row(f"{main['name']}: {main['desc']}", section=True),
        row("ICC", num(main["icc"]), fmt="sig4"),
        row(f"{level * 100:g}% CI", {"low": num(main["lo"]), "high": num(main["hi"])}, fmt="ci"),
        row("Reliability (Koo and Li)", _icc_word(main["icc"]), fmt="text"),
        row("F test of ICC = 0", section=True),
        row("F", num(main["F"]), fmt="sig4"),
        row("DFn, DFd", f"{main['df1']:g}, {main['df2']:g}", fmt="text"),
        row("P value", num(main["p"]), fmt="p"),
        row("P value summary", p_summary(main["p"]), fmt="text"),
        row("Mean squares", section=True),
        row("Between subjects (rows)", num(ms["msr"]), fmt="sig4"),
        row("Between raters (columns)", num(ms["msc"]), fmt="sig4"),
        row("Residual", num(ms["mse"]), fmt="sig4"),
        row("Within subjects", num(ms["msw"]), fmt="sig4"),
        row("Data", section=True),
        row("Subjects (rows) analyzed", X.shape[0], fmt="int"),
        row("Raters (columns)", X.shape[1], fmt="int"),
        row("Rows skipped (a blank in some column)", dropped, fmt="int"),
    ]
    return {"tabs": [{"title": "ICC", "columns": ["", ""], "rows": summary},
                     {"title": "All six ICCs", "columns": ["Type", "Description", "ICC", f"{level * 100:g}% CI", "F", "DF", "P value", "Reliability"], "rows": rows}],
            "values": {"icc": {r["name"]: num(r["icc"]) for r in res}, "ci": {r["name"]: [num(r["lo"]), num(r["hi"])] for r in res},
                       "F": {r["name"]: num(r["F"]) for r in res}, "p": num(main["p"])}}


# ---------- reliability: Cronbach's alpha ----------

def _alpha(X):
    k = X.shape[1]
    tv = float(np.var(X.sum(1), ddof=1))
    return k / (k - 1) * (1 - float(np.sum(np.var(X, 0, ddof=1))) / tv) if tv > 0 else float("nan")


def run_cronbach(data, params):
    X, names, dropped = _complete_matrix(data, params, "Cronbach's alpha")
    n, k = X.shape
    level = float(params.get("ciLevel", 0.95))
    a = _alpha(X)
    # Feldt (1965) F-based interval
    lo = 1 - (1 - a) * stats.f.ppf(1 - (1 - level) / 2, n - 1, (n - 1) * (k - 1))
    hi = 1 - (1 - a) * stats.f.ppf((1 - level) / 2, n - 1, (n - 1) * (k - 1))
    R = np.corrcoef(X, rowvar=False)
    rbar = float((R.sum() - k) / (k * (k - 1)))
    std_a = k * rbar / (1 + (k - 1) * rbar)
    items = []
    tot = X.sum(1)
    for j in range(k):
        rest = tot - X[:, j]
        r_it = float(np.corrcoef(X[:, j], rest)[0, 1]) if np.std(rest) > 0 and np.std(X[:, j]) > 0 else None
        a_del = _alpha(np.delete(X, j, 1)) if k > 2 else None
        items.append(row_cells(names[j], [num(X[:, j].mean()), num(X[:, j].std(ddof=1)), num(r_it), num(a_del)], ["sig4"] * 4))
    word = "" if not math.isfinite(a) else "Unacceptable" if a < 0.5 else "Poor" if a < 0.6 else "Questionable" if a < 0.7 else "Acceptable" if a < 0.8 else "Good" if a < 0.9 else "Excellent"
    rows = [
        row("Cronbach's alpha", section=True),
        row("Alpha", num(a), fmt="sig4"),
        row(f"{level * 100:g}% CI (Feldt)", {"low": num(lo), "high": num(hi)}, fmt="ci"),
        row("Internal consistency", word, fmt="text"),
        row("Standardized alpha (from correlations)", num(std_a), fmt="sig4"),
        row("Mean correlation between items", num(rbar), fmt="sig4"),
        row("Data", section=True),
        row("Items (columns)", k, fmt="int"),
        row("Subjects (rows) analyzed", n, fmt="int"),
        row("Rows skipped (a blank in some column)", dropped, fmt="int"),
    ]
    return {"tabs": [{"title": "Cronbach's alpha", "columns": ["", ""], "rows": rows},
                     {"title": "Items", "columns": ["Item", "Mean", "SD", "Corrected item-total r", "Alpha if deleted"], "rows": items}],
            "values": {"alpha": num(a), "ci": [num(lo), num(hi)], "std": num(std_a)}}
