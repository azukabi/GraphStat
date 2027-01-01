"""0.33: matched studies — conditional logistic regression.

In a matched case-control study each case is paired with one or more controls of the same age, sex
or clinic. Ordinary logistic regression would have to estimate one nuisance term per matched set and
is biased when the sets are small. The conditional likelihood removes those terms: within each set
it asks only which of its members were the cases, so what is matched on cancels out and the odds
ratio is estimated from the differences inside the sets. With 1:1 matching and one yes/no exposure
this gives exactly McNemar's odds ratio.
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, _index, default_positive, design, levels_of, variables


def _ci(lo, hi):
    return {"low": num(lo), "high": num(hi)}


def _log_denom(eta, k):
    """log of the sum over every subset of size k of exp(sum of its eta), by Gail's recursion."""
    n = len(eta)
    if k == 0:
        return 0.0
    neg = -np.inf
    f = np.full(k + 1, neg)
    f[0] = 0.0
    for j in range(n):
        for t in range(min(k, j + 1), 0, -1):
            f[t] = np.logaddexp(f[t], eta[j] + f[t - 1])
    return float(f[k])


def _nll(beta, sets):
    total = 0.0
    for X, yy in sets:
        eta = X @ beta
        total -= float(eta[yy == 1].sum() - _log_denom(eta, int(yy.sum())))
    return total


def _hessian(f, th, h=1e-4):
    m = len(th)
    H = np.zeros((m, m))
    eye = np.eye(m) * h
    for i in range(m):
        for j in range(i, m):
            v = (f(th + eye[i] + eye[j]) - f(th + eye[i] - eye[j]) - f(th - eye[i] + eye[j]) + f(th - eye[i] - eye[j])) / (4 * h * h)
            H[i, j] = H[j, i] = v
    return H


def run_clogit(data, params):
    """Conditional logistic regression for matched sets."""
    vars_, n = variables(data)
    si = _index(vars_, params.get("set"), 0)
    yi = _index(vars_, params.get("outcome"), 1 if len(vars_) > 1 else 0)
    if si == yi:
        raise ValueError("The matched set column and the case/control column must be different columns.")
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j not in (si, yi)]
    idx = [j for j in idx if j is not None and j not in (si, yi)]
    if not idx:
        raise ValueError("Choose at least one thing to compare between the cases and their controls.")
    level = float(params.get("ciLevel", 0.95))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    pct = f"{level * 100:g}%"

    X, names, ok, _terms = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    ycells = _cells(vars_[yi])
    lev = levels_of(vars_[yi])
    case_value = params.get("case") if params.get("case") in lev else default_positive(lev)
    y = np.array([1 if c == case_value else (0 if c is not None else -1) for c in ycells])
    scells = _cells(vars_[si])
    ok = ok & np.array([c is not None for c in scells]) & (y >= 0)

    groups = {}
    for i in range(n):
        if ok[i]:
            groups.setdefault(str(scells[i]), []).append(i)
    used, dropped_const, dropped_small, sizes = [], 0, 0, []
    for key, members in groups.items():
        yy = y[members]
        if len(members) < 2:
            dropped_small += 1
            continue
        if yy.sum() == 0 or yy.sum() == len(members):
            dropped_const += 1
            continue
        used.append((X[members], yy, key))
        sizes.append((int(yy.sum()), int(len(members) - yy.sum())))
    if not used:
        raise ValueError("No matched set holds both a case and a control. Check the set column and which value marks a case.")
    sets = [(Xg, yy) for Xg, yy, _ in used]
    k = X.shape[1]
    if sum(int(yy.sum()) for _, yy in sets) <= k:
        raise ValueError(f"There are only {sum(int(yy.sum()) for _, yy in sets)} cases in usable sets for {k} predictor term(s).")

    f = lambda b: _nll(b, sets)
    res = optimize.minimize(f, np.zeros(k), method="BFGS", options={"gtol": 1e-8, "maxiter": 5000})
    b = res.x
    H = _hessian(f, b)
    cov = np.linalg.pinv(H)
    se = np.sqrt(np.maximum(0.0, np.diag(cov)))

    rows = []
    for j, nm in enumerate(names):
        est, s = float(b[j]), float(se[j])
        zz = est / s if s > 0 else float("nan")
        p = float(2 * stats.norm.sf(abs(zz))) if np.isfinite(zz) else float("nan")
        rows.append(row_cells(nm, [num(math.exp(est)), _ci(math.exp(est - z * s), math.exp(est + z * s)), num(est), num(s), num(p), p_summary(num(p))],
                              ["sig4", "ci", "sig4", "sig4", "p", "text"]))

    ll = -f(b)
    ll0 = -f(np.zeros(k))
    lr = 2 * (ll - ll0)
    p_lr = float(stats.chi2.sf(lr, k))
    cases = sum(a for a, _ in sizes)
    controls = sum(c for _, c in sizes)
    pairs = all(a == 1 and c == 1 for a, c in sizes)
    one_to_m = all(a == 1 for a, _ in sizes)
    fit = [
        row("The model", section=True),
        row_cells("Matched sets used", [len(used)], ["int"]),
        row_cells("Cases", [cases], ["int"]),
        row_cells("Controls", [controls], ["int"]),
        row_cells(f"Likelihood ratio test (chi-square {lr:.4g}, df {k})", [num(p_lr)], ["p"]),
        row_cells("Log-likelihood", [num(ll)], ["sig4"]),
        row_cells("AIC", [num(2 * k - 2 * ll)], ["sig4"]),
        row("The matching", section=True),
        row("Design", "1 case to 1 control (matched pairs)" if pairs else ("1 case to several controls" if one_to_m else "Several cases and controls in a set"), fmt="text"),
        row_cells("Sets with no case or no control, left out", [dropped_const], ["int"]),
        row_cells("Sets with only one member, left out", [dropped_small], ["int"]),
    ]
    if dropped_const:
        fit.append(row("Why they are left out", "A set where everyone is a case, or everyone a control, says nothing about which member became a case, so the conditional likelihood ignores it. This is expected, not an error.", fmt="text"))
    if pairs and k == 1 and set(np.unique(np.concatenate([Xg[:, 0] for Xg, _ in sets]))) <= {0.0, 1.0}:
        fit.append(row("Same as McNemar", "With matched pairs and one yes/no exposure this odds ratio is the ratio of the discordant pairs, as McNemar's test uses.", fmt="text"))

    size_counts = {}
    for a, c in sizes:
        size_counts[f"{a} case{'s' if a > 1 else ''} to {c} control{'s' if c > 1 else ''}"] = size_counts.get(f"{a} case{'s' if a > 1 else ''} to {c} control{'s' if c > 1 else ''}", 0) + 1
    set_rows = [row_cells(kk, [v], ["int"]) for kk, v in sorted(size_counts.items())]

    return {
        "tabs": [
            {"title": "Odds ratios", "columns": ["", "Odds ratio", f"{pct} CI", "Estimate (log)", "Std. Error", "P value", "Summary"],
             "rows": [row("Within the matched sets", section=True)] + rows},
            {"title": "How it was fitted", "columns": ["", ""], "rows": fit},
            {"title": "The sets", "columns": ["Make-up of the set", "How many sets"], "rows": set_rows},
        ],
        "values": {"or": [num(math.exp(v)) for v in b], "names": names, "p": num(p_lr), "sets": len(used), "cases": cases, "controls": controls,
                   "dropped": dropped_const + dropped_small, "pairs": pairs},
    }
