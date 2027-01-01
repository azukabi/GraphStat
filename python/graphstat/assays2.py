"""More lab assay helpers (0.26): drug combinations, colony formation and wound healing.

Like assays.py, each helper reads one multiple-variables table in long form, one row per well,
plate or image, with the columns found by name.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .assays import compare_groups, fit_ic50, group_table, num_at, ordered, read_columns, summary_rows, text_at


# ---------- shared: readings to an effect between 0 and 1 ----------

def _effect(readings, blank, control, measure):
    """Fraction affected (0 = like the untreated control, 1 = no cells left)."""
    r = np.asarray(readings, float) - blank
    c = control - blank
    if measure == "inhibition":
        return np.clip(np.asarray(readings, float) / 100.0, -0.5, 1.5)
    if c == 0:
        raise ValueError("The untreated control reading equals the blank, so nothing can be worked out.")
    return 1.0 - r / c


def _mean_reading(rows_, key="reading"):
    return float(np.mean([r[key] for r in rows_])) if rows_ else None


# ---------- drug combinations ----------

COMBO_COLUMNS = {"typ": "Type", "doseA": "Drug A", "doseB": "Drug B", "reading": "Reading"}


def _dose_for_effect(fit, e):
    """The dose of one drug alone that gives effect e, from its fitted curve. None when out of reach."""
    bottom, top, logic50, hill = fit["p"]
    lo, hi = min(bottom, top), max(bottom, top)
    if not (lo < e < hi):
        return None
    frac = (top - bottom) / (e - bottom) - 1.0
    if frac <= 0:
        return None
    return float(10.0 ** (logic50 + math.log10(frac) / hill))


def _fit_single(doses, effects):
    """A 4PL of effect against log10 dose, with the bottom held at 0 (no drug, no effect)."""
    d = np.asarray(doses, float)
    e = np.asarray(effects, float)
    keep = d > 0
    if keep.sum() < 3 or len(set(np.round(np.log10(d[keep]), 6))) < 3:
        return None
    try:
        return fit_ic50(np.log10(d[keep]), e[keep], fix_bottom=0.0)
    except Exception:
        return None


def run_combo(data, params):
    """Two drugs crossed at several doses each: how much of the effect is more than the two drugs
    would give on their own, scored by Bliss independence, the highest single agent, Loewe
    additivity (as a combination index) and ZIP."""
    found, n, cols = read_columns(data, params, COMBO_COLUMNS, ["doseA", "doseB", "reading"])
    measure = params.get("measure", "viability")
    name_a = (params.get("nameA") or "").strip() or (cols.get("doseA") or "Drug A")
    name_b = (params.get("nameB") or "").strip() or (cols.get("doseB") or "Drug B")
    units = (params.get("units") or "").strip()
    wells = []
    blanks = []
    for i in range(n):
        t = text_at(found, "typ", i).strip().lower()
        a, b, r = num_at(found, "doseA", i), num_at(found, "doseB", i), num_at(found, "reading", i)
        if r is None:
            continue
        if t.startswith("blank"):
            blanks.append(r)
            continue
        if a is None or b is None:
            continue
        wells.append({"a": float(a), "b": float(b), "reading": float(r)})
    if not wells:
        raise ValueError("No wells with a dose of each drug and a reading.")
    blank = float(np.mean(blanks)) if blanks else 0.0
    ctrl = [w["reading"] for w in wells if w["a"] == 0 and w["b"] == 0]
    if measure != "inhibition" and not ctrl:
        raise ValueError("No untreated well (both doses 0), so there is nothing to compare the combinations with.")
    control = float(np.mean(ctrl)) if ctrl else 0.0

    doses_a = sorted({w["a"] for w in wells})
    doses_b = sorted({w["b"] for w in wells})
    if len(doses_a) < 2 or len(doses_b) < 2:
        raise ValueError("Each drug needs at least two doses, one of them 0.")
    grid = {}
    for a in doses_a:
        for b in doses_b:
            ws = [w for w in wells if w["a"] == a and w["b"] == b]
            if ws:
                e = _effect([w["reading"] for w in ws], blank, control, measure)
                grid[(a, b)] = float(np.mean(e))

    # Single-agent curves, used by Loewe and for the IC50s.
    singles_a = [(a, grid[(a, 0.0)]) for a in doses_a if (a, 0.0) in grid]
    singles_b = [(b, grid[(0.0, b)]) for b in doses_b if (0.0, b) in grid]
    fit_a = _fit_single([d for d, _ in singles_a], [e for _, e in singles_a])
    fit_b = _fit_single([d for d, _ in singles_b], [e for _, e in singles_b])
    ea = dict(singles_a)
    eb = dict(singles_b)

    combos = [(a, b) for (a, b) in grid if a > 0 and b > 0]
    combos.sort()
    if not combos:
        raise ValueError("No well has a dose of both drugs at once.")

    rows_ = []
    bliss, hsa, zip_, cis = [], [], [], []
    for (a, b) in combos:
        obs = grid[(a, b)]
        fa = ea.get(a)
        fb = eb.get(b)
        if fa is None or fb is None:
            continue
        exp_bliss = fa + fb - fa * fb
        exp_hsa = max(fa, fb)
        d_bliss = obs - exp_bliss
        d_hsa = obs - exp_hsa
        bliss.append(d_bliss)
        hsa.append(d_hsa)
        # Loewe, as a combination index: the doses of each drug alone that would give this effect.
        ci = None
        if fit_a and fit_b:
            da = _dose_for_effect(fit_a, obs)
            db = _dose_for_effect(fit_b, obs)
            if da and db and da > 0 and db > 0:
                ci = a / da + b / db
                cis.append(ci)
        rows_.append({"a": a, "b": b, "obs": obs, "ea": fa, "eb": fb, "bliss": exp_bliss, "dBliss": d_bliss, "dHsa": d_hsa, "ci": ci})

    # ZIP: the same Bliss reference, but the observed surface is smoothed by fitting a curve along
    # each row and each column of the grid, which takes out well-to-well noise.
    smooth = _zip_surface(grid, doses_a, doses_b)
    for r in rows_:
        s = smooth.get((r["a"], r["b"]))
        r["zip"] = None if s is None else s - r["bliss"]
        if r["zip"] is not None:
            zip_.append(r["zip"])

    def score(vals):
        if not vals:
            return None, None, None
        v = np.asarray(vals, float) * 100.0
        m = float(np.mean(v))
        sem = float(np.std(v, ddof=1) / math.sqrt(len(v))) if len(v) > 1 else None
        return m, sem, len(v)

    def verdict(m):
        if m is None:
            return ""
        if m >= 10:
            return "Synergy"
        if m <= -10:
            return "Antagonism"
        return "Close to additive"

    srows = []
    for label, vals in [("Bliss independence", bliss), ("Highest single agent (HSA)", hsa), ("ZIP", zip_)]:
        m, sem, k = score(vals)
        srows.append(row_cells(label, [num(m), num(sem), k, verdict(m)], ["sig4", "sig4", "int", "text"]))
    if cis:
        mci = float(np.mean(cis))
        srows.append(row_cells("Loewe combination index (mean)", [num(mci), num(float(np.std(cis, ddof=1) / math.sqrt(len(cis)))) if len(cis) > 1 else None, len(cis),
                                                                  "Synergy" if mci < 0.9 else "Antagonism" if mci > 1.1 else "Close to additive"], ["sig4", "sig4", "int", "text"]))
    best = max(rows_, key=lambda r: r["dBliss"]) if rows_ else None
    sum_rows = [row("Scores above 10 mean synergy, below −10 antagonism, and in between the two drugs simply add up.")]
    sum_rows.append(row("What a score is", "The extra effect of the combination, in percentage points, over what the reference expects"))
    if best:
        u = f" {units}" if units else ""
        sum_rows.append(row("Most synergistic combination", f"{name_a} {best['a']:g}{u} with {name_b} {best['b']:g}{u}: {best['dBliss'] * 100:.1f} points over Bliss"))
    if fit_a:
        sum_rows.append(row(f"IC50 of {name_a} alone", num(10.0 ** fit_a["p"][2]), fmt="sig4"))
    if fit_b:
        sum_rows.append(row(f"IC50 of {name_b} alone", num(10.0 ** fit_b["p"][2]), fmt="sig4"))
    if blanks:
        sum_rows.append(row("Blank subtracted", num(blank), fmt="sig4"))
    if measure != "inhibition":
        sum_rows.append(row("Untreated control reading", num(control), fmt="sig4"))

    u = f" ({units})" if units else ""
    grid_rows = []
    for (a, b) in combos:
        r = next((x for x in rows_ if x["a"] == a and x["b"] == b), None)
        if not r:
            continue
        grid_rows.append(row_cells(f"{a:g} + {b:g}", [num(r["obs"] * 100), num(r["ea"] * 100), num(r["eb"] * 100), num(r["bliss"] * 100), num(r["dBliss"] * 100),
                                                      num(r["dHsa"] * 100), num(None if r["zip"] is None else r["zip"] * 100), num(r["ci"])],
                                   ["sig4", "sig4", "sig4", "sig4", "sig4", "sig4", "sig4", "sig4"]))

    heat = {"kind": "matrixHeat", "title": "Bliss score (percentage points)", "xLabel": f"{name_b}{u}", "yLabel": f"{name_a}{u}",
            "xTicks": [f"{b:g}" for b in doses_b if b > 0], "yTicks": [f"{a:g}" for a in doses_a if a > 0],
            "values": [[num(next((r["dBliss"] * 100 for r in rows_ if r["a"] == a and r["b"] == b), None)) for b in doses_b if b > 0] for a in doses_a if a > 0],
            "diverging": True}

    tabs = [
        {"title": "Synergy scores", "columns": ["", "Score", "SEM", "Combinations", "Reading"], "rows": srows, "chart": heat},
        {"title": "Each combination", "columns": [f"{name_a} + {name_b}{u}", "Effect (%)", f"{name_a} alone (%)", f"{name_b} alone (%)", "Bliss expected (%)", "Bliss score", "HSA score", "ZIP score", "Loewe CI"], "rows": grid_rows},
        {"title": "How it was worked out", "columns": ["", ""], "rows": sum_rows},
    ]
    m_bliss = score(bliss)[0]
    values = {"bliss": num(m_bliss), "hsa": num(score(hsa)[0]), "zip": num(score(zip_)[0]), "ci": num(float(np.mean(cis))) if cis else None,
              "verdict": verdict(m_bliss), "best": None if not best else {"a": best["a"], "b": best["b"], "score": num(best["dBliss"] * 100)},
              "names": [name_a, name_b],
              "table": {"kind": "multivar", "columns": [{"title": name_a, "values": [r["a"] for r in rows_]}, {"title": name_b, "values": [r["b"] for r in rows_]},
                                                        {"title": "Bliss score", "values": [num(r["dBliss"] * 100) for r in rows_]}]}}
    return {"tabs": tabs, "values": values}


def _zip_surface(grid, doses_a, doses_b):
    """The ZIP smoothed surface: a 4PL along each row and each column, averaged where both fit."""
    fitted_rows, fitted_cols = {}, {}
    for a in doses_a:
        pts = [(b, grid[(a, b)]) for b in doses_b if (a, b) in grid and b > 0]
        base = grid.get((a, 0.0))
        if base is None or len(pts) < 3:
            continue
        f = _fit_at(pts, base)
        if f:
            for b, _ in pts:
                fitted_rows[(a, b)] = f(b)
    for b in doses_b:
        pts = [(a, grid[(a, b)]) for a in doses_a if (a, b) in grid and a > 0]
        base = grid.get((0.0, b))
        if base is None or len(pts) < 3:
            continue
        f = _fit_at(pts, base)
        if f:
            for a, _ in pts:
                fitted_cols[(a, b)] = f(a)
    out = {}
    for key in grid:
        a, b = key
        if a <= 0 or b <= 0:
            continue
        vals = [v for v in (fitted_rows.get(key), fitted_cols.get(key)) if v is not None and math.isfinite(v)]
        out[key] = float(np.mean(vals)) if vals else grid[key]
    return out


def _fit_at(pts, base):
    """A 4PL over one drug's doses with the bottom held at the other drug's effect alone."""
    d = np.array([p[0] for p in pts], float)
    e = np.array([p[1] for p in pts], float)
    if len(set(np.round(np.log10(d), 6))) < 3:
        return None
    try:
        f = fit_ic50(np.log10(d), e, fix_bottom=float(base))
    except Exception:
        return None
    bottom, top, logic50, hill = f["p"]
    return lambda x: float(bottom + (top - bottom) / (1.0 + 10.0 ** ((math.log10(x) - logic50) * hill)))


# ---------- colony formation (clonogenic assay) ----------

CLONO_COLUMNS = {"group": "Group", "dose": "Dose", "seeded": "Seeded", "colonies": "Colonies", "rep": "Experiment"}


def _lq(d, alpha, beta):
    return np.exp(-(alpha * d + beta * d * d))


def run_clonogenic(data, params):
    """A colony formation assay: plating efficiency, surviving fraction at each dose, and a
    linear-quadratic curve for each group, with SF2, the dose that leaves 10% and a test of
    whether the groups' curves differ."""
    found, n, cols = read_columns(data, params, CLONO_COLUMNS, ["dose", "seeded", "colonies"])
    plates = []
    for i in range(n):
        d, s, c = num_at(found, "dose", i), num_at(found, "seeded", i), num_at(found, "colonies", i)
        if d is None or s is None or c is None or s <= 0:
            continue
        plates.append({"group": text_at(found, "group", i) or "All", "rep": text_at(found, "rep", i) or "1",
                       "dose": float(d), "seeded": float(s), "colonies": float(c), "pe": float(c) / float(s)})
    if not plates:
        raise ValueError("No plates with a dose, the number of cells seeded and the number of colonies.")
    model = params.get("model", "lq")
    groups = ordered(p["group"] for p in plates)
    du = (params.get("doseUnits") or "Gy").strip()

    per_group = {}
    prows = []
    for g in groups:
        ps = [p for p in plates if p["group"] == g]
        reps = ordered(p["rep"] for p in ps)
        # The plating efficiency of each experiment comes from its own untreated plates.
        pe = {}
        for rp in reps:
            zero = [p["pe"] for p in ps if p["rep"] == rp and p["dose"] == 0]
            pe[rp] = float(np.mean(zero)) if zero else None
        any_pe = [v for v in pe.values() if v]
        if not any_pe:
            raise ValueError(f'Group "{g}" has no untreated plate (dose 0), so the plating efficiency is unknown.')
        fallback = float(np.mean(any_pe))
        for p in ps:
            base = pe.get(p["rep"]) or fallback
            p["sf"] = p["pe"] / base if base else None
        per_group[g] = {"plates": ps, "pe": fallback, "reps": reps}
        for p in ps:
            prows.append(row_cells(f"{g}, {p['rep']}", [num(p["dose"]), int(p["seeded"]), int(p["colonies"]), num(p["pe"] * 100), num(p["sf"])],
                                   ["sig4", "int", "int", "sig4", "sig4"]))

    fits = {}
    frows = []
    series = []
    for g in groups:
        ps = [p for p in per_group[g]["plates"] if p["sf"] is not None and p["sf"] > 0]
        d = np.array([p["dose"] for p in ps], float)
        y = np.array([math.log(p["sf"]) for p in ps], float)
        fit = None
        if len(ps) >= (3 if model == "lq" else 2) and len(set(d)) >= (3 if model == "lq" else 2):
            try:
                if model == "linear":
                    a = float(-np.sum(d * y) / np.sum(d * d))
                    fit = {"alpha": a, "beta": 0.0, "ss": float(np.sum((y + a * d) ** 2)), "k": 1, "n": len(y)}
                else:
                    X = np.column_stack([-d, -(d ** 2)])
                    q, *_ = np.linalg.lstsq(X, y, rcond=None)
                    fit = {"alpha": float(q[0]), "beta": float(q[1]), "ss": float(np.sum((y - X @ q) ** 2)), "k": 2, "n": len(y)}
            except Exception:
                fit = None
        fits[g] = fit
        if fit:
            a, b = fit["alpha"], fit["beta"]
            sf2 = float(_lq(2.0, a, b))
            d10 = _solve_dose(a, b, 0.1)
            frows.append(row_cells(g, [num(a), num(b), num(a / b) if b > 1e-9 else None, num(sf2), num(d10), num(per_group[g]["pe"] * 100)],
                                   ["sig4", "sig4", "sig4", "sig4", "sig4", "sig4"]))
            dmax = max(p["dose"] for p in ps) or 1.0
            xs = np.linspace(0, dmax, 60)
            series.append({"name": g, "points": [{"x": num(p["dose"]), "y": num(p["sf"])} for p in ps],
                           "curve": {"x": [num(v) for v in xs], "y": [num(v) for v in _lq(xs, a, b)]}})
        else:
            frows.append(row_cells(g, [None, None, None, None, None, num(per_group[g]["pe"] * 100)], ["sig4"] * 6))
            series.append({"name": g, "points": [{"x": num(p["dose"]), "y": num(p["sf"])} for p in ps]})

    notes = []
    # Do the groups differ? An extra sum-of-squares F test of one curve against separate curves.
    cmp_rows = []
    usable = [g for g in groups if fits.get(g)]
    if len(usable) >= 2:
        allp = [p for g in usable for p in per_group[g]["plates"] if p["sf"] and p["sf"] > 0]
        d = np.array([p["dose"] for p in allp], float)
        y = np.array([math.log(p["sf"]) for p in allp], float)
        X = np.column_stack([-d] + ([] if model == "linear" else [-(d ** 2)]))
        q, *_ = np.linalg.lstsq(X, y, rcond=None)
        ss1 = float(np.sum((y - X @ q) ** 2))
        df1 = len(y) - X.shape[1]
        ss2 = sum(fits[g]["ss"] for g in usable)
        df2 = sum(fits[g]["n"] - fits[g]["k"] for g in usable)
        if df1 > df2 and ss2 > 0:
            f = ((ss1 - ss2) / (df1 - df2)) / (ss2 / df2)
            p = float(stats.f.sf(f, df1 - df2, df2))
            cmp_rows = [row("Do the groups share one curve?", section=True),
                        row("Test", "Extra sum-of-squares F test"),
                        row("F", num(f)),
                        row_cells("Degrees of freedom", [df1 - df2, df2], ["int", "int"]),
                        {**row("P value", num(p), fmt="p"), "stars": p_summary(p)},
                        row("Reading", "The curves differ" if p < 0.05 else "One curve fits every group")]
            # Dose modifying factor at 10% survival, against the first group.
            ref = usable[0]
            d10ref = _solve_dose(fits[ref]["alpha"], fits[ref]["beta"], 0.1)
            for g in usable[1:]:
                d10g = _solve_dose(fits[g]["alpha"], fits[g]["beta"], 0.1)
                if d10ref and d10g:
                    cmp_rows.append(row(f"Dose modifying factor at 10% ({ref} ÷ {g})", num(d10ref / d10g), fmt="sig4"))
    for g in groups:
        high = [p for p in per_group[g]["plates"] if p["sf"] and p["sf"] > 1.5]
        if high:
            notes.append(f'Group "{g}" has {len(high)} plate{"s" if len(high) != 1 else ""} with more colonies than its untreated plates.')

    how = [row("Plating efficiency", "Colonies ÷ cells seeded on the untreated plates of the same experiment"),
           row("Surviving fraction", "Colonies ÷ (cells seeded × plating efficiency)"),
           row("Curve", "Linear-quadratic: SF = exp(−(αD + βD²))" if model == "lq" else "Single hit: SF = exp(−αD)"),
           row("Plates", len(plates), fmt="int")]
    for nt in notes:
        how.append(row("Note", nt))

    tabs = [
        {"title": "Survival curves", "columns": ["", f"α (per {du})", f"β (per {du}²)", "α/β", f"SF at 2 {du}", f"Dose leaving 10% ({du})", "Plating efficiency (%)"], "rows": frows + cmp_rows,
         "chart": {"kind": "fitCurves", "logX": False, "logY": True, "xLabel": f"Dose ({du})", "yLabel": "Surviving fraction", "series": series}},
        {"title": "Plates", "columns": ["Group, experiment", "Dose", "Seeded", "Colonies", "Plating efficiency (%)", "Surviving fraction"], "rows": prows},
        {"title": "How it was worked out", "columns": ["", ""], "rows": how},
    ]
    sf_by_group = {g: [p["sf"] for p in per_group[g]["plates"] if p["sf"] is not None and p["dose"] > 0] for g in groups}
    values = {"groups": groups, "fits": {g: (None if not fits[g] else {"alpha": num(fits[g]["alpha"]), "beta": num(fits[g]["beta"]),
                                                                       "sf2": num(float(_lq(2.0, fits[g]["alpha"], fits[g]["beta"]))),
                                                                       "d10": num(_solve_dose(fits[g]["alpha"], fits[g]["beta"], 0.1))}) for g in groups},
              "table": group_table(groups, sf_by_group), "yTitle": "Surviving fraction"}
    return {"tabs": tabs, "values": values}


def _solve_dose(alpha, beta, sf):
    """The dose whose surviving fraction is sf, from the linear-quadratic curve."""
    target = -math.log(sf)
    if beta > 1e-12:
        disc = alpha * alpha + 4 * beta * target
        if disc < 0:
            return None
        return float((-alpha + math.sqrt(disc)) / (2 * beta))
    if alpha > 1e-12:
        return float(target / alpha)
    return None


# ---------- wound healing (scratch assay) ----------

SCRATCH_COLUMNS = {"well": "Well", "group": "Group", "time": "Time", "area": "Area"}


def run_scratch(data, params):
    """A scratch (wound healing) assay: each well's wound measured over time, turned into percent
    closed against its own time-zero, with the closure rate, the time to half closure, and the
    groups compared."""
    found, n, cols = read_columns(data, params, SCRATCH_COLUMNS, ["well", "time", "area"])
    recs = []
    for i in range(n):
        w, t, a = text_at(found, "well", i), num_at(found, "time", i), num_at(found, "area", i)
        if not w or t is None or a is None:
            continue
        recs.append((w, text_at(found, "group", i) or "All", float(t), float(a)))
    if not recs:
        raise ValueError("No rows with a well, a time and a wound measurement.")
    tu = (params.get("timeUnits") or "h").strip()
    compare = params.get("compare", "auto")
    wells = ordered(r[0] for r in recs)
    groups = ordered(r[1] for r in recs)
    per = []
    for w in wells:
        rs = sorted([r for r in recs if r[0] == w], key=lambda r: r[2])
        t = np.array([r[2] for r in rs])
        a = np.array([r[3] for r in rs])
        a0 = float(a[0])
        if a0 <= 0:
            continue
        closed = (a0 - a) / a0 * 100.0
        # Closure rate: the slope of percent closed against time, through the origin.
        rate = float(np.sum(t * closed) / np.sum(t * t)) if np.sum(t * t) > 0 else None
        t50 = _cross(t, closed, 50.0)
        per.append({"well": w, "group": rs[0][1], "a0": a0, "t": t.tolist(), "closed": closed.tolist(),
                    "rate": rate, "t50": t50, "final": float(closed[-1]), "tFinal": float(t[-1]), "n": len(t)})
    if not per:
        raise ValueError("Every well has a wound of zero at its first time, so nothing can be worked out.")

    series = []
    for g in groups:
        ps = [p for p in per if p["group"] == g]
        times = sorted({x for p in ps for x in p["t"]})
        pts = []
        for x in times:
            vals = [c for p in ps for tt, c in zip(p["t"], p["closed"]) if tt == x]
            if vals:
                sem = float(np.std(vals, ddof=1) / math.sqrt(len(vals))) if len(vals) > 1 else None
                pts.append({"x": num(x), "y": num(float(np.mean(vals))), "err": num(sem)})
        series.append({"name": g, "points": pts, "curve": {"x": [p["x"] for p in pts], "y": [p["y"] for p in pts]}})

    grate = {g: [p["rate"] for p in per if p["group"] == g and p["rate"] is not None] for g in groups}
    gfinal = {g: [p["final"] for p in per if p["group"] == g] for g in groups}
    gt50 = {g: [p["t50"] for p in per if p["group"] == g and p["t50"] is not None] for g in groups}
    control = params.get("control") or groups[0]
    last = max(p["tFinal"] for p in per)

    grows = [row(f"Closure rate (% per {tu})", section=True)]
    grows += summary_rows(groups, grate)
    c1, test = compare_groups(groups, grate, control=control, compare=compare)
    grows += c1
    grows.append(row(f"Closed at {last:g} {tu} (%)", section=True))
    grows += summary_rows(groups, gfinal)
    c2, test_final = compare_groups(groups, gfinal, control=control, compare=compare)
    grows += c2
    if any(gt50.values()):
        grows.append(row(f"Time to half closed ({tu})", section=True))
        grows += summary_rows(groups, {g: gt50[g] for g in groups})

    wrows = [row_cells(p["well"], [p["group"], num(p["a0"]), num(p["rate"]), num(p["t50"]), num(p["final"]), p["n"]],
                       ["text", "sig4", "sig4", "sig4", "sig4", "int"]) for p in per]
    how = [row("Percent closed", "(wound at time 0 − wound now) ÷ wound at time 0 × 100, for each well"),
           row("Closure rate", f"The slope of percent closed against time, through the origin (% per {tu})"),
           row("Time to half closed", "Read off the readings either side of 50%"),
           row("Wells", len(per), fmt="int")]
    tabs = [
        {"title": "Groups", "columns": ["", "N", "Mean", "SD", "SEM"], "rows": grows,
         "chart": {"kind": "fitCurves", "logX": False, "xLabel": f"Time ({tu})", "yLabel": "Wound closed (%, mean ± SEM)", "refY": 50, "series": series}},
        {"title": "Each well", "columns": ["Well", "Group", "Wound at time 0", f"Closure rate (% per {tu})", f"Time to half closed ({tu})", "Closed at the end (%)", "Readings"], "rows": wrows},
        {"title": "How it was worked out", "columns": ["", ""], "rows": how},
    ]
    values = {"groups": groups, "wells": per, "test": test, "testFinal": test_final,
              "table": group_table(groups, grate), "yTitle": f"Closure rate (% per {tu})"}
    return {"tabs": tabs, "values": values}


def _cross(t, y, level):
    """When y first reaches level, found between the two readings either side of it."""
    for i in range(1, len(y)):
        if y[i - 1] < level <= y[i]:
            span = y[i] - y[i - 1]
            return float(t[i - 1] + (t[i] - t[i - 1]) * (level - y[i - 1]) / span) if span else float(t[i])
    return None
