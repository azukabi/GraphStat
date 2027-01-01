"""0.28: comparing groups that were not randomised.

The chance of being in the treated group is modelled from the background variables (the
propensity score). Rows are then matched, or weighted, so that the two groups look alike in those
variables, and the outcome is compared in the balanced sample. Balance is reported before and
after, because a comparison like this is only as good as the balance it achieves.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .mvmodels import _cells, _index, default_positive, design, levels_of, variables


def _fit_logit(X, y, max_iter=60):
    """Logistic regression by Newton-Raphson, with a small ridge so that a perfectly separating
    variable still gives a usable score."""
    Xd = np.column_stack([np.ones(len(X)), X])
    b = np.zeros(Xd.shape[1])
    ridge = 1e-6
    for _ in range(max_iter):
        eta = Xd @ b
        p = 1 / (1 + np.exp(-np.clip(eta, -30, 30)))
        w = np.clip(p * (1 - p), 1e-8, None)
        g = Xd.T @ (y - p) - ridge * b
        H = Xd.T @ (Xd * w[:, None]) + ridge * np.eye(Xd.shape[1])
        try:
            step = np.linalg.solve(H, g)
        except np.linalg.LinAlgError:
            break
        b = b + step
        if np.max(np.abs(step)) < 1e-8:
            break
    eta = Xd @ b
    return b, 1 / (1 + np.exp(-np.clip(eta, -30, 30)))


def _smd(x, t, w=None):
    """Standardised difference between the groups: the gap in means over the pooled spread."""
    a = x[t == 1]
    b = x[t == 0]
    if w is None:
        wa = np.ones(len(a))
        wb = np.ones(len(b))
    else:
        wa = w[t == 1]
        wb = w[t == 0]
    if wa.sum() <= 0 or wb.sum() <= 0:
        return None, None
    ma = float(np.sum(wa * a) / np.sum(wa))
    mb = float(np.sum(wb * b) / np.sum(wb))
    va = float(np.sum(wa * (a - ma) ** 2) / max(np.sum(wa) - 1, 1e-9))
    vb = float(np.sum(wb * (b - mb) ** 2) / max(np.sum(wb) - 1, 1e-9))
    pooled = math.sqrt(max((va + vb) / 2, 1e-12))
    ratio = va / vb if vb > 0 else None
    return (ma - mb) / pooled if pooled > 0 else None, ratio


def _match(ps, t, caliper, replace, ratio):
    """Nearest-neighbour matching on the logit of the score, inside a caliper."""
    lg = np.log(np.clip(ps, 1e-6, 1 - 1e-6) / (1 - np.clip(ps, 1e-6, 1 - 1e-6)))
    cal = caliper * float(np.std(lg, ddof=1)) if caliper else None
    treated = [i for i in np.argsort(-ps) if t[i] == 1]
    controls = [i for i in range(len(t)) if t[i] == 0]
    used = set()
    pairs = []
    for i in treated:
        for _ in range(max(1, int(ratio))):
            best, bestd = None, None
            for j in controls:
                if not replace and j in used:
                    continue
                d = abs(lg[i] - lg[j])
                if cal is not None and d > cal:
                    continue
                if bestd is None or d < bestd:
                    best, bestd = j, d
            if best is None:
                break
            used.add(best)
            pairs.append((i, best, bestd))
    return pairs, cal


def _weights(ps, t, kind, stabilise, trim):
    p = np.clip(ps, trim, 1 - trim) if trim else ps
    if kind == "att":
        w = np.where(t == 1, 1.0, p / (1 - p))
    elif kind == "overlap":
        w = np.where(t == 1, 1 - p, p)
    else:
        w = np.where(t == 1, 1 / p, 1 / (1 - p))
    if stabilise and kind == "ate":
        share = float(np.mean(t))
        w = np.where(t == 1, w * share, w * (1 - share))
    return w


def _effect(y, t, w, binary):
    """The difference between the groups in the balanced sample, with a robust standard error."""
    wa, wb = w[t == 1], w[t == 0]
    ya, yb = y[t == 1], y[t == 0]
    if wa.sum() <= 0 or wb.sum() <= 0:
        return None
    ma = float(np.sum(wa * ya) / np.sum(wa))
    mb = float(np.sum(wb * yb) / np.sum(wb))
    def var_of(vals, wts, m):
        n_eff = (wts.sum() ** 2) / max(np.sum(wts ** 2), 1e-12)
        v = float(np.sum(wts * (vals - m) ** 2) / max(wts.sum(), 1e-12))
        return v / max(n_eff, 1), n_eff
    va, na = var_of(ya, wa, ma)
    vb, nb = var_of(yb, wb, mb)
    se = math.sqrt(va + vb)
    diff = ma - mb
    df = max(na + nb - 2, 1)
    tc = float(stats.t.ppf(0.975, df))
    p = float(2 * stats.t.sf(abs(diff / se), df)) if se > 0 else None
    out = {"treated": ma, "control": mb, "diff": diff, "se": se, "lo": diff - tc * se, "hi": diff + tc * se, "p": p,
           "nTreated": na, "nControl": nb}
    if binary and 0 < ma < 1 and 0 < mb < 1:
        out["rr"] = ma / mb
        out["or"] = (ma / (1 - ma)) / (mb / (1 - mb))
    return out


def run_propensity(data, params):
    """Propensity score matching or weighting, with the balance before and after and the effect
    in the balanced sample."""
    vars_, n = variables(data)
    ti = _index(vars_, params.get("treatment"), 0)
    tv = vars_[ti]
    lev = levels_of(tv)
    if len(lev) != 2:
        raise ValueError(f"The group column ({tv['name']}) must have exactly two values, such as Treated and Control.")
    treated_name = params.get("treatedLevel")
    if not treated_name:
        words = ("treated", "treatment", "exposed", "active", "drug", "intervention", "new", "new programme",
                 "new program", "programme", "program", "yes", "1")
        controls = ("control", "controls", "untreated", "unexposed", "placebo", "usual care", "standard care",
                    "standard", "usual", "none", "no", "comparison", "sham", "vehicle", "0")
        treated_name = next((L for w in words for L in lev if L.strip().lower() == w), None)
        if treated_name is None:
            other = [L for L in lev if L.strip().lower() in controls]
            if len(other) == 1:
                treated_name = [L for L in lev if L != other[0]][0]
        treated_name = treated_name or default_positive(lev)
    treated_name = str(treated_name)
    if treated_name not in lev:
        treated_name = lev[-1]
    control_name = [L for L in lev if L != treated_name][0]
    cells = _cells(tv)
    want = params.get("covariates")
    ocol = params.get("outcome")
    if ocol is None and len(vars_) >= 3:
        # Not chosen: take the second column as the outcome, which is how these tables are usually laid
        # out. An empty name means the user asked for balance only.
        ocol = vars_[1]["name"] if ti != 1 else vars_[0]["name"]
    oi = _index(vars_, ocol, None) if ocol else None
    idx = [_index(vars_, c) for c in want] if want else [j for j in range(len(vars_)) if j != ti and j != oi]
    if not idx:
        raise ValueError("Pick the background variables the two groups should be alike in.")
    X, names, ok, _ = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    ok = ok & np.array([c is not None for c in cells])
    y = None
    binary = False
    if oi is not None:
        ov = vars_[oi]
        olev = levels_of(ov)
        if ov["text"] and any(t not in (None, "") for t in ov["text"]) and len(olev) == 2:
            pos = str(params.get("positive") or default_positive(olev))
            ocells = _cells(ov)
            y = np.array([1.0 if c == pos else 0.0 for c in ocells])
            ok = ok & np.array([c is not None for c in ocells])
            binary = True
        else:
            y = ov["num"]
            ok = ok & ~np.isnan(y)
    X = X[ok]
    t = np.array([1.0 if cells[i] == treated_name else 0.0 for i in range(n)])[ok]
    if y is not None:
        y = np.asarray(y, float)[ok]
    if t.sum() < 3 or (len(t) - t.sum()) < 3:
        raise ValueError("Each group needs at least three complete rows.")
    _, ps = _fit_logit(X, t)

    method = params.get("method", "match")
    rows = [row("Groups", f"{treated_name} (treated) against {control_name}", fmt="text"),
            row("Rows used", int(len(t)), fmt="int"),
            row(f"{treated_name}", int(t.sum()), fmt="int"),
            row(f"{control_name}", int(len(t) - t.sum()), fmt="int"),
            row("Background variables", ", ".join(names), fmt="text"),
            row("Overlap of the scores", section=True),
            row("Score range, treated", f"{ps[t == 1].min():.3f} to {ps[t == 1].max():.3f}", fmt="text"),
            row("Score range, control", f"{ps[t == 0].min():.3f} to {ps[t == 0].max():.3f}", fmt="text")]
    values = {"method": method, "treated": treated_name, "control": control_name, "n": int(len(t))}

    if method == "weight":
        kind = params.get("estimand", "att")
        w = _weights(ps, t, kind, bool(params.get("stabilise", True)), float(params.get("trim", 0.01)))
        keep = np.ones(len(t), bool)
        rows.append(row("Method", {"att": "Weighting towards the treated group (ATT)", "ate": "Weighting towards everyone (ATE)", "overlap": "Overlap weights"}[kind], fmt="text"))
        rows.append(row("Largest weight", num(float(w.max())), fmt="sig4"))
        rows.append(row("Effective sample size", num(float(w.sum() ** 2 / np.sum(w ** 2))), fmt="sig4"))
    else:
        pairs, cal = _match(ps, t, float(params.get("caliper", 0.2)), bool(params.get("replace", False)), int(params.get("ratio", 1)))
        keep = np.zeros(len(t), bool)
        w = np.zeros(len(t))
        for i, j, _ in pairs:
            keep[i] = True
            keep[j] = True
            w[i] += 1
            w[j] += 1
        rows.append(row("Method", f"Nearest neighbour on the logit of the score, {'with' if params.get('replace') else 'without'} replacement", fmt="text"))
        rows.append(row("Caliper (logit units)", num(cal), fmt="sig4"))
        rows.append(row("Pairs matched", len(pairs), fmt="int"))
        unmatched = int(t.sum()) - len({i for i, _, _ in pairs})
        rows.append(row("Treated rows left unmatched", unmatched, fmt="int"))
        if unmatched:
            rows.append(row("Note", "Unmatched treated rows are dropped, so the answer is about the treated rows that had a comparable control, not all of them.", fmt="text"))
        values["pairs"] = len(pairs)
        values["unmatched"] = unmatched

    # Balance before and after.
    brows = [row_cells("", ["Before", "After", "Variance ratio after"], ["text"] * 3)]
    before_bad = 0
    after_bad = 0
    bal = []
    for k, name in enumerate(names):
        b0, _ = _smd(X[:, k], t)
        w2 = w * keep
        b1, vr = _smd(X[:, k], t, w2)
        if b0 is not None and abs(b0) > 0.1:
            before_bad += 1
        if b1 is not None and abs(b1) > 0.1:
            after_bad += 1
        brows.append(row_cells(name, [num(b0), num(b1), num(vr)], ["sig4", "sig4", "sig4"]))
        bal.append({"name": name, "before": num(b0), "after": num(b1)})
    brows.append(row("Variables still out of balance (above 0.1)", section=True))
    brows.append(row_cells("Count", [before_bad, after_bad, ""], ["int", "int", "text"]))
    values["balance"] = bal
    values["badBefore"] = before_bad
    values["badAfter"] = after_bad
    tabs = [{"title": "Propensity score", "columns": ["", ""], "rows": rows,
             "chart": {"kind": "histogram", "centers": [float(v) for v in np.linspace(0.05, 0.95, 10)], "width": 0.1, "xLabel": "Propensity score", "yLabel": "Rows",
                       "sets": [{"title": treated_name, "y": [float(v) for v in np.histogram(ps[t == 1], bins=np.linspace(0, 1, 11))[0]]},
                                {"title": control_name, "y": [float(v) for v in np.histogram(ps[t == 0], bins=np.linspace(0, 1, 11))[0]]}]}},
            {"title": "Balance", "columns": ["Variable", "", "", ""], "rows": brows,
             "chart": {"kind": "bars", "title": "Standardised difference after (absolute)",
                       "bars": [{"label": b["name"], "value": abs(b["after"]) if b["after"] is not None else None} for b in bal]}}]

    if y is not None:
        eff = _effect(y, t, w * keep, binary)
        if eff:
            erows = [row(f"Mean in {treated_name}", num(eff["treated"]), fmt="sig4"),
                     row(f"Mean in {control_name}", num(eff["control"]), fmt="sig4"),
                     row("Difference", num(eff["diff"]), fmt="sig4"),
                     row("95% CI of the difference", f"{eff['lo']:.4g} to {eff['hi']:.4g}", fmt="text"),
                     row("P value", num(eff["p"]), fmt="p")]
            if binary:
                erows.insert(2, row("Risk difference", num(eff["diff"]), fmt="sig4"))
                if eff.get("rr") is not None:
                    erows.append(row("Risk ratio", num(eff["rr"]), fmt="sig4"))
                    erows.append(row("Odds ratio", num(eff["or"]), fmt="sig4"))
            erows.append(row("Note", "This is the difference in the balanced sample. It still rests on the background variables you gave: anything you did not measure can still explain it.", fmt="text"))
            tabs.append({"title": "Effect", "columns": ["", ""], "rows": erows})
            values["effect"] = {k: num(v) for k, v in eff.items()}

    values["table"] = {"title": "Propensity scores",
                       "columns": [{"title": "Score", "values": [num(v) for v in ps]},
                                   {"title": "Group", "text": [treated_name if v == 1 else control_name for v in t]},
                                   {"title": "Weight", "values": [num(v) for v in (w * keep)]}]}
    return {"tabs": tabs, "values": values}
