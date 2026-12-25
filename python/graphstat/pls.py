"""0.34: partial least squares, for many predictors that move together.

Spectra, panels and plate readouts give more columns than rows, and columns that rise and fall
together. Ordinary regression cannot cope: it either refuses or fits the noise. PLS builds a handful
of new directions through the predictors, each one chosen to line up with the outcome, and fits the
outcome on those. The number of directions is chosen by cross-validation, so the fit is judged on
rows it has not seen.
"""
import math

import numpy as np

from ._util import num, row, row_cells
from .mvmodels import _index, is_categorical, variables


def _scale(X):
    mu = X.mean(axis=0)
    sd = X.std(axis=0, ddof=1)
    sd[sd < 1e-12] = 1.0
    return (X - mu) / sd, mu, sd


def nipals(X, y, comps):
    """PLS1 by NIPALS. Returns the loadings, weights, scores and the regression weights per step."""
    E = X.copy()
    f = y.copy()
    n, p = X.shape
    W = np.zeros((p, comps))
    P = np.zeros((p, comps))
    T = np.zeros((n, comps))
    q = np.zeros(comps)
    for a in range(comps):
        w = E.T @ f
        nw = np.linalg.norm(w)
        if nw < 1e-12:
            W, P, T, q = W[:, :a], P[:, :a], T[:, :a], q[:a]
            break
        w = w / nw
        t = E @ w
        tt = float(t @ t)
        if tt < 1e-12:
            W, P, T, q = W[:, :a], P[:, :a], T[:, :a], q[:a]
            break
        pl = (E.T @ t) / tt
        qa = float(f @ t) / tt
        E = E - np.outer(t, pl)
        f = f - qa * t
        W[:, a], P[:, a], T[:, a], q[a] = w, pl, t, qa
    return W, P, T, q


def coefficients(W, P, q):
    """The regression weights on the scaled predictors, after every component kept."""
    if W.shape[1] == 0:
        return np.zeros(W.shape[0])
    R = W @ np.linalg.pinv(P.T @ W)
    return R @ q


def vip(W, T, q):
    """How much each predictor matters: above 1 is the usual mark of a predictor worth keeping."""
    p, a = W.shape
    if a == 0:
        return np.zeros(p)
    ss = np.array([q[j] ** 2 * float(T[:, j] @ T[:, j]) for j in range(a)])
    total = float(np.sum(ss))
    if total <= 0:
        return np.zeros(p)
    out = np.zeros(p)
    for i in range(p):
        out[i] = math.sqrt(p * float(np.sum(ss * (W[i, :] / np.maximum(np.linalg.norm(W, axis=0), 1e-12)) ** 2)) / total)
    return out


def _predict(Xs, W, P, q, comps):
    b = coefficients(W[:, :comps], P[:, :comps], q[:comps])
    return Xs @ b


def cross_validate(X, y, most, folds, seed):
    """Press and cross-validated R² (Q²) for every number of components up to the limit."""
    n = len(y)
    rng = np.random.default_rng(seed)
    order = rng.permutation(n)
    cuts = np.array_split(order, min(folds, n))
    press = np.zeros(most + 1)
    ss = float(np.sum((y - y.mean()) ** 2))
    for cut in cuts:
        train = np.setdiff1d(np.arange(n), cut)
        Xt, mu, sd = _scale(X[train])
        ym = float(y[train].mean())
        yt = y[train] - ym
        Xv = (X[cut] - mu) / sd
        W, P, T, q = nipals(Xt, yt, min(most, len(train) - 1, X.shape[1]))
        press[0] += float(np.sum((y[cut] - ym) ** 2))
        for a in range(1, W.shape[1] + 1):
            pred = ym + _predict(Xv, W, P, q, a)
            press[a] += float(np.sum((y[cut] - pred) ** 2))
        for a in range(W.shape[1] + 1, most + 1):
            press[a] = press[min(a - 1, W.shape[1])] if a > 1 else press[0]
    q2 = 1 - press / ss if ss > 0 else np.full(most + 1, float("nan"))
    rmse = np.sqrt(press / n)
    return rmse, q2


def run_pls(data, params):
    """PLS regression: a few directions through many predictors, chosen by cross-validation."""
    vars_, n_rows = variables(data)
    names = [v["name"] for v in vars_]
    yi = _index(vars_, params.get("outcome"), len(vars_) - 1)
    if is_categorical(vars_[yi]):
        raise ValueError(f"{names[yi]} holds text: PLS needs a number to predict.")
    chosen = [c for c in (params.get("predictors") or []) if c and c != names[yi]]
    xi = [j for j, v in enumerate(vars_) if j != yi and not is_categorical(v) and (not chosen or v["name"] in chosen)]
    if len(xi) < 2:
        raise ValueError("PLS needs at least two columns of numbers to predict from.")
    Xall = np.column_stack([np.asarray(vars_[j]["num"], float) for j in xi])
    yall = np.asarray(vars_[yi]["num"], float)
    full = ~np.any(np.isnan(Xall), axis=1)
    fit_rows = full & ~np.isnan(yall)
    X, y = Xall[fit_rows], yall[fit_rows]
    n, p = X.shape
    if n < 6:
        raise ValueError(f"This needs at least six rows with every predictor and the outcome filled in; {n} were found.")
    folds = max(2, min(int(params.get("folds", min(10, n))), n))
    most = int(params.get("mostComponents", 0)) or min(10, n - 2, p)
    most = max(1, min(most, n - 2, p))
    rmse, q2 = cross_validate(X, y, most, folds, int(params.get("seed", 6)))
    best = int(np.argmin(rmse))
    if params.get("oneSe", True) and best > 0:
        # The simplest model within one standard error of the best, so a flat curve does not buy components.
        se = float(np.std(rmse) / math.sqrt(max(1, most)))
        for a in range(1, best + 1):
            if rmse[a] <= rmse[best] + se:
                best = a
                break
    comps = max(1, int(params.get("components", 0)) or best)

    Xs, mu, sd = _scale(X)
    ym = float(y.mean())
    W, P, T, q = nipals(Xs, y - ym, min(comps, n - 1, p))
    comps = W.shape[1]
    b_scaled = coefficients(W, P, q)
    b = b_scaled / sd
    intercept = ym - float(np.sum(b * mu))
    pred = intercept + X @ b
    resid = y - pred
    ss_tot = float(np.sum((y - ym) ** 2))
    r2 = 1 - float(resid @ resid) / ss_tot if ss_tot > 0 else float("nan")
    v = vip(W, T, q)
    xvar = [float(100 * np.sum(T[:, a] ** 2) / np.sum(Xs ** 2)) for a in range(comps)]

    pick = [row_cells("No components (the average)", [num(float(rmse[0])), num(float(q2[0]))], ["sig4", "sig4"])]
    for a in range(1, most + 1):
        pick.append(row_cells(f"{a} component{'s' if a > 1 else ''}", [num(float(rmse[a])), num(float(q2[a])), "chosen" if a == comps else ""],
                              ["sig4", "sig4", "text"]))
    pick += [
        row("What was chosen", section=True),
        row("Components kept", comps, fmt="int"),
        row("Cross-validated R² (Q²)", num(float(q2[comps])), fmt="sig4"),
        row("R² on the rows it was fitted to", num(r2), fmt="sig4"),
        row("Folds", folds, fmt="int"),
        row("Reading it", "Q² is how well the model does on rows it has not seen, so it is the honest number. "
                          "R² always rises with more components; Q² does not, and where it turns down you are fitting noise.", fmt="text"),
    ]
    if q2[comps] <= 0:
        pick.append(row("Verdict", "Even the best model predicts no better than the plain average. These predictors do not carry the outcome.", fmt="text"))
    elif r2 - float(q2[comps]) > 0.3:
        pick.append(row("Watch out", "The fit is much better on its own rows than on fresh ones, which is the mark of a model that has learnt the noise. "
                                     "Use fewer components, or gather more rows.", fmt="text"))

    chart_pick = {"kind": "curves", "xLabel": "Components", "yLabel": "Error on rows it has not seen",
                  "curves": [{"title": "Cross-validated error", "x": [float(a) for a in range(most + 1)], "y": [float(v2) for v2 in rmse]}]}

    order = np.argsort(-v)
    model_rows = []
    for j in order:
        model_rows.append(row_cells(names[xi[j]], [num(float(b[j])), num(float(b_scaled[j])), num(float(v[j])),
                                                   "Yes" if v[j] >= 1 else ""], ["sig4", "sig4", "sig4", "text"]))
    model_rows += [
        row("The line", section=True),
        row("Where it starts (intercept)", num(intercept), fmt="sig4"),
        row("Predictors used", p, fmt="int"),
        row("Reading it", "The weight is in the units of each predictor; the scaled weight puts every predictor on the same footing, "
                          "so those can be compared with each other. Importance above 1 is the usual mark of a predictor worth keeping.", fmt="text"),
    ]
    for a in range(comps):
        model_rows.append(row_cells(f"Component {a + 1} holds this much of the predictors", [num(xvar[a])], ["pct"]))

    pred_rows = [
        row("How well it predicts", section=True),
        row("R²", num(r2), fmt="sig4"),
        row("Cross-validated R² (Q²)", num(float(q2[comps])), fmt="sig4"),
        row("Typical error", num(float(np.sqrt(np.mean(resid ** 2)))), fmt="sig4"),
        row("Largest miss", num(float(np.max(np.abs(resid)))), fmt="sig4"),
    ]
    waiting = full & np.isnan(yall)
    if np.any(waiting):
        pred_rows.append(row("Rows with no outcome yet", section=True))
        idx = np.where(waiting)[0]
        for i in idx[:20]:
            pred_rows.append(row_cells(f"Row {int(i) + 1}", [num(float(intercept + Xall[i] @ b))], ["sig4"]))
        if len(idx) > 20:
            pred_rows.append(row("…", f"{len(idx) - 20} more rows were predicted.", fmt="text"))

    lo, hi = float(min(y.min(), pred.min())), float(max(y.max(), pred.max()))
    chart_pred = {"kind": "curves", "xLabel": "Measured", "yLabel": "Predicted",
                  "curves": [{"title": "Perfect agreement", "x": [lo, hi], "y": [lo, hi]}],
                  "points": [{"title": "Rows", "x": [float(t) for t in y], "y": [float(t) for t in pred]}]}

    tabs = [
        {"title": "How many components?", "columns": ["Model", "Error on fresh rows", "Q²", ""], "rows": pick, "chart": chart_pick},
        {"title": "What matters", "columns": ["Predictor", "Weight", "Weight (scaled)", "Importance", "Worth keeping"], "rows": model_rows},
        {"title": "How well it predicts", "columns": ["", "Value"], "rows": pred_rows, "chart": chart_pred},
    ]
    if comps >= 2:
        score_rows = [row_cells(f"Row {i + 1}", [num(float(T[i, 0])), num(float(T[i, 1]))], ["sig4", "sig4"]) for i in range(min(n, 25))]
        score_rows.append(row("Reading it", "Rows close together here were alike across all the predictors at once. "
                                            "A row far from the rest is worth looking at before you trust the model.", fmt="text"))
        tabs.append({"title": "Map of the rows", "columns": ["", "Component 1", "Component 2"], "rows": score_rows,
                     "chart": {"kind": "clusterScatter", "x": [float(t) for t in T[:, 0]], "y": [float(t) for t in T[:, 1]],
                               "cluster": [0] * n, "xLabel": "Component 1", "yLabel": "Component 2"}})

    return {"tabs": tabs, "values": {"components": comps, "q2": num(float(q2[comps])), "r2": num(r2), "predictors": p, "rows": n}}
