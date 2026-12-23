"""0.30: choosing predictors when there are many — lasso, ridge and elastic net.

Ordinary regression with twenty predictors and forty rows fits the noise. A penalty on the size of
the coefficients holds them back, and the lasso holds the useless ones all the way to zero, so the
fit also says which columns matter. The strength of the penalty is chosen by cross-validation, and
both the strongest fit and the simplest fit within one standard error of it are reported.
"""
import math

import numpy as np

from ._util import num, row, row_cells
from .modelcheck import _dummies
from .trees import _columns, _design, _folds, _task_of


def _standardize(X):
    mu = X.mean(0)
    sd = X.std(0)
    sd[sd <= 1e-12] = 1.0
    return (X - mu) / sd, mu, sd


def _soft(z, g):
    return np.sign(z) * max(abs(z) - g, 0.0)


def _enet_gaussian(X, y, lam, alpha, w=None, b0=None, rounds=400, tol=1e-7):
    """Coordinate descent on standardised X with weights w: returns (intercept, coefficients)."""
    n, p = X.shape
    w = np.ones(n) if w is None else w
    sw = w.sum()
    b = np.zeros(p) if b0 is None else b0.copy()
    xx = (X * X * w[:, None]).sum(0) / sw
    a0 = float((w * y).sum() / sw)
    r = y - a0 - X @ b
    for _ in range(rounds):
        most = 0.0
        for j in range(p):
            if xx[j] <= 0:
                continue
            rho = float((w * X[:, j] * r).sum() / sw) + xx[j] * b[j]
            new = _soft(rho, lam * alpha) / (xx[j] + lam * (1 - alpha))
            d = new - b[j]
            if d != 0.0:
                r -= X[:, j] * d
                b[j] = new
                most = max(most, abs(d))
        shift = float((w * r).sum() / sw)
        a0 += shift
        r -= shift
        if most < tol:
            break
    return a0, b


def _enet_binomial(X, y, lam, alpha, rounds=40, tol=1e-6):
    """The same penalty for a yes-or-no outcome: reweighted least squares around the current fit."""
    n, p = X.shape
    a0 = math.log(max(1e-6, min(1 - 1e-6, y.mean())) / (1 - max(1e-6, min(1 - 1e-6, y.mean()))))
    b = np.zeros(p)
    for _ in range(rounds):
        eta = a0 + X @ b
        pr = 1 / (1 + np.exp(-np.clip(eta, -30, 30)))
        w = np.clip(pr * (1 - pr), 1e-5, None)
        z = eta + (y - pr) / w
        a_new, b_new = _enet_gaussian(X, z, lam, alpha, w=w, b0=b, rounds=60)
        step = max(abs(a_new - a0), float(np.max(np.abs(b_new - b))) if p else 0.0)
        a0, b = a_new, b_new
        if step < tol:
            break
    return a0, b


def _lambda_max(X, y, alpha, task):
    r = y - y.mean() if task == "regress" else y - y.mean()
    g = np.abs(X.T @ r) / max(1, len(y))
    return float(np.max(g)) / max(alpha, 1e-3) if len(g) else 1.0


def _path(X, y, alpha, task, steps=40, ratio=0.001):
    hi = _lambda_max(X, y, alpha, task)
    if not np.isfinite(hi) or hi <= 0:
        hi = 1.0
    lams = np.exp(np.linspace(math.log(hi), math.log(hi * ratio), steps))
    out = []
    for lam in lams:
        a0, b = _enet_binomial(X, y, lam, alpha) if task == "class" else _enet_gaussian(X, y, lam, alpha)
        out.append((float(lam), float(a0), b))
    return out


def _loss(task, y, eta):
    if task == "class":
        p = 1 / (1 + np.exp(-np.clip(eta, -30, 30)))
        p = np.clip(p, 1e-9, 1 - 1e-9)
        return float(-2 * np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))
    return float(np.mean((y - eta) ** 2))


def _cv(X, y, lams, alpha, task, folds, seed):
    rng = np.random.default_rng(seed)
    parts = _folds(len(y), folds, rng)
    errs = np.zeros((len(parts), len(lams)))
    for f, idx in enumerate(parts):
        keep = np.setdiff1d(np.arange(len(y)), idx)
        if len(keep) < 3 or not len(idx):
            errs[f] = np.nan
            continue
        Xtr, mu, sd = _standardize(X[keep])
        Xte = (X[idx] - mu) / sd
        for i, lam in enumerate(lams):
            a0, b = _enet_binomial(Xtr, y[keep], lam, alpha) if task == "class" else _enet_gaussian(Xtr, y[keep], lam, alpha)
            errs[f, i] = _loss(task, y[idx], a0 + Xte @ b)
    mean = np.nanmean(errs, 0)
    se = np.nanstd(errs, 0, ddof=1) / math.sqrt(max(1, errs.shape[0]))
    return mean, se


def run_penalized(data, params):
    outcome, preds, n = _columns(data, params)
    task = _task_of(outcome, params)
    if task == "class" and len({t for t in (outcome["text"] or []) if t}) > 2 and not np.isfinite(outcome["num"]).any():
        raise ValueError("This fit takes a measured outcome or a yes-or-no outcome, not one with three or more categories.")
    X0, y, known, _unknown, names, kinds, levels, classes = _design(outcome, preds, n, task)
    X, names = _dummies(X0, kinds, levels, names)
    X = X[known]
    y = y[known].astype(float)
    if len(y) < 8:
        raise ValueError("At least eight complete rows are needed.")
    if X.shape[1] < 2:
        raise ValueError("Pick two or more predictor columns; with one there is nothing to choose between.")

    alpha = float(params.get("alpha", 1.0))  # 1 = lasso, 0 = ridge, between = elastic net
    alpha = min(1.0, max(0.0, alpha))
    folds = max(3, min(int(params.get("folds", 10)), len(y)))
    seed = int(params.get("seed", 1))
    steps = max(10, min(int(params.get("steps", 40)), 80))

    Xs, mu, sd = _standardize(X)
    path = _path(Xs, y, alpha if alpha > 0 else 0.001, task, steps=steps)
    lams = [p[0] for p in path]
    mean, se = _cv(X, y, lams, alpha if alpha > 0 else 0.001, task, folds, seed)
    best = int(np.nanargmin(mean))
    cutoff = mean[best] + se[best]
    simple = int(np.min([i for i in range(len(lams)) if mean[i] <= cutoff])) if np.isfinite(cutoff) else best
    pick = simple if params.get("choose", "oneSe") == "oneSe" else best
    lam = lams[pick]
    a0, b = path[pick][1], path[pick][2]

    # Back onto the scale of the columns themselves.
    coefs = b / sd
    intercept = a0 - float(np.sum(coefs * mu))
    kept = [(names[j], float(coefs[j]), float(b[j])) for j in range(len(names)) if abs(b[j]) > 1e-10]
    kept.sort(key=lambda t: -abs(t[2]))
    dropped = [names[j] for j in range(len(names)) if abs(b[j]) <= 1e-10]

    eta = intercept + X @ coefs
    if task == "class":
        fit_word = "Deviance"
        fit_in = _loss("class", y, eta)
        null = _loss("class", y, np.full(len(y), math.log(max(1e-6, y.mean()) / max(1e-6, 1 - y.mean()))))
        explained = 1 - fit_in / null if null > 0 else float("nan")
    else:
        fit_word = "Mean squared error"
        fit_in = _loss("regress", y, eta)
        explained = 1 - fit_in / float(np.var(y)) if np.var(y) > 0 else float("nan")

    kind = "Lasso" if alpha >= 0.999 else "Ridge" if alpha <= 0.001 else f"Elastic net (alpha = {alpha:g})"
    summary = [
        row("What the penalty chose", section=True),
        row("Penalty", kind, fmt="text"),
        row("Strength used (lambda)", num(lam), fmt="sig4"),
        row("Chosen by", "the simplest fit within one standard error" if pick == simple else "the smallest cross-validated error", fmt="text"),
        row("Strength with the smallest error", num(lams[best]), fmt="sig4"),
        row("Predictors offered", len(names), fmt="int"),
        row("Predictors kept", len(kept), fmt="int"),
        row("How it fits", section=True),
        row(f"{fit_word} on the rows it saw", num(fit_in), fmt="sig4"),
        row(f"{fit_word} in cross-validation", num(float(mean[pick])), fmt="sig4"),
        row("Share of the spread explained" if task == "regress" else "Share of the deviance explained", num(explained * 100) if math.isfinite(explained) else None, fmt="sig3"),
        row("Rows used", len(y), fmt="int"),
        row("Folds", folds, fmt="int"),
    ]
    if task == "class":
        summary.append(row("Outcome counted as yes", str(classes[1]) if classes else "1", fmt="text"))

    coef_rows = [row_cells(nm, [num(c), num(bs)], ["sig4", "sig4"]) for nm, c, bs in kept]
    coef_rows.append(row("Intercept", num(intercept), fmt="sig4"))
    if dropped:
        coef_rows.append(row("Dropped (coefficient held at zero)", ", ".join(dropped), fmt="text"))

    logl = [math.log10(v) for v in lams]
    curves = []
    for j in range(len(names)):
        ys = [float(p[2][j]) for p in path]
        if max(abs(v) for v in ys) > 1e-10:
            curves.append({"title": names[j], "x": logl, "y": ys})
    cv_tab = {
        "title": "Choosing the strength",
        "columns": ["log10(lambda)", "Cross-validated error", "SE", "Predictors kept"],
        "rows": [
            row_cells(f"{logl[i]:.3f}", [num(float(mean[i])), num(float(se[i])), int(np.sum(np.abs(path[i][2]) > 1e-10))], ["sig4", "sig4", "int"])
            for i in range(len(lams))
        ],
        "chart": {"kind": "curves", "xLabel": "log10(penalty)", "yLabel": f"{fit_word} out of sample",
                  "curves": [{"title": "Cross-validated error", "x": logl, "y": [float(v) for v in mean]}]},
    }
    tabs = [
        {"title": "What it chose", "columns": ["", ""], "rows": summary},
        {"title": "Coefficients", "columns": ["Predictor", "Per unit of the column", "Standardised"], "rows": coef_rows},
        cv_tab,
    ]
    if curves:
        tabs.append({
            "title": "The path",
            "columns": ["Predictor", "At this strength"],
            "rows": [row_cells(c["title"], [num(c["y"][pick])], ["sig4"]) for c in curves],
            "chart": {"kind": "curves", "xLabel": "log10(penalty)", "yLabel": "Standardised coefficient", "curves": curves},
        })
    return {
        "tabs": tabs,
        "values": {
            "lambda": num(lam), "alpha": alpha, "kept": len(kept), "offered": len(names),
            "explained": num(explained), "cvError": num(float(mean[pick])), "task": task,
            "keptNames": [k[0] for k in kept],
            "table": {"columns": ["Predictor", "Coefficient"], "rows": [[nm, c] for nm, c, _ in kept]},
        },
    }
