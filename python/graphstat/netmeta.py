"""0.31: network meta-analysis — several treatments compared at once.

Trials rarely compare every treatment with every other. A network meta-analysis puts the direct
comparisons together with the indirect ones that run through a shared comparator, so every
treatment can be placed on one scale, ranked, and checked for disagreement between the two kinds
of evidence.

One row per comparison: the study, the two treatments, the effect of the second against the first,
and its standard error. Multi-arm studies are entered as their separate comparisons; the small
correlation between those comparisons is not modelled, which is said plainly in the results.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"study": "Study", "treatment1": "Treatment 1", "treatment2": "Treatment 2",
         "effect": "Effect", "se": "SE"}


def _read(data, params):
    """Rows of (study, t1, t2, y, se), and the treatment names in the order they appear."""
    found, n, _names = read_columns(data, params, ROLES, required=["treatment1", "treatment2", "effect", "se"])
    rows = []
    order = []
    for i in range(n):
        t1 = text_at(found, "treatment1", i)
        t2 = text_at(found, "treatment2", i)
        y = num_at(found, "effect", i)
        se = num_at(found, "se", i)
        if not t1 or not t2 or t1 == t2 or y is None or se is None or not (se > 0):
            continue
        study = text_at(found, "study", i) or f"Study {len(rows) + 1}"
        for t in (t1, t2):
            if t not in order:
                order.append(t)
        rows.append({"study": study, "t1": t1, "t2": t2, "y": float(y), "se": float(se)})
    if len(rows) < 2:
        raise ValueError("Enter one row per comparison: the two treatments, the effect of the second against the first, and its standard error.")
    return rows, order


def _design(rows, treats, ref):
    """X in basic parameters (every treatment against the reference)."""
    idx = {t: j for j, t in enumerate([t for t in treats if t != ref])}
    X = np.zeros((len(rows), len(idx)))
    for i, r in enumerate(rows):
        if r["t1"] != ref:
            X[i, idx[r["t1"]]] -= 1.0
        if r["t2"] != ref:
            X[i, idx[r["t2"]]] += 1.0
    return X, idx


def _gls(X, y, v):
    """Weighted least squares with known variances; returns the estimates and their covariance."""
    W = np.diag(1.0 / np.asarray(v, dtype=float))
    A = X.T @ W @ X
    cov = np.linalg.pinv(A)
    beta = cov @ (X.T @ W @ y)
    return beta, cov


def _tau2(X, y, se):
    """One heterogeneity variance for the whole network, by the method of moments."""
    v = np.asarray(se, dtype=float) ** 2
    beta, _ = _gls(X, y, v)
    w = 1.0 / v
    resid = y - X @ beta
    Q = float(np.sum(w * resid ** 2))
    df = int(len(y) - np.linalg.matrix_rank(X))
    if df <= 0:
        return 0.0, float(Q), 0
    W = np.diag(w)
    A = np.linalg.pinv(X.T @ W @ X)
    trace = float(np.trace(A @ (X.T @ (W @ W) @ X)))
    denom = float(np.sum(w)) - trace
    tau2 = max(0.0, (Q - df) / denom) if denom > 0 else 0.0
    return float(tau2), float(Q), int(df)


def _fit(rows, treats, ref, model):
    y = np.array([r["y"] for r in rows])
    se = np.array([r["se"] for r in rows])
    X, idx = _design(rows, treats, ref)
    tau2, Q, df = _tau2(X, y, se)
    if model != "random":
        tau2 = 0.0
    beta, cov = _gls(X, y, se ** 2 + tau2)
    return {"beta": beta, "cov": cov, "idx": idx, "tau2": tau2, "Q": Q, "df": df, "X": X, "y": y, "se": se}


def _contrast(fit, ref, a, b):
    """The effect of b against a, with its standard error, from the fitted network."""
    idx = fit["idx"]
    k = len(idx)
    c = np.zeros(k)
    if a != ref:
        c[idx[a]] -= 1.0
    if b != ref:
        c[idx[b]] += 1.0
    est = float(c @ fit["beta"])
    var = float(c @ fit["cov"] @ c)
    return est, math.sqrt(max(var, 0.0))


def _pscore(treats, fit, ref, smaller_better, level_z=1.0):
    """P-score: how often a treatment beats the others, averaged. 1 is best, 0 is worst."""
    out = {}
    for a in treats:
        vals = []
        for b in treats:
            if a == b:
                continue
            est, se = _contrast(fit, ref, b, a)  # a against b
            if se <= 0:
                continue
            z = est / se
            # Beating b means a smaller effect when smaller is better.
            vals.append(float(stats.norm.cdf(-z)) if smaller_better else float(stats.norm.cdf(z)))
        out[a] = sum(vals) / len(vals) if vals else None
    return out


def _direct(rows, a, b):
    """Inverse-variance pooling of the studies that compared a and b head to head."""
    use = [(r["y"] if (r["t1"], r["t2"]) == (a, b) else -r["y"], r["se"]) for r in rows if {r["t1"], r["t2"]} == {a, b}]
    if not use:
        return None
    w = [1.0 / (s ** 2) for _, s in use]
    est = sum(wi * yi for wi, (yi, _) in zip(w, use)) / sum(w)
    return est, math.sqrt(1.0 / sum(w)), len(use)


def _split(rows, treats, ref, model, a, b):
    """Direct against indirect for one pair: the network refitted without that pair's own studies."""
    rest = [r for r in rows if {r["t1"], r["t2"]} != {a, b}]
    seen = set()
    for r in rest:
        seen.add(r["t1"])
        seen.add(r["t2"])
    if a not in seen or b not in seen or len(rest) < 1:
        return None
    sub = [t for t in treats if t in seen]
    r0 = ref if ref in seen else sub[0]
    try:
        fit = _fit(rest, sub, r0, model)
        est, se = _contrast(fit, r0, a, b)
    except Exception:
        return None
    if not np.isfinite(est) or not np.isfinite(se) or se <= 0:
        return None
    return est, se


def _inconsistency(rows, treats, ref, model):
    """Q split into disagreement inside the designs and between them (design by treatment)."""
    designs = {}
    for r in rows:
        designs.setdefault(tuple(sorted((r["t1"], r["t2"]))), []).append(r)
    q_within = 0.0
    df_within = 0
    for _, rs in designs.items():
        if len(rs) < 2:
            continue
        a, b = sorted((rs[0]["t1"], rs[0]["t2"]))
        ys = np.array([r["y"] if (r["t1"], r["t2"]) == (a, b) else -r["y"] for r in rs])
        w = np.array([1.0 / r["se"] ** 2 for r in rs])
        m = float(np.sum(w * ys) / np.sum(w))
        q_within += float(np.sum(w * (ys - m) ** 2))
        df_within += len(rs) - 1
    fit = _fit(rows, treats, ref, "fixed")
    q_total = float(fit["Q"])
    df_total = int(fit["df"])
    q_between = float(max(0.0, q_total - q_within))
    df_between = int(max(0, df_total - df_within))
    p = float(stats.chi2.sf(q_between, df_between)) if df_between > 0 else None
    return {"qTotal": float(q_total), "dfTotal": int(df_total), "qWithin": float(q_within), "dfWithin": int(df_within),
            "qBetween": q_between, "dfBetween": df_between, "p": p}


def run_netmeta(data, params):
    """Compare several treatments at once from the pairwise comparisons that were run."""
    rows, order = _read(data, params)
    model = params.get("model", "random")
    measure = params.get("measure", "difference")  # difference | ratio (the effects are logs)
    smaller_better = bool(params.get("smallerBetter", True))
    level = float(params.get("ciLevel", 0.95))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    ref = params.get("reference") or order[0]
    if ref not in order:
        ref = order[0]
    treats = [ref] + [t for t in order if t != ref]
    fit = _fit(rows, treats, ref, model)
    ratio = measure == "ratio"
    back = (lambda v: math.exp(v)) if ratio else (lambda v: v)
    what = "Ratio" if ratio else "Difference"

    studies = len({r["study"] for r in rows})
    pairs = {tuple(sorted((r["t1"], r["t2"]))) for r in rows}
    head = [
        row("The network", section=True),
        row("Treatments", len(treats), fmt="int"),
        row("Studies", studies, fmt="int"),
        row("Comparisons entered", len(rows), fmt="int"),
        row("Pairs compared head to head", len(pairs), fmt="int"),
        row("Pairs with no direct comparison", len(treats) * (len(treats) - 1) // 2 - len(pairs), fmt="int"),
        row("Model", "Random effects" if model == "random" else "Fixed effect"),
        row("Heterogeneity (tau²)", num(fit["tau2"]), fmt="sig4"),
        row("Reference treatment", ref),
    ]
    against = [row(f"Each treatment against {ref}", section=True)]
    forest_rows = []
    for t in treats[1:]:
        est, se = _contrast(fit, ref, ref, t)
        lo, hi = est - z * se, est + z * se
        p = float(2 * stats.norm.sf(abs(est / se))) if se > 0 else None
        against.append(row_cells(t, [num(back(est)), {"low": num(back(lo)), "high": num(back(hi))}, num(p)], ["sig4", "ci", "p"]))
        forest_rows.append({"label": t, "est": num(back(est)), "lo": num(back(lo)), "hi": num(back(hi))})

    # League table: every cell is the column treatment against the row treatment.
    league_rows = []
    for a in treats:
        cells = []
        for b in treats:
            if a == b:
                cells.append(a)
                continue
            est, se = _contrast(fit, ref, a, b)
            cells.append(f"{back(est):.3g} ({back(est - z * se):.3g} to {back(est + z * se):.3g})")
        league_rows.append({"label": a, "cells": cells})
    league_rows.append(row("Each cell is the column treatment against the row treatment.", section=True))

    ps = _pscore(treats, fit, ref, smaller_better)
    ranked = sorted(treats, key=lambda t: -(ps.get(t) or 0))
    rank_rows = [row("Ranking", section=True),
                 row("Read as", "1 is the best treatment on this measure, 0 the worst" + (" (smaller is better)" if smaller_better else " (larger is better)"))]
    for i, t in enumerate(ranked):
        rank_rows.append(row_cells(t, [i + 1, num(ps.get(t))], ["int", "sig4"]))

    # Direct against indirect, pair by pair.
    split_rows = [row("Where the two kinds of evidence disagree", section=True)]
    worst = None
    for a, b in sorted(pairs):
        d = _direct(rows, a, b)
        s = _split(rows, treats, ref, model, a, b)
        if d is None:
            continue
        if s is None:
            split_rows.append(row_cells(f"{b} against {a}", [num(back(d[0])), None, None, d[2]], ["sig4", "sig4", "p", "int"]))
            continue
        diff = d[0] - s[0]
        se = math.sqrt(d[1] ** 2 + s[1] ** 2)
        p = float(2 * stats.norm.sf(abs(diff / se))) if se > 0 else None
        if p is not None and (worst is None or p < worst[1]):
            worst = (f"{b} against {a}", p)
        split_rows.append(row_cells(f"{b} against {a}", [num(back(d[0])), num(back(s[0])), num(p), d[2]], ["sig4", "sig4", "p", "int"]))
    inc = _inconsistency(rows, treats, ref, model)
    split_rows += [
        row("The network as a whole", section=True),
        row("Disagreement between designs (Q)", num(inc["qBetween"]), fmt="sig4"),
        row("DF", inc["dfBetween"], fmt="int"),
        row("P value", num(inc["p"]), fmt="p"),
        row("Disagreement within designs (Q)", num(inc["qWithin"]), fmt="sig4"),
        row("DF", inc["dfWithin"], fmt="int"),
    ]

    # The picture of the network: a node per treatment, an edge per pair, thicker where more studies.
    counts = {}
    for r in rows:
        counts[tuple(sorted((r["t1"], r["t2"])))] = counts.get(tuple(sorted((r["t1"], r["t2"]))), 0) + 1
    node_n = {t: sum(1 for r in rows if t in (r["t1"], r["t2"])) for t in treats}
    network = {
        "kind": "network",
        "nodes": [{"name": t, "n": int(node_n[t])} for t in treats],
        "edges": [{"a": a, "b": b, "n": int(k)} for (a, b), k in sorted(counts.items())],
    }

    tabs = [
        {"title": "The network", "columns": ["", ""], "rows": head, "chart": network},
        {"title": f"Against {ref}", "columns": ["", what, f"{level * 100:g}% CI", "P value"], "rows": against,
         "chart": {"kind": "forest", "label": f"{what} against {ref}", "ref": 1 if ratio else 0, "log": ratio, "rows": forest_rows}},
        {"title": "Every pair", "columns": ["Each cell is the column against the row"] + treats, "rows": league_rows},
        {"title": "Ranking", "columns": ["", "Rank", "P-score"], "rows": rank_rows},
        {"title": "Direct against indirect", "columns": ["", "Direct", "Indirect", "P value", "Studies"], "rows": split_rows},
    ]
    best = ranked[0] if ranked else None
    return {"tabs": tabs, "values": {
        "treatments": treats, "reference": ref, "tau2": num(float(fit["tau2"])), "best": best,
        "pscore": {t: num(v) for t, v in ps.items()}, "inconsistencyP": num(inc["p"]),
        "worstPair": worst[0] if worst else None, "worstP": num(worst[1]) if worst else None,
        "table": {"title": "Ranking", "x": ranked, "y": [num(ps.get(t)) for t in ranked]},
    }}
