"""Fraction of total (parts of whole), ROC curves and Bland-Altman method comparison."""
import math

import numpy as np
from scipy import stats

from ._util import clean, columns_raw, num, p_summary, row, row_cells


def hybrid_wilson_brown(x, n, level=0.95):
    """Wilson score interval, with the Poisson-based limit of Brown, Cai and DasGupta (2001)
    for counts within 2 (n <= 50) or 3 (n > 50) of either end."""
    if n <= 0:
        return None, None
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    p = x / n
    c = z * z
    mid = (p + c / (2 * n)) / (1 + c / n)
    half = z * math.sqrt(max(0.0, p * (1 - p) / n + c / (4 * n * n))) / (1 + c / n)
    lo, hi = max(0.0, mid - half), min(1.0, mid + half)
    near = 2 if n <= 50 else 3
    a1 = (1 - level) / 2 * 2  # one-sided tail used by the Poisson limit (0.05 for a 95% interval)
    if 1 <= x <= near:
        lo = float(stats.chi2.ppf(a1, 2 * x)) / (2 * n)
    if 1 <= n - x <= near:
        hi = 1 - float(stats.chi2.ppf(a1, 2 * (n - x))) / (2 * n)
    if x == 0:
        lo = 0.0
    if x == n:
        hi = 1.0
    return lo, hi


# ---------- fraction of total ----------

def run_fraction(data, params):
    """Each value as a fraction or percent of its column total (or of the row total, or grand total)."""
    level = float(params.get("ciLevel", 0.95))
    pct = params.get("as", "percent") == "percent"
    divide = params.get("divide", "column")  # column | row | grand
    cols = data["columns"]
    titles = data.get("rowTitles") or []
    nrows = max((len(c["reps"][0]) for c in cols), default=0)
    mat = np.array([[(c["reps"][0][r] if r < len(c["reps"][0]) and c["reps"][0][r] is not None else np.nan) for c in cols] for r in range(nrows)], float)
    keep = ~np.all(np.isnan(mat), axis=1)
    mat = mat[keep]
    labels = [titles[r] if r < len(titles) and titles[r] else f"Row {r + 1}" for r in range(nrows) if keep[r]]
    if mat.size == 0:
        raise ValueError("Enter the values of each part, one row per part.")
    if np.nanmin(mat) < 0:
        raise ValueError("Parts of a whole cannot be negative.")
    k = 100.0 if pct else 1.0
    unit = "%" if pct else ""
    z = np.nan_to_num(mat)
    if divide == "row":
        denom = z.sum(axis=1, keepdims=True) * np.ones_like(z)
    elif divide == "grand":
        denom = np.full_like(z, z.sum())
    else:
        denom = np.ones_like(z) * z.sum(axis=0, keepdims=True)
    tabs = []
    values = {"fractions": []}
    counts = bool(params.get("ci", True)) and np.allclose(z, np.round(z))
    for j, c in enumerate(cols):
        rws = []
        fr = []
        for i, lab in enumerate(labels):
            v, d = z[i, j], denom[i, j]
            f = v / d if d else None
            fr.append(num(f))
            cells = [num(v), num(f * k) if f is not None else None]
            fm = ["sig4", "sig4"]
            if counts and d:
                lo, hi = hybrid_wilson_brown(int(round(v)), int(round(d)), level)
                cells.append({"low": num(lo * k), "high": num(hi * k)})
                fm.append("ci")
            rws.append(row_cells(lab, cells, fm))
        rws.append(row_cells("Total", [num(z[:, j].sum()), num(100.0 * z[:, j].sum() / denom[0, j] if pct and denom[0, j] else (z[:, j].sum() / denom[0, j] if denom[0, j] else None))], ["sig4", "sig4"]))
        head = ["", "Value", f"Fraction of total{' (' + unit + ')' if unit else ''}"] + ([f"{level * 100:g}% CI"] if counts else [])
        tabs.append({"title": c["title"], "columns": head, "rows": rws})
        values["fractions"].append(fr)
    values["labels"] = labels
    if counts:
        values["note"] = "CI by the hybrid Wilson/Brown method"
    return {"tabs": tabs, "values": values}


# ---------- ROC ----------

def run_roc(data, params):
    level = float(params.get("ciLevel", 0.95))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    higher = params.get("direction", "higher") == "higher"  # patients have higher values
    cols = data["columns"]
    if len(cols) != 2:
        raise ValueError("Choose two columns: controls first, then patients.")
    ctrl, pat = columns_raw(data, 1)
    missing = [sum(1 for v in c["values"] if v is None) for c in cols]
    if not higher:
        ctrl, pat = -ctrl, -pat
    nc, npat = len(ctrl), len(pat)
    # Area = probability a random patient's value exceeds a random control's (ties count half).
    # Counted with sorted arrays rather than an n x n matrix, so large tables stay fast (0.18).
    cs, ps = np.sort(ctrl), np.sort(pat)
    below = np.searchsorted(cs, pat, "left")
    ties_c = np.searchsorted(cs, pat, "right") - below
    psi_row = (below + 0.5 * ties_c) / nc  # for each patient: share of controls below it
    above = npat - np.searchsorted(ps, ctrl, "right")
    ties_p = np.searchsorted(ps, ctrl, "right") - np.searchsorted(ps, ctrl, "left")
    psi_col = (above + 0.5 * ties_p) / npat  # for each control: share of patients above it
    A = float(psi_row.mean())
    # Hanley-McNeil standard error with Q1 and Q2 taken from the data: Q1 = P(two patients both
    # above one control), Q2 = P(one patient above two controls).
    q1 = float((psi_col ** 2).mean())
    q2 = float((psi_row ** 2).mean())
    se = math.sqrt((A * (1 - A) + (npat - 1) * (q1 - A * A) + (nc - 1) * (q2 - A * A)) / (nc * npat))
    zstat = (A - 0.5) / se if se > 0 else float("inf")
    p = float(2 * stats.norm.sf(abs(zstat)))
    lo, hi = max(0.0, A - z * se), min(1.0, A + z * se)
    rows = [
        row("Area under the ROC curve", section=True),
        row("Area", num(A), fmt="sig4"),
        row("Std. Error", num(se), fmt="sig4"),
        row(f"{level * 100:g}% confidence interval", {"low": num(lo), "high": num(hi)}, fmt="ci"),
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row("Data", section=True),
        row(f"Controls ({cols[0]['title']})", nc, fmt="int"),
        row(f"Patients ({cols[1]['title']})", npat, fmt="int"),
        row("Missing Controls", missing[0], fmt="int"),
        row("Missing Patients", missing[1], fmt="int"),
    ]
    allv = np.unique(np.concatenate([ctrl, pat]))
    cuts = (allv[:-1] + allv[1:]) / 2
    tps = npat - np.searchsorted(ps, cuts, "right")
    tns = np.searchsorted(cs, cuts, "right")
    # The best cutoff from every candidate; with very many values, the table lists an evenly spaced
    # subset of cutoffs (the curve and the area always use all of them).
    k_best = int(np.argmax(tps / npat + tns / nc)) if len(cuts) else -1
    show = np.arange(len(cuts))
    if len(cuts) > 1000:
        show = np.unique(np.concatenate([np.linspace(0, len(cuts) - 1, 1000).round().astype(int), [k_best]]))
    trows, curve = [], [{"fpr": 1.0, "tpr": 1.0}]
    for k in (np.arange(len(cuts)) if len(cuts) <= 4000 else np.linspace(0, len(cuts) - 1, 4000).round().astype(int)):
        curve.append({"fpr": 1 - float(tns[k]) / nc, "tpr": float(tps[k]) / npat})
    best = (cuts[k_best] if higher else -cuts[k_best], tps[k_best] / npat, tns[k_best] / nc) if k_best >= 0 else None
    for k in show:
        cpt, tp, tn = cuts[k], int(tps[k]), int(tns[k])
        sens, spec = tp / npat, tn / nc
        slo, shi = hybrid_wilson_brown(tp, npat, level)
        plo, phi = hybrid_wilson_brown(tn, nc, level)
        lr = sens / (1 - spec) if spec < 1 else None
        shown = cpt if higher else -cpt
        trows.append(row_cells(f"{'>' if higher else '<'} {float(f'{shown:.4g}'):g}", [num(100 * sens), {"low": num(100 * slo), "high": num(100 * shi)}, num(100 * spec), {"low": num(100 * plo), "high": num(100 * phi)}, num(lr)], ["sig4", "ci", "sig4", "ci", "sig4"]))
    curve.append({"fpr": 0.0, "tpr": 0.0})
    if best:
        rows += [row("Cutoff with the largest sensitivity + specificity", section=True),
                 row("Cutoff", f"{'>' if higher else '<'} {float(f'{best[0]:.4g}'):g}", fmt="text"),
                 row("Sensitivity%", num(100 * best[1]), fmt="sig4"),
                 row("Specificity%", num(100 * best[2]), fmt="sig4")]
    tabs = [
        {"title": "Area", "columns": ["", ""], "rows": rows},
        {"title": "Sensitivity & specificity", "columns": ["Cutoff", "Sensitivity%", f"{level * 100:g}% CI", "Specificity%", f"{level * 100:g}% CI", "Likelihood ratio"], "rows": trows},
        {"title": "ROC curve", "columns": [], "rows": [], "chart": "roc"},
    ]
    values = {"area": num(A), "se": num(se), "ciLow": num(lo), "ciHigh": num(hi), "p": num(p), "curve": curve[::-1]}
    return {"tabs": tabs, "values": values}


# ---------- Bland-Altman ----------

def run_bland_altman(data, params):
    level = float(params.get("ciLevel", 0.95))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    calc = params.get("calc", "diff")  # diff | ratio | pctdiff
    cols = data["columns"]
    if len(cols) != 2:
        raise ValueError("Choose the two columns of measurements to compare (the same subjects in each row).")
    a = [c.get("aligned") or c["values"] for c in cols]
    pairs = [(float(x), float(y)) for x, y in zip(a[0], a[1]) if x is not None and y is not None]
    if len(pairs) < 3:
        raise ValueError("Bland-Altman needs at least three rows with values in both columns.")
    A = np.array([p[0] for p in pairs])
    B = np.array([p[1] for p in pairs])
    avg = (A + B) / 2
    if calc == "ratio":
        if np.any(B == 0):
            raise ValueError("A ratio needs every value in the second column to be nonzero.")
        d = A / B
        dname = f"Ratio ({cols[0]['title']} / {cols[1]['title']})"
    elif calc == "pctdiff":
        d = 100 * (A - B) / avg
        dname = f"% Difference ({cols[0]['title']} - {cols[1]['title']}) / average"
    else:
        d = A - B
        dname = f"Difference ({cols[0]['title']} - {cols[1]['title']})"
    bias = float(np.mean(d))
    sd = float(np.std(d, ddof=1))
    lo, hi = bias - z * sd, bias + z * sd
    rows = [
        row("Bias", num(bias), fmt="sig4"),
        row("SD of bias", num(sd), fmt="sig4"),
        row(f"{level * 100:g}% Limits of Agreement", section=True),
        row("From", num(lo), fmt="sig4"),
        row("To", num(hi), fmt="sig4"),
        row("Number of pairs", len(d), fmt="int"),
    ]
    # 0.23: confidence intervals of the bias and the limits (Bland and Altman 1999), and a test of
    # proportional bias: does the difference change with the size of the measurement?
    n = len(d)
    tq = float(stats.t.ppf(1 - (1 - level) / 2, n - 1))
    se_b = sd / math.sqrt(n)
    se_l = sd * math.sqrt(3 / n)
    pct = f"{level * 100:g}%"
    rows += [row(f"{pct} confidence intervals", section=True),
             row(f"Bias, {pct} CI", f"{bias - tq * se_b:.4g} to {bias + tq * se_b:.4g}", fmt="text"),
             row(f"Lower limit, {pct} CI", f"{lo - tq * se_l:.4g} to {lo + tq * se_l:.4g}", fmt="text"),
             row(f"Upper limit, {pct} CI", f"{hi - tq * se_l:.4g} to {hi + tq * se_l:.4g}", fmt="text")]
    prop = None
    if n >= 4 and np.ptp(avg) > 0:
        lr = stats.linregress(avg, d)
        prop = {"slope": num(lr.slope), "intercept": num(lr.intercept), "p": num(lr.pvalue)}
        rows += [row("Proportional bias (difference against average)", section=True),
                 row("Slope", num(lr.slope), fmt="sig4"),
                 row("P value (slope = 0)", num(lr.pvalue), fmt="p"),
                 row("Proportional bias?", "Yes: the difference changes with the size of the measurement" if lr.pvalue < 0.05 else "Not shown", fmt="text")]
    table = [row_cells(f"{i + 1}", [num(x), num(y)], ["sig4", "sig4"]) for i, (x, y) in enumerate(zip(d, avg))]
    tabs = [
        {"title": "Bias & agreement", "columns": ["", ""], "rows": rows},
        {"title": "Difference vs. average", "columns": ["", dname, "Average"], "rows": table},
        {"title": "Bland-Altman plot", "columns": [], "rows": [], "chart": "blandAltman"},
    ]
    values = {"bias": num(bias), "sd": num(sd), "loaLow": num(lo), "loaHigh": num(hi), "points": [{"x": num(x), "y": num(y)} for x, y in zip(avg, d)], "yTitle": dname,
              "biasCI": [num(bias - tq * se_b), num(bias + tq * se_b)], "loaCI": [num(lo - tq * se_l), num(lo + tq * se_l), num(hi - tq * se_l), num(hi + tq * se_l)], "propBias": prop}
    return {"tabs": tabs, "values": values}
