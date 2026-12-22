"""Contingency tables: chi-square, Fisher's exact test, chi-square for trend, and effect sizes.

Methods follow the recommendations of Fagerland, Lydersen and Laake (2015):
relative risk by the Koopman asymptotic score interval, odds ratio by the Baptista-Pike
mid-P interval, the difference between proportions by Newcombe's hybrid score interval with
continuity correction, and proportions (sensitivity, specificity...) by the Wilson score interval.
"""
import math

import numpy as np
from scipy import optimize, stats
from scipy.special import gammaln

from ._util import num, p_summary, row, row_cells
from .stage22 import association, mcnemar


def table_from(data):
    """Counts as an R x C matrix of ints, with row and column titles. Blank cells count as 0;
    rows and columns that are entirely blank are left out."""
    cols = data["columns"]
    titles = data.get("rowTitles") or []
    if len(cols) < 2:
        raise ValueError("A contingency table needs at least two columns (outcomes).")
    nrows = max((len(c["reps"][0]) for c in cols), default=0)
    mat, labels = [], []
    for r in range(nrows):
        vals = [c["reps"][0][r] if r < len(c["reps"][0]) else None for c in cols]
        if all(v is None for v in vals):
            continue
        out = []
        for v in vals:
            v = 0 if v is None else float(v)
            if v < 0 or v != math.floor(v):
                raise ValueError("A contingency table holds counts: whole numbers of 0 or more. Enter percentages or means in a column or grouped table instead.")
            out.append(int(v))
        mat.append(out)
        labels.append(titles[r] if r < len(titles) and titles[r] else f"Row {r + 1}")
    if len(mat) < 2:
        raise ValueError("A contingency table needs at least two rows (groups).")
    m = np.array(mat, dtype=float)
    keep = m.sum(axis=0) > 0
    if keep.sum() < 2:
        raise ValueError("At least two columns must hold counts.")
    ctitles = [c["title"] for c, k in zip(cols, keep) if k]
    return m[:, keep], labels, ctitles


# ---------- intervals ----------

def wilson(x, n, z):
    if n == 0:
        return None, None
    p = x / n
    c = z * z
    mid = (p + c / (2 * n)) / (1 + c / n)
    half = z * math.sqrt(p * (1 - p) / n + c / (4 * n * n)) / (1 + c / n)
    return max(0.0, mid - half), min(1.0, mid + half)


def wilson_cc(x, n, z):
    p = x / n
    lo = (2 * n * p + z * z - 1 - z * math.sqrt(max(0.0, z * z - 2 - 1 / n + 4 * p * (n * (1 - p) + 1)))) / (2 * (n + z * z))
    hi = (2 * n * p + z * z + 1 + z * math.sqrt(max(0.0, z * z + 2 - 1 / n + 4 * p * (n * (1 - p) - 1)))) / (2 * (n + z * z))
    return (0.0 if p == 0 else max(0.0, lo)), (1.0 if p == 1 else min(1.0, hi))


def newcombe_cc(x1, n1, x2, n2, z):
    p1, p2 = x1 / n1, x2 / n2
    l1, u1 = wilson_cc(x1, n1, z)
    l2, u2 = wilson_cc(x2, n2, z)
    d = p1 - p2
    return d, d - math.sqrt((p1 - l1) ** 2 + (u2 - p2) ** 2), d + math.sqrt((u1 - p1) ** 2 + (p2 - l2) ** 2)


def koopman(x1, n1, x2, n2, z):
    """Koopman asymptotic score interval for the relative risk (x1/n1)/(x2/n2)."""
    N = n1 + n2

    def u(th):
        a = N * th
        b = -(th * (n1 + x2) + x1 + n2)
        c = x1 + x2
        p2 = (-b - math.sqrt(max(0.0, b * b - 4 * a * c))) / (2 * a)
        p1 = th * p2
        if p1 <= 0 or p1 >= 1 or p2 <= 0 or p2 >= 1:
            return float("inf")
        return (x1 - n1 * p1) ** 2 / (n1 * p1 * (1 - p1)) * (1 + n1 * (th - p1) / (n2 * (1 - p1))) - z * z

    if x1 == 0 and x2 == 0:
        return None, None
    if x2 == 0:
        rr = float("inf")
    else:
        rr = (x1 / n1) / (x2 / n2)
    lo = hi = None
    try:
        if x1 > 0:
            start = rr if math.isfinite(rr) else 1e6
            lo = optimize.brentq(u, start * 1e-6, start * (1 - 1e-12)) if x2 > 0 else optimize.brentq(u, 1e-9, 1e9)
        else:
            lo = 0.0
        if x2 > 0 and math.isfinite(rr):
            hi = optimize.brentq(u, max(rr, 1e-12) * (1 + 1e-12), max(rr, 1e-6) * 1e6 + 1e3) if x1 > 0 else optimize.brentq(u, 1e-12, 1e9)
    except ValueError:
        pass
    return lo, hi


def _nchg_logc(a, b, c, d):
    n1, n2, m1 = a + b, c + d, a + c
    lo, hi = max(0, m1 - n2), min(n1, m1)
    ks = np.arange(lo, hi + 1)
    logc = gammaln(n1 + 1) - gammaln(ks + 1) - gammaln(n1 - ks + 1) + gammaln(n2 + 1) - gammaln(m1 - ks + 1) - gammaln(n2 - m1 + ks + 1)
    return ks, logc, lo


def baptista_pike_midp(a, b, c, d, level):
    """Baptista-Pike mid-P interval for the odds ratio ad/bc."""
    ks, logc, lo = _nchg_logc(a, b, c, d)
    alpha = 1 - level

    def pval(th):
        lg = logc + ks * math.log(th)
        lg -= lg.max()
        p = np.exp(lg)
        p /= p.sum()
        po = p[a - lo]
        tol = po * 1e-7
        return float(p[p < po - tol].sum() + 0.5 * p[np.abs(p - po) <= tol].sum()) - alpha

    if b * c == 0 or a * d == 0:
        est = float("inf") if b * c == 0 else 0.0
    else:
        est = a * d / (b * c)
    low = high = None
    if a * d > 0:
        ref = est if math.isfinite(est) else 1e3
        try:
            low = optimize.brentq(pval, ref * 1e-7, ref * (1 - 1e-9))
        except ValueError:
            low = None
    else:
        low = 0.0
    if b * c > 0:
        ref = est if est > 0 else 1e-3
        try:
            high = optimize.brentq(pval, ref * (1 + 1e-9), ref * 1e7)
        except ValueError:
            high = None
    return est, low, high


def fisher_two_sided(t, tails):
    a, b = int(t[0, 0]), int(t[0, 1])
    c, d = int(t[1, 0]), int(t[1, 1])
    if tails == 1:
        p_less = stats.fisher_exact([[a, b], [c, d]], alternative="less")[1]
        p_greater = stats.fisher_exact([[a, b], [c, d]], alternative="greater")[1]
        return float(min(p_less, p_greater))
    return float(stats.fisher_exact([[a, b], [c, d]])[1])


def chi_square(t, yates):
    exp = np.outer(t.sum(axis=1), t.sum(axis=0)) / t.sum()
    if np.any(exp == 0):
        raise ValueError("A whole row or column is zero, so chi-square cannot be computed.")
    if yates and t.shape == (2, 2):
        diff = np.maximum(0, np.abs(t - exp) - 0.5)
    else:
        diff = np.abs(t - exp)
    chi = float((diff ** 2 / exp).sum())
    df = (t.shape[0] - 1) * (t.shape[1] - 1)
    return chi, df, exp


def trend(t):
    """Chi-square test for trend (Cochran-Armitage) with row scores 1, 2, 3... Two columns."""
    a, b = t[:, 0], t[:, 1]
    n = a + b
    s = np.arange(1, len(a) + 1, dtype=float)
    N = n.sum()
    pb = a.sum() / N
    T = float((s * (a - n * pb)).sum())
    V = pb * (1 - pb) * ((n * s * s).sum() - (n * s).sum() ** 2 / N)
    chi = T * T / V
    return chi, float(stats.chi2.sf(chi, 1))


def run(data, params):
    t, rlabels, clabels = table_from(data)
    test = params.get("test", "auto")  # auto | fisher | chi2 | chi2yates
    effect = params.get("effect", "rrar")  # rrar | or | sens | none
    tails = int(params.get("tails", 2))
    level = float(params.get("ciLevel", 0.95))
    want_trend = bool(params.get("trend", False))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    is2x2 = t.shape == (2, 2)
    if test == "mcnemar":
        return _run_mcnemar(t, rlabels, clabels, level)
    if test == "auto":
        test = "fisher" if is2x2 else "chi2"
    if test == "fisher" and not is2x2:
        test = "chi2"
    rows = []
    values = {"rows": t.shape[0], "cols": t.shape[1]}
    tabs = []

    # ---------- the test ----------
    rows.append(row("P value and statistical significance", section=True))
    if test == "fisher":
        p = fisher_two_sided(t, tails)
        rows += [row("Test", "Fisher's exact test", fmt="text")]
        values.update(test="fisher", p=num(p))
    else:
        chi, df, _ = chi_square(t, test == "chi2yates")
        p = float(stats.chi2.sf(chi, df))
        if is2x2 and tails == 1:
            p /= 2
        rows += [row("Test", "Chi-square with Yates' continuity correction" if test == "chi2yates" else "Chi-square", fmt="text"),
                 row("Chi-square, df", {"chi": num(chi), "df": df}, fmt="chidf")]
        if is2x2:
            rows.append(row("z", num(math.sqrt(chi)), fmt="sig4"))
        values.update(test=test, p=num(p), chi2=num(chi), df=df)
    rows += [
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row("One- or two-sided", "Two-sided" if tails == 2 else "One-sided", fmt="text"),
        row("Statistically significant (P < 0.05)?", "Yes" if p < 0.05 else "No", fmt="text"),
    ]

    # ---------- strength of association (0.22) ----------
    assoc = association(t)
    if assoc:
        rows.append(row("Strength of association", section=True))
        if is2x2 and assoc.get("phi") is not None:
            rows.append(row("Phi", num(assoc["phi"]), fmt="sig4"))
        rows.append(row("Cramér's V", num(assoc["cramerV"]), fmt="sig4"))
        rows.append(row("Contingency coefficient", num(assoc["contingencyC"]), fmt="sig4"))
        values.update(cramerV=num(assoc["cramerV"]), phi=num(assoc.get("phi")))

    # ---------- trend ----------
    if want_trend and t.shape[1] == 2 and t.shape[0] >= 3:
        tc, tp = trend(t)
        rows += [
            row("Chi-square test for trend", section=True),
            row("Chi-square, df", {"chi": num(tc), "df": 1}, fmt="chidf"),
            row("P value", num(tp), fmt="p"),
            row("P value summary", p_summary(tp), fmt="text"),
        ]
        values.update(trendChi2=num(tc), trendP=num(tp))

    # ---------- effect size (2x2 only) ----------
    if is2x2 and effect != "none":
        a, b, c, d = (float(v) for v in t.ravel())
        lvl = f"{level * 100:g}% CI"
        rows.append(row_cells("Effect size", ["Value", lvl], ["text", "text"]) | {"section": True})
        if effect == "rrar":
            n1, n2 = a + b, c + d
            rr = (a / n1) / (c / n2) if c > 0 else None
            lo, hi = koopman(a, n1, c, n2, z)
            d_, dlo, dhi = newcombe_cc(a, n1, c, n2, z)
            rows += [
                row("Relative Risk", num(rr), {"low": num(lo), "high": num(hi)}, fmt="sig4"),
                row("Reciprocal of relative risk", num(1 / rr) if rr else None,
                    {"low": num(1 / hi) if hi else None, "high": num(1 / lo) if lo else None}, fmt="sig4"),
                row(f"Attributable risk ({rlabels[0]} - {rlabels[1]})", num(d_), {"low": num(dlo), "high": num(dhi)}, fmt="sig4"),
            ]
            nnt_lo = nnt_hi = None
            if dlo > 0 or dhi < 0:
                nnt_lo, nnt_hi = sorted([1 / dhi, 1 / dlo])
            rows.append(row("NNT (reciprocal of attrib. risk)", num(1 / d_) if d_ else None, {"low": num(nnt_lo), "high": num(nnt_hi)}, fmt="sig4"))
            values.update(rr=num(rr), rrLow=num(lo), rrHigh=num(hi), ar=num(d_), arLow=num(dlo), arHigh=num(dhi), nnt=num(1 / d_) if d_ else None)
            methods = [("Relative Risk", "Koopman asymptotic score"), ("Attributable risk", "Newcombe/Wilson with CC")]
        elif effect == "or":
            est, lo, hi = baptista_pike_midp(int(a), int(b), int(c), int(d), level)
            rows += [
                row("Odds ratio", num(est), {"low": num(lo), "high": num(hi)}, fmt="sig4"),
                row("Reciprocal of odds ratio", num(1 / est) if est else None,
                    {"low": num(1 / hi) if hi else None, "high": num(1 / lo) if lo else None}, fmt="sig4"),
            ]
            values.update(oddsRatio=num(est), orLow=num(lo), orHigh=num(hi))
            methods = [("Odds ratio", "Baptista-Pike")]
        else:  # sensitivity and specificity: rows = test result (+, -), columns = disease (yes, no)
            sens = a / (a + c) if a + c else None
            spec = d / (b + d) if b + d else None
            ppv = a / (a + b) if a + b else None
            npv = d / (c + d) if c + d else None
            items = [("Sensitivity", a, a + c, sens), ("Specificity", d, b + d, spec),
                     ("Positive Predictive Value", a, a + b, ppv), ("Negative Predictive Value", d, c + d, npv)]
            for label, x, n, v in items:
                lo, hi = wilson(x, n, z) if n else (None, None)
                rows.append(row(label, num(v), {"low": num(lo), "high": num(hi)}, fmt="sig4"))
            lr = sens / (1 - spec) if sens is not None and spec is not None and spec < 1 else None
            rows.append(row("Likelihood Ratio", num(lr), None, fmt="sig4"))
            values.update(sensitivity=num(sens), specificity=num(spec), ppv=num(ppv), npv=num(npv), likelihoodRatio=num(lr))
            methods = [("Sensitivity, specificity, etc.", "Wilson-Brown")]
        rows.append(row("Methods used to compute CIs", section=True))
        rows += [row(k, v, fmt="text") for k, v in methods]
    for r in rows:
        if r.get("fmt") == "sig4" and len(r["cells"]) == 2 and isinstance(r["cells"][1], dict):
            del r["fmt"]
            r["fmts"] = ["sig4", "ci"]
    tabs.append({"title": "Chi-square" if test.startswith("chi2") else "Fisher's exact test", "columns": ["", ""], "rows": rows})

    # ---------- data summaries ----------
    rt, ct, gt = t.sum(axis=1), t.sum(axis=0), t.sum()
    head = ["", *clabels, "Total"]
    summary = [row_cells(lab, [*map(int, t[i]), int(rt[i])], ["int"] * (len(clabels) + 1)) for i, lab in enumerate(rlabels)]
    summary.append(row_cells("Total", [*map(int, ct), int(gt)], ["int"] * (len(clabels) + 1)))
    summary.append(row("Percentage of row total", section=True))
    summary += [row_cells(lab, [num(100 * t[i, j] / rt[i]) if rt[i] else None for j in range(len(clabels))] + [None], ["pct"] * len(clabels) + ["text"]) for i, lab in enumerate(rlabels)]
    summary.append(row("Percentage of column total", section=True))
    summary += [row_cells(lab, [num(100 * t[i, j] / ct[j]) for j in range(len(clabels))] + [None], ["pct"] * len(clabels) + ["text"]) for i, lab in enumerate(rlabels)]
    summary.append(row("Percentage of grand total", section=True))
    summary += [row_cells(lab, [num(100 * t[i, j] / gt) for j in range(len(clabels))] + [None], ["pct"] * len(clabels) + ["text"]) for i, lab in enumerate(rlabels)]
    tabs.append({"title": "Data analyzed", "columns": head, "rows": summary})
    values["single"] = [{"i": 0, "p": values.get("p")}]
    return {"tabs": tabs, "values": values}


def _run_mcnemar(t, rlabels, clabels, level):
    """McNemar's test for paired yes/no results (0.22)."""
    m = mcnemar(t, level)
    lvl = f"{level * 100:g}% CI"
    rows = [
        row("McNemar's test", section=True),
        row("Discordant pairs", f"{int(m['b'])} ({rlabels[0]} then {clabels[1]}) and {int(m['c'])} ({rlabels[1]} then {clabels[0]})", fmt="text"),
        row("Chi-square (with continuity correction), df", {"chi": num(m.get("chi2cc")), "df": 1}, fmt="chidf"),
        row("P value (chi-square)", num(m.get("pChi")), fmt="p"),
        row("P value (exact binomial)", num(m.get("pExact")), fmt="p"),
        row("P value summary", p_summary(m["p"]), fmt="text"),
        row("P value reported", "Exact (fewer than 25 discordant pairs)" if m["discordant"] < 25 else "Chi-square", fmt="text"),
        row("Statistically significant (P < 0.05)?", "Yes" if m["p"] < 0.05 else "No", fmt="text"),
        row_cells("Effect size", ["Value", lvl], ["text", "text"]) | {"section": True},
        row_cells("Odds ratio of discordant pairs", [num(m.get("ratio")), {"low": num(m.get("lo")), "high": num(m.get("hi"))}], ["sig4", "ci"]),
        row_cells("Difference in proportions", [num(m.get("diff")), {"low": num(m.get("diffLo")), "high": num(m.get("diffHi"))}], ["sig4", "ci"]),
        row("Layout", "Rows: the first result. Columns: the second result, for the same subjects.", fmt="text"),
    ]
    values = {"test": "mcnemar", "p": num(m["p"]), "pExact": num(m.get("pExact")), "chi2": num(m.get("chi2cc")), "ratio": num(m.get("ratio")), "single": [{"i": 0, "p": num(m["p"])}]}
    return {"tabs": [{"title": "McNemar's test", "columns": ["", ""], "rows": rows}], "values": values}
