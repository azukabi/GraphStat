"""0.28: planning and judging a study.

* Interim looks: how far from zero the result has to be at each look for the study to stop early,
  worked out so that the chance of a false positive over all the looks is still the one you chose.
* Sample size from a pilot: what the pilot suggests, and how much to allow for the fact that a
  pilot's estimate of the spread is itself uncertain.
* Non-inferiority and equivalence for proportions, and for a parameter of two fitted curves: not
  "is there a difference" but "is the difference small enough not to matter".
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, row, row_cells


# ---------------------------------------------------------------- interim looks

def _spend(kind, t, alpha):
    """Alpha spending: how much of the false-positive budget may be used by information fraction t."""
    t = min(max(t, 1e-9), 1.0)
    if kind == "pocock":
        return alpha * math.log(1 + (math.e - 1) * t)
    if kind == "linear":
        return alpha * t
    if kind == "power3":
        return alpha * t ** 3
    # O'Brien-Fleming-like (Lan-DeMets): very little spent early, most of it at the end.
    z = stats.norm.isf(alpha / 2)
    return 2 * stats.norm.sf(z / math.sqrt(t))


def _joint_tail(bounds, info, b):
    """P(|Z_1| < b_1, ..., |Z_{k-1}| < b_{k-1}, |Z_k| >= b) for the usual Brownian motion in a group
    sequential design, by carrying the density of the continuation region forward look by look."""
    k = len(bounds) + 1
    grid = 801
    # Z_j = B(t_j)/sqrt(t_j); work on B, whose increments are independent with variance dt.
    xs = None
    dens = None
    for j in range(k):
        t = info[j]
        lim = b if j == k - 1 else bounds[j]
        bj = lim * math.sqrt(t)
        if j == 0:
            sd = math.sqrt(t)
            if j == k - 1:
                return float(2 * stats.norm.sf(bj / sd))
            xs = np.linspace(-bj, bj, grid)
            dens = stats.norm.pdf(xs, scale=sd)
            continue
        dt = t - info[j - 1]
        sd = math.sqrt(dt)
        if j == k - 1:
            # Chance of leaving the corridor at the last look, from wherever the walk had reached.
            tail = stats.norm.sf((bj - xs) / sd) + stats.norm.cdf((-bj - xs) / sd)
            return float(np.trapezoid(dens * tail, xs) if hasattr(np, "trapezoid") else np.trapz(dens * tail, xs))
        new = np.linspace(-bj, bj, grid)
        step = stats.norm.pdf((new[:, None] - xs[None, :]) / sd) / sd
        dens = (np.trapezoid(step * dens[None, :], xs, axis=1) if hasattr(np, "trapezoid") else np.trapz(step * dens[None, :], xs, axis=1))
        xs = new
    return 0.0


def boundaries(info, alpha=0.05, kind="obf"):
    """The boundary at each look, so that the alpha spent by each look matches the spending function."""
    out = []
    spent = 0.0
    for j, t in enumerate(info):
        target = _spend(kind, t, alpha) - spent
        target = max(target, 1e-12)
        if j == 0:
            b = float(stats.norm.isf(target / 2))
        else:
            f = lambda z: _joint_tail(out, info[: j + 1], z) - target
            lo, hi = 0.5, 12.0
            try:
                b = float(optimize.brentq(f, lo, hi, xtol=1e-6))
            except ValueError:
                b = float(stats.norm.isf(target / 2))
        out.append(b)
        spent += target
    return out


def run_interim(data, params):
    """How large the result must be at each interim look, and whether the looks you have taken
    already allow the study to stop."""
    alpha = float(params.get("alpha", 0.05))
    kind = params.get("spending", "obf")
    looks = int(params.get("looks", 0) or 0)
    info = params.get("info")
    zs = params.get("z")
    if not info:
        if data and data.get("columns"):
            cols = data["columns"]
            first = cols[0]
            vals = [v for v in (first.get("values") or []) if v is not None]
            if vals and looks == 0:
                info = [float(v) for v in vals]
            if len(cols) > 1 and zs is None:
                zs = [v for v in (cols[1].get("values") or [])]
        if not info:
            looks = looks or 4
            info = [(j + 1) / looks for j in range(looks)]
    info = [float(t) for t in info]
    if max(info) > 1.0001:
        total = max(info)
        info = [t / total for t in info]
    info = sorted(info)
    if len(info) > 10:
        raise ValueError("Up to ten looks: more than that is rarely planned, and the boundaries take a while to work out.")
    b = boundaries(info, alpha, kind)
    names = {"obf": "O'Brien-Fleming-like (Lan-DeMets)", "pocock": "Pocock-like", "linear": "Alpha spent evenly", "power3": "Alpha spent late (t cubed)"}
    rows = [row("Overall false-positive rate", alpha, fmt="sig4"),
            row("Spending", names.get(kind, kind), fmt="text"),
            row("Looks", len(info), fmt="int"),
            row("At each look", section=True),
            row_cells("", ["Information", "Z boundary", "Nominal P", "Alpha spent by here"], ["text"] * 4)]
    spent = 0.0
    tabrows = []
    for j, t in enumerate(info):
        spent = _spend(kind, t, alpha)
        p = float(2 * stats.norm.sf(b[j]))
        rows.append(row_cells(f"Look {j + 1}", [num(t), num(b[j]), num(p), num(spent)], ["sig4", "sig4", "p", "sig4"]))
        tabrows.append({"look": j + 1, "info": t, "z": num(b[j]), "p": num(p), "spent": num(spent)})
    stopped = None
    if zs:
        rows.append(row("Your looks", section=True))
        for j, z in enumerate(zs[: len(info)]):
            if z is None:
                continue
            z = float(z)
            crossed = abs(z) >= b[j]
            if crossed and stopped is None:
                stopped = j + 1
            rows.append(row_cells(f"Look {j + 1}", [num(z), num(b[j]), "Crosses the boundary" if crossed else "Carry on"], ["sig4", "sig4", "text"]))
        rows.append(row("Verdict", f"Stop at look {stopped}: the result is past the boundary set for that look." if stopped
                        else "No look crosses its boundary, so the study carries on.", fmt="text"))
    rows.append(row("Note", "An interim look costs something: stopping rules keep the overall false-positive rate at what you chose, but a study stopped early tends to overstate the effect. The final look's boundary is stricter than the usual 0.05 because of the earlier looks.", fmt="text"))
    chart = {"kind": "curves", "yLabel": "Z", "xLabel": "Information", "xRange": [0, 1],
             "curves": [{"title": "Boundary", "x": info, "y": b}, {"title": "Below zero", "x": info, "y": [-v for v in b]}]
             + ([{"title": "Your looks", "x": info[: len(zs)], "y": [float(z) if z is not None else None for z in zs[: len(info)]]}] if zs else [])}
    return {"tabs": [{"title": "Interim looks", "columns": ["", "", "", "", ""], "rows": rows, "chart": chart}],
            "values": {"alpha": alpha, "spending": kind, "looks": len(info), "boundaries": [num(v) for v in b],
                       "stopAt": stopped,
                       "table": {"title": "Interim boundaries",
                                 "columns": [{"title": "Look", "values": [r["look"] for r in tabrows]},
                                             {"title": "Information", "values": [num(r["info"]) for r in tabrows]},
                                             {"title": "Z boundary", "values": [r["z"] for r in tabrows]},
                                             {"title": "Nominal P", "values": [r["p"] for r in tabrows]}]}}}


# ---------------------------------------------------------------- sample size from a pilot

def _n_for_power(d, power, alpha, tails=2):
    """Per-group n for a two-sample t test at this standardised effect, by the noncentral t."""
    if d <= 0:
        return None
    n = 4.0
    for _ in range(200):
        df = 2 * (n - 1)
        crit = stats.t.isf(alpha / tails, df)
        ncp = d * math.sqrt(n / 2)
        got = float(stats.nct.sf(crit, df, ncp)) + (float(stats.nct.cdf(-crit, df, ncp)) if tails == 2 else 0.0)
        if got >= power:
            break
        n += 1
        if n > 100000:
            return None
    return int(math.ceil(n))


def run_pilot(data, params):
    """What a pilot says the full study needs, with the uncertainty of the pilot itself allowed for."""
    cols = data.get("columns") or []
    groups = []
    for c in cols:
        vals = [float(v) for v in (c.get("values") or c.get("reps", [[]])[0] or []) if v is not None and np.isfinite(v)]
        if len(vals) >= 2:
            groups.append((c.get("title") or f"Group {len(groups) + 1}", np.array(vals)))
    if len(groups) < 2:
        raise ValueError("Two groups of pilot data are needed, each with at least two values.")
    (t1, a), (t2, b) = groups[0], groups[1]
    power = float(params.get("power", 0.8))
    alpha = float(params.get("alpha", 0.05))
    na, nb = len(a), len(b)
    ma, mb = float(a.mean()), float(b.mean())
    va, vb = float(a.var(ddof=1)), float(b.var(ddof=1))
    df = na + nb - 2
    sp = math.sqrt(((na - 1) * va + (nb - 1) * vb) / df)
    diff = ma - mb
    d = diff / sp if sp > 0 else None
    if not d:
        raise ValueError("The two pilot groups have the same mean, so there is no effect to plan for.")
    # The pilot's spread is itself uncertain: its upper confidence limit gives a safer plan.
    conf = float(params.get("sdConfidence", 0.8))
    sd_hi = sp * math.sqrt(df / stats.chi2.ppf(1 - conf, df))
    wanted = params.get("difference")
    target = float(wanted) if wanted not in (None, "") else diff
    n_plain = _n_for_power(abs(target) / sp, power, alpha)
    n_safe = _n_for_power(abs(target) / sd_hi, power, alpha)
    # A rule of thumb that needs no choice from the user: plan for 80% of the pilot's effect.
    n_shrunk = _n_for_power(abs(target) * 0.8 / sp, power, alpha)
    rows = [row("Pilot", section=True),
            row_cells(t1, [na, num(ma), num(math.sqrt(va))], ["int", "sig4", "sig4"]),
            row_cells(t2, [nb, num(mb), num(math.sqrt(vb))], ["int", "sig4", "sig4"]),
            row("Difference between the means", num(diff), fmt="sig4"),
            row("Pooled SD", num(sp), fmt="sig4"),
            row("Standardised effect (Cohen's d)", num(d), fmt="sig4"),
            row("The full study", section=True),
            row("Difference worth finding", num(target), fmt="sig4"),
            row("Power", num(power), fmt="sig4"),
            row("Per group, on the pilot as it stands", n_plain, fmt="int"),
            row(f"Per group, allowing for the pilot's SD ({conf:.0%} upper limit {sd_hi:.4g})", n_safe, fmt="int"),
            row("Per group, if the real effect is four fifths of the pilot's", n_shrunk, fmt="int"),
            row("Note", "A pilot is small, so its SD and its effect are both uncertain. Planning on the pilot's own numbers usually leaves a study too small: the middle row is the safer plan, and the last row shows what a modest disappointment would cost.", fmt="text")]
    values = {"d": num(d), "diff": num(diff), "sd": num(sp), "sdHigh": num(sd_hi),
              "n": n_plain, "nSafe": n_safe, "nShrunk": n_shrunk, "power": power,
              "table": {"title": "Sample size from the pilot",
                        "columns": [{"title": "Plan", "text": ["On the pilot as it stands", "Allowing for the pilot's SD", "If the effect is four fifths"]},
                                    {"title": "Per group", "values": [n_plain, n_safe, n_shrunk]}]}}
    # How the number needed changes with the difference worth finding.
    xs = [abs(target) * f for f in (0.5, 0.65, 0.8, 1.0, 1.25, 1.5, 2.0)]
    ys = [_n_for_power(x / sp, power, alpha) for x in xs]
    chart = {"kind": "curves", "yLabel": "Per group", "xLabel": "Difference worth finding",
             "curves": [{"title": "On the pilot's SD", "x": xs, "y": ys},
                        {"title": "On its upper limit", "x": xs, "y": [_n_for_power(x / sd_hi, power, alpha) for x in xs]}]}
    return {"tabs": [{"title": "Sample size from a pilot", "columns": ["", "n", "Mean", "SD"], "rows": rows, "chart": chart}],
            "values": values}


# ---------------------------------------------------------------- non-inferiority for proportions

def _fm_limits(x1, n1, x2, n2, level, kind):
    """Score (Farrington-Manning) confidence limits for the difference or the ratio of two
    proportions: the interval of margins the data do not rule out."""
    z = stats.norm.isf((1 - level) / 2)
    p1, p2 = x1 / n1, x2 / n2

    def score_diff(delta):
        # Maximum likelihood estimates with p1 - p2 = delta held fixed.
        a = 1 + n2 / n1
        bq = -(1 + n2 / n1 + p1 + (n2 / n1) * p2 + delta * (n2 / n1 + 2))
        c = delta ** 2 + delta * (2 * p1 + n2 / n1 + 1) + p1 + (n2 / n1) * p2
        d = -p1 * delta * (1 + delta)
        v = (bq / (3 * a)) ** 3 - bq * c / (6 * a * a) + d / (2 * a)
        u = math.copysign(math.sqrt(max((bq / (3 * a)) ** 2 - c / (3 * a), 1e-12)), v if v else 1)
        w = (math.pi + math.acos(max(-1.0, min(1.0, v / (u ** 3) if u else 0)))) / 3
        p1t = max(min(2 * u * math.cos(w) - bq / (3 * a), 1 - 1e-9), 1e-9)
        p2t = max(min(p1t - delta, 1 - 1e-9), 1e-9)
        var = p1t * (1 - p1t) / n1 + p2t * (1 - p2t) / n2
        if var <= 0:
            return 0.0
        return (p1 - p2 - delta) / math.sqrt(var)

    def score_ratio(theta):
        a = (n1 + n2) * theta
        b = -(theta * (n2 + x1) + n1 + x2)
        c = x1 + x2
        disc = max(b * b - 4 * a * c, 0.0)
        p2t = max(min((-b - math.sqrt(disc)) / (2 * a) if a else 1e-9, 1 - 1e-9), 1e-9)
        p1t = max(min(theta * p2t, 1 - 1e-9), 1e-9)
        var = p1t * (1 - p1t) / n1 + theta * theta * p2t * (1 - p2t) / n2
        if var <= 0:
            return 0.0
        return (p1 - theta * p2) / math.sqrt(var)

    f = score_diff if kind == "difference" else score_ratio
    lo_b, hi_b = (-0.999, 0.999) if kind == "difference" else (1e-4, 1e4)
    def find(target, lo, hi):
        try:
            return float(optimize.brentq(lambda v: f(v) - target, lo, hi, xtol=1e-9))
        except ValueError:
            return None
    est = p1 - p2 if kind == "difference" else (p1 / p2 if p2 > 0 else None)
    lo = find(z, lo_b, est if est is not None else hi_b)
    hi = find(-z, est if est is not None else lo_b, hi_b)
    return est, lo, hi, f


def run_ni(data, params):
    """Non-inferiority or equivalence for two proportions: is the new one no worse than the old by
    more than the margin you set?

    The table is the usual one: a row for each group and a column for each outcome, with the first
    column the outcome being counted."""
    from .contingency import table_from

    t, rlabels, clabels = table_from(data)
    if t.shape[0] < 2 or t.shape[1] < 2:
        raise ValueError("Two groups (rows) and two outcomes (columns) are needed.")
    x1, x2 = float(t[0][0]), float(t[1][0])
    n1 = float(sum(t[0][:2]))
    n2 = float(sum(t[1][:2]))
    if n1 <= 0 or n2 <= 0:
        raise ValueError("Each group must have at least one subject.")
    name1 = rlabels[0] if rlabels else "Group 1"
    name2 = rlabels[1] if len(rlabels) > 1 else "Group 2"
    outcome = clabels[0] if clabels else "the outcome"
    kind = params.get("measure", "difference")
    level = float(params.get("ciLevel", 0.95))
    margin = params.get("margin")
    margin = float(margin) if margin not in (None, "") else (-0.1 if kind == "difference" else 0.8)
    goal = params.get("goal", "noninferiority")  # noninferiority | equivalence
    better = params.get("higherIsBetter", True)
    est, lo, hi, f = _fm_limits(x1, n1, x2, n2, level, kind)
    rows = [row("Outcome counted", outcome, fmt="text"),
            row_cells(name1, [int(x1), int(n1), num(x1 / n1)], ["int", "int", "sig4"]),
            row_cells(name2, [int(x2), int(n2), num(x2 / n2)], ["int", "int", "sig4"]),
            row("The comparison", section=True),
            row("Measure", f"{name1} minus {name2}" if kind == "difference" else f"{name1} over {name2}", fmt="text"),
            row("Estimate", num(est), fmt="sig4"),
            row(f"{level:.0%} CI", f"{lo:.4g} to {hi:.4g}" if lo is not None and hi is not None else "could not be found", fmt="text"),
            row("Margin", num(margin), fmt="sig4")]
    verdict = "Could not be judged."
    if lo is not None and hi is not None:
        if goal == "equivalence":
            other = -margin if kind == "difference" else 1 / margin
            low, high = (min(margin, other), max(margin, other))
            inside = lo > low and hi < high
            verdict = ("Equivalent: the whole interval lies between the margins." if inside
                       else "Not shown to be equivalent: the interval reaches past a margin.")
            rows.append(row("Margins", f"{low:.4g} to {high:.4g}", fmt="text"))
        else:
            ok = (lo > margin) if better else (hi < margin)
            side = "above" if better else "below"
            verdict = (f"Non-inferior: the whole interval stays {side} the margin." if ok
                       else "Not shown to be non-inferior: the interval reaches past the margin.")
        rows.append(row("Verdict", verdict, fmt="text"))
        if goal != "equivalence":
            zstat = f(margin)
            p1s = float(stats.norm.sf(zstat) if better else stats.norm.cdf(zstat))
            rows.append(row("One-sided P against the margin", num(p1s), fmt="p"))
    rows.append(row("Note", "A wide interval that happens to stay inside the margin is weak evidence: the margin has to be set before the study, from what counts as an acceptable loss, not from the result.", fmt="text"))
    chart = {"kind": "ciDiff", "label": "Difference" if kind == "difference" else "Ratio",
             "rows": [{"label": f"{name1} against {name2}", "diff": num(est), "lo": num(lo), "hi": num(hi)}],
             "margins": [num(margin)] + ([num(-margin if kind == "difference" else 1 / margin)] if goal == "equivalence" else [])}
    return {"tabs": [{"title": "Non-inferiority", "columns": ["", outcome, "Subjects", "Proportion"], "rows": rows, "chart": chart}],
            "values": {"estimate": num(est), "lo": num(lo), "hi": num(hi), "margin": margin, "goal": goal,
                       "verdict": verdict, "measure": kind}}


# ---------------------------------------------------------------- curves within a margin

def run_nicurve(data, params):
    """Are two fitted curves close enough? One parameter of each curve is fitted, and the difference
    between them is judged against a margin, as in a non-inferiority or equivalence test."""
    from .nonlin import Series, _fit_one, get_model

    key = params.get("model", "logAgonist4")
    model = get_model(key, params)
    ser = [Series(data, c) for c in data["columns"]]
    if len(ser) < 2:
        raise ValueError("Two curves are needed.")
    which = params.get("parameter") or ("LogEC50" if "LogEC50" in model.params else model.params[0])
    if which not in model.params:
        raise ValueError(f"{which} is not a parameter of this model ({', '.join(model.params)}).")
    level = float(params.get("ciLevel", 0.95))
    margin = float(params.get("margin", 0.5))
    goal = params.get("goal", "equivalence")
    fits = [_fit_one(model, s, params) for s in ser[:2]]
    est = [f["p"][which] for f in fits]
    se = [f["se"].get(which) for f in fits]
    if any(v is None for v in se):
        raise ValueError(f"The standard error of {which} could not be found for both curves.")
    diff = est[0] - est[1]
    sed = math.sqrt(se[0] ** 2 + se[1] ** 2)
    df = fits[0]["df"] + fits[1]["df"]
    tc = float(stats.t.ppf(0.5 + level / 2, df))
    lo, hi = diff - tc * sed, diff + tc * sed
    titles = [s.title for s in ser[:2]]
    rows = [row("Model", model.name if hasattr(model, "name") else key, fmt="text"),
            row("Parameter compared", which, fmt="text"),
            row_cells(titles[0], [num(est[0]), num(se[0]), fits[0]["N"]], ["sig4", "sig4", "int"]),
            row_cells(titles[1], [num(est[1]), num(se[1]), fits[1]["N"]], ["sig4", "sig4", "int"]),
            row("The comparison", section=True),
            row("Difference", num(diff), fmt="sig4"),
            row(f"{level:.0%} CI", f"{lo:.4g} to {hi:.4g}", fmt="text"),
            row("Margin", num(margin), fmt="sig4")]
    if goal == "equivalence":
        inside = lo > -abs(margin) and hi < abs(margin)
        verdict = ("Equivalent: the whole interval lies inside the margins." if inside
                   else "Not shown to be equivalent: the interval reaches past a margin.")
        p1 = float(stats.t.sf((abs(margin) - diff) / sed, df))
        p2 = float(stats.t.sf((abs(margin) + diff) / sed, df))
        rows.append(row("Larger of the two one-sided P values", num(max(p1, p2)), fmt="p"))
    else:
        ok = lo > -abs(margin)
        verdict = ("Non-inferior: the whole interval stays inside the margin." if ok
                   else "Not shown to be non-inferior: the interval reaches past the margin.")
        rows.append(row("One-sided P against the margin", num(float(stats.t.sf((diff + abs(margin)) / sed, df))), fmt="p"))
    rows.append(row("Verdict", verdict, fmt="text"))
    rows.append(row("Note", f"This compares {which} alone. Two curves can agree on one parameter and differ in another, so look at the fitted curves as well.", fmt="text"))
    chart = {"kind": "ciDiff", "label": f"Difference in {which}",
             "rows": [{"label": f"{titles[0]} − {titles[1]}", "diff": num(diff), "lo": num(lo), "hi": num(hi)}],
             "margins": [num(abs(margin)), num(-abs(margin))]}
    return {"tabs": [{"title": "Curves within a margin", "columns": ["", "Estimate", "SE", "Points"], "rows": rows, "chart": chart}],
            "values": {"parameter": which, "diff": num(diff), "lo": num(lo), "hi": num(hi), "margin": margin,
                       "goal": goal, "verdict": verdict}}
