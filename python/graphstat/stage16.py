"""0.16 analyses: equivalence tests (TOST) and analysis of covariance (ANCOVA)."""
import math

import numpy as np
from scipy import stats

from . import effect, multcomp
from ._util import clean, matched_rows, num, p_summary, row, row_cells, yes_no
from .mvmodels import _cells, _index, _effect_cols, levels_of, variables
from .ttest import _summ


# ---------------- equivalence: two one-sided tests ----------------

def run_tost(data, params):
    """Two one-sided t tests: is the difference inside the equivalence margins (lower, upper)?"""
    design = params.get("design", "unpaired")  # unpaired | paired | onesample
    alpha = float(params.get("alpha", 0.05))
    lower = float(params.get("lower", -1))
    upper = float(params.get("upper", 1))
    if not lower < upper:
        raise ValueError("The lower equivalence margin must be below the upper one.")
    cols = data["columns"]
    if design == "onesample":
        if len(cols) < 1:
            raise ValueError("Choose a data set.")
        x = clean(cols[0]["values"])
        n = len(x)
        if n < 2:
            raise ValueError("Equivalence testing needs at least two values.")
        mu = float(params.get("hypothetical", 0))
        diff = float(np.mean(x)) - mu
        sd = float(np.std(x, ddof=1))
        se, df = sd / math.sqrt(n), n - 1
        what = f'Mean of {cols[0]["title"]} minus {mu:g}'
        es = effect.one_group(diff, sd, n, 1 - 2 * alpha)
        ns = [n]
    else:
        if len(cols) != 2:
            raise ValueError("Choose exactly two data sets.")
        a, b = cols
        if design == "paired":
            mat, _, dropped = matched_rows(data)
            d = mat[:, 1] - mat[:, 0]
            n = len(d)
            if n < 2:
                raise ValueError("Equivalence testing needs at least two complete pairs.")
            diff, sd = float(np.mean(d)), float(np.std(d, ddof=1))
            se, df = sd / math.sqrt(n), n - 1
            es = effect.one_group(diff, sd, n, 1 - 2 * alpha)
            ns = [n]
        else:
            m1, s1, n1 = _summ(a)
            m2, s2, n2 = _summ(b)
            diff = m2 - m1
            if params.get("welch", True):
                se = math.sqrt(s1 * s1 / n1 + s2 * s2 / n2)
                df = (s1 * s1 / n1 + s2 * s2 / n2) ** 2 / ((s1 * s1 / n1) ** 2 / (n1 - 1) + (s2 * s2 / n2) ** 2 / (n2 - 1))
            else:
                df = n1 + n2 - 2
                se = math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df * (1 / n1 + 1 / n2))
            es = effect.two_group(m1, s1, n1, m2, s2, n2, diff, 1 - 2 * alpha)
            ns = [n1, n2]
        what = f'{b["title"]} minus {a["title"]}'
    if se == 0:
        raise ValueError("The values have no variation, so the test is not possible.")
    t_lo = (diff - lower) / se
    t_hi = (diff - upper) / se
    p_lo = float(stats.t.sf(t_lo, df))   # H0: diff <= lower
    p_hi = float(stats.t.cdf(t_hi, df))  # H0: diff >= upper
    p = max(p_lo, p_hi)
    tc = stats.t.ppf(1 - alpha, df)
    ci = (diff - tc * se, diff + tc * se)
    equivalent = p < alpha
    # The usual two-sided test of a difference, for contrast.
    t0 = diff / se
    p0 = float(2 * stats.t.sf(abs(t0), df))
    if equivalent:
        verdict = "Equivalent: the whole interval lies inside the margins"
    elif ci[0] > upper or ci[1] < lower:
        verdict = "Not equivalent: the interval lies outside the margins"
    else:
        verdict = "Inconclusive: the interval crosses a margin"
    level = 1 - 2 * alpha
    rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Difference tested", what, fmt="text"),
        row("Design", {"unpaired": "Unpaired" + (" (Welch)" if params.get("welch", True) else ""), "paired": "Paired", "onesample": "One sample"}[design], fmt="text"),
        row("Equivalence margins", {"low": num(lower), "high": num(upper)}, fmt="ci"),
        row("Two one-sided tests (TOST)", section=True),
        row(f"Lower test: difference > {lower:g}", {"t": num(t_lo), "df": num(df)}, fmt="tdf"),
        row("P value (lower)", num(p_lo), fmt="p"),
        row(f"Upper test: difference < {upper:g}", {"t": num(t_hi), "df": num(df)}, fmt="tdf"),
        row("P value (upper)", num(p_hi), fmt="p"),
        row("Equivalence P value (the larger one)", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row(f"Equivalent (P < {alpha:g})?", yes_no(equivalent), fmt="text"),
        row("Conclusion", verdict, fmt="text"),
        row("How big is the difference?", section=True),
        row("Difference", num(diff), fmt="sig4"),
        row("SE of difference", num(se), fmt="sig4"),
        row(f"{level * 100:g}% confidence interval", {"low": num(ci[0]), "high": num(ci[1])}, fmt="ci"),
    ]
    if es:
        rows += [
            row("Cohen's d" if design == "unpaired" else "Cohen's dz", num(es["d"]), fmt="sig4"),
            row("Hedges' g", num(es["g"]), fmt="sig4"),
        ]
    rows += [
        row("Test of a difference (two-tailed t test)", section=True),
        row("P value", num(p0), fmt="p"),
        row("Significantly different (P < 0.05)?", yes_no(p0 < 0.05), fmt="text"),
        row("Data analyzed", section=True),
    ] + [row(f"Sample size{'' if len(ns) == 1 else ', ' + ('A' if i == 0 else 'B')}", k, fmt="int") for i, k in enumerate(ns)]
    chart = {"kind": "ciDiff", "label": "Difference with its " + f"{level * 100:g}% CI and the equivalence margins",
             "rows": [{"label": what, "diff": num(diff), "lo": num(ci[0]), "hi": num(ci[1])}], "margins": [num(lower), num(upper)]}
    return {"tabs": [{"title": "Equivalence test", "columns": ["", ""], "rows": rows},
                     {"title": "Equivalence plot", "columns": ["", ""], "rows": [], "chart": chart}],
            "values": {"p": num(p), "pLower": num(p_lo), "pUpper": num(p_hi), "diff": num(diff), "ciLow": num(ci[0]), "ciHigh": num(ci[1]),
                       "equivalent": equivalent, "pDifference": num(p0), "df": num(df), "se": num(se)}}


# ---------------- ANCOVA ----------------

def run_ancova(data, params):
    """One-way ANCOVA: compare groups on a response, adjusting for one or more numeric covariates."""
    vars_, n = variables(data)
    yi = _index(vars_, params.get("response"), None)
    gi = _index(vars_, params.get("factor"), None)
    if yi is None or gi is None:
        raise ValueError("Choose the response and the grouping variable.")
    cov_names = params.get("covariates")
    ci_idx = [_index(vars_, c) for c in cov_names] if cov_names else [j for j in range(len(vars_)) if j not in (yi, gi) and not np.all(np.isnan(vars_[j]["num"]))]
    ci_idx = [j for j in ci_idx if j is not None and j not in (yi, gi)]
    if not ci_idx:
        raise ValueError("Choose at least one covariate (a numeric variable).")
    alpha = float(params.get("alpha", 0.05))
    level = 1 - alpha
    y = vars_[yi]["num"]
    g = _cells(vars_[gi])
    Z = np.column_stack([vars_[j]["num"] for j in ci_idx])
    ok = ~np.isnan(y) & ~np.isnan(Z).any(axis=1) & np.array([v is not None for v in g])
    y, Z = y[ok], Z[ok]
    g = [g[i] for i in range(n) if ok[i]]
    levs = [L for L in levels_of(vars_[gi]) if L in set(g)]
    k = len(levs)
    if k < 2:
        raise ValueError("The grouping variable needs at least two groups.")
    N = len(y)
    cnames = [vars_[j]["name"] for j in ci_idx]
    zbar = Z.mean(axis=0)
    Zc = Z - zbar
    G = np.column_stack(_effect_cols(g, levs))  # sum-to-zero coding: k - 1 columns
    X = np.column_stack([np.ones(N), G, Zc])
    q = X.shape[1]
    dfe = N - np.linalg.matrix_rank(X)
    if dfe <= 0:
        raise ValueError("Too few values for this model.")
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    res = y - X @ beta
    sse = float(res @ res)
    mse = sse / dfe
    XtXi = np.linalg.pinv(X.T @ X)
    cov = XtXi * mse
    sst = float(((y - y.mean()) ** 2).sum())

    def term(ii):
        b = beta[ii]
        ss = float(b @ np.linalg.solve(XtXi[np.ix_(ii, ii)], b))
        df = len(ii)
        F = ss / df / mse
        return ss, df, F, float(stats.f.sf(F, df, dfe))

    gidx = list(range(1, k))
    terms = [(vars_[gi]["name"], term(gidx))] + [(nm, term([k + j])) for j, nm in enumerate(cnames)]
    # Homogeneity of regression slopes: add group x covariate products and test them together.
    inter = [G[:, a] * Zc[:, c] for c in range(Zc.shape[1]) for a in range(G.shape[1])]
    Xi = np.column_stack([X] + inter)
    bi, *_ = np.linalg.lstsq(Xi, y, rcond=None)
    sse_i = float(((y - Xi @ bi) ** 2).sum())
    dfe_i = N - np.linalg.matrix_rank(Xi)
    df_i = dfe - dfe_i
    if df_i > 0 and dfe_i > 0 and sse_i > 0:
        F_i = ((sse - sse_i) / df_i) / (sse_i / dfe_i)
        p_i = float(stats.f.sf(F_i, df_i, dfe_i))
    else:
        F_i = p_i = None
    # Adjusted means: predictions for each group at the covariate means.
    L = []
    for i in range(k):
        v = np.zeros(q)
        v[0] = 1
        if i < k - 1:
            v[1 + i] = 1
        else:
            v[1:k] = -1
        L.append(v)
    L = np.array(L)
    adj = L @ beta
    adj_se = np.sqrt(np.einsum("ij,jk,ik->i", L, cov, L))
    tc = stats.t.ppf(1 - alpha / 2, dfe)
    raw_means = [float(np.mean([y[i] for i in range(N) if g[i] == l])) for l in levs]
    ns = [sum(1 for x in g if x == l) for l in levs]
    # Pairwise comparisons of adjusted means.
    comp = params.get("compare", "all")  # none | all | control
    method = params.get("method", "sidak") if comp == "all" else "dunnett"
    mc_tabs, mc_vals = [], []
    if comp != "none":
        base = []
        for i, j in multcomp.pairs(k, "control" if comp == "control" else "all"):
            c = L[i] - L[j]
            base.append({"i": i, "j": j, "m1": float(adj[i]), "m2": float(adj[j]), "diff": float(adj[i] - adj[j]),
                         "se": float(math.sqrt(c @ cov @ c)), "df": dfe, "n1": ns[i], "n2": ns[j]})
        out = multcomp.compare(base, method, k, alpha, level)
        mc_vals = [{"a": levs[o["i"]], "b": levs[o["j"]], "diff": num(o["diff"]), "lo": num(o.get("lo")), "hi": num(o.get("hi")), "p": num(o["p"])} for o in out]
        t1, t2 = multcomp.tables(out, levs, method, alpha, level)
        t1["title"] = "Compare adjusted means"
        t2["title"] = "Comparison details"
        mc_tabs = [t1, t2]
    summary = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Response", vars_[yi]["name"], fmt="text"),
        row("Groups", f'{vars_[gi]["name"]} ({k} levels)', fmt="text"),
        row("Covariates", ", ".join(cnames), fmt="text"),
        row("Group effect, adjusted for the covariates", section=True),
    ]
    ssg, dfg, Fg, pg = terms[0][1]
    summary += [
        row("F (DFn, DFd)", {"F": num(Fg), "dfn": dfg, "dfd": dfe}, fmt="fdf"),
        row("P value", num(pg), fmt="p"),
        row("P value summary", p_summary(pg), fmt="text"),
        row(f"Do the adjusted means differ (P < {alpha:g})?", yes_no(pg < alpha), fmt="text"),
        row("Partial eta squared", num(ssg / (ssg + sse)), fmt="sig4"),
    ]
    for (nm, (ss, df, F, p)), j in zip(terms[1:], range(len(cnames))):
        summary += [
            row(f"Covariate: {nm}", section=True),
            row("Common slope", {"value": num(beta[k + j]), "pm": num(math.sqrt(cov[k + j, k + j]))}, fmt="pm"),
            row("F (DFn, DFd)", {"F": num(F), "dfn": df, "dfd": dfe}, fmt="fdf"),
            row("P value", num(p), fmt="p"),
        ]
    summary += [row("Are the slopes the same in every group?", section=True)]
    if F_i is not None:
        summary += [
            row("F (DFn, DFd)", {"F": num(F_i), "dfn": df_i, "dfd": dfe_i}, fmt="fdf"),
            row("P value", num(p_i), fmt="p"),
            row("Slopes differ (P < 0.05)?", yes_no(p_i < 0.05), fmt="text"),
            row("Note", "ANCOVA assumes the slopes are the same. If they differ, the adjusted means depend on the covariate value." if p_i < 0.05 else "Parallel slopes, as ANCOVA assumes.", fmt="text"),
        ]
    else:
        summary += [row("Test", "Not enough data to test", fmt="text")]
    summary += [
        row("Goodness of fit", section=True),
        row("R squared", num(1 - sse / sst) if sst > 0 else None, fmt="sig4"),
        row("Residual SD", num(math.sqrt(mse)), fmt="sig4"),
        row("Number of values", N, fmt="int"),
    ]
    table = [row_cells(nm, [num(ss), df, num(ss / df), {"F": num(F), "dfn": df, "dfd": dfe}, num(p)], ["sig4", "int", "sig4", "fdf", "p"]) for nm, (ss, df, F, p) in terms]
    table.append(row_cells("Residual", [num(sse), dfe, num(mse), None, None], ["sig4", "int", "sig4", "text", "text"]))
    table.append(row_cells("Total", [num(sst), N - 1, None, None, None], ["sig4", "int", "text", "text", "text"]))
    means = [row_cells(l, [num(raw_means[i]), num(adj[i]), num(adj_se[i]), {"low": num(adj[i] - tc * adj_se[i]), "high": num(adj[i] + tc * adj_se[i])}, ns[i]],
                       ["sig4", "sig4", "sig4", "ci", "int"]) for i, l in enumerate(levs)]
    covtxt = ", ".join(f"{nm} = {zbar[j]:.4g}" for j, nm in enumerate(cnames))
    tabs = [
        {"title": "ANCOVA", "columns": ["", ""], "rows": summary},
        {"title": "ANCOVA table", "columns": ["ANCOVA table", "SS (Type III)", "DF", "MS", "F (DFn, DFd)", "P value"], "rows": table},
        {"title": "Adjusted means", "columns": [f"Adjusted means (at {covtxt})", "Mean", "Adjusted mean", "SE", f"{level * 100:g}% CI", "N"], "rows": means},
    ] + mc_tabs
    return {"tabs": tabs, "values": {"p": num(pg), "F": num(Fg), "dfResidual": dfe, "adjusted": [num(a) for a in adj], "levels": levs,
                                     "pSlopes": num(p_i), "comparisons": mc_vals}}
