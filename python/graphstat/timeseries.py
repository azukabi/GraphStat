"""0.29: readings taken in order.

A series of readings taken one after another is not a bag of independent numbers: today looks like
yesterday. These four analyses say how strongly, what shape the year has, where the series changed
and where it is heading.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .transforms import grid


def _series(data, params):
    """The chosen column as a series in order, with its times."""
    kind, x, titles, cols, n = grid(data)
    if not cols:
        raise ValueError("Choose the column of readings.")
    which = int(params.get("column", 0))
    which = which if 0 <= which < len(cols) else 0
    col = cols[which]
    ys, ts = [], []
    for i in range(n):
        vals = [r[i] for r in col["reps"] if r[i] is not None]
        if not vals:
            continue
        t = x[i] if x and x[i] is not None else i + 1
        ys.append(float(np.mean(vals)))
        ts.append(float(t))
    if len(ys) < 6:
        raise ValueError("A series needs at least six readings in order.")
    order = np.argsort(np.array(ts))
    return np.array(ts)[order], np.array(ys)[order], col["title"] or "Reading"


def _acf(y, lags):
    """Autocorrelation at each lag: how much a reading still looks like one k steps back."""
    y = y - y.mean()
    denom = float(y @ y)
    out = []
    for k in range(1, lags + 1):
        out.append(float(y[k:] @ y[:-k]) / denom if denom else float("nan"))
    return out


def _pacf(y, lags):
    """Partial autocorrelation, by the Durbin-Levinson recursion: the part of a lag that is not
    already explained by the shorter lags."""
    r = [1.0] + _acf(y, lags)
    phi = np.zeros((lags + 1, lags + 1))
    out = []
    v = r[0]
    for k in range(1, lags + 1):
        acc = r[k] - sum(phi[k - 1][j] * r[k - j] for j in range(1, k))
        denom = v if k == 1 else v
        pk = acc / denom if denom else 0.0
        phi[k][k] = pk
        for j in range(1, k):
            phi[k][j] = phi[k - 1][j] - pk * phi[k - 1][k - j]
        v = v * (1 - pk * pk)
        out.append(float(pk))
    return out


def run_acf(data, params):
    """How much each reading still looks like the ones before it."""
    t, y, title = _series(data, params)
    n = len(y)
    lags = int(params.get("lags", 0)) or min(20, max(4, n // 3))
    lags = max(1, min(lags, n - 2))
    ac = _acf(y, lags)
    pac = _pacf(y, lags)
    band = 1.96 / math.sqrt(n)
    rows = []
    for k in range(lags):
        rows.append(row_cells(f"{k + 1}", [num(ac[k]), num(pac[k]), "Yes" if abs(ac[k]) > band else ""], ["dec3", "dec3", None]))
    # Ljung-Box: are the first few lags together more than chance?
    h = min(lags, max(1, n // 5))
    q = n * (n + 2) * sum(ac[k] ** 2 / (n - k - 1) for k in range(h))
    p = float(stats.chi2.sf(q, h))
    summary = [
        row("Readings", num(n), fmt="int", section="Is there any memory in this series?"),
        row("Lags looked at together", num(h), fmt="int"),
        row_cells("Ljung-Box test", [num(q), num(p)], ["dec3", "p"]),
        row("Reading", "A small P value means the series carries memory: the readings are not independent, so tests that assume they are will mislead."
            if p < 0.05 else "No memory worth speaking of: the readings behave like independent draws."),
        row("Band for chance (±)", num(band), fmt="dec3"),
    ]
    chart = {"kind": "acf", "label": "Autocorrelation", "band": num(band),
             "bars": [{"lag": k + 1, "value": num(ac[k])} for k in range(lags)]}
    return {"tabs": [
        {"title": "Memory in the series", "columns": ["", "Statistic", "P value", ""], "rows": summary, "chart": chart},
        {"title": "Lag by lag", "columns": ["Lag", "Autocorrelation", "Partial", "Beyond chance?"], "rows": rows},
    ], "values": {"acf": [num(v) for v in ac], "pacf": [num(v) for v in pac], "band": num(band),
                  "ljungBox": num(q), "p": num(p), "n": n, "title": title}}


def _moving_average(y, period):
    """A centred moving average: the trend with the season averaged out."""
    out = np.full(len(y), np.nan)
    half = period // 2
    for i in range(len(y)):
        lo, hi = i - half, i + half + 1
        if lo < 0 or hi > len(y):
            continue
        w = np.ones(hi - lo)
        if period % 2 == 0:
            w[0] = w[-1] = 0.5
        out[i] = float(np.sum(y[lo:hi] * w) / np.sum(w))
    return out


def run_decompose(data, params):
    """Split a series into its trend, the shape that repeats, and what is left."""
    t, y, title = _series(data, params)
    period = int(params.get("period", 12))
    if period < 2:
        raise ValueError("The season has to be at least two readings long.")
    if len(y) < 2 * period:
        raise ValueError(f"A season of {period} readings needs at least {2 * period} readings to find it.")
    multiplicative = str(params.get("kind", "additive")) == "multiplicative"
    if multiplicative and np.any(y <= 0):
        raise ValueError("A multiplicative split needs every reading to be above zero.")
    work = np.log(y) if multiplicative else y
    trend = _moving_average(work, period)
    detr = work - trend
    season = np.zeros(period)
    for k in range(period):
        vals = detr[k::period]
        vals = vals[~np.isnan(vals)]
        season[k] = float(np.mean(vals)) if len(vals) else 0.0
    season -= season.mean()
    seasonal = np.array([season[i % period] for i in range(len(y))])
    remainder = work - trend - seasonal
    strength_s = max(0.0, 1 - float(np.nanvar(remainder)) / float(np.nanvar(remainder + seasonal))) if np.nanvar(remainder + seasonal) else 0.0
    strength_t = max(0.0, 1 - float(np.nanvar(remainder)) / float(np.nanvar(remainder + (trend - np.nanmean(trend))))) if np.nanvar(remainder + (trend - np.nanmean(trend))) else 0.0
    back = (lambda v: np.exp(v)) if multiplicative else (lambda v: v)
    rows = [
        row("Season length (readings)", num(period), fmt="int", section="What the series is made of"),
        row("How it was split", "Multiplicative (on the log scale)" if multiplicative else "Additive"),
        row("Strength of the trend (0 to 1)", num(strength_t), fmt="dec3"),
        row("Strength of the season (0 to 1)", num(strength_s), fmt="dec3"),
        row("Biggest season effect", f"position {int(np.argmax(season)) + 1} (+{back(season.max()) if multiplicative else season.max():.4g}{'×' if multiplicative else ''})"),
        row("Smallest season effect", f"position {int(np.argmin(season)) + 1} ({back(season.min()) if multiplicative else season.min():.4g}{'×' if multiplicative else ''})"),
        row("Reading", "A strength near 1 means that part explains most of the movement; near 0 means it is hardly there."),
    ]
    srows = [row_cells(f"{k + 1}", [num(float(back(season[k]) if multiplicative else season[k]))], ["sig4"]) for k in range(period)]
    fin = lambda arr: [num(None if (isinstance(v, float) and math.isnan(v)) else float(v)) for v in arr]
    chart = {"kind": "curves", "xLabel": "Time", "yLabel": title,
             "curves": [{"title": "Reading", "x": [num(v) for v in t.tolist()], "y": fin(y)},
                        {"title": "Trend", "x": [num(v) for v in t.tolist()], "y": fin(back(trend) if multiplicative else trend)}]}
    return {"tabs": [
        {"title": "Trend and season", "columns": ["", "", "", ""], "rows": rows, "chart": chart},
        {"title": "The season", "columns": ["Position in the season", "Effect"], "rows": srows},
    ], "values": {"period": period, "trendStrength": num(strength_t), "seasonStrength": num(strength_s),
                  "season": [num(float(v)) for v in season.tolist()], "multiplicative": multiplicative}}


def _best_split(y):
    """The split that leaves the least scatter, and how much better it is than no split."""
    n = len(y)
    best = None
    total = float(np.sum((y - y.mean()) ** 2))
    cs = np.cumsum(y)
    cs2 = np.cumsum(y * y)
    for k in range(2, n - 1):
        s1, s12 = cs[k - 1], cs2[k - 1]
        s2, s22 = cs[-1] - s1, cs2[-1] - s12
        ss = (s12 - s1 * s1 / k) + (s22 - s2 * s2 / (n - k))
        if best is None or ss < best[1]:
            best = (k, ss)
    if best is None:
        return None
    k, ss = best
    return {"at": k, "ss": ss, "gain": total - ss, "total": total}


def _segments(y, alpha, min_len, depth=0):
    """Split, then split the pieces, as long as each split is worth more than chance."""
    n = len(y)
    if n < max(6, 2 * min_len) or depth > 6:
        return []
    best = _best_split(y)
    if not best or best["at"] < min_len or n - best["at"] < min_len:
        return []
    # Compare the two-mean model with the one-mean model.
    df2 = n - 2
    f = (best["gain"] / 1) / (best["ss"] / df2) if best["ss"] > 0 and df2 > 0 else float("inf")
    # Looking for the best of many splits inflates F; the usual correction is to ask more of it.
    p = float(stats.f.sf(f, 1, df2)) * max(1, n - 3)
    if p > alpha:
        return []
    k = best["at"]
    left = _segments(y[:k], alpha, min_len, depth + 1)
    right = [i + k for i in _segments(y[k:], alpha, min_len, depth + 1)]
    return sorted(left + [k] + right)


def run_changepoint(data, params):
    """Where the series changed level."""
    t, y, title = _series(data, params)
    alpha = float(params.get("alpha", 0.05))
    min_len = max(2, int(params.get("minSegment", 3)))
    cuts = _segments(y, alpha, min_len)
    bounds = [0] + cuts + [len(y)]
    rows = []
    for i in range(len(bounds) - 1):
        a, b = bounds[i], bounds[i + 1]
        seg = y[a:b]
        rows.append(row_cells(f"{t[a]:g} to {t[b - 1]:g}", [num(len(seg)), num(float(seg.mean())), num(float(seg.std(ddof=1)) if len(seg) > 1 else None)], ["int", "sig4", "sig4"]))
    summary = [
        row("Changes found", num(len(cuts)), fmt="int", section="Did the series change?"),
        row("Where", ", ".join(f"{t[k]:g}" for k in cuts) if cuts else "Nowhere: one level fits the whole series"),
        row("Level before the first change", num(float(y[: bounds[1]].mean())), fmt="sig4") if cuts else row("Level", num(float(y.mean())), fmt="sig4"),
        row("Level after the last change", num(float(y[bounds[-2]:].mean())), fmt="sig4") if cuts else row("Spread", num(float(y.std(ddof=1))), fmt="sig4"),
        row("Reading", "Each split had to beat what the best of many splits would manage by chance alone, so these are the changes worth believing."),
    ]
    steps = np.concatenate([np.full(bounds[i + 1] - bounds[i], float(y[bounds[i]:bounds[i + 1]].mean())) for i in range(len(bounds) - 1)])
    chart = {"kind": "curves", "xLabel": "Time", "yLabel": title,
             "curves": [{"title": "Reading", "x": [num(v) for v in t.tolist()], "y": [num(v) for v in y.tolist()]},
                        {"title": "Level", "x": [num(v) for v in t.tolist()], "y": [num(v) for v in steps.tolist()]}]}
    return {"tabs": [
        {"title": "Changes", "columns": ["", "", "", ""], "rows": summary, "chart": chart},
        {"title": "Stretches", "columns": ["From - to", "Readings", "Mean", "SD"], "rows": rows},
    ], "values": {"changes": [num(float(t[k])) for k in cuts], "count": len(cuts),
                  "means": [num(float(y[bounds[i]:bounds[i + 1]].mean())) for i in range(len(bounds) - 1)]}}


def _holt_winters(y, period, seasonal, horizon):
    """Exponential smoothing with a level, a slope and, if asked, a season."""
    n = len(y)

    def fit(pars):
        a, b, g = pars
        level = float(np.mean(y[:period])) if seasonal else float(y[0])
        trend = float((y[min(period, n - 1)] - y[0]) / max(1, min(period, n - 1)))
        season = [float(y[i] - level) for i in range(period)] if seasonal else [0.0] * max(period, 1)
        err = 0.0
        fitted = []
        for i in range(n):
            s = season[i % len(season)] if seasonal else 0.0
            pred = level + trend + s
            fitted.append(pred)
            e = y[i] - pred
            err += e * e
            new_level = a * (y[i] - s) + (1 - a) * (level + trend)
            trend = b * (new_level - level) + (1 - b) * trend
            if seasonal:
                season[i % len(season)] = g * (y[i] - new_level) + (1 - g) * s
            level = new_level
        return err, level, trend, season, np.array(fitted)

    from scipy import optimize
    best = optimize.minimize(lambda p: fit(np.clip(p, 0.01, 0.99))[0], [0.3, 0.1, 0.1] if seasonal else [0.3, 0.1, 0.0],
                             bounds=[(0.01, 0.99)] * 3, method="L-BFGS-B")
    pars = np.clip(best.x, 0.01, 0.99)
    err, level, trend, season, fitted = fit(pars)
    resid = y - fitted
    sd = float(np.std(resid[max(1, period):], ddof=1)) if n > period + 2 else float(np.std(resid, ddof=1))
    ahead = []
    for h in range(1, horizon + 1):
        s = season[(n + h - 1) % len(season)] if seasonal else 0.0
        ahead.append(level + h * trend + s)
    return {"pars": pars.tolist(), "fitted": fitted, "forecast": np.array(ahead), "sd": sd, "resid": resid}


def run_forecast(data, params):
    """Where the series is heading, and how sure that is."""
    t, y, title = _series(data, params)
    horizon = max(1, int(params.get("horizon", 6)))
    period = int(params.get("period", 0))
    seasonal = bool(params.get("seasonal", False)) and period >= 2 and len(y) >= 2 * period
    if bool(params.get("seasonal", False)) and not seasonal:
        raise ValueError("A seasonal forecast needs a season length of at least two and twice that many readings.")
    fit = _holt_winters(y, period if seasonal else 1, seasonal, horizon)
    step = float(np.median(np.diff(t))) if len(t) > 1 else 1.0
    future_t = [float(t[-1] + step * (h + 1)) for h in range(horizon)]
    z = float(stats.norm.isf((1 - float(params.get("level", 0.95))) / 2))
    lo = [float(v - z * fit["sd"] * math.sqrt(h + 1)) for h, v in enumerate(fit["forecast"])]
    hi = [float(v + z * fit["sd"] * math.sqrt(h + 1)) for h, v in enumerate(fit["forecast"])]
    rows = [row_cells(f"{future_t[h]:g}", [num(float(fit["forecast"][h])), num(lo[h]), num(hi[h])], ["sig4", "sig4", "sig4"]) for h in range(horizon)]
    mape = float(np.mean(np.abs(fit["resid"][1:] / y[1:]))) * 100 if np.all(y[1:] != 0) else float("nan")
    summary = [
        row("Readings used", num(len(y)), fmt="int", section="How well the past is followed"),
        row("Season", f"{period} readings" if seasonal else "None used"),
        row("How fast it forgets (level)", num(fit["pars"][0]), fmt="dec3"),
        row("How fast the slope changes", num(fit["pars"][1]), fmt="dec3"),
        row("Typical miss on the past readings (SD)", num(fit["sd"]), fmt="sig4"),
        row("Typical miss as a per cent", num(mape), fmt="dec2"),
        row("Reading", "The interval widens the further ahead it goes, because each step adds its own uncertainty. It does not allow for the pattern itself changing."),
    ]
    chart = {"kind": "curves", "xLabel": "Time", "yLabel": title,
             "curves": [{"title": "Reading", "x": [num(v) for v in t.tolist()], "y": [num(v) for v in y.tolist()]},
                        {"title": "Followed", "x": [num(v) for v in t.tolist()], "y": [num(float(v)) for v in fit["fitted"].tolist()]},
                        {"title": "Ahead", "x": [num(v) for v in future_t], "y": [num(float(v)) for v in fit["forecast"].tolist()]},
                        {"title": "Low", "x": [num(v) for v in future_t], "y": [num(v) for v in lo]},
                        {"title": "High", "x": [num(v) for v in future_t], "y": [num(v) for v in hi]}]}
    return {"tabs": [
        {"title": "Ahead", "columns": ["Time", "Forecast", "Low", "High"], "rows": rows, "chart": chart},
        {"title": "How well it fits", "columns": ["", "", "", ""], "rows": summary},
    ], "values": {"forecast": [num(float(v)) for v in fit["forecast"].tolist()], "lo": [num(v) for v in lo], "hi": [num(v) for v in hi],
                  "times": [num(v) for v in future_t], "sd": num(fit["sd"]), "mape": num(mape), "seasonal": seasonal}}
