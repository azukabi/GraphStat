"""0.31: a flexible curve for a dose-response with no named model.

Sometimes the points clearly bend but no equation is right: a response that rises, levels and then
falls, or an exposure whose risk has no reason to be a logistic curve. This fits a smooth curve made
of cubic pieces joined at knots, with a penalty on how fast the curve is allowed to change. The
amount of smoothing is chosen by cross-validation, so the curve follows the data without chasing the
noise, and the fit comes with a confidence band and the few numbers people read off such a curve:
where it peaks, where it climbs fastest, and where it is halfway up.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .transforms import grid


def bspline_basis(x, knots, degree=3):
    """Cubic B-spline basis by the Cox-de Boor recursion, with no dependency beyond numpy."""
    x = np.asarray(x, dtype=float)
    t = np.asarray(knots, dtype=float)
    nb = len(t) - degree - 1
    B = np.zeros((len(x), len(t) - 1))
    for i in range(len(t) - 1):
        B[:, i] = ((x >= t[i]) & (x < t[i + 1])).astype(float)
    # The top of the range belongs to the last real interval, or the final points would fall outside.
    last = max(i for i in range(len(t) - 1) if t[i + 1] > t[i])
    B[x >= t[-1], :] = 0.0
    B[x >= t[-1], last] = 1.0
    for d in range(1, degree + 1):
        C = np.zeros((len(x), len(t) - d - 1))
        for i in range(len(t) - d - 1):
            left = 0.0
            if t[i + d] > t[i]:
                left = (x - t[i]) / (t[i + d] - t[i]) * B[:, i]
            right = 0.0
            if t[i + d + 1] > t[i + 1]:
                right = (t[i + d + 1] - x) / (t[i + d + 1] - t[i + 1]) * B[:, i + 1]
            C[:, i] = left + right
        B = C
    return B[:, :nb]


def knot_vector(x, inner, degree=3):
    """Inner knots at the quantiles of x, with the ends repeated so the basis is complete."""
    lo, hi = float(np.min(x)), float(np.max(x))
    if hi <= lo:
        hi = lo + 1.0
    qs = np.quantile(x, np.linspace(0, 1, inner + 2)[1:-1]) if inner > 0 else np.array([])
    qs = np.unique(np.clip(qs, lo + 1e-9 * (hi - lo), hi - 1e-9 * (hi - lo)))
    return np.concatenate([[lo] * (degree + 1), qs, [hi] * (degree + 1)])


def _penalty(k, order=2):
    D = np.eye(k)
    for _ in range(order):
        D = np.diff(D, axis=0)
    return D.T @ D


def fit_spline(x, y, inner=10, lam=None, degree=3):
    """A penalised spline; with no lambda given, the one that cross-validates best."""
    x = np.asarray(x, float)
    y = np.asarray(y, float)
    n = len(x)
    inner = int(max(0, min(inner, max(0, n - degree - 3))))
    t = knot_vector(x, inner, degree)
    B = bspline_basis(x, t, degree)
    k = B.shape[1]
    P = _penalty(k, 2 if k > 2 else 1)
    BtB = B.T @ B
    Bty = B.T @ y

    def solve(l):
        A = BtB + l * P
        try:
            inv = np.linalg.inv(A + 1e-10 * np.eye(k))
        except np.linalg.LinAlgError:
            return None
        beta = inv @ Bty
        hat = np.sum((B @ inv) * B, axis=1)      # the diagonal of the hat matrix
        edf = float(hat.sum())
        resid = y - B @ beta
        rss = float(resid @ resid)
        denom = (1 - edf / n) ** 2
        gcv = (rss / n) / denom if denom > 1e-12 else np.inf
        return {"beta": beta, "inv": inv, "edf": edf, "rss": rss, "gcv": gcv, "lam": l, "resid": resid}

    if lam is None:
        best = None
        for l in np.concatenate([[0.0], np.logspace(-6, 6, 49)]):
            got = solve(float(l))
            if got and (best is None or got["gcv"] < best["gcv"]):
                best = got
        fit = best
    else:
        fit = solve(float(lam))
    if fit is None:
        raise ValueError("The curve could not be fitted to these points.")
    fit["knots"] = t
    fit["degree"] = degree
    fit["n"] = n
    sigma2 = fit["rss"] / max(n - fit["edf"], 1e-6)
    fit["sigma2"] = sigma2
    fit["cov"] = sigma2 * (fit["inv"] @ BtB @ fit["inv"])
    return fit


def predict(fit, xs):
    B = bspline_basis(xs, fit["knots"], fit["degree"])
    yhat = B @ fit["beta"]
    var = np.sum((B @ fit["cov"]) * B, axis=1)
    return yhat, np.sqrt(np.clip(var, 0, None))


def _points(x, cols):
    out = []
    for c in cols:
        xs, ys = [], []
        for i, xv in enumerate(x):
            if xv is None:
                continue
            for r in c["reps"]:
                if r[i] is not None:
                    xs.append(float(xv))
                    ys.append(float(r[i]))
        out.append((c["title"], np.array(xs), np.array(ys)))
    return out


def run_spline(data, params):
    """A smooth curve with no equation behind it, fitted to each data set."""
    kind, x, _titles, cols, _n = grid(data)
    if kind != "xy":
        raise ValueError("A flexible curve needs an XY table: doses down the X column, responses beside them.")
    inner = int(params.get("knots", 10))
    lam = params.get("smooth")
    lam = None if lam in (None, "", "auto") else float(lam)
    level = float(params.get("ciLevel", 0.95))
    logx = bool(params.get("logX", False))

    sets = []
    rows = [row("Each data set", section=True)]
    curves = []
    bands = []
    for title, xs, ys in _points(x, cols):
        if logx:
            keep = xs > 0
            xs, ys = np.log10(xs[keep]), ys[keep]
        if len(xs) < 6 or len(np.unique(xs)) < 4:
            raise ValueError(f"{title}: at least six points at four or more doses are needed for a flexible curve.")
        fit = fit_spline(xs, ys, inner, lam)
        gx = np.linspace(float(xs.min()), float(xs.max()), 160)
        gy, gse = predict(fit, gx)
        t = float(stats.t.ppf(1 - (1 - level) / 2, max(len(xs) - fit["edf"], 1)))
        # The numbers people read off such a curve.
        top = int(np.argmax(gy))
        bottom = int(np.argmin(gy))
        d = np.gradient(gy, gx)
        steep = int(np.argmax(np.abs(d)))
        half_y = (gy[top] + gy[bottom]) / 2
        half_i = int(np.argmin(np.abs(gy - half_y)))
        rise = gy[-1] >= gy[0]
        # Is a straight line enough?
        sl, ic = np.polyfit(xs, ys, 1)
        rss_line = float(np.sum((ys - (sl * xs + ic)) ** 2))
        df1 = max(fit["edf"] - 2, 1e-6)
        df2 = max(len(xs) - fit["edf"], 1e-6)
        F = ((rss_line - fit["rss"]) / df1) / (fit["rss"] / df2) if fit["rss"] > 0 else None
        pf = float(stats.f.sf(F, df1, df2)) if F is not None and F > 0 else (1.0 if F is not None else None)
        r2 = 1 - fit["rss"] / float(np.sum((ys - ys.mean()) ** 2)) if np.var(ys) > 0 else None
        back = (lambda v: float(10 ** v)) if logx else (lambda v: float(v))
        rows += [
            row(title, section=True),
            row("Points", len(xs), fmt="int"),
            row("How wiggly the curve is (effective parameters)", num(fit["edf"]), fmt="sig4"),
            row("Smoothing chosen", num(fit["lam"]), fmt="sig4"),
            row("Spread about the curve", num(math.sqrt(fit["sigma2"])), fmt="sig4"),
            row("R squared", num(r2), fmt="sig4"),
            row("Highest point of the curve, at X =", num(back(gx[top])), fmt="sig4"),
            row("Lowest point of the curve, at X =", num(back(gx[bottom])), fmt="sig4"),
            row("Steepest at X =", num(back(gx[steep])), fmt="sig4"),
            row("Halfway up the curve at X =", num(back(gx[half_i])), fmt="sig4"),
            row("Is a straight line enough? F", num(F), fmt="sig4"),
            row("P value for the bend", num(pf), fmt="p"),
        ]
        gxb = [back(v) for v in gx]
        curves.append({"title": title, "x": gxb, "y": [float(v) for v in gy]})
        bands.append({"title": f"{title}: lower", "x": gxb, "y": [float(v) for v in gy - t * gse]})
        bands.append({"title": f"{title}: upper", "x": gxb, "y": [float(v) for v in gy + t * gse]})
        sets.append({"title": title, "edf": num(fit["edf"]), "lambda": num(fit["lam"]), "r2": num(r2),
                     "peak": num(back(gx[top])), "steepest": num(back(gx[steep])), "half": num(back(gx[half_i])),
                     "bendP": num(pf), "rises": bool(rise)})

    pts = [{"title": t_, "x": [float(v) for v in xs_], "y": [float(v) for v in ys_]}
           for t_, xs_, ys_ in _points(x, cols) if len(xs_)]
    xname = str(data.get("xTitle") or "X")
    chart = {"kind": "curves", "xLabel": f"log10 of {xname}" if logx else xname, "yLabel": "Response",
             "curves": curves + (bands if len(curves) == 1 else []), "points": pts}
    note = [row("Read this", section=True),
            row("What this is", "A curve made of cubic pieces, bent only as much as the points call for. There is no equation to quote and no parameter to compare between experiments; use it to see the shape, to read off where the response peaks or is halfway, and to check whether a named model would do."),
            row("Smoothing", "Chosen by cross-validation" if lam is None else "Set by hand"),
            row("X axis", "Log of the dose" if logx else "The dose as entered")]
    bendy = [s["title"] for s in sets if s["bendP"] is not None and s["bendP"] < 0.05]
    return {"tabs": [
        {"title": "Flexible curve", "columns": ["", ""], "rows": rows, "chart": chart},
        {"title": "How to read it", "columns": ["", ""], "rows": note},
    ], "values": {
        "sets": sets, "bendy": bendy, "logX": logx,
        "peak": sets[0]["peak"] if sets else None, "half": sets[0]["half"] if sets else None,
        "edf": sets[0]["edf"] if sets else None, "bendP": sets[0]["bendP"] if sets else None,
        "table": {"title": "Halfway up", "x": [s["title"] for s in sets], "y": [s["half"] for s in sets]},
    }}
