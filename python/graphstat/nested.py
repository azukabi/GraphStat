"""Nested t test and nested one-way ANOVA: a linear mixed model with the treatment as a fixed
effect and the subject (subcolumn) as a random intercept, fitted by REML."""
import math

import numpy as np
from scipy import optimize, stats

from . import multcomp
from ._util import clean, num, p_summary, row, row_cells, yes_no


def groups_from(data):
    """[(name, [subject arrays])] from the nested input: each column holds its subcolumns."""
    out = []
    for c in data.get("columns", []):
        subs = [clean(s) for s in c.get("subjects", [])]
        subs = [s for s in subs if len(s) > 0]
        if subs:
            out.append((c.get("title", ""), subs))
    return out


def _design(groups):
    y, g, s = [], [], []
    sid = 0
    for gi, (_, subs) in enumerate(groups):
        for sub in subs:
            y.extend(sub.tolist())
            g.extend([gi] * len(sub))
            s.extend([sid] * len(sub))
            sid += 1
    y = np.array(y, dtype=float)
    k = len(groups)
    X = np.zeros((len(y), k))
    X[np.arange(len(y)), g] = 1.0  # cell means: one column per treatment
    Z = np.zeros((len(y), sid))
    Z[np.arange(len(y)), s] = 1.0
    return y, X, Z


def _reml_parts(lam, y, X, Z):
    n, p = X.shape
    V = np.eye(n) + lam * Z @ Z.T
    Vi = np.linalg.inv(V)
    XtViX = X.T @ Vi @ X
    beta = np.linalg.solve(XtViX, X.T @ Vi @ y)
    r = y - X @ beta
    s2 = float(r @ Vi @ r) / (n - p)
    ll = -0.5 * ((n - p) * math.log(s2) + np.linalg.slogdet(V)[1] + np.linalg.slogdet(XtViX)[1] + (n - p) * (1 + math.log(2 * math.pi)))
    return ll, beta, s2, XtViX


def fit(groups):
    """REML fit. Returns fixed effects, their covariance, the two variance components and the
    likelihood-ratio test of the random subject effect."""
    y, X, Z = _design(groups)
    best = optimize.minimize_scalar(lambda t: -_reml_parts(math.exp(t), y, X, Z)[0], bounds=(-20, 10), method="bounded")
    lam = math.exp(best.x)
    ll, beta, s2, XtViX = _reml_parts(lam, y, X, Z)
    ll0, _, _, _ = _reml_parts(0.0, y, X, Z)
    if ll0 >= ll:  # boundary: no variation among subjects
        lam, ll, (_, beta, s2, XtViX) = 0.0, ll0, _reml_parts(0.0, y, X, Z)
    cov = s2 * np.linalg.inv(XtViX)
    chi = max(0.0, 2 * (ll - ll0))
    n_sub = Z.shape[1]
    return {"beta": beta, "cov": cov, "s2e": s2, "s2u": lam * s2, "chi": chi, "p_sub": float(stats.chi2.sf(chi, 1)),
            "n": len(y), "n_sub": n_sub, "k": X.shape[1], "df": n_sub - X.shape[1]}


def _random_tab_rows(f, alpha):
    return [
        row("Random effects", "SD", "Variance", section=True),
        row_cells("Variation within subcolumns", [math.sqrt(f["s2e"]), f["s2e"]], ["sig4", "sig4"]),
        row_cells("Variation among subcolumn means", [math.sqrt(f["s2u"]), f["s2u"]], ["sig4", "sig4"]),
        row("Do the subcolumns differ (within each column)?", section=True),
        row("Chi-square, df", {"chi": f["chi"], "df": 1}, fmt="chidf"),
        row("P value", f["p_sub"], fmt="p"),
        row("P value summary", p_summary(f["p_sub"]), fmt="text"),
        row(f"Is there significant difference between subcolumns (P < {alpha:g})?", yes_no(f["p_sub"] < alpha), fmt="text"),
        row("Data analyzed", section=True),
        row("Number of treatments (columns)", f["k"], fmt="int"),
        row("Number of subjects (subcolumns)", f["n_sub"], fmt="int"),
        row("Total number of values", f["n"], fmt="int"),
    ]


def run_t(data, params):
    groups = groups_from(data)
    if len(groups) != 2:
        raise ValueError("A nested t test compares two columns (treatments), each with two or more subcolumns.")
    if sum(len(s) for _, s in groups) < 3:
        raise ValueError("Enter at least three subcolumns in all.")
    alpha = float(params.get("alpha", 0.05))
    level = float(params.get("ciLevel", 0.95))
    tails = int(params.get("tails", 2))
    f = fit(groups)
    (na, _), (nb, _) = groups
    b, cov = f["beta"], f["cov"]
    diff = b[1] - b[0]
    se = math.sqrt(cov[0, 0] + cov[1, 1] - 2 * cov[0, 1])
    df = f["df"]
    t = diff / se if se > 0 else float("nan")
    p = float(2 * stats.t.sf(abs(t), df)) if tails == 2 else float(stats.t.sf(abs(t), df))
    tc = float(stats.t.ppf(1 - (1 - level) / 2, df))
    rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row(f"Column B", nb, fmt="text"),
        row("vs.", "vs.", fmt="text"),
        row("Column A", na, fmt="text"),
        row("Nested t test", section=True),
        row("P value", p, fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row(f"Significantly different (P < {alpha:g})?", yes_no(p < alpha), fmt="text"),
        row("One- or two-tailed P value?", "Two-tailed" if tails == 2 else "One-tailed", fmt="text"),
        row("t, df", {"t": t, "df": df}, fmt="tdf"),
        row("F, DFn, Dfd", {"F": t * t, "dfn": 1, "dfd": df}, fmt="fdf"),
        row("How big is the difference?", section=True),
        row("Mean of column B", b[1]),
        row("Mean of column A", b[0]),
        row("Difference between means (B - A) ± SEM", {"est": diff, "se": se}, fmt="pm"),
        row(f"{level * 100:g}% confidence interval", {"lo": diff - tc * se, "hi": diff + tc * se}, fmt="ci"),
    ] + _random_tab_rows(f, alpha)
    values = {"p": num(p), "t": num(t), "df": df, "diff": num(diff), "se": num(se), "s2e": num(f["s2e"]), "s2u": num(f["s2u"]),
              "chi": num(f["chi"]), "pSub": num(f["p_sub"]), "means": [num(b[0]), num(b[1])]}
    return {"tabs": [{"title": "Nested t test", "columns": ["", ""], "rows": rows}], "values": values}


def run_anova(data, params):
    groups = groups_from(data)
    k = len(groups)
    if k < 2:
        raise ValueError("Nested one-way ANOVA needs two or more columns (treatments).")
    alpha = float(params.get("alpha", 0.05))
    level = 1 - alpha
    f = fit(groups)
    b, cov, df = f["beta"], f["cov"], f["df"]
    if df < 1:
        raise ValueError("Each treatment needs two or more subcolumns.")
    # Wald F test of equal treatment means: L b = 0 with contrasts against the first treatment.
    L = np.zeros((k - 1, k))
    for i in range(k - 1):
        L[i, 0], L[i, i + 1] = 1, -1
    Lb = L @ b
    F = float(Lb @ np.linalg.solve(L @ cov @ L.T, Lb)) / (k - 1)
    p = float(stats.f.sf(F, k - 1, df))
    names = [n for n, _ in groups]
    rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Nested one-way ANOVA", section=True),
        row("P value", p, fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row(f"Significantly different (P < {alpha:g})?", yes_no(p < alpha), fmt="text"),
        row("F, DFn, Dfd", {"F": F, "dfn": k - 1, "dfd": df}, fmt="fdf"),
    ] + _random_tab_rows(f, alpha)
    tabs = [{"title": "Nested ANOVA", "columns": ["", ""], "rows": rows}]
    method = params.get("posttest", "tukey")
    comps = []
    if method != "none" and k >= 2:
        mode = "control" if method == "dunnett" else "all"
        ns = [int(sum(len(s) for s in subs)) for _, subs in groups]
        base = []
        for i, j in multcomp.pairs(k, mode, int(params.get("control", 0))):
            se = math.sqrt(cov[i, i] + cov[j, j] - 2 * cov[i, j])
            base.append({"i": i, "j": j, "m1": b[i], "m2": b[j], "diff": b[i] - b[j], "se": se, "df": df, "n1": ns[i], "n2": ns[j]})
        corr = None
        if method == "dunnett":
            m = len(base)
            corr = np.ones((m, m))
            for a_, ca in enumerate(base):
                for b_, cb in enumerate(base):
                    if a_ != b_:
                        ia, ib, c0 = ca["j"], cb["j"], ca["i"]
                        cov_ab = cov[c0, c0] - cov[c0, ib] - cov[ia, c0] + cov[ia, ib]
                        corr[a_, b_] = cov_ab / (ca["se"] * cb["se"])
        comps = multcomp.compare(base, method, k, alpha, level, corr)
        tabs += multcomp.tables(comps, names, method, alpha, level)
    values = {"p": num(p), "F": num(F), "dfn": k - 1, "dfd": df, "means": [num(x) for x in b], "s2e": num(f["s2e"]), "s2u": num(f["s2u"]),
              "chi": num(f["chi"]), "pSub": num(f["p_sub"]),
              "comparisons": [{"i": c["i"], "j": c["j"], "p": num(c.get("p"))} for c in comps]}
    return {"tabs": tabs, "values": values}
