"""0.29: showing that a method works, and that the people and instruments measuring with it agree.

* Method validation: is the response a straight line over the range, does it give back what was
  put in, and how much does a result wobble when the same sample is measured again on the same day
  (repeatability) or on another day by another analyst (intermediate precision)?
* Gage R&R: of everything the measurements vary by, how much is the parts really differing and how
  much is the measuring itself?
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at

VALID_COLUMNS = {"level": "Nominal", "run": "Run", "measured": "Measured"}
GAGE_COLUMNS = {"part": "Part", "operator": "Operator", "measured": "Measured"}


def _records(data, params, columns, required):
    found, n, names = read_columns(data, params, columns, required)
    recs = []
    for i in range(n):
        y = num_at(found, "measured", i)
        if y is None:
            continue
        rec = {"y": y}
        for key in columns:
            if key == "measured":
                continue
            rec[key] = text_at(found, key, i)
            rec[key + "_num"] = num_at(found, key, i)
        recs.append(rec)
    if len(recs) < 4:
        raise ValueError("At least four measurements are needed.")
    return recs, names


def _levels(recs, key):
    out = []
    for r in recs:
        v = r.get(key)
        if v and v not in out:
            out.append(v)
    return out


# ------------------------------------------------------------------ method validation

def _line(x, y):
    n = len(x)
    sx, sy = float(np.mean(x)), float(np.mean(y))
    sxx = float(np.sum((x - sx) ** 2))
    b1 = float(np.sum((x - sx) * (y - sy))) / sxx if sxx else float("nan")
    b0 = sy - b1 * sx
    fit = b0 + b1 * x
    resid = y - fit
    df = n - 2
    mse = float(resid @ resid) / df if df > 0 else float("nan")
    se1 = math.sqrt(mse / sxx) if sxx and df > 0 else float("nan")
    se0 = math.sqrt(mse * (1 / n + sx * sx / sxx)) if sxx and df > 0 else float("nan")
    ss_tot = float(np.sum((y - sy) ** 2))
    r2 = 1 - float(resid @ resid) / ss_tot if ss_tot else float("nan")
    return {"b0": b0, "b1": b1, "se0": se0, "se1": se1, "df": df, "mse": mse, "r2": r2, "resid": resid, "fit": fit}


def _lack_of_fit(x, y, fit):
    """Replicates at each level let the scatter be split into pure error and anything the straight
    line fails to follow."""
    groups = {}
    for xi, yi in zip(x, y):
        groups.setdefault(round(float(xi), 12), []).append(yi)
    k = len(groups)
    if k < 3 or all(len(v) < 2 for v in groups.values()):
        return None
    ss_pe = sum(float(np.sum((np.array(v) - np.mean(v)) ** 2)) for v in groups.values())
    df_pe = len(y) - k
    ss_res = float(fit["resid"] @ fit["resid"])
    ss_lof = ss_res - ss_pe
    df_lof = k - 2
    if df_pe < 1 or df_lof < 1 or ss_pe <= 0:
        return None
    f = (ss_lof / df_lof) / (ss_pe / df_pe)
    return {"f": f, "df1": df_lof, "df2": df_pe, "p": float(stats.f.sf(f, df_lof, df_pe))}


def _components(ys_by_run):
    """One-way random model: within-run variance, and the variance added between runs."""
    runs = [np.array(v, dtype=float) for v in ys_by_run.values() if len(v) >= 1]
    k = len(runs)
    ns = [len(r) for r in runs]
    total_n = sum(ns)
    if k < 1 or total_n < 2:
        return None
    grand = float(np.mean(np.concatenate(runs)))
    ss_w = sum(float(np.sum((r - r.mean()) ** 2)) for r in runs)
    df_w = total_n - k
    ms_w = ss_w / df_w if df_w > 0 else 0.0
    ss_b = sum(len(r) * (float(r.mean()) - grand) ** 2 for r in runs)
    df_b = k - 1
    ms_b = ss_b / df_b if df_b > 0 else 0.0
    n0 = (total_n - sum(n * n for n in ns) / total_n) / df_b if df_b > 0 else 1.0
    var_b = max(0.0, (ms_b - ms_w) / n0) if df_b > 0 and n0 > 0 else 0.0
    return {"mean": grand, "within": ms_w, "between": var_b, "n": total_n, "runs": k}


def run_validation(data, params):
    """Linearity, recovery and precision of a method, from samples of known content."""
    recs, names = _records(data, params, VALID_COLUMNS, ("measured",))
    for r in recs:
        if r.get("level_num") is None:
            raise ValueError("The nominal (known) amount must be a number in every row.")
    x = np.array([r["level_num"] for r in recs], dtype=float)
    y = np.array([r["y"] for r in recs], dtype=float)
    if len(set(x.tolist())) < 2:
        raise ValueError("Linearity needs samples at more than one nominal amount.")
    conf = float(params.get("confidence", 0.95))
    fit = _line(x, y)
    t = float(stats.t.isf((1 - conf) / 2, fit["df"])) if fit["df"] > 0 else float("nan")
    rows = [
        row("Slope", num(fit["b1"]), fmt="sig4", section="Is it a straight line?"),
        row(f"{int(conf * 100)}% confidence interval of the slope", f"{fit['b1'] - t * fit['se1']:.4g} to {fit['b1'] + t * fit['se1']:.4g}"),
        row("Intercept", num(fit["b0"]), fmt="sig4"),
        row(f"{int(conf * 100)}% confidence interval of the intercept", f"{fit['b0'] - t * fit['se0']:.4g} to {fit['b0'] + t * fit['se0']:.4g}"),
        row("Intercept differs from zero?", "Yes" if abs(fit["b0"]) > t * fit["se0"] else "No, which is what you want"),
        row("R squared", num(fit["r2"]), fmt="sig4"),
    ]
    lof = _lack_of_fit(x, y, fit)
    if lof:
        rows.append(row_cells("Lack of fit (a curve hiding in the residuals)", [num(lof["f"]), num(lof["p"])], ["dec3", "p"]))
        rows.append(row("Reading", "A small P value here means a straight line does not follow the data over this range." if lof["p"] < 0.05 else "No sign of a curve: the straight line follows the data."))

    # Recovery, level by level.
    rec_rows = []
    recoveries = []
    for lv in sorted(set(x.tolist())):
        vals = y[x == lv]
        if lv == 0:
            continue
        pct = float(np.mean(vals)) / lv * 100
        sd = float(np.std(vals, ddof=1)) if len(vals) > 1 else float("nan")
        cv = sd / float(np.mean(vals)) * 100 if len(vals) > 1 and np.mean(vals) else float("nan")
        recoveries.append(pct)
        rec_rows.append(row_cells(f"{lv:g}", [num(float(np.mean(vals))), num(pct), num(cv), num(len(vals))], ["sig4", "dec1", "dec2", "int"]))
    if recoveries:
        rec_rows.append(row_cells("All levels", [None, num(float(np.mean(recoveries))), None, num(len(y))], [None, "dec1", None, "int"]))

    # Precision: within a run, and with runs added in.
    prec_rows = []
    cvs = []
    if any(r.get("run") for r in recs):
        by_level = {}
        for r in recs:
            by_level.setdefault(r.get("level") or f"{r['level_num']:g}", {}).setdefault(r.get("run") or "1", []).append(r["y"])
        for lv, runs in by_level.items():
            c = _components(runs)
            if not c:
                continue
            sr = math.sqrt(c["within"])
            si = math.sqrt(c["within"] + c["between"])
            prec_rows.append(row_cells(lv, [num(sr), num(sr / c["mean"] * 100 if c["mean"] else None),
                                            num(si), num(si / c["mean"] * 100 if c["mean"] else None), num(c["runs"])],
                                       ["sig4", "dec2", "sig4", "dec2", "int"]))
            if c["mean"]:
                cvs.append(si / c["mean"] * 100)
    else:
        prec_rows.append(row("Runs", "No Run column was given, so repeatability alone could be worked out."))
        for lv in sorted(set(x.tolist())):
            vals = y[x == lv]
            if len(vals) < 2:
                continue
            sd = float(np.std(vals, ddof=1))
            prec_rows.append(row_cells(f"{lv:g}", [num(sd), num(sd / float(np.mean(vals)) * 100), None, None, num(len(vals))],
                                       ["sig4", "dec2", None, None, "int"]))
            if np.mean(vals):
                cvs.append(sd / float(np.mean(vals)) * 100)

    # An uncertainty budget: the pieces that go into one reported result.
    # The precision that goes into the budget is the typical one over the levels.
    u_prec = float(np.mean(cvs)) if cvs else (float(np.std(y, ddof=1)) / float(np.mean(y)) * 100 if len(y) > 1 and np.mean(y) else float("nan"))
    bias = float(np.mean(recoveries)) - 100 if recoveries else 0.0
    u_bias = float(np.std(recoveries, ddof=1)) / math.sqrt(len(recoveries)) if len(recoveries) > 1 else 0.0
    combined = math.sqrt(u_prec ** 2 + bias ** 2 / 3 + u_bias ** 2)
    budget = [
        row_cells("Precision (how much a repeat moves)", [num(u_prec)], ["dec2"]),
        row_cells("Bias (how far the mean recovery sits from 100%)", [num(bias)], ["dec2"]),
        row_cells("Uncertainty of that bias", [num(u_bias)], ["dec2"]),
        row_cells("Combined standard uncertainty (%)", [num(combined)], ["dec2"]),
        row_cells("Expanded uncertainty, k = 2 (%)", [num(combined * 2)], ["dec2"]),
        row("Reading", "A result should be quoted as the value plus or minus the expanded uncertainty, which covers about 95% of where the true value lies."),
    ]

    order = np.argsort(x)
    chart = {"kind": "fitCurves", "logX": False, "xLabel": names.get("level", "Nominal"), "yLabel": names.get("measured", "Measured"),
             "series": [{"name": "Measured",
                         "points": [{"x": num(xv), "y": num(yv)} for xv, yv in zip(x.tolist(), y.tolist())],
                         "curve": {"x": [num(v) for v in x[order].tolist()], "y": [num(v) for v in fit["fit"][order].tolist()]}}]}
    return {"tabs": [
        {"title": "Linearity", "columns": ["", "F", "P value", ""], "rows": rows, "chart": chart},
        {"title": "Recovery", "columns": ["Nominal", "Mean measured", "Recovery (%)", "CV (%)", "n"], "rows": rec_rows},
        {"title": "Precision", "columns": ["Level", "Repeatability SD", "Repeatability CV (%)", "Intermediate SD", "Intermediate CV (%)", "Runs"], "rows": prec_rows},
        {"title": "Uncertainty", "columns": ["", "Per cent"], "rows": budget},
    ], "values": {"slope": num(fit["b1"]), "intercept": num(fit["b0"]), "r2": num(fit["r2"]),
                  "recovery": num(float(np.mean(recoveries))) if recoveries else None,
                  "repeatCV": num(u_prec), "expanded": num(combined * 2),
                  "lackOfFit": num(lof["p"]) if lof else None}}


# ------------------------------------------------------------------ Gage R&R

def run_gagerr(data, params):
    """How much of the spread in the measurements is the parts, and how much is the measuring."""
    recs, names = _records(data, params, GAGE_COLUMNS, ("part", "measured"))
    parts = _levels(recs, "part")
    opers = _levels(recs, "operator") or ["Everyone"]
    for r in recs:
        if not r.get("operator"):
            r["operator"] = "Everyone"
    cells = {}
    for r in recs:
        cells.setdefault((r["part"], r["operator"]), []).append(r["y"])
    reps = min(len(v) for v in cells.values())
    if len(parts) < 2:
        raise ValueError("A Gage R&R needs at least two parts.")
    y_all = np.array([r["y"] for r in recs], dtype=float)
    grand = float(np.mean(y_all))

    def mean_of(pred):
        vals = [r["y"] for r in recs if pred(r)]
        return float(np.mean(vals)) if vals else grand

    n = len(recs)
    ss_total = float(np.sum((y_all - grand) ** 2))
    ss_part = sum(len([r for r in recs if r["part"] == p]) * (mean_of(lambda r, p=p: r["part"] == p) - grand) ** 2 for p in parts)
    ss_oper = sum(len([r for r in recs if r["operator"] == o]) * (mean_of(lambda r, o=o: r["operator"] == o) - grand) ** 2 for o in opers)
    ss_cells = 0.0
    ss_err = 0.0
    for (p, o), vals in cells.items():
        m = float(np.mean(vals))
        ss_cells += len(vals) * (m - grand) ** 2
        ss_err += float(np.sum((np.array(vals) - m) ** 2))
    ss_inter = ss_cells - ss_part - ss_oper
    df_part = len(parts) - 1
    df_oper = len(opers) - 1
    df_inter = df_part * df_oper
    df_err = n - len(cells)
    rows = []
    if df_err < 1 or reps < 2:
        raise ValueError("Each part has to be measured at least twice by each operator.")
    ms_err = ss_err / df_err
    ms_part = ss_part / df_part
    ms_oper = ss_oper / df_oper if df_oper else 0.0
    ms_inter = ss_inter / df_inter if df_inter else 0.0
    p_inter = float(stats.f.sf(ms_inter / ms_err, df_inter, df_err)) if df_inter and ms_err > 0 and ms_inter > 0 else 1.0
    pooled = p_inter > float(params.get("interactionAlpha", 0.25)) or not df_inter
    if pooled:
        # The interaction is not worth keeping: fold it into the measuring error.
        ms_err2 = (ss_inter + ss_err) / (df_inter + df_err)
        v_repeat = ms_err2
        v_inter = 0.0
        v_oper = max(0.0, (ms_oper - ms_err2) / (len(parts) * reps)) if df_oper else 0.0
        v_part = max(0.0, (ms_part - ms_err2) / (len(opers) * reps))
    else:
        v_repeat = ms_err
        v_inter = max(0.0, (ms_inter - ms_err) / reps)
        v_oper = max(0.0, (ms_oper - ms_inter) / (len(parts) * reps)) if df_oper else 0.0
        v_part = max(0.0, (ms_part - ms_inter) / (len(opers) * reps))
    v_repro = v_oper + v_inter
    v_grr = v_repeat + v_repro
    v_total = v_grr + v_part
    sd = lambda v: math.sqrt(max(v, 0.0))

    def line(label, v):
        pct_var = v / v_total * 100 if v_total else float("nan")
        pct_sv = sd(v) / sd(v_total) * 100 if v_total else float("nan")
        return row_cells(label, [num(v), num(sd(v)), num(pct_var), num(pct_sv)], ["sig4", "sig4", "dec2", "dec1"])

    rows = [
        line("Measuring again (repeatability)", v_repeat),
        line("Between operators (reproducibility)", v_repro),
        line("Measuring system in all (R&R)", v_grr),
        line("The parts themselves", v_part),
        line("Everything", v_total),
    ]
    ndc = int(1.41 * sd(v_part) / sd(v_grr)) if v_grr > 0 else 0
    pct_rr = sd(v_grr) / sd(v_total) * 100 if v_total else float("nan")
    verdict = "good enough" if pct_rr < 10 else ("usable, depending on what it is for" if pct_rr < 30 else "not good enough")
    extra = [
        row("Measuring system as a share of the study variation (%)", num(pct_rr), fmt="dec1", section="What it means"),
        row("Verdict", f"The measuring system is {verdict}: under 10% is good, 10% to 30% depends on the use, over 30% is not."),
        row("Distinct categories it can tell apart", num(ndc), fmt="int"),
        row("Reading", "Five or more categories means the measuring system can rank the parts; fewer means it mostly sees its own noise."),
        row("Interaction between parts and operators", f"{'folded into the measuring error (P = ' + format(p_inter, '.3f') + ')' if pooled else 'kept, P = ' + format(p_inter, '.3f')}"),
    ]
    chart = {"kind": "bars", "title": "Share of the study variation (%)",
             "bars": [{"label": "Repeatability", "value": num(sd(v_repeat) / sd(v_total) * 100 if v_total else None)},
                      {"label": "Between operators", "value": num(sd(v_repro) / sd(v_total) * 100 if v_total else None)},
                      {"label": "Measuring in all", "value": num(pct_rr)},
                      {"label": "The parts", "value": num(sd(v_part) / sd(v_total) * 100 if v_total else None)}]}
    by_part = [row_cells(p, [num(float(np.mean([r["y"] for r in recs if r["part"] == p]))),
                             num(float(np.std([r["y"] for r in recs if r["part"] == p], ddof=1)))], ["sig4", "sig4"]) for p in parts]
    return {"tabs": [
        {"title": "Gage R&R", "columns": ["Source", "Variance", "SD", "Share of variance (%)", "Share of spread (%)"], "rows": rows, "chart": chart},
        {"title": "What it means", "columns": ["", ""], "rows": extra},
        {"title": "Parts", "columns": ["Part", "Mean", "SD"], "rows": by_part},
    ], "values": {"rr": num(pct_rr), "ndc": num(ndc), "repeatability": num(sd(v_repeat)), "reproducibility": num(sd(v_repro)),
                  "part": num(sd(v_part)), "verdict": verdict, "parts": len(parts), "operators": len(opers), "replicates": reps}}
