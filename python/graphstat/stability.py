"""0.28: stability and shelf life.

A product is tested at intervals and the measurement drifts. The shelf life is where the line is no
longer trusted to meet the specification: the time at which the one-sided confidence bound of the
fitted line reaches the limit. Batches are pooled only where they behave alike; otherwise the
shortest batch decides, which is the cautious answer.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import read_columns


def _ols(X, y):
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    df = len(y) - np.linalg.matrix_rank(X)
    ss = float(resid @ resid)
    return beta, ss, df


def _crossing(b0, b1, se_fit, df, limit, level, upper):
    """Where the one-sided bound of the line reaches the limit, by walking forward in time."""
    t = float(stats.t.ppf(level, df))

    def bound(x):
        y = b0 + b1 * x
        return y + t * se_fit(x) if upper else y - t * se_fit(x)

    if (upper and bound(0) >= limit) or (not upper and bound(0) <= limit):
        return 0.0
    lo, hi = 0.0, 1.0
    for _ in range(80):
        if (upper and bound(hi) >= limit) or (not upper and bound(hi) <= limit):
            break
        lo = hi
        hi *= 2
        if hi > 1e7:
            return None
    else:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        if (upper and bound(mid) >= limit) or (not upper and bound(mid) <= limit):
            hi = mid
        else:
            lo = mid
    return (lo + hi) / 2


def _line_fit(x, y, level, limit, upper):
    """One batch: the line, and where its bound reaches the limit."""
    n = len(x)
    if n < 3:
        return None
    X = np.column_stack([np.ones(n), x])
    beta, ss, df = _ols(X, y)
    if df < 1:
        return None
    s2 = ss / df
    xbar = float(np.mean(x))
    sxx = float(np.sum((x - xbar) ** 2))
    if sxx <= 0:
        return None
    se_fit = lambda xv: math.sqrt(s2 * (1 / n + (xv - xbar) ** 2 / sxx))
    life = _crossing(float(beta[0]), float(beta[1]), se_fit, df, limit, level, upper)
    se_slope = math.sqrt(s2 / sxx)
    p_slope = float(2 * stats.t.sf(abs(beta[1] / se_slope), df)) if se_slope > 0 else None
    return {"b0": float(beta[0]), "b1": float(beta[1]), "ss": ss, "df": df, "n": n,
            "seSlope": se_slope, "pSlope": p_slope, "life": life, "seFit": se_fit,
            "xbar": xbar, "sxx": sxx, "s2": s2}


def run_shelflife(data, params):
    """Shelf life from stability data: a line per batch, pooled where the batches behave alike, and
    the time at which the confidence bound reaches the specification limit."""
    cols, nrows, names_of = read_columns(data, params, {"batch": "Batch", "time": "Time", "value": "Value"},
                                         required=("time", "value"))
    times = np.array(cols["time"]["num"], dtype=float)
    values = np.array(cols["value"]["num"], dtype=float)
    bcol = cols.get("batch")
    if bcol is None:
        batches = ["All data"] * len(times)
    else:
        batches = [str(t).strip() if t not in (None, "") else (f"{v:g}" if not np.isnan(v) else "")
                   for t, v in zip(bcol["text"] or [None] * len(times), bcol["num"])]
    ok = ~np.isnan(times) & ~np.isnan(values) & np.array([b not in (None, "") for b in batches])
    times, values = times[ok], values[ok]
    batches = [b for b, k in zip(batches, ok) if k]
    if len(times) < 4:
        raise ValueError("At least four readings are needed.")
    limit = params.get("limit")
    upper = bool(params.get("upperLimit", False))
    if limit in (None, ""):
        limit = (float(np.max(values)) * 1.1) if upper else 90.0
    limit = float(limit)
    level = float(params.get("confidence", 0.95))
    poolAlpha = float(params.get("poolAlpha", 0.25))

    names = sorted(set(batches))
    fits = {}
    for b in names:
        m = np.array([x == b for x in batches])
        f = _line_fit(times[m], values[m], level, limit, upper)
        if f:
            fits[b] = f
    if not fits:
        raise ValueError("No batch has three readings at different times.")

    # Can the batches be pooled? Compare separate slopes with a common slope, then the intercepts.
    pooled = None
    poolRows = []
    if len(fits) > 1:
        n = len(times)
        idx = {b: i for i, b in enumerate(names)}
        D = np.zeros((n, len(names)))
        for i, b in enumerate(batches):
            D[i, idx[b]] = 1
        full = np.column_stack([D, D * times[:, None]])  # own intercept and slope for each batch
        common_slope = np.column_stack([D, times])
        common_both = np.column_stack([np.ones(n), times])
        _, ss_full, df_full = _ols(full, values)
        _, ss_cs, df_cs = _ols(common_slope, values)
        _, ss_cb, df_cb = _ols(common_both, values)
        def ftest(ss0, df0, ss1, df1):
            if df0 <= df1 or df1 < 1 or ss1 <= 0:
                return None, None
            F = ((ss0 - ss1) / (df0 - df1)) / (ss1 / df1)
            return float(F), float(stats.f.sf(F, df0 - df1, df1))
        f_slope, p_slope = ftest(ss_cs, df_cs, ss_full, df_full)
        f_int, p_int = ftest(ss_cb, df_cb, ss_cs, df_cs)
        poolRows = [row("Do the batches behave alike?", section=True),
                    row_cells("Slopes differ", [num(f_slope), num(p_slope), "Yes" if p_slope is not None and p_slope < poolAlpha else "No"], ["sig4", "p", "text"]),
                    row_cells("Intercepts differ", [num(f_int), num(p_int), "Yes" if p_int is not None and p_int < poolAlpha else "No"], ["sig4", "p", "text"]),
                    row("Test level for pooling", poolAlpha, fmt="sig4")]
        if p_slope is not None and p_slope >= poolAlpha and p_int is not None and p_int >= poolAlpha:
            pooled = _line_fit(times, values, level, limit, upper)
            poolRows.append(row("Pooled", "The batches are alike, so one line is fitted to all of them.", fmt="text"))
        else:
            poolRows.append(row("Pooled", "The batches are not alike enough to pool, so the shortest batch decides.", fmt="text"))

    rows = [row("Specification limit", limit, fmt="sig4"),
            row("Limit is", "an upper limit (the measurement rises)" if upper else "a lower limit (the measurement falls)", fmt="text"),
            row("Confidence of the bound", f"{level:.0%}, one-sided", fmt="text"),
            row("Readings", int(len(times)), fmt="int"),
            row("Each batch", section=True),
            row_cells("", ["Readings", "Slope per unit time", "P for the slope", "Shelf life"], ["text"] * 4)]
    lives = []
    for b in names:
        f = fits.get(b)
        if not f:
            rows.append(row_cells(b, ["", "", "", "too few readings"], ["text"] * 4))
            continue
        rows.append(row_cells(b, [f["n"], num(f["b1"]), num(f["pSlope"]), num(f["life"])], ["int", "sig4", "p", "sig4"]))
        if f["life"] is not None:
            lives.append((b, f["life"]))
    worst = min(lives, key=lambda v: v[1]) if lives else None
    rows.append(row("The answer", section=True))
    if pooled and pooled["life"] is not None:
        rows.append(row("Shelf life from the pooled line", num(pooled["life"]), fmt="sig4"))
    if worst:
        rows.append(row("Shortest batch", f"{worst[0]}, {worst[1]:.4g}", fmt="text"))
    chosen = pooled["life"] if pooled and pooled["life"] is not None else (worst[1] if worst else None)
    rows.append(row("Shelf life", num(chosen), fmt="sig4"))
    rows.append(row("Note", "The shelf life is where the confidence bound of the line meets the limit, not where the line itself does: it allows for the fact that the line is estimated from a few batches. Reading it beyond the longest time tested is extrapolation, and should be treated as provisional.", fmt="text"))
    if chosen is not None and chosen > float(np.max(times)) * 1.5:
        rows.append(row("Careful", f"The answer is well past the longest time tested ({np.max(times):.4g}). It rests on the line holding that far out.", fmt="text"))

    xs = list(np.linspace(0, max(float(np.max(times)), chosen or 0) * 1.05, 60))
    curves = []
    for b in names:
        f = fits.get(b)
        if not f:
            continue
        curves.append({"title": b, "x": xs, "y": [f["b0"] + f["b1"] * x for x in xs]})
    t = float(stats.t.ppf(level, pooled["df"])) if pooled else None
    if pooled:
        curves.append({"title": f"{level:.0%} bound", "x": xs,
                       "y": [pooled["b0"] + pooled["b1"] * x + (t * pooled["seFit"](x) if upper else -t * pooled["seFit"](x)) for x in xs]})
    curves.append({"title": "Limit", "x": [xs[0], xs[-1]], "y": [limit, limit]})
    chart = {"kind": "curves", "yLabel": cols["value"]["name"], "xLabel": cols["time"]["name"],
             "curves": curves,
             "points": [{"title": b, "x": [float(v) for v, k in zip(times, [x == b for x in batches]) if k],
                         "y": [float(v) for v, k in zip(values, [x == b for x in batches]) if k]} for b in names]}
    values_out = {"limit": limit, "upper": upper, "shelfLife": num(chosen),
                  "pooled": bool(pooled), "worst": worst[0] if worst else None,
                  "batches": [{"name": b, "slope": num(fits[b]["b1"]), "life": num(fits[b]["life"])} for b in names if b in fits],
                  "table": {"title": "Shelf life by batch",
                            "columns": [{"title": "Batch", "text": [b for b in names if b in fits]},
                                        {"title": "Slope", "values": [num(fits[b]["b1"]) for b in names if b in fits]},
                                        {"title": "Shelf life", "values": [num(fits[b]["life"]) for b in names if b in fits]}]}}
    return {"tabs": [{"title": "Shelf life", "columns": ["", "", "", "", ""], "rows": poolRows + rows, "chart": chart}],
            "values": values_out}
