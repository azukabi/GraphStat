"""0.35: structural equation models with latent variables.

A path model (0.33) works on columns you measured directly. Here each factor is something you cannot
measure at all — ability, satisfaction, inflammation — and the columns are its symptoms. The model has
two halves:

  the measurement half   each item loads on one factor, with its own leftover variance
  the structural half    the factors act on one another along the arrows you draw

Both halves are fitted together by maximum likelihood on the covariance matrix, which is what makes
this more than a factor analysis followed by a regression: the paths are estimated between the factors
themselves, with the measurement error already taken out.

Identification: every factor's variance is fixed at 1 and all of its loadings are free, so the
loadings come out already standardised. Leftover variances are fitted as logs, so they cannot go
negative. Standard errors come from the numeric Hessian of the fit function.
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, is_categorical, variables


def _spec(data, params):
    """Which columns belong to which factor, and which factor acts on which."""
    vs, _n = variables(data)
    assign = params.get("itemFactor") or {}
    cols = []
    for v in vs:
        if is_categorical(v):
            continue
        f = assign.get(v["name"])
        if f is None or int(f) < 1:
            continue
        cols.append((v, int(f)))
    if not cols:
        # Nothing assigned: put every numeric column on one factor, which is a factor analysis.
        cols = [(v, 1) for v in vs if not is_categorical(v)]
    factors = sorted({f for _, f in cols})
    names = params.get("factorNames") or {}
    labels = [str(names.get(str(f)) or names.get(f) or f"Factor {f}") for f in factors]
    paths = []
    for p in params.get("paths") or []:
        try:
            a, b = str(p).split(">")
            ai, bi = factors.index(int(a)), factors.index(int(b))
        except (ValueError, IndexError):
            continue
        if ai != bi:
            paths.append((ai, bi))
    return cols, factors, labels, paths


def _matrix(cols):
    """The complete rows of the chosen columns."""
    cells = [np.asarray(v["num"], float) for v, _ in cols]
    n = min(len(c) for c in cells)
    X = np.column_stack([c[:n] for c in cells])
    keep = np.all(np.isfinite(X), axis=1)
    return X[keep], int(keep.sum()), int(len(keep) - keep.sum())


def topological(k, path_at):
    """Factors in an order where every predictor comes before what it predicts."""
    order, placed = [], set()
    preds = {b: [a for a, bb in path_at if bb == b] for _, b in path_at}
    for _ in range(k):
        for j in range(k):
            if j in placed:
                continue
            if all(a in placed for a in preds.get(j, [])):
                order.append(j)
                placed.add(j)
                break
        else:
            raise ValueError("The arrows between the factors run in a circle. A model fitted this way has to flow one way.")
    return order


def latent_cov(k, path_at, betas, cors, order, exo):
    """Covariance of the factors, with every factor's own variance held at 1 so the loadings come out standardised."""
    C = np.zeros((k, k))
    psi = {}
    pos = {j: i for i, j in enumerate(order)}
    pair_at = {}
    i = 0
    for a in range(k):
        for b in range(a):
            if a in exo and b in exo:
                pair_at[(a, b)] = i
                i += 1
    for j in order:
        C[j, j] = 1.0
        preds = [(a, betas[t]) for t, (a, bb) in enumerate(path_at) if bb == j]
        if not preds:
            for m in order[:pos[j]]:
                if m in exo:
                    r = cors[pair_at[(max(j, m), min(j, m))]] if (max(j, m), min(j, m)) in pair_at else 0.0
                    C[j, m] = C[m, j] = r
            continue
        for m in order[:pos[j]]:
            C[j, m] = C[m, j] = float(sum(b * C[a, m] for a, b in preds))
        var_pred = float(sum(b1 * b2 * C[a1, a2] for a1, b1 in preds for a2, b2 in preds))
        psi[j] = max(1.0 - var_pred, 1e-4)
        C[j, j] = var_pred + psi[j]
    return C, psi, pair_at


def implied(theta, p, k, load_at, path_at, order, exo, n_cor):
    """The covariance the model says the items should have."""
    lam = np.zeros((p, k))
    for i, (r, c) in enumerate(load_at):
        lam[r, c] = theta[i]
    off = len(load_at)
    betas = theta[off:off + len(path_at)]
    off += len(path_at)
    cors = np.tanh(theta[off:off + n_cor]) if n_cor else np.zeros(0)
    off += n_cor
    cov_eta, psi, _ = latent_cov(k, path_at, betas, cors, order, exo)
    theta_e = np.diag(np.exp(theta[off:off + p]))
    return lam @ cov_eta @ lam.T + theta_e, lam, betas, cov_eta, psi


def fit_ml(S, p, k, load_at, path_at, order, exo, n_cor, start=None):
    """Maximum likelihood: minimise log|Sigma| + tr(S Sigma^-1) - log|S| - p."""
    sign, logdet_s = np.linalg.slogdet(S)
    if sign <= 0:
        raise ValueError("These columns move together too exactly to fit a model: one is a copy, or a sum, of the others.")

    def f(theta):
        try:
            sigma, *_ = implied(theta, p, k, load_at, path_at, order, exo, n_cor)
            s, logdet = np.linalg.slogdet(sigma)
            if s <= 0:
                return 1e6
            return float(logdet + np.trace(S @ np.linalg.inv(sigma)) - logdet_s - p)
        except np.linalg.LinAlgError:
            return 1e6

    if start is None:
        d = np.sqrt(np.diag(S))
        start = np.concatenate([
            [0.7 * d[r] for r, _ in load_at],
            np.full(len(path_at), 0.2),
            np.zeros(n_cor),
            np.log(np.maximum(0.5 * np.diag(S), 1e-6)),
        ])
    best = optimize.minimize(f, start, method="L-BFGS-B", options={"maxiter": 6000, "ftol": 1e-14, "gtol": 1e-10})
    again = optimize.minimize(f, best.x, method="L-BFGS-B", options={"maxiter": 6000, "ftol": 1e-14, "gtol": 1e-12})
    theta = again.x if again.fun <= best.fun else best.x
    return theta, float(f(theta)), f


def _hessian(f, theta, step=1e-4):
    n = len(theta)
    H = np.zeros((n, n))
    f0 = f(theta)
    for i in range(n):
        for j in range(i, n):
            ei = np.zeros(n); ei[i] = step
            ej = np.zeros(n); ej[j] = step
            if i == j:
                H[i, i] = (f(theta + ei) - 2 * f0 + f(theta - ei)) / (step * step)
            else:
                v = (f(theta + ei + ej) - f(theta + ei - ej) - f(theta - ei + ej) + f(theta - ei - ej)) / (4 * step * step)
                H[i, j] = H[j, i] = v
    return H


def fit_indices(fmin, n, p, n_par, S):
    """Chi-square and the usual fit indices, with the independence model as the baseline."""
    df = p * (p + 1) // 2 - n_par
    chi2 = (n - 1) * fmin
    pval = float(stats.chi2.sf(chi2, df)) if df > 0 else float("nan")
    d = np.diag(S)
    sign, logdet_s = np.linalg.slogdet(S)
    f_null = float(np.sum(np.log(d)) - logdet_s)
    df_null = p * (p - 1) // 2
    chi2_null = (n - 1) * f_null
    cfi = 1.0 - max(chi2 - df, 0) / max(chi2_null - df_null, 1e-9) if df_null > 0 else float("nan")
    tli = ((chi2_null / df_null) - (chi2 / df)) / ((chi2_null / df_null) - 1) if df > 0 and df_null > 0 and chi2_null / df_null != 1 else float("nan")
    rmsea = math.sqrt(max(chi2 - df, 0) / (df * (n - 1))) if df > 0 else float("nan")
    return {"df": int(df), "chi2": float(chi2), "p": pval, "cfi": float(min(max(cfi, 0.0), 1.0)) if np.isfinite(cfi) else float("nan"),
            "tli": float(tli) if np.isfinite(tli) else float("nan"), "rmsea": float(rmsea)}


def srmr(S, sigma):
    """Average difference between the correlations the data show and those the model implies."""
    d = np.sqrt(np.diag(S))
    ds = np.sqrt(np.diag(sigma))
    R = S / np.outer(d, d)
    Rh = sigma / np.outer(ds, ds)
    idx = np.tril_indices_from(R)
    diff = (R - Rh)[idx]
    return float(math.sqrt(np.mean(diff * diff)))


def run_sem(data, params):
    """Fit a model with latent factors, by maximum likelihood."""
    cols, factors, labels, paths = _spec(data, params)
    p = len(cols)
    k = len(factors)
    if p < 3:
        raise ValueError("A model with factors needs at least three measures; give each factor three items where you can.")
    if p < k * 2:
        raise ValueError("Each factor needs at least two measures of its own, and three to stand on its own feet.")
    X, n, dropped = _matrix(cols)
    if n < 4 * p:
        raise ValueError(f"These {p} measures need far more rows than {n}: about ten rows per measure, and never fewer than four.")
    S = np.cov(X, rowvar=False)
    load_at = [(i, factors.index(f)) for i, (_, f) in enumerate(cols)]
    endo = sorted({b for _, b in paths})
    exo = [j for j in range(k) if j not in endo]
    order = topological(k, paths)
    n_cor = sum(1 for a in range(k) for b in range(a) if a in exo and b in exo)
    theta, fmin, f = fit_ml(S, p, k, load_at, paths, order, exo, n_cor)
    sigma, lam, betas, cov_eta, psi = implied(theta, p, k, load_at, paths, order, exo, n_cor)
    n_par = len(theta)
    fi = fit_indices(fmin, n, p, n_par, S)
    sr = srmr(S, sigma)

    try:
        H = _hessian(f, theta)
        cov = 2.0 / (n - 1) * np.linalg.pinv(H)
        se_all = np.sqrt(np.maximum(np.diag(cov), 0.0))
    except (np.linalg.LinAlgError, ValueError):
        se_all = np.full(len(theta), float("nan"))

    # The measurement half.
    rows = []
    for i, (v, fnum) in enumerate(cols):
        fi_idx = factors.index(fnum)
        load = float(lam[i, fi_idx])
        se = float(se_all[i])
        z = load / se if se and np.isfinite(se) and se > 0 else float("nan")
        pv = float(2 * stats.norm.sf(abs(z))) if np.isfinite(z) else float("nan")
        total = float(sigma[i, i])
        std = load / math.sqrt(total) if total > 0 else float("nan")
        rows.append(row_cells(f"{v['name']}  \u2190  {labels[fi_idx]}", [num(load), num(se), num(pv), num(std), num(std * std)],
                              ["sig4", "sig4", "p", "sig4", "sig4"]))
    weak = [cols[i][0]["name"] for i in range(p) if abs(lam[i, factors.index(cols[i][1])]) / math.sqrt(max(sigma[i, i], 1e-12)) < 0.4]
    rows += [
        row("What it means", section=True),
        row("Reading it", "The standardised loading is the correlation between the measure and its factor; its square is how much of that "
                          "measure the factor accounts for. Above 0.7 is a strong measure, below 0.4 a poor one.", fmt="text"),
        row("Measures that barely follow their factor", ", ".join(weak) if weak else "None: every measure follows its factor.", fmt="text"),
    ]
    tabs = [{"title": "What each measure says about its factor", "columns": ["", "Loading", "Std. Error", "P value", "Standardised", "Share explained"], "rows": rows}]

    # Reliability of each factor, from the standardised loadings.
    rel = []
    for j, lab in enumerate(labels):
        idx = [i for i in range(p) if factors.index(cols[i][1]) == j]
        std = [lam[i, j] / math.sqrt(max(sigma[i, i], 1e-12)) for i in idx]
        err = [1 - s * s for s in std]
        omega = (sum(std) ** 2) / ((sum(std) ** 2) + sum(err)) if idx else float("nan")
        ave = float(np.mean([s * s for s in std])) if idx else float("nan")
        rel.append(row_cells(lab, [len(idx), num(float(omega)), num(ave)], ["int", "sig4", "sig4"]))
    rel += [
        row("What it means", section=True),
        row("Reading it", "Omega is how reliably the measures together capture the factor; 0.7 is the usual floor. The average share explained "
                          "says how much of the measures the factor accounts for; below 0.5 the factor is weaker than the noise around it.", fmt="text"),
    ]
    tabs.append({"title": "How reliable each factor is", "columns": ["Factor", "Measures", "Omega", "Average share explained"], "rows": rel})

    # The structural half.
    if paths or n_cor:
        prs = []
        off = len(load_at)
        sd_eta = np.sqrt(np.maximum(np.diag(cov_eta), 1e-12))
        for i, (a, b) in enumerate(paths):
            est = float(theta[off + i])
            se = float(se_all[off + i])
            z = est / se if se and np.isfinite(se) and se > 0 else float("nan")
            pv = float(2 * stats.norm.sf(abs(z))) if np.isfinite(z) else float("nan")
            std = est * sd_eta[a] / sd_eta[b]
            prs.append(row_cells(f"{labels[a]}  \u2192  {labels[b]}", [num(est), num(se), num(pv), num(float(std)), p_summary(num(pv))],
                                 ["sig4", "sig4", "p", "sig4", "text"]))
        for j, lab in enumerate(labels):
            if j in endo:
                r2 = 1.0 - psi.get(j, float("nan")) / float(cov_eta[j, j])
                prs.append(row(f"Share of {lab} accounted for", num(float(r2)), fmt="sig4"))
        prs += [
            row("What it means", section=True),
            row("Reading it", "These arrows run between the factors themselves, with the measurement error already taken out, so they are "
                              "usually larger than the same arrows drawn between raw scores.", fmt="text"),
        ]
        if n_cor:
            off_c = len(load_at) + len(paths)
            pairs_exo = [(a, b) for a in range(k) for b in range(a) if a in exo and b in exo]
            prs.insert(len(paths), row("Between the factors nothing points at", section=True))
            for t, (a, b) in enumerate(pairs_exo):
                prs.insert(len(paths) + 1 + t, row(f"{labels[b]} with {labels[a]}", num(float(np.tanh(theta[off_c + t]))), fmt="sig4"))
        tabs.append({"title": "How the factors act on one another", "columns": ["", "Estimate", "Std. Error", "P value", "Standardised", ""], "rows": prs})

    # Fit.
    verdict = []
    if np.isfinite(fi["cfi"]) and fi["cfi"] >= 0.95 and np.isfinite(fi["rmsea"]) and fi["rmsea"] <= 0.06 and sr <= 0.08:
        verdict.append("The model fits well by every usual measure.")
    elif np.isfinite(fi["cfi"]) and fi["cfi"] >= 0.9 and np.isfinite(fi["rmsea"]) and fi["rmsea"] <= 0.08:
        verdict.append("The model fits passably: good enough to report, with its weak spots named.")
    else:
        verdict.append("The model does not fit. Look at the misfit table before you read a single arrow.")
    fit_rows = [
        row("How well it fits", section=True),
        row_cells("Chi-square", [num(fi["chi2"]), fi["df"], num(fi["p"])], ["sig4", "int", "p"]),
        row("CFI", num(fi["cfi"]), fmt="sig4"),
        row("TLI", num(fi["tli"]), fmt="sig4"),
        row("RMSEA", num(fi["rmsea"]), fmt="sig4"),
        row("SRMR", num(sr), fmt="sig4"),
        row("Rows used", n, fmt="int"),
        row("Rows left out for a blank", dropped, fmt="int"),
        row("Numbers estimated", n_par, fmt="int"),
        row("Verdict", " ".join(verdict), fmt="text"),
        row("Reading it", "CFI and TLI above 0.95, RMSEA at or below 0.06 and SRMR at or below 0.08 are the usual marks of a good fit. "
                          "The chi-square test is strict: with many rows it rejects a model that is only slightly wrong, so it is read "
                          "beside the others rather than on its own.", fmt="text"),
    ]
    tabs.append({"title": "Does the model fit?", "columns": ["", "Value", "df", "P value"], "rows": fit_rows})

    # Where it misfits: the largest standardised residual correlations.
    d = np.sqrt(np.diag(S))
    ds = np.sqrt(np.diag(sigma))
    resid = S / np.outer(d, d) - sigma / np.outer(ds, ds)
    pairs = []
    for i in range(p):
        for j in range(i):
            pairs.append((abs(float(resid[i, j])), i, j, float(resid[i, j])))
    pairs.sort(reverse=True)
    mis = [row_cells(f"{cols[i][0]['name']} and {cols[j][0]['name']}", [num(r), "they agree more than the model allows" if r > 0 else "they agree less than the model expects"],
                     ["sig4", "text"]) for _, i, j, r in pairs[:10]]
    mis += [
        row("What it means", section=True),
        row("Biggest difference between what the data show and what the model says", num(pairs[0][3]) if pairs else num(float("nan")), fmt="sig4"),
        row("Reading it", "Anything beyond about 0.1 is worth a thought: two measures that agree more than the model allows usually share "
                          "something the factors do not cover, such as wording or the same instrument.", fmt="text"),
    ]
    tabs.append({"title": "Where it misfits", "columns": ["Pair of measures", "Difference in correlation", "What it looks like"], "rows": mis})

    # The picture.
    nodes = [{"name": lab, "col": j * max(1, p // max(1, k)), "row": 0} for j, lab in enumerate(labels)]
    for i, (v, _f) in enumerate(cols):
        nodes.append({"name": v["name"], "col": i, "row": 1})
    edges = []
    off = len(load_at)
    sd_eta = np.sqrt(np.maximum(np.diag(cov_eta), 1e-12))
    for i, (a, b) in enumerate(paths):
        est = float(theta[off + i])
        se = float(se_all[off + i])
        pv = float(2 * stats.norm.sf(abs(est / se))) if se and np.isfinite(se) and se > 0 else float("nan")
        edges.append({"from": labels[a], "to": labels[b], "label": f"{est * sd_eta[a] / sd_eta[b]:.2f}", "strong": bool(np.isfinite(pv) and pv < 0.05)})
    for i, (v, fnum) in enumerate(cols):
        j = factors.index(fnum)
        std = lam[i, j] / math.sqrt(max(sigma[i, i], 1e-12))
        edges.append({"from": labels[j], "to": v["name"], "label": f"{std:.2f}", "strong": bool(abs(std) >= 0.7)})
    chart = {"kind": "path", "nodes": nodes, "edges": edges,
             "note": "Factors on the top row, measures below. The numbers are standardised; a bold arrow is a strong one."}
    tabs[0]["chart"] = chart

    return {"tabs": tabs, "values": {"cfi": num(fi["cfi"]), "rmsea": num(fi["rmsea"]), "srmr": num(sr), "chi2": num(fi["chi2"]),
                                     "df": fi["df"], "chiP": num(fi["p"]), "rows": n, "factors": k}}
