"""Adjusted group means and contrasts (0.25).

A linear model (or a linear mixed model with a random intercept for each subject) with one or
two factors and any numeric covariates. The adjusted mean of each level of the chosen factor is
the model's prediction averaged over the levels of the other factor, with covariates at their
means. Contrasts compare those means: every pair, each against a control, or weights you choose.
"""
import math
from itertools import combinations

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import variables


def _find(vars_, name):
    for v in vars_:
        if v["name"] == name:
            return v
    return None


def _labels(v, i):
    t = v["text"][i] if v["text"] else None
    if t not in (None, ""):
        return str(t).strip()
    x = v["num"][i]
    return None if np.isnan(x) else f"{x:g}"


def _holm(ps):
    ps = np.asarray(ps, float)
    order = np.argsort(ps)
    m = len(ps)
    adj = np.empty(m)
    run = 0.0
    for rank, j in enumerate(order):
        run = max(run, min(1.0, (m - rank) * ps[j]))
        adj[j] = run
    return adj


class Design:
    """Treatment-coded design: intercept, factor levels except the first, the interaction of the
    first two factors, then covariates."""

    def __init__(self, factors, levels, covs, interaction):
        self.factors, self.levels, self.covs = factors, levels, covs
        self.interaction = interaction and len(factors) >= 2
        self.names = ["Intercept"]
        self.terms = []
        for f in factors:
            cols = []
            for L in levels[f][1:]:
                cols.append(len(self.names))
                self.names.append(f"{f}: {L}")
            self.terms.append((f, cols))
        if self.interaction:
            a, b = factors[0], factors[1]
            cols = []
            for La in levels[a][1:]:
                for Lb in levels[b][1:]:
                    cols.append(len(self.names))
                    self.names.append(f"{a}: {La} × {b}: {Lb}")
            self.terms.append((f"{a} × {b}", cols))
        for c in covs:
            self.terms.append((c, [len(self.names)]))
            self.names.append(c)

    def row(self, lev, cov):
        x = [1.0]
        for f in self.factors:
            x += [1.0 if lev[f] == L else 0.0 for L in self.levels[f][1:]]
        if self.interaction:
            a, b = self.factors[0], self.factors[1]
            x += [1.0 if (lev[a] == La and lev[b] == Lb) else 0.0 for La in self.levels[a][1:] for Lb in self.levels[b][1:]]
        x += [float(cov[c]) for c in self.covs]
        return np.array(x)


def fit(X, y, clusters=None):
    """OLS, or REML random-intercept model when clusters is given. Returns beta, cov(beta), sigma²,
    the random intercept variance and the residual degrees of freedom."""
    N, p = X.shape
    if clusters is None:
        XtX = X.T @ X
        inv = np.linalg.pinv(XtX)
        b = inv @ X.T @ y
        r = y - X @ b
        s2 = float(r @ r) / (N - p)
        return {"beta": b, "cov": inv * s2, "s2": s2, "tau2": None, "gamma": None}
    groups = {}
    for i, c in enumerate(clusters):
        groups.setdefault(c, []).append(i)
    idx = [np.array(v) for v in groups.values()]

    def pieces(gamma):
        XtWX = np.zeros((p, p))
        XtWy = np.zeros(p)
        logdet = 0.0
        for ix in idx:
            Xi, yi = X[ix], y[ix]
            ni = len(ix)
            c = gamma / (1 + gamma * ni)
            sx = Xi.sum(axis=0)
            XtWX += Xi.T @ Xi - c * np.outer(sx, sx)
            XtWy += Xi.T @ yi - c * sx * yi.sum()
            logdet += math.log(1 + gamma * ni)
        return XtWX, XtWy, logdet

    def crit(lg):
        g = math.exp(lg)
        XtWX, XtWy, logdet = pieces(g)
        b = np.linalg.solve(XtWX, XtWy)
        Q = 0.0
        for ix in idx:
            ri = y[ix] - X[ix] @ b
            c = g / (1 + g * len(ix))
            Q += float(ri @ ri) - c * float(ri.sum()) ** 2
        s2 = Q / (N - p)
        sign, ld = np.linalg.slogdet(XtWX)
        return (N - p) * math.log(s2) + logdet + ld, b, s2, XtWX

    res = optimize.minimize_scalar(lambda lg: crit(lg)[0], bounds=(-12, 8), method="bounded")
    lg = res.x if crit(res.x)[0] <= crit(-12)[0] else -12
    _, b, s2, XtWX = crit(lg)
    g = math.exp(lg)
    return {"beta": b, "cov": np.linalg.pinv(XtWX) * s2, "s2": s2, "tau2": g * s2, "gamma": g}


def run_emmeans(data, params):
    vars_, n = variables(data)
    is_text = lambda v: bool(v["text"]) and any(t not in (None, "") for t in v["text"])
    resp = _find(vars_, params.get("response"))
    if resp is None and not params.get("response"):
        nums = [v for v in vars_ if not is_text(v) and not np.all(np.isnan(v["num"]))]
        resp = nums[-1] if nums else None
    if resp is None:
        raise ValueError("Choose the response (the outcome variable).")
    chosen = params.get("factors")
    if chosen is None:
        chosen = [v["name"] for v in vars_ if is_text(v)][:1]
    factors = [f for f in chosen if _find(vars_, f) is not None][:2]
    if not factors:
        raise ValueError("Choose at least one factor (a variable of group names).")
    covs = [c for c in (params.get("covariates") or []) if _find(vars_, c) is not None and c not in factors and c != resp["name"]]
    subj_v = _find(vars_, params.get("subject")) if params.get("subject") else None
    focus = params.get("focus") if params.get("focus") in factors else factors[0]
    level = float(params.get("ciLevel", 0.95) or 0.95)
    rows_ok = []
    for i in range(n):
        if np.isnan(resp["num"][i]):
            continue
        labs = {f: _labels(_find(vars_, f), i) for f in factors}
        if any(v is None for v in labs.values()):
            continue
        cv = {c: _find(vars_, c)["num"][i] for c in covs}
        if any(np.isnan(v) for v in cv.values()):
            continue
        s = _labels(subj_v, i) if subj_v is not None else None
        if subj_v is not None and s is None:
            continue
        rows_ok.append((float(resp["num"][i]), labs, cv, s))
    if len(rows_ok) < 3:
        raise ValueError("Too few complete rows.")
    levels = {}
    for f in factors:
        lv = []
        for _, labs, _, _ in rows_ok:
            if labs[f] not in lv:
                lv.append(labs[f])
        ref = params.get("refs", {}).get(f) if isinstance(params.get("refs"), dict) else None
        if ref in lv:
            lv.remove(ref)
            lv.insert(0, ref)
        if len(lv) < 2:
            raise ValueError(f"{f} has only one level.")
        levels[f] = lv
    D = Design(factors, levels, covs, bool(params.get("interaction", True)))
    X = np.array([D.row(labs, cv) for _, labs, cv, _ in rows_ok])
    y = np.array([r[0] for r in rows_ok])
    clusters = [r[3] for r in rows_ok] if subj_v is not None else None
    N, p = X.shape
    if np.linalg.matrix_rank(X) < p:
        raise ValueError("Some combinations of the factor levels have no data; untick the interaction or use fewer factors.")
    m = fit(X, y, clusters)
    beta, cov = m["beta"], m["cov"]
    # Degrees of freedom: residual df; with subjects and a focus factor that never changes within a subject, subjects minus groups.
    df = N - p
    if clusters is not None:
        n_sub = len(set(clusters))
        within = any(len(set(labs[focus] for _, labs, _, s in rows_ok if s == sub)) > 1 for sub in set(clusters))
        df = (N - p - (n_sub - 1)) if within else max(1, n_sub - len(levels[focus]))
    tcrit = stats.t.ppf(1 - (1 - level) / 2, df)
    cov_means = {c: float(np.mean([r[2][c] for r in rows_ok])) for c in covs}
    others = [f for f in factors if f != focus]
    Ls = []
    for L in levels[focus]:
        if others:
            o = others[0]
            vec = np.mean([D.row({focus: L, o: Lo}, cov_means) for Lo in levels[o]], axis=0)
        else:
            vec = D.row({focus: L}, cov_means)
        Ls.append(vec)
    Ls = np.array(Ls)
    emm = Ls @ beta
    emm_se = np.sqrt(np.clip(np.einsum("ij,jk,ik->i", Ls, cov, Ls), 0, None))
    counts = {L: sum(1 for _, labs, _, _ in rows_ok if labs[focus] == L) for L in levels[focus]}
    raw = {L: float(np.mean([r[0] for r in rows_ok if r[1][focus] == L])) for L in levels[focus]}
    at = []
    if others:
        at.append(f"averaged over {others[0]}")
    if covs:
        at.append("covariates at their means (" + ", ".join(f"{c} = {cov_means[c]:.4g}" for c in covs) + ")")
    mrows = [row_cells(L, [num(raw[L]), num(emm[k]), num(emm_se[k]), {"low": num(emm[k] - tcrit * emm_se[k]), "high": num(emm[k] + tcrit * emm_se[k])}, counts[L]],
                       ["sig4", "sig4", "sig4", "ci", "int"]) for k, L in enumerate(levels[focus])]
    # Contrasts
    compare = params.get("compare", "pairwise")
    adjust = params.get("adjust", "holm")
    k = len(levels[focus])
    defs = []
    if compare == "custom":
        for c in params.get("contrasts") or []:
            w = np.array([float((c.get("weights") or {}).get(L, 0) or 0) for L in levels[focus]])
            if np.any(w != 0):
                defs.append((c.get("name") or " ".join(f"{x:+g}×{L}" for x, L in zip(w, levels[focus]) if x), w))
        if not defs:
            raise ValueError("Give each custom contrast some weights (for example +1 and −1).")
    elif compare == "control":
        ctrl = params.get("control") if params.get("control") in levels[focus] else levels[focus][0]
        ci_ = levels[focus].index(ctrl)
        for j, L in enumerate(levels[focus]):
            if j != ci_:
                w = np.zeros(k)
                w[j], w[ci_] = 1, -1
                defs.append((f"{L} − {ctrl}", w))
    else:
        for i, j in combinations(range(k), 2):
            w = np.zeros(k)
            w[j], w[i] = 1, -1
            defs.append((f"{levels[focus][j]} − {levels[focus][i]}", w))
    est, se, tv, pv = [], [], [], []
    for name, w in defs:
        Lc = w @ Ls
        e = float(Lc @ beta)
        s = float(math.sqrt(max(Lc @ cov @ Lc, 0)))
        t = e / s if s > 0 else float("nan")
        est.append(e); se.append(s); tv.append(t)
        pv.append(float(2 * stats.t.sf(abs(t), df)) if np.isfinite(t) else float("nan"))
    pv = np.array(pv)
    if adjust == "tukey" and compare == "pairwise":
        padj = np.array([float(stats.studentized_range.sf(abs(t) * math.sqrt(2), k, df)) if np.isfinite(t) else np.nan for t in tv])
        how = "Tukey"
    elif adjust == "bonferroni":
        padj, how = np.minimum(1, pv * len(pv)), "Bonferroni"
    elif adjust == "none":
        padj, how = pv, "not adjusted"
    else:
        padj, how = _holm(pv), "Holm"
    crows = [row_cells(name, [num(e), num(s), {"low": num(e - tcrit * s), "high": num(e + tcrit * s)}, num(t), int(df), num(pa)], ["sig4", "sig4", "ci", "sig4", "int", "p"]) | {"stars": p_summary(pa)}
             for (name, _), e, s, t, pa in zip(defs, est, se, tv, padj)]
    # Tests of each term (Wald F)
    trows = []
    for name, cols in D.terms:
        if not cols:
            continue
        b = beta[cols]
        V = cov[np.ix_(cols, cols)]
        try:
            F = float(b @ np.linalg.solve(V, b)) / len(cols)
            pF = float(stats.f.sf(F, len(cols), df))
        except np.linalg.LinAlgError:
            F, pF = None, None
        trows.append(row_cells(name, [len(cols), num(F), num(pF)], ["int", "sig4", "p"]) | ({"stars": p_summary(pF)} if pF is not None else {}))
    model_rows = [row("Model", "Linear mixed model, random intercept for each " + subj_v["name"] if clusters is not None else "Linear model (least squares)"),
                  row("Rows used", N, fmt="int"), row("Residual SD", num(math.sqrt(m["s2"])))]
    if clusters is not None:
        model_rows.append(row(f"SD between {subj_v['name']}s", num(math.sqrt(m["tau2"]))))
        model_rows.append(row("Subjects", len(set(clusters)), fmt="int"))
    model_rows.append(row("Degrees of freedom for tests", int(df), fmt="int"))
    pct = f"{level * 100:g}%"
    tabs = [
        {"title": f"Adjusted means of {focus}", "columns": [focus, "Plain mean", "Adjusted mean", "SE", f"{pct} CI", "N"], "rows": mrows + ([row("Adjusted at", "; ".join(at))] if at else [])},
        {"title": "Contrasts", "columns": ["Contrast", "Estimate", "SE", f"{pct} CI", "t", "df", f"P ({how})"], "rows": crows},
        {"title": "Tests of each term", "columns": ["Term", "df", "F", "P value"], "rows": trows},
        {"title": "Model", "columns": ["", ""], "rows": model_rows},
    ]
    values = {"focus": focus, "levels": levels[focus], "emm": [num(v) for v in emm], "se": [num(v) for v in emm_se], "df": int(df),
              "contrasts": [{"name": nm, "estimate": num(e), "p": num(pa)} for (nm, _), e, pa in zip(defs, est, padj)], "mixed": clusters is not None}
    return {"tabs": tabs, "values": values}
