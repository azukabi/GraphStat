"""0.34: subgroups nobody labelled.

Two ways of asking whether the rows fall into groups that were never recorded:

  Finite mixture   numeric measurements. Each group is a bell (or an ellipse in several
                   measurements at once), and every row gets the chance of belonging to each.
  Latent class     yes/no or multiple-choice answers. Each class answers the items with its own
                   probabilities, and every row gets the chance of belonging to each class.

Both are fitted by EM from several random starts, and the number of groups is chosen by BIC unless
you fix it. A fitted group is a description of the data, not proof that the groups are real: the
tables say how separate they are, so you can judge that yourself.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .mvmodels import _cells, is_categorical, levels_of, variables


def _numeric(data, params):
    vars_, n = variables(data)
    chosen = [c for c in (params.get("variables") or []) if c]
    cols, names = [], []
    for v in vars_:
        if is_categorical(v):
            continue
        if chosen and v["name"] not in chosen:
            continue
        cols.append(np.asarray(v["num"], float))
        names.append(v["name"])
    if not cols:
        raise ValueError("Choose at least one column of numbers.")
    X = np.column_stack(cols)
    keep = ~np.any(np.isnan(X), axis=1)
    X = X[keep]
    if len(X) < 20:
        raise ValueError(f"This needs at least twenty complete rows; {len(X)} were found.")
    return X, names, keep


def _init(X, k, rng):
    """k-means++ style starting centres, so a run does not begin with two centres on one lump."""
    n = len(X)
    idx = [int(rng.integers(0, n))]
    for _ in range(k - 1):
        d = np.min(np.sum((X[:, None, :] - X[idx][None, :, :]) ** 2, axis=2), axis=1)
        tot = float(np.sum(d))
        idx.append(int(rng.choice(n, p=d / tot)) if tot > 0 else int(rng.integers(0, n)))
    return X[idx].copy()


def _log_normal(X, mu, cov):
    d = X.shape[1]
    reg = cov + np.eye(d) * 1e-6 * max(1.0, float(np.trace(cov)) / d)
    sign, logdet = np.linalg.slogdet(reg)
    if sign <= 0:
        return np.full(len(X), -np.inf)
    diff = X - mu
    sol = np.linalg.solve(reg, diff.T).T
    return -0.5 * (d * math.log(2 * math.pi) + logdet + np.sum(diff * sol, axis=1))


def fit_mixture(X, k, rng, rounds=200):
    """EM for a mixture of k bells. Returns the weights, means, covariances and the log likelihood."""
    n, d = X.shape
    mu = _init(X, k, rng)
    cov = np.array([np.cov(X.T).reshape(d, d) + np.eye(d) * 1e-3 for _ in range(k)])
    w = np.full(k, 1.0 / k)
    last = -np.inf
    R = np.full((n, k), 1.0 / k)
    for _ in range(rounds):
        logp = np.column_stack([math.log(max(w[c], 1e-12)) + _log_normal(X, mu[c], cov[c]) for c in range(k)])
        top = np.max(logp, axis=1, keepdims=True)
        px = np.exp(logp - top)
        tot = np.sum(px, axis=1, keepdims=True)
        R = px / np.maximum(tot, 1e-300)
        ll = float(np.sum(top.ravel() + np.log(np.maximum(tot.ravel(), 1e-300))))
        nk = np.maximum(R.sum(axis=0), 1e-8)
        w = nk / n
        mu = (R.T @ X) / nk[:, None]
        for c in range(k):
            diff = X - mu[c]
            cov[c] = (diff * R[:, c : c + 1]).T @ diff / nk[c] + np.eye(d) * 1e-6
        if abs(ll - last) < 1e-7 * max(1.0, abs(ll)):
            last = ll
            break
        last = ll
    return w, mu, cov, last, R


def _entropy(R):
    """1 means every row belongs clearly to one group; 0 means the groups are indistinguishable."""
    n, k = R.shape
    if k < 2:
        return float("nan")
    e = -np.sum(R * np.log(np.maximum(R, 1e-12)))
    return float(1.0 - e / (n * math.log(k)))


def run_mixture(data, params):
    """Finite mixture: how many bells the numbers fall into, and which row belongs where."""
    X, names, keep = _numeric(data, params)
    n, d = X.shape
    fixed = params.get("groups")
    most = int(params.get("mostGroups", 5))
    starts = max(3, min(int(params.get("starts", 10)), 50))
    rng = np.random.default_rng(int(params.get("seed", 3)))
    tried = []
    best_by_k = {}
    ks = [int(fixed)] if fixed not in (None, "", 0) else list(range(1, max(2, min(most, 8)) + 1))
    for k in ks:
        best = None
        for _ in range(starts):
            try:
                out = fit_mixture(X, k, rng)
            except np.linalg.LinAlgError:
                continue
            if best is None or out[3] > best[3]:
                best = out
        if best is None:
            continue
        free = k - 1 + k * d + k * d * (d + 1) / 2
        bic = -2 * best[3] + free * math.log(n)
        aic = -2 * best[3] + 2 * free
        best_by_k[k] = (best, bic, aic, free)
        tried.append((k, best[3], bic, aic))
    if not best_by_k:
        raise ValueError("No mixture could be fitted to these numbers. Fewer groups or more rows would help.")
    k = min(best_by_k, key=lambda kk: best_by_k[kk][1])
    (w, mu, cov, ll, R), bic, aic, free = best_by_k[k]
    label = np.argmax(R, axis=1)
    order = np.argsort(mu[:, 0])
    rank = {int(c): i for i, c in enumerate(order)}

    pick_rows = [row_cells(f"{kk} group{'s' if kk > 1 else ''}", [num(l), num(b), num(a), "chosen" if kk == k else ""],
                           ["sig4", "sig4", "sig4", "text"]) for kk, l, b, a in tried]
    pick_rows += [
        row("What was chosen", section=True),
        row("Groups", k, fmt="int"),
        row("How clearly rows belong to one group", num(_entropy(R)), fmt="sig4"),
        row("Reading it", "BIC trades fit against the number of knobs turned. The row with the lowest BIC is the one taken. "
                          "A clarity near 1 means almost every row belongs plainly to one group; near 0 the groups overlap so much "
                          "that calling them groups is a stretch.", fmt="text"),
    ]
    if k == 1:
        pick_rows.append(row("Verdict", "One bell fits best: nothing here says the rows fall into subgroups.", fmt="text"))

    group_rows = []
    for c in order:
        group_rows.append(row(f"Group {rank[int(c)] + 1}", section=True))
        group_rows.append(row_cells("Share of the rows", [num(float(100 * w[c]))], ["pct"]))
        group_rows.append(row_cells("Rows assigned", [int(np.sum(label == c))], ["int"]))
        for j, nm in enumerate(names):
            group_rows.append(row_cells(nm, [num(float(mu[c, j])), num(float(math.sqrt(max(cov[c, j, j], 0))))], ["sig4", "sig4"]))
    if k > 1:
        sep = []
        for i in range(k):
            for j in range(i + 1, k):
                pooled = np.sqrt((np.diag(cov[i]) + np.diag(cov[j])) / 2)
                dist = float(np.sqrt(np.sum(((mu[i] - mu[j]) / np.maximum(pooled, 1e-12)) ** 2)))
                a, b = sorted((rank[i] + 1, rank[j] + 1))
                sep.append((a, b, dist))
        group_rows.append(row("How far apart the groups sit", section=True))
        for a, b, dd in sorted(sep):
            group_rows.append(row_cells(f"Group {a} and group {b}", [num(dd),
                                        "Well apart." if dd > 2 else "They overlap a good deal." if dd > 1 else "Barely separate."], ["sig4", "text"]))

    tabs = [
        {"title": "How many groups?", "columns": ["Model", "Log likelihood", "BIC", "AIC", ""], "rows": pick_rows},
        {"title": "The groups", "columns": ["", "Average", "SD"], "rows": group_rows},
    ]

    # Where each row went.
    member = [row("The first rows", section=True)]
    for i in range(min(n, 25)):
        member.append(row_cells(f"Row {i + 1}", [rank[int(label[i])] + 1, num(float(np.max(R[i])))], ["int", "sig4"]))
    if n > 25:
        member.append(row("…", f"{n - 25} more rows are in the chart and in the saved values.", fmt="text"))
    sure = float(np.mean(np.max(R, axis=1) > 0.9))
    member += [
        row("Altogether", section=True),
        row("Rows that clearly belong to one group", num(100 * sure), fmt="pct"),
        row("Reading it", "The number beside each row is how sure the fit is that the row belongs where it was put. "
                          "A row at 0.6 could easily belong to another group.", fmt="text"),
    ]
    chart = None
    if d >= 2:
        chart = {"kind": "clusterScatter", "x": [float(v) for v in X[:, 0]], "y": [float(v) for v in X[:, 1]],
                 "cluster": [rank[int(c)] for c in label], "xLabel": names[0], "yLabel": names[1]}
    else:
        lo, hi = float(np.min(X)), float(np.max(X))
        grid = np.linspace(lo - 0.1 * (hi - lo), hi + 0.1 * (hi - lo), 160)
        curves = []
        for c in order:
            sd = math.sqrt(max(cov[c, 0, 0], 1e-12))
            curves.append({"title": f"Group {rank[int(c)] + 1}", "x": [float(v) for v in grid],
                           "y": [float(w[c] * stats.norm.pdf(v, mu[c, 0], sd)) for v in grid]})
        curves.append({"title": "All together", "x": [float(v) for v in grid],
                       "y": [float(sum(w[c] * stats.norm.pdf(v, mu[c, 0], math.sqrt(max(cov[c, 0, 0], 1e-12))) for c in range(k))) for v in grid]})
        chart = {"kind": "curves", "xLabel": names[0], "yLabel": "How common", "curves": curves}
    tabs.append({"title": "Which row went where", "columns": ["", "Group", "How sure"], "rows": member, "chart": chart})

    return {"tabs": tabs, "values": {"groups": k, "clarity": num(_entropy(R)), "rows": n, "variables": d}}


def _answers(data, params):
    """The chosen text (or 0/1) columns as level indices, with their level names."""
    vars_, n = variables(data)
    chosen = [c for c in (params.get("variables") or []) if c]
    items, names, levels = [], [], []
    for v in vars_:
        if chosen and v["name"] not in chosen:
            continue
        if is_categorical(v):
            lev = levels_of(v)
            if len(lev) < 2 or len(lev) > 6:
                continue
            idx = [None if c in (None, "") else lev.index(c) for c in _cells(v)]
        else:
            vals = np.asarray(v["num"], float)
            uniq = sorted({float(x) for x in vals if not np.isnan(x)})
            if not (2 <= len(uniq) <= 6):
                continue
            lev = [f"{u:g}" for u in uniq]
            idx = [None if np.isnan(x) else uniq.index(float(x)) for x in vals]
        items.append(idx)
        names.append(v["name"])
        levels.append(lev)
    if len(items) < 3:
        raise ValueError("Latent classes need at least three questions, each with between two and six answers.")
    rows = [i for i in range(n) if all(it[i] is not None for it in items)]
    if len(rows) < 20:
        raise ValueError(f"This needs at least twenty rows that answered every question; {len(rows)} were found.")
    A = np.array([[items[j][i] for j in range(len(items))] for i in rows], int)
    return A, names, levels


def fit_classes(A, levels, k, rng, rounds=300):
    """EM for k latent classes over multiple-choice answers."""
    n, m = A.shape
    pi = rng.dirichlet(np.full(k, 5.0))
    p = [rng.dirichlet(np.full(len(levels[j]), 5.0), size=k) for j in range(m)]
    last = -np.inf
    R = np.full((n, k), 1.0 / k)
    for _ in range(rounds):
        logp = np.tile(np.log(np.maximum(pi, 1e-12)), (n, 1))
        for j in range(m):
            logp += np.log(np.maximum(p[j][:, A[:, j]].T, 1e-12))
        top = np.max(logp, axis=1, keepdims=True)
        px = np.exp(logp - top)
        tot = np.sum(px, axis=1, keepdims=True)
        R = px / np.maximum(tot, 1e-300)
        ll = float(np.sum(top.ravel() + np.log(np.maximum(tot.ravel(), 1e-300))))
        nk = np.maximum(R.sum(axis=0), 1e-8)
        pi = nk / n
        for j in range(m):
            counts = np.zeros((k, len(levels[j])))
            for l in range(len(levels[j])):
                counts[:, l] = R[A[:, j] == l].sum(axis=0)
            p[j] = (counts + 1e-6) / (counts.sum(axis=1, keepdims=True) + 1e-6 * counts.shape[1])
        if abs(ll - last) < 1e-8 * max(1.0, abs(ll)):
            last = ll
            break
        last = ll
    return pi, p, last, R


def run_latentclass(data, params):
    """Latent classes: groups of people who answer the questions the same way."""
    A, names, levels = _answers(data, params)
    n, m = A.shape
    rng = np.random.default_rng(int(params.get("seed", 4)))
    starts = max(3, min(int(params.get("starts", 12)), 50))
    fixed = params.get("groups")
    ks = [int(fixed)] if fixed not in (None, "", 0) else list(range(1, max(2, min(int(params.get("mostGroups", 4)), 6)) + 1))
    tried, best_by_k = [], {}
    for k in ks:
        best = None
        for _ in range(starts):
            out = fit_classes(A, levels, k, rng)
            if best is None or out[2] > best[2]:
                best = out
        free = (k - 1) + k * sum(len(l) - 1 for l in levels)
        bic = -2 * best[2] + free * math.log(n)
        best_by_k[k] = (best, bic, free)
        tried.append((k, best[2], bic))
    k = min(best_by_k, key=lambda kk: best_by_k[kk][1])
    (pi, p, ll, R), bic, free = best_by_k[k]
    order = np.argsort(-pi)
    rank = {int(c): i for i, c in enumerate(order)}
    label = np.argmax(R, axis=1)

    pick = [row_cells(f"{kk} class{'es' if kk > 1 else ''}", [num(l), num(b), "chosen" if kk == k else ""], ["sig4", "sig4", "text"]) for kk, l, b in tried]
    pick += [
        row("What was chosen", section=True),
        row("Classes", k, fmt="int"),
        row("How clearly rows belong to one class", num(_entropy(R)), fmt="sig4"),
        row("Rows", n, fmt="int"),
        row("Questions", m, fmt="int"),
    ]
    if k == 1:
        pick.append(row("Verdict", "One class fits best: the answers do not split the rows into kinds of respondent.", fmt="text"))

    shape = []
    for c in order:
        shape.append(row(f"Class {rank[int(c)] + 1} — {100 * pi[c]:.0f}% of the rows", section=True))
        for j, nm in enumerate(names):
            top_l = int(np.argmax(p[j][c]))
            shape.append(row_cells(nm, [levels[j][top_l], num(float(100 * p[j][c][top_l]))], ["text", "pct"]))
    shape.append(row("Reading it", "Each line is the answer that class gives most often, and how often. "
                                   "Two classes that answer everything the same way are not two classes.", fmt="text"))

    which = [row("The first rows", section=True)]
    for i in range(min(n, 25)):
        which.append(row_cells(f"Row {i + 1}", [rank[int(label[i])] + 1, num(float(np.max(R[i])))], ["int", "sig4"]))
    which += [
        row("Altogether", section=True),
        row("Rows that clearly belong to one class", num(100 * float(np.mean(np.max(R, axis=1) > 0.9))), fmt="pct"),
    ]
    sizes = [{"label": f"Class {rank[int(c)] + 1}", "value": float(100 * pi[c])} for c in order]
    return {"tabs": [
        {"title": "How many classes?", "columns": ["Model", "Log likelihood", "BIC", ""], "rows": pick},
        {"title": "What each class looks like", "columns": ["Question", "Usual answer", "How often"], "rows": shape,
         "chart": {"kind": "bars", "title": "Share of the rows in each class", "bars": sizes}},
        {"title": "Which row went where", "columns": ["", "Class", "How sure"], "rows": which},
    ], "values": {"classes": k, "clarity": num(_entropy(R)), "rows": n, "questions": m}}
