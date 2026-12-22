"""XY extras: area under the curve, smooth / differentiate / integrate, spline and LOWESS curves,
Deming regression, simple logistic regression and row statistics."""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells, yes_no
from .transforms import grid, out_table, result_tabs


def _xy_points(x, reps):
    """Mean, SD and n of the replicates at each row with an X value and at least one Y."""
    pts = []
    for i, xv in enumerate(x):
        if xv is None:
            continue
        vv = [r[i] for r in reps if r[i] is not None]
        if not vv:
            continue
        sd = float(np.std(vv, ddof=1)) if len(vv) > 1 else 0.0
        pts.append((float(xv), float(np.mean(vv)), sd, len(vv)))
    pts.sort(key=lambda p: p[0])
    return pts


# ---------- area under the curve ----------

def run_auc(data, params):
    kind, x, titles, cols, n = grid(data)
    if kind != "xy":
        raise ValueError("Area under the curve needs an XY table.")
    base = float(params.get("baseline", 0))
    min_pct = float(params.get("minPeakPct", 10)) / 100.0
    level = float(params.get("ciLevel", 0.95))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    direction = params.get("peaks", "above")  # above | below | both
    head = [""] + [c["title"] for c in cols]
    res = []
    for c in cols:
        pts = _xy_points(x, c["reps"])
        if len(pts) < 2:
            raise ValueError(f"{c['title']}: at least two points are needed.")
        xs = np.array([p[0] for p in pts])
        ys = np.array([p[1] for p in pts]) - base
        sd = np.array([p[2] for p in pts])
        dx = np.diff(xs)
        seg_area = dx * (ys[:-1] + ys[1:]) / 2
        # Each trapezoid's variance from the SD of its two ends, as the reference program reports it
        seg_var = (dx / 2) ** 2 * (sd[:-1] ** 2 + sd[1:] ** 2)
        total = float(seg_area.sum())
        se_total = math.sqrt(float(seg_var.sum()))
        yrange = float(ys.max() - ys.min()) if len(ys) else 0.0
        # peaks: runs of points on one side of the baseline, split where the curve crosses it
        peaks = []
        sign = np.sign(ys)
        start = 0
        for i in range(1, len(ys) + 1):
            if i == len(ys) or (sign[i] != sign[start] and sign[i] != 0):
                seg = slice(start, i)
                py = ys[seg]
                s = 1 if py.max() > 0 or (py.max() == 0 and py.min() == 0) else -1
                if (direction == "above" and s > 0) or (direction == "below" and s < 0) or direction == "both":
                    lo, hi = start, i - 1
                    a = float(seg_area[lo:hi].sum()) if hi > lo else 0.0
                    v = float(seg_var[lo:hi].sum()) if hi > lo else 0.0
                    k = int(np.argmax(py) if s > 0 else np.argmin(py)) + start
                    if abs(ys[k]) >= min_pct * yrange and hi > lo:
                        peaks.append({"firstX": xs[lo], "lastX": xs[hi], "peakX": xs[k], "peakY": ys[k] + base, "area": a, "se": math.sqrt(v)})
                start = i
        peak_total = sum(p["area"] for p in peaks)
        peak_se = math.sqrt(sum(p["se"] ** 2 for p in peaks))
        res.append({"title": c["title"], "total": total, "se": se_total, "peaks": peaks, "peakTotal": peak_total, "peakSe": peak_se})

    def ci(a, s):
        return {"low": num(a - z * s), "high": num(a + z * s)}

    rows = [
        row_cells("Baseline", [num(base)] * len(res), ["sig4"] * len(res)),
        row_cells("Total Area", [num(r["total"]) for r in res], ["sig4"] * len(res)),
        row_cells("Std. Error", [num(r["se"]) for r in res], ["sig4"] * len(res)),
        row_cells(f"{level * 100:g}% Confidence Interval", [ci(r["total"], r["se"]) for r in res], ["ci"] * len(res)),
        row_cells("Total Peak Area", [num(r["peakTotal"]) for r in res], ["sig4"] * len(res), ),
        row_cells("Std. Error", [num(r["peakSe"]) for r in res], ["sig4"] * len(res)),
        row_cells(f"{level * 100:g}% Confidence Interval", [ci(r["peakTotal"], r["peakSe"]) for r in res], ["ci"] * len(res)),
        row_cells("Number of Peaks", [len(r["peaks"]) for r in res], ["int"] * len(res)),
    ]
    npk = max(len(r["peaks"]) for r in res)
    for k in range(npk):
        rows.append(row(f"Peak {k + 1}", section=True))
        for lab, key, fm in (("First X", "firstX", "sig4"), ("Last X", "lastX", "sig4"), ("Peak X", "peakX", "sig4"), ("Peak Y", "peakY", "sig4"), ("Area", "area", "sig4"), ("Std. Error", "se", "sig4")):
            rows.append(row_cells(lab, [num(r["peaks"][k][key]) if k < len(r["peaks"]) else None for r in res], [fm] * len(res)))
        rows.append(row_cells(f"{level * 100:g}% Confidence Interval", [ci(r["peaks"][k]["area"], r["peaks"][k]["se"]) if k < len(r["peaks"]) else None for r in res], ["ci"] * len(res)))
        rows.append(row_cells("%Area", [num(100 * r["peaks"][k]["area"] / r["peakTotal"]) if k < len(r["peaks"]) and r["peakTotal"] else None for r in res], ["sig4"] * len(res)))
    values = {"auc": [{"title": r["title"], "area": num(r["total"]), "se": num(r["se"]), "peaks": len(r["peaks"])} for r in res]}
    return {"tabs": [{"title": "Area under curve", "columns": head, "rows": rows}], "values": values}


# ---------- smooth, differentiate, integrate ----------

def _smooth(xs, ys, k, order):
    """Savitzky-Golay style: fit a polynomial of the given order to the 2k+1 points around each one."""
    n = len(ys)
    out = np.empty(n)
    for i in range(n):
        lo, hi = max(0, i - k), min(n, i + k + 1)
        xx, yy = xs[lo:hi], ys[lo:hi]
        deg = min(order, len(xx) - 1)
        if deg <= 0:
            out[i] = yy.mean()
        else:
            c = np.polyfit(xx - xs[i], yy, deg)
            out[i] = c[-1]
    return out


def run_smooth(data, params):
    kind, x, titles, cols, n = grid(data)
    if kind != "xy":
        raise ValueError("Smooth, differentiate or integrate needs an XY table.")
    what = params.get("what", "smooth")  # smooth | d1 | d2 | integral
    k = int(params.get("neighbors", 0))
    order = int(params.get("order", 0))
    out_cols = []
    xs_all = None
    for c in cols:
        pts = _xy_points(x, c["reps"])
        xs = np.array([p[0] for p in pts])
        ys = np.array([p[1] for p in pts])
        if k > 0 and len(ys) > 2:
            ys = _smooth(xs, ys, k, order)
        if what == "d1":
            ys = np.gradient(ys, xs) if len(ys) > 1 else ys * np.nan
        elif what == "d2":
            ys = np.gradient(np.gradient(ys, xs), xs) if len(ys) > 2 else ys * np.nan
        elif what == "integral":
            ys = np.concatenate([[0.0], np.cumsum(np.diff(xs) * (ys[:-1] + ys[1:]) / 2)]) if len(ys) else ys
        xs_all = xs if xs_all is None else xs_all
        out_cols.append({"title": c["title"], "xs": xs, "ys": ys})
    # one shared X column: the union of every data set's X
    allx = sorted({float(v) for c in out_cols for v in c["xs"]})
    cols2 = []
    for c in out_cols:
        m = {float(a): float(b) for a, b in zip(c["xs"], c["ys"]) if math.isfinite(b)}
        cols2.append({"title": c["title"], "reps": [[m.get(v) for v in allx]]})
    titles2 = [None] * len(allx)
    name = {"smooth": "Smoothed", "d1": "Derivative", "d2": "Second derivative", "integral": "Integral"}[what]
    tabs = result_tabs("xy", allx, titles2, cols2, name, data.get("xTitle") or "X")
    return {"tabs": tabs, "values": {"table": out_table("xy", allx, titles2, cols2, data.get("xTitle"))}}


# ---------- spline and LOWESS ----------

def _lowess(xs, ys, frac):
    try:
        from statsmodels.nonparametric.smoothers_lowess import lowess
        r = lowess(ys, xs, frac=frac, it=3, return_sorted=True)
        return r[:, 0], r[:, 1]
    except Exception:  # pragma: no cover - statsmodels is part of the engine
        raise


def run_spline(data, params):
    kind, x, titles, cols, n = grid(data)
    if kind != "xy":
        raise ValueError("Fit spline or LOWESS needs an XY table.")
    method = params.get("method", "spline")  # spline | smoothing | lowess | pointToPoint
    segments = int(params.get("points", 200))
    frac = {"fine": 0.2, "medium": 0.4, "coarse": 0.67}.get(params.get("lowess", "medium"), 0.4)
    knots = int(params.get("knots", 0))
    curves = []
    for c in cols:
        pts = _xy_points(x, c["reps"])
        # average duplicates of X
        ux = sorted({p[0] for p in pts})
        xs = np.array(ux)
        ys = np.array([np.mean([p[1] for p in pts if p[0] == v]) for v in ux])
        if len(xs) < 3 and method != "pointToPoint":
            raise ValueError(f"{c['title']}: at least three distinct X values are needed.")
        grid_x = np.linspace(xs.min(), xs.max(), max(2, segments))
        if method == "lowess":
            allx = np.array([p[0] for p in pts])
            ally = np.array([p[1] for p in pts])
            lx, ly = _lowess(allx, ally, frac)
            gy = np.interp(grid_x, lx, ly)
        elif method == "smoothing":
            from scipy.interpolate import UnivariateSpline, LSQUnivariateSpline
            if knots >= 1:
                t = np.linspace(xs.min(), xs.max(), knots + 2)[1:-1]
                sp = LSQUnivariateSpline(xs, ys, t, k=3)
            else:
                sp = UnivariateSpline(xs, ys, k=3)
            gy = sp(grid_x)
        elif method == "pointToPoint":
            gy = np.interp(grid_x, xs, ys)
        else:
            from scipy.interpolate import CubicSpline
            gy = CubicSpline(xs, ys, bc_type="natural")(grid_x)
        curves.append({"title": c["title"], "x": [num(v) for v in grid_x], "y": [num(v) for v in gy]})
    head = ["X"] + [c["title"] for c in curves]
    # the results table shows a thinned set of the curve points
    step = max(1, segments // 50)
    rows = []
    for i in range(0, len(curves[0]["x"]), step):
        rows.append(row_cells(f"{curves[0]['x'][i]:.4g}", [c["y"][i] if i < len(c["y"]) else None for c in curves], ["sig4"] * len(curves)))
    cols2 = [{"title": c["title"], "reps": [c["y"]]} for c in curves]
    gx = curves[0]["x"]
    chart = {"kind": "curves", "curves": curves, "points": [{"title": c["title"], "x": [p[0] for p in _xy_points(x, c["reps"])], "y": [p[1] for p in _xy_points(x, c["reps"])]} for c in cols]}
    name = {"spline": "Cubic spline", "smoothing": "Smoothing spline", "lowess": "LOWESS", "pointToPoint": "Point to point"}[method]
    return {"tabs": [{"title": name + " curve", "columns": head, "rows": rows, "chart": chart}],
            "values": {"curves": curves, "table": out_table("xy", gx, [None] * len(gx), cols2, data.get("xTitle"))}}


# ---------- Deming regression ----------

def _deming(x, y, lam):
    """Deming slope and intercept; lam = variance of Y errors / variance of X errors."""
    mx, my = x.mean(), y.mean()
    sxx = ((x - mx) ** 2).sum()
    syy = ((y - my) ** 2).sum()
    sxy = ((x - mx) * (y - my)).sum()
    if sxy == 0:
        return float("nan"), float("nan")
    b = (syy - lam * sxx + math.sqrt((syy - lam * sxx) ** 2 + 4 * lam * sxy ** 2)) / (2 * sxy)
    return b, my - b * mx


def run_deming(data, params):
    kind, x, titles, cols, n = grid(data)
    if kind != "xy":
        raise ValueError("Deming regression needs an XY table.")
    level = float(params.get("ciLevel", 0.95))
    errors = params.get("errors", "equal")  # equal | sd
    sdx = float(params.get("sdX", 1))
    sdy = float(params.get("sdY", 1))
    lam = 1.0 if errors == "equal" else (sdy / sdx) ** 2 if sdx else 1.0
    head = [""] + [c["title"] for c in cols]
    fits = []
    for c in cols:
        pts = [(float(x[i]), float(v)) for r in c["reps"] for i, v in enumerate(r) if x[i] is not None and v is not None]
        if len(pts) < 3:
            raise ValueError(f"{c['title']}: at least three points are needed.")
        X = np.array([p[0] for p in pts])
        Y = np.array([p[1] for p in pts])
        b, a = _deming(X, Y, lam)
        m = len(X)
        # jackknife standard errors (Linnet 1990)
        jb, ja = [], []
        for i in range(m):
            keep = np.arange(m) != i
            bi, ai = _deming(X[keep], Y[keep], lam)
            jb.append(bi)
            ja.append(ai)
        jb, ja = np.array(jb), np.array(ja)
        se_b = math.sqrt((m - 1) / m * ((jb - jb.mean()) ** 2).sum())
        se_a = math.sqrt((m - 1) / m * ((ja - ja.mean()) ** 2).sum())
        df = m - 2
        t = float(stats.t.ppf(1 - (1 - level) / 2, df))
        p_slope = float(2 * stats.t.sf(abs(b / se_b), df)) if se_b > 0 else None
        p_one = float(2 * stats.t.sf(abs((b - 1) / se_b), df)) if se_b > 0 else None
        fits.append({"title": c["title"], "b": b, "a": a, "seb": se_b, "sea": se_a, "t": t, "df": df, "p": p_slope, "p1": p_one, "n": m,
                     "xint": -a / b if b else None, "x": X, "y": Y})
    k = len(fits)
    rows = [
        row("Best-fit values", section=True),
        row_cells("Slope", [num(f["b"]) for f in fits], ["sig4"] * k),
        row_cells("Y-intercept", [num(f["a"]) for f in fits], ["sig4"] * k),
        row_cells("X-intercept", [num(f["xint"]) for f in fits], ["sig4"] * k),
        row_cells("1/slope", [num(1 / f["b"]) if f["b"] else None for f in fits], ["sig4"] * k),
        row("Std. Error", section=True),
        row_cells("Slope", [num(f["seb"]) for f in fits], ["sig4"] * k),
        row_cells("Y-intercept", [num(f["sea"]) for f in fits], ["sig4"] * k),
        row(f"{level * 100:g}% Confidence Intervals", section=True),
        row_cells("Slope", [{"low": num(f["b"] - f["t"] * f["seb"]), "high": num(f["b"] + f["t"] * f["seb"])} for f in fits], ["ci"] * k),
        row_cells("Y-intercept", [{"low": num(f["a"] - f["t"] * f["sea"]), "high": num(f["a"] + f["t"] * f["sea"])} for f in fits], ["ci"] * k),
        row("Is slope significantly non-zero?", section=True),
        row_cells("P value", [num(f["p"]) for f in fits], ["p"] * k),
        row_cells("Deviation from zero?", ["Significant" if f["p"] is not None and f["p"] < 0.05 else "Not significant" for f in fits], ["text"] * k),
        row("Is slope significantly different from 1.0?", section=True),
        row_cells("P value", [num(f["p1"]) for f in fits], ["p"] * k),
        row("Equation", section=True),
        row_cells("", [f"Y = {f['b']:.4g}*X {'+' if f['a'] >= 0 else '-'} {abs(f['a']):.4g}" for f in fits], ["text"] * k),
        row("Data", section=True),
        row_cells("Number of X values", [f["n"] for f in fits], ["int"] * k),
        row_cells("SD ratio (Y error / X error)", [num(math.sqrt(lam))] * k, ["sig4"] * k),
    ]
    chart = {"kind": "lines", "lines": [{"title": f["title"], "slope": num(f["b"]), "intercept": num(f["a"]),
                                         "x": [num(v) for v in f["x"]], "y": [num(v) for v in f["y"]]} for f in fits]}
    return {"tabs": [{"title": "Deming regression", "columns": head, "rows": rows, "chart": chart}],
            "values": {"fits": [{"title": f["title"], "slope": num(f["b"]), "intercept": num(f["a"]), "seSlope": num(f["seb"]), "seIntercept": num(f["sea"])} for f in fits]}}


# ---------- simple logistic regression ----------

def _loglik(b0, b1, x, y):
    eta = b0 + b1 * x
    return float(np.sum(y * eta - np.logaddexp(0, eta)))


def _fit_logistic(x, y):
    b = np.zeros(2)
    X = np.column_stack([np.ones_like(x), x])
    for _ in range(100):
        p = 1 / (1 + np.exp(-(X @ b)))
        w = p * (1 - p)
        g = X.T @ (y - p)
        H = X.T @ (X * w[:, None])
        step = np.linalg.solve(H, g)
        b = b + step
        if np.max(np.abs(step)) < 1e-12:
            break
    p = 1 / (1 + np.exp(-(X @ b)))
    w = p * (1 - p)
    cov = np.linalg.inv(X.T @ (X * w[:, None]))
    return b, cov, p


def _profile_ci(f_max, f_profile, est, se, level):
    """Profile-likelihood interval: where 2*(LLmax - LLprofile) equals the chi-square critical value."""
    crit = float(stats.chi2.ppf(level, 1))

    def g(v):
        return 2 * (f_max - f_profile(v)) - crit

    out = []
    for sgn in (-1, 1):
        far = est + sgn * se
        k = 0
        while g(far) < 0 and k < 60:
            far = est + sgn * se * (2 ** (k + 1))
            k += 1
        try:
            out.append(optimize.brentq(g, est, far, xtol=1e-10) if sgn < 0 else optimize.brentq(g, est, far, xtol=1e-10))
        except ValueError:
            out.append(None)
    lo, hi = out
    return (min(lo, hi) if lo is not None and hi is not None else lo), (max(lo, hi) if lo is not None and hi is not None else hi)


def _auc_delong(scores, y):
    """Area under the ROC curve of the fitted probabilities, with DeLong's standard error."""
    pos = scores[y == 1]
    neg = scores[y == 0]
    n1, n0 = len(pos), len(neg)
    if n1 < 2 or n0 < 2:
        return None, None, None
    v10 = np.array([np.mean((q > neg) + 0.5 * (q == neg)) for q in pos])
    v01 = np.array([np.mean((pos > q) + 0.5 * (pos == q)) for q in neg])
    auc = float(v10.mean())
    se = math.sqrt(v10.var(ddof=1) / n1 + v01.var(ddof=1) / n0)
    zz = (auc - 0.5) / se if se else float("inf")
    return auc, se, float(2 * stats.norm.sf(abs(zz)))


def run_logistic(data, params):
    kind, x, titles, cols, n = grid(data)
    if kind != "xy":
        raise ValueError("Simple logistic regression needs an XY table: X in the X column, 0 or 1 in each Y column.")
    level = float(params.get("ciLevel", 0.95))
    head = [""] + [c["title"] for c in cols]
    fits = []
    for c in cols:
        pairs = [(float(x[i]), float(v)) for r in c["reps"] for i, v in enumerate(r) if x[i] is not None and v is not None]
        skipped = sum(1 for r in c["reps"] for i, v in enumerate(r) if (x[i] is None) != (v is None))
        X = np.array([p[0] for p in pairs])
        Y = np.array([p[1] for p in pairs])
        if len(X) < 3:
            raise ValueError(f"{c['title']}: too few rows.")
        if not np.all((Y == 0) | (Y == 1)):
            raise ValueError(f"{c['title']}: every Y value must be 0 or 1.")
        if Y.min() == Y.max():
            raise ValueError(f"{c['title']}: both 0s and 1s are needed.")
        b, cov, p = _fit_logistic(X, Y)
        b0, b1 = float(b[0]), float(b[1])
        se0, se1 = math.sqrt(cov[0, 0]), math.sqrt(cov[1, 1])
        llmax = _loglik(b0, b1, X, Y)
        p0 = Y.mean()
        ll0 = float(np.sum(Y * math.log(p0) + (1 - Y) * math.log(1 - p0)))
        G = 2 * (llmax - ll0)

        def prof_b1(v):
            r = optimize.minimize_scalar(lambda a: -_loglik(a, v, X, Y), bracket=(b0 - 1, b0 + 1))
            return -r.fun

        def prof_b0(v):
            r = optimize.minimize_scalar(lambda s: -_loglik(v, s, X, Y), bracket=(b1 - 0.5, b1 + 0.5))
            return -r.fun

        x50 = -b0 / b1

        def prof_x50(v):
            # log odds = slope * (X - x50)
            r = optimize.minimize_scalar(lambda s: -_loglik(-s * v, s, X, Y), bracket=(b1 * 0.5, b1 * 1.5))
            return -r.fun

        g = np.array([-1 / b1, b0 / (b1 * b1)])
        se50 = math.sqrt(float(g @ cov @ g))
        ci0 = _profile_ci(llmax, prof_b0, b0, se0, level)
        ci1 = _profile_ci(llmax, prof_b1, b1, se1, level)
        ci50 = _profile_ci(llmax, prof_x50, x50, se50, level)
        auc, auc_se, auc_p = _auc_delong(p, Y)
        tjur = float(p[Y == 1].mean() - p[Y == 0].mean())
        cox = 1 - math.exp(-G / len(X))
        fits.append(dict(title=c["title"], b0=b0, b1=b1, se0=se0, se1=se1, x50=x50, se50=se50, ci0=ci0, ci1=ci1, ci50=ci50,
                         G=G, pG=float(stats.chi2.sf(G, 1)), auc=auc, auc_se=auc_se, auc_p=auc_p, tjur=tjur, cox=cox,
                         dev=-2 * llmax, n=len(X), ones=int(Y.sum()), zeros=int(len(Y) - Y.sum()), rows=n, skipped=skipped,
                         X=X, Y=Y))
    k = len(fits)
    z = float(stats.norm.ppf(1 - (1 - level) / 2))

    def cis(key):
        return [{"low": num(f[key][0]), "high": num(f[key][1])} for f in fits]

    def ecis(key):
        return [{"low": num(math.exp(f[key][0])) if f[key][0] is not None else None, "high": num(math.exp(f[key][1])) if f[key][1] is not None else None} for f in fits]

    S = ["sig4"] * k
    rows = [
        row("Best-fit values", section=True),
        row_cells("β0", [num(f["b0"]) for f in fits], S),
        row_cells("β1", [num(f["b1"]) for f in fits], S),
        row_cells("X at 50%", [num(f["x50"]) for f in fits], S),
        row("Std. Error", section=True),
        row_cells("β0", [num(f["se0"]) for f in fits], S),
        row_cells("β1", [num(f["se1"]) for f in fits], S),
        row_cells("X at 50%", [num(f["se50"]) for f in fits], S),
        row(f"{level * 100:g}% CI (profile likelihood)", section=True),
        row_cells("β0", cis("ci0"), ["ci"] * k),
        row_cells("β1", cis("ci1"), ["ci"] * k),
        row_cells("X at 50%", cis("ci50"), ["ci"] * k),
        row("Odds ratios", section=True),
        row_cells("β0", [num(math.exp(f["b0"])) for f in fits], S),
        row_cells("β1", [num(math.exp(f["b1"])) for f in fits], S),
        row(f"{level * 100:g}% CI (profile likelihood)", section=True),
        row_cells("β0", ecis("ci0"), ["ci"] * k),
        row_cells("β1", ecis("ci1"), ["ci"] * k),
        row("Likelihood ratio test", section=True),
        row_cells("Log-likelihood ratio (G squared)", [num(f["G"]) for f in fits], S),
        row_cells("P value", [num(f["pG"]) for f in fits], ["p"] * k),
        row_cells("Reject Null Hypothesis?", [yes_no(f["pG"] < 0.05) for f in fits], ["text"] * k),
        row_cells("P value summary", [p_summary(f["pG"]) for f in fits], ["text"] * k),
        row("Area under the ROC curve", section=True),
        row_cells("Area", [num(f["auc"]) for f in fits], S),
        row_cells("Std. Error", [num(f["auc_se"]) for f in fits], S),
        row_cells(f"{level * 100:g}% confidence interval", [{"low": num(f["auc"] - z * f["auc_se"]), "high": num(min(1.0, f["auc"] + z * f["auc_se"]))} for f in fits], ["ci"] * k),
        row_cells("P value", [num(f["auc_p"]) for f in fits], ["p"] * k),
        row("Goodness of Fit", section=True),
        row_cells("Tjur's R squared", [num(f["tjur"]) for f in fits], S),
        row_cells("Cox-Snell's R squared", [num(f["cox"]) for f in fits], S),
        row_cells("Model deviance, G squared", [num(f["dev"]) for f in fits], S),
        row("Equation", section=True),
        row_cells("", [f"log odds = {f['b0']:.4g}{'+' if f['b1'] >= 0 else ''}{f['b1']:.4g}*X" for f in fits], ["text"] * k),
        row("Data summary", section=True),
        row_cells("Rows in table", [f["rows"] for f in fits], ["int"] * k),
        row_cells("Rows analyzed (#observations)", [f["n"] for f in fits], ["int"] * k),
        row_cells("Number of 1", [f["ones"] for f in fits], ["int"] * k),
        row_cells("Number of 0", [f["zeros"] for f in fits], ["int"] * k),
        row_cells("#observations/#parameters", [num(f["n"] / 2) for f in fits], S),
    ]
    curves = []
    for f in fits:
        gx = np.linspace(f["X"].min(), f["X"].max(), 200)
        curves.append({"title": f["title"], "x": [num(v) for v in gx], "y": [num(1 / (1 + math.exp(-(f["b0"] + f["b1"] * v)))) for v in gx]})
    chart = {"kind": "curves", "yLabel": "Probability", "curves": curves,
             "points": [{"title": f["title"], "x": [num(v) for v in f["X"]], "y": [num(v) for v in f["Y"]]} for f in fits]}
    values = {"fits": [{"title": f["title"], "b0": num(f["b0"]), "b1": num(f["b1"]), "se0": num(f["se0"]), "se1": num(f["se1"]),
                        "x50": num(f["x50"]), "se50": num(f["se50"]), "ci0": [num(v) for v in f["ci0"]], "ci1": [num(v) for v in f["ci1"]],
                        "ci50": [num(v) for v in f["ci50"]], "G": num(f["G"]), "auc": num(f["auc"]), "aucSe": num(f["auc_se"]),
                        "tjur": num(f["tjur"]), "coxSnell": num(f["cox"]), "deviance": num(f["dev"]), "ones": f["ones"], "zeros": f["zeros"]} for f in fits]}
    return {"tabs": [{"title": "Simple logistic regression", "columns": head, "rows": rows, "chart": chart}], "values": values}


# ---------- row statistics ----------

def run_row_stats(data, params):
    kind, x, titles, cols, n = grid(data)
    scope = params.get("scope", "all")  # all (every value in the row) | each (each data set's replicates)
    level = float(params.get("ciLevel", 0.95))
    stats_wanted = params.get("stats") or ["mean", "sd", "sem", "n"]
    names = {"mean": "Mean", "sd": "SD", "sem": "SEM", "n": "N", "sum": "Sum", "median": "Median", "min": "Minimum", "max": "Maximum", "ci": f"{level * 100:g}% CI", "cv": "CV%"}

    def describe(vals):
        a = np.array(vals, float)
        m = len(a)
        d = {"n": m}
        if m == 0:
            return d
        d["mean"] = float(a.mean())
        d["sum"] = float(a.sum())
        d["median"] = float(np.median(a))
        d["min"], d["max"] = float(a.min()), float(a.max())
        if m > 1:
            d["sd"] = float(a.std(ddof=1))
            d["sem"] = d["sd"] / math.sqrt(m)
            t = float(stats.t.ppf(1 - (1 - level) / 2, m - 1))
            d["ci"] = {"low": d["mean"] - t * d["sem"], "high": d["mean"] + t * d["sem"]}
            d["cv"] = 100 * d["sd"] / d["mean"] if d["mean"] else None
        return d

    groups = [("All data sets", [r for c in cols for r in c["reps"]])] if scope == "all" else [(c["title"], c["reps"]) for c in cols]
    head = [data.get("xTitle") or "X" if kind == "xy" else ""]
    fm = []
    for g, _ in groups:
        for s in stats_wanted:
            head.append(names[s] if len(groups) == 1 else f"{g}: {names[s]}")
            fm.append("int" if s == "n" else ("ci" if s == "ci" else "sig4"))
    rows = []
    out_cols = {g: {s: [] for s in ("mean", "sd", "n")} for g, _ in groups}
    for i in range(n):
        lab = (f"{x[i]:g}" if x is not None and x[i] is not None else (titles[i] or f"Row {i + 1}"))
        cells = []
        empty = True
        for g, reps in groups:
            vals = [r[i] for r in reps if r[i] is not None]
            if vals:
                empty = False
            d = describe(vals)
            for s in stats_wanted:
                v = d.get(s)
                cells.append(v if isinstance(v, dict) else (num(v) if s != "n" else v))
            for s in ("mean", "sd", "n"):
                out_cols[g][s].append(d.get(s))
        if empty and x is None:
            continue
        rows.append(row_cells(lab, cells, fm))
    for c in rows:
        c["cells"] = [{"low": num(v["low"]), "high": num(v["high"])} if isinstance(v, dict) else v for v in c["cells"]]
    # result as a new table of means (one column per group)
    tcols = [{"title": g, "reps": [[num(v) for v in out_cols[g]["mean"]]]} for g, _ in groups]
    tkind = kind if kind in ("xy", "grouped") else "grouped"
    return {"tabs": [{"title": "Row statistics", "columns": head, "rows": rows}],
            "values": {"table": out_table(tkind, x, titles, tcols, data.get("xTitle")),
                       "rows": {g: out_cols[g] for g, _ in groups}}}
