"""Frequency distribution, Analyze a stack of P values and Three-way ANOVA."""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells, yes_no
from .transforms import grid, out_table
from .twoway import _bh_q, _bky_q


# ---------- frequency distribution ----------

def run_freq(data, params):
    kind, x, titles, cols, n = grid(data)
    tab = params.get("tabulate", "count")  # count | relativePct | relativeFrac
    cumulative = bool(params.get("cumulative", False))
    width = params.get("binWidth")
    center = params.get("firstCenter")
    sets = []
    allv = []
    for c in cols:
        v = np.array([float(a) for r in c["reps"] for a in r if a is not None])
        sets.append((c["title"], v))
        allv.extend(v.tolist())
    if not allv:
        raise ValueError("Enter some values first.")
    allv = np.array(allv)
    lo, hi = float(allv.min()), float(allv.max())
    if not width:
        # a round width that gives about sqrt(n) bins (at most 50)
        target = max(1, min(50, int(round(math.sqrt(len(allv))))))
        raw = (hi - lo) / target if hi > lo else 1.0
        mag = 10 ** math.floor(math.log10(raw))
        width = min((m * mag for m in (1, 2, 2.5, 5, 10) if m * mag >= raw), default=raw)
    width = float(width)
    if center is None or center == "":
        center = math.floor(lo / width + 0.5) * width
    center = float(center)
    nb = int(math.floor((hi - (center - width / 2)) / width)) + 1
    centers = [center + i * width for i in range(nb)]
    head = ["Bin Center"]
    out_cols = []
    unit = {"count": "# values", "relativePct": "% of values", "relativeFrac": "Fraction"}[tab]
    for title, v in sets:
        idx = np.floor((v - (center - width / 2)) / width + 1e-9).astype(int)
        counts = np.bincount(idx[idx >= 0], minlength=nb)[:nb].astype(float)
        if cumulative:
            counts = np.cumsum(counts)
        if tab == "relativePct":
            counts = counts / len(v) * 100 if len(v) else counts
        elif tab == "relativeFrac":
            counts = counts / len(v) if len(v) else counts
        out_cols.append({"title": title, "reps": [[float(a) for a in counts]]})
        head.append(title if len(sets) > 1 else unit)
    fm = ["int" if tab == "count" else "sig4"] * len(out_cols)
    rows = [row_cells(f"{float(f'{c:.6g}'):g}", [col["reps"][0][i] if tab != "count" else int(col["reps"][0][i]) for col in out_cols], fm) for i, c in enumerate(centers)]
    chart = {"kind": "histogram", "centers": centers, "width": width, "sets": [{"title": c["title"], "y": c["reps"][0]} for c in out_cols], "yLabel": ("Cumulative " if cumulative else "") + unit}
    # A smooth density curve (Gaussian kernel, Scott's bandwidth) in the units of the bars.
    if not cumulative and params.get("density", True):
        dens = []
        for title, v in sets:
            if len(v) < 3 or np.std(v) == 0:
                continue
            kde = stats.gaussian_kde(v)
            gx = np.linspace(centers[0] - width, centers[-1] + width, 120)
            scale = {"count": len(v) * width, "relativePct": 100 * width, "relativeFrac": width}[tab]
            dens.append({"title": title, "x": [float(a) for a in gx], "y": [float(a) for a in kde(gx) * scale]})
        if dens:
            chart["density"] = dens
    table = out_table("xy", centers, [None] * nb, out_cols, "Bin center")
    return {"tabs": [{"title": "Histogram", "columns": head, "rows": rows, "chart": chart}],
            "values": {"centers": centers, "width": width, "counts": [c["reps"][0] for c in out_cols], "table": table}}


# ---------- analyze a stack of P values ----------

def adjust(ps, method, Q=0.05, alpha=0.05):
    m = len(ps)
    if method == "bky":
        adj = _bky_q(ps, Q)
        return adj, adj <= Q
    if method == "bh":
        adj = _bh_q(ps)
        return adj, adj <= Q
    if method == "by":
        c = float(np.sum(1 / np.arange(1, m + 1)))
        adj = np.minimum(1, _bh_q(ps) * c)
        return adj, adj <= Q
    if method == "bonferroni":
        adj = np.minimum(1, ps * m)
    elif method == "sidak":
        adj = 1 - (1 - ps) ** m
    elif method in ("holmSidak", "holm"):
        order = np.argsort(ps)
        adj = np.empty(m)
        running = 0.0
        for rank, i in enumerate(order):
            a = 1 - (1 - ps[i]) ** (m - rank) if method == "holmSidak" else ps[i] * (m - rank)
            running = max(running, a)
            adj[i] = min(1.0, running)
    else:
        adj = ps.copy()
    return adj, adj < alpha


def run_pstack(data, params):
    kind, x, titles, cols, n = grid(data)
    method = params.get("correction", "bky")
    Q = float(params.get("Q", 0.05))
    alpha = float(params.get("alpha", 0.05))
    items = []
    for c in cols:
        for r in c["reps"]:
            for i, v in enumerate(r):
                if v is not None:
                    items.append((titles[i] or f"Row {i + 1}" if len(cols) == 1 else f"{c['title']}: {titles[i] or 'Row ' + str(i + 1)}", float(v)))
    if not items:
        raise ValueError("Enter the P values in one column.")
    ps = np.array([p for _, p in items])
    if np.any((ps < 0) | (ps > 1)):
        raise ValueError("P values must be between 0 and 1.")
    adj, disc = adjust(ps, method, Q, alpha)
    fdr = method in ("bky", "bh", "by")
    order = np.argsort(ps, kind="stable") if params.get("sort", True) else np.arange(len(ps))
    rows = [row_cells(items[i][0], [yes_no(bool(disc[i])), num(ps[i]), num(adj[i])], ["text", "sig4", "sig4"]) for i in order]
    head = ["", "Discovery?" if fdr else "Significant?", "P value", "q value" if fdr else "Adjusted P value"]
    m = len(ps)
    nd = int(disc.sum())
    summary = [
        row("Method", {"bky": f"Two-stage step-up (Benjamini, Krieger and Yekutieli), Q = {Q * 100:g}%", "bh": f"Benjamini and Hochberg, Q = {Q * 100:g}%",
                       "by": f"Benjamini and Yekutieli, Q = {Q * 100:g}%", "bonferroni": f"Bonferroni, alpha = {alpha:g}", "sidak": f"Šídák, alpha = {alpha:g}",
                       "holmSidak": f"Holm-Šídák, alpha = {alpha:g}", "holm": f"Holm, alpha = {alpha:g}", "none": f"No correction, alpha = {alpha:g}"}[method], fmt="text"),
        row("Number of P values", m, fmt="int"),
        row("Number of discoveries" if fdr else "Number significant", nd, fmt="int"),
        row("P values below 0.05", int(np.sum(ps < 0.05)), fmt="int"),
    ]
    if nd:
        summary.append(row("Largest P value called a discovery" if fdr else "Largest significant P value", num(float(ps[disc].max())), fmt="sig4"))
    if method == "bky":
        r1 = int(np.sum(_bh_q(ps) <= Q / (1 + Q)))
        summary.append(row("Estimated number of true null hypotheses", m - r1 if r1 < m else 1, fmt="int"))
    chart = {"kind": "pRank", "p": [num(v) for v in np.sort(ps)], "disc": [bool(disc[i]) for i in np.argsort(ps, kind="stable")]}
    return {"tabs": [{"title": "Discoveries" if fdr else "Significant results", "columns": head, "rows": rows, "chart": chart},
                     {"title": "Summary", "columns": ["", ""], "rows": summary}],
            "values": {"p": [num(v) for v in ps], "adjusted": [num(v) for v in adj], "discovery": [bool(d) for d in disc], "count": nd}}


# ---------- three-way ANOVA ----------

def _effects(levels):
    """Sum-to-zero (effect) coding: levels-1 columns."""
    k = len(levels)
    return lambda j: [1.0 if j == i else (-1.0 if j == k - 1 else 0.0) for i in range(k - 1)]


def run_anova3(data, params):
    """Grouped table with four data sets A, B, C, D: factor A = AB vs CD, factor B = AC vs BD,
    and the rows are the third factor. Ordinary (not repeated measures), full model, type III sums of squares."""
    kind, x, titles, cols, n = grid(data)
    if kind != "grouped" or len(cols) != 4:
        raise ValueError("Three-way ANOVA needs a grouped table with four data sets (A, B, C, D): AB vs CD is one factor, AC vs BD the other, and the rows are the third.")
    alpha = float(params.get("alpha", 0.05))
    names = params.get("names") or {}
    fa = names.get("a") or "(AB vs CD)"
    fb = names.get("b") or "(AC vs BD)"
    fr = names.get("row") or "Row factor"
    obs = []
    rows_used = []
    for i in range(n):
        if any(v is not None for c in cols for r in c["reps"] for v in [r[i]]):
            rows_used.append(i)
    if len(rows_used) < 2:
        raise ValueError("At least two rows (levels of the row factor) are needed.")
    for ri, i in enumerate(rows_used):
        for j, c in enumerate(cols):
            a = 0 if j in (0, 1) else 1
            b = 0 if j in (0, 2) else 1
            for r in c["reps"]:
                if r[i] is not None:
                    obs.append((ri, a, b, float(r[i])))
    R = len(rows_used)
    cells = {}
    for ri, a, b, y in obs:
        cells.setdefault((ri, a, b), []).append(y)
    if len(cells) < R * 4:
        raise ValueError("Every combination of row and data set needs at least one value.")
    y = np.array([o[3] for o in obs])
    er = _effects(range(R))
    e2 = _effects(range(2))
    blocks = {}

    def cols_for(term, o):
        ri, a, b, _ = o
        parts = []
        if "R" in term:
            parts.append(er(ri))
        if "A" in term:
            parts.append(e2(a))
        if "B" in term:
            parts.append(e2(b))
        out = [1.0]
        for p in parts:
            out = [u * v for u in out for v in p]
        return out

    terms = ["R", "A", "B", "RA", "RB", "AB", "RAB"]
    X = [np.ones(len(obs))]
    idx = {}
    for t in terms:
        m = np.array([cols_for(t, o) for o in obs])
        idx[t] = list(range(sum(c.shape[1] if c.ndim > 1 else 1 for c in X), sum(c.shape[1] if c.ndim > 1 else 1 for c in X) + m.shape[1]))
        X.append(m)
    Xf = np.column_stack(X)
    beta, *_ = np.linalg.lstsq(Xf, y, rcond=None)
    resid = y - Xf @ beta
    sse = float(resid @ resid)
    dfe = int(len(y) - np.linalg.matrix_rank(Xf))
    if dfe <= 0:
        raise ValueError("Replicate values are needed: at least one cell must have two or more values.")
    mse = sse / dfe
    try:
        cov = np.linalg.inv(Xf.T @ Xf)
    except np.linalg.LinAlgError:
        raise ValueError("The design is not estimable. Check that every cell has data.")
    results = []
    sst = float(((y - y.mean()) ** 2).sum())
    labels = {"R": fr, "A": fa, "B": fb, "RA": f"{fr} x {fa}", "RB": f"{fr} x {fb}", "AB": f"{fa} x {fb}", "RAB": f"{fr} x {fa} x {fb}"}
    for t in terms:
        ii = idx[t]
        bt = beta[ii]
        ss = float(bt @ np.linalg.solve(cov[np.ix_(ii, ii)], bt))
        df = len(ii)
        F = (ss / df) / mse
        p = float(stats.f.sf(F, df, dfe))
        results.append({"term": t, "label": labels[t], "ss": ss, "df": df, "ms": ss / df, "F": F, "p": p, "pct": 100 * ss / sst})
    top = [row_cells(r["label"], [num(r["pct"]), num(r["p"]), p_summary(r["p"]), yes_no(r["p"] < alpha)], ["sig4", "p", "text", "text"]) for r in results]
    anova_rows = [row_cells(r["label"], [num(r["ss"]), r["df"], num(r["ms"]), {"F": num(r["F"]), "dfn": r["df"], "dfd": dfe}, num(r["p"])], ["sig4", "int", "sig4", "fdf", "p"]) for r in results]
    anova_rows.append(row_cells("Residual", [num(sse), dfe, num(mse), None, None], ["sig4", "int", "sig4", "text", "text"]))
    # cell means
    cm = []
    for ri, i in enumerate(rows_used):
        cm.append(row_cells(titles[i] or f"Row {i + 1}", [num(np.mean(cells[(ri, (0 if j < 2 else 1), (0 if j in (0, 2) else 1))])) for j in range(4)], ["sig4"] * 4))
    tabs = [
        {"title": "Three-way ANOVA", "columns": ["Source of Variation", "% of total variation", "P value", "P value summary", "Significant?"], "rows": top},
        {"title": "ANOVA table", "columns": ["ANOVA table", "SS", "DF", "MS", "F (DFn, DFd)", "P value"], "rows": anova_rows},
        {"title": "Cell means", "columns": [""] + [c["title"] for c in cols], "rows": cm},
    ]
    return {"tabs": tabs, "values": {"terms": [{k: (num(v) if isinstance(v, float) else v) for k, v in r.items()} for r in results], "dfResidual": int(dfe), "ssResidual": num(sse)}}
