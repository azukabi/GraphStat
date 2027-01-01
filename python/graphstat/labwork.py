"""0.28 lab workhorses: pharmacokinetics without a model, detection limits from a calibration
curve, quality control charts with run rules, and the similarity of two release profiles.

Each one reads a long table, one row per sample or well, with the columns found by name.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import num_at, ordered, read_columns, text_at


# ---------- pharmacokinetics, without a compartment model ----------

def _lambda_z(t, c, min_points=3):
    """The elimination rate from the last points of the log-linear tail.

    Points are added from the end while the fit on the log scale keeps improving (adjusted R²),
    which is how non-compartmental analysis usually chooses the tail.
    """
    keep = [i for i in range(len(t)) if c[i] > 0]
    if len(keep) < min_points:
        return None
    t2 = np.asarray([t[i] for i in keep], float)
    y = np.log(np.asarray([c[i] for i in keep], float))
    best = None
    for n in range(min_points, len(t2) + 1):
        tt, yy = t2[-n:], y[-n:]
        if len(set(tt.tolist())) < 2:
            continue
        slope, intercept, r, _, _ = stats.linregress(tt, yy)
        if slope >= 0:
            continue
        adj = 1 - (1 - r ** 2) * (n - 1) / max(n - 2, 1)
        if best is None or adj > best["adj"] + 1e-9:
            best = {"adj": adj, "lambda": -slope, "intercept": intercept, "n": n, "r2": r ** 2,
                    "first": float(tt[0]), "last": float(tt[-1])}
    return best


def _auc(t, c, log_down=True):
    """Area under the curve by trapezoids: straight on the way up, log on the way down, which
    matches the way a concentration falls."""
    area = 0.0
    moment = 0.0
    for i in range(1, len(t)):
        dt = t[i] - t[i - 1]
        if dt <= 0:
            continue
        c0, c1 = c[i - 1], c[i]
        if log_down and c1 > 0 and c0 > 0 and c1 < c0:
            k = math.log(c0 / c1) / dt
            area += (c0 - c1) / k
            moment += (t[i - 1] * c0 - t[i] * c1) / k + (c0 - c1) / k ** 2
        else:
            area += dt * (c0 + c1) / 2
            moment += dt * (t[i - 1] * c0 + t[i] * c1) / 2
    return area, moment


def _one_profile(t, c, dose, params):
    t = list(t)
    c = list(c)
    order = sorted(range(len(t)), key=lambda i: t[i])
    t = [t[i] for i in order]
    c = [c[i] for i in order]
    out = {}
    cmax = max(c)
    out["cmax"] = cmax
    out["tmax"] = t[c.index(cmax)]
    out["clast"] = next((c[i] for i in range(len(c) - 1, -1, -1) if c[i] > 0), 0.0)
    out["tlast"] = next((t[i] for i in range(len(c) - 1, -1, -1) if c[i] > 0), t[-1])
    auc, aumc = _auc(t, c, params.get("trapezoid", "linlog") != "linear")
    out["auc"] = auc
    lz = _lambda_z(t, c, int(params.get("tailPoints", 3)))
    if lz:
        out["lambda"] = lz["lambda"]
        out["halfLife"] = math.log(2) / lz["lambda"]
        out["tailN"] = lz["n"]
        out["tailR2"] = lz["r2"]
        out["aucInf"] = auc + out["clast"] / lz["lambda"]
        out["extrap"] = 100 * (out["clast"] / lz["lambda"]) / out["aucInf"] if out["aucInf"] > 0 else None
        aumc_inf = aumc + out["tlast"] * out["clast"] / lz["lambda"] + out["clast"] / lz["lambda"] ** 2
        out["mrt"] = aumc_inf / out["aucInf"] if out["aucInf"] > 0 else None
        if dose:
            out["cl"] = dose / out["aucInf"]
            out["vz"] = out["cl"] / lz["lambda"]
            out["vss"] = out["cl"] * out["mrt"] if out["mrt"] else None
    return out


def run_pk(data, params):
    """Non-compartmental analysis: Cmax, Tmax, the area under the curve, the half-life from the
    tail, and the clearance and volume a dose implies. No model is fitted to the whole curve."""
    found, n, cols = read_columns(data, params, {"subject": "Subject", "time": "Time", "conc": "Concentration", "dose": "Dose", "group": "Group"}, ["time", "conc"])
    subjects = ordered([text_at(found, "subject", i) or "Subject 1" for i in range(n)])
    rows_by_subject = {s: [] for s in subjects}
    dose_of = {}
    group_of = {}
    for i in range(n):
        s = text_at(found, "subject", i) or "Subject 1"
        t = num_at(found, "time", i)
        c = num_at(found, "conc", i)
        if t is None or c is None:
            continue
        rows_by_subject[s].append((t, max(c, 0.0)))
        d = num_at(found, "dose", i)
        if d:
            dose_of[s] = d
        g = text_at(found, "group", i)
        if g:
            group_of.setdefault(s, g)
    default_dose = float(params.get("dose") or 0) or None
    results = {}
    for s in subjects:
        pts = rows_by_subject[s]
        if len(pts) < 3:
            continue
        results[s] = _one_profile([p[0] for p in pts], [p[1] for p in pts], dose_of.get(s, default_dose), params)
    if not results:
        raise ValueError("Each subject needs at least three time points with a concentration.")
    keys = [("cmax", "Cmax", "sig4"), ("tmax", "Tmax", "sig4"), ("clast", "Last measured concentration", "sig4"),
            ("tlast", "Time of the last measured concentration", "sig4"), ("auc", "AUC to the last point", "sig4"),
            ("aucInf", "AUC to infinity", "sig4"), ("extrap", "Share of AUC extrapolated (%)", "sig4"),
            ("halfLife", "Half-life", "sig4"), ("lambda", "Elimination rate", "sig4"),
            ("tailN", "Points used for the tail", "int"), ("tailR2", "R² of the tail", "sig4"),
            ("mrt", "Mean residence time", "sig4"), ("cl", "Clearance (CL/F)", "sig4"),
            ("vz", "Volume (Vz/F)", "sig4"), ("vss", "Volume at steady state", "sig4")]
    names = list(results)
    rows = [row_cells("", names, ["text"] * len(names))]
    for key, label, fmt in keys:
        if not any(results[s].get(key) is not None for s in names):
            continue
        rows.append(row_cells(label, [num(results[s].get(key)) for s in names], [fmt] * len(names)))
    tabs = [{"title": "Pharmacokinetics", "columns": [""] + names, "rows": rows,
             "chart": {"kind": "curves", "yLabel": cols["conc"],
                       "curves": [{"title": s, "x": [p[0] for p in sorted(rows_by_subject[s])], "y": [p[1] for p in sorted(rows_by_subject[s])]} for s in names]}}]

    # Summary across subjects, and by group when there is one.
    def stat_rows(members, title):
        out = [row(title, section=True)]
        for key, label, _ in keys:
            vals = [results[s][key] for s in members if results[s].get(key) is not None]
            if len(vals) < 2:
                continue
            m = float(np.mean(vals))
            sd = float(np.std(vals, ddof=1))
            geo = float(np.exp(np.mean(np.log(vals)))) if all(v > 0 for v in vals) else None
            out.append(row_cells(label, [num(m), num(sd), num(100 * sd / m if m else None), num(geo), len(vals)],
                                 ["sig4", "sig4", "sig4", "sig4", "int"]))
        return out
    srows = [row_cells("", ["Mean", "SD", "CV (%)", "Geometric mean", "n"], ["text"] * 5)]
    srows += stat_rows(names, "Every subject")
    for g in ordered([group_of.get(s, "") for s in names if group_of.get(s)]):
        srows += stat_rows([s for s in names if group_of.get(s) == g], g)
    if len(names) > 1:
        tabs.append({"title": "Summary", "columns": ["", "", "", "", "", ""], "rows": srows})
    values = {"subjects": names, "pk": {s: {k: num(v) for k, v in results[s].items()} for s in names},
              "table": {"title": "Pharmacokinetics by subject",
                        "columns": [{"title": "Subject", "text": names}] +
                                   [{"title": label, "values": [num(results[s].get(key)) for s in names]} for key, label, _ in keys
                                    if any(results[s].get(key) is not None for s in names)]}}
    return {"tabs": tabs, "values": values}


# ---------- detection limits from a calibration curve ----------

def run_lod(data, params):
    """The lowest amount the method can see, and the lowest it can measure, from the calibration
    line: 3.3 and 10 standard deviations of the blank signal divided by the slope."""
    found, n, cols = read_columns(data, params, {"conc": "Concentration", "signal": "Signal", "type": "Type"}, ["conc", "signal"])
    xs, ys, blanks = [], [], []
    for i in range(n):
        c = num_at(found, "conc", i)
        s = num_at(found, "signal", i)
        kind = text_at(found, "type", i).lower()
        if s is None:
            continue
        if kind.startswith("blank") or (c is not None and c == 0):
            blanks.append(s)
            if c is None:
                continue
            c = 0.0
        if c is None:
            continue
        xs.append(c)
        ys.append(s)
    if len(xs) < 4:
        raise ValueError("At least four standards are needed to fit a calibration line.")
    x = np.asarray(xs, float)
    y = np.asarray(ys, float)
    fit = stats.linregress(x, y)
    pred = fit.intercept + fit.slope * x
    dfe = max(len(x) - 2, 1)
    sy = float(np.sqrt(np.sum((y - pred) ** 2) / dfe))
    basis = params.get("basis", "residual")
    if basis == "blank" and len(blanks) >= 3:
        s_used = float(np.std(blanks, ddof=1))
        how = f"the standard deviation of {len(blanks)} blank readings"
    elif basis == "intercept":
        s_used = float(fit.stderr * 0 + fit.intercept_stderr)
        how = "the standard error of the intercept"
    else:
        s_used = sy
        how = "the scatter of the standards about the line (residual SD)"
    k_lod = float(params.get("kLod", 3.3))
    k_loq = float(params.get("kLoq", 10))
    lod = k_lod * s_used / fit.slope if fit.slope else None
    loq = k_loq * s_used / fit.slope if fit.slope else None
    unit = cols["conc"]
    rows = [row("Slope", num(fit.slope), fmt="sig4"), row("Intercept", num(fit.intercept), fmt="sig4"),
            row("R²", num(fit.rvalue ** 2), fmt="sig4"), row("Standards", len(x), fmt="int"),
            row("Noise used", how, fmt="text"), row("Size of that noise", num(s_used), fmt="sig4"),
            row("Limit of detection", section=True),
            row(f"LOD ({k_lod:g} × noise ÷ slope)", num(lod), fmt="sig4"),
            row(f"LOQ ({k_loq:g} × noise ÷ slope)", num(loq), fmt="sig4"),
            row("In the units of", unit, fmt="text")]
    lowest = float(np.min(x[x > 0])) if np.any(x > 0) else None
    if lowest is not None and loq is not None and loq > lowest:
        rows.append(row("Note", f"The limit of quantification is above your lowest standard ({lowest:g}). Measure a lower standard, or report the lowest standard as the working limit.", fmt="text"))
    chart = {"kind": "lines", "lines": [{"title": cols["signal"], "slope": num(fit.slope), "intercept": num(fit.intercept), "x": [float(v) for v in x], "y": [float(v) for v in y]}]}
    return {"tabs": [{"title": "Detection limits", "columns": ["", ""], "rows": rows, "chart": chart}],
            "values": {"lod": num(lod), "loq": num(loq), "slope": num(fit.slope), "intercept": num(fit.intercept), "r2": num(fit.rvalue ** 2), "noise": num(s_used)}}


# ---------- quality control chart ----------

RULES = [
    ("1-3s", "One point more than 3 SD from the mean"),
    ("1-2s", "One point more than 2 SD from the mean"),
    ("2-2s", "Two in a row more than 2 SD out on the same side"),
    ("R-4s", "Two in a row more than 4 SD apart"),
    ("4-1s", "Four in a row more than 1 SD out on the same side"),
    ("10x", "Ten in a row on the same side of the mean"),
]


def _westgard(z, use):
    """Which run rules each point breaks. z is the value in standard deviations from the mean."""
    hits = {i: [] for i in range(len(z))}
    for i, v in enumerate(z):
        if "1-3s" in use and abs(v) > 3:
            hits[i].append("1-3s")
        if "1-2s" in use and abs(v) > 2:
            hits[i].append("1-2s")
        if "2-2s" in use and i >= 1 and abs(v) > 2 and abs(z[i - 1]) > 2 and v * z[i - 1] > 0:
            hits[i].append("2-2s")
        if "R-4s" in use and i >= 1 and abs(v - z[i - 1]) > 4:
            hits[i].append("R-4s")
        if "4-1s" in use and i >= 3 and all(abs(z[j]) > 1 and z[j] * v > 0 for j in range(i - 3, i + 1)):
            hits[i].append("4-1s")
        if "10x" in use and i >= 9 and all(z[j] * v > 0 for j in range(i - 9, i + 1)):
            hits[i].append("10x")
    return hits


def run_qc(data, params):
    """A control chart: every reading of a control against the mean and the 1, 2 and 3 SD lines,
    with the run rules that say when the method has drifted."""
    found, n, cols = read_columns(data, params, {"label": "Run", "value": "Value", "level": "Level"}, ["value"])
    levels = ordered([text_at(found, "level", i) or "Control" for i in range(n)])
    use = params.get("rules") or [r[0] for r in RULES]
    tabs = []
    values = {"levels": {}}
    for lv in levels:
        idx = [i for i in range(n) if (text_at(found, "level", i) or "Control") == lv and num_at(found, "value", i) is not None]
        vals = [num_at(found, "value", i) for i in idx]
        labels = [text_at(found, "label", i) or f"Run {k + 1}" for k, i in enumerate(idx)]
        if len(vals) < 4:
            continue
        given_mean = params.get("mean")
        given_sd = params.get("sd")
        first = int(params.get("baselineN") or 0)
        base = vals[:first] if first and first <= len(vals) else vals
        mean = float(given_mean) if given_mean not in (None, "") else float(np.mean(base))
        sd = float(given_sd) if given_sd not in (None, "") else float(np.std(base, ddof=1))
        if sd <= 0:
            continue
        z = [(v - mean) / sd for v in vals]
        hits = _westgard(z, use)
        flagged = [k for k in hits if hits[k]]
        rows = [row("Mean", num(mean), fmt="sig4"), row("SD", num(sd), fmt="sig4"),
                row("CV (%)", num(100 * sd / mean if mean else None), fmt="sig4"),
                row("Readings", len(vals), fmt="int"),
                row("Readings that break a rule", len(flagged), fmt="int"),
                row("Mean of the last 10", num(float(np.mean(vals[-10:]))), fmt="sig4")]
        if flagged:
            rows.append(row("What broke", section=True))
            for k in flagged:
                rows.append(row_cells(labels[k], [num(vals[k]), num(z[k]), ", ".join(hits[k])], ["sig4", "sig4", "text"]))
        else:
            rows.append(row("Every reading is within the rules you chose.", fmt="text"))
        tabs.append({"title": lv if len(levels) > 1 else "Control chart", "columns": ["", "Value", "SD from the mean", "Rule"], "rows": rows,
                     "chart": {"kind": "control", "title": lv, "labels": labels, "values": [num(v) for v in vals],
                               "mean": num(mean), "sd": num(sd), "flags": [bool(hits[k]) for k in range(len(vals))]}})
        values["levels"][lv] = {"mean": num(mean), "sd": num(sd), "n": len(vals), "flagged": len(flagged),
                                "cv": num(100 * sd / mean if mean else None)}
    if not tabs:
        raise ValueError("Each control level needs at least four readings, and they must not all be the same.")
    rules_rows = [row_cells(code, [text, "on" if code in use else "off"], ["text", "text"]) for code, text in RULES]
    tabs.append({"title": "Rules", "columns": ["", "", ""], "rows": rules_rows})
    return {"tabs": tabs, "values": values}


# ---------- similarity of two release profiles ----------

def run_f2(data, params):
    """Are two dissolution or release profiles alike? The similarity factor f2, with the checks
    that decide whether it may be used at all."""
    found, n, cols = read_columns(data, params, {"time": "Time", "ref": "Reference", "test": "Test"}, ["time", "ref", "test"])
    pts = []
    for i in range(n):
        t = num_at(found, "time", i)
        r = num_at(found, "ref", i)
        s = num_at(found, "test", i)
        if t is None or r is None or s is None:
            continue
        pts.append((t, r, s))
    pts.sort()
    if len(pts) < 3:
        raise ValueError("At least three time points are needed, each with a reference and a test value.")
    t = [p[0] for p in pts]
    R = np.asarray([p[1] for p in pts], float)
    T = np.asarray([p[2] for p in pts], float)
    # Only one point beyond 85% released counts, which is the usual rule.
    keep = []
    over = 0
    for i in range(len(t)):
        if R[i] > 85 and T[i] > 85:
            over += 1
            if over > 1:
                continue
        keep.append(i)
    Rk, Tk = R[keep], T[keep]
    diff = float(np.mean((Rk - Tk) ** 2))
    f2 = 50 * math.log10(100 / math.sqrt(1 + diff))
    f1 = 100 * float(np.sum(np.abs(Rk - Tk))) / float(np.sum(Rk)) if float(np.sum(Rk)) else None
    rows = [row("Time points used", len(keep), fmt="int"),
            row("Points left out (more than one above 85%)", len(t) - len(keep), fmt="int"),
            row("Mean squared difference", num(diff), fmt="sig4"),
            row("Similarity factor f2", num(f2), fmt="sig4"),
            row("Difference factor f1", num(f1), fmt="sig4"),
            row("Verdict", "Similar (f2 is 50 or more)" if f2 >= 50 else "Not similar (f2 is below 50)", fmt="text"),
            row("Profiles", section=True),
            row_cells("", [cols["ref"], cols["test"], "Difference"], ["text"] * 3)]
    for i in range(len(t)):
        rows.append(row_cells(f"{t[i]:g}", [num(R[i]), num(T[i]), num(R[i] - T[i])] , ["sig4", "sig4", "sig4"]))
    chart = {"kind": "curves", "yLabel": "Released (%)",
             "curves": [{"title": cols["ref"], "x": t, "y": [float(v) for v in R]}, {"title": cols["test"], "x": t, "y": [float(v) for v in T]}]}
    return {"tabs": [{"title": "Profile similarity", "columns": ["", "", "", ""], "rows": rows, "chart": chart}],
            "values": {"f2": num(f2), "f1": num(f1), "similar": bool(f2 >= 50), "used": len(keep)}}
