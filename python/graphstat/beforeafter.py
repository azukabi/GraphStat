"""0.33: before and after, with something to compare against.

Two ways of asking whether a change did anything, when the change was not randomised:

  Difference in differences   a treated group and a control group, each measured before and after.
                              Whatever both groups were already doing cancels out, and what is left
                              is the extra movement in the treated group.
  Interrupted time series     one series measured many times before and after. A straight line is
                              fitted to each stretch, giving the jump at the change and the change
                              in slope, with standard errors that allow for readings being alike
                              from one time to the next.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


DID_ROLES = {"outcome": "Outcome", "group": "Group", "period": "Period", "unit": "Unit", "time": "Time"}
ITS_ROLES = {"time": "Time", "outcome": "Outcome", "group": "Group"}
AFTER_WORDS = {"after", "post", "yes", "1", "true", "later", "treatment", "intervention"}


def _ols(X, y):
    b, *_ = np.linalg.lstsq(X, y, rcond=None)
    e = y - X @ b
    return b, e


def _cluster_cov(X, e, groups):
    XtXi = np.linalg.pinv(X.T @ X)
    meat = np.zeros((X.shape[1], X.shape[1]))
    keys = sorted(set(groups))
    for g in keys:
        m = np.array([gg == g for gg in groups])
        u = X[m].T @ e[m]
        meat += np.outer(u, u)
    n, k = X.shape
    G = len(keys)
    fac = (G / max(1, G - 1)) * ((n - 1) / max(1, n - k)) if G > 1 else 1.0
    return fac * XtXi @ meat @ XtXi, G


def _hac_cov(X, e, lags):
    n, k = X.shape
    XtXi = np.linalg.pinv(X.T @ X)
    S = (X * e[:, None]).T @ (X * e[:, None])
    for l in range(1, lags + 1):
        w = 1.0 - l / (lags + 1.0)
        A = (X[l:] * e[l:, None]).T @ (X[:-l] * e[:-l, None])
        S += w * (A + A.T)
    return XtXi @ S @ XtXi * n / max(1, n - k)


def _is_after(text, num_val, cut):
    if text:
        return str(text).strip().lower() in AFTER_WORDS
    if num_val is None:
        return None
    return num_val >= cut if cut is not None else num_val > 0


def run_did(data, params):
    """Difference in differences: a treated group and a control group, before and after."""
    found, n, _ = read_columns(data, params, DID_ROLES, required=["outcome", "group"])
    level = float(params.get("ciLevel", 0.95))
    cut = params.get("start")
    cut = float(cut) if cut not in (None, "") else None
    treated_name = params.get("treated")

    rows = []
    for i in range(n):
        y = num_at(found, "outcome", i)
        g = text_at(found, "group", i)
        if y is None or not g:
            continue
        per_text = text_at(found, "period", i)
        per_num = num_at(found, "period", i)
        t = num_at(found, "time", i)
        after = _is_after(per_text if found.get("period") is not None and per_text else "", per_num if found.get("period") is not None else None, cut)
        if after is None and t is not None and cut is not None:
            after = t >= cut
        if after is None:
            continue
        rows.append({"y": float(y), "g": g, "after": bool(after), "unit": text_at(found, "unit", i) or g, "t": t})
    if len(rows) < 8:
        raise ValueError("This needs at least eight rows: a treated group and a control group, each measured before and after.")
    gnames = sorted({r["g"] for r in rows})
    if len(gnames) != 2:
        raise ValueError(f"Difference in differences needs exactly two groups, one treated and one control; this table has {len(gnames)}.")
    treated = treated_name if treated_name in gnames else gnames[-1]
    control = [g for g in gnames if g != treated][0]

    y = np.array([r["y"] for r in rows])
    T = np.array([1.0 if r["g"] == treated else 0.0 for r in rows])
    A = np.array([1.0 if r["after"] else 0.0 for r in rows])
    X = np.column_stack([np.ones(len(y)), T, A, T * A])
    b, e = _ols(X, y)
    units = [r["unit"] for r in rows]
    if len(set(units)) > 2:
        cov, G = _cluster_cov(X, e, units)
        se_kind = f"Robust, grouped by unit ({G} units)"
        df = max(1, G - 1)
    else:
        s2 = float(e @ e) / max(1, len(y) - X.shape[1])
        cov = s2 * np.linalg.pinv(X.T @ X)
        se_kind = "Ordinary least squares"
        df = max(1, len(y) - X.shape[1])
    se = np.sqrt(np.maximum(0.0, np.diag(cov)))
    crit = float(stats.t.ppf(0.5 + level / 2, df))

    def cell_mean(g, after):
        v = [r["y"] for r in rows if r["g"] == g and r["after"] == after]
        return float(np.mean(v)) if v else float("nan"), len(v)

    (cb, nb), (ca, na) = cell_mean(control, False), cell_mean(control, True)
    (tb, ntb), (ta, nta) = cell_mean(treated, False), cell_mean(treated, True)
    did, se_did = float(b[3]), float(se[3])
    t_stat = did / se_did if se_did > 0 else float("nan")
    p = float(2 * stats.t.sf(abs(t_stat), df)) if np.isfinite(t_stat) else float("nan")
    pct = f"{level * 100:g}%"

    means = [
        row_cells(control, [num(cb), num(ca), num(ca - cb), nb + na], ["sig4", "sig4", "sig4", "int"]),
        row_cells(treated, [num(tb), num(ta), num(ta - tb), ntb + nta], ["sig4", "sig4", "sig4", "int"]),
        row("The answer", section=True),
        row("Difference in differences", num(did), fmt="sig4"),
        row(f"{pct} confidence interval", {"low": num(did - crit * se_did), "high": num(did + crit * se_did)}, fmt="ci"),
        row("Std. Error", num(se_did), fmt="sig4"),
        row("t", num(t_stat), fmt="sig4"),
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(num(p)), fmt="text"),
        row("In words", f"After the change, {treated} moved {abs(did):.4g} {'more' if did > 0 else 'less'} than {control} did over the same time.", fmt="text"),
        row("How it was fitted", section=True),
        row("Standard errors", se_kind, fmt="text"),
        row("Rows", len(y), fmt="int"),
        row("Treated group", treated, fmt="text"),
        row("Control group", control, fmt="text"),
    ]

    tabs = [{"title": "Difference in differences", "columns": ["Group", "Before", "After", "Change", "Rows"], "rows": means}]

    # Were the two groups moving in step before the change? That is what the method assumes.
    # Each unit gets its own slope over the readings before the change, and the two groups' slopes
    # are then compared, so differences between units do not swamp the comparison.
    times = sorted({r["t"] for r in rows if r["t"] is not None})
    if len(times) >= 4:
        pre = [r for r in rows if r["t"] is not None and not r["after"]]
        by_unit = {}
        for r in pre:
            by_unit.setdefault((r["g"], r["unit"]), []).append((r["t"], r["y"]))
        slopes = {control: [], treated: []}
        for (g, _u), pts in by_unit.items():
            xs = np.array([p[0] for p in pts], float)
            ys = np.array([p[1] for p in pts], float)
            if len({float(v) for v in xs}) >= 3:
                slopes[g].append(float(stats.linregress(xs, ys).slope))
        if len(slopes[control]) >= 2 and len(slopes[treated]) >= 2:
            pre_rows = []
            for g in (control, treated):
                sl = np.array(slopes[g], float)
                pre_rows.append(row_cells(g, [num(float(np.mean(sl))), num(float(np.std(sl, ddof=1) / math.sqrt(len(sl)))), len(sl)],
                                          ["sig4", "sig4", "int"]))
            tt = stats.ttest_ind(slopes[treated], slopes[control], equal_var=False)
            d = float(np.mean(slopes[treated]) - np.mean(slopes[control]))
            pp = float(tt.pvalue)
            pre_rows += [
                row("Were they moving in step before?", section=True),
                row("Difference in the slopes before the change", num(d), fmt="sig4"),
                row("P value", num(pp), fmt="p"),
                row("Verdict", "The two groups were already drifting apart before the change, so read the answer above with care."
                    if pp < 0.05 else
                    "Nothing says they were drifting apart before the change, which is what this method needs.", fmt="text"),
            ]
            tabs.append({"title": "Before the change", "columns": ["Group", "Average slope before", "Std. Error", "Units"], "rows": pre_rows})
        elif len({r["unit"] for r in rows}) <= 2:
            pre_rows = []
            for g in (control, treated):
                gg = [r for r in pre if r["g"] == g]
                if len({r["t"] for r in gg}) >= 3:
                    fit = stats.linregress([r["t"] for r in gg], [r["y"] for r in gg])
                    pre_rows.append(row_cells(g, [num(float(fit.slope)), num(float(fit.stderr)), len(gg)], ["sig4", "sig4", "int"]))
            if pre_rows:
                tabs.append({"title": "Before the change", "columns": ["Group", "Slope before", "Std. Error", "Readings"], "rows": pre_rows})

    curves = []
    if times:
        for g in (control, treated):
            xs, ys = [], []
            for t in times:
                v = [r["y"] for r in rows if r["g"] == g and r["t"] == t]
                if v:
                    xs.append(float(t))
                    ys.append(float(np.mean(v)))
            curves.append({"title": g, "x": xs, "y": ys})
        tabs[0]["chart"] = {"kind": "curves", "xLabel": "Time", "yLabel": "Average outcome", "curves": curves}

    return {"tabs": tabs, "values": {"did": num(did), "p": num(p), "treated": treated, "control": control, "rows": len(y)}}


def run_its(data, params):
    """Interrupted time series: one series, a straight line before and a straight line after."""
    found, n, _ = read_columns(data, params, ITS_ROLES, required=["time", "outcome"])
    level = float(params.get("ciLevel", 0.95))
    start = params.get("start")
    pts = []
    for i in range(n):
        t = num_at(found, "time", i)
        y = num_at(found, "outcome", i)
        if t is None or y is None:
            continue
        pts.append((float(t), float(y)))
    pts.sort()
    if len(pts) < 8:
        raise ValueError("An interrupted time series needs at least eight readings, and more before and after the change is better.")
    ts = np.array([p[0] for p in pts])
    ys = np.array([p[1] for p in pts])
    if start in (None, ""):
        raise ValueError("Say when the change happened, in the same units as the time column.")
    start = float(start)
    if not (ts.min() < start <= ts.max()):
        raise ValueError(f"The change at {start:g} is outside the times in the table ({ts.min():g} to {ts.max():g}).")
    after = (ts >= start).astype(float)
    since = np.where(after > 0, ts - start, 0.0)
    if after.sum() < 3 or (len(ts) - after.sum()) < 3:
        raise ValueError("There must be at least three readings before the change and three after it.")
    X = np.column_stack([np.ones(len(ts)), ts - start, after, since])
    b, e = _ols(X, ys)
    lags = max(1, int(round(len(ts) ** 0.25)))
    cov = _hac_cov(X, e, lags)
    se = np.sqrt(np.maximum(0.0, np.diag(cov)))
    df = max(1, len(ts) - X.shape[1])
    crit = float(stats.t.ppf(0.5 + level / 2, df))
    pct = f"{level * 100:g}%"
    names = ["Level just before the change", "Slope before (per unit of time)", "Jump at the change", "Change in slope after"]
    rows = []
    for j, nm in enumerate(names):
        t_stat = b[j] / se[j] if se[j] > 0 else float("nan")
        p = float(2 * stats.t.sf(abs(t_stat), df)) if np.isfinite(t_stat) else float("nan")
        rows.append(row_cells(nm, [num(b[j]), num(se[j]), {"low": num(b[j] - crit * se[j]), "high": num(b[j] + crit * se[j])}, num(p), p_summary(num(p))],
                              ["sig4", "sig4", "ci", "p", "text"]))
    end = float(ts.max())
    actual = float(b[0] + b[1] * (end - start) + b[2] + b[3] * (end - start))
    counter = float(b[0] + b[1] * (end - start))
    g_lag = float(np.corrcoef(e[:-1], e[1:])[0, 1]) if len(e) > 3 else float("nan")
    dw = float(np.sum(np.diff(e) ** 2) / np.sum(e ** 2)) if np.sum(e ** 2) > 0 else float("nan")
    rows += [
        row("Where it left the old path", section=True),
        row(f"Where it is at time {end:g}", num(actual), fmt="sig4"),
        row("Where the old path would have put it", num(counter), fmt="sig4"),
        row("Difference", num(actual - counter), fmt="sig4"),
        row("Slope after the change", num(float(b[1] + b[3])), fmt="sig4"),
        row("How it was fitted", section=True),
        row("Standard errors", f"Newey-West, allowing for readings up to {lags} step(s) apart being alike", fmt="text"),
        row("Durbin-Watson", num(dw), fmt="sig4"),
        row("Correlation between one residual and the next", num(g_lag), fmt="sig4"),
        row("Readings before / after", f"{int(len(ts) - after.sum())} / {int(after.sum())}", fmt="text"),
    ]
    if np.isfinite(g_lag) and abs(g_lag) > 0.5:
        rows.append(row("Watch out", "The residuals are strongly alike from one reading to the next, so the standard errors rest on the correction above; more readings would help.", fmt="text"))

    grid_pre = np.linspace(float(ts.min()), start, 30)
    grid_post = np.linspace(start, end, 30)
    fit_pre = [float(b[0] + b[1] * (t - start)) for t in grid_pre]
    fit_post = [float(b[0] + b[1] * (t - start) + b[2] + b[3] * (t - start)) for t in grid_post]
    counterf = [float(b[0] + b[1] * (t - start)) for t in grid_post]
    chart = {"kind": "curves", "xLabel": "Time", "yLabel": "Outcome",
             "curves": [
                 {"title": "Before the change", "x": [float(v) for v in grid_pre], "y": fit_pre},
                 {"title": "After the change", "x": [float(v) for v in grid_post], "y": fit_post},
                 {"title": "If nothing had changed", "x": [float(v) for v in grid_post], "y": counterf},
             ],
             "points": [{"title": "Readings", "x": [float(v) for v in ts], "y": [float(v) for v in ys]}]}
    return {"tabs": [{"title": "Interrupted time series", "columns": ["", "Estimate", "Std. Error", f"{pct} CI", "P value", "Summary"], "rows": rows, "chart": chart}],
            "values": {"jump": num(float(b[2])), "slopeChange": num(float(b[3])), "difference": num(actual - counter), "start": start,
                       "before": int(len(ts) - after.sum()), "after": int(after.sum())}}
