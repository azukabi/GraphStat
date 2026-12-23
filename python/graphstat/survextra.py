"""0.28: three things a survival analysis often needs beyond the Kaplan-Meier curve.

* A Cox model where a covariate changes during follow-up, given as one row per period
  (start, stop, event).
* A landmark analysis, which starts the clock at a chosen time so that a status reached during
  follow-up is not treated as if it had been known from the beginning.
* A time-dependent ROC curve, which asks how well a marker measured at the start tells apart the
  subjects who have had the event by a chosen time from those who have not.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, _index, design, levels_of, variables


def _event_flags(v, code):
    cells = _cells(v)
    if code is None:
        lev = levels_of(v)
        code = next((L for L in lev if L.strip().lower() in ("1", "died", "death", "dead", "event", "yes", "true")),
                    lev[-1] if lev else "1")
    return np.array([1.0 if c == str(code) else 0.0 for c in cells]), str(code), np.array([c is not None for c in cells])


def _tv_nll(X, start, stop, E):
    """Partial likelihood of a Cox model whose rows are periods: a row is at risk between its start
    and its stop. Breslow's handling of tied event times."""
    times = np.unique(stop[E == 1])
    at = [((start < t) & (stop >= t)) for t in times]
    dead = [((stop == t) & (E == 1)) for t in times]

    def f(b, value_only=False):
        eta = X @ b
        eta = np.clip(eta, -500, 500)
        w = np.exp(eta)
        nll = 0.0
        k = X.shape[1]
        g = np.zeros(k)
        H = np.zeros((k, k))
        for risk, d in zip(at, dead):
            sw = w[risk].sum()
            if sw <= 0:
                continue
            Xr = X[risk]
            wr = w[risk]
            xbar = (wr[:, None] * Xr).sum(0) / sw
            nd = int(d.sum())
            nll -= float(eta[d].sum() - nd * math.log(sw))
            if value_only:
                continue
            g -= X[d].sum(0) - nd * xbar
            S2 = (wr[:, None, None] * (Xr[:, :, None] * Xr[:, None, :])).sum(0) / sw
            H += nd * (S2 - np.outer(xbar, xbar))
        return nll if value_only else (nll, g, H)

    return f


def _newton_tv(f, b, iters=50):
    for _ in range(iters):
        nll, g, H = f(b)
        try:
            step = np.linalg.solve(H + 1e-8 * np.eye(len(b)), g)
        except np.linalg.LinAlgError:
            break
        b = b - step
        if np.max(np.abs(step)) < 1e-9:
            break
    return b


def run_tvcox(data, params):
    """A Cox model in which a covariate may change while the subject is followed. Each row is one
    period of one subject: the time it starts, the time it ends, whether the event happened at the
    end, and the covariate values over that period."""
    vars_, n = variables(data)
    si = _index(vars_, params.get("start"), 0)
    ei = _index(vars_, params.get("stop"), 1)
    vi = _index(vars_, params.get("event"), 2)
    subj = params.get("subject")
    sj = _index(vars_, subj, None) if subj else None
    preds = params.get("predictors")
    skip = {si, ei, vi, sj}
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j not in skip]
    if not idx:
        raise ValueError("Pick at least one covariate.")
    X, names, ok, _ = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    start = vars_[si]["num"]
    stop = vars_[ei]["num"]
    E, code, okE = _event_flags(vars_[vi], params.get("eventCode"))
    ok = ok & ~np.isnan(start) & ~np.isnan(stop) & okE
    X, start, stop, E = X[ok], start[ok], stop[ok], E[ok]
    bad = int(np.sum(stop <= start))
    if bad:
        keep = stop > start
        X, start, stop, E = X[keep], start[keep], stop[keep], E[keep]
    if E.sum() < 2:
        raise ValueError(f'At least two events are needed: the event column must hold "{code}" at the end of a period.')
    level = float(params.get("ciLevel", 0.95))
    zc = float(stats.norm.ppf(0.5 + level / 2))
    f = _tv_nll(X, start, stop, E)
    k = X.shape[1]
    b = _newton_tv(f, np.zeros(k))
    nll, _, H = f(b)
    cov = np.linalg.inv(H + 1e-10 * np.eye(k))
    se = np.sqrt(np.clip(np.diag(cov), 0, None))
    z = np.divide(b, se, out=np.zeros_like(b), where=se > 0)
    p = 2 * stats.norm.sf(np.abs(z))
    nll0 = f(np.zeros(k), value_only=True)
    lr = 2 * (nll0 - nll)

    subjects = len(set(_cells(vars_[sj]))) if sj is not None else None
    rows = [row("Time runs from", vars_[si]["name"], fmt="text"),
            row("to", vars_[ei]["name"], fmt="text"),
            row("Event", f'{vars_[vi]["name"]} (event = {code})', fmt="text"),
            row("Periods (rows)", int(len(E)), fmt="int")]
    if subjects:
        rows.append(row("Subjects", subjects, fmt="int"))
    rows.append(row("Events", int(E.sum()), fmt="int"))
    if bad:
        rows.append(row("Periods dropped (end not after start)", bad, fmt="int"))
    rows.append(row("Hazard ratios", section=True))
    hr = [row_cells(names[j],
                    [num(math.exp(b[j])), {"low": num(math.exp(b[j] - zc * se[j])), "high": num(math.exp(b[j] + zc * se[j]))}, num(p[j]), p_summary(p[j])],
                    ["sig4", "ci", "p", "text"]) for j in range(k)]
    rows += hr
    rows += [row("Whole model", section=True),
             row("Likelihood ratio chi-square", num(lr), fmt="sig4"),
             row("DF", k, fmt="int"),
             row("P value", num(stats.chi2.sf(lr, k)), fmt="p"),
             row("Note", "A covariate that changes is counted only from the moment it changes, so a subject who gets a transplant late does not count as transplanted for the time before it. That is what makes this different from putting the final status in a plain Cox model.", fmt="text")]
    values = {"terms": names, "hr": [num(math.exp(v)) for v in b], "p": [num(v) for v in p],
              "events": int(E.sum()), "rows": int(len(E)), "lr": num(lr), "subjects": subjects,
              "table": {"title": "Hazard ratios",
                        "columns": [{"title": "Covariate", "text": names},
                                    {"title": "Hazard ratio", "values": [num(math.exp(v)) for v in b]},
                                    {"title": "Lower 95%", "values": [num(math.exp(b[j] - zc * se[j])) for j in range(k)]},
                                    {"title": "Upper 95%", "values": [num(math.exp(b[j] + zc * se[j])) for j in range(k)]}]}}
    chart = {"kind": "forest", "label": "Hazard ratio", "ref": 1.0, "log": True,
             "rows": [{"label": names[j], "est": num(math.exp(b[j])), "lo": num(math.exp(b[j] - zc * se[j])), "hi": num(math.exp(b[j] + zc * se[j]))} for j in range(k)]}
    return {"tabs": [{"title": "Time-varying Cox", "columns": ["", "Hazard ratio", f"{level:.0%} CI", "P value", ""], "rows": rows, "chart": chart}],
            "values": values}


def _km(times, events):
    """Kaplan-Meier steps as (t, S) pairs, starting at (0, 1)."""
    order = np.argsort(times)
    t, e = times[order], events[order]
    xs, ys = [0.0], [1.0]
    S = 1.0
    nrisk = len(t)
    i = 0
    while i < len(t):
        tt = t[i]
        j = i
        d = 0
        c = 0
        while j < len(t) and t[j] == tt:
            d += int(e[j] == 1)
            c += int(e[j] != 1)
            j += 1
        if d and nrisk > 0:
            S *= 1 - d / nrisk
            xs.append(float(tt))
            ys.append(S)
        nrisk -= d + c
        i = j
    return xs, ys


def _logrank(t1, e1, t2, e2):
    times = np.unique(np.concatenate([t1[e1 == 1], t2[e2 == 1]]))
    O = Ex = V = 0.0
    for t in times:
        n1 = float((t1 >= t).sum())
        n2 = float((t2 >= t).sum())
        d1 = float(((t1 == t) & (e1 == 1)).sum())
        d2 = float(((t2 == t) & (e2 == 1)).sum())
        n, d = n1 + n2, d1 + d2
        if n <= 1 or d == 0:
            continue
        O += d1
        Ex += d * n1 / n
        V += d * (n1 / n) * (1 - n1 / n) * (n - d) / (n - 1)
    if V <= 0:
        return None, None, None
    chi = (O - Ex) ** 2 / V
    hr = math.exp((O - Ex) / V) if V > 0 else None
    return float(chi), float(stats.chi2.sf(chi, 1)), hr


def run_landmark(data, params):
    """Survival measured from a landmark time, among the subjects still free of the event then.

    A status reached during follow-up (a response, a transplant) cannot be used to split subjects
    from time zero: subjects who live longer have more time in which to reach it, which makes the
    status look better than it is. Starting the clock at a landmark, with the status as it stood at
    that moment, avoids it."""
    vars_, n = variables(data)
    ti = _index(vars_, params.get("time"), 0)
    ei = _index(vars_, params.get("event"), 1)
    gi = _index(vars_, params.get("group"), 2)
    landmark = params.get("landmark")
    T = vars_[ti]["num"]
    E, code, okE = _event_flags(vars_[ei], params.get("eventCode"))
    gcells = _cells(vars_[gi])
    ok = ~np.isnan(T) & okE & np.array([c is not None for c in gcells])
    T, E = T[ok], E[ok]
    g = [c for c, keep in zip(gcells, ok) if keep]
    # A status reached during follow-up: the time it was reached, blank for those who never did.
    statusTime = None
    si = _index(vars_, params.get("statusTime"), None) if params.get("statusTime") else None
    if si is not None:
        statusTime = vars_[si]["num"][ok]
    if landmark is None:
        landmark = float(np.median(T[E == 1])) if (E == 1).any() else float(np.median(T))
    landmark = float(landmark)
    keep = T > landmark
    if keep.sum() < 4:
        raise ValueError(f"Only {int(keep.sum())} subjects are still being followed at {landmark:g}. Choose an earlier landmark.")
    Tk = T[keep] - landmark
    Ek = E[keep]
    if statusTime is not None:
        # Status as it stood at the landmark, not at the end of follow-up.
        gk = ["Reached by the landmark" if (not math.isnan(statusTime[i]) and statusTime[i] <= landmark) else "Not reached by the landmark"
              for i in range(len(T)) if keep[i]]
    else:
        gk = [c for c, k in zip(g, keep) if k]
    levels = sorted(set(gk))
    if len(levels) != 2:
        raise ValueError(f"The landmark comparison needs exactly two groups at the landmark; this table has {len(levels)}.")
    m1 = np.array([x == levels[0] for x in gk])
    t1, e1 = Tk[m1], Ek[m1]
    t2, e2 = Tk[~m1], Ek[~m1]
    chi, p, hr = _logrank(t1, e1, t2, e2)
    x1, y1 = _km(t1, e1)
    x2, y2 = _km(t2, e2)

    def median_of(xs, ys):
        for x, y in zip(xs, ys):
            if y <= 0.5:
                return x
        return None

    dropped = int(len(T) - keep.sum())
    rows = [row("Landmark time", landmark, fmt="sig4"),
            row("Clock restarted at the landmark", "Yes: times below are measured from it", fmt="text"),
            row("Subjects still followed at the landmark", int(keep.sum()), fmt="int"),
            row("Subjects left out (the event or censoring came first)", dropped, fmt="int"),
            row("Groups as they stood at the landmark", section=True),
            row_cells(levels[0], [int(m1.sum()), int(e1.sum()), num(median_of(x1, y1))], ["int", "int", "sig4"]),
            row_cells(levels[1], [int((~m1).sum()), int(e2.sum()), num(median_of(x2, y2))], ["int", "int", "sig4"]),
            row("Comparison from the landmark", section=True),
            row("Logrank chi-square", num(chi), fmt="sig4"),
            row("P value", num(p), fmt="p"),
            row("Hazard ratio (second group against first)", num(hr), fmt="sig4"),
            row("Note", "Subjects whose follow-up ended before the landmark cannot take part, which is the price of this method: it answers a question about the subjects who were still there.", fmt="text")]
    chart = {"kind": "curves", "yLabel": "Surviving", "xLabel": "Time from the landmark", "xRange": [0, None], "yRange": [0, 1],
             "curves": [{"title": levels[0], "x": x1, "y": y1}, {"title": levels[1], "x": x2, "y": y2}]}
    values = {"landmark": landmark, "kept": int(keep.sum()), "dropped": dropped, "levels": levels,
              "p": num(p), "hr": num(hr), "chi": num(chi),
              "table": {"title": f"Survival from the landmark ({landmark:g})",
                        "columns": [{"title": "Group", "text": [levels[0]] * len(x1) + [levels[1]] * len(x2)},
                                    {"title": "Time from the landmark", "values": x1 + x2},
                                    {"title": "Surviving", "values": y1 + y2}]}}
    return {"tabs": [{"title": "Landmark analysis", "columns": ["", "Subjects", "Events", "Median"], "rows": rows, "chart": chart}],
            "values": values}


def _censor_km(T, E):
    """Kaplan-Meier of the censoring distribution, used to weight the subjects whose follow-up ended
    before the horizon."""
    xs, ys = _km(T, 1 - E)

    def G(t):
        out = 1.0
        for x, y in zip(xs, ys):
            if x <= t:
                out = y
            else:
                break
        return max(out, 1e-6)

    return G


def run_tdroc(data, params):
    """How well a marker measured at the start separates the subjects who have the event by a chosen
    time from those who do not, with censoring taken into account by weighting."""
    vars_, n = variables(data)
    ti = _index(vars_, params.get("time"), 0)
    ei = _index(vars_, params.get("event"), 1)
    mi = _index(vars_, params.get("marker"), 2)
    T = vars_[ti]["num"]
    E, code, okE = _event_flags(vars_[ei], params.get("eventCode"))
    M = vars_[mi]["num"]
    ok = ~np.isnan(T) & ~np.isnan(M) & okE
    T, E, M = T[ok], E[ok], M[ok]
    if E.sum() < 3:
        raise ValueError("At least three events are needed.")
    if params.get("higherIsWorse") is False:
        M = -M
    horizons = params.get("horizons")
    if not horizons:
        ev = np.sort(T[E == 1])
        horizons = [float(np.quantile(ev, q)) for q in (0.25, 0.5, 0.75)]
    horizons = sorted({round(float(h), 10) for h in horizons if h and h > 0})
    G = _censor_km(T, E)
    thresholds = np.unique(M)
    curves = []
    aucs = []
    for h in horizons:
        case = (T <= h) & (E == 1)
        ctrl = T > h
        wc = np.where(case, 1.0 / np.array([G(t) for t in T]), 0.0)
        wk = np.where(ctrl, 1.0 / G(h), 0.0)
        if wc.sum() <= 0 or wk.sum() <= 0:
            continue
        xs, ys = [0.0], [0.0]
        for c in np.concatenate([[thresholds[0] - 1], thresholds]):
            above = M > c
            sens = float(wc[above].sum() / wc.sum())
            spec = float(wk[~above].sum() / wk.sum())
            xs.append(1 - spec)
            ys.append(sens)
        order = np.argsort(xs)
        xs = [xs[i] for i in order] + [1.0]
        ys = [ys[i] for i in order] + [1.0]
        auc = float(np.trapezoid(ys, xs)) if hasattr(np, "trapezoid") else float(np.trapz(ys, xs))
        curves.append({"title": f"By {h:g}", "x": xs, "y": ys})
        aucs.append({"time": h, "auc": auc, "cases": int(case.sum()), "controls": int(ctrl.sum()),
                     "censored": int(((T <= h) & (E == 0)).sum())})
    if not aucs:
        raise ValueError("No horizon has both subjects with the event and subjects still event-free. Choose earlier or later times.")
    rows = [row("Marker", vars_[mi]["name"], fmt="text"),
            row("Time", vars_[ti]["name"], fmt="text"),
            row("Event", f'{vars_[ei]["name"]} (event = {code})', fmt="text"),
            row("Direction", "A higher marker is taken to mean a higher risk" if params.get("higherIsWorse") is not False else "A lower marker is taken to mean a higher risk", fmt="text"),
            row("Area under the curve at each time", section=True),
            row_cells("", ["Area", "With the event", "Still event-free", "Follow-up ended earlier"], ["text"] * 4)]
    for a in aucs:
        rows.append(row_cells(f"By {a['time']:g}", [num(a["auc"]), a["cases"], a["controls"], a["censored"]],
                              ["sig4", "int", "int", "int"]))
    best = max(aucs, key=lambda a: a["auc"])
    rows += [row("Reading these", section=True),
             row("Best separation", f"By {best['time']:g}, area {best['auc']:.3f}", fmt="text"),
             row("Note", "Subjects whose follow-up ended before the time asked about are not simply dropped: they are allowed for by weighting the others by how likely follow-up was to last that long. An area of 0.5 is no better than a coin.", fmt="text")]
    chart = {"kind": "curves", "yLabel": "Sensitivity", "xLabel": "1 - specificity", "xRange": [0, 1], "yRange": [0, 1],
             "curves": curves + [{"title": "No better than chance", "x": [0, 1], "y": [0, 1]}]}
    values = {"auc": [{"time": a["time"], "auc": num(a["auc"])} for a in aucs],
              "best": {"time": best["time"], "auc": num(best["auc"])},
              "table": {"title": "Area under the curve over time",
                        "columns": [{"title": "Time", "values": [a["time"] for a in aucs]},
                                    {"title": "Area", "values": [num(a["auc"]) for a in aucs]}]}}
    return {"tabs": [{"title": "Time-dependent ROC", "columns": ["", "", "", "", ""], "rows": rows, "chart": chart}],
            "values": values}
