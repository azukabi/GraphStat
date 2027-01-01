"""0.31: item response theory — what each question in a test is worth.

A total score treats every question alike. Item response theory does not: it places the people and
the questions on one scale, so an easy question tells you little about a strong candidate and a hard
one tells you a great deal. Two models are fitted here, both to right/wrong answers:

  Rasch (one parameter)  every question separates people equally well; only difficulty differs.
  Two parameter          each question has its own difficulty and its own power to separate.

Both are fitted by marginal maximum likelihood over a grid of ability values (an EM loop), so
nobody's ability has to be guessed before the questions are scored.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .survey import _matrix


NODES = 41
SPAN = 4.0


def _grid():
    z = np.linspace(-SPAN, SPAN, NODES)
    w = stats.norm.pdf(z)
    return z, w / w.sum()


def _binary(X, names):
    """Answers as 1 for right and 0 for wrong, with the questions nobody or everybody got dropped."""
    vals = np.unique(X)
    if len(vals) > 2:
        # Anything above the lowest value counts as right, which is how a marked paper usually reads.
        top = vals.max()
        X = (X >= top).astype(float)
    else:
        X = (X == vals.max()).astype(float) if len(vals) == 2 else X
    p = X.mean(0)
    keep = (p > 0) & (p < 1)
    dropped = [names[j] for j in range(len(names)) if not keep[j]]
    if keep.sum() < 2:
        raise ValueError("At least two questions need a mix of right and wrong answers.")
    return X[:, keep], [names[j] for j in range(len(names)) if keep[j]], dropped


def _prob(theta, a, b):
    return 1.0 / (1.0 + np.exp(-np.clip(a * (theta - b), -35, 35)))


def _loglik(X, z, w, a, b):
    """Marginal log likelihood, and the posterior weight of each person at each ability node."""
    P = _prob(z[:, None], a[None, :], b[None, :])  # nodes x items
    P = np.clip(P, 1e-9, 1 - 1e-9)
    L = np.exp(X @ np.log(P).T + (1 - X) @ np.log(1 - P).T)  # people x nodes
    joint = L * w[None, :]
    marg = joint.sum(1)
    marg = np.where(marg <= 0, 1e-300, marg)
    return float(np.sum(np.log(marg))), joint / marg[:, None], P


def _item_ll(nk, rk, z, a, b):
    P = np.clip(_prob(z, a, b), 1e-9, 1 - 1e-9)
    return float(np.sum(rk * np.log(P) + (nk - rk) * np.log(1 - P)))


def _step_item(nk, rk, z, a, b, model):
    """One damped Newton step for a question, backtracking until it really is an improvement."""
    base = _item_ll(nk, rk, z, a, b)
    P = np.clip(_prob(z, a, b), 1e-9, 1 - 1e-9)
    resid = rk - nk * P
    W = nk * P * (1 - P)
    u = z - b
    if model == "rasch":
        g = a * resid.sum()           # gradient of -loglik
        h = a ** 2 * W.sum()
        if h <= 0:
            return a, b, base, 0.0
        da, db = 0.0, -g / h
    else:
        g = np.array([-(u * resid).sum(), a * resid.sum()])
        h11 = (W * u ** 2).sum()
        h12 = resid.sum() - a * (W * u).sum()
        h22 = a ** 2 * W.sum()
        H = np.array([[h11, h12], [h12, h22]])
        try:
            d = np.linalg.solve(H + 1e-6 * np.eye(2), g)
        except np.linalg.LinAlgError:
            return a, b, base, 0.0
        da, db = -float(d[0]), -float(d[1])
    size = max(abs(da), abs(db))
    if size > 1.0:                     # never leap across the scale in one go
        da, db = da / size, db / size
    t = 1.0
    for _ in range(12):
        na = float(np.clip(a + t * da, 0.05, 5.0)) if model != "rasch" else a
        nb = float(np.clip(b + t * db, -6.0, 6.0))
        got = _item_ll(nk, rk, z, na, nb)
        if got >= base - 1e-12:
            return na, nb, got, max(abs(na - a), abs(nb - b))
        t /= 2
    return a, b, base, 0.0


def _fit(X, model, rounds=300, tol=1e-6):
    """EM: expected right answers at each ability node, then a Newton step for every question."""
    z, w = _grid()
    n, k = X.shape
    p = np.clip(X.mean(0), 0.02, 0.98)
    b = -stats.norm.ppf(p)
    a = np.ones(k)
    last = -np.inf
    ll = -np.inf
    post = None
    for _ in range(rounds):
        ll, post, _ = _loglik(X, z, w, a, b)
        nk = post.sum(0)                 # people at each node
        rk = post.T @ X                  # right answers at each node, per item
        for j in range(k):
            for _step in range(40):
                a[j], b[j], _q, moved = _step_item(nk, rk[:, j], z, a[j], b[j], model)
                if moved < 1e-8:
                    break
        if abs(ll - last) < tol:
            break
        last = ll
    ll, post, _ = _loglik(X, z, w, a, b)
    return a, b, ll, post, z


def _ses(X, a, b, post, z, model):
    """Standard errors from the expected information at the fitted values."""
    nk = post.sum(0)
    out = []
    for j in range(len(b)):
        P = np.clip(_prob(z, a[j], b[j]), 1e-9, 1 - 1e-9)
        W = nk * P * (1 - P)
        if model == "rasch":
            info = a[j] ** 2 * W.sum()
            out.append((None, math.sqrt(1.0 / info) if info > 0 else None))
        else:
            u = z - b[j]
            H = np.array([[(W * u ** 2).sum(), -a[j] * (W * u).sum()], [-a[j] * (W * u).sum(), a[j] ** 2 * W.sum()]])
            try:
                C = np.linalg.inv(H)
                out.append((math.sqrt(max(C[0, 0], 0.0)), math.sqrt(max(C[1, 1], 0.0))))
            except np.linalg.LinAlgError:
                out.append((None, None))
    return out


def _abilities(post, z):
    """Each person's ability, as the mean of their posterior, with its spread."""
    eap = post @ z
    var = post @ (z ** 2) - eap ** 2
    return eap, np.sqrt(np.clip(var, 0, None))


def _fit_stats(X, a, b, eap):
    """Infit and outfit: whether the answers behave as the model says they should."""
    P = np.clip(_prob(eap[:, None], a[None, :], b[None, :]), 1e-6, 1 - 1e-6)
    W = P * (1 - P)
    Z2 = (X - P) ** 2 / W
    outfit = Z2.mean(0)
    infit = (Z2 * W).sum(0) / W.sum(0)
    return infit, outfit


def run_irt(data, params):
    """Fit a Rasch or two-parameter model to right/wrong answers."""
    X0, names, dropped_rows = _matrix(data, params)
    X, names, dropped_items = _binary(X0, names)
    model = params.get("model", "rasch")
    if model not in ("rasch", "twopl"):
        raise ValueError("The model is either rasch or twopl.")
    n, k = X.shape
    a, b, ll, post, z = _fit(X, model)
    ses = _ses(X, a, b, post, z, model)
    eap, sd = _abilities(post, z)
    infit, outfit = _fit_stats(X, a, b, eap)
    npar = k if model == "rasch" else 2 * k
    aic = -2 * ll + 2 * npar
    bic = -2 * ll + npar * math.log(max(n, 1))

    # The other model, for a straight comparison.
    other = "twopl" if model == "rasch" else "rasch"
    _a2, _b2, ll2, _post2, _ = _fit(X, other)
    ll_rasch = ll if model == "rasch" else ll2
    ll_2pl = ll2 if model == "rasch" else ll
    lr = max(0.0, 2 * (ll_2pl - ll_rasch))   # Rasch sits inside the two-parameter model
    dfl = k
    lrp = float(stats.chi2.sf(lr, dfl))

    order = np.argsort(b)
    item_rows = [row("Each question", section=True)]
    for j in order:
        cells = [num(b[j]), num(ses[j][1])]
        fmts = ["sig4", "sig4"]
        if model == "twopl":
            cells += [num(a[j]), num(ses[j][0])]
            fmts += ["sig4", "sig4"]
        cells += [num(X[:, j].mean() * 100), num(infit[j]), num(outfit[j])]
        fmts += ["sig4", "sig4", "sig4"]
        item_rows.append(row_cells(names[j], cells, fmts))
    item_cols = ["", "Difficulty", "SE"] + (["Discrimination", "SE"] if model == "twopl" else []) + ["% right", "Infit", "Outfit"]

    # The curves: the chance of a right answer against ability, one line per question.
    xs = np.linspace(-SPAN, SPAN, 81)
    curves = [{"title": names[j], "x": [float(v) for v in xs], "y": [float(v) for v in _prob(xs, a[j], b[j])]} for j in order]
    icc = {"kind": "curves", "xLabel": "Ability", "yLabel": "Chance of a right answer", "yRange": [0, 1], "curves": curves}

    # How much the test tells you, at each ability.
    info = np.zeros_like(xs)
    for j in range(k):
        P = _prob(xs, a[j], b[j])
        info += (a[j] ** 2) * P * (1 - P)
    se_curve = np.where(info > 0, 1 / np.sqrt(np.maximum(info, 1e-9)), np.nan)
    best = float(xs[int(np.argmax(info))])
    info_chart = {"kind": "curves", "xLabel": "Ability", "yLabel": "Information",
                  "curves": [{"title": "What the test tells you", "x": [float(v) for v in xs], "y": [float(v) for v in info]},
                             {"title": "Standard error of a measurement", "x": [float(v) for v in xs], "y": [num(v) for v in se_curve]}]}

    # Where the people sit against where the questions sit.
    edges = np.linspace(-SPAN, SPAN, 17)
    centers = (edges[:-1] + edges[1:]) / 2
    counts, _ = np.histogram(eap, bins=edges)
    item_counts, _ = np.histogram(b, bins=edges)
    map_chart = {"kind": "histogram", "xLabel": "Ability and difficulty, on one scale", "yLabel": "How many",
                 "centers": [float(v) for v in centers], "width": float(edges[1] - edges[0]),
                 "sets": [{"title": "People", "y": [int(v) for v in counts]}, {"title": "Questions", "y": [int(v) for v in item_counts]}]}

    rel = float(1 - np.mean(sd ** 2)) if n > 1 else None
    head = [
        row("The test", section=True),
        row("People", n, fmt="int"),
        row("Questions scored", k, fmt="int"),
        row("Model", "Rasch (one parameter)" if model == "rasch" else "Two parameter"),
        row("Log likelihood", num(ll), fmt="sig4"),
        row("AIC", num(aic), fmt="sig4"),
        row("BIC", num(bic), fmt="sig4"),
        row("Separation reliability", num(rel), fmt="sig4"),
        row("Ability measured best near", num(best), fmt="sig4"),
        row("The other model", section=True),
        row("Model", "Two parameter" if other == "twopl" else "Rasch (one parameter)"),
        row("Log likelihood", num(ll2), fmt="sig4"),
        row("Likelihood ratio", num(lr), fmt="sig4"),
        row("DF", dfl, fmt="int"),
        row("P value", num(lrp), fmt="p"),
    ]
    if dropped_items:
        head.append(row("Questions left out (everyone right or everyone wrong)", ", ".join(dropped_items)))
    if dropped_rows:
        head.append(row("People left out (an unanswered question)", dropped_rows, fmt="int"))

    who = np.argsort(-eap)
    person_rows = [row("Each person, strongest first", section=True)]
    for i in who[:200]:
        person_rows.append(row_cells(f"Row {int(i) + 1}", [int(X[i].sum()), num(eap[i]), num(sd[i])], ["int", "sig4", "sig4"]))
    if n > 200:
        person_rows.append(row("Only the first 200 are listed."))

    misfit = [names[j] for j in range(k) if infit[j] > 1.3 or outfit[j] > 1.3]
    tabs = [
        {"title": "The test", "columns": ["", ""], "rows": head, "chart": map_chart},
        {"title": "Each question", "columns": item_cols, "rows": item_rows, "chart": icc},
        {"title": "What the test tells you", "columns": ["", ""], "rows": [
            row("Read this", "The higher the information, the more exactly the test measures someone at that ability; the second line is the standard error that goes with it."),
            row("Measured best near", num(best), fmt="sig4"),
            row("Smallest standard error", num(float(np.nanmin(se_curve))), fmt="sig4"),
        ], "chart": info_chart},
        {"title": "Each person", "columns": ["", "Score", "Ability", "SE"], "rows": person_rows},
    ]
    return {"tabs": tabs, "values": {
        "model": model, "people": n, "items": k, "logLik": num(ll), "aic": num(aic), "bic": num(bic),
        "reliability": num(rel), "bestAt": num(best), "lrP": num(lrp), "other": other,
        "hardest": names[int(np.argmax(b))], "easiest": names[int(np.argmin(b))],
        "misfit": misfit, "droppedItems": dropped_items,
        "table": {"title": "Difficulty", "x": [names[j] for j in order], "y": [num(b[j]) for j in order]},
    }}
