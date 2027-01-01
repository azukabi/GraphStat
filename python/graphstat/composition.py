"""0.35: parts of a whole, handled as parts of a whole.

Percentages that add to 100 are not ordinary numbers. One part cannot rise without another falling, so
the parts are negatively correlated whatever the biology says, every test on a raw percentage is
answering a question about the rest of the table as well, and a difference of five points means one
thing at 5% and another at 50%.

The way out is to work with ratios between parts, through log-ratios:

  clr       each part against the geometric mean of all of them, which keeps every part in view
  variation the variance of log(a / b) for every pair, which says which parts move together
  distance  the Aitchison distance between two samples, which no change of units can disturb

Groups are compared on those ratios, not on the percentages, and the average make-up is the geometric
centre of each group, closed back to 100%.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .diversity import _counts, pcoa, permanova


def replace_zeros(X, frac=0.65):
    """A zero in a composition is 'below what could be seen', not nothing: it is replaced by a small share."""
    X = np.asarray(X, float).copy()
    n, p = X.shape
    replaced = 0
    for i in range(n):
        row_i = X[i]
        total = row_i.sum()
        if total <= 0:
            continue
        zeros = row_i == 0
        if not zeros.any():
            continue
        smallest = row_i[row_i > 0].min()
        delta = frac * smallest
        row_i[zeros] = delta
        over = delta * zeros.sum()
        row_i[~zeros] = row_i[~zeros] * (1 - over / total)
        X[i] = row_i
        replaced += int(zeros.sum())
    return X, replaced


def close(X, total=1.0):
    s = X.sum(axis=1, keepdims=True)
    return np.where(s > 0, X / np.where(s == 0, 1, s), 0.0) * total


def clr(X):
    """Each part against the geometric mean of its own row."""
    L = np.log(X)
    return L - L.mean(axis=1, keepdims=True)


def geometric_centre(X):
    """The compositional average: the geometric mean of each part, closed back to a whole."""
    g = np.exp(np.mean(np.log(X), axis=0))
    return g / g.sum()


def variation_matrix(X):
    """var(log(a / b)) for every pair: 0 means the two parts keep a fixed ratio."""
    L = np.log(X)
    p = L.shape[1]
    T = np.zeros((p, p))
    for i in range(p):
        for j in range(p):
            if i != j:
                T[i, j] = float(np.var(L[:, i] - L[:, j], ddof=1))
    return T


def aitchison(X):
    """The distance between samples, measured on the log-ratio scale."""
    Z = clr(X)
    n = len(Z)
    D = np.zeros((n, n))
    for i in range(n):
        for j in range(i):
            d = float(np.sqrt(np.sum((Z[i] - Z[j]) ** 2)))
            D[i, j] = D[j, i] = d
    return D


def total_variance(X):
    return float(np.sum(np.var(clr(X), axis=0, ddof=1)))


def run_composition(data, params):
    """Parts of a whole: the average make-up, which parts move together, and whether groups differ."""
    X, names, samples, groups = _counts(data, params)
    if X.shape[1] < 3:
        raise ValueError("Parts of a whole need at least three parts; with two, one is simply 100% minus the other.")
    if X.shape[0] < 4:
        raise ValueError(f"This needs at least four samples (rows); {X.shape[0]} were found.")
    Xz, replaced = replace_zeros(X, float(params.get("zeroFraction", 0.65) or 0.65))
    P = close(Xz)
    reps = max(199, min(int(params.get("reps", 999)), 9999))

    centre = geometric_centre(P)
    arith = P.mean(axis=0)
    make = [row("The average make-up", section=True)]
    for j, nm in enumerate(names):
        make.append(row_cells(nm, [num(100 * float(centre[j])), num(100 * float(arith[j])), num(100 * float(np.min(P[:, j]))), num(100 * float(np.max(P[:, j])))],
                              ["pct", "pct", "pct", "pct"]))
    make += [
        row("What it means", section=True),
        row("Samples", int(P.shape[0]), fmt="int"),
        row("Parts", int(P.shape[1]), fmt="int"),
        row("Zeros replaced", replaced, fmt="int"),
        row("Total variance of the composition", num(total_variance(P)), fmt="sig4"),
        row("Reading it", "The geometric centre is the average of a composition; the plain average of each column is not, because the "
                          "columns are tied together. The two differ most where some samples are dominated by one part.", fmt="text"),
    ]
    if replaced:
        make.insert(1, row("Careful", f"{replaced} zero(s) were replaced by a small share, because the log of zero does not exist. "
                                       "A part that is often zero should be merged with another or reported on its own.", fmt="text"))
    tabs = [{"title": "The average make-up", "columns": ["Part", "Geometric centre", "Plain average", "Smallest", "Largest"], "rows": make}]

    # Which parts move together.
    T = variation_matrix(P)
    pairs = []
    p = len(names)
    for i in range(p):
        for j in range(i):
            pairs.append((float(T[i, j]), names[i], names[j]))
    pairs.sort()
    var_rows = [row("Parts that keep their ratio", section=True)]
    for v, a, b in pairs[:6]:
        var_rows.append(row_cells(f"{a} and {b}", [num(v), "they keep almost the same ratio throughout" if v < 0.1 else "their ratio moves a little" if v < 0.5 else "their ratio moves freely"], ["sig4", "text"]))
    var_rows.append(row("Parts whose ratio moves most", section=True))
    for v, a, b in list(reversed(pairs))[:4]:
        var_rows.append(row_cells(f"{a} and {b}", [num(v), "their ratio moves freely"], ["sig4", "text"]))
    var_rows += [
        row("What it means", section=True),
        row("Reading it", "This is the variance of log(one part / the other). Near zero means the two parts rise and fall together and "
                          "could be treated as one. It needs no reference to the other parts, which is what makes it trustworthy here.", fmt="text"),
    ]
    heat = {"kind": "matrixHeat", "title": "Variance of each log-ratio", "xLabel": "Part", "yLabel": "Part",
            "xTicks": list(names), "yTicks": list(names), "values": [[float(T[i][j]) for j in range(p)] for i in range(p)]}
    tabs.append({"title": "Which parts move together", "columns": ["Pair", "Variance of the log-ratio", "What it looks like"], "rows": var_rows, "chart": heat})

    # A map of the samples, from the clr.
    Z = clr(P)
    D = aitchison(P)
    coords, share = pcoa(D)
    lev = sorted({g for g in groups if g}) if groups else []
    scatter = {"kind": "clusterScatter", "x": [float(c[0]) for c in coords], "y": [float(c[1]) if len(c) > 1 else 0.0 for c in coords],
               "cluster": [lev.index(g) if groups and g in lev else 0 for g in (groups or ["" for _ in samples])],
               "xLabel": f"First axis ({100 * float(share[0]):.0f}% of the spread)" if len(share) else "First axis",
               "yLabel": f"Second axis ({100 * float(share[1]):.0f}%)" if len(share) > 1 else "Second axis",
               "names": list(samples)}
    map_rows = [row("The map", section=True),
                row("Spread held by the first axis", num(100 * float(share[0])) if len(share) else num(float("nan")), fmt="pct"),
                row("Spread held by the first two", num(100 * float(np.sum(share[:2]))) if len(share) > 1 else num(float("nan")), fmt="pct"),
                row("Biggest distance between two samples", num(float(np.max(D))), fmt="sig4")]
    # Which parts pull each way on the first axis.
    if Z.shape[0] > 2:
        first = coords[:, 0]
        loads = [(float(np.corrcoef(Z[:, j], first)[0, 1]), names[j]) for j in range(p)]
        loads.sort()
        map_rows.append(row("Parts that pull one way", ", ".join(f"{nm} ({r:+.2f})" for r, nm in loads[:3]), fmt="text"))
        map_rows.append(row("And the other", ", ".join(f"{nm} ({r:+.2f})" for r, nm in list(reversed(loads))[:3]), fmt="text"))
    map_rows += [
        row("What it means", section=True),
        row("Reading it", "The map is built from the Aitchison distance, so two samples sit together when the ratios between their parts "
                          "match, whatever their totals were.", fmt="text"),
    ]
    tabs.append({"title": "Map of the samples", "columns": ["", "Value"], "rows": map_rows, "chart": scatter})

    # Groups.
    if lev and len(lev) >= 2:
        f_stat, p_perm, r2 = permanova(D, groups, reps=reps, seed=int(params.get("seed", 11)))
        g_rows = [
            row("Do the groups differ?", section=True),
            row_cells("PERMANOVA on the Aitchison distance", [num(f_stat), num(p_perm), num(r2)], ["sig4", "p", "sig4"]),
            row("P value summary", p_summary(num(p_perm)), fmt="text"),
            row("Verdict", "The groups differ in make-up." if p_perm < 0.05 else "Nothing here says the groups differ in make-up.", fmt="text"),
            row("Which parts carry the difference", section=True),
        ]
        centres_by_group = {}
        for g in lev:
            idx = [i for i in range(len(groups)) if groups[i] == g]
            centres_by_group[g] = geometric_centre(P[idx]) if len(idx) >= 2 else np.full(p, float("nan"))
        ps = []
        for j, nm in enumerate(names):
            samples_by = [Z[[i for i in range(len(groups)) if groups[i] == g], j] for g in lev]
            if all(len(s) >= 2 for s in samples_by):
                if len(lev) == 2:
                    st = stats.ttest_ind(samples_by[0], samples_by[1], equal_var=False)
                else:
                    st = stats.f_oneway(*samples_by)
                ps.append((float(st.pvalue), nm, j, [float(np.mean(s)) for s in samples_by]))
        order = np.argsort([x[0] for x in ps]) if ps else []
        m = len(ps)
        q_at = {}
        prev = 1.0
        for rank, idx in enumerate(reversed(list(order))):
            pv = ps[idx][0]
            q = min(prev, pv * m / (m - rank))
            q_at[idx] = q
            prev = q
        for idx in order:
            pv, nm, j, _mns = ps[idx]
            g_rows.append(row_cells(nm, [num(pv), num(q_at.get(idx, float("nan"))),
                                         ", ".join(f"{g} {100 * float(centres_by_group[g][j]):.1f}%" for g in lev)],
                                    ["p", "p", "text"]))
        g_rows += [
            row("What it means", section=True),
            row("Reading it", "Each part is compared on its log-ratio against the geometric mean of the sample, not on its raw percentage, "
                              "so a part can be flagged without dragging every other part along with it. The q value is the P value after "
                              "allowing for how many parts were tested.", fmt="text"),
        ]
        tabs.append({"title": "Do the groups differ?", "columns": ["", "P value", "q value", "Share of the whole, by group"], "rows": g_rows})

    # Why the raw percentages mislead.
    raw_corr = np.corrcoef(P.T)
    clr_corr = np.corrcoef(Z.T)
    worst = None
    for i in range(p):
        for j in range(i):
            if worst is None or raw_corr[i, j] < worst[0]:
                worst = (float(raw_corr[i, j]), float(clr_corr[i, j]), names[i], names[j])
    trap = [
        row("Why the raw percentages mislead", section=True),
        row("Average correlation between the raw parts", num(float((np.sum(raw_corr) - p) / (p * (p - 1)))), fmt="sig4"),
        row("What it would be if the parts were free", num(0.0), fmt="sig4"),
        row("The most negative pair, as raw percentages", f"{worst[2]} and {worst[3]}: r = {worst[0]:+.2f}" if worst else "", fmt="text"),
        row("The same pair, as log-ratios", f"r = {worst[1]:+.2f}" if worst else "", fmt="text"),
        row("What it means", section=True),
        row("Verdict", "The negative correlation between the raw parts is largely arithmetic: the parts must add to a whole." if worst and worst[0] < -0.2 and worst[1] > worst[0] + 0.15
            else "Here the raw parts happen not to be badly misled, but the log-ratios are still the safer ground.", fmt="text"),
        row("Reading it", "Because the parts add to a constant, their correlations must average out negative whatever the data say. "
                          "That is why a t test on a raw percentage, or a correlation between two of them, answers a question about the "
                          "whole table rather than about the two parts.", fmt="text"),
    ]
    tabs.append({"title": "Why the raw percentages mislead", "columns": ["", "Value"], "rows": trap})

    return {"tabs": tabs, "values": {"parts": int(p), "samples": int(P.shape[0]), "totalVariance": num(total_variance(P)),
                                     "zerosReplaced": replaced,
                                     "groupP": num(p_perm) if lev and len(lev) >= 2 else num(float("nan"))}}
