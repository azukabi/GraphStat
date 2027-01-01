"""0.34: communities — how varied each sample is, and whether the groups differ.

For a table where each row is a sample and each column is a species, a taxon or a cell type, with the
counts in the cells. Three questions get answered:

  Within a sample   how many kinds are there, and how evenly spread (richness, Chao1, Shannon,
                    Simpson, evenness), and whether you sampled deep enough (rarefaction).
  Between samples   how far apart two samples are (Bray-Curtis or Jaccard), drawn as a map of the
                    samples (principal coordinates).
  Between groups    whether the groups really differ (PERMANOVA by permutation), and whether one
                    group is simply more scattered than another, which can fake a difference.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, is_categorical, levels_of, variables


def _counts(data, params):
    """The count matrix (samples by kinds), the kind names and a label for each sample."""
    vars_, n = variables(data)
    chosen = [c for c in (params.get("counts") or []) if c]
    names = []
    cols = []
    labels = None
    group = None
    want_group = params.get("group")
    texts = [v for v in vars_ if is_categorical(v)]
    if want_group:
        group = next(([str(c) if c not in (None, "") else "" for c in _cells(v)] for v in texts if v["name"] == want_group), None)
        rest = [v for v in texts if v["name"] != want_group]
        if rest:
            labels = [str(c) if c not in (None, "") else "" for c in _cells(rest[0])]
    elif len(texts) == 1:
        group = [str(c) if c not in (None, "") else "" for c in _cells(texts[0])]
    elif len(texts) > 1:
        labels = [str(c) if c not in (None, "") else "" for c in _cells(texts[0])]
        group = [str(c) if c not in (None, "") else "" for c in _cells(texts[1])]
    for v in vars_:
        if is_categorical(v):
            continue
        if chosen and v["name"] not in chosen:
            continue
        names.append(v["name"])
        cols.append(np.nan_to_num(np.asarray(v["num"], float), nan=0.0))
    if len(names) < 2:
        raise ValueError("This needs at least two columns of counts: one column per species, taxon or cell type.")
    X = np.column_stack(cols)
    if np.any(X < 0):
        raise ValueError("Counts cannot be negative.")
    keep = X.sum(axis=1) > 0
    if keep.sum() < 2:
        raise ValueError("This needs at least two samples (rows) with something counted in them.")
    X = X[keep]
    sample = [labels[i] if labels and i < len(labels) and labels[i] else f"Sample {i + 1}" for i in range(n) if keep[i]]
    g = [group[i] if group and i < len(group) else "" for i in range(n) if keep[i]] if group else None
    return X, names, sample, g


def shannon(x):
    p = x[x > 0]
    p = p / p.sum()
    return float(-np.sum(p * np.log(p)))


def simpson(x):
    p = x[x > 0]
    p = p / p.sum()
    return float(1.0 - np.sum(p * p))


def chao1(x):
    s = float(np.sum(x > 0))
    f1 = float(np.sum(x == 1))
    f2 = float(np.sum(x == 2))
    if f2 > 0:
        return s + f1 * f1 / (2 * f2)
    return s + f1 * (f1 - 1) / 2


def rarefy(x, depth):
    """How many kinds you would expect to see in a sample of this depth, drawn without replacement."""
    N = float(np.sum(x))
    if depth > N:
        return float("nan")
    out = 0.0
    for ni in x:
        if ni <= 0:
            continue
        if N - ni < depth:
            out += 1.0
        else:
            # 1 - C(N-ni, depth) / C(N, depth), worked out with log gammas so big counts do not overflow.
            lg = math.lgamma
            log_p = (lg(N - ni + 1) - lg(N - ni - depth + 1)) - (lg(N + 1) - lg(N - depth + 1))
            out += 1.0 - math.exp(log_p)
    return float(out)


def distances(X, how="bray"):
    n = X.shape[0]
    D = np.zeros((n, n))
    for i in range(n):
        for j in range(i + 1, n):
            a, b = X[i], X[j]
            if how == "jaccard":
                pa, pb = a > 0, b > 0
                union = float(np.sum(pa | pb))
                d = 1.0 - (float(np.sum(pa & pb)) / union if union else 0.0)
            else:
                tot = float(np.sum(a + b))
                d = float(np.sum(np.abs(a - b))) / tot if tot > 0 else 0.0
            D[i, j] = D[j, i] = d
    return D


def pcoa(D):
    """Principal coordinates: the map of the samples that keeps the distances as well as it can."""
    n = D.shape[0]
    A = -0.5 * (D ** 2)
    J = np.eye(n) - np.ones((n, n)) / n
    B = J @ A @ J
    w, V = np.linalg.eigh((B + B.T) / 2)
    order = np.argsort(w)[::-1]
    w, V = w[order], V[:, order]
    pos = w > 1e-10
    coords = V[:, pos] * np.sqrt(w[pos])
    share = w[pos] / np.sum(w[pos]) if np.sum(w[pos]) > 0 else w[pos]
    return coords, np.asarray(share, float)


def permanova(D, groups, reps=999, seed=11):
    """Pseudo-F from the distances alone, judged against labels shuffled at random."""
    g = np.asarray(groups)
    levels = sorted(set(g))
    n = len(g)
    a = len(levels)
    if a < 2:
        raise ValueError("PERMANOVA needs at least two groups.")
    D2 = D ** 2
    total = float(np.sum(D2)) / (2 * n)

    def within(labels):
        out = 0.0
        for lv in levels:
            m = labels == lv
            k = int(m.sum())
            if k > 1:
                out += float(np.sum(D2[np.ix_(m, m)])) / (2 * k)
        return out

    def fstat(labels):
        w = within(labels)
        b = total - w
        return (b / (a - 1)) / (w / (n - a)) if w > 0 and n > a else float("inf")

    f = fstat(g)
    rng = np.random.default_rng(seed)
    bigger = 1
    for _ in range(reps):
        if fstat(rng.permutation(g)) >= f:
            bigger += 1
    r2 = 1.0 - within(g) / total if total > 0 else float("nan")
    return float(f), float(bigger / (reps + 1)), float(r2)


def dispersion(coords, groups, reps=999, seed=12):
    """How scattered each group is around its own centre: one group being looser can fake a difference."""
    g = np.asarray(groups)
    levels = sorted(set(g))
    far = np.zeros(len(g))
    for lv in levels:
        m = g == lv
        centre = coords[m].mean(axis=0)
        far[m] = np.sqrt(np.sum((coords[m] - centre) ** 2, axis=1))
    samples = [far[g == lv] for lv in levels]
    if min(len(s) for s in samples) < 2:
        return levels, [float(np.mean(s)) for s in samples], float("nan"), float("nan")
    f, p = stats.f_oneway(*samples)
    rng = np.random.default_rng(seed)
    bigger = 1
    for _ in range(reps):
        sh = rng.permutation(g)
        parts = [far[sh == lv] for lv in levels]
        if min(len(s) for s in parts) >= 2 and stats.f_oneway(*parts).statistic >= f:
            bigger += 1
    return levels, [float(np.mean(s)) for s in samples], float(f), float(bigger / (reps + 1))


def run_diversity(data, params):
    """Diversity within each sample, distances between them, and a test of the groups."""
    X, names, sample, group = _counts(data, params)
    how = str(params.get("distance", "bray"))
    reps = max(99, min(int(params.get("reps", 999)), 9999))
    n = X.shape[0]
    reads = X.sum(axis=1)

    per = []
    for i in range(n):
        rich = float(np.sum(X[i] > 0))
        h = shannon(X[i])
        per.append({"label": sample[i], "reads": float(reads[i]), "rich": rich, "chao": chao1(X[i]),
                    "shannon": h, "simpson": simpson(X[i]), "even": float(h / math.log(rich)) if rich > 1 else float("nan")})
    rows = [row_cells(p["label"], [num(p["reads"]), num(p["rich"]), num(p["chao"]), num(p["shannon"]), num(p["simpson"]), num(p["even"])],
                      ["int", "int", "sig4", "sig4", "sig4", "sig4"]) for p in per]
    rows += [
        row("Altogether", section=True),
        row("Samples", n, fmt="int"),
        row("Kinds counted", len(names), fmt="int"),
        row("Smallest sample", num(float(reads.min())), fmt="int"),
        row("Largest sample", num(float(reads.max())), fmt="int"),
        row("Reading it", "Richness counts the kinds present. Shannon and Simpson also take in how evenly they are spread, "
                          "so two samples with the same number of kinds differ when one is dominated by a single kind. "
                          "Evenness is Shannon divided by its largest possible value, so 1 means perfectly even.", fmt="text"),
    ]
    if reads.max() > 3 * max(1.0, reads.min()):
        rows.append(row("Watch out", f"The largest sample holds {reads.max() / max(1.0, reads.min()):.1f} times as much as the smallest. "
                                     "Richness rises with depth, so compare the rarefaction curves before comparing richness.", fmt="text"))
    tabs = [{"title": "Each sample", "columns": ["Sample", "Counted", "Kinds", "Chao1", "Shannon", "Simpson", "Evenness"], "rows": rows,
             "chart": {"kind": "bars", "title": "Shannon diversity of each sample",
                       "bars": [{"label": p["label"], "value": p["shannon"]} for p in per]}}]

    # Rarefaction: the same samples, cut back to the same depth.
    least = int(min(reads))
    steps = max(4, min(20, least))
    grid = sorted({int(round(v)) for v in np.linspace(1, least, steps) if v >= 1})
    curves = []
    for i in range(n):
        curves.append({"title": sample[i], "x": [float(d) for d in grid], "y": [rarefy(X[i], d) for d in grid]})
    flat = []
    for i, c in enumerate(curves):
        ys = [v for v in c["y"] if np.isfinite(v)]
        if len(ys) >= 3 and grid[-1] > grid[-3]:
            slope = (ys[-1] - ys[-3]) / (grid[-1] - grid[-3])
            flat.append(row_cells(sample[i], [num(float(ys[-1])), num(float(slope)),
                                              "Flat enough: deeper counting would find few new kinds." if slope < 0.01
                                              else "Still climbing: deeper counting would keep finding new kinds."],
                                  ["sig4", "sig4", "text"]))
    rare_rows = [row(f"Everything cut back to {least} counted", section=True)] + flat + [
        row("Reading it", "Each curve is the number of kinds you would expect to have seen after counting that far. "
                          "Where a curve has levelled off, you counted deep enough; where it still climbs, you did not.", fmt="text"),
    ]
    tabs.append({"title": "Did you count deep enough?", "columns": ["Sample", "Kinds at that depth", "Slope at the end", "Verdict"], "rows": rare_rows,
                 "chart": {"kind": "curves", "xLabel": "How much was counted", "yLabel": "Kinds expected", "curves": curves}})

    # Between samples.
    D = distances(X, how)
    coords, share = pcoa(D)
    kind = "Jaccard (which kinds are there)" if how == "jaccard" else "Bray-Curtis (which kinds, and how much of each)"
    pairs = []
    for i in range(n):
        pairs.append(row_cells(sample[i], [num(float(D[i, j])) for j in range(n)], ["sig2"] * n))
    far_i, far_j = np.unravel_index(int(np.argmax(D)), D.shape)
    near = D + np.eye(n) * 9
    near_i, near_j = np.unravel_index(int(np.argmin(near)), D.shape)
    pairs += [
        row("What it says", section=True),
        row("Distance used", kind, fmt="text"),
        row("Furthest apart", f"{sample[far_i]} and {sample[far_j]} ({D[far_i, far_j]:.3f})", fmt="text"),
        row("Closest together", f"{sample[near_i]} and {sample[near_j]} ({near[near_i, near_j]:.3f})", fmt="text"),
        row("Reading it", "0 means two samples hold the same kinds in the same amounts; 1 means they share nothing.", fmt="text"),
    ]
    tabs.append({"title": "Distances between samples", "columns": ["Sample"] + sample, "rows": pairs,
                 "chart": {"kind": "matrixHeat", "title": "How far apart two samples are", "xLabel": "", "yLabel": "",
                           "xTicks": sample, "yTicks": sample, "values": [[float(v) for v in r] for r in D]}})

    # The map of the samples.
    if coords.shape[1] >= 2:
        glist = group if group else ["All samples"] * n
        levels = sorted(set(glist))
        map_rows = [row_cells(sample[i], [num(float(coords[i, 0])), num(float(coords[i, 1])), glist[i]], ["sig4", "sig4", "text"]) for i in range(n)]
        map_rows += [
            row("The axes", section=True),
            row("First axis holds", num(float(100 * share[0])), fmt="pct"),
            row("Second axis holds", num(float(100 * share[1])), fmt="pct"),
            row("Reading it", "Samples drawn close together hold much the same community. The axes have no units of their own: "
                              "only the distances between the points mean anything.", fmt="text"),
        ]
        tabs.append({"title": "Map of the samples", "columns": ["Sample", "Axis 1", "Axis 2", "Group"], "rows": map_rows,
                     "chart": {"kind": "clusterScatter", "x": [float(v) for v in coords[:, 0]], "y": [float(v) for v in coords[:, 1]],
                               "cluster": [levels.index(g) for g in glist], "names": sample,
                               "xLabel": f"Axis 1 ({100 * share[0]:.0f}%)", "yLabel": f"Axis 2 ({100 * share[1]:.0f}%)"}})

    # Do the groups differ?
    if group and len(set(g for g in group if g)) >= 2:
        g = [x if x else "(blank)" for x in group]
        f, p, r2 = permanova(D, g, reps=reps, seed=int(params.get("seed", 11)))
        levels, scatter, fd, pd_ = dispersion(coords, g, reps=min(reps, 999), seed=int(params.get("seed", 11)) + 1)
        g_rows = [row("Do the communities differ?", section=True),
                  row("Pseudo-F", num(f), fmt="sig4"),
                  row("Share of the differences the grouping explains (R²)", num(r2), fmt="sig4"),
                  row("P value", num(p), fmt="p"),
                  row("P value summary", p_summary(num(p)), fmt="text"),
                  row("Permutations", reps, fmt="int"),
                  row("Verdict", "The groups hold different communities." if p < 0.05 else "Nothing here says the groups hold different communities.", fmt="text"),
                  row("Is one group simply more scattered?", section=True)]
        for lv, sc in zip(levels, scatter):
            g_rows.append(row_cells(lv, [num(sc), int(sum(1 for x in g if x == lv))], ["sig4", "int"]))
        g_rows += [
            row("P value for the scatter", num(pd_), fmt="p"),
            row("Reading it", "PERMANOVA can call two groups different when one is merely more varied than the other. "
                              + ("Here the scatter differs too, so read the test above with care."
                                 if np.isfinite(pd_) and pd_ < 0.05 else
                                 "Here the groups are about equally scattered, so the test above is about where they sit, not how spread they are."), fmt="text"),
        ]
        # Which kinds carry the difference, by their share of the Bray-Curtis distance between groups.
        if len(set(g)) == 2:
            a, b = sorted(set(g))
            A = X[[i for i, v in enumerate(g) if v == a]].mean(axis=0)
            B = X[[i for i, v in enumerate(g) if v == b]].mean(axis=0)
            contrib = np.abs(A - B)
            share_c = contrib / contrib.sum() if contrib.sum() > 0 else contrib
            top = np.argsort(share_c)[::-1][:8]
            g_rows.append(row("Which kinds carry the difference", section=True))
            for j in top:
                g_rows.append(row_cells(names[j], [num(float(A[j])), num(float(B[j])), num(float(100 * share_c[j]))], ["sig4", "sig4", "pct"]))
        tabs.append({"title": "Do the groups differ?", "columns": ["", f"Average in {sorted(set(g))[0]}", f"Average in {sorted(set(g))[-1]}", "Share (%)"], "rows": g_rows})

        # The indices themselves, group by group.
        idx_rows = []
        for key, label in (("rich", "Kinds"), ("shannon", "Shannon"), ("simpson", "Simpson"), ("even", "Evenness")):
            vals = {lv: [per[i][key] for i in range(n) if g[i] == lv and np.isfinite(per[i][key])] for lv in sorted(set(g))}
            parts = [v for v in vals.values() if len(v) >= 2]
            spread = {v for part in parts for v in part}
            kp = float(stats.kruskal(*parts).pvalue) if len(parts) >= 2 and len(spread) > 1 else float("nan")
            cells = [num(float(np.mean(v))) if v else None for v in vals.values()]
            idx_rows.append(row_cells(label, cells + [num(kp), p_summary(num(kp))], ["sig4"] * len(cells) + ["p", "text"]))
        idx_rows.append(row("The test", "Kruskal-Wallis across the groups, which asks only about the order of the values, "
                                        "because diversity indices are rarely normal.", fmt="text"))
        tabs.append({"title": "Diversity by group", "columns": [""] + sorted(set(g)) + ["P value", "Summary"], "rows": idx_rows})

    return {"tabs": tabs, "values": {"samples": n, "kinds": len(names), "distance": how,
                                     "shannon": num(float(np.mean([p["shannon"] for p in per])))}}
