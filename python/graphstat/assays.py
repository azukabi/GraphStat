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
