"""0.22: McNemar's test and measures of association for contingency tables, the Scheirer-Ray-Hare
test (a rank-based two-way ANOVA), Schild analysis of antagonist dose ratios, and the operational
model of agonism."""
import math

import numpy as np
from scipy import optimize, stats

from ._util import clean, num, p_summary, row, row_cells, yes_no
from .twoway import Grouped, _ordinary_fit


# ---------------------------------------------------------------- contingency helpers

def association(t):
    """Phi (2x2, signed), Cramér's V and the contingency coefficient from the uncorrected chi-square."""
    t = np.asarray(t, dtype=float)
    N = t.sum()
    exp = np.outer(t.sum(axis=1), t.sum(axis=0)) / N
    if np.any(exp == 0):
        return None
    chi = float(((t - exp) ** 2 / exp).sum())
    k = min(t.shape) - 1
    out = {"cramerV": math.sqrt(chi / (N * k)) if k > 0 else None, "contingencyC": math.sqrt(chi / (chi + N))}
    if t.shape == (2, 2):
        a, b, c, d = t.ravel()
        den = math.sqrt((a + b) * (c + d) * (a + c) * (b + d))
        out["phi"] = (a * d - b * c) / den if den > 0 else None
    return out


def mcnemar(t, level=0.95):
    """McNemar's test for a 2x2 table of paired results: rows = first result (+, -), columns = second result.
    Only the discordant pairs (b and c) carry information."""
    t = np.asarray(t, dtype=float)
    if t.shape != (2, 2):
        raise ValueError("McNemar's test needs a 2 × 2 table: rows are the first result, columns the second, for the same subjects.")
    b, c = float(t[0, 1]), float(t[1, 0])
    n = b + c
    out = {"b": b, "c": c, "discordant": n}
    if n == 0:
        out.update(chi2=None, chi2cc=None, p=1.0, pChi=None, pExact=1.0, ratio=None, lo=None, hi=None)
        return out
    chi = (b - c) ** 2 / n
    chicc = (max(0.0, abs(b - c) - 1)) ** 2 / n
    p_exact = float(min(1.0, 2 * stats.binom.cdf(min(b, c), int(n), 0.5)))
    z = stats.norm.ppf(1 - (1 - level) / 2)
    ratio = b / c if c > 0 else None
    lo = hi = None
    if b > 0 and c > 0:
        se = math.sqrt(1 / b + 1 / c)
        lo, hi = math.exp(math.log(b / c) - z * se), math.exp(math.log(b / c) + z * se)
    N = t.sum()
    diff = (b - c) / N
    se_d = math.sqrt(max(0.0, (b + c) - (b - c) ** 2 / N)) / N
    out.update(chi2=chi, chi2cc=chicc, pChi=float(stats.chi2.sf(chicc, 1)), pExact=p_exact,
               p=p_exact if n < 25 else float(stats.chi2.sf(chicc, 1)), ratio=ratio, lo=lo, hi=hi,
               diff=diff, diffLo=diff - z * se_d, diffHi=diff + z * se_d)
    return out


# ---------------------------------------------------------------- Scheirer-Ray-Hare

def run_srh(data, params):
    """Scheirer-Ray-Hare test: two-way ANOVA sums of squares computed on ranks, each divided by the
    variance of all ranks, N(N+1)/12, and compared with chi-square."""
    g = Grouped(data)
    if g.summary:
        raise ValueError("The Scheirer-Ray-Hare test needs the raw values, not means and SDs.")
    if g.R < 2 or g.C < 2:
        raise ValueError("The Scheirer-Ray-Hare test needs at least two rows and two data sets.")
    alpha = float(params.get("alpha", 0.05))
    vals = [[np.array([v for _, v in g.cells[r][c]], dtype=float) for c in range(g.C)] for r in range(g.R)]
    if any(len(vals[r][c]) == 0 for r in range(g.R) for c in range(g.C)):
        raise ValueError("Every row and data set needs at least one value (a cell is empty).")
    flat = [(r, c, i) for r in range(g.R) for c in range(g.C) for i in range(len(vals[r][c]))]
    ranks = stats.rankdata([vals[r][c][i] for r, c, i in flat])
    N = len(ranks)
    cells = [[[] for _ in range(g.C)] for _ in range(g.R)]
    for (r, c, _), k in zip(flat, ranks):
        cells[r][c].append(float(k))
    n = np.array([[len(cells[r][c]) for c in range(g.C)] for r in range(g.R)], dtype=float)
    m = np.array([[np.mean(cells[r][c]) for c in range(g.C)] for r in range(g.R)])
    ss = np.array([[float(((np.array(cells[r][c]) - m[r, c]) ** 2).sum()) for c in range(g.C)] for r in range(g.R)])
    fit = _ordinary_fit(n, m, ss, True)
    ms_total = N * (N + 1) / 12.0
    names = {"inter": "Interaction", "row": "Row factor", "col": "Column factor"}
    rows, values = [], {}
    for key in ("inter", "row", "col"):
        sst, df = fit["terms"][key]
        H = sst / ms_total
        p = float(stats.chi2.sf(H, df))
        rows.append(row_cells(names[key], [num(sst), int(df), num(H), num(p), p_summary(p), yes_no(p < alpha)], ["sig4", "int", "sig4", "p", "text", "text"]))
        values[key] = {"H": num(H), "df": int(df), "p": num(p)}
    balanced = bool(np.all(n == n.flat[0]))
    method = [
        row("Method", "Ranks of all values, two-way ANOVA sums of squares on the ranks, each divided by N(N+1)/12", fmt="text"),
        row("Total values (N)", N, fmt="int"),
        row("Balanced design (same N in every cell)?", yes_no(balanced), fmt="text"),
        row("Note", "The test has low power for the interaction. With unequal cell sizes the sums of squares are type III, so treat P values near alpha with care.", fmt="text"),
        row("Reference", "Scheirer, Ray and Hare (1976), Biometrics", fmt="text"),
    ]
    return {"tabs": [{"title": "Scheirer-Ray-Hare", "columns": ["Source of variation", "SS (ranks)", "df", "H", "P value", "Summary", "Significant?"], "rows": rows},
                     {"title": "Method", "columns": ["", ""], "rows": method}], "values": values}


# ---------------------------------------------------------------- Schild analysis

def _hill(x, bottom, top, logec50, h):
    return bottom + (top - bottom) / (1 + 10 ** ((logec50 - x) * h))


def _concs_from(params, titles):
    raw = str(params.get("concs", "") or "").replace(";", ",").strip()
    if raw:
        vals = [float(v) for v in raw.split(",") if v.strip()]
    else:
        vals = []
        for t in titles:
            s = t.lower().replace("µ", "u").replace("μ", "u")
            if any(w in s for w in ("control", "none", "vehicle", "no antagonist")):
                vals.append(0.0)
                continue
            import re
            mm = re.search(r"([-+]?\d*\.?\d+(?:e[-+]?\d+)?)\s*(pm|nm|um|mm|m)?\b", s)
            if not mm:
                raise ValueError(f"Could not read an antagonist concentration from the data set title '{t}'. Enter the concentrations in the parameters.")
            v = float(mm.group(1))
            unit = mm.group(2) or str(params.get("unit", "m")).lower()
            v *= {"pm": 1e-12, "nm": 1e-9, "um": 1e-6, "mm": 1e-3, "m": 1.0}.get(unit, 1.0)
            vals.append(v)
    if len(vals) != len(titles):
        raise ValueError(f"Enter one antagonist concentration per data set ({len(titles)}), with 0 for the curve without antagonist.")
    return vals


def run_schild(data, params):
    """Fit a 4-parameter logistic curve (X = log agonist) to each data set, share the bottom, top and slope,
    take dose ratios against the curve without antagonist and regress log(DR - 1) on log[antagonist]."""
    x = np.asarray([np.nan if v is None else v for v in data.get("x", [])], dtype=float)
    cols = data.get("columns") or []
    if len(cols) < 3:
        raise ValueError("Schild analysis needs a curve without antagonist and at least two curves with antagonist.")
    level = float(params.get("ciLevel", 0.95))
    titles = [c["title"] for c in cols]
    concs = _concs_from(params, titles)
    if sum(1 for v in concs if v == 0) != 1:
        raise ValueError("Exactly one data set must be the curve without antagonist (concentration 0).")
    xs, ys, idx = [], [], []
    for k, c in enumerate(cols):
        for sub in c.get("reps") or []:
            for i, v in enumerate(sub):
                if v is not None and i < len(x) and np.isfinite(x[i]) and np.isfinite(v):
                    xs.append(x[i]); ys.append(float(v)); idx.append(k)
    xs, ys, idx = np.array(xs), np.array(ys), np.array(idx)
    K = len(cols)
    if np.any(np.bincount(idx, minlength=K) < 4):
        raise ValueError("Each curve needs at least four points.")
    # Shared bottom, top and Hill slope; one logEC50 per curve.
    def f(p):
        bottom, top, h = p[0], p[1], p[2]
        return _hill(xs, bottom, top, p[3 + idx], h) - ys
    p0 = [float(ys.min()), float(ys.max()), 1.0] + [float(np.median(xs[idx == k])) for k in range(K)]
    sol = optimize.least_squares(f, p0, method="lm", max_nfev=20000)
    if not sol.success:
        raise ValueError("The curves could not be fitted together.")
    J = sol.jac
    dof = max(1, len(ys) - len(p0))
    s2 = float((sol.fun ** 2).sum()) / dof
    try:
        cov = np.linalg.inv(J.T @ J) * s2
    except np.linalg.LinAlgError:
        cov = np.full((len(p0), len(p0)), np.nan)
    logec = sol.x[3:]
    k0 = concs.index(0.0)
    rows = [row("Shared curve", section=True),
            row_cells("Bottom", [num(sol.x[0]), None, None, None], ["sig4", "text", "text", "text"]),
            row_cells("Top", [num(sol.x[1]), None, None, None], ["sig4", "text", "text", "text"]),
            row_cells("Hill slope", [num(sol.x[2]), None, None, None], ["sig4", "text", "text", "text"]),
            row("Each curve", section=True)]
    pts_x, pts_y, dr = [], [], []
    for k in range(K):
        ratio = 10 ** (logec[k] - logec[k0])
        dr.append(ratio)
        rows.append(row_cells(f"{titles[k]} (antagonist {concs[k]:g})", [num(logec[k]), num(math.sqrt(cov[3 + k, 3 + k])) if np.isfinite(cov[3 + k, 3 + k]) else None, num(ratio), num(math.log10(ratio - 1)) if ratio > 1 and concs[k] > 0 else None],
                              ["sig4", "sig4", "sig4", "sig4"]))
        if concs[k] > 0 and ratio > 1:
            pts_x.append(math.log10(concs[k])); pts_y.append(math.log10(ratio - 1))
    if len(pts_x) < 2:
        raise ValueError("At least two curves with antagonist must be shifted to the right (dose ratio above 1).")
    lr = stats.linregress(pts_x, pts_y)
    tq = stats.t.ppf(1 - (1 - level) / 2, max(1, len(pts_x) - 2))
    pA2 = -lr.intercept / lr.slope if lr.slope else None
    # pA2 with the slope fixed to 1 (competitive antagonism): pKB = mean(log(DR-1) - log[B]).
    pkb = float(np.mean(np.array(pts_y) - np.array(pts_x)))
    pct = f"{level * 100:g}%"
    srows = [row("Schild regression", section=True),
             row("Slope", num(lr.slope), {"low": num(lr.slope - tq * lr.stderr), "high": num(lr.slope + tq * lr.stderr)} if len(pts_x) > 2 else None, fmt="sig4"),
             row("pA2 (X intercept, as a positive number)", num(-pA2) if pA2 is not None else None, None, fmt="sig4"),
             row("pKB with the slope fixed to 1", num(pkb), None, fmt="sig4"),
             row("R squared", num(lr.rvalue ** 2), None, fmt="sig4"),
             row("Is the slope consistent with 1?", (yes_no(abs(lr.slope - 1) <= tq * lr.stderr) if len(pts_x) > 2 else "Needs three or more antagonist concentrations"), None, fmt="text"),
             row("Points in the regression", len(pts_x), None, fmt="int")]
    for r in srows:
        if r.get("fmt") == "sig4":
            del r["fmt"]
            r["fmts"] = ["sig4", "ci"]
    xr = [min(pts_x) - 0.5, max(pts_x) + 0.5]
    chart = {"kind": "curves", "points": [{"title": "log(DR − 1)", "x": [num(v) for v in pts_x], "y": [num(v) for v in pts_y]}],
             "curves": [{"title": "Schild line", "x": [num(v) for v in xr], "y": [num(lr.intercept + lr.slope * v) for v in xr]}],
             "yLabel": "log(dose ratio − 1)"}
    values = {"pA2": num(-pA2) if pA2 is not None else None, "slope": num(lr.slope), "pKB": num(pkb), "doseRatios": [num(v) for v in dr]}
    return {"tabs": [{"title": "Schild", "columns": ["", "Value", f"{pct} CI"], "rows": srows},
                     {"title": "Curves", "columns": ["", "LogEC50", "Std. Error", "Dose ratio", "log(DR − 1)"], "rows": rows},
                     {"title": "Schild plot", "columns": ["", ""], "rows": [], "chart": chart, "xTitle": "log[antagonist]"}],
            "values": values}
