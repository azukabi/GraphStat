"""0.30: growth curves for cells, bacteria and cultures.

A growth curve has three things worth a number: how long nothing happens (the lag), how fast it
grows once it starts (the maximum rate, and the doubling time that goes with it), and where it
levels off (the carrying capacity). Fitting the whole curve gives all three at once and uses every
reading, which beats drawing a line by eye through the straight part of a log plot.
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at


def _series(found, n):
    """Readings grouped by culture: {name: (times, values)}."""
    groups = {}
    for i in range(n):
        t = num_at(found, "time", i)
        y = num_at(found, "value", i)
        if t is None or y is None:
            continue
        g = text_at(found, "group", i) or "All readings"
        groups.setdefault(g, [[], []])
        groups[g][0].append(float(t))
        groups[g][1].append(float(y))
    out = {}
    for g, (ts, ys) in groups.items():
        order = np.argsort(ts)
        out[g] = (np.array(ts)[order], np.array(ys)[order])
    if not out:
        raise ValueError("The table needs a time column and a reading column, with numbers in both.")
    return out


def logistic(t, a, mu, lam, y0):
    """Where it levels off (a), the steepest rate (mu) and the lag (lam), on the scale of the reading."""
    z = np.clip(4 * mu / max(a, 1e-9) * (lam - t) + 2, -50, 50)
    return y0 + (a - y0) / (1 + np.exp(z))


def gompertz(t, a, mu, lam, y0):
    z = np.clip(mu * math.e / max(a - y0, 1e-9) * (lam - t) + 1, -50, 50)
    return y0 + (a - y0) * np.exp(-np.exp(z))


def richards(t, a, mu, lam, y0, nu):
    nu = max(0.05, nu)
    inner = 1 + nu + mu * (1 + nu) ** (1 + 1 / nu) / max(a - y0, 1e-9) * (lam - t)
    z = np.clip(inner, -50, 50)
    return y0 + (a - y0) * np.power(np.clip(1 + nu * np.exp(z), 1e-9, None), -1 / nu)


MODELS = {
    "logistic": ("Logistic", logistic, 4),
    "gompertz": ("Gompertz", gompertz, 4),
    "richards": ("Richards (a shape of its own)", richards, 5),
}


def _mean_by_time(t, y):
    """Replicate wells share a time, so they are averaged before anything is guessed from slopes."""
    times = np.unique(t)
    return times, np.array([float(np.mean(y[t == v])) for v in times])


def _start(t, y):
    a = float(np.max(y))
    y0 = float(np.min(y))
    span = max(a - y0, 1e-9)
    ts, ys = _mean_by_time(t, y)
    # The steepest stretch of the readings gives a first guess at the rate and the lag.
    dt = np.diff(ts)
    slopes = np.diff(ys) / dt if len(dt) and np.all(dt > 0) else np.array([])
    whole = span / max(ts[-1] - ts[0], 1e-9) if len(ts) > 1 else span
    if len(slopes):
        k = int(np.argmax(slopes))
        mu = float(max(min(slopes[k], whole * 20), whole))
        lam = float(min(max(0.0, ts[k] - (ys[k] - y0) / max(mu, 1e-9)), ts[-1] * 0.9))
    else:
        mu, lam = float(whole), 0.0
    return a, mu, lam, y0


def _fit(name, t, y):
    label, f, k = MODELS[name]
    a, mu, lam, y0 = _start(t, y)
    p0 = [a, mu, lam, y0] + ([1.0] if k == 5 else [])
    span = max(a - y0, 1e-9)
    fastest = span / max(float(t[-1] - t[0]), 1e-9) * 50 + 1
    lo = [a * 0.2, 1e-6, -abs(float(t[-1])), y0 - abs(y0) - 1] + ([0.05] if k == 5 else [])
    hi = [a * 5 + 1, fastest, float(t[-1]), y0 + 0.5 * span + 1e-9] + ([10.0] if k == 5 else [])
    try:
        p, cov = optimize.curve_fit(f, t, y, p0=p0, bounds=(lo, hi), maxfev=40000)
    except Exception:
        return None
    resid = y - f(t, *p)
    ss = float(np.sum(resid ** 2))
    df = max(1, len(y) - k)
    tot = float(np.sum((y - np.mean(y)) ** 2))
    aicc = len(y) * math.log(max(ss / len(y), 1e-300)) + 2 * k + (2 * k * (k + 1) / max(1, len(y) - k - 1))
    se = np.sqrt(np.clip(np.diag(cov), 0, None)) if cov is not None and np.all(np.isfinite(cov)) else np.full(k, np.nan)
    return {"name": name, "label": label, "f": f, "p": p, "se": se, "ss": ss, "df": df, "k": k,
            "r2": 1 - ss / tot if tot > 0 else float("nan"), "aicc": aicc, "rmse": math.sqrt(ss / df)}


def _derived(fit, logged):
    a, mu, lam, y0 = fit["p"][0], fit["p"][1], fit["p"][2], fit["p"][3]
    out = {"capacity": float(a), "rate": float(mu), "lag": float(lam), "start": float(y0)}
    # On a log scale the rate is already per unit time; otherwise it is turned into one at mid-growth.
    rel = mu if logged else mu / max((a + y0) / 2, 1e-9)
    out["relRate"] = float(rel)
    out["doubling"] = float(math.log(2) / rel) if rel > 0 else float("nan")
    out["fold"] = float(a / y0) if y0 > 0 else float("nan")
    return out


def run_growth(data, params):
    found, n, _cols = read_columns(data, params, {"time": "Time", "value": "Reading", "group": "Culture"}, ["time", "value"])
    series = _series(found, n)
    logged = bool(params.get("logged", False))
    want = str(params.get("model", "auto"))
    level = float(params.get("ciLevel", 0.95))

    fits, chart, rows, derived = {}, [], [], {}
    for g, (t, y) in series.items():
        if len(t) < 5:
            continue
        ys = np.log(np.clip(y, 1e-12, None)) if logged else y
        tried = [f for f in (_fit(k, t, ys) for k in MODELS) if f]
        if not tried:
            continue
        best = min(tried, key=lambda f: f["aicc"]) if want == "auto" else next((f for f in tried if f["name"] == want), tried[0])
        fits[g] = best
        d = _derived(best, logged)
        derived[g] = d
        rows.append(row_cells(g, [num(d["lag"]), num(d["rate"]), num(d["doubling"]), num(d["capacity"]),
                                  num(best["r2"]), best["label"], len(t)],
                              ["sig4", "sig4", "sig4", "sig4", "sig4", "text", "int"]))
        xs = np.linspace(float(t.min()), float(t.max()), 120)
        curve = best["f"](xs, *best["p"])
        chart.append({"name": g, "points": [{"x": num(a), "y": num(b)} for a, b in zip(t, ys)],
                      "curve": {"x": [num(v) for v in xs], "y": [num(v) for v in curve]}})
    if not fits:
        raise ValueError("Each culture needs at least five readings over time.")

    unit = str(params.get("timeUnit", "") or "")
    per = f" per {unit}" if unit else ""
    yl = "log reading" if logged else "Reading"
    tabs = [{
        "title": "Each curve",
        "columns": ["Culture", f"Lag{(' (' + unit + ')') if unit else ''}", f"Fastest rate{per}",
                    f"Doubling time{(' (' + unit + ')') if unit else ''}", "Levels off at", "R squared", "Model", "Readings"],
        "rows": rows,
        "chart": {"kind": "fitCurves", "logX": False, "xLabel": f"Time{(' (' + unit + ')') if unit else ''}", "yLabel": yl, "series": chart},
    }]

    # How sure each number is, for the curve that was fitted.
    detail = []
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    for g, f in fits.items():
        detail.append(row(g, section=True))
        names = ["Levels off at", "Fastest rate", "Lag", "Reading at the start"] + (["Shape"] if f["k"] == 5 else [])
        for i, nm in enumerate(names):
            se = float(f["se"][i]) if i < len(f["se"]) else float("nan")
            est = float(f["p"][i])
            ci = {"low": num(est - z * se), "high": num(est + z * se)} if np.isfinite(se) else {"low": None, "high": None}
            detail.append(row_cells(nm, [num(est), ci], ["sig4", "ci"]))
        detail.append(row_cells("Typical miss (RMSE)", [num(f["rmse"]), {"low": None, "high": None}], ["sig4", "ci"]))
    tabs.append({"title": "How sure each number is", "columns": ["", "", f"{level * 100:g}% CI"], "rows": detail})

    # Do the cultures differ? One parameter shared by all against each culture having its own.
    if len(fits) >= 2 and len({f["name"] for f in fits.values()}) == 1:
        names = list(fits)
        f0 = fits[names[0]]
        k = f0["k"]
        ss_sep = sum(fits[g]["ss"] for g in names)
        df_sep = sum(fits[g]["df"] for g in names)
        tests = []
        for idx, what in ((1, "the fastest rate"), (2, "the lag"), (0, "where it levels off")):
            def resid(q, idx=idx):
                shared = q[0]
                out = []
                for j, g in enumerate(names):
                    t, y = series[g]
                    ys = np.log(np.clip(y, 1e-12, None)) if logged else y
                    p = list(q[1 + j * (k - 1): 1 + (j + 1) * (k - 1)])
                    p.insert(idx, shared)
                    out.append(ys - f0["f"](t, *p))
                return np.concatenate(out)

            start = [float(np.mean([fits[g]["p"][idx] for g in names]))]
            for g in names:
                start += [v for i, v in enumerate(fits[g]["p"]) if i != idx]
            try:
                sol = optimize.least_squares(resid, start, max_nfev=20000)
                ss_sh = float(np.sum(sol.fun ** 2))
                df_sh = max(1, len(sol.fun) - len(start))
                F = ((ss_sh - ss_sep) / max(df_sh - df_sep, 1)) / (ss_sep / df_sep) if ss_sep > 0 else float("nan")
                p_val = float(1 - stats.f.cdf(F, max(df_sh - df_sep, 1), df_sep)) if np.isfinite(F) and F > 0 else None
            except Exception:
                F, p_val, df_sh = float("nan"), None, 0
            tests.append(row_cells(f"Could every culture share {what}?", [num(F), max(df_sh - df_sep, 1), df_sep, p_val],
                                   ["sig4", "int", "int", "p"]))
        tabs.append({"title": "Do the cultures differ?", "columns": ["", "F", "DF1", "DF2", "P value"], "rows": tests})

    first = next(iter(derived.values()))
    values = {"cultures": len(fits), "model": next(iter(fits.values()))["label"], "logged": logged,
              "lag": num(first["lag"]), "rate": num(first["rate"]), "doubling": num(first["doubling"]),
              "capacity": num(first["capacity"]),
              "table": {"columns": ["Culture", "Lag", "Fastest rate", "Doubling time", "Levels off at"],
                        "rows": [[g, num(d["lag"]), num(d["rate"]), num(d["doubling"]), num(d["capacity"])] for g, d in derived.items()]}}
    return {"tabs": tabs, "values": values}
