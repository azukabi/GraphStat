"""Lab assay helpers (0.25): Western blot band ratios and protein assays (Bradford/BCA).

Each helper reads one multiple-variables table in long form, one row per lane or well, with
columns found by name. The `columns` parameter maps each role to another column title.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import variables


# ---------- reading the table ----------

def _find(vars_, want):
    if not want:
        return None
    w = str(want).strip().lower()
    for v in vars_:
        if v["name"].strip().lower() == w:
            return v
    return None


def read_columns(data, params, defaults, required):
    """The table's columns for each role, and its row count. Raises when a required column is missing."""
    vars_, n = variables(data)
    cols = {**defaults, **(params.get("columns") or {})}
    found = {k: _find(vars_, name) for k, name in cols.items()}
    missing = [cols[k] for k in required if found.get(k) is None]
    if missing:
        names = ", ".join(f'"{m}"' for m in missing)
        raise ValueError(f"The table needs a column named {names}. Pick the columns in the analysis settings.")
    return found, n, cols


def text_at(found, key, i):
    v = found.get(key)
    if v is None:
        return ""
    t = v["text"][i] if v["text"] else None
    if t not in (None, ""):
        return str(t).strip()
    x = v["num"][i]
    return "" if np.isnan(x) else f"{x:g}"


def num_at(found, key, i):
    v = found.get(key)
    if v is None:
        return None
    x = v["num"][i]
    return None if np.isnan(x) else float(x)


def ordered(items):
    out = []
    for x in items:
        if x not in out:
            out.append(x)
    return out


def _cv(v):
    v = np.asarray(v, float)
    if len(v) < 2 or np.mean(v) == 0:
        return None
    return float(np.std(v, ddof=1) / abs(np.mean(v)) * 100)


# ---------- comparing groups, shared by the helpers ----------

def summary_rows(names, gvals, extra=None):
    rows = []
    for g in names:
        v = np.asarray(gvals[g], float)
        n = len(v)
        mean = float(np.mean(v)) if n else None
        sd = float(np.std(v, ddof=1)) if n > 1 else None
        sem = sd / math.sqrt(n) if sd is not None else None
        cells = [n, num(mean), num(sd), num(sem)]
        fm = ["int", "sig4", "sig4", "sig4"]
        if extra:
            c, f = extra(g, v)
            cells += c
            fm += f
        rows.append(row_cells(g, cells, fm))
    return rows


def compare_groups(names, gvals, control=None, compare="auto", unit="", log=False):
    """Welch's t test for two groups; for more, one-way ANOVA with Dunnett's test against the control
    (or Tukey's test for every pair when there is no control). With log, the tests use log2 values."""
    usable = [g for g in names if len(gvals[g]) >= 2]
    if compare == "none" or len(usable) < 2:
        return [], None
    tr = (lambda a: np.log2(a)) if log else (lambda a: a)
    arr = {g: tr(np.asarray(gvals[g], float)) for g in usable}
    if log and any(np.any(~np.isfinite(a)) for a in arr.values()):
        raise ValueError("Log values need every value above zero.")
    rows = [row("Comparison" + (" (on log2 values)" if log else ""), section=True)]
    if len(usable) == 2:
        a_name = control if control in usable else usable[0]
        b_name = [g for g in usable if g != a_name][0]
        a, b = arr[a_name], arr[b_name]
        r = stats.ttest_ind(b, a, equal_var=False)
        d = float(np.mean(b) - np.mean(a))
        rows.append(row("Test", "Welch's t test"))
        rows.append(row("Compared", f"{b_name} − {a_name}"))
        rows.append(row(("Difference of log2 means" if log else "Difference") + unit, num(d)))
        if log:
            rows.append(row("Ratio of geometric means", num(2.0 ** d)))
        rows.append(row("t", num(r.statistic)))
        rows.append({**row("P value", num(r.pvalue), fmt="p"), "stars": p_summary(r.pvalue)})
        return rows, {"kind": "t", "p": num(r.pvalue), "diff": num(d), "names": [a_name, b_name]}
    arrs = [arr[g] for g in usable]
    r = stats.f_oneway(*arrs)
    rows.append(row("Test", "One-way ANOVA"))
    rows.append(row("F", num(r.statistic)))
    rows.append({**row("P value", num(r.pvalue), fmt="p"), "stars": p_summary(r.pvalue)})
    test = {"kind": "anova", "p": num(r.pvalue), "names": usable, "pairs": []}
    if control in usable:
        others = [g for g in usable if g != control]
        try:
            dn = stats.dunnett(*[arr[g] for g in others], control=arr[control])
            rows.append(row(f"Each group against {control} (Dunnett)", section=True))
            rows.append(row_cells("", ["Difference", "P value"], ["text", "text"]))
            for k, g in enumerate(others):
                d = float(np.mean(arr[g]) - np.mean(arr[control]))
                rows.append({**row_cells(f"{g} − {control}", [num(d), num(dn.pvalue[k])], ["sig4", "p"]), "stars": p_summary(dn.pvalue[k])})
                test["pairs"].append({"a": control, "b": g, "p": num(dn.pvalue[k])})
        except Exception:
            pass
    else:
        try:
            tk = stats.tukey_hsd(*arrs)
            rows.append(row("Every pair (Tukey)", section=True))
            rows.append(row_cells("", ["Difference", "P value"], ["text", "text"]))
            for i in range(len(usable)):
                for j in range(i + 1, len(usable)):
                    d = float(np.mean(arrs[j]) - np.mean(arrs[i]))
                    rows.append({**row_cells(f"{usable[j]} − {usable[i]}", [num(d), num(tk.pvalue[i][j])], ["sig4", "p"]), "stars": p_summary(tk.pvalue[i][j])})
                    test["pairs"].append({"a": usable[i], "b": usable[j], "p": num(tk.pvalue[i][j])})
        except Exception:
            pass
    return rows, test


def group_table(names, gvals):
    """values.table: one column per group, for the "Graph these results" button."""
    return {"kind": "column", "columns": [{"title": g, "values": [num(x) for x in gvals[g]]} for g in names if gvals[g]]}


# ---------- Western blot ----------

BLOT_COLUMNS = {"sample": "Sample", "group": "Group", "blot": "Blot", "target": "Target", "loading": "Loading control"}


def run_blot(data, params):
    """Band intensities (from ImageJ or any gel software): each lane's target band divided by its
    loading control, then expressed as fold change against the mean of the control lanes on the
    same blot. Groups are compared on the fold changes."""
    found, n, cols = read_columns(data, params, BLOT_COLUMNS, ["group", "target", "loading"])
    lanes = []
    skipped = 0
    for i in range(n):
        g = text_at(found, "group", i)
        t = num_at(found, "target", i)
        ld = num_at(found, "loading", i)
        if not g or t is None or ld is None:
            if g or t is not None or ld is not None:
                skipped += 1
            continue
        if ld <= 0:
            skipped += 1
            continue
        lanes.append({"sample": text_at(found, "sample", i) or f"Lane {i + 1}", "group": g, "blot": text_at(found, "blot", i) or "1",
                      "target": t, "loading": ld, "ratio": t / ld})
    if not lanes:
        raise ValueError("No lanes with a group, a target band and a loading control band.")
    groups = ordered(l["group"] for l in lanes)
    control = params.get("control") or groups[0]
    if control not in groups:
        raise ValueError(f'No lanes belong to the control group "{control}".')
    blots = ordered(l["blot"] for l in lanes)
    all_ctrl = [l["ratio"] for l in lanes if l["group"] == control]
    overall = float(np.mean(all_ctrl))
    refs, borrowed = {}, []
    for b in blots:
        c = [l["ratio"] for l in lanes if l["blot"] == b and l["group"] == control]
        if c:
            refs[b] = float(np.mean(c))
        else:
            refs[b] = overall
            borrowed.append(b)
    for l in lanes:
        l["fold"] = l["ratio"] / refs[l["blot"]] if refs[l["blot"]] else None
    log = bool(params.get("log2", False))
    compare = params.get("compare", "auto")

    many = len(blots) > 1
    lane_cols = ["Lane", "Group"] + (["Blot"] if many else []) + ["Target band", "Loading control", "Target ÷ loading", f"Fold change vs {control}"] + (["log2 fold change"] if log else [])
    lane_rows = []
    for l in lanes:
        cells = [l["group"]] + ([l["blot"]] if many else []) + [num(l["target"]), num(l["loading"]), num(l["ratio"]), num(l["fold"])]
        fm = ["text"] + (["text"] if many else []) + ["sig4"] * 4
        if log:
            cells.append(num(math.log2(l["fold"])) if l["fold"] and l["fold"] > 0 else None)
            fm.append("sig4")
        lane_rows.append(row_cells(l["sample"], cells, fm))

    gvals = {g: [l["fold"] for l in lanes if l["group"] == g and l["fold"] is not None] for g in groups}

    def geo(g, v):
        pos = v[v > 0]
        return [num(float(np.exp(np.mean(np.log(pos))))) if len(pos) else None], ["sig4"]

    grows = summary_rows(groups, gvals, geo)
    crows, test = compare_groups(groups, gvals, control=control, compare=compare, log=log)
    grows += crows
    notes = []
    if borrowed:
        notes.append(f"Blot {', '.join(borrowed)} has no {control} lane, so its lanes use the mean of every {control} lane.")
    if skipped:
        notes.append(f"{skipped} row{'s' if skipped != 1 else ''} without a group, both band values or a loading value above zero {'were' if skipped != 1 else 'was'} left out.")
    for b in blots:
        lv = [l["loading"] for l in lanes if l["blot"] == b]
        cv = _cv(lv)
        if cv is not None and cv > 30:
            notes.append(f"Loading control varies a lot on blot {b} (CV {cv:.0f}%). Check that lanes were loaded evenly.")

    summary = [row("Lanes", len(lanes), fmt="int"), row("Blots", len(blots), fmt="int"), row("Control group", control),
               row("Each lane", "Target band ÷ loading control band"),
               row("Fold change", f"Lane ratio ÷ mean ratio of the {control} lanes on the same blot")]
    for nt in notes:
        summary.append(row("Note", nt))
    tabs = [
        {"title": "Fold change by group", "columns": ["", "N", "Mean", "SD", "SEM", "Geometric mean"], "rows": grows},
        {"title": "Lanes", "columns": lane_cols, "rows": lane_rows},
        {"title": "How it was worked out", "columns": ["", ""], "rows": summary},
    ]
    values = {
        "control": control, "groups": [{"name": g, "values": gvals[g]} for g in groups], "lanes": lanes,
        "refs": refs, "test": test, "notes": notes, "table": group_table(groups, gvals), "yTitle": f"Fold change vs {control}",
    }
    return {"tabs": tabs, "values": values}


# ---------- protein assay (Bradford, BCA, Lowry) ----------

PROTEIN_COLUMNS = {"type": "Type", "sample": "Sample", "conc": "Concentration", "reading": "Reading", "dilution": "Dilution"}

# µg of protein per µL of sample, for each concentration unit.
UG_PER_UL = {"µg/mL": 0.001, "mg/mL": 1.0, "µg/µL": 1.0, "ng/µL": 0.001}


def run_protein(data, params):
    """A protein assay: standards of known concentration make a curve, each sample's mean reading
    is read off it and multiplied by its dilution, and the volume to load for a set amount of
    protein per lane is worked out."""
    from .elisa import MODEL_NAMES, curve_points, fit_curve, interpolate

    found, n, cols = read_columns(data, params, PROTEIN_COLUMNS, ["type", "reading"])
    model = params.get("model", "linear")
    if model not in ("linear", "4pl", "5pl", "loglog"):
        model = "linear"
    units = params.get("units", "µg/mL")
    if units not in UG_PER_UL:
        units = "µg/mL"
    target = float(params.get("targetUg", 20) or 20)
    lane = float(params.get("laneVolume", 20) or 20)
    level = float(params.get("ciLevel", 0.95) or 0.95)
    std_x, std_y, samples, blanks = [], [], {}, []
    for i in range(n):
        kind = text_at(found, "type", i).lower()
        y = num_at(found, "reading", i)
        if y is None or not kind:
            continue
        if kind.startswith("blank"):
            blanks.append(y)
        elif kind.startswith("st") or kind.startswith("cal"):
            x = num_at(found, "conc", i)
            if x is not None:
                std_x.append(x)
                std_y.append(y)
        elif kind.startswith("sam") or kind.startswith("unk"):
            name = text_at(found, "sample", i) or f"Sample {len(samples) + 1}"
            s = samples.setdefault(name, {"readings": [], "dilution": None})
            s["readings"].append(y)
            d = num_at(found, "dilution", i)
            if d is not None and d > 0:
                s["dilution"] = d
    if len(std_x) < 2:
        raise ValueError("The protein assay needs at least two Standard rows with a concentration.")
    blank = float(np.mean(blanks)) if blanks else 0.0
    sx = np.asarray(std_x, float)
    sy = np.asarray(std_y, float) - blank
    fit = fit_curve(model, sx, sy)
    lo_std, hi_std = float(sx.min()), float(sx.max())
    per = UG_PER_UL[units]
    out = []
    for name, s in samples.items():
        m = float(np.mean(s["readings"])) - blank
        dil = s["dilution"] or 1.0
        x, lo, hi = interpolate(fit, m, len(s["readings"]), level)
        note = ""
        if x is None:
            note = "Outside the curve"
        elif x < lo_std:
            note = "Below the lowest standard"
        elif x > hi_std:
            note = "Above the highest standard"
        conc = x * dil if x is not None else None
        ug_ul = conc * per if conc is not None else None
        vol = target / ug_ul if ug_ul and ug_ul > 0 else None
        if vol is not None and vol > lane:
            note = (note + "; " if note else "") + f"Needs more than {lane:g} µL"
        out.append({"name": name, "n": len(s["readings"]), "mean": m, "cv": _cv(s["readings"]), "dilution": dil, "onCurve": x,
                    "conc": conc, "lo": lo * dil if lo is not None else None, "hi": hi * dil if hi is not None else None,
                    "volume": vol, "buffer": (lane - vol) if vol is not None and vol <= lane else None, "note": note})
    pct = f"{level * 100:g}%"
    srows = []
    for s in out:
        srows.append(row_cells(s["name"], [s["n"], num(s["mean"]), num(s["cv"]), f'{s["dilution"]:g}', num(s["conc"]),
                                           {"low": num(s["lo"]), "high": num(s["hi"])} if s["lo"] is not None else None,
                                           num(s["volume"]), num(s["buffer"]), s["note"]],
                               ["int", "sig4", "sig4", "text", "sig4", "ci", "sig4", "sig4", "text"]))
    from .elisa import PARAM_NAMES
    crow = [row("Model", MODEL_NAMES[model]), row("Blank subtracted", num(blank)), row("Standards", len(sx), fmt="int")]
    for nm, v in zip(PARAM_NAMES[model], fit["p"]):
        crow.append(row(nm, num(v)))
    crow.append(row("R²", num(fit["r2"])))
    crow.append(row("Range of the standards", f"{lo_std:g} to {hi_std:g} {units}"))
    cx, cy = curve_points(fit)
    tabs = [
        {"title": "Samples and volumes to load", "columns": ["Sample", "Wells", "Mean reading", "CV%", "Dilution", f"Protein ({units})", f"{pct} CI", f"µL for {target:g} µg", f"Buffer to {lane:g} µL", "Note"], "rows": srows},
        {"title": "Standard curve", "columns": ["", ""], "rows": crow,
         "chart": {"kind": "elisaCurve", "log": model in ("4pl", "5pl", "loglog"), "xLabel": f"Protein ({units})", "yLabel": "Reading" + (" (blank subtracted)" if blanks else ""),
                   "curve": {"x": [num(v) for v in cx], "y": [num(v) for v in cy]},
                   "standards": [{"x": num(a), "y": num(b)} for a, b in zip(sx, sy)],
                   "samples": [{"x": num(s["onCurve"]), "y": num(s["mean"]), "name": s["name"], "flag": s["onCurve"] is None} for s in out]}},
    ]
    values = {"model": model, "units": units, "blank": num(blank), "params": [num(v) for v in fit["p"]], "r2": num(fit["r2"]),
              "samples": [{k: (num(v) if isinstance(v, float) else v) for k, v in s.items()} for s in out], "targetUg": target, "laneVolume": lane}
    return {"tabs": tabs, "values": values}


# ---------- cell viability and IC50 ----------

VIABILITY_COLUMNS = {"type": "Type", "compound": "Compound", "dose": "Concentration", "reading": "Reading"}


def _logistic(x, bottom, top, logic50, hill):
    """Falling (hill > 0) or rising curve on log10 dose."""
    return bottom + (top - bottom) / (1.0 + np.power(10.0, (x - logic50) * hill))


def fit_ic50(logx, y, fix_top=None, fix_bottom=None):
    """Least-squares 4-parameter logistic on log10 dose. Returns the parameters, their standard errors,
    the residual sum of squares and degrees of freedom."""
    from scipy import optimize

    logx = np.asarray(logx, float)
    y = np.asarray(y, float)
    free = [fix_bottom is None, fix_top is None, True, True]
    k = sum(free)
    if len(y) <= k:
        raise ValueError("Too few points to fit a curve.")
    order = np.argsort(logx)
    lo, hi = float(np.min(y)), float(np.max(y))
    mid = float(logx[order][np.argmin(np.abs(y[order] - (lo + hi) / 2))])
    falling = np.corrcoef(logx, y)[0, 1] < 0 if np.std(logx) > 0 and np.std(y) > 0 else True
    guess = [lo if fix_bottom is None else fix_bottom, hi if fix_top is None else fix_top, mid, 1.0 if falling else -1.0]

    def full(q):
        it = iter(q)
        return [next(it) if f else (fix_bottom if i == 0 else fix_top) for i, f in enumerate(free)]

    def f(x, *q):
        return _logistic(x, *full(q))

    p0 = [g for g, fr in zip(guess, free) if fr]
    best = None
    for h0 in (p0[-1], p0[-1] * 2, p0[-1] * 0.5):
        try:
            q, cov = optimize.curve_fit(f, logx, y, p0=p0[:-1] + [h0], maxfev=20000)
        except Exception:
            continue
        ss = float(np.sum((y - f(logx, *q)) ** 2))
        if best is None or ss < best[2]:
            best = (q, cov, ss)
    if best is None:
        raise ValueError("The curve could not be fitted.")
    q, cov, ss = best
    se_q = np.sqrt(np.clip(np.diag(cov), 0, None)) if np.all(np.isfinite(cov)) else np.full(len(q), np.nan)
    p = full(q)
    se = []
    it = iter(se_q)
    for fr in free:
        se.append(next(it) if fr else None)
    sst = float(np.sum((y - np.mean(y)) ** 2))
    return {"p": p, "se": se, "ss": ss, "df": len(y) - k, "k": k, "r2": 1 - ss / sst if sst > 0 else None, "n": len(y)}


def _curve_xy(fit, logx, n=120):
    a, b = float(np.min(logx)), float(np.max(logx))
    pad = (b - a) * 0.1 or 0.5
    xs = np.linspace(a - pad, b + pad, n)
    return [num(v) for v in np.power(10.0, xs)], [num(v) for v in _logistic(xs, *fit["p"])]


def run_viability(data, params):
    """Cell viability as percent of the untreated control (after subtracting the blank), with a
    4-parameter logistic fit and IC50 for each compound, and a test of whether the IC50s differ."""
    found, n, cols = read_columns(data, params, VIABILITY_COLUMNS, ["dose", "reading"])
    rows_ = []
    for i in range(n):
        y = num_at(found, "reading", i)
        if y is None:
            continue
        rows_.append({"type": text_at(found, "type", i).lower(), "compound": text_at(found, "compound", i) or "Compound", "dose": num_at(found, "dose", i), "y": y})
    blanks = [r["y"] for r in rows_ if r["type"].startswith("blank")]
    blank = float(np.mean(blanks)) if blanks else 0.0
    ctrl_rows = [r for r in rows_ if r["type"].startswith("control") or r["type"].startswith("untreated") or r["type"].startswith("vehicle")]
    zero_rows = [r for r in rows_ if not r["type"].startswith("blank") and r not in ctrl_rows and r["dose"] == 0]
    pooled = [r["y"] for r in ctrl_rows] or [r["y"] for r in zero_rows]
    if not pooled:
        raise ValueError("No control wells: mark them Control in the Type column, or give them concentration 0.")
    treated = [r for r in rows_ if not r["type"].startswith("blank") and r not in ctrl_rows and r["dose"] is not None and r["dose"] > 0]
    compounds = ordered(r["compound"] for r in treated)
    if not compounds:
        raise ValueError("No treated wells with a concentration above zero.")
    inhibit = params.get("measure", "viability") == "inhibition"
    fix_top = 0.0 if inhibit else 100.0
    fix_bottom = 100.0 if inhibit else 0.0
    constrain = params.get("constrain", "none")
    units = (params.get("units") or "").strip()
    u = f" ({units})" if units else ""
    ylab = "Inhibition (%)" if inhibit else "Viability (% of control)"
    out_rows, series, fits, summary = [], [], {}, []
    for c in compounds:
        own = [r["y"] for r in zero_rows if r["compound"] == c] + [r["y"] for r in ctrl_rows if r["compound"] == c and r["compound"] != "Compound"]
        ctrl = float(np.mean(own if own else pooled))
        denom = ctrl - blank
        if denom == 0:
            raise ValueError(f"The control of {c} equals the blank, so percentages can't be worked out.")
        pts = [(r["dose"], (r["y"] - blank) / denom * 100.0) for r in treated if r["compound"] == c]
        if inhibit:
            pts = [(d, 100.0 - v) for d, v in pts]
        lx = np.log10([d for d, _ in pts])
        yy = np.array([v for _, v in pts])
        doses = sorted(set(d for d, _ in pts))
        means = [{"x": num(d), "y": num(np.mean([v for dd, v in pts if dd == d])), "err": num(np.std([v for dd, v in pts if dd == d], ddof=1)) if sum(1 for dd, _ in pts if dd == d) > 1 else None} for d in doses]
        try:
            fit = fit_ic50(lx, yy, fix_top if constrain in ("top", "both") else None, fix_bottom if constrain in ("bottom", "both") else None)
        except ValueError as e:
            summary.append(row_cells(c, [None, None, None, None, None, None, len(pts), str(e)], ["sig4", "ci", "sig4", "sig4", "sig4", "sig4", "int", "text"]))
            series.append({"name": c, "points": means})
            continue
        fits[c] = (fit, lx, yy)
        b, t, lic, h = fit["p"]
        se = fit["se"][2]
        tcrit = stats.t.ppf(0.975, fit["df"]) if fit["df"] > 0 else float("nan")
        ci = {"low": num(10 ** (lic - tcrit * se)), "high": num(10 ** (lic + tcrit * se))} if se is not None and np.isfinite(se) and np.isfinite(tcrit) else None
        note = ""
        if lic < float(np.min(lx)) or lic > float(np.max(lx)):
            note = "IC50 outside the tested range"
        if (b > 50 and t > 50) or (b < 50 and t < 50):
            note = "Curve doesn't cross 50%"
        summary.append(row_cells(c, [num(10 ** lic), ci, num(lic), num(h), num(t), num(b), len(pts), note], ["sig4", "ci", "sig4", "sig4", "sig4", "sig4", "int", "text"]))
        cx, cy = _curve_xy(fit, lx)
        series.append({"name": c, "points": means, "curve": {"x": cx, "y": cy}})
        for d, v in pts:
            out_rows.append(row_cells(c, [num(d), num(v)], ["sig4", "sig4"]))
    tabs = [{"title": "IC50 of each compound", "columns": ["Compound", f"IC50{u}", "95% CI", "log IC50", "Hill slope", "Top", "Bottom", "Points", "Note"], "rows": summary,
             "chart": {"kind": "fitCurves", "logX": True, "xLabel": f"Concentration{u}", "yLabel": ylab, "refY": 50, "series": series}}]
    test = None
    if len(fits) >= 2:
        # Extra sum-of-squares F test: one log IC50 shared by every compound, other parameters separate.
        from scipy import optimize

        names = list(fits)
        ss_sep = sum(f[0]["ss"] for f in fits.values())
        df_sep = sum(f[0]["df"] for f in fits.values())
        start = [v for nm in names for j, v in enumerate(fits[nm][0]["p"]) if j != 2]
        shared0 = float(np.mean([fits[nm][0]["p"][2] for nm in names]))

        def resid(q):
            out = []
            for k, nm in enumerate(names):
                b, t, h = q[3 * k: 3 * k + 3]
                _, lx, yy = fits[nm]
                out.append(yy - _logistic(lx, b, t, q[-1], h))
            return np.concatenate(out)

        try:
            r = optimize.least_squares(resid, np.array(start + [shared0]), method="lm", max_nfev=20000)
            ss_sh = float(np.sum(r.fun ** 2))
            df_sh = sum(len(fits[nm][2]) for nm in names) - len(r.x)
            ddf = df_sh - df_sep
            if ddf > 0 and df_sep > 0 and ss_sep > 0:
                F = ((ss_sh - ss_sep) / ddf) / (ss_sep / df_sep)
                p = float(stats.f.sf(F, ddf, df_sep))
                test = {"F": num(F), "df1": ddf, "df2": df_sep, "p": num(p)}
        except Exception:
            test = None
    crow = []
    if test:
        crow = [row("Do the IC50s differ?", section=True), row("Test", "Extra sum-of-squares F test (one shared IC50 against one per compound)"),
                row("F", num(test["F"])), row("Degrees of freedom", f'{test["df1"]}, {test["df2"]}'),
                {**row("P value", test["p"], fmt="p"), "stars": p_summary(test["p"])}]
    if crow:
        tabs.append({"title": "Comparing the IC50s", "columns": ["", ""], "rows": crow})
    tabs.append({"title": "Each well", "columns": ["Compound", f"Concentration{u}", ylab], "rows": out_rows})
    # values.table: an XY table on log10 dose, one data set per compound (replicates side by side).
    doses = sorted(set(r["dose"] for r in treated))
    reps = 1
    per = {}
    for c in compounds:
        per[c] = {d: [] for d in doses}
        own = [r["y"] for r in zero_rows if r["compound"] == c]
        ctrl = float(np.mean(own if own else pooled))
        for r in treated:
            if r["compound"] == c:
                v = (r["y"] - blank) / (ctrl - blank) * 100.0
                per[c][r["dose"]].append(100.0 - v if inhibit else v)
        reps = max(reps, max(len(v) for v in per[c].values()))
    table = {"kind": "xy", "x": [num(math.log10(d)) for d in doses], "xTitle": f"log10 concentration{u}",
             "columns": [{"title": c, "reps": [[num(per[c][d][k]) if k < len(per[c][d]) else None for d in doses] for k in range(reps)]} for c in compounds]}
    values = {"blank": num(blank), "control": num(float(np.mean(pooled))), "compounds": compounds, "test": test, "table": table, "yTitle": ylab,
              "ic50": {c: num(10 ** fits[c][0]["p"][2]) for c in fits}}
    return {"tabs": tabs, "values": values}


# ---------- enzyme kinetics ----------

KINETICS_COLUMNS = {"substrate": "Substrate", "rate": "Rate", "inhibitor": "Inhibitor"}


def _mm_models():
    # Each model: rate as a function of substrate S and inhibitor I, and its parameter names.
    return {
        "competitive": (lambda S, I, Vmax, Km, Ki: Vmax * S / (Km * (1 + I / Ki) + S), ["Vmax", "Km", "Ki"]),
        "noncompetitive": (lambda S, I, Vmax, Km, Ki: Vmax / (1 + I / Ki) * S / (Km + S), ["Vmax", "Km", "Ki"]),
        "uncompetitive": (lambda S, I, Vmax, Km, Ki: Vmax * S / (Km + S * (1 + I / Ki)), ["Vmax", "Km", "Ki"]),
        "mixed": (lambda S, I, Vmax, Km, Ki, alpha: Vmax * S / (Km * (1 + I / Ki) + S * (1 + I / (alpha * Ki))), ["Vmax", "Km", "Ki", "Alpha"]),
    }


MODEL_LABELS = {"competitive": "Competitive", "noncompetitive": "Non-competitive", "uncompetitive": "Uncompetitive", "mixed": "Mixed"}


def run_kinetics(data, params):
    """Michaelis-Menten fit of rate against substrate. With an inhibitor column, every inhibitor
    level is fitted together under four kinds of inhibition, ranked by AICc."""
    from scipy import optimize

    found, n, cols = read_columns(data, params, KINETICS_COLUMNS, ["substrate", "rate"])
    S, V, I = [], [], []
    for i in range(n):
        s, v = num_at(found, "substrate", i), num_at(found, "rate", i)
        if s is None or v is None:
            continue
        S.append(s)
        V.append(v)
        I.append(num_at(found, "inhibitor", i) or 0.0 if found.get("inhibitor") is not None else 0.0)
    S, V, I = np.array(S), np.array(V), np.array(I)
    if len(S) < 3:
        raise ValueError("Michaelis-Menten needs at least three rates.")
    su = (params.get("substrateUnits") or "").strip()
    ru = (params.get("rateUnits") or "").strip()
    iu = (params.get("inhibitorUnits") or su).strip()
    levels = sorted(set(I.tolist()))
    level = 0.95
    rows_ = []
    vmax0 = float(np.max(V)) * 1.2
    km0 = float(np.median(S[S > 0])) if np.any(S > 0) else 1.0

    def aicc(ss, n_, k):
        if ss <= 0 or n_ - k - 1 <= 0:
            return None
        return n_ * math.log(ss / n_) + 2 * k + 2 * k * (k + 1) / (n_ - k - 1)

    def ci_rows(names, q, cov, df):
        out = []
        t = stats.t.ppf(1 - (1 - level) / 2, df) if df > 0 else float("nan")
        for j, nm in enumerate(names):
            se = math.sqrt(cov[j, j]) if np.all(np.isfinite(cov)) and cov[j, j] >= 0 else None
            ci = {"low": num(q[j] - t * se), "high": num(q[j] + t * se)} if se is not None and np.isfinite(t) else None
            out.append(row_cells(nm, [num(q[j]), num(se), ci], ["sig4", "sig4", "ci"]))
        return out

    series = []
    best = None
    models = []
    base = S[I == 0] if np.any(I == 0) else S
    if len(levels) == 1:
        q, cov = optimize.curve_fit(lambda s, vm, km: vm * s / (km + s), S, V, p0=[vmax0, km0], maxfev=20000)
        ss = float(np.sum((V - q[0] * S / (q[1] + S)) ** 2))
        df = len(S) - 2
        rows_ += [row("Michaelis-Menten", section=True)]
        rows_.append(row_cells("", ["Best fit", "SE", f"{level * 100:g}% CI"], ["text", "text", "text"]))
        rows_ += ci_rows([f"Vmax{(' (' + ru + ')') if ru else ''}", f"Km{(' (' + su + ')') if su else ''}"], q, cov, df)
        sst = float(np.sum((V - V.mean()) ** 2))
        rows_.append(row("R²", num(1 - ss / sst) if sst > 0 else None))
        rows_.append(row("kcat", "Vmax ÷ enzyme concentration (type the enzyme amount to get it)"))
        params_out = {"Vmax": num(q[0]), "Km": num(q[1])}
        xs = np.linspace(0, float(S.max()) * 1.1, 120)
        series.append({"name": "Rate", "points": [{"x": num(s), "y": num(v)} for s, v in zip(S, V)], "curve": {"x": [num(x) for x in xs], "y": [num(q[0] * x / (q[1] + x)) for x in xs]}})
    else:
        for key, (f, names) in _mm_models().items():
            p0 = [vmax0, km0, max(levels) or 1.0] + ([1.0] if key == "mixed" else [])
            bounds = ([0, 0, 1e-12] + ([1e-6] if key == "mixed" else []), [np.inf] * len(p0))
            try:
                q, cov = optimize.curve_fit(lambda X, *pp: f(X[0], X[1], *pp), np.vstack([S, I]), V, p0=p0, bounds=bounds, maxfev=40000)
            except Exception:
                continue
            pred = f(S, I, *q)
            ss = float(np.sum((V - pred) ** 2))
            models.append({"key": key, "q": q, "cov": cov, "ss": ss, "k": len(q), "aicc": aicc(ss, len(V), len(q) + 1), "names": names, "f": f})
        if not models:
            raise ValueError("None of the inhibition models could be fitted.")
        ranked = sorted([m for m in models if m["aicc"] is not None], key=lambda m: m["aicc"]) or models
        best = ranked[0]
        lo = min(m["aicc"] for m in ranked if m["aicc"] is not None) if ranked[0]["aicc"] is not None else None
        rows_.append(row("Kind of inhibition, ranked by AICc", section=True))
        rows_.append(row_cells("", ["AICc", "Δ AICc", "Akaike weight (%)"], ["text", "text", "text"]))
        ws = np.array([math.exp(-0.5 * (m["aicc"] - lo)) if lo is not None and m["aicc"] is not None else 0 for m in ranked])
        ws = ws / ws.sum() if ws.sum() > 0 else ws
        for m, w in zip(ranked, ws):
            rows_.append(row_cells(MODEL_LABELS[m["key"]], [num(m["aicc"]), num(m["aicc"] - lo) if lo is not None else None, num(w * 100)], ["sig4", "sig4", "sig4"]))
        rows_.append(row(f"Best: {MODEL_LABELS[best['key']]}", section=True))
        rows_.append(row_cells("", ["Best fit", "SE", f"{level * 100:g}% CI"], ["text", "text", "text"]))
        unit_names = []
        for nm in best["names"]:
            unit = {"Vmax": ru, "Km": su, "Ki": iu}.get(nm, "")
            unit_names.append(f"{nm} ({unit})" if unit else nm)
        rows_ += ci_rows(unit_names, best["q"], best["cov"], len(V) - best["k"])
        params_out = {nm: num(v) for nm, v in zip(best["names"], best["q"])}
        xs = np.linspace(0, float(S.max()) * 1.1, 120)
        for lv in levels:
            m = I == lv
            series.append({"name": f"Inhibitor {lv:g}{(' ' + iu) if iu else ''}", "points": [{"x": num(s), "y": num(v)} for s, v in zip(S[m], V[m])],
                           "curve": {"x": [num(x) for x in xs], "y": [num(v) for v in best["f"](xs, np.full_like(xs, lv), *best["q"])]}})
    tabs = [{"title": "Kinetics", "columns": ["", "", "", ""], "rows": rows_,
             "chart": {"kind": "fitCurves", "logX": False, "xLabel": f"Substrate{(' (' + su + ')') if su else ''}", "yLabel": f"Rate{(' (' + ru + ')') if ru else ''}", "series": series}}]
    # Lineweaver-Burk points, for checking by eye only.
    lb = []
    for lv in levels:
        m = (I == lv) & (S > 0) & (V > 0)
        lb.append({"name": f"{lv:g}", "points": [{"x": num(1 / s), "y": num(1 / v)} for s, v in zip(S[m], V[m])]})
    tabs.append({"title": "Double reciprocal (for checking)", "columns": ["", ""], "rows": [row("Note", "1/rate against 1/substrate. Use it to look at the pattern; the fitted values come from the direct fit.")],
                 "chart": {"kind": "fitCurves", "logX": False, "xLabel": "1 / substrate", "yLabel": "1 / rate", "series": lb}})
    values = {"params": params_out, "best": best["key"] if best else "mm", "levels": levels}
    return {"tabs": tabs, "values": values}
