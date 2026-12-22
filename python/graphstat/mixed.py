"""Mixed-effects model for repeated measures with missing values.

Model: y = X b + u[subject] + e, with u ~ N(0, s_u^2) and e ~ N(0, s_e^2)
(a random intercept for each subject, which is compound symmetry), fit by REML.
Fixed effects use cell means; each effect is tested with a Wald F test.
Denominator degrees of freedom follow the containment rule: an effect that
changes within subjects is tested against N - rank([X, Z]), an effect between
subjects against (number of subjects) - (number of between-subject groups).
With no missing values this gives the same F and P as repeated measures ANOVA
that assumes sphericity.
"""
import math

import numpy as np
from scipy import optimize, stats

from . import multcomp
from ._util import num, p_summary, row, row_cells
from .multcomp import p_text, s4


class MixedFit:
    def __init__(self, y, X, subj):
        self.y = np.asarray(y, float)
        self.X = np.asarray(X, float)
        self.subj = np.asarray(subj)
        self.ids = list(dict.fromkeys(self.subj.tolist()))
        self.groups = [np.where(self.subj == s)[0] for s in self.ids]
        self.N, self.p = self.X.shape
        if np.linalg.matrix_rank(self.X) < self.p:
            raise ValueError("Every combination of the factors needs at least one value.")
        if self.N - self.p < 1:
            raise ValueError("Not enough values to fit the mixed-effects model.")
        self._fit()

    def _parts(self, theta):
        XtWX = np.zeros((self.p, self.p))
        XtWy = np.zeros(self.p)
        logdet = 0.0
        for g in self.groups:
            n = len(g)
            c = theta / (1 + n * theta)
            Xi, yi = self.X[g], self.y[g]
            sx, sy = Xi.sum(axis=0), yi.sum()
            XtWX += Xi.T @ Xi - c * np.outer(sx, sx)
            XtWy += Xi.T @ yi - c * sx * sy
            logdet += math.log1p(n * theta)
        beta = np.linalg.solve(XtWX, XtWy)
        Q = 0.0
        for g in self.groups:
            n = len(g)
            c = theta / (1 + n * theta)
            r = self.y[g] - self.X[g] @ beta
            Q += float(r @ r - c * r.sum() ** 2)
        return beta, XtWX, Q, logdet

    def _nll(self, theta):
        beta, XtWX, Q, logdet = self._parts(theta)
        dfr = self.N - self.p
        if Q <= 0:
            return 1e300
        s2 = Q / dfr
        sign, ld = np.linalg.slogdet(XtWX)
        return 0.5 * (dfr * math.log(s2) + logdet + ld)

    def _fit(self):
        best = (self._nll(0.0), 0.0)
        res = optimize.minimize_scalar(lambda t: self._nll(math.exp(t)), bounds=(-25, 12), method="bounded",
                                       options={"xatol": 1e-10})
        if res.fun < best[0]:
            best = (res.fun, math.exp(res.x))
        self.theta = best[1]
        beta, XtWX, Q, _ = self._parts(self.theta)
        self.beta = beta
        self.s2e = Q / (self.N - self.p)
        self.s2u = self.theta * self.s2e
        self.cov = self.s2e * np.linalg.inv(XtWX)
        Z = np.zeros((self.N, len(self.groups)))
        for j, g in enumerate(self.groups):
            Z[g, j] = 1
        self.df_within = self.N - int(np.linalg.matrix_rank(np.hstack([self.X, Z])))
        self.n_subj = len(self.groups)
        self.reml = -res.fun if res.fun < 1e299 else None

    def wald(self, L):
        L = np.atleast_2d(np.asarray(L, float))
        Lb = L @ self.beta
        M = L @ self.cov @ L.T
        q = int(np.linalg.matrix_rank(L))
        F = float(Lb @ np.linalg.pinv(M) @ Lb) / q
        return F, q


def _effects_contrasts(a, b):
    """Cell-means contrasts (a x b cells, row-major: between level i, within level j)."""
    Ca = np.hstack([np.eye(a - 1), -np.ones((a - 1, 1))]) if a > 1 else np.zeros((0, 1))
    Cb = np.hstack([np.eye(b - 1), -np.ones((b - 1, 1))]) if b > 1 else np.zeros((0, 1))
    LA = np.kron(Ca, np.ones((1, b)) / b)
    LB = np.kron(np.ones((1, a)) / a, Cb)
    LAB = np.kron(Ca, Cb)
    return LA, LB, LAB


def _fixed_table(effects, alpha):
    rows = []
    for name, F, d1, d2, p in effects:
        rows.append(row_cells(name, [f"F ({d1}, {d2}) = {s4(F)}", num(p), p_summary(p), "Yes" if p < alpha else "No"],
                              ["text", "p", "text", "text"]))
    return {"title": "Fixed effects (type III)",
            "columns": ["Fixed effects (type III)", "F (DFn, DFd)", "P value", "P value summary", f"Significant (P < {alpha:g})?"],
            "rows": rows}


def _random_rows(fit):
    return [
        row("Random effects", section=True),
        row("SD of subjects", num(math.sqrt(max(fit.s2u, 0.0))), fmt="sig4"),
        row("Variance of subjects", num(fit.s2u), fmt="sig4"),
        row("SD of residual", num(math.sqrt(fit.s2e)), fmt="sig4"),
        row("Variance of residual", num(fit.s2e), fmt="sig4"),
        row("Was the matching effective?", section=True),
        row("Chi-square, df", f"{s4(_lr_matching(fit))}, 1", fmt="text"),
        row("P value", num(_lr_p(fit)), fmt="p"),
        row("Is there significant matching (P < 0.05)?", "Yes" if _lr_p(fit) < 0.05 else "No", fmt="text"),
    ]


def _lr_matching(fit):
    """Likelihood ratio (REML) for the subject variance against a model with none."""
    l0 = -fit._nll(0.0)
    l1 = -fit._nll(fit.theta)
    return max(0.0, 2 * (l1 - l0))


def _lr_p(fit):
    # The null value sits on the edge of the parameter space: half the chi-square(1) tail.
    chi = _lr_matching(fit)
    return float(0.5 * stats.chi2.sf(chi, 1)) if chi > 0 else 1.0


def _comparisons(fit, cells, labels, pairs_, method, k, alpha, level, df):
    base = []
    for i, j in pairs_:
        ci, cj = cells[i], cells[j]
        L = np.zeros(fit.p)
        L[ci] += 1
        L[cj] -= 1
        se = math.sqrt(max(float(L @ fit.cov @ L), 1e-300))
        base.append({"i": i, "j": j, "m1": float(fit.beta[ci]), "m2": float(fit.beta[cj]),
                     "diff": float(fit.beta[ci] - fit.beta[cj]), "se": se, "df": df, "n1": None, "n2": None})
    return multcomp.compare(base, method, k, alpha, level)


# ---------------------------------------------------------------------------
# One-way (column table, rows = subjects)


def one_way(data, params):
    cols = data["columns"]
    aligned = [c.get("aligned") for c in cols]
    if any(a is None for a in aligned):
        raise ValueError("A mixed-effects model needs the individual values, not mean/SD/N.")
    k = len(cols)
    if k < 2:
        raise ValueError("A mixed-effects model needs at least two data sets.")
    names = [c["title"] for c in cols]
    y, ti, si = [], [], []
    nrows = max(len(a) for a in aligned)
    for r in range(nrows):
        for j, a in enumerate(aligned):
            v = a[r] if r < len(a) else None
            if v is None or (isinstance(v, float) and math.isnan(v)):
                continue
            y.append(float(v))
            ti.append(j)
            si.append(r)
    X = np.zeros((len(y), k))
    X[np.arange(len(y)), ti] = 1
    fit = MixedFit(y, X, si)
    alpha = float(params.get("alpha", 0.05))
    level = 1 - alpha
    L = np.hstack([np.eye(k - 1), -np.ones((k - 1, 1))])
    F, q = fit.wald(L)
    d2 = fit.df_within
    if d2 < 1:
        raise ValueError("Not enough values to fit the mixed-effects model.")
    p = float(stats.f.sf(F, q, d2))
    missing = sum(1 for r in range(nrows) for a in aligned
                  if (a[r] if r < len(a) else None) is None) - sum(
        k for r in range(nrows) if all((a[r] if r < len(a) else None) is None for a in aligned))
    rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Analysis", "Mixed-effects model (REML)", fmt="text"),
        row("Assume sphericity?", "Yes (compound symmetry)", fmt="text"),
        row("Fixed effects (type III)", section=True),
        row("Treatment", f"F ({q}, {d2}) = {s4(F)}", fmt="text"),
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row(f"Statistically significant (P < {alpha:g})?", "Yes" if p < alpha else "No", fmt="text"),
    ] + _random_rows(fit) + [
        row("Data summary", section=True),
        row("Number of treatments (columns)", k, fmt="int"),
        row("Number of subjects (rows)", fit.n_subj, fmt="int"),
        row("Number of values", fit.N, fmt="int"),
        row("Number of missing values", max(missing, 0), fmt="int"),
    ]
    means = {"title": "Estimated means", "columns": ["", "Mean", "SE"],
             "rows": [row_cells(n, [num(fit.beta[j]), num(math.sqrt(fit.cov[j, j]))], ["sig4", "sig4"]) for j, n in enumerate(names)]}
    extra = [means, _fixed_table([("Treatment", F, q, d2, p)], alpha)]
    pt = params.get("posttest", "tukey")
    comps = []
    if pt and pt != "none":
        method = "tukey" if pt == "gamesHowell" else pt
        mode = params.get("compare", "all")
        control = int(params.get("control", 0))
        if method == "dunnett":
            mode = "control"
        if method == "tukey" and mode == "control":
            method = "dunnett"
        comps = _comparisons(fit, list(range(k)), names, multcomp.pairs(k, mode, control), method, k, alpha, level, d2)
        extra = multcomp.tables(comps, names, method, alpha, level) + extra
    values = {"p": num(p), "F": num(F), "dfn": q, "dfd": d2, "sdSubject": math.sqrt(max(fit.s2u, 0)),
              "sdResidual": math.sqrt(fit.s2e), "means": [float(v) for v in fit.beta]}
    from .anova import _finish
    return _finish("Mixed-effects model", rows, extra, comps, names, values, alpha)


# ---------------------------------------------------------------------------
# Two-way (grouped table)


def two_way(g, params):
    """g is twoway.Grouped. matching 'stacked': subcolumn s of data set c is one subject measured
    down the rows (between = columns, within = rows). 'rows': subcolumn s across a row is one
    subject (between = rows, within = columns)."""
    if g.summary:
        raise ValueError("A mixed-effects model needs the individual values, not mean/SD/N.")
    if g.R < 2 or g.C < 2:
        raise ValueError("Two-way analysis needs at least two rows and two data sets.")
    matching = params.get("matching", "stacked")
    stacked = matching == "stacked"
    a, b = (g.C, g.R) if stacked else (g.R, g.C)
    y, cell, subj = [], [], []
    for r in range(g.R):
        for c in range(g.C):
            for s, v in g.cells[r][c]:
                if v is None:
                    continue
                bi, wi = (c, r) if stacked else (r, c)
                y.append(float(v))
                cell.append(bi * b + wi)
                subj.append(f"{bi}:{s}")
    X = np.zeros((len(y), a * b))
    X[np.arange(len(y)), cell] = 1
    fit = MixedFit(y, X, subj)
    alpha = float(params.get("alpha", 0.05))
    level = 1 - alpha
    LA, LB, LAB = _effects_contrasts(a, b)
    d_within = fit.df_within
    d_between = fit.n_subj - a
    if d_within < 1 or d_between < 1:
        raise ValueError("Not enough subjects to fit the mixed-effects model.")
    lab_w = "Row Factor" if stacked else "Column Factor"
    lab_b = "Column Factor" if stacked else "Row Factor"
    eff = []
    for name, L, d2 in [("Row Factor x Column Factor", LAB, d_within), (lab_w, LB, d_within), (lab_b, LA, d_between)]:
        F, q = fit.wald(L)
        eff.append((name, F, q, d2, float(stats.f.sf(F, q, d2))))
    if not stacked:
        eff = [eff[0], eff[2], eff[1]]
    rows = [row("Table Analyzed", g.table_name, fmt="text"),
            row("Analysis", "Mixed-effects model (REML)", fmt="text"),
            row("Matching", "Stacked" if stacked else "Across row", fmt="text"),
            row("Assume sphericity?", "Yes (compound symmetry)", fmt="text"),
            row("Alpha", f"{alpha:g}", fmt="text"),
            row("Fixed effects (type III)", section=True)]
    for name, F, q, d2, p in eff:
        rows += [row(name, f"F ({q}, {d2}) = {s4(F)}, P {('= ' + p_text(p)) if not p_text(p).startswith(('<', '>')) else p_text(p)}", fmt="text")]
    rows += _random_rows(fit) + [
        row("Data summary", section=True),
        row("Number of columns (Column Factor)", g.C, fmt="int"),
        row("Number of rows (Row Factor)", g.R, fmt="int"),
        row("Number of subjects (Subject)", fit.n_subj, fmt="int"),
        row("Number of values", fit.N, fmt="int"),
        row("Number of missing values", fit.n_subj * b - fit.N, fmt="int"),
    ]
    tabs = [{"title": "Mixed-effects model", "columns": ["", ""], "rows": rows}, _fixed_table(eff, alpha)]
    values = {"inter": {"p": eff[0][4], "F": eff[0][1]}, "effects": [{"name": e[0], "F": e[1], "dfn": e[2], "dfd": e[3], "p": e[4]} for e in eff],
              "sdSubject": math.sqrt(max(fit.s2u, 0)), "sdResidual": math.sqrt(fit.s2e)}

    from .twoway import _control, _families, _mc_tabs, _method, _run_families
    method = _method(params)
    mode = params.get("compare", "withinRows")
    if mode not in ("withinRows", "withinCols", "none"):
        mode = "withinRows"
    control = _control(params)
    if method == "dunnett" and control is None:
        control = 0
    if method and mode != "none":
        ms_s, ms_r = fit.s2e + b * fit.s2u, fit.s2e
        den = ms_s ** 2 / d_between + ((b - 1) * ms_r) ** 2 / d_within
        sat_df = (ms_s + (b - 1) * ms_r) ** 2 / den if den > 0 else d_between

        def idx(rc):
            r, c = rc
            bi, wi = (c, r) if stacked else (r, c)
            return bi * b + wi, bi

        counts = np.bincount(cell, minlength=a * b)

        def comp(c1, c2):
            (i1, b1), (i2, b2) = idx(c1[0]), idx(c2[0])
            L = np.zeros(fit.p)
            L[i1] += 1
            L[i2] -= 1
            se = math.sqrt(max(float(L @ fit.cov @ L), 1e-300))
            # Between subjects (same level of the repeated factor) or within subjects.
            df = sat_df if b1 != b2 else d_within
            return {"m1": float(fit.beta[i1]), "m2": float(fit.beta[i2]), "diff": float(fit.beta[i1] - fit.beta[i2]),
                    "se": se, "df": df, "n1": int(counts[i1]), "n2": int(counts[i2])}

        fams = _families(g, mode, control)
        done, used = _run_families(fams, method, alpha, level, comp)
        tabs += _mc_tabs(done, used, alpha, level, "Predicted (LS) mean ")
        values["comparisons"] = [{"family": f, "a": c["a"], "b": c["b"], "p": num(c["p"]), "diff": num(c["diff"])} for f, cs in done for c in cs]
    return {"tabs": tabs, "values": values}
