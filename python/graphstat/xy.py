"""XY analyses: simple linear regression (with comparison of slopes and intercepts,
and interpolation of unknowns) and correlation."""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .multcomp import s4


# ---------------------------------------------------------------------------
# Reading an XY table


def _f(v):
    return None if v is None or (isinstance(v, float) and math.isnan(v)) else float(v)


class Series:
    """The points of one data set. Raw replicates become separate points with weight 1.
    Mean/SD/N rows become one point with weight N and add (N-1)*SD^2 to the scatter."""

    def __init__(self, data, col):
        xs = data.get("x") or []
        self.title = col["title"]
        self.x, self.y, self.w = [], [], []
        self.within = 0.0
        self.within_df = 0
        self.unknown_y = []  # (row, y) rows with Y but no X
        self.unknown_x = []  # (row, x) rows with X but no Y
        self.n_x_values = 0
        self.n_values = 0
        self.max_reps = 0
        nrows = len(xs)
        if col.get("summaryRows") is not None:
            rows = col["summaryRows"]
            nrows = max(nrows, len(rows))
            for r in range(nrows):
                x = _f(xs[r]) if r < len(xs) else None
                s = rows[r] if r < len(rows) else None
                if s is None or s.get("mean") is None:
                    if x is not None:
                        self.n_x_values += 1
                        self.unknown_x.append((r, x))
                    continue
                m, sd, n = float(s["mean"]), s.get("sd"), int(s.get("n") or 1)
                if x is None:
                    self.unknown_y.append((r, m))
                    continue
                self.x.append(x)
                self.y.append(m)
                self.w.append(n)
                self.n_x_values += n
                self.n_values += n
                self.max_reps = max(self.max_reps, n)
                if sd is not None and n > 1:
                    self.within += (n - 1) * float(sd) ** 2
                    self.within_df += n - 1
        else:
            reps = col.get("reps") or [col.get("aligned") or []]
            self.max_reps = len(reps)
            nrows = max([nrows] + [len(r) for r in reps])
            for r in range(nrows):
                x = _f(xs[r]) if r < len(xs) else None
                ys = [_f(rep[r]) if r < len(rep) else None for rep in reps]
                present = [v for v in ys if v is not None]
                if x is None:
                    if present:
                        self.unknown_y.append((r, float(np.mean(present))))
                    continue
                self.n_x_values += len(reps)
                if not present:
                    self.unknown_x.append((r, x))
                    continue
                for v in present:
                    self.x.append(x)
                    self.y.append(v)
                    self.w.append(1)
                    self.n_values += 1
        self.x = np.array(self.x, dtype=float)
        self.y = np.array(self.y, dtype=float)
        self.w = np.array(self.w, dtype=float)

    @property
    def N(self):
        return float(self.w.sum())


def residual_tab(data, sets):
    """A residual plot tab: each point's residual (Y - fitted Y) against X, with a summary table."""
    rows = []
    for title, x, r in sets:
        r = np.asarray(r, dtype=float)
        ok = np.isfinite(r)
        rows.append(row_cells(title, [int(ok.sum()), num(float(np.mean(r[ok]))) if ok.any() else None,
                                      num(float(np.sqrt(np.mean(r[ok] ** 2)))) if ok.any() else None,
                                      num(float(np.max(np.abs(r[ok])))) if ok.any() else None], ["int", "sig4", "sig4", "sig4"]))
    chart = {"kind": "residuals", "sets": [{"title": t, "x": [float(v) for v in x], "r": [float(v) if np.isfinite(v) else None for v in r]}
                                          for t, x, r in sets]}
    return {"title": "Residual plot", "columns": ["Residuals", "N", "Mean", "RMS", "Largest |residual|"], "rows": rows, "chart": chart}


def series_list(data):
    return [Series(data, c) for c in data["columns"]]


# ---------------------------------------------------------------------------
# Linear regression


def _line(s, through_origin=False):
    x, y, w = s.x, s.y, s.w
    N = w.sum()
    if len(x) < 2 or N < 3:
        raise ValueError(f'"{s.title}" needs at least three points for linear regression.')
    if through_origin:
        sxx0 = np.sum(w * x * x)
        m = float(np.sum(w * x * y) / sxx0)
        a = 0.0
        resid = y - m * x
        ss = float(np.sum(w * resid ** 2)) + s.within
        df = N - 1
        sy = math.sqrt(ss / df)
        se_m = sy / math.sqrt(sxx0)
        se_a = None
        sstot = float(np.sum(w * y * y)) + s.within
        xbar = float(np.sum(w * x) / N)
        sxx = float(np.sum(w * (x - xbar) ** 2))
    else:
        xbar = float(np.sum(w * x) / N)
        ybar = float(np.sum(w * y) / N)
        sxx = float(np.sum(w * (x - xbar) ** 2))
        if sxx == 0:
            raise ValueError(f'All X values of "{s.title}" are the same, so no line can be fit.')
        m = float(np.sum(w * (x - xbar) * (y - ybar)) / sxx)
        a = ybar - m * xbar
        resid = y - (a + m * x)
        ss = float(np.sum(w * resid ** 2)) + s.within
        df = N - 2
        sy = math.sqrt(ss / df) if df > 0 else math.nan
        se_m = sy / math.sqrt(sxx)
        se_a = sy * math.sqrt(1 / N + xbar ** 2 / sxx)
        sstot = float(np.sum(w * (y - ybar) ** 2)) + s.within
    return {"m": m, "a": a, "ss": ss, "df": df, "sy": sy, "se_m": se_m, "se_a": se_a, "N": N, "xbar": xbar,
            "sxx": sxx, "sstot": sstot}


def _x_intercept_ci(L, tc):
    """Range of X where the confidence band of the line includes Y = 0."""
    m, a, sy, N, xbar, sxx = L["m"], L["a"], L["sy"], L["N"], L["xbar"], L["sxx"]
    # (a + m x)^2 = tc^2 sy^2 (1/N + (x - xbar)^2 / sxx)
    k = tc * tc * sy * sy
    A = m * m - k / sxx
    B = 2 * a * m + 2 * k * xbar / sxx
    C = a * a - k * (1 / N + xbar * xbar / sxx)
    if A <= 0:
        return None, None
    disc = B * B - 4 * A * C
    if disc < 0:
        return None, None
    r1 = (-B - math.sqrt(disc)) / (2 * A)
    r2 = (-B + math.sqrt(disc)) / (2 * A)
    return min(r1, r2), max(r1, r2)


def _eq(m, a):
    if a == 0:
        return f"Y = {s4(m)}*X"
    return f"Y = {s4(m)}*X {'-' if a < 0 else '+'} {s4(abs(a))}"


def run_linear(data, params):
    level = float(params.get("ciLevel", 0.95))
    origin = bool(params.get("throughOrigin", False))
    compare = bool(params.get("compare", True))
    interpolate = bool(params.get("interpolate", True))
    ser = series_list(data)
    if not ser:
        raise ValueError("Choose at least one data set.")
    titles = [s.title for s in ser]
    fits, cells = [], {k: [] for k in ("m", "a", "x0", "inv", "se_m", "se_a", "ci_m", "ci_a", "ci_x0", "r2", "sy", "F", "dfs", "p",
                                         "dev", "eq", "nx", "reps", "nv", "miss")}
    for s in ser:
        L = _line(s, origin)
        fits.append(L)
        tc = float(stats.t.ppf(0.5 + level / 2, L["df"]))
        x0 = -L["a"] / L["m"] if L["m"] != 0 else None
        r2 = 1 - L["ss"] / L["sstot"] if L["sstot"] > 0 else None
        F = (L["sstot"] - L["ss"]) / (L["ss"] / L["df"]) if L["ss"] > 0 else math.inf
        p = float(stats.f.sf(F, 1, L["df"])) if math.isfinite(F) else 0.0
        L.update(r2=r2, F=F, p=p, x0=x0)
        cells["m"].append(num(L["m"]))
        cells["a"].append(num(L["a"]))
        cells["x0"].append(num(x0))
        cells["inv"].append(num(1 / L["m"]) if L["m"] else None)
        cells["se_m"].append(num(L["se_m"]))
        cells["se_a"].append(num(L["se_a"]))
        cells["ci_m"].append({"low": num(L["m"] - tc * L["se_m"]), "high": num(L["m"] + tc * L["se_m"])})
        cells["ci_a"].append({"low": num(L["a"] - tc * L["se_a"]), "high": num(L["a"] + tc * L["se_a"])} if L["se_a"] else None)
        lo, hi = _x_intercept_ci(L, tc) if not origin else (None, None)
        cells["ci_x0"].append({"low": num(lo), "high": num(hi)} if lo is not None else "Very wide")
        L.update(ciLow=cells["ci_m"][-1]["low"], ciHigh=cells["ci_m"][-1]["high"], x0Low=lo, x0High=hi)
        cells["r2"].append(num(r2))
        cells["sy"].append(num(L["sy"]))
        cells["F"].append(num(F))
        cells["dfs"].append(f"1, {int(L['df']) if float(L['df']).is_integer() else s4(L['df'])}")
        cells["p"].append(num(p))
        cells["dev"].append("Significant" if p < 0.05 else "Not significant")
        cells["eq"].append(_eq(L["m"], L["a"]))
        cells["nx"].append(s.n_x_values)
        cells["reps"].append(s.max_reps)
        cells["nv"].append(s.n_values)
        cells["miss"].append(max(0, s.n_x_values - s.n_values))
    pct = f"{level * 100:g}%"
    rows = [
        row("Best-fit values", section=True),
        row("Slope", *cells["m"], fmt="sig4"),
        row("Y-intercept", *cells["a"], fmt="sig4"),
        row("X-intercept", *cells["x0"], fmt="sig4"),
        row("1/slope", *cells["inv"], fmt="sig4"),
        row("Std. Error", section=True),
        row("Slope", *cells["se_m"], fmt="sig4"),
    ]
    if not origin:
        rows.append(row("Y-intercept", *cells["se_a"], fmt="sig4"))
    rows += [
        row(f"{pct} Confidence Intervals", section=True),
        row("Slope", *cells["ci_m"], fmt="ci"),
    ]
    if not origin:
        rows += [row("Y-intercept", *cells["ci_a"], fmt="ci"), row("X-intercept", *cells["ci_x0"], fmt="ci")]
    rows += [
        row("Goodness of Fit", section=True),
        row("R squared", *cells["r2"], fmt="sig4"),
        row("Sy.x", *cells["sy"], fmt="sig4"),
        row("Is slope significantly non-zero?", section=True),
        row("F", *cells["F"], fmt="sig4"),
        row("DFn, DFd", *cells["dfs"], fmt="text"),
        row("P value", *cells["p"], fmt="p"),
        row("Deviation from zero?", *cells["dev"], fmt="text"),
        row("Equation", section=True),
        row("Equation", *cells["eq"], fmt="text"),
        row("Data", section=True),
        row("Number of X values", *cells["nx"], fmt="int"),
        row("Maximum number of Y replicates", *cells["reps"], fmt="int"),
        row("Total number of values", *cells["nv"], fmt="int"),
        row("Number of missing values", *cells["miss"], fmt="int"),
    ]
    tabs = [{"title": "Linear regression", "columns": ["", *titles], "rows": rows}]
    values = {"fits": [{"slope": L["m"], "intercept": L["a"], "seSlope": L["se_m"], "seIntercept": L["se_a"], "r2": L["r2"],
                        "sy": L["sy"], "F": L["F"], "p": L["p"], "df": L["df"], "ss": L["ss"], "x0": L["x0"], "x0Low": L["x0Low"],
                        "x0High": L["x0High"], "ciSlope": [L["ciLow"], L["ciHigh"]]} for L in fits]}
    values["curves"] = []
    for s, L in zip(ser, fits):
        lo, hi = float(np.min(s.x)), float(np.max(s.x))
        # The line is drawn along a grid so that its confidence and prediction bands can curve.
        xs = np.linspace(lo, hi, 80) if hi > lo else np.array([lo, lo + 1])
        ys = L["a"] + L["m"] * xs
        curve = {"kind": "points", "x": [float(v) for v in xs], "y": [float(v) for v in ys]}
        if L["df"] > 0 and L["sxx"] > 0 and math.isfinite(L["sy"]):
            tc = float(stats.t.ppf(0.5 + level / 2, L["df"]))
            se = L["sy"] * np.sqrt(1 / L["N"] + (xs - L["xbar"]) ** 2 / L["sxx"])
            sp = L["sy"] * np.sqrt(1 + 1 / L["N"] + (xs - L["xbar"]) ** 2 / L["sxx"])
            curve.update({
                "lo": [float(v) for v in ys - tc * se],
                "hi": [float(v) for v in ys + tc * se],
                "plo": [float(v) for v in ys - tc * sp],
                "phi": [float(v) for v in ys + tc * sp],
            })
        values["curves"].append(curve)

    if params.get("residuals", True):
        tabs.append(residual_tab(data, [(s.title, s.x, s.y - (L["a"] + L["m"] * s.x)) for s, L in zip(ser, fits)]))

    if compare and len(ser) >= 2 and not origin:
        cmp_rows, cmp = _compare_lines(ser, fits)
        tabs.append({"title": "Compare lines", "columns": ["", "Value"], "rows": cmp_rows})
        values["compare"] = cmp

    if interpolate:
        irows = []
        unknowns = []
        for s, L in zip(ser, fits):
            for r, yv in s.unknown_y:
                xv = (yv - L["a"]) / L["m"] if L["m"] else None
                label = _row_label(data, r)
                irows.append(row_cells(f"{label} ({s.title})", [num(xv), num(yv)], ["sig4", "sig4"]))
                unknowns.append({"set": s.title, "row": r, "x": num(xv), "y": yv})
        if irows:
            tabs.append({"title": "Interpolated X values", "columns": ["", f"{data.get('xTitle') or 'X'} (interpolated)", "Y (entered)"],
                         "rows": irows})
            values["interpolated"] = unknowns
    return {"tabs": tabs, "values": values}


def _row_label(data, r):
    t = data.get("rowTitles") or []
    return t[r] if r < len(t) and t[r] else f"Row {r + 1}"


def _compare_lines(ser, fits):
    """Analysis of covariance: are the slopes equal? If so, are the intercepts (elevations) equal?"""
    ss_sep = sum(L["ss"] for L in fits)
    df_sep = sum(L["df"] for L in fits)
    k = len(ser)
    # common slope, separate intercepts
    sxx = sum(L["sxx"] for L in fits)
    sxy = sum(float(np.sum(s.w * (s.x - L["xbar"]) * (s.y - (L["a"] + L["m"] * L["xbar"])))) for s, L in zip(ser, fits))
    m_c = sxy / sxx
    ss_common = 0.0
    for s, L in zip(ser, fits):
        ybar = L["a"] + L["m"] * L["xbar"]
        a_i = ybar - m_c * L["xbar"]
        ss_common += float(np.sum(s.w * (s.y - a_i - m_c * s.x) ** 2)) + s.within
    df_common = df_sep + (k - 1)
    F_s = ((ss_common - ss_sep) / (k - 1)) / (ss_sep / df_sep)
    p_s = float(stats.f.sf(F_s, k - 1, df_sep))
    rows = [
        row("Are the slopes equal?", section=True),
        row("F (DFn, DFd)", f"{s4(F_s)} ({k - 1}, {int(df_sep) if float(df_sep).is_integer() else s4(df_sep)})", fmt="text"),
        row("P value", num(p_s), fmt="p"),
        row("P value summary", p_summary(p_s), fmt="text"),
        row("Slopes significantly different?", "Yes" if p_s < 0.05 else "No", fmt="text"),
    ]
    out = {"slopesF": F_s, "slopesP": p_s, "slopesDf": [k - 1, df_sep]}
    if p_s < 0.05:
        rows.append(row("Intercepts", "Not compared, because the slopes differ", fmt="text"))
    else:
        # one line through everything, with the common slope
        allx = np.concatenate([s.x for s in ser])
        ally = np.concatenate([s.y for s in ser])
        allw = np.concatenate([s.w for s in ser])
        within = sum(s.within for s in ser)
        N = allw.sum()
        xb = np.sum(allw * allx) / N
        yb = np.sum(allw * ally) / N
        m1 = np.sum(allw * (allx - xb) * (ally - yb)) / np.sum(allw * (allx - xb) ** 2)
        ss_one = float(np.sum(allw * (ally - (yb - m1 * xb) - m1 * allx) ** 2)) + within
        F_i = ((ss_one - ss_common) / (k - 1)) / (ss_common / df_common)
        p_i = float(stats.f.sf(F_i, k - 1, df_common))
        rows += [
            row("Are the elevations or intercepts equal?", section=True),
            row("F (DFn, DFd)", f"{s4(F_i)} ({k - 1}, {int(df_common) if float(df_common).is_integer() else s4(df_common)})", fmt="text"),
            row("P value", num(p_i), fmt="p"),
            row("P value summary", p_summary(p_i), fmt="text"),
            row("Intercepts significantly different?", "Yes" if p_i < 0.05 else "No", fmt="text"),
            row("Pooled slope", num(m_c), fmt="sig4"),
        ]
        out.update(interceptsF=F_i, interceptsP=p_i, pooledSlope=m_c)
    return rows, out


# ---------------------------------------------------------------------------
# Correlation


def _pairs_xy(data):
    """X against each Y data set (each replicate is its own pair)."""
    xs = data.get("x") or []
    out = []
    for c in data["columns"]:
        reps = c.get("reps") or [c.get("aligned") or []]
        X, Y = [], []
        for rep in reps:
            for r in range(min(len(xs), len(rep))):
                x, y = _f(xs[r]), _f(rep[r])
                if x is not None and y is not None:
                    X.append(x)
                    Y.append(y)
        out.append((f"{data.get('xTitle') or 'X'} vs. {c['title']}", np.array(X), np.array(Y)))
    return out


def _pairs_columns(data):
    cols = data["columns"]
    out = []
    for i in range(len(cols)):
        for j in range(i + 1, len(cols)):
            a, b = cols[i].get("aligned") or [], cols[j].get("aligned") or []
            X, Y = [], []
            for r in range(min(len(a), len(b))):
                x, y = _f(a[r]), _f(b[r])
                if x is not None and y is not None:
                    X.append(x)
                    Y.append(y)
            out.append((f"{cols[i]['title']} vs. {cols[j]['title']}", np.array(X), np.array(Y)))
    return out


def run_correlation(data, params):
    method = params.get("method", "pearson")  # pearson | spearman
    tails = int(params.get("tails", 2))
    level = float(params.get("ciLevel", 0.95))
    pairs = _pairs_xy(data) if data.get("kind") == "xy" else _pairs_columns(data)
    if not pairs:
        raise ValueError("Choose at least two data sets to correlate.")
    names, rs, cis, r2s, ps, ns = [], [], [], [], [], []
    for name, X, Y in pairs:
        n = len(X)
        names.append(name)
        ns.append(n)
        if n < 3 or np.std(X) == 0 or np.std(Y) == 0:
            rs.append(None)
            cis.append(None)
            r2s.append(None)
            ps.append(None)
            continue
        if method == "spearman":
            r = float(stats.spearmanr(X, Y).statistic)
        else:
            r = float(np.corrcoef(X, Y)[0, 1])
        r = max(-1.0, min(1.0, r))
        if abs(r) < 1:
            t = r * math.sqrt((n - 2) / (1 - r * r))
            p = float(2 * stats.t.sf(abs(t), n - 2)) if tails == 2 else float(stats.t.sf(abs(t), n - 2))
        else:
            p = 0.0
        if n > 3 and abs(r) < 1:
            z = math.atanh(r)
            se = 1 / math.sqrt(n - 3) if method == "pearson" else math.sqrt(1.06 / (n - 3))
            zc = float(stats.norm.ppf(0.5 + level / 2))
            ci = {"low": math.tanh(z - zc * se), "high": math.tanh(z + zc * se)}
        else:
            ci = None
        rs.append(r)
        cis.append(ci)
        r2s.append(r * r)
        ps.append(p)
    lab = "Pearson r" if method == "pearson" else "Spearman r"
    rows = [
        row(lab, section=True),
        row("r", *rs, fmt="sig4"),
        row(f"{level * 100:g}% confidence interval", *cis, fmt="ci"),
    ]
    if method == "pearson":
        rows.append(row("R squared", *r2s, fmt="sig4"))
    rows += [
        row("P value", section=True),
        row("P (two-tailed)" if tails == 2 else "P (one-tailed)", *ps, fmt="p"),
        row("P value summary", *[p_summary(p) if p is not None else "" for p in ps], fmt="text"),
        row("Significant? (alpha = 0.05)", *["" if p is None else ("Yes" if p < 0.05 else "No") for p in ps], fmt="text"),
        row("Data", section=True),
        row("Number of XY pairs", *ns, fmt="int"),
    ]
    return {"tabs": [{"title": "Correlation", "columns": ["", *names], "rows": rows}],
            "values": {"r": rs, "p": ps, "n": ns, "ci": cis, "names": names}}
