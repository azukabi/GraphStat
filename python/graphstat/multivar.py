"""Multiple variables tables: correlation matrix, multiple linear regression and principal
component analysis. Each column of the table is one variable and each row one case."""
import math

import numpy as np
from scipy import stats

from . import normality
from ._util import num, p_summary, row, row_cells, yes_no


def _variables(data):
    cols = [c for c in data.get("columns", [])]
    names = [c.get("title", f"Var {i + 1}") for i, c in enumerate(cols)]
    rows = max([len(c.get("aligned") or []) for c in cols] or [0])
    M = np.full((rows, len(cols)), np.nan)
    for j, c in enumerate(cols):
        for i, v in enumerate(c.get("aligned") or []):
            if v is not None:
                M[i, j] = float(v)
    return names, M


def _complete(M):
    ok = ~np.isnan(M).any(axis=1)
    return M[ok], int((~ok).sum())


# ---------- correlation matrix ----------

def run_corr_matrix(data, params):
    names, M = _variables(data)
    k = len(names)
    if k < 2:
        raise ValueError("Choose two or more variables (columns).")
    method = params.get("method", "pearson")
    tails = int(params.get("tails", 2))
    missing = params.get("missing", "pairwise")  # pairwise | listwise
    if missing == "listwise":
        M, _ = _complete(M)
    R = np.eye(k)
    P = np.full((k, k), np.nan)
    N = np.zeros((k, k), dtype=int)
    for i in range(k):
        for j in range(k):
            ok = ~np.isnan(M[:, i]) & ~np.isnan(M[:, j])
            n = int(ok.sum())
            N[i, j] = n
            if i == j or n < 3:
                continue
            a, b = M[ok, i], M[ok, j]
            if method == "spearman":
                r, p = stats.spearmanr(a, b)
            else:
                r, p = stats.pearsonr(a, b)
            if tails == 1:
                p = p / 2
            R[i, j], P[i, j] = r, p
    rlab = "Spearman r" if method == "spearman" else "Pearson r"
    mk = lambda mat, fmt, diag=True: [row_cells(names[i], [None if (not diag and i == j) else num(mat[i, j]) for j in range(k)], [fmt] * k) for i in range(k)]
    tabs = [
        {"title": rlab, "columns": [""] + names, "rows": mk(R, "sig4")},
        {"title": "P values", "columns": [""] + names, "rows": mk(P, "p", diag=False)},
        {"title": "Number of pairs", "columns": [""] + names, "rows": mk(N, "int")},
        {"title": "Heat map", "columns": [], "rows": [], "chart": "corrMatrix"},
    ]
    values = {"names": names, "r": [[num(x) for x in rr] for rr in R], "p": [[num(x) for x in rr] for rr in P], "method": method}
    return {"tabs": tabs, "values": values}


# ---------- multiple linear regression ----------

def run_mlr(data, params):
    names, M = _variables(data)
    k = len(names)
    dep = int(params.get("dependent", 0))
    if k < 2 or not 0 <= dep < k:
        raise ValueError("Choose a dependent variable and at least one independent variable.")
    ind = [j for j in range(k) if j != dep and j not in set(params.get("exclude", []))]
    if not ind:
        raise ValueError("Choose at least one independent variable.")
    level = float(params.get("ciLevel", 0.95))
    alpha = 0.05
    intercept = params.get("intercept", True) is not False
    rows_total = M.shape[0]
    sub, skipped = _complete(M[:, [dep] + ind])
    y = sub[:, 0]
    X = sub[:, 1:]
    n, m = X.shape
    Xd = np.column_stack([np.ones(n), X]) if intercept else X
    p = Xd.shape[1]
    if n <= p:
        raise ValueError(f"Too few complete rows ({n}) for {p} parameters.")
    XtX_inv = np.linalg.inv(Xd.T @ Xd)
    beta = XtX_inv @ Xd.T @ y
    fitted = Xd @ beta
    resid = y - fitted
    dfe = n - p
    sse = float(resid @ resid)
    mse = sse / dfe
    se = np.sqrt(np.diag(XtX_inv) * mse)
    t = beta / se
    pv = 2 * stats.t.sf(np.abs(t), dfe)
    tc = float(stats.t.ppf(1 - (1 - level) / 2, dfe))
    sst = float(((y - y.mean()) ** 2).sum()) if intercept else float((y ** 2).sum())
    ssr = sst - sse
    dfr = p - 1 if intercept else p
    F = (ssr / dfr) / mse
    pF = float(stats.f.sf(F, dfr, dfe))
    r2 = ssr / sst
    adj = 1 - (1 - r2) * (n - (1 if intercept else 0)) / dfe
    # Type III sums of squares: the rise in SSE when each variable is left out (= t^2 * MSE).
    off = 1 if intercept else 0
    ss_var = [float(t[off + j] ** 2 * mse) for j in range(m)]
    labels = (["Intercept"] if intercept else []) + [names[j] for j in ind]
    pfmt = lambda x: ("P<0.0001" if x < 0.0001 else f"P={x:.4f}")
    anova = [
        row("Analysis of Variance", "SS", "DF", "MS", "F (DFn, DFd)", "P value", section=True),
        row_cells("Regression", [ssr, dfr, ssr / dfr, f"F ({dfr}, {dfe}) = {F:.4g}", pfmt(pF)], ["sig4", "int", "sig4", "text", "text"]),
    ]
    for j in range(m):
        Fj = ss_var[j] / mse
        anova.append(row_cells(names[ind[j]], [ss_var[j], 1, ss_var[j], f"F (1, {dfe}) = {Fj:.4g}", pfmt(float(pv[off + j]))], ["sig4", "int", "sig4", "text", "text"]))
    anova += [row_cells("Residual", [sse, dfe, mse, "", ""], ["sig4", "int", "sig4", "text", "text"]),
              row_cells("Total", [sst, n - (1 if intercept else 0), "", "", ""], ["sig4", "int", "text", "text", "text"])]
    est = [row_cells(f"β{i if intercept else i + 1}", [labels[i], num(beta[i]), f"{beta[i] - tc * se[i]:.4g} to {beta[i] + tc * se[i]:.4g}", num(se[i]), num(abs(t[i])), num(pv[i]), p_summary(float(pv[i]))],
                     ["text", "sig4", "text", "sig4", "sig4", "p", "text"]) for i in range(p)]
    # Multicollinearity: VIF = 1 / (1 - R2 of each predictor on the others).
    vif = []
    for j in range(m):
        others = np.delete(X, j, axis=1)
        if others.shape[1] == 0:
            vif.append((1.0, 0.0))
            continue
        A = np.column_stack([np.ones(n), others])
        b, *_ = np.linalg.lstsq(A, X[:, j], rcond=None)
        rr = X[:, j] - A @ b
        tot = float(((X[:, j] - X[:, j].mean()) ** 2).sum())
        r2j = 1 - float(rr @ rr) / tot if tot > 0 else 0.0
        vif.append((1 / (1 - r2j) if r2j < 1 else float("inf"), r2j))
    vrows = [row_cells(names[ind[j]], [num(vif[j][0]), num(vif[j][1])], ["sig4", "sig4"]) for j in range(m)]
    norm = normality.tests_for(resid, alpha) if len(resid) >= 8 and hasattr(normality, "tests_for") else []
    summary = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Dependent variable", names[dep], fmt="text"),
        row("Regression type", "Least squares", fmt="text"),
        row("Goodness of fit", section=True),
        row("Degrees of freedom", dfe, fmt="int"),
        row("R squared", r2),
        row("Adjusted R squared", adj),
        row("Sum of squares", sse),
        row("Sy.x", math.sqrt(mse)),
        row("Data summary", section=True),
        row("Rows in table", rows_total, fmt="int"),
        row("Rows skipped (missing data)", skipped + int(rows_total - len(M)), fmt="int"),
        row("Rows analyzed (# cases)", n, fmt="int"),
        row("Number of parameter estimates", p, fmt="int"),
        row("#cases/#parameters", n / p),
    ]
    tabs = [
        {"title": "Tabular results", "columns": ["", ""], "rows": summary},
        {"title": "Analysis of variance", "columns": ["", "SS", "DF", "MS", "F (DFn, DFd)", "P value"], "rows": anova},
        {"title": "Parameter estimates", "columns": ["", "Variable", "Estimate", f"{level * 100:g}% CI", "Std. error", "|t|", "P value", "Summary"], "rows": est},
        {"title": "Multicollinearity", "columns": ["Variable", "VIF", "R2 with other variables"], "rows": vrows},
        {"title": "Actual vs. predicted", "columns": [], "rows": [], "chart": "actualPredicted"},
    ]
    if norm:
        tabs.insert(4, {"title": "Normality of residuals", "columns": ["Test", "Statistic", "P value", "Passed?", "Summary"], "rows": norm})
    values = {"beta": [num(b) for b in beta], "se": [num(s) for s in se], "p": [num(x) for x in pv], "r2": num(r2), "F": num(F), "pF": num(pF),
              "dfe": dfe, "vif": [num(v[0]) for v in vif], "labels": labels,
              "points": [{"x": num(a), "y": num(b)} for a, b in zip(fitted, y)], "yTitle": names[dep]}
    return {"tabs": tabs, "values": values}


# ---------- principal component analysis ----------

def run_pca(data, params):
    names, M = _variables(data)
    exclude = set(params.get("exclude", []))
    keep = [j for j in range(len(names)) if j not in exclude]
    names = [names[j] for j in keep]
    k = len(names)
    if k < 2:
        raise ValueError("PCA needs two or more variables.")
    rows_total = M.shape[0]
    X, skipped = _complete(M[:, keep])
    n = X.shape[0]
    if n <= 2:
        raise ValueError("Too few complete rows for PCA.")
    standardize = params.get("method", "standardize") != "center"
    Xc = X - X.mean(axis=0)
    if standardize:
        Xc = Xc / X.std(axis=0, ddof=1)
    C = (Xc.T @ Xc) / (n - 1)
    ev, vec = np.linalg.eigh(C)
    order = np.argsort(ev)[::-1]
    ev, vec = ev[order], vec[:, order]
    # Sign convention: the largest absolute loading of each component is negative or positive as found;
    # make the sum of each eigenvector negative, which matches the usual output.
    for j in range(k):
        if vec[:, j].sum() > 0:
            vec[:, j] = -vec[:, j]
    total = ev.sum()
    prop = ev / total
    cum = np.cumsum(prop)
    select = params.get("select", "parallel")  # parallel | kaiser | proportion | all | fixed
    sims, pct, seed = int(params.get("simulations", 1000)), float(params.get("percentile", 95)), int(params.get("seed", 881129))
    par = None
    if select == "parallel":
        rng = np.random.default_rng(seed)
        sim = np.empty((sims, k))
        for s in range(sims):
            Z = rng.standard_normal((n, k))
            sim[s] = np.sort(np.linalg.eigvalsh(np.corrcoef(Z, rowvar=False)))[::-1]
        par = (sim.mean(axis=0), np.percentile(sim, pct, axis=0), np.percentile(sim, 100 - pct, axis=0))
        nsel = 0
        while nsel < k and ev[nsel] > par[1][nsel]:
            nsel += 1
    elif select == "kaiser":
        nsel = int((ev > (1.0 if standardize else ev.mean())).sum())
    elif select == "proportion":
        target = float(params.get("proportion", 0.75))
        nsel = int(np.searchsorted(cum, target) + 1)
    elif select == "fixed":
        nsel = max(1, min(k, int(params.get("components", 2))))
    else:
        nsel = k
    nsel = max(1, nsel)
    loadings = vec * np.sqrt(np.maximum(ev, 0))
    scores = Xc @ vec
    pcs = [f"PC{j + 1}" for j in range(k)]
    fmtp = lambda x: f"{x * 100:.2f}%" if x * 100 >= 0.01 else f"{x * 100:.2e}%"
    summary = [
        row_cells("Eigenvalue", [num(x) for x in ev], ["sig4"] * k),
        row_cells("Proportion of variance", [fmtp(x) for x in prop], ["text"] * k),
        row_cells("Cumulative proportion of variance", [fmtp(x) for x in cum], ["text"] * k),
        row_cells("Component selection", ["Selected" if j < nsel else "" for j in range(k)], ["text"] * k),
    ]
    method_name = {"parallel": "Parallel analysis", "kaiser": "Kaiser rule (eigenvalues greater than 1)", "proportion": "Proportion of variance", "fixed": "Fixed number", "all": "All components"}[select]
    data_rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Total number of variables", k, fmt="int"),
        row("Total number of components", k, fmt="int"),
        row("Data scaling", "Standardized" if standardize else "Centered", fmt="text"),
        row("Component selection method", method_name, fmt="text"),
    ]
    if select == "parallel":
        data_rows += [row("Random seed", seed, fmt="int"), row("Number of simulations", sims, fmt="int")]
    data_rows += [
        row("Number of selected components", nsel, fmt="int"),
        row("Rows in table", rows_total, fmt="int"),
        row("Rows skipped (missing data)", skipped, fmt="int"),
        row("Rows analyzed (# cases)", n, fmt="int"),
    ]
    tabs = [
        {"title": "PC summary", "columns": [""] + pcs, "rows": summary},
        {"title": "Data summary", "columns": ["", ""], "rows": data_rows},
        {"title": "Loadings", "columns": ["Variable"] + pcs[:nsel], "rows": [row_cells(names[i], [num(loadings[i, j]) for j in range(nsel)], ["sig4"] * nsel) for i in range(k)]},
        {"title": "Eigenvectors", "columns": ["Variable"] + pcs[:nsel], "rows": [row_cells(names[i], [num(vec[i, j]) for j in range(nsel)], ["sig4"] * nsel) for i in range(k)]},
        {"title": "PC scores", "columns": ["Row"] + pcs[:nsel], "rows": [row_cells(str(i + 1), [num(scores[i, j]) for j in range(nsel)], ["sig4"] * nsel) for i in range(min(n, 2000))]},
    ]
    if par is not None:
        tabs.append({"title": "Eigenvalues and parallel analysis", "columns": ["", "Eigenvalue from data", "Parallel analysis, mean", "Parallel analysis, upper limit", "Parallel analysis, lower limit"],
                     "rows": [row_cells(pcs[j], [num(ev[j]), num(par[0][j]), num(par[1][j]), num(par[2][j])], ["sig4"] * 4) for j in range(k)]})
    tabs += [{"title": "Scree plot", "columns": [], "rows": [], "chart": "scree"},
             {"title": "Biplot", "columns": [], "rows": [], "chart": "biplot"}]
    values = {"eigenvalues": [num(x) for x in ev], "proportion": [num(x) for x in prop], "selected": nsel, "names": names,
              "loadings": [[num(x) for x in r] for r in loadings[:, :2]], "scores": [[num(x) for x in r] for r in scores[:2000, :2]],
              "parallel": [num(x) for x in par[1]] if par is not None else None}
    return {"tabs": tabs, "values": values}
