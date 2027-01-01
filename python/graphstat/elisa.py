"""Standard curve assays (ELISA and other plate assays), 0.24.

One multiple-variables table in long form holds the wells of one or more plates: plate, well,
type (Blank, Standard or Sample), sample name, group, standard concentration, dilution factor
and the reading. The analysis subtracts the blank of each plate, fits a standard curve (4PL, 5PL,
straight line or log-log line), reads each sample's concentration off the curve, multiplies it
by the dilution factor, and compares the groups.
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import variables

DEFAULT_COLUMNS = {
    "plate": "Plate",
    "well": "Well",
    "type": "Type",
    "name": "Sample",
    "group": "Group",
    "conc": "Concentration",
    "dilution": "Dilution",
    "reading": "Reading",
}

MODEL_NAMES = {
    "4pl": "4-parameter logistic (4PL)",
    "5pl": "5-parameter logistic (5PL)",
    "linear": "Straight line",
    "loglog": "Straight line on log-log axes",
}


# ---------- the curve models, in concentration units ----------

def _f4(x, p):
    a, b, c, d = p
    with np.errstate(all="ignore"):
        return _f4_(x, a, b, c, d)


def _f4_(x, a, b, c, d):
    return d + (a - d) / (1.0 + np.power(np.maximum(x, 1e-300) / c, b))


def _f5(x, p):
    a, b, c, d, g = p
    with np.errstate(all="ignore"):
        return _f5_(x, a, b, c, d, g)


def _f5_(x, a, b, c, d, g):
    return d + (a - d) / np.power(1.0 + np.power(np.maximum(x, 1e-300) / c, b), g)


def _flin(x, p):
    m, k = p
    return m * x + k


def _floglog(x, p):
    m, k = p
    return np.power(10.0, m * np.log10(np.maximum(x, 1e-300)) + k)


def _inv(model, p, y):
    """Concentration at which the curve gives reading y, or None when the curve never reaches y."""
    with np.errstate(all="ignore"):
        if model == "4pl":
            a, b, c, d = p
            r = (a - d) / (y - d) - 1.0
            return c * r ** (1.0 / b) if r > 0 else None
        if model == "5pl":
            a, b, c, d, g = p
            q = (a - d) / (y - d)
            if q <= 0:
                return None
            r = q ** (1.0 / g) - 1.0
            return c * r ** (1.0 / b) if r > 0 else None
        if model == "linear":
            m, k = p
            return (y - k) / m if m != 0 else None
        m, k = p
        return 10.0 ** ((math.log10(y) - k) / m) if y > 0 and m != 0 else None


FUNCS = {"4pl": _f4, "5pl": _f5, "linear": _flin, "loglog": _floglog}
PARAM_NAMES = {
    "4pl": ["A (reading at zero)", "B (slope factor)", "C (mid-point concentration)", "D (reading at high concentration)"],
    "5pl": ["A (reading at zero)", "B (slope factor)", "C (mid-point)", "D (reading at high concentration)", "G (asymmetry)"],
    "linear": ["Slope", "Intercept"],
    "loglog": ["Slope (log-log)", "Intercept (log-log)"],
}


def _guess(model, x, y):
    order = np.argsort(x)
    xs, ys = x[order], y[order]
    if model in ("4pl", "5pl"):
        a, d = float(ys[0]), float(ys[-1])
        if a == d:
            d = a + 1.0
        mid = (a + d) / 2.0
        c = float(xs[np.argmin(np.abs(ys - mid))])
        c = c if c > 0 else float(np.median(xs[xs > 0])) if np.any(xs > 0) else 1.0
        p = [a, 1.0, c, d]
        return p + [1.0] if model == "5pl" else p
    if model == "linear":
        m, k = np.polyfit(x, y, 1)
        return [float(m), float(k)]
    ok = (x > 0) & (y > 0)
    m, k = np.polyfit(np.log10(x[ok]), np.log10(y[ok]), 1)
    return [float(m), float(k)]


def fit_curve(model, x, y, weighting="none"):
    """Least-squares fit of the standards. Returns p, the covariance of p, Sy.x, R², df and the residuals."""
    x = np.asarray(x, float)
    y = np.asarray(y, float)
    if model == "loglog":
        keep = (x > 0) & (y > 0)
        x, y = x[keep], y[keep]
    elif model in ("4pl", "5pl"):
        keep = x > 0  # a zero standard sits at the left asymptote; it carries no information about C
        keep |= x == 0
        x, y = x[keep], y[keep]
    f = FUNCS[model]
    k = len(PARAM_NAMES[model])
    if len(x) < k + 1:
        raise ValueError(f"The {MODEL_NAMES[model]} needs at least {k + 1} standard readings; there are {len(x)}.")
    p0 = np.array(_guess(model, x, y), float)

    def wts(yhat):
        if weighting == "y2":
            return 1.0 / np.maximum(np.abs(yhat), 1e-12)
        return np.ones_like(yhat)

    def resid(p):
        if model in ("4pl", "5pl") and (p[2] <= 0 or (model == "5pl" and p[4] <= 0)):
            return np.full_like(y, 1e6)
        yhat = f(x, p)
        return (y - yhat) * wts(yhat)

    lo = [-np.inf] * k
    hi = [np.inf] * k
    if model in ("4pl", "5pl"):
        lo[2] = 1e-12
        if model == "5pl":
            lo[4], hi[4] = 1e-3, 1e3
            p0[4] = 1.0
    best = None
    for b0 in ([p0[1]] if model not in ("4pl", "5pl") else [1.0, -1.0, 2.0, 0.5]):
        q0 = p0.copy()
        if model in ("4pl", "5pl"):
            q0[1] = b0
        try:
            r = optimize.least_squares(resid, q0, bounds=(lo, hi), method="trf", x_scale="jac", max_nfev=4000)
        except Exception:
            continue
        if best is None or r.cost < best.cost:
            best = r
    if best is None:
        raise ValueError("The standard curve could not be fitted.")
    p = best.x.copy()
    if model == "4pl" and p[1] < 0:
        # The same curve with A and D swapped and a positive slope: A stays the reading at zero.
        p = np.array([p[3], -p[1], p[2], p[0]])
        best.jac = best.jac[:, [3, 1, 2, 0]] * np.array([1, -1, 1, 1])
    yhat = f(x, p)
    w = wts(yhat)
    res = (y - yhat) * w
    df = len(x) - k
    ss = float(np.sum(res ** 2))
    syx = math.sqrt(ss / df) if df > 0 else float("nan")
    J = best.jac
    try:
        cov = np.linalg.pinv(J.T @ J) * (ss / df if df > 0 else np.nan)
    except Exception:
        cov = np.full((k, k), np.nan)
    sst = float(np.sum((y - np.mean(y)) ** 2))
    r2 = 1.0 - float(np.sum((y - yhat) ** 2)) / sst if sst > 0 else float("nan")
    return {"model": model, "p": p, "cov": cov, "syx": syx, "r2": r2, "df": df, "x": x, "y": y, "weighting": weighting}


def interpolate(fit, y, n_reps=1, level=0.95):
    """Concentration for a mean reading y, with an interval from the curve's uncertainty and the
    scatter of n_reps replicate readings (delta method)."""
    model, p, cov = fit["model"], fit["p"], fit["cov"]
    x = _inv(model, p, y)
    if x is None or not np.isfinite(x):
        return None, None, None
    k = len(p)
    grad = np.zeros(k)
    for i in range(k):
        h = 1e-6 * max(abs(p[i]), 1e-6)
        q = p.copy()
        q[i] += h
        x2 = _inv(model, q, y)
        if x2 is None:
            return x, None, None
        grad[i] = (x2 - x) / h
    hy = 1e-6 * max(abs(y), 1e-6)
    x3 = _inv(model, p, y + hy)
    dxdy = (x3 - x) / hy if x3 is not None else np.nan
    sy = fit["syx"] * (abs(y) if fit["weighting"] == "y2" else 1.0)
    var = float(grad @ cov @ grad) + (dxdy ** 2) * (sy ** 2) / max(1, n_reps)
    if not np.isfinite(var) or fit["df"] <= 0:
        return x, None, None
    t = stats.t.ppf(1 - (1 - level) / 2, fit["df"])
    se = math.sqrt(max(var, 0.0))
    lo, hi = x - t * se, x + t * se
    return x, max(lo, 0.0), hi


def curve_points(fit, n=200):
    x = fit["x"]
    pos = x[x > 0]
    if fit["model"] in ("4pl", "5pl", "loglog"):
        a, b = math.log10(pos.min()), math.log10(pos.max())
        pad = (b - a) * 0.08 or 0.3
        xs = np.power(10.0, np.linspace(a - pad, b + pad, n))
    else:
        a, b = float(x.min()), float(x.max())
        pad = (b - a) * 0.05 or 1.0
        xs = np.linspace(max(0.0, a - pad), b + pad, n)
    return xs, FUNCS[fit["model"]](xs, fit["p"])


# ---------- reading the table ----------

def _text(v, i):
    t = v["text"][i] if v["text"] else None
    if t not in (None, ""):
        return str(t).strip()
    x = v["num"][i]
    if np.isnan(x):
        return ""
    return f"{x:g}"


def _find(vars_, want):
    want_l = want.lower()
    for v in vars_:
        if v["name"].strip().lower() == want_l:
            return v
    return None


def read_wells(data, params):
    vars_, n = variables(data)
    cols = {**DEFAULT_COLUMNS, **(params.get("columns") or {})}
    found = {k: _find(vars_, name) for k, name in cols.items()}
    for need in ("type", "reading"):
        if found[need] is None:
            raise ValueError(f'The table needs a column named "{cols[need]}".')
    wells = []
    for i in range(n):
        kind = _text(found["type"], i).lower()
        reading = found["reading"]["num"][i]
        if not kind or np.isnan(reading):
            continue
        if kind.startswith("blank"):
            kind = "blank"
        elif kind.startswith("std") or kind.startswith("standard") or kind.startswith("cal"):
            kind = "standard"
        elif kind.startswith("sample") or kind.startswith("unknown") or kind.startswith("test"):
            kind = "sample"
        else:
            continue
        def get(key, numeric=False):
            v = found[key]
            if v is None:
                return None
            return (None if np.isnan(v["num"][i]) else float(v["num"][i])) if numeric else _text(v, i)
        wells.append({
            "plate": get("plate") or "1",
            "well": get("well") or "",
            "kind": kind,
            "name": get("name") or "",
            "group": get("group") or "",
            "conc": get("conc", True),
            "dilution": get("dilution", True),
            "reading": float(reading),
        })
    if not wells:
        raise ValueError("No wells marked Blank, Standard or Sample with a reading.")
    return wells


def _cv(v):
    v = np.asarray(v, float)
    if len(v) < 2 or np.mean(v) == 0:
        return None
    return float(np.std(v, ddof=1) / abs(np.mean(v)) * 100)


# ---------- the analysis ----------

def run_elisa(data, params):
    model = params.get("model", "4pl")
    if model not in FUNCS:
        raise ValueError(f"Unknown curve model: {model}")
    weighting = params.get("weighting", "none")
    level = float(params.get("ciLevel", 0.95))
    units = (params.get("units") or "").strip()
    subtract = bool(params.get("blank", True))
    scope = params.get("scope", "plate")
    cv_limit = float(params.get("cvLimit", 15))
    compare = params.get("compare", "auto")
    u = f" ({units})" if units else ""
    pct = f"{level * 100:g}%"

    wells = read_wells(data, params)
    plates = []
    for w in wells:
        if w["plate"] not in plates:
            plates.append(w["plate"])

    # Blank of each plate.
    blanks = {}
    for pl in plates:
        b = [w["reading"] for w in wells if w["plate"] == pl and w["kind"] == "blank"]
        blanks[pl] = float(np.mean(b)) if (b and subtract) else 0.0
    for w in wells:
        w["net"] = w["reading"] - blanks[w["plate"]]

    # Standard curve: one per plate when every plate has its own standards, else one for all.
    def std_points(pls):
        pts = [(w["conc"], w["net"]) for w in wells if w["plate"] in pls and w["kind"] == "standard" and w["conc"] is not None]
        return np.array([p[0] for p in pts], float), np.array([p[1] for p in pts], float)

    per_plate = scope == "plate" and len(plates) > 1 and all(len(std_points([pl])[0]) > len(PARAM_NAMES[model]) for pl in plates)
    fits = {}
    if per_plate:
        for pl in plates:
            fits[pl] = fit_curve(model, *std_points([pl]), weighting)
    else:
        x, y = std_points(plates)
        if not len(x):
            raise ValueError("No standards with a concentration: mark some wells as Standard and give their concentration.")
        shared = fit_curve(model, x, y, weighting)
        for pl in plates:
            fits[pl] = shared
    curve_keys = plates if per_plate else [plates[0]]

    # ----- tab 1: the curve -----
    rows = [
        row("Curve", MODEL_NAMES[model]),
        row("Weighting", "1/Y² (relative)" if weighting == "y2" else "None"),
        row("Blank subtracted", "Mean of the Blank wells of each plate" if subtract else "No"),
    ]
    for pl in curve_keys:
        f = fits[pl]
        if per_plate:
            rows.append(row(f"Plate {pl}", section=True))
        else:
            rows.append(row("Fitted values", section=True))
        se = np.sqrt(np.maximum(np.diag(f["cov"]), 0)) if np.all(np.isfinite(f["cov"])) else [None] * len(f["p"])
        for name, v, s in zip(PARAM_NAMES[model], f["p"], se):
            rows.append(row_cells(name, [num(v), num(s)], ["sig4", "sig4"]))
        rows.append(row("R squared", num(f["r2"])))
        rows.append(row("Sy.x (scatter around the curve)", num(f["syx"])))
        pos = f["x"][f["x"] > 0]
        rows.append(row(f"Lowest standard{u}", num(pos.min() if len(pos) else None)))
        rows.append(row(f"Highest standard{u}", num(f["x"].max())))
        rows.append(row("Standard readings", len(f["x"]), fmt="int"))
        if not per_plate and len(plates) > 1:
            rows.append(row("Plates", ", ".join(plates)))
        if not per_plate:
            break
    f0 = fits[curve_keys[0]]
    cx, cy = curve_points(f0)
    tabs = [{
        "title": "Standard curve",
        "columns": ["", "Value", "SE"],
        "rows": rows,
    }]

    # ----- tab 2: standards, back-calculated -----
    srows = []
    std_summary = []
    for pl in plates:
        concs = sorted({w["conc"] for w in wells if w["plate"] == pl and w["kind"] == "standard" and w["conc"] is not None})
        if not concs:
            continue
        if len(plates) > 1:
            srows.append(row(f"Plate {pl}", section=True))
        for c in concs:
            vals = [w["net"] for w in wells if w["plate"] == pl and w["kind"] == "standard" and w["conc"] == c]
            m = float(np.mean(vals))
            back = _inv(model, fits[pl]["p"], m)
            rec = back / c * 100 if (back is not None and c > 0) else None
            cv = _cv(vals)
            srows.append(row_cells(f"{c:g}", [len(vals), num(m), num(cv), num(back), num(rec)], ["int", "sig4", "sig4", "sig4", "sig4"]))
            std_summary.append({"plate": pl, "conc": c, "mean": num(m), "cv": num(cv), "back": num(back), "recovery": num(rec), "values": [num(v) for v in vals]})
    tabs.append({"title": "Standards", "columns": [f"Concentration{u}", "Wells", "Mean reading", "CV%", f"Back-calculated{u}", "Recovery %"], "rows": srows})

    # ----- tab 3: samples -----
    samples = []
    seen = []
    for w in wells:
        if w["kind"] != "sample":
            continue
        key = (w["plate"], w["name"] or w["well"])
        if key not in seen:
            seen.append(key)
    for pl, name in seen:
        ws = [w for w in wells if w["kind"] == "sample" and w["plate"] == pl and (w["name"] or w["well"]) == name]
        vals = [w["net"] for w in ws]
        m = float(np.mean(vals))
        dil = next((w["dilution"] for w in ws if w["dilution"]), None) or 1.0
        group = next((w["group"] for w in ws if w["group"]), "") or name
        f = fits[pl]
        pos = f["x"][f["x"] > 0]
        lo_std = pos.min() if len(pos) else f["x"].min()
        hi_std = f["x"].max()
        x, lo, hi = interpolate(f, m, len(vals), level)
        note = ""
        y_lo = float(FUNCS[model](np.array([lo_std]), f["p"])[0])
        y_hi = float(FUNCS[model](np.array([hi_std]), f["p"])[0])
        if x is None:
            if (m - y_lo) * (y_hi - y_lo) < 0:
                note = "Below the lowest standard"
            elif (m - y_hi) * (y_hi - y_lo) > 0:
                note = "Above the highest standard"
            else:
                note = "Outside the curve"
        elif x < lo_std * (1 - 1e-9):
            note = "Below the lowest standard"
        elif x > hi_std * (1 + 1e-9):
            note = "Above the highest standard"
        cv = _cv(vals)
        if not note and cv is not None and cv > cv_limit:
            note = f"CV above {cv_limit:g}%"
        out_of_range = note in ("Outside the curve", "Below the lowest standard", "Above the highest standard")
        final = x * dil if (x is not None and not out_of_range) else None
        samples.append({
            "plate": pl, "name": name, "group": group, "wells": [w["well"] for w in ws], "n": len(vals),
            "mean": num(m), "cv": num(cv), "onCurve": num(x) if not out_of_range else None, "dilution": num(dil),
            "conc": num(final), "lo": num(lo * dil) if (lo is not None and final is not None) else None,
            "hi": num(hi * dil) if (hi is not None and final is not None) else None, "note": note,
        })
    cols3 = ["Sample", "Group"] + (["Plate"] if len(plates) > 1 else []) + ["Wells", "Mean reading", "CV%", f"On the curve{u}", "Dilution", f"Concentration{u}", f"{pct} CI", "Note"]
    rows3 = []
    for s in samples:
        cells = [s["group"]] + ([s["plate"]] if len(plates) > 1 else []) + [s["n"], s["mean"], s["cv"], s["onCurve"], f'{s["dilution"]:g}' if s["dilution"] is not None else None, s["conc"],
                 {"low": s["lo"], "high": s["hi"]} if s["lo"] is not None else None, s["note"]]
        fm = ["text"] + (["text"] if len(plates) > 1 else []) + ["int", "sig4", "sig4", "sig4", "text", "sig4", "ci", "text"]
        rows3.append(row_cells(s["name"], cells, fm))
    tabs.append({"title": "Samples", "columns": cols3, "rows": rows3})

    # ----- tab 4: groups -----
    groups = []
    for s in samples:
        if s["group"] not in groups:
            groups.append(s["group"])
    gvals = {g: [s["conc"] for s in samples if s["group"] == g and s["conc"] is not None] for g in groups}
    grows = []
    for g in groups:
        v = np.array(gvals[g], float)
        n = len(v)
        left = sum(1 for s in samples if s["group"] == g and s["conc"] is None)
        mean = float(np.mean(v)) if n else None
        sd = float(np.std(v, ddof=1)) if n > 1 else None
        sem = sd / math.sqrt(n) if sd is not None else None
        grows.append(row_cells(g, [n, num(mean), num(sd), num(sem), left], ["int", "sig4", "sig4", "sig4", "int"]))
    test = None
    usable = [g for g in groups if len(gvals[g]) >= 2]
    if compare != "none" and len(usable) >= 2:
        grows.append(row("Comparison", section=True))
        if len(usable) == 2:
            a, b = (np.array(gvals[g], float) for g in usable)
            r = stats.ttest_ind(b, a, equal_var=False)
            d = float(np.mean(b) - np.mean(a))
            grows.append(row("Test", "Welch's t test"))
            grows.append(row("Compared", f"{usable[1]} − {usable[0]}"))
            grows.append(row(f"Difference{u}", num(d)))
            grows.append(row("t", num(r.statistic)))
            grows.append({**row("P value", num(r.pvalue), fmt="p"), "stars": p_summary(r.pvalue)})
            test = {"kind": "t", "p": num(r.pvalue), "diff": num(d), "names": usable}
        else:
            arrs = [np.array(gvals[g], float) for g in usable]
            r = stats.f_oneway(*arrs)
            grows.append(row("Test", "One-way ANOVA"))
            grows.append(row("F", num(r.statistic)))
            grows.append({**row("P value", num(r.pvalue), fmt="p"), "stars": p_summary(r.pvalue)})
            test = {"kind": "anova", "p": num(r.pvalue), "names": usable}
            try:
                tk = stats.tukey_hsd(*arrs)
                grows.append(row("Tukey pairwise comparisons", section=True))
                for i in range(len(usable)):
                    for j in range(i + 1, len(usable)):
                        grows.append(row_cells(f"{usable[j]} − {usable[i]}", [num(np.mean(arrs[j]) - np.mean(arrs[i])), num(tk.pvalue[i][j])], ["sig4", "p"]))
            except Exception:
                pass
    tabs.append({"title": "Groups", "columns": ["", "N", f"Mean{u}", "SD", "SEM", "Out of range"], "rows": grows})

    chart = {
        "kind": "elisaCurve",
        "log": model in ("4pl", "5pl", "loglog"),
        "xLabel": f"Concentration{u}",
        "yLabel": "Reading" + (" (blank subtracted)" if subtract and any(blanks.values()) else ""),
        "curve": {"x": [num(v) for v in cx], "y": [num(v) for v in cy]},
        "standards": [{"x": num(w["conc"]), "y": num(w["net"])} for w in wells if w["kind"] == "standard" and w["conc"] is not None and w["plate"] in (plates if not per_plate else [curve_keys[0]])],
        "samples": [{"x": s["onCurve"], "y": s["mean"], "name": s["name"], "flag": bool(s["note"]) and s["onCurve"] is None} for s in samples if (not per_plate or s["plate"] == curve_keys[0])],
    }
    tabs[0]["chart"] = chart

    table = {"kind": "column", "columns": [{"title": g, "values": gvals[g]} for g in groups if gvals[g]]}
    values = {
        "model": model,
        "plates": plates,
        "perPlate": per_plate,
        "params": {pl: [num(v) for v in fits[pl]["p"]] for pl in curve_keys},
        "r2": {pl: num(fits[pl]["r2"]) for pl in curve_keys},
        "standards": std_summary,
        "samples": samples,
        "groups": [{"name": g, "values": gvals[g]} for g in groups],
        "test": test,
        "blanks": blanks,
        "table": table,
        "units": units,
    }
    return {"tabs": tabs, "values": values}
