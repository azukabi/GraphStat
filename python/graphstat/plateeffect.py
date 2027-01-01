"""0.34: is it the treatment, or is it where the well sits?

Wells at the edge of a plate dry out, warm up and read differently. A gradient across the plate can
look exactly like a dose-response if the doses were laid out in order. This takes the plate as it
was read and asks four questions:

  Edge      do the outer wells differ from the ones inside?
  Rings     does the effect fade ring by ring, or stop at the outer ring?
  Gradient  is there a steady slope across the rows, the columns, or both?
  Clumping  do neighbouring wells agree more than wells far apart (Moran's I)?

When a treatment column is given it also says whether the treatments were spread over the plate or
sat together, and what the group averages become once the row and column are allowed for.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"row": "Row", "column": "Column", "value": "Value", "treatment": "Treatment"}


def _index_of(label):
    """A row called A, B, C or 1, 2, 3 becomes 0, 1, 2."""
    s = str(label).strip()
    if not s:
        return None
    if s.isdigit():
        return int(s) - 1
    if len(s) <= 2 and s[0].isalpha():
        out = 0
        for ch in s.upper():
            out = out * 26 + (ord(ch) - 64)
        return out - 1
    try:
        return int(float(s)) - 1
    except ValueError:
        return None


def morans_i(values, rows, cols, reps=999, seed=29):
    """Do neighbouring wells agree? Rook adjacency: up, down, left, right."""
    n = len(values)
    at = {(rows[i], cols[i]): i for i in range(n)}
    pairs = []
    for i in range(n):
        for dr, dc in ((0, 1), (1, 0)):
            j = at.get((rows[i] + dr, cols[i] + dc))
            if j is not None:
                pairs.append((i, j))
    if not pairs:
        return float("nan"), float("nan"), 0
    x = np.asarray(values, float)
    z = x - x.mean()
    denom = float(np.sum(z * z))

    def stat(zz):
        top = sum(zz[i] * zz[j] for i, j in pairs) * 2
        return (n / (2 * len(pairs))) * top / denom if denom > 0 else float("nan")

    obs = stat(z)
    rng = np.random.default_rng(seed)
    bigger = 1
    for _ in range(reps):
        if stat(rng.permutation(z)) >= obs:
            bigger += 1
    return float(obs), float(bigger / (reps + 1)), len(pairs)


def run_plateeffect(data, params):
    """Does the position of a well change what it reads?"""
    found, n_rows, _ = read_columns(data, params, ROLES, required=["row", "column", "value"])
    reps = max(199, min(int(params.get("reps", 999)), 9999))
    wells = []
    for i in range(n_rows):
        v = num_at(found, "value", i)
        r = _index_of(text_at(found, "row", i))
        c = _index_of(text_at(found, "column", i))
        if v is None or r is None or c is None:
            continue
        wells.append({"r": r, "c": c, "v": float(v), "t": text_at(found, "treatment", i) if found.get("treatment") is not None else ""})
    if len(wells) < 12:
        raise ValueError(f"This needs at least twelve wells with a row, a column and a reading; {len(wells)} were found.")
    rows_i = [w["r"] for w in wells]
    cols_i = [w["c"] for w in wells]
    vals = np.array([w["v"] for w in wells], float)
    n_r, n_c = max(rows_i) + 1, max(cols_i) + 1
    if n_r < 3 or n_c < 3:
        raise ValueError("A plate needs at least three rows and three columns before edge effects can be told apart from the middle.")

    ring = np.array([min(w["r"], n_r - 1 - w["r"], w["c"], n_c - 1 - w["c"]) for w in wells])
    edge = ring == 0
    inner = ~edge
    mean_edge = float(np.mean(vals[edge])) if edge.any() else float("nan")
    mean_inner = float(np.mean(vals[inner])) if inner.any() else float("nan")
    if edge.sum() >= 2 and inner.sum() >= 2:
        tt = stats.ttest_ind(vals[edge], vals[inner], equal_var=False)
        t_stat, p_edge = float(tt.statistic), float(tt.pvalue)
        pooled = math.sqrt((np.var(vals[edge], ddof=1) + np.var(vals[inner], ddof=1)) / 2)
        d = (mean_edge - mean_inner) / pooled if pooled > 0 else float("nan")
    else:
        t_stat = p_edge = d = float("nan")

    edge_rows = [
        row("The outer ring against the rest", section=True),
        row_cells("Outer ring", [int(edge.sum()), num(mean_edge), num(float(np.std(vals[edge], ddof=1)) if edge.sum() > 1 else float("nan"))], ["int", "sig4", "sig4"]),
        row_cells("Everything inside", [int(inner.sum()), num(mean_inner), num(float(np.std(vals[inner], ddof=1)) if inner.sum() > 1 else float("nan"))], ["int", "sig4", "sig4"]),
        row("Difference", num(mean_edge - mean_inner), fmt="sig4"),
        row("As a share of the inner average", num(100 * (mean_edge - mean_inner) / mean_inner if mean_inner else float("nan")), fmt="pct"),
        row("t", num(t_stat), fmt="sig4"),
        row("P value", num(p_edge), fmt="p"),
        row("P value summary", p_summary(num(p_edge)), fmt="text"),
        row("Verdict", "The outer wells read differently. Leave them out, or keep them for buffer only." if p_edge < 0.05
            else "Nothing here says the outer wells read differently.", fmt="text"),
        row("Ring by ring, counting in from the edge", section=True),
    ]
    ring_means = []
    for k in range(int(ring.max()) + 1):
        m = ring == k
        if m.sum():
            ring_means.append((k, float(np.mean(vals[m])), int(m.sum())))
            edge_rows.append(row_cells(("The outer ring itself" if k == 0 else f"{k} well in from the edge" if k == 1 else f"{k} wells in from the edge"),
                                       [int(m.sum()), num(float(np.mean(vals[m]))), num(float(np.std(vals[m], ddof=1)) if m.sum() > 1 else float("nan"))],
                                       ["int", "sig4", "sig4"]))
    if len(ring_means) >= 3:
        rr = stats.spearmanr([x[0] for x in ring_means], [x[1] for x in ring_means])
        edge_rows.append(row("Does it fade ring by ring?", "Yes: the change carries on past the outer ring." if abs(float(rr.statistic)) > 0.8
                             else "No: whatever happens, happens at the outer ring and stops.", fmt="text"))

    # A gradient across the plate.
    X = np.column_stack([np.ones(len(vals)), np.asarray(rows_i, float), np.asarray(cols_i, float)])
    b, *_ = np.linalg.lstsq(X, vals, rcond=None)
    resid = vals - X @ b
    df = max(1, len(vals) - 3)
    s2 = float(resid @ resid) / df
    cov = s2 * np.linalg.pinv(X.T @ X)
    se = np.sqrt(np.maximum(np.diag(cov), 0))
    p_row = float(2 * stats.t.sf(abs(b[1] / se[1]), df)) if se[1] > 0 else float("nan")
    p_col = float(2 * stats.t.sf(abs(b[2] / se[2]), df)) if se[2] > 0 else float("nan")
    i_stat, i_p, n_pairs = morans_i(vals, rows_i, cols_i, reps=reps, seed=int(params.get("seed", 29)))

    grad_rows = [
        row("A steady slope across the plate", section=True),
        row_cells("Down the rows, per row", [num(float(b[1])), num(float(se[1])), num(p_row)], ["sig4", "sig4", "p"]),
        row_cells("Across the columns, per column", [num(float(b[2])), num(float(se[2])), num(p_col)], ["sig4", "sig4", "p"]),
        row("Across the whole plate, top to bottom", num(float(b[1] * (n_r - 1))), fmt="sig4"),
        row("Across the whole plate, left to right", num(float(b[2] * (n_c - 1))), fmt="sig4"),
        row("Verdict", "There is a slope across the plate: randomise the layout, or take the position out before comparing groups."
            if min(p_row, p_col) < 0.05 else "No steady slope across the plate.", fmt="text"),
        row("Do neighbouring wells agree? (Moran's I)", section=True),
        row("Moran's I", num(i_stat), fmt="sig4"),
        row("P value", num(i_p), fmt="p"),
        row("Neighbouring pairs", n_pairs, fmt="int"),
        row("Verdict", "Neighbouring wells agree more than wells far apart, so something about position is at work."
            if np.isfinite(i_p) and i_p < 0.05 and i_stat > 0 else "Neighbouring wells agree no more than any other pair.", fmt="text"),
        row("Reading it", "Moran's I runs from about -1 to 1. Above 0 means neighbours are alike, which on a plate usually means a "
                          "gradient, a draught or an edge. Below 0 means they alternate, which usually means the layout itself alternates.", fmt="text"),
    ]

    grid = [[None for _ in range(n_c)] for _ in range(n_r)]
    for w in wells:
        grid[w["r"]][w["c"]] = w["v"]
    chart = {"kind": "matrixHeat", "title": "The plate as it was read", "xLabel": "Column", "yLabel": "Row",
             "xTicks": [str(c + 1) for c in range(n_c)],
             "yTicks": [chr(65 + r) if n_r <= 26 else str(r + 1) for r in range(n_r)],
             "values": grid}

    tabs = [
        {"title": "Is the edge different?", "columns": ["", "Wells", "Average", "SD"], "rows": edge_rows, "chart": chart},
        {"title": "Gradients and clumping", "columns": ["", "Slope", "Std. Error", "P value"], "rows": grad_rows},
    ]

    # Was the treatment spread over the plate, and what happens once position is allowed for?
    kinds = sorted({w["t"] for w in wells if w["t"]})
    if len(kinds) >= 2:
        t_rows = []
        y = vals
        g = [w["t"] for w in wells]
        D = np.column_stack([np.ones(len(y))] + [np.array([1.0 if gg == kk else 0.0 for gg in g]) for kk in kinds[1:]])
        bb, *_ = np.linalg.lstsq(D, y, rcond=None)
        raw = {kk: float(np.mean([y[i] for i in range(len(y)) if g[i] == kk])) for kk in kinds}
        D2 = np.column_stack([D, np.asarray(rows_i, float), np.asarray(cols_i, float)])
        b2, *_ = np.linalg.lstsq(D2, y, rcond=None)
        mid_r, mid_c = (n_r - 1) / 2, (n_c - 1) / 2
        adj = {}
        for j, kk in enumerate(kinds):
            base = b2[0] + (b2[j] if j > 0 else 0.0)
            adj[kk] = float(base + b2[-2] * mid_r + b2[-1] * mid_c)
        for kk in kinds:
            spread_r = float(np.std([wells[i]["r"] for i in range(len(wells)) if g[i] == kk]))
            spread_c = float(np.std([wells[i]["c"] for i in range(len(wells)) if g[i] == kk]))
            t_rows.append(row_cells(kk, [int(sum(1 for x in g if x == kk)), num(raw[kk]), num(adj[kk]), num(adj[kk] - raw[kk]),
                                         num(spread_r), num(spread_c)], ["int", "sig4", "sig4", "sig4", "sig2", "sig2"]))
        moved = max(abs(adj[kk] - raw[kk]) for kk in kinds)
        sd = float(np.std(y, ddof=1))
        t_rows += [
            row("What it means", section=True),
            row("Largest change once position is allowed for", num(moved), fmt="sig4"),
            row("As a share of the spread of all the readings", num(100 * moved / sd if sd else float("nan")), fmt="pct"),
            row("Verdict", "Position is pulling the group averages about. Compare the groups with the row and column in the model, "
                           "not on the raw averages." if sd and moved > 0.25 * sd else
                           "Position barely moves the group averages, so the raw comparison is safe enough.", fmt="text"),
            row("Reading it", "The last two columns are how widely each treatment was spread over the plate. A treatment sitting in one "
                              "corner cannot be told apart from that corner, however large the difference looks.", fmt="text"),
        ]
        tabs.append({"title": "Treatments and position", "columns": ["Treatment", "Wells", "Raw average", "Allowing for position", "Moved by", "Spread down", "Spread across"], "rows": t_rows})

    return {"tabs": tabs, "values": {"edgeDiff": num(mean_edge - mean_inner), "edgeP": num(p_edge), "moran": num(i_stat),
                                     "moranP": num(i_p), "rows": n_r, "columns": n_c, "wells": len(wells)}}
