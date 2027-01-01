"""0.34: a dose-response that only goes one way, and the lowest dose that does anything.

Toxicology and screening ask two questions of the same table: does the response move steadily with
the dose, and which is the first dose where it has moved. Both are answered without assuming a
curve, only that the effect never turns back on itself:

  Jonckheere-Terpstra   is there a trend across the doses, in the order you gave them?
  Isotonic means        the averages pushed into order by pool-adjacent-violators, so a dip caused
                        by noise is smoothed away rather than taken seriously.
  Williams, step down   compare the highest dose with the control, then the next one down, and stop
                        at the first dose that does nothing. The one above it is the lowest dose
                        with an effect; the one below is the highest dose without one.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"value": "Response", "dose": "Dose"}


def pava(means, weights, increasing=True):
    """Pool adjacent violators: the closest run of averages that never goes the wrong way."""
    y = [float(v) for v in means]
    w = [float(v) for v in weights]
    if not increasing:
        y = [-v for v in y]
    blocks = [[y[i], w[i], 1] for i in range(len(y))]
    i = 0
    while i < len(blocks) - 1:
        if blocks[i][0] > blocks[i + 1][0] + 1e-15:
            a, b = blocks[i], blocks[i + 1]
            total = a[1] + b[1]
            merged = [(a[0] * a[1] + b[0] * b[1]) / total, total, a[2] + b[2]]
            blocks[i : i + 2] = [merged]
            i = max(i - 1, 0)
        else:
            i += 1
    out = []
    for value, _weight, count in blocks:
        out.extend([value] * count)
    return [-v for v in out] if not increasing else out


def jonckheere(groups):
    """The trend statistic: how often a value from a later group beats one from an earlier group."""
    k = len(groups)
    jt = 0.0
    for i in range(k):
        for j in range(i + 1, k):
            a = np.asarray(groups[i], float)
            b = np.asarray(groups[j], float)
            jt += float(np.sum(b[:, None] > a[None, :])) + 0.5 * float(np.sum(b[:, None] == a[None, :]))
    n = sum(len(g) for g in groups)
    ns = [len(g) for g in groups]
    mean = (n * n - sum(x * x for x in ns)) / 4
    allv = np.concatenate([np.asarray(g, float) for g in groups])
    _, counts = np.unique(allv, return_counts=True)
    ties = float(np.sum(counts * (counts - 1) * (2 * counts + 5)))
    var = (n * (n - 1) * (2 * n + 5) - sum(x * (x - 1) * (2 * x + 5) for x in ns) - ties) / 72
    z = (jt - mean) / math.sqrt(var) if var > 0 else float("nan")
    return float(jt), float(z)


def williams_stats(groups, increasing):
    """Williams' statistic for every dose against the control, using the isotonic averages."""
    k = len(groups)
    ns = np.array([len(g) for g in groups], float)
    means = np.array([float(np.mean(g)) for g in groups])
    df = sum(len(g) - 1 for g in groups)
    ss = sum(float(np.sum((np.asarray(g, float) - np.mean(g)) ** 2)) for g in groups)
    s2 = ss / df if df > 0 else float("nan")
    iso = np.array(pava(means[1:], ns[1:], increasing)) if k > 1 else np.array([])
    out = []
    for i in range(1, k):
        se = math.sqrt(s2 * (1 / ns[i] + 1 / ns[0])) if s2 > 0 else float("nan")
        t = (iso[i - 1] - means[0]) / se if se and np.isfinite(se) and se > 0 else float("nan")
        out.append(t if increasing else -t)
    return np.array(out), means, iso, s2, df


def run_trend(data, params):
    """Is the response moving with the dose, and which is the lowest dose that does anything?"""
    found, n_rows, _ = read_columns(data, params, ROLES, required=["value", "dose"])
    reps = max(199, min(int(params.get("reps", 1999)), 9999))
    alpha = float(params.get("alpha", 0.05))
    want = str(params.get("direction", "auto"))

    buckets = {}
    order = []
    numeric = True
    for i in range(n_rows):
        y = num_at(found, "value", i)
        if y is None:
            continue
        d_num = num_at(found, "dose", i)
        d_text = text_at(found, "dose", i)
        key = d_num if d_num is not None else d_text
        if d_num is None:
            numeric = False
        if key in (None, ""):
            continue
        if key not in buckets:
            buckets[key] = []
            order.append(key)
        buckets[key].append(float(y))
    doses = sorted(order) if numeric else order
    groups = [buckets[d] for d in doses]
    labels = [f"{d:g}" if numeric else str(d) for d in doses]
    if len(groups) < 3:
        raise ValueError("A trend needs at least three doses, the control among them.")
    if min(len(g) for g in groups) < 2:
        raise ValueError("Every dose needs at least two results.")

    means = [float(np.mean(g)) for g in groups]
    increasing = means[-1] >= means[0] if want == "auto" else want == "up"
    jt, z = jonckheere(groups)
    p_two = float(2 * stats.norm.sf(abs(z))) if np.isfinite(z) else float("nan")
    p_one = float(stats.norm.sf(z if increasing else -z)) if np.isfinite(z) else float("nan")

    trend_rows = [
        row("Jonckheere-Terpstra", section=True),
        row("Direction tested", "rising with the dose" if increasing else "falling with the dose", fmt="text"),
        row("Statistic", num(jt), fmt="sig4"),
        row("z", num(z), fmt="sig4"),
        row("P value, one-sided", num(p_one), fmt="p"),
        row("P value, either direction", num(p_two), fmt="p"),
        row("P value summary", p_summary(num(p_one)), fmt="text"),
        row("Verdict", "The response moves steadily with the dose." if p_one < alpha
            else "Nothing here says the response moves steadily with the dose.", fmt="text"),
        row("The doses", section=True),
    ]
    for lab, g in zip(labels, groups):
        trend_rows.append(row_cells(lab, [len(g), num(float(np.mean(g))), num(float(np.std(g, ddof=1))) if len(g) > 1 else None], ["int", "sig4", "sig4"]))
    trend_rows.append(row("Reading it", "This test asks only whether later doses tend to give higher (or lower) results than earlier ones. "
                                        "It assumes nothing about the shape of the curve, only that it does not turn back on itself.", fmt="text"))

    # Williams' step-down, with p values from permuting the values across the doses.
    stat, obs_means, iso, s2, df = williams_stats(groups, increasing)
    rng = np.random.default_rng(int(params.get("seed", 17)))
    allv = np.concatenate([np.asarray(g, float) for g in groups])
    sizes = [len(g) for g in groups]
    counts = np.zeros(len(stat))
    for _ in range(reps):
        sh = rng.permutation(allv)
        parts, at = [], 0
        for s in sizes:
            parts.append(sh[at : at + s])
            at += s
        null_stat, *_ = williams_stats(parts, increasing)
        counts += np.asarray(null_stat >= stat, float)
    pvals = (counts + 1) / (reps + 1)

    step_rows = []
    loel = None
    noel = labels[0]
    for i in range(len(stat) - 1, -1, -1):
        decided = pvals[i] < alpha
        step_rows.insert(0, row_cells(labels[i + 1], [len(groups[i + 1]), num(float(obs_means[i + 1])), num(float(iso[i])), num(float(stat[i])), num(float(pvals[i])),
                                                      "effect" if decided else "no effect"],
                                      ["int", "sig4", "sig4", "sig4", "p", "text"]))
        if decided:
            loel = labels[i + 1]
        else:
            break
    for i in range(len(stat)):
        if labels[i + 1] == loel:
            noel = labels[i]
            break
    step_rows = [row("Each dose against the control, highest first", section=True)] + step_rows + [
        row("What it comes to", section=True),
        row("Lowest dose with an effect", loel if loel else "none of them", fmt="text"),
        row("Highest dose without one", noel if loel else labels[-1], fmt="text"),
        row("Control average", num(float(obs_means[0])), fmt="sig4"),
        row("Permutations", reps, fmt="int"),
        row("Reading it", "The test walks down from the highest dose and stops at the first dose that does nothing, because once a dose "
                          "has no effect the ones below it are not expected to either. The averages used are the isotonic ones, so a dip "
                          "caused by noise does not end the walk early.", fmt="text"),
    ]
    if loel is None:
        step_rows.append(row("Verdict", "Even the highest dose does not differ from the control, so there is no lowest effective dose here.", fmt="text"))

    fit_rows = []
    iso_all = [float(obs_means[0])] + [float(v) for v in iso]
    for lab, m, f, g in zip(labels, obs_means, iso_all, groups):
        fit_rows.append(row_cells(lab, [num(float(m)), num(float(f)), num(float(f - m)), len(g)], ["sig4", "sig4", "sig4", "int"]))
    fit_rows += [
        row("What was done", section=True),
        row("Shape", "never falls as the dose rises" if increasing else "never rises as the dose rises", fmt="text"),
        row("Spread within a dose (SD)", num(math.sqrt(s2)) if np.isfinite(s2) else None, fmt="sig4"),
        row("Reading it", "The fitted average is the observed one pushed just far enough to keep the series in order. "
                          "Where the two agree, the data were already in order.", fmt="text"),
    ]
    xs = [float(d) for d in doses] if numeric else [float(i) for i in range(len(doses))]
    chart = {"kind": "curves", "xLabel": "Dose" if numeric else "Dose (in order)", "yLabel": "Response",
             "curves": [{"title": "Measured average", "x": xs, "y": [float(m) for m in obs_means]},
                        {"title": "Fitted, kept in order", "x": xs, "y": iso_all}],
             "points": [{"title": "Results", "x": [xs[i] for i, g in enumerate(groups) for _ in g],
                         "y": [float(v) for g in groups for v in g]}]}

    return {"tabs": [
        {"title": "Is there a trend?", "columns": ["", "n", "Average", "SD"], "rows": trend_rows},
        {"title": "Lowest dose with an effect", "columns": ["Dose", "n", "Average", "Fitted", "Statistic", "P value", "Decision"], "rows": step_rows},
        {"title": "The fitted shape", "columns": ["Dose", "Measured", "Fitted", "Moved by", "n"], "rows": fit_rows, "chart": chart},
    ], "values": {"loel": loel, "noel": noel if loel else labels[-1], "p": num(p_one), "doses": len(groups),
                  "direction": "up" if increasing else "down"}}
