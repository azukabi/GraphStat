"""One-way ANOVA family: ordinary, Welch, Brown-Forsythe, repeated measures,
Kruskal-Wallis and Friedman, each with optional multiple comparisons."""
import math

import numpy as np
from scipy import stats

from . import exact, multcomp
from ._util import columns_raw, matched_rows, midranks, num, p_summary, row, row_cells, tie_sum
from .multcomp import p_text, s4


def _p_cell(p):
    t = p_text(p)
    return f"P{t}" if t.startswith(("<", ">")) else f"P={t}"


def _fcell(F, d1, d2):
    def df(x):
        return str(int(x)) if float(x).is_integer() else s4(x)
    return f"F ({df(d1)}, {df(d2)}) = {s4(F)}"


def _anova_table(rows_spec):
    """rows_spec: list of (label, SS, DF, MS or None, F text, P text)."""
    out = []
    for label, ss, df, ms, ftxt, ptxt in rows_spec:
        out.append(row_cells(label, [num(ss), num(df), num(ms), ftxt or "", ptxt or ""], ["sig4", "df", "sig4", "text", "text"]))
    return {"title": "ANOVA table", "columns": ["ANOVA table", "SS", "DF", "MS", "F (DFn, DFd)", "P value"], "rows": out}


def _posttest_choice(params, default):
    pt = params.get("posttest", default)
    return None if pt in (None, "none") else pt


def _alpha(params):
    return float(params.get("alpha", 0.05))


def _finish(test_title, rows, extra_tabs, comps, names, values, alpha, method=None):
    tabs = [{"title": test_title, "columns": ["", ""], "rows": rows}] + extra_tabs
    ci = [c for c in comps if c.get("lo") is not None and c.get("hi") is not None and math.isfinite(c["lo"]) and math.isfinite(c["hi"])]
    if ci and method != "dunn":
        # Confidence intervals of the differences, the graph an analysis makes by itself after ANOVA.
        chart = {"kind": "ciDiff", "label": f"Difference ({int(round((1 - alpha) * 100))}% CI)",
                 "rows": [{"label": f"{names[c['i']]} vs. {names[c['j']]}", "diff": float(c["diff"]), "lo": float(c["lo"]), "hi": float(c["hi"])} for c in ci]}
        tabs.append({"title": "CI of differences", "columns": ["Comparison", "Mean diff.", "Lower", "Upper"],
                     "rows": [row_cells(r["label"], [num(r["diff"]), num(r["lo"]), num(r["hi"])], ["sig4", "sig4", "sig4"]) for r in chart["rows"]],
                     "chart": chart})
    values["comparisons"] = [{"i": c["i"], "j": c["j"], "p": num(c["p"])} for c in comps]
    return {"tabs": tabs, "values": values}


# ---------------------------------------------------------------------------


def _bartlett(n, vars_):
    """Bartlett's test from group sizes and variances (corrected statistic, P value)."""
    k = len(n)
    N = n.sum()
    sp = np.sum((n - 1) * vars_) / (N - k)
    stat = ((N - k) * math.log(sp) - np.sum((n - 1) * np.log(vars_))) / (1 + (np.sum(1 / (n - 1)) - 1 / (N - k)) / (3 * (k - 1)))
    return float(stat), float(stats.chi2.sf(stat, k - 1))


def _ordinary(data, params):
    summary = any("summary" in c for c in data["columns"])
    if summary:
        # Means, SDs and N typed into the table: everything below needs only those.
        from .ttest import _summ
        st = [_summ(c) for c in data["columns"]]
        xs = None
    else:
        xs = columns_raw(data, 1)
    names = [c["title"] for c in data["columns"]]
    k = len(data["columns"])
    if k < 2:
        raise ValueError("One-way ANOVA needs at least two data sets.")
    test = params.get("test", "ordinary")  # ordinary | welch | brownForsythe
    alpha = _alpha(params)
    level = 1 - alpha
    if summary:
        n = np.array([t[2] for t in st], dtype=float)
        means = np.array([t[0] for t in st], dtype=float)
        vars_ = np.array([t[1] ** 2 if t[2] > 1 else 0.0 for t in st], dtype=float)
    else:
        n = np.array([len(x) for x in xs], dtype=float)
        means = np.array([np.mean(x) for x in xs])
        vars_ = np.array([np.var(x, ddof=1) if len(x) > 1 else 0.0 for x in xs])
    if np.any(n < 2) and test != "ordinary":
        raise ValueError("Welch and Brown-Forsythe ANOVA need at least two values in every group.")
    N = n.sum()
    gm = float(np.sum(n * means) / N)
    ssb = float(np.sum(n * (means - gm) ** 2))
    ssw = float(np.sum((n - 1) * vars_))
    dfb, dfw = k - 1, int(N - k)
    if dfw < 1:
        raise ValueError("Not enough values: one-way ANOVA needs more values than groups.")
    msb, msw = ssb / dfb, ssw / dfw
    if msw == 0:
        raise ValueError("No variation within the groups, so ANOVA is not possible.")
    F = msb / msw
    p = float(stats.f.sf(F, dfb, dfw))
    r2 = ssb / (ssb + ssw)

    rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Data sets analyzed", ", ".join(names), fmt="text"),
        row("Distribution assumption", "Normal (Gaussian)", fmt="text"),
    ]
    if test == "ordinary":
        rows += [
            row("ANOVA summary", section=True),
            row("F", num(F), fmt="sig4"),
            row("P value", num(p), fmt="p"),
            row("P value summary", p_summary(p), fmt="text"),
            row(f"Significant diff. among means (P < {alpha:g})?", "Yes" if p < alpha else "No", fmt="text"),
            row("R squared", num(r2), fmt="sig4"),
            row("Effect size", section=True),
            row("Eta squared (η²)", num(r2), fmt="sig4"),
            row("Omega squared (ω²)", num(max(0.0, (ssb - dfb * msw) / (ssb + ssw + msw))), fmt="sig4"),
            row("Cohen's f", num(math.sqrt(r2 / (1 - r2)) if r2 < 1 else None), fmt="sig4"),
        ]
        main_p, main_F, main_df = p, F, (dfb, dfw)
    else:
        if test == "welch":
            w = n / vars_
            W = w.sum()
            mw = np.sum(w * means) / W
            lam = np.sum((1 - w / W) ** 2 / (n - 1))
            Fw = (np.sum(w * (means - mw) ** 2) / (k - 1)) / (1 + 2 * (k - 2) / (k * k - 1) * lam)
            df2 = (k * k - 1) / (3 * lam)
            label = "Welch ANOVA test"
        else:
            c = 1 - n / N
            Fw = ssb / np.sum(c * vars_)
            df2 = np.sum(c * vars_) ** 2 / np.sum((c * vars_) ** 2 / (n - 1))
            label = "Brown-Forsythe ANOVA test"
        pw = float(stats.f.sf(Fw, k - 1, df2))
        rows += [
            row(label, section=True),
            row("F* (DFn, DFd)", f"{s4(float(Fw))} ({k - 1}, {s4(float(df2))})", fmt="text"),
            row("P value", num(pw), fmt="p"),
            row("P value summary", p_summary(pw), fmt="text"),
            row(f"Significant diff. among means (P < {alpha:g})?", "Yes" if pw < alpha else "No", fmt="text"),
        ]
        main_p, main_F, main_df = pw, float(Fw), (k - 1, float(df2))

    # Are the SDs equal?
    if np.all(n >= 2) and k >= 2:
        try:
            if xs is None:
                raise ValueError("needs raw values")
            bf = stats.levene(*xs, center="median")
            rows += [
                row("Brown-Forsythe test", section=True),
                row("F (DFn, DFd)", f"{s4(float(bf.statistic))} ({dfb}, {dfw})", fmt="text"),
                row("P value", num(bf.pvalue), fmt="p"),
                row("P value summary", p_summary(bf.pvalue), fmt="text"),
                row("Are SDs significantly different (P < 0.05)?", "Yes" if bf.pvalue < 0.05 else "No", fmt="text"),
            ]
        except Exception:
            pass
        if np.all(vars_ > 0):
            bstat, bp = _bartlett(n, vars_)
            rows += [
                row("Bartlett's test", section=True),
                row("Bartlett's statistic (corrected)", num(bstat), fmt="sig4"),
                row("P value", num(bp), fmt="p"),
                row("P value summary", p_summary(bp), fmt="text"),
                row("Are SDs significantly different (P < 0.05)?", "Yes" if bp < 0.05 else "No", fmt="text"),
            ]
    rows += [
        row("Data summary", section=True),
        row("Number of treatments (columns)", k, fmt="int"),
        row("Number of values (total)", int(N), fmt="int"),
    ]
    if summary:
        rows.append(row("Data entered as", "Mean, SD (or SEM or %CV) and N", fmt="text"))
    table = _anova_table([
        ("Treatment (between columns)", ssb, dfb, msb, _fcell(F, dfb, dfw), _p_cell(p)),
        ("Residual (within columns)", ssw, dfw, msw, None, None),
        ("Total", ssb + ssw, dfb + dfw, None, None, None),
    ])

    # Multiple comparisons
    default = "tukey" if test == "ordinary" else "gamesHowell"
    method = _posttest_choice(params, default)
    mode = params.get("compare", "all")
    control = int(params.get("control", 0))
    comps = []
    extra = [table]
    if method and k >= 2:
        if test != "ordinary":
            method = "gamesHowell" if mode == "all" else "sidak"
        if method == "dunnett":
            mode = "control"
        if method == "tukey" and mode == "control":
            method = "dunnett"
        base = []
        for i, j in multcomp.pairs(k, mode, control):
            if test == "ordinary":
                se = math.sqrt(msw * (1 / n[i] + 1 / n[j]))
                df = dfw
            else:
                a, b = vars_[i] / n[i], vars_[j] / n[j]
                se = math.sqrt(a + b)
                df = (a + b) ** 2 / (a * a / (n[i] - 1) + b * b / (n[j] - 1))
            base.append({"i": i, "j": j, "m1": means[i], "m2": means[j], "diff": means[i] - means[j], "se": se,
                         "df": df, "n1": int(n[i]), "n2": int(n[j])})
        corr = None
        if method == "dunnett":
            others = [j for i, j in multcomp.pairs(k, "control", control)]
            n0 = n[control]
            m = len(others)
            corr = np.ones((m, m))
            for a_, ia in enumerate(others):
                for b_, ib in enumerate(others):
                    if a_ != b_:
                        corr[a_, b_] = 1 / math.sqrt((1 + n0 / n[ia]) * (1 + n0 / n[ib]))
        comps = multcomp.compare(base, method, k, alpha, level, corr)
        extra = multcomp.tables(comps, names, method, alpha, level) + [table]
        if mode == "all" and len(comps) > 0:
            order = list(np.argsort(-means))
            cld = multcomp.compact_letters(k, comps, alpha, [int(o) for o in order])
            extra[0]["rows"].append(row("Compact letter display", section=True))
            for g in order:
                extra[0]["rows"].append(row_cells(names[g], [cld[int(g)]], ["text"]))
    values = {"p": num(main_p), "F": num(main_F), "dfn": main_df[0], "dfd": num(main_df[1]), "r2": num(r2),
              "ssb": ssb, "ssw": ssw, "msw": msw, "means": [num(m) for m in means]}
    title = {"ordinary": "ANOVA", "welch": "Welch ANOVA", "brownForsythe": "Brown-Forsythe ANOVA"}[test]
    return _finish(title, rows, extra, comps, names, values, alpha)


# ---------------------------------------------------------------------------


def _gg_epsilon(mat):
    n, k = mat.shape
    S = np.cov(mat, rowvar=False)
    C = np.eye(k) - np.ones((k, k)) / k
    D = C @ S @ C
    denom = (k - 1) * np.sum(D * D)
    return float(np.trace(D) ** 2 / denom) if denom > 0 else 1.0


def _hf_epsilon(gg, n, k):
    """Huynh-Feldt epsilon from the Geisser-Greenhouse one (one group of n subjects, k levels)."""
    p = k - 1
    den = p * (n - 1 - p * gg)
    if den <= 0:
        return 1.0
    return float(min(1.0, (n * p * gg - 2) / den))


def mauchly(mat):
    """Mauchly's test of sphericity: W, chi-square, df and P (None when it cannot be computed)."""
    n, k = mat.shape
    p = k - 1
    if p < 2 or n - 1 < p:
        return None
    # Orthonormal contrasts (Helmert), then the covariance of the transformed values.
    H = np.zeros((k, p))
    for j in range(1, k):
        H[:j, j - 1] = 1.0
        H[j, j - 1] = -j
        H[:, j - 1] /= np.linalg.norm(H[:, j - 1])
    S = np.cov(mat @ H, rowvar=False)
    tr = np.trace(S)
    if tr <= 0:
        return None
    W = float(np.linalg.det(S) / (tr / p) ** p)
    W = min(max(W, 1e-300), 1.0)
    f = 1 - (2 * p * p + p + 2) / (6 * p * (n - 1))
    chi = float(-(n - 1) * f * math.log(W))
    df = p * (p + 1) // 2 - 1
    # Second-order correction of the P value, as R's mauchly.test does.
    w2 = (p + 2) * (p - 1) * (p - 2) * (2 * p ** 3 + 6 * p ** 2 + 3 * k + 2) / (288 * ((n - 1) * p * f) ** 2)
    p1 = float(stats.chi2.sf(chi, df))
    pv = p1 + w2 * (float(stats.chi2.sf(chi, df + 4)) - p1)
    return {"W": W, "chi2": chi, "df": df, "p": min(1.0, max(0.0, pv))}


def _repeated(data, params):
    mat, _, dropped = matched_rows(data)
    names = [c["title"] for c in data["columns"]]
    n, k = mat.shape
    if k < 2:
        raise ValueError("Repeated measures ANOVA needs at least two data sets.")
    if n < 2:
        raise ValueError("Repeated measures ANOVA needs at least two complete rows.")
    alpha = _alpha(params)
    level = 1 - alpha
    sphericity = bool(params.get("sphericity", False))
    gm = mat.mean()
    colm, rowm = mat.mean(axis=0), mat.mean(axis=1)
    sst = float(np.sum((mat - gm) ** 2))
    sstr = float(n * np.sum((colm - gm) ** 2))
    sssub = float(k * np.sum((rowm - gm) ** 2))
    ssres = sst - sstr - sssub
    dft, dfs, dfr = k - 1, n - 1, (k - 1) * (n - 1)
    mst, mss, msr = sstr / dft, sssub / dfs, ssres / dfr
    if msr <= 0:
        raise ValueError("No residual variation, so repeated measures ANOVA is not possible.")
    F = mst / msr
    gg = _gg_epsilon(mat) if k > 2 else 1.0
    gg = min(1.0, max(1 / (k - 1), gg))
    hf = _hf_epsilon(gg, n, k) if k > 2 else 1.0
    correction = params.get("correction", "gg")  # gg | hf (when sphericity is not assumed)
    eps = hf if correction == "hf" else gg
    d1, d2 = (dft, dfr) if sphericity else (dft * eps, dfr * eps)
    mt = mauchly(mat)
    p = float(stats.f.sf(F, d1, d2))
    Fm = mss / msr
    pm = float(stats.f.sf(Fm, dfs, dfr))
    r2 = sstr / (sstr + ssres)
    r2m = sssub / sst
    rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Distribution assumption", "Normal (Gaussian)", fmt="text"),
        row("Repeated measures ANOVA summary", section=True),
        row("Assume sphericity?", "Yes" if sphericity else "No", fmt="text"),
        row("F", num(F), fmt="sig4"),
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row(f"Statistically significant (P < {alpha:g})?", "Yes" if p < alpha else "No", fmt="text"),
        row("Correction", "None (sphericity assumed)" if sphericity else ("Huynh-Feldt" if correction == "hf" else "Geisser-Greenhouse"), fmt="text"),
        row("Geisser-Greenhouse's epsilon", num(gg), fmt="sig4"),
        row("Huynh-Feldt's epsilon", num(hf), fmt="sig4"),
        row("R squared", num(r2), fmt="sig4"),
        row("Partial eta squared", num(sstr / (sstr + ssres)), fmt="sig4"),
        row("Generalized eta squared", num(sstr / (sstr + sssub + ssres)), fmt="sig4"),
    ]
    if mt:
        rows += [
            row("Mauchly's test of sphericity", section=True),
            row("Mauchly's W", num(mt["W"]), fmt="sig4"),
            row("Chi-square, df", {"chi": num(mt["chi2"]), "df": mt["df"]}, fmt="chidf"),
            row("P value", num(mt["p"]), fmt="p"),
            row("Is sphericity violated (P < 0.05)?", "Yes" if mt["p"] < 0.05 else "No", fmt="text"),
        ]
    rows += [
        row("Was the matching effective?", section=True),
        row("F", num(Fm), fmt="sig4"),
        row("P value", num(pm), fmt="p"),
        row("P value summary", p_summary(pm), fmt="text"),
        row("Is there significant matching (P < 0.05)?", "Yes" if pm < 0.05 else "No", fmt="text"),
        row("R squared", num(r2m), fmt="sig4"),
        row("Data summary", section=True),
        row("Number of treatments (columns)", k, fmt="int"),
        row("Number of subjects (rows)", n, fmt="int"),
        row("Rows skipped (a value missing)", dropped, fmt="int"),
    ]
    table = _anova_table([
        ("Treatment (between columns)", sstr, dft, mst, _fcell(F, d1, d2), _p_cell(p)),
        ("Individual (between rows)", sssub, dfs, mss, _fcell(Fm, dfs, dfr), _p_cell(pm)),
        ("Residual (random)", ssres, dfr, msr, None, None),
        ("Total", sst, n * k - 1, None, None, None),
    ])
    method = _posttest_choice(params, "tukey")
    mode = params.get("compare", "all")
    control = int(params.get("control", 0))
    comps = []
    extra = [table]
    if method:
        if method == "gamesHowell":
            method = "tukey"
        if method == "dunnett":
            mode = "control"
        if method == "tukey" and mode == "control":
            method = "dunnett"
        base = []
        for i, j in multcomp.pairs(k, mode, control):
            if sphericity:
                se, df = math.sqrt(2 * msr / n), dfr
            else:
                d = mat[:, i] - mat[:, j]
                se, df = float(np.std(d, ddof=1) / math.sqrt(n)), n - 1
            if se == 0:
                se = 1e-300
            base.append({"i": i, "j": j, "m1": colm[i], "m2": colm[j], "diff": colm[i] - colm[j], "se": se, "df": df,
                         "n1": n, "n2": n})
        comps = multcomp.compare(base, method, k, alpha, level)
        extra = multcomp.tables(comps, names, method, alpha, level) + [table]
    values = {"p": num(p), "F": num(F), "epsilon": num(eps), "ggEpsilon": num(gg), "hfEpsilon": num(hf),
              "mauchlyW": num(mt["W"]) if mt else None, "mauchlyP": num(mt["p"]) if mt else None, "r2": num(r2), "pMatching": num(pm), "FMatching": num(Fm),
              "r2Matching": num(r2m), "ssTreatment": sstr, "ssSubjects": sssub, "ssResidual": ssres}
    return _finish("Repeated measures ANOVA", rows, extra, comps, names, values, alpha)


# ---------------------------------------------------------------------------


def _kruskal(data, params):
    xs = columns_raw(data, 1)
    names = [c["title"] for c in data["columns"]]
    k = len(xs)
    if k < 2:
        raise ValueError("The Kruskal-Wallis test needs at least two data sets.")
    alpha = _alpha(params)
    allv = np.concatenate(xs)
    N = len(allv)
    r = midranks(allv)
    sizes = [len(x) for x in xs]
    idx = np.cumsum([0] + sizes)
    rsum = np.array([r[idx[i]:idx[i + 1]].sum() for i in range(k)])
    mrank = rsum / np.array(sizes)
    T = tie_sum(allv)
    H = 12 / (N * (N + 1)) * np.sum(rsum ** 2 / np.array(sizes)) - 3 * (N + 1)
    corr = 1 - T / (N ** 3 - N) if N > 1 else 1
    H = H / corr if corr > 0 else 0.0
    p = exact.kruskal_wallis_p(xs) if params.get("pMethod", "auto") != "approx" else None
    exact_used = p is not None
    if p is None:
        p = float(stats.chi2.sf(H, k - 1))
    rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Distribution assumption", "No assumption", fmt="text"),
        row("Kruskal-Wallis test", section=True),
        row("P value", num(p), fmt="p"),
        row("Exact or approximate P value?", "Exact" if exact_used else "Approximate", fmt="text"),
        row("P value summary", p_summary(p), fmt="text"),
        row(f"Do the medians vary signif. (P < {alpha:g})?", "Yes" if p < alpha else "No", fmt="text"),
        row("Number of groups", k, fmt="int"),
        row("Kruskal-Wallis statistic", num(H), fmt="sig4"),
        row("Data summary", section=True),
        row("Number of treatments (columns)", k, fmt="int"),
        row("Number of values (total)", N, fmt="int"),
    ]
    method = _posttest_choice(params, "dunn")
    comps, extra = [], []
    if method:
        mode = params.get("compare", "all")
        control = int(params.get("control", 0))
        base = []
        v = N * (N + 1) / 12 - T / (12 * (N - 1)) if N > 1 else 0
        for i, j in multcomp.pairs(k, mode, control):
            se = math.sqrt(v * (1 / sizes[i] + 1 / sizes[j]))
            base.append({"i": i, "j": j, "m1": mrank[i], "m2": mrank[j], "diff": mrank[i] - mrank[j], "se": se,
                         "n1": sizes[i], "n2": sizes[j]})
        comps = multcomp.compare(base, "dunn", k, alpha)
        extra = multcomp.tables(comps, names, "dunn", alpha, 1 - alpha, kind="rank")
    values = {"p": num(p), "H": num(H), "exact": exact_used, "meanRanks": [num(m) for m in mrank]}
    return _finish("Kruskal-Wallis", rows, extra, comps, names, values, alpha, method="dunn")


def _friedman(data, params):
    mat, _, dropped = matched_rows(data)
    names = [c["title"] for c in data["columns"]]
    n, k = mat.shape
    if k < 2 or n < 2:
        raise ValueError("Friedman's test needs at least two data sets and two complete rows.")
    alpha = _alpha(params)
    # Vectorized over rows, so tables with many subjects stay fast (0.18).
    ranks = stats.rankdata(mat, axis=1)
    R = ranks.sum(axis=0)
    g = (mat[:, :, None] == mat[:, None, :]).sum(axis=2).astype(float)  # size of each value's tie group
    T = float((g ** 2 - 1).sum())
    Q = 12 / (n * k * (k + 1)) * np.sum(R ** 2) - 3 * n * (k + 1)
    corr = 1 - T / (n * (k ** 3 - k))
    Q = Q / corr if corr > 0 else 0.0
    p = exact.friedman_p(mat) if params.get("pMethod", "auto") != "approx" else None
    exact_used = p is not None
    if p is None:
        p = float(stats.chi2.sf(Q, k - 1))
    rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Distribution assumption", "No assumption", fmt="text"),
        row("Friedman test", section=True),
        row("P value", num(p), fmt="p"),
        row("Exact or approximate P value?", "Exact" if exact_used else "Approximate", fmt="text"),
        row("P value summary", p_summary(p), fmt="text"),
        row(f"Are the medians signif. different? (P < {alpha:g})", "Yes" if p < alpha else "No", fmt="text"),
        row("Number of groups", k, fmt="int"),
        row("Friedman statistic", num(Q), fmt="sig4"),
        row("Data summary", section=True),
        row("Number of treatments (columns)", k, fmt="int"),
        row("Number of subjects (rows)", n, fmt="int"),
        row("Rows skipped (a value missing)", dropped, fmt="int"),
    ]
    method = _posttest_choice(params, "dunn")
    comps, extra = [], []
    if method:
        mode = params.get("compare", "all")
        control = int(params.get("control", 0))
        se = math.sqrt(n * k * (k + 1) / 6)
        base = [{"i": i, "j": j, "m1": R[i], "m2": R[j], "diff": R[i] - R[j], "se": se, "n1": n, "n2": n}
                for i, j in multcomp.pairs(k, mode, control)]
        comps = multcomp.compare(base, "dunn", k, alpha)
        extra = multcomp.tables(comps, names, "dunn", alpha, 1 - alpha, kind="ranksum")
    values = {"p": num(p), "Q": num(Q), "exact": exact_used, "rankSums": [num(x) for x in R]}
    return _finish("Friedman", rows, extra, comps, names, values, alpha, method="dunn")


def run(data, params):
    test = params.get("test", "ordinary")
    if test in ("ordinary", "welch", "brownForsythe"):
        return _ordinary(data, params)
    if test == "mixed":
        from .mixed import one_way
        return one_way(data, params)
    if test == "rm":
        return _repeated(data, params)
    if test == "kruskal":
        return _kruskal(data, params)
    if test == "friedman":
        return _friedman(data, params)
    raise ValueError(f"Unknown ANOVA test: {test}")
