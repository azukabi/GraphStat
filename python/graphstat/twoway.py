"""Two-way ANOVA of grouped tables (ordinary and repeated measures), with multiple
comparisons, and multiple t tests (one per row) with false discovery rate control.

Grouped data: rows are the levels of the row factor, data sets (columns) the levels of
the column factor, and each data set has replicate subcolumns or mean/SD/N.
"""
import math

import numpy as np
from scipy import stats

from . import multcomp
from ._util import num, p_summary, row, row_cells
from .anova import _anova_table, _fcell, _p_cell
from .multcomp import LABELS, p_text, s4


# ---------------------------------------------------------------------------
# Reading the table


def _f(v):
    if v is None:
        return None
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


class Grouped:
    """Cells of a grouped table. cell[r][c] is a list of (subcolumn, value) for raw data,
    or a (mean, sd, n) tuple for summary data. Rows with no values at all are dropped."""

    def __init__(self, data):
        cols = data.get("columns") or []
        if not cols:
            raise ValueError("Choose at least one data set.")
        self.col_names = [c["title"] for c in cols]
        self.table_name = data.get("tableName", "")
        titles = data.get("rowTitles") or []
        self.summary = any(c.get("summaryRows") is not None for c in cols)
        nrows = 0
        for c in cols:
            if c.get("summaryRows") is not None:
                nrows = max(nrows, len(c["summaryRows"]))
            else:
                nrows = max([nrows] + [len(r) for r in c.get("reps") or []])
        self.n_subcols = max([len(c.get("reps") or []) for c in cols] + [1])
        cells, labels = [], []
        for r in range(nrows):
            rc = []
            for c in cols:
                if self.summary:
                    rows = c.get("summaryRows") or []
                    s = rows[r] if r < len(rows) else None
                    if s is None or _f(s.get("mean")) is None:
                        rc.append(None)
                    else:
                        sd = _f(s.get("sd"))
                        rc.append((float(s["mean"]), sd if sd is not None else 0.0, int(s.get("n") or 1)))
                else:
                    vals = []
                    for si, rep in enumerate(c.get("reps") or []):
                        v = _f(rep[r]) if r < len(rep) else None
                        if v is not None:
                            vals.append((si, v))
                    rc.append(vals)
            if all((x is None) if self.summary else (len(x) == 0) for x in rc):
                continue
            cells.append(rc)
            labels.append(titles[r] if r < len(titles) and titles[r] else f"Row {r + 1}")
        self.cells = cells
        self.row_names = labels
        self.R = len(cells)
        self.C = len(cols)

    def stats(self):
        """n, mean and within-cell sum of squares of each cell (R x C arrays)."""
        n = np.zeros((self.R, self.C))
        m = np.full((self.R, self.C), np.nan)
        ss = np.zeros((self.R, self.C))
        for r in range(self.R):
            for c in range(self.C):
                x = self.cells[r][c]
                if self.summary:
                    if x is None:
                        continue
                    mean, sd, k = x
                    n[r, c], m[r, c], ss[r, c] = k, mean, (k - 1) * sd * sd
                else:
                    v = np.array([t[1] for t in x], dtype=float)
                    if len(v):
                        n[r, c], m[r, c] = len(v), float(v.mean())
                        ss[r, c] = float(np.sum((v - v.mean()) ** 2))
        return n, m, ss


# ---------------------------------------------------------------------------
# Ordinary two-way ANOVA (Type III sums of squares)


def _effect_codes(levels):
    """Sum-to-zero coding, one column fewer than levels."""
    k = levels
    E = np.zeros((k, max(0, k - 1)))
    for i in range(k - 1):
        E[i, i] = 1
        E[k - 1, i] = -1
    return E


def _design(R, C, interaction):
    Er, Ec = _effect_codes(R), _effect_codes(C)
    rows, blocks = [], {"intercept": [0]}
    for r in range(R):
        for c in range(C):
            x = [1.0] + list(Er[r]) + list(Ec[c])
            if interaction:
                x += [a * b for a in Er[r] for b in Ec[c]]
            rows.append(x)
    X = np.array(rows)
    i = 1
    blocks["row"] = list(range(i, i + R - 1))
    i += R - 1
    blocks["col"] = list(range(i, i + C - 1))
    i += C - 1
    if interaction:
        blocks["inter"] = list(range(i, i + (R - 1) * (C - 1)))
    return X, blocks


def _wls(X, y, w):
    sw = np.sqrt(w)
    beta, *_ = np.linalg.lstsq(X * sw[:, None], y * sw, rcond=None)
    resid = y - X @ beta
    return beta, float(np.sum(w * resid * resid))


def _ordinary_fit(n, m, ss, interaction):
    R, C = n.shape
    if np.any(n == 0):
        raise ValueError("Every row and data set needs at least one value (a cell is empty).")
    X, blocks = _design(R, C, interaction)
    y, w = m.ravel(), n.ravel()
    N = int(n.sum())
    beta, rss_full = _wls(X, y, w)
    within = float(ss.sum())
    ss_res = within + rss_full
    df_res = N - X.shape[1]
    if df_res < 1:
        raise ValueError("Too few values: two-way ANOVA needs more values than cells (enter replicates).")
    ms_res = ss_res / df_res
    terms = {}
    for name in ("inter", "row", "col"):
        if name not in blocks:
            continue
        keep = [j for j in range(X.shape[1]) if j not in blocks[name]]
        _, rss = _wls(X[:, keep], y, w)
        terms[name] = (max(0.0, rss - rss_full), len(blocks[name]))
    gm = float(np.sum(w * y) / N)
    total = within + float(np.sum(w * (y - gm) ** 2))
    XtWX = X.T @ (X * w[:, None])
    cov = np.linalg.pinv(XtWX) * ms_res
    fitted = (X @ beta).reshape(R, C)
    return {"X": X, "beta": beta, "cov": cov, "fitted": fitted, "ss_res": ss_res, "df_res": df_res, "ms_res": ms_res,
            "terms": terms, "total": total, "N": N}


def _contrast(fit, L):
    """Estimate and SE of a linear combination L (R*C weights) of the fitted cell means."""
    a = L @ fit["X"]
    est = float(a @ fit["beta"])
    var = float(a @ fit["cov"] @ a)
    return est, math.sqrt(max(var, 0.0))


def _cell_vec(R, C, pairs):
    L = np.zeros(R * C)
    for (r, c), wgt in pairs:
        L[r * C + c] += wgt
    return L


# ---------------------------------------------------------------------------
# Multiple comparisons shared by the ordinary and repeated measures versions


def _families(g, mode, control):
    """Lists of comparisons. Each comparison: (label, family label, cells 1, cells 2, k means in family)."""
    R, C = g.R, g.C
    fams = []
    if mode in ("withinRows", "mainCols"):
        idx = multcomp.pairs(C, "control" if control is not None else "all", control or 0)
        if mode == "withinRows":
            for r in range(R):
                fams.append((g.row_names[r], [(g.col_names[i], g.col_names[j], i, j, [(r, i)], [(r, j)]) for i, j in idx], C))
        else:
            fams.append(("Column factor", [(g.col_names[i], g.col_names[j], i, j, [(r, i) for r in range(R)], [(r, j) for r in range(R)]) for i, j in idx], C))
    elif mode in ("withinCols", "mainRows"):
        idx = multcomp.pairs(R, "control" if control is not None else "all", control or 0)
        if mode == "withinCols":
            for c in range(C):
                fams.append((g.col_names[c], [(g.row_names[i], g.row_names[j], i, j, [(i, c)], [(j, c)]) for i, j in idx], R))
        else:
            fams.append(("Row factor", [(g.row_names[i], g.row_names[j], i, j, [(i, c) for c in range(C)], [(j, c) for c in range(C)]) for i, j in idx], R))
    elif mode == "cells":
        cells = [(r, c) for r in range(R) for c in range(C)]
        names = [f"{g.row_names[r]}:{g.col_names[c]}" for r, c in cells]
        idx = multcomp.pairs(len(cells))
        fams.append(("All cells", [(names[i], names[j], i, j, [cells[i]], [cells[j]]) for i, j in idx], len(cells)))
    return fams


def _mc_tabs(fams_done, method, alpha, level, ls_label):
    """Result tabs: one section per family. When every family has one comparison they
    are reported as one family, labelled by the comparison."""
    single = all(len(f[1]) == 1 for f in fams_done) and len(fams_done) > 1
    n_fam = 1 if single else len(fams_done)
    per = len(fams_done) if single else (len(fams_done[0][1]) if fams_done else 0)
    has_ci = method != "holmSidak"
    stat = "q" if method == "tukey" else "t"
    cols = ["Comparison", f"{ls_label}diff."]
    if has_ci:
        cols.append(f"{level * 100:.2f}% CI of diff.")
    cols += ["Below threshold?", "Summary", "Adjusted P Value"]
    rows = [row("Number of families", n_fam, fmt="int"),
            row("Number of comparisons per family", per, fmt="int"),
            row("Alpha", f"{alpha:g}", fmt="text"),
            row(LABELS[method], section=True)]
    dcols = ["Test details", f"{ls_label}Mean 1", f"{ls_label}Mean 2", f"{ls_label}Mean diff.", "SE of diff.", "N1", "N2", stat, "DF"]
    drows = []
    groups = []
    if single:
        c0 = fams_done[0][1][0]
        groups.append((f"{c0['a']} - {c0['b']}", [(fam, cmp[0]) for fam, cmp in fams_done], True))
    else:
        for fam, cmps in fams_done:
            groups.append((fam, [(None, c) for c in cmps], False))
    for head, items, by_family in groups:
        rows.append(row(head, section=True))
        drows.append(row(head, section=True))
        for fam, c in items:
            label = fam if by_family else f"{c['a']} vs. {c['b']}"
            cells = [s4(c["diff"])]
            fmts = ["text"]
            if has_ci:
                cells.append(f"{s4(c['lo'])} to {s4(c['hi'])}")
                fmts.append("text")
            cells += ["Yes" if c["p"] < alpha else "No", p_summary(c["p"]), p_text(c["p"])]
            fmts += ["text", "text", "text"]
            rows.append(row_cells(label, cells, fmts))
            st = c.get("q") if stat == "q" else abs(c["t"])
            drows.append(row_cells(label, [num(c["m1"]), num(c["m2"]), num(c["diff"]), num(c["se"]), c["n1"], c["n2"], num(st), num(c["df"])],
                                   ["sig4", "sig4", "sig4", "sig4", "int", "int", "sig4", "df"]))
    return [{"title": "Multiple comparisons", "columns": cols, "rows": rows},
            {"title": "Test details", "columns": dcols, "rows": drows}]


def _run_families(fams, method, alpha, level, comp_fn):
    """comp_fn(cells1, cells2) -> dict(m1, m2, diff, se, df, n1, n2)."""
    if method == "dunnett" and fams and len(fams[0][1]) == 1:
        method = "sidak"
    single = all(len(f[1]) == 1 for f in fams) and len(fams) > 1
    done = []
    if single:
        base = []
        for fam, cmps, k in fams:
            a, b, i, j, c1, c2 = cmps[0]
            base.append(dict(comp_fn(c1, c2), i=i, j=j, a=a, b=b))
        m = "sidak" if method in ("tukey", "dunnett") else method
        out = multcomp.compare(base, m, 2, alpha, level)
        done = [(fams[x][0], [out[x]]) for x in range(len(fams))]
        return done, m
    for fam, cmps, k in fams:
        base = [dict(comp_fn(c1, c2), i=i, j=j, a=a, b=b) for a, b, i, j, c1, c2 in cmps]
        done.append((fam, multcomp.compare(base, method, k, alpha, level)))
    return done, method


# ---------------------------------------------------------------------------


def _summary_rows(title, sources, alpha, eps=None):
    cols = ["Source of Variation", "% of total variation", "P value", "P value summary", "Significant?"]
    if eps is not None:
        cols.append("Geisser-Greenhouse's epsilon")
    rows = []
    for label, pct, p, e in sources:
        cells = [num(pct), p_text(p), p_summary(p), "Yes" if p is not None and p < alpha else "No"]
        fmts = ["sig4", "text", "text", "text"]
        if eps is not None:
            cells.append(num(e) if e is not None else "")
            fmts.append("sig4" if e is not None else "text")
        rows.append(row_cells(label, cells, fmts))
    return {"title": title, "columns": cols, "rows": rows}


def _diff_rows(title, name1, name2, m1, m2, se, df, level, prefix="Predicted (LS) mean"):
    d = m1 - m2
    tc = float(stats.t.ppf(0.5 + level / 2, df))
    return [row(title, section=True),
            row(f"{prefix} of {name1}", num(m1), fmt="sig4"),
            row(f"{prefix} of {name2}", num(m2), fmt="sig4"),
            row("Difference between " + ("predicted means" if prefix.startswith("Predicted") else "means"), num(d), fmt="sig4"),
            row("SE of difference", num(se), fmt="sig4"),
            row(f"{level * 100:g}% CI of difference", f"{s4(d - tc * se)} to {s4(d + tc * se)}", fmt="text")]


def _method(params):
    m = params.get("posttest", "sidak")
    return None if m in (None, "none") else m


def _control(params):
    if params.get("compareTo") == "control":
        return int(params.get("control", 0))
    return None


def _ordinary(g, params):
    alpha = float(params.get("alpha", 0.05))
    level = 1 - alpha
    interaction = bool(params.get("interaction", True))
    n, m, ss = g.stats()
    if g.R < 2 or g.C < 2:
        raise ValueError("Two-way ANOVA needs at least two rows and two data sets.")
    fit = _ordinary_fit(n, m, ss, interaction)
    R, C = g.R, g.C
    dfr = fit["df_res"]
    msr = fit["ms_res"]
    total = fit["total"]
    names = {"inter": "Interaction", "row": "Row Factor", "col": "Column Factor"}
    src, tab = [], []
    values = {}
    for key in ("inter", "row", "col"):
        if key not in fit["terms"]:
            continue
        s, d = fit["terms"][key]
        F = (s / d) / msr if msr > 0 else math.inf
        p = float(stats.f.sf(F, d, dfr))
        src.append((names[key], 100 * s / total if total > 0 else None, p, None))
        tab.append((names[key], s, d, s / d, _fcell(F, d, dfr), _p_cell(p)))
        values[key] = {"p": p, "F": F, "ss": s, "df": d}
    tab.append(("Residual", fit["ss_res"], dfr, msr, None, None))
    tab.append(("Total", total, fit["N"] - 1, None, None, None))
    table = _anova_table(tab)
    table["columns"][1] = "SS (Type III)"

    rows = [row("Table Analyzed", g.table_name, fmt="text"),
            row("Two-way ANOVA", "Ordinary" + ("" if interaction else ", main effects only"), fmt="text"),
            row("Alpha", f"{alpha:g}", fmt="text")]
    fitted = fit["fitted"]
    if C == 2:
        L1 = _cell_vec(R, C, [((r, 0), 1 / R) for r in range(R)])
        L2 = _cell_vec(R, C, [((r, 1), 1 / R) for r in range(R)])
        e1, _ = _contrast(fit, L1)
        e2, _ = _contrast(fit, L2)
        _, se = _contrast(fit, L1 - L2)
        rows += _diff_rows("Difference between column means", g.col_names[0], g.col_names[1], e1, e2, se, dfr, level)
    if R == 2:
        L1 = _cell_vec(R, C, [((0, c), 1 / C) for c in range(C)])
        L2 = _cell_vec(R, C, [((1, c), 1 / C) for c in range(C)])
        e1, _ = _contrast(fit, L1)
        e2, _ = _contrast(fit, L2)
        _, se = _contrast(fit, L1 - L2)
        rows += _diff_rows("Difference between row means", g.row_names[0], g.row_names[1], e1, e2, se, dfr, level)
    if R == 2 and C == 2 and interaction:
        d1, d2 = fitted[0, 0] - fitted[0, 1], fitted[1, 0] - fitted[1, 1]
        L = _cell_vec(R, C, [((0, 0), 1), ((0, 1), -1), ((1, 0), -1), ((1, 1), 1)])
        est, se = _contrast(fit, L)
        tc = float(stats.t.ppf(0.5 + level / 2, dfr))
        rows += [row("Interaction CI", section=True),
                 row("Mean diff, A1 - B1", num(d1), fmt="sig4"),
                 row("Mean diff, A2 - B2", num(d2), fmt="sig4"),
                 row("(A1 - B1) - (A2 - B2)", num(est), fmt="sig4"),
                 row(f"{level * 100:g}% CI of difference", f"{s4(est - tc * se)} to {s4(est + tc * se)}", fmt="text"),
                 row("(B1 - A1) - (B2 - A2)", num(-est), fmt="sig4"),
                 row(f"{level * 100:g}% CI of difference", f"{s4(-est - tc * se)} to {s4(-est + tc * se)}", fmt="text")]
    rows += [row("Data summary", section=True),
             row("Number of columns (Column Factor)", C, fmt="int"),
             row("Number of rows (Row Factor)", R, fmt="int"),
             row("Number of values", fit["N"], fmt="int")]
    summary = _summary_rows("Source of variation", src, alpha)
    tabs = [{"title": "Two-way ANOVA", "columns": ["", ""], "rows": rows}, summary, table]

    method = _method(params)
    mode = params.get("compare", "withinRows")
    control = _control(params)
    if method == "dunnett" and control is None:
        control = 0
    if method and mode != "none":
        def comp(c1, c2):
            L1 = _cell_vec(R, C, [(rc, 1 / len(c1)) for rc in c1])
            L2 = _cell_vec(R, C, [(rc, 1 / len(c2)) for rc in c2])
            e1, _ = _contrast(fit, L1)
            e2, _ = _contrast(fit, L2)
            _, se = _contrast(fit, L1 - L2)
            n1 = int(sum(n[r, c] for r, c in c1))
            n2 = int(sum(n[r, c] for r, c in c2))
            return {"m1": e1, "m2": e2, "diff": e1 - e2, "se": se if se > 0 else 1e-300, "df": dfr, "n1": n1, "n2": n2}
        fams = _families(g, mode, control)
        if fams:
            done, used = _run_families(fams, method, alpha, level, comp)
            tabs += _mc_tabs(done, used, alpha, level, "Predicted (LS) ")
            values["comparisons"] = [{"family": f, "a": c["a"], "b": c["b"], "p": num(c["p"]), "diff": num(c["diff"])} for f, cs in done for c in cs]
    values["cellMeans"] = [[num(x) for x in r] for r in m.tolist()]
    return {"tabs": tabs, "values": values}


# ---------------------------------------------------------------------------
# Repeated measures (split-plot) two-way ANOVA


def _gg(S):
    k = S.shape[0]
    if k < 3:
        return 1.0
    C = np.eye(k) - np.ones((k, k)) / k
    D = C @ S @ C
    den = (k - 1) * np.sum(D * D)
    e = float(np.trace(D) ** 2 / den) if den > 0 else 1.0
    return min(1.0, max(1 / (k - 1), e))


def _rm_groups(g, matching):
    """Subjects grouped by the factor that is not repeated.

    stacked: each subcolumn of a data set is one subject measured down the rows
             (between factor = columns, repeated factor = rows).
    rows:    subcolumn s of every data set in a row is one subject
             (between factor = rows, repeated factor = columns).
    Returns list over between levels of arrays n_subjects x within levels, and the number
    of subjects dropped for a missing value.
    """
    if g.summary:
        raise ValueError("Repeated measures needs the individual values, not mean/SD/N.")
    groups, dropped = [], 0
    S = g.n_subcols
    if matching == "stacked":
        for c in range(g.C):
            subs = []
            for s in range(S):
                vals = []
                for r in range(g.R):
                    v = dict(g.cells[r][c]).get(s)
                    vals.append(v)
                if all(v is None for v in vals):
                    continue
                if any(v is None for v in vals):
                    dropped += 1
                    continue
                subs.append(vals)
            groups.append(np.array(subs, dtype=float).reshape(-1, g.R))
    else:
        for r in range(g.R):
            subs = []
            for s in range(S):
                vals = [dict(g.cells[r][c]).get(s) for c in range(g.C)]
                if all(v is None for v in vals):
                    continue
                if any(v is None for v in vals):
                    dropped += 1
                    continue
                subs.append(vals)
            groups.append(np.array(subs, dtype=float).reshape(-1, g.C))
    for i, x in enumerate(groups):
        if len(x) < 1:
            raise ValueError("Each group needs at least one subject with no missing values.")
    return groups, dropped


def _repeated(g, params):
    alpha = float(params.get("alpha", 0.05))
    level = 1 - alpha
    matching = params.get("matching", "stacked")
    sphericity = bool(params.get("sphericity", False))
    if g.R < 2 or g.C < 2:
        raise ValueError("Two-way ANOVA needs at least two rows and two data sets.")
    groups, dropped = _rm_groups(g, matching)
    a = len(groups)
    b = groups[0].shape[1]
    ns = np.array([len(x) for x in groups], dtype=float)
    N = int(ns.sum())
    if N - a < 1:
        raise ValueError("Repeated measures two-way ANOVA needs at least two subjects in one group.")
    allv = np.vstack(groups)
    gm = float(allv.mean())
    sst = float(np.sum((allv - gm) ** 2))
    gmeans = np.array([x.mean() for x in groups])
    ss_a = float(np.sum(ns * b * (gmeans - gm) ** 2))
    ss_subj = float(b * np.sum((allv.mean(axis=1) - gm) ** 2))
    ss_sa = ss_subj - ss_a
    wmeans = allv.mean(axis=0)
    ss_b = float(N * np.sum((wmeans - gm) ** 2))
    cellm = np.array([x.mean(axis=0) for x in groups])  # a x b
    ss_cells = float(np.sum(ns[:, None] * (cellm - gm) ** 2))
    ss_ab = ss_cells - ss_a - ss_b
    ss_res = sst - ss_subj - ss_b - ss_ab
    df_a, df_sa, df_b, df_ab = a - 1, N - a, b - 1, (a - 1) * (b - 1)
    df_res = df_sa * df_b
    if df_res < 1 or ss_res <= 0:
        raise ValueError("No residual variation, so repeated measures ANOVA is not possible.")
    ms_a, ms_sa, ms_b, ms_ab, ms_res = ss_a / df_a, (ss_sa / df_sa), ss_b / df_b, (ss_ab / df_ab), ss_res / df_res
    Sp = sum((x - x.mean(axis=0)).T @ (x - x.mean(axis=0)) for x in groups) / df_sa
    eps = _gg(np.atleast_2d(Sp))
    e = 1.0 if sphericity else eps
    F_ab, F_b, F_a, F_s = ms_ab / ms_res, ms_b / ms_res, ms_a / ms_sa, ms_sa / ms_res
    p_ab = float(stats.f.sf(F_ab, df_ab * e, df_res * e))
    p_b = float(stats.f.sf(F_b, df_b * e, df_res * e))
    p_a = float(stats.f.sf(F_a, df_a, df_sa))
    p_s = float(stats.f.sf(F_s, df_sa, df_res))
    # Which of rows and columns is repeated
    rows_repeated = matching == "stacked"
    lab_w = "Row Factor" if rows_repeated else "Column Factor"
    lab_b = "Column Factor" if rows_repeated else "Row Factor"
    show_eps = None if sphericity else eps
    src = [("Row Factor x Column Factor", 100 * ss_ab / sst, p_ab, show_eps),
           (lab_w, 100 * ss_b / sst, p_b, show_eps)]
    tabrows = [("Row Factor x Column Factor", ss_ab, df_ab, ms_ab, _fcell(F_ab, df_ab * e, df_res * e), _p_cell(p_ab)),
               (lab_w, ss_b, df_b, ms_b, _fcell(F_b, df_b * e, df_res * e), _p_cell(p_b))]
    b_row = (lab_b, ss_a, df_a, ms_a, _fcell(F_a, df_a, df_sa), _p_cell(p_a))
    if rows_repeated:
        src.append((lab_b, 100 * ss_a / sst, p_a, None))
        tabrows.append(b_row)
    else:
        src.insert(1, (lab_b, 100 * ss_a / sst, p_a, None))
        tabrows.insert(1, b_row)
    src.append(("Subject", 100 * ss_sa / sst, p_s, None))
    tabrows += [("Subject", ss_sa, df_sa, ms_sa, _fcell(F_s, df_sa, df_res), _p_cell(p_s)),
                ("Residual", ss_res, df_res, ms_res, None, None)]
    summary = _summary_rows("Source of variation", src, alpha, eps=(eps if not sphericity else None))
    table = _anova_table(tabrows)

    rows = [row("Table Analyzed", g.table_name, fmt="text"),
            row("Two-way RM ANOVA", "Matching: " + ("Stacked" if rows_repeated else "Across row"), fmt="text"),
            row("Assume sphericity?", "Yes" if sphericity else "No", fmt="text"),
            row("Alpha", f"{alpha:g}", fmt="text")]
    # Differences between the two levels of a factor, when it has two
    names_b = g.col_names if rows_repeated else g.row_names
    names_w = g.row_names if rows_repeated else g.col_names
    tc = None
    if a == 2:
        se = math.sqrt(ms_sa * (1 / (ns[0] * b) + 1 / (ns[1] * b)))
        rows += _diff_rows(f"Difference between {'column' if rows_repeated else 'row'} means", names_b[0], names_b[1],
                           float(gmeans[0]), float(gmeans[1]), se, df_sa, level, prefix="Mean")
    if b == 2:
        se = math.sqrt(2 * ms_res / N)
        rows += _diff_rows(f"Difference between {'row' if rows_repeated else 'column'} means", names_w[0], names_w[1],
                           float(wmeans[0]), float(wmeans[1]), se, df_res, level, prefix="Mean")
    rows += [row("Data summary", section=True),
             row("Number of columns (Column Factor)", g.C, fmt="int"),
             row("Number of rows (Row Factor)", g.R, fmt="int"),
             row("Number of subjects (Subject)", N, fmt="int"),
             row("Subjects skipped (a value missing)", dropped, fmt="int")]
    tabs = [{"title": "Two-way RM ANOVA", "columns": ["", ""], "rows": rows}, summary, table]
    values = {"inter": {"p": p_ab, "F": F_ab}, "epsilon": eps}

    method = _method(params)
    mode = params.get("compare", "withinRows")
    if mode not in ("withinRows", "withinCols", "none"):
        mode = "withinRows"
    control = _control(params)
    if method == "dunnett" and control is None:
        control = 0
    if method and mode != "none":
        pooled_ms = (ss_sa + ss_res) / (df_sa + df_res)
        sat_df = (ms_sa + (b - 1) * ms_res) ** 2 / (ms_sa ** 2 / df_sa + ((b - 1) * ms_res) ** 2 / df_res)

        def to_gw(rc):
            r, c = rc
            return (c, r) if rows_repeated else (r, c)  # (between level, within level)

        def comp(c1, c2):
            (g1, w1), (g2, w2) = to_gw(c1[0]), to_gw(c2[0])
            x1, x2 = groups[g1][:, w1], groups[g2][:, w2]
            m1, m2 = float(x1.mean()), float(x2.mean())
            n1, n2 = len(x1), len(x2)
            if g1 != g2 and w1 == w2:  # between subjects, at one level of the repeated factor
                if sphericity:
                    se, df = math.sqrt(pooled_ms * (1 / n1 + 1 / n2)), sat_df
                else:
                    v1 = float(np.var(x1, ddof=1)) if n1 > 1 else 0.0
                    v2 = float(np.var(x2, ddof=1)) if n2 > 1 else 0.0
                    se = math.sqrt(v1 / n1 + v2 / n2)
                    den = (v1 / n1) ** 2 / max(n1 - 1, 1) + (v2 / n2) ** 2 / max(n2 - 1, 1)
                    df = (se ** 4 / den) if den > 0 else n1 + n2 - 2
            else:  # within subjects, same group
                if sphericity:
                    se, df = math.sqrt(ms_res * (1 / n1 + 1 / n2)), df_res
                else:
                    d = x1 - x2
                    se = float(np.std(d, ddof=1) / math.sqrt(n1)) if n1 > 1 else 0.0
                    df = n1 - 1
            return {"m1": m1, "m2": m2, "diff": m1 - m2, "se": se if se > 0 else 1e-300, "df": df, "n1": n1, "n2": n2}

        fams = _families(g, mode, control)
        done, used = _run_families(fams, method, alpha, level, comp)
        tabs += _mc_tabs(done, used, alpha, level, "")
        values["comparisons"] = [{"family": f, "a": c["a"], "b": c["b"], "p": num(c["p"]), "diff": num(c["diff"])} for f, cs in done for c in cs]
    return {"tabs": tabs, "values": values}


def run(data, params):
    g = Grouped(data)
    if params.get("matching", "none") in ("stacked", "rows"):
        if params.get("fit") == "mixed":
            from .mixed import two_way
            return two_way(g, params)
        return _repeated(g, params)
    return _ordinary(g, params)


# ---------------------------------------------------------------------------
# Multiple t tests, one per row


def _bh_q(p):
    p = np.asarray(p, dtype=float)
    m = len(p)
    order = np.argsort(p)
    q = np.empty(m)
    running = 1.0
    for rank in range(m - 1, -1, -1):
        i = order[rank]
        running = min(running, p[i] * m / (rank + 1))
        q[i] = running
    return q


def _bky_q(p, Q):
    """q values for the two-stage method at the chosen Q: the BH q value scaled by
    (1 + Q) times the estimated fraction of true null hypotheses, so that a row is a
    discovery exactly when its q value is at most Q."""
    p = np.asarray(p, dtype=float)
    m = len(p)
    bh = _bh_q(p)
    r1 = int(np.sum(bh <= Q / (1 + Q)))
    m0 = m - r1 if r1 < m else 1
    return np.minimum(1.0, bh * (1 + Q) * m0 / m)


def run_multiple_t(data, params):
    g = Grouped(data)
    if g.C != 2:
        raise ValueError("Multiple t tests compare exactly two data sets. Tick two.")
    test = params.get("test", "unpaired")  # unpaired | welch | paired | mannWhitney
    method = params.get("correction", "bky")  # bky | bh | by | holmSidak | sidak | bonferroni | none
    Q = float(params.get("Q", 0.01))
    alpha = float(params.get("alpha", 0.05))
    n_, m_, ss_ = g.stats()
    res = []
    for r in range(g.R):
        name = g.row_names[r]
        if g.summary:
            a, b = g.cells[r]
            if a is None or b is None or a[2] < 2 or b[2] < 2:
                res.append(None)
                continue
            (m1, s1, n1), (m2, s2, n2) = a, b
            v1, v2 = s1 * s1, s2 * s2
        else:
            x1 = np.array([v for _, v in g.cells[r][0]], dtype=float)
            x2 = np.array([v for _, v in g.cells[r][1]], dtype=float)
            if test == "paired":
                d1, d2 = dict(g.cells[r][0]), dict(g.cells[r][1])
                keys = [k for k in d1 if k in d2]
                x1 = np.array([d1[k] for k in keys], dtype=float)
                x2 = np.array([d2[k] for k in keys], dtype=float)
            n1, n2 = len(x1), len(x2)
            if n1 < 2 or n2 < 2:
                res.append(None)
                continue
            m1, m2 = float(x1.mean()), float(x2.mean())
            v1, v2 = float(np.var(x1, ddof=1)), float(np.var(x2, ddof=1))
        diff = m1 - m2
        if test == "paired" and not g.summary:
            d = x1 - x2
            se = float(np.std(d, ddof=1) / math.sqrt(len(d)))
            df = len(d) - 1
            p = float(2 * stats.t.sf(abs(diff / se), df)) if se > 0 else 0.0
        elif test == "mannWhitney" and not g.summary:
            p = float(stats.mannwhitneyu(x1, x2, alternative="two-sided", method="auto").pvalue)
            se, df = None, None
        elif test == "welch":
            se = math.sqrt(v1 / n1 + v2 / n2)
            df = se ** 4 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1)) if se > 0 else n1 + n2 - 2
            p = float(2 * stats.t.sf(abs(diff / se), df)) if se > 0 else 0.0
        else:
            sp = ((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2)
            se = math.sqrt(sp * (1 / n1 + 1 / n2))
            df = n1 + n2 - 2
            p = float(2 * stats.t.sf(abs(diff / se), df)) if se > 0 else 0.0
        res.append({"name": name, "m1": m1, "m2": m2, "diff": diff, "se": se, "df": df,
                    "t": abs(diff / se) if se else None, "p": p})
    ok = [x for x in res if x is not None]
    if not ok:
        raise ValueError("No row has at least two values in each data set.")
    ps = np.array([x["p"] for x in ok])
    mcount = len(ps)
    fdr = method in ("bky", "bh", "by")
    if method == "bky":
        adj = _bky_q(ps, Q)
        disc = adj <= Q
    elif method == "bh":
        adj = _bh_q(ps)
        disc = adj <= Q
    elif method == "by":
        c = float(np.sum(1 / np.arange(1, mcount + 1)))
        adj = np.minimum(1, _bh_q(ps) * c)
        disc = adj <= Q
    else:
        if method == "bonferroni":
            adj = np.minimum(1, ps * mcount)
        elif method == "sidak":
            adj = 1 - (1 - ps) ** mcount
        elif method == "holmSidak":
            order = np.argsort(ps)
            adj = np.empty(mcount)
            running = 0.0
            for rank, i in enumerate(order):
                running = max(running, 1 - (1 - ps[i]) ** (mcount - rank))
                adj[i] = min(1.0, running)
        else:
            adj = ps.copy()
        disc = adj < alpha
    for x, a_, d_ in zip(ok, adj, disc):
        x["adj"], x["disc"] = float(a_), bool(d_)
    n1t, n2t = g.col_names
    cols = ["Row", "Discovery?" if fdr else "Significant?", "P value", f"Mean of {n1t}", f"Mean of {n2t}", "Difference",
            "SE of difference", "t ratio", "df", "q value" if fdr else "Adjusted P value"]
    rows = []
    for x in res:
        if x is None:
            continue
        rows.append(row_cells(x["name"], ["Yes" if x["disc"] else "No", f"{x['p']:.6f}", num(x["m1"]), num(x["m2"]), num(x["diff"]),
                                          num(x["se"]), num(x["t"]), num(x["df"]), f"{x['adj']:.6f}" if fdr else p_text(x["adj"])],
                              ["text", "text", "sig4", "sig4", "sig4", "sig4", "sig4", "df", "text"]))
    test_name = {"unpaired": "Unpaired t test (equal SD)", "welch": "Welch t test (unequal SD)", "paired": "Paired t test",
                 "mannWhitney": "Mann-Whitney test"}.get(test, test)
    corr_name = {"bky": f"False discovery rate, two-stage step-up (Benjamini, Krieger and Yekutieli), Q = {Q * 100:g}%",
                 "bh": f"False discovery rate (Benjamini and Hochberg), Q = {Q * 100:g}%",
                 "by": f"False discovery rate (Benjamini and Yekutieli), Q = {Q * 100:g}%",
                 "holmSidak": f"Holm-Šídák, alpha = {alpha:g}", "sidak": f"Šídák, alpha = {alpha:g}",
                 "bonferroni": f"Bonferroni, alpha = {alpha:g}", "none": f"None (each P value compared with {alpha:g})"}[method]
    n_disc = int(sum(1 for x in ok if x["disc"]))
    info = [row("Table Analyzed", data.get("tableName", ""), fmt="text"),
            row("Test", test_name, fmt="text"),
            row("Multiple comparisons", corr_name, fmt="text"),
            row("Number of rows tested", len(ok), fmt="int"),
            row("Discoveries" if fdr else "Significant rows", n_disc, fmt="int")]
    tabs = [{"title": "Results for each row", "columns": cols, "rows": rows},
            {"title": "Volcano plot", "columns": [], "rows": [], "chart": "volcano"},
            {"title": "Summary", "columns": ["", ""], "rows": info}]
    volcano = [{"row": x["name"], "diff": x["diff"], "p": x["p"], "disc": x["disc"]} for x in ok]
    # For significance brackets on grouped graphs (0.20): one comparison per row, judged by the adjusted P (or q).
    comps = [{"family": x["name"], "a": n1t, "b": n2t, "p": num(x["adj"]), "diff": num(x["diff"])} for x in ok]
    return {"tabs": tabs, "values": {"volcano": volcano, "volcanoTitle": f"Difference ({n1t} - {n2t})", "comparisons": comps, "alphaUsed": Q if fdr else alpha}}
