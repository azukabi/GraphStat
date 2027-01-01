"""0.35: survival curves that are not forced into a shape, and survival in clusters.

Two models that the ordinary Kaplan-Meier and Cox pair cannot give you.

  Flexible parametric   a smooth curve fitted with splines on the log cumulative hazard scale, so the
                        shape follows the data instead of being forced into a Weibull. You get a curve
                        that can be read anywhere, including past the last event, and hazard ratios.

  Shared frailty        subjects in the same hospital, litter or family are not independent. A gamma
                        frailty gives each cluster its own multiplier on the hazard, so the standard
                        errors tell the truth and the spread between clusters is reported.
"""
import math

import numpy as np
from scipy import optimize, special, stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"time": "Time", "event": "Event", "group": "Group", "cluster": "Cluster"}


def rcs_basis(x, knots):
    """Restricted cubic spline basis in x, and its slope, with knots as given (first and last are the ends)."""
    x = np.asarray(x, float)
    kmin, kmax = knots[0], knots[-1]
    span = kmax - kmin
    cols = [np.ones_like(x), x]
    slopes = [np.zeros_like(x), np.ones_like(x)]
    cube = lambda z: np.where(z > 0, z, 0.0) ** 3
    sq = lambda z: np.where(z > 0, z, 0.0) ** 2
    for k in knots[1:-1]:
        lam = (kmax - k) / span
        cols.append(cube(x - k) - lam * cube(x - kmin) - (1 - lam) * cube(x - kmax))
        slopes.append(3 * sq(x - k) - 3 * lam * sq(x - kmin) - 3 * (1 - lam) * sq(x - kmax))
    return np.column_stack(cols), np.column_stack(slopes)


def choose_knots(log_t_events, n_interior):
    """Boundary knots at the first and last event, interior knots at even quantiles between them."""
    lo, hi = float(np.min(log_t_events)), float(np.max(log_t_events))
    if n_interior <= 0:
        return np.array([lo, hi])
    qs = np.linspace(0, 100, n_interior + 2)[1:-1]
    inner = np.percentile(log_t_events, qs)
    knots = np.unique(np.concatenate([[lo], inner, [hi]]))
    return knots if len(knots) >= 2 else np.array([lo, hi])


def flex_loglik(theta, Z, dZ, X, event, log_t):
    """Royston-Parmar: log H(t) = spline(log t) + Xb, so S = exp(-exp(eta))."""
    k = Z.shape[1]
    gamma = theta[:k]
    beta = theta[k:]
    eta = Z @ gamma + (X @ beta if X.shape[1] else 0.0)
    slope = dZ @ gamma
    if np.any(slope[event == 1] <= 0):
        return 1e6 + float(np.sum(np.clip(-slope, 0, None)))
    ll = float(np.sum(event * (eta + np.log(slope) - log_t)) - np.sum(np.exp(eta)))
    return -ll if np.isfinite(ll) else 1e6


def fit_flex(Z, dZ, X, event, log_t):
    k = Z.shape[1]
    start = np.concatenate([[-1.0, 1.0], np.zeros(k - 2), np.zeros(X.shape[1])])
    out = optimize.minimize(flex_loglik, start, args=(Z, dZ, X, event, log_t), method="Nelder-Mead",
                            options={"maxiter": 20000, "maxfev": 40000, "xatol": 1e-7, "fatol": 1e-9})
    out = optimize.minimize(flex_loglik, out.x, args=(Z, dZ, X, event, log_t), method="BFGS", options={"maxiter": 2000})
    return out.x, -float(out.fun)


def _hessian(f, theta, step=1e-5):
    n = len(theta)
    H = np.zeros((n, n))
    f0 = f(theta)
    for i in range(n):
        for j in range(i, n):
            ei = np.zeros(n); ei[i] = step
            ej = np.zeros(n); ej[j] = step
            if i == j:
                H[i, i] = (f(theta + ei) - 2 * f0 + f(theta - ei)) / step ** 2
            else:
                H[i, j] = H[j, i] = (f(theta + ei + ej) - f(theta + ei - ej) - f(theta - ei + ej) + f(theta - ei - ej)) / (4 * step ** 2)
    return H


def _read(data, params):
    found, n_rows, _ = read_columns(data, params, ROLES, required=["time", "event"])
    rows = []
    for i in range(n_rows):
        t = num_at(found, "time", i)
        e = num_at(found, "event", i)
        if t is None or t <= 0 or e is None:
            continue
        rows.append({"t": float(t), "e": 1 if float(e) >= 0.5 else 0,
                     "g": text_at(found, "group", i) if found.get("group") is not None else "",
                     "c": text_at(found, "cluster", i) if found.get("cluster") is not None else ""})
    return rows


def run_flexsurv(data, params):
    """A smooth survival curve fitted with splines, and hazard ratios beside it."""
    rows = _read(data, params)
    if len(rows) < 20:
        raise ValueError(f"A spline curve needs at least twenty subjects with a time and an event mark; {len(rows)} were found.")
    t = np.array([r["t"] for r in rows], float)
    event = np.array([r["e"] for r in rows], int)
    if int(event.sum()) < 10:
        raise ValueError(f"Only {int(event.sum())} subjects had the event. A spline needs at least ten, and a knot for every ten after that.")
    log_t = np.log(t)
    groups = sorted({r["g"] for r in rows if r["g"]})
    X = np.column_stack([np.array([1.0 if r["g"] == g else 0.0 for r in rows]) for g in groups[1:]]) if len(groups) > 1 else np.zeros((len(rows), 0))
    asked = params.get("knots")
    best = None
    tried = []
    for ki in ([int(asked)] if asked not in (None, "", "auto") else [0, 1, 2, 3]):
        if int(event.sum()) < 10 * (ki + 1):
            continue
        knots = choose_knots(log_t[event == 1], ki)
        Z, dZ = rcs_basis(log_t, knots)
        theta, ll = fit_flex(Z, dZ, X, event, log_t)
        aic = -2 * ll + 2 * len(theta)
        tried.append((ki, ll, aic, len(theta)))
        if best is None or aic < best[2]:
            best = (ki, ll, aic, theta, knots, Z, dZ)
    if best is None:
        raise ValueError("There are too few events here for any spline to be fitted.")
    ki, ll, aic, theta, knots, Z, dZ = best
    k = Z.shape[1]
    f = lambda th: flex_loglik(th, Z, dZ, X, event, log_t)
    try:
        se = np.sqrt(np.maximum(np.diag(np.linalg.pinv(_hessian(f, theta))), 0.0))
    except (np.linalg.LinAlgError, ValueError):
        se = np.full(len(theta), float("nan"))

    shape_rows = [row("The shape of the curve", section=True),
                  row("Interior knots chosen", ki, fmt="int"),
                  row("Knots sit at (time)", ", ".join(f"{math.exp(x):.3g}" for x in knots), fmt="text")]
    for kk, llk, aick, npar in tried:
        shape_rows.append(row_cells(("No interior knot (a Weibull curve)" if kk == 0 else "1 interior knot" if kk == 1 else f"{kk} interior knots"),
                                    [npar, num(llk), num(aick), "chosen" if kk == ki else ""], ["int", "sig4", "sig4", "text"]))
    shape_rows += [
        row("What it means", section=True),
        row("Verdict", "The data want a bend the Weibull cannot make: the spline earns its extra numbers." if ki > 0
            else "A plain Weibull curve fits as well as anything more flexible.", fmt="text"),
        row("Reading it", "The curve is fitted to the log of the cumulative hazard, which is where survival data are nearest to "
                          "a straight line. The lowest AIC wins; adding knots always raises the likelihood, so AIC is what keeps "
                          "the curve honest.", fmt="text"),
    ]
    tabs = [{"title": "How flexible the curve needs to be", "columns": ["", "Numbers fitted", "Log likelihood", "AIC", ""], "rows": shape_rows}]

    # Hazard ratios.
    if len(groups) > 1:
        hr_rows = []
        for i, g in enumerate(groups[1:]):
            b = float(theta[k + i])
            s = float(se[k + i])
            z = b / s if s and np.isfinite(s) and s > 0 else float("nan")
            pv = float(2 * stats.norm.sf(abs(z))) if np.isfinite(z) else float("nan")
            hr_rows.append(row_cells(f"{g} against {groups[0]}", [num(math.exp(b)), {"low": num(math.exp(b - 1.96 * s)), "high": num(math.exp(b + 1.96 * s))} if np.isfinite(s) else num(float("nan")), num(pv), p_summary(num(pv))],
                                     ["sig4", "ci", "p", "text"]))
        hr_rows += [
            row("What it means", section=True),
            row("Reading it", "A hazard ratio above 1 means the event comes sooner in that group. This model holds the ratio steady "
                              "over time, as a Cox model does; the shape of the baseline is what the splines are for.", fmt="text"),
        ]
        tabs.append({"title": "How the groups compare", "columns": ["", "Hazard ratio", "95% CI", "P value", ""], "rows": hr_rows})

    # The fitted curves and some readable times.
    grid = np.exp(np.linspace(np.log(max(t.min(), 1e-6)), np.log(t.max()), 120))
    Zg, _dg = rcs_basis(np.log(grid), knots)
    curves = []
    read_rows = [row("Survival at a given time", section=True)]
    marks = [q for q in np.percentile(t, [25, 50, 75, 100])]
    for gi, g in enumerate(groups or [""]):
        off = 0.0 if gi == 0 else float(theta[k + gi - 1])
        s_grid = np.exp(-np.exp(Zg @ theta[:k] + off))
        curves.append({"title": g or "Everyone", "x": [float(x) for x in grid], "y": [float(y) for y in s_grid]})
        for m in marks:
            Zm, _ = rcs_basis(np.log([max(m, 1e-9)]), knots)
            s = float(np.exp(-np.exp(Zm @ theta[:k] + off))[0])
            read_rows.append(row_cells(f"{g or 'Everyone'} at {m:.3g}", [num(100 * s)], ["pct"]))
        below = s_grid <= 0.5
        med = float(grid[np.argmax(below)]) if below.any() else float("nan")
        read_rows.append(row(f"Median survival, {g or 'everyone'}", num(med) if np.isfinite(med) else "not reached", fmt="sig4" if np.isfinite(med) else "text"))
    chart = {"kind": "curves", "xLabel": "Time", "yLabel": "Surviving (%)",
             "curves": [{"title": c["title"], "x": c["x"], "y": [100 * y for y in c["y"]]} for c in curves], "points": []}
    read_rows += [
        row("What it means", section=True),
        row("Reading it", "Because the curve is a formula, it can be read at any time, including between events and a little "
                          "past the last one. Read far past the last event and you are extrapolating, however smooth it looks.", fmt="text"),
    ]
    tabs.append({"title": "The fitted curve", "columns": ["", "Surviving"], "rows": read_rows, "chart": chart})

    return {"tabs": tabs, "values": {"knots": ki, "aic": num(aic), "events": int(event.sum()), "subjects": len(rows),
                                     "hr": num(math.exp(float(theta[k]))) if len(groups) > 1 else num(float("nan"))}}


def _log1p_over(x):
    """log(1+x)/x, steady as x goes to zero, where the plain division loses every figure it has."""
    return 1.0 - x / 2 + x * x / 3 if abs(x) < 1e-6 else math.log1p(x) / x


def frailty_loglik(theta, cluster_ix, X, t, event, n_clusters):
    """Weibull baseline with a shared gamma frailty: the cluster effect is integrated out in closed form."""
    log_shape, log_scale, log_theta = theta[0], theta[1], theta[2]
    beta = theta[3:]
    shape = math.exp(log_shape)
    scale = math.exp(log_scale)
    th = math.exp(log_theta)
    lin = X @ beta if X.shape[1] else np.zeros(len(t))
    H = (t / scale) ** shape * np.exp(lin)
    log_h = log_shape - log_scale + (shape - 1) * (np.log(t) - log_scale) + lin
    ll = float(np.sum(event * log_h))
    for c in range(n_clusters):
        m = cluster_ix == c
        D = int(event[m].sum())
        Hi = float(H[m].sum())
        # gammaln(1/th + D) - gammaln(1/th) + D log th is exactly sum_j log(1 + j*th), which does not lose
        # its figures when th is small, and (1/th + D) log1p(th H) is written so that it tends to H.
        ll += float(sum(math.log1p(j * th) for j in range(D)) - (Hi * _log1p_over(th * Hi) + D * math.log1p(th * Hi)))
    return -ll if np.isfinite(ll) else 1e6


def weibull_loglik(theta, X, t, event):
    log_shape, log_scale = theta[0], theta[1]
    beta = theta[2:]
    shape = math.exp(log_shape)
    lin = X @ beta if X.shape[1] else np.zeros(len(t))
    H = (t / math.exp(log_scale)) ** shape * np.exp(lin)
    log_h = log_shape - log_scale + (shape - 1) * (np.log(t) - log_scale) + lin
    ll = float(np.sum(event * log_h) - np.sum(H))
    return -ll if np.isfinite(ll) else 1e6


def run_frailty(data, params):
    """Survival when subjects come in clusters: each cluster gets its own multiplier on the hazard."""
    rows = _read(data, params)
    if len(rows) < 20:
        raise ValueError(f"This needs at least twenty subjects with a time and an event mark; {len(rows)} were found.")
    clusters = sorted({r["c"] for r in rows if r["c"]})
    if len(clusters) < 3:
        raise ValueError("Give a Cluster column with at least three clusters: hospitals, litters, families or whatever groups your subjects.")
    t = np.array([r["t"] for r in rows], float)
    event = np.array([r["e"] for r in rows], int)
    cl = np.array([clusters.index(r["c"]) for r in rows], int)
    groups = sorted({r["g"] for r in rows if r["g"]})
    X = np.column_stack([np.array([1.0 if r["g"] == g else 0.0 for r in rows]) for g in groups[1:]]) if len(groups) > 1 else np.zeros((len(rows), 0))
    if int(event.sum()) < 10:
        raise ValueError(f"Only {int(event.sum())} subjects had the event, which is too few to split between clusters.")

    start = np.concatenate([[0.0, math.log(max(np.median(t), 1e-3)), math.log(0.5)], np.zeros(X.shape[1])])
    out = optimize.minimize(frailty_loglik, start, args=(cl, X, t, event, len(clusters)), method="Nelder-Mead",
                            options={"maxiter": 20000, "maxfev": 40000, "xatol": 1e-7, "fatol": 1e-9})
    theta = out.x
    ll = -float(out.fun)
    # The same model without the frailty, fitted from two starts and polished, so the test below is honest.
    starts0 = [np.concatenate([start[:2], np.zeros(X.shape[1])]),
               np.concatenate([[theta[0], theta[1]], theta[3:]])]
    ll0 = -np.inf
    for s0 in starts0:
        w = optimize.minimize(weibull_loglik, s0, args=(X, t, event), method="Nelder-Mead", options={"maxiter": 20000, "maxfev": 40000})
        w = optimize.minimize(weibull_loglik, w.x, args=(X, t, event), method="BFGS", options={"maxiter": 2000})
        ll0 = max(ll0, -float(w.fun))
    ll0 = float(ll0)
    lr = max(0.0, 2 * (ll - ll0))
    # Testing a variance at its boundary: half a chi-square on one degree of freedom.
    p_lr = float(0.5 * stats.chi2.sf(lr, 1)) if lr > 0 else 1.0
    th = math.exp(float(theta[2]))
    f = lambda z: frailty_loglik(z, cl, X, t, event, len(clusters))
    try:
        se = np.sqrt(np.maximum(np.diag(np.linalg.pinv(_hessian(f, theta))), 0.0))
    except (np.linalg.LinAlgError, ValueError):
        se = np.full(len(theta), float("nan"))

    kendall = th / (th + 2)
    # The spread between clusters, read as the hazard ratio between two clusters picked at random.
    mhr = math.exp(math.sqrt(2 * th) * stats.norm.ppf(0.75)) if th > 0 else 1.0
    cl_rows = [
        row("How much the clusters differ", section=True),
        row("Frailty variance", num(th), fmt="sig4"),
        row("Kendall's tau (agreement within a cluster)", num(kendall), fmt="sig4"),
        row("Hazard ratio between two clusters picked at random", num(mhr), fmt="sig4"),
        row("Clusters", len(clusters), fmt="int"),
        row("Subjects", len(rows), fmt="int"),
        row("Events", int(event.sum()), fmt="int"),
        row("Test that the clusters are alike", section=True),
        row("Likelihood ratio", num(lr), fmt="sig4"),
        row("P value", num(p_lr), fmt="p"),
        row("P value summary", p_summary(num(p_lr)), fmt="text"),
        row("Verdict", "The clusters really do differ, so a model that ignores them would report intervals that are too narrow."
            if p_lr < 0.05 else "Nothing here says the clusters differ; the ordinary model would have done.", fmt="text"),
        row("Reading it", "The frailty variance is the spread of the cluster multipliers. Kendall's tau turns it into how alike two "
                          "subjects from the same cluster are, from 0 (no more alike than strangers) to 1. The test sits at the edge "
                          "of what a variance can be, so its P value uses half a chi-square.", fmt="text"),
    ]
    tabs = [{"title": "How much the clusters differ", "columns": ["", "Value"], "rows": cl_rows}]

    if len(groups) > 1:
        hr_rows = []
        for i, g in enumerate(groups[1:]):
            b = float(theta[3 + i])
            s = float(se[3 + i])
            z = b / s if s and np.isfinite(s) and s > 0 else float("nan")
            pv = float(2 * stats.norm.sf(abs(z))) if np.isfinite(z) else float("nan")
            hr_rows.append(row_cells(f"{g} against {groups[0]}", [num(math.exp(b)), {"low": num(math.exp(b - 1.96 * s)), "high": num(math.exp(b + 1.96 * s))} if np.isfinite(s) else num(float("nan")), num(pv), p_summary(num(pv))],
                                     ["sig4", "ci", "p", "text"]))
        hr_rows += [
            row("What it means", section=True),
            row("Reading it", "These hazard ratios are within a cluster: the comparison you would see between two subjects of the same "
                              "hospital or litter. They are usually further from 1 than the ratios a model that ignores clusters gives.", fmt="text"),
        ]
        tabs.append({"title": "How the groups compare within a cluster", "columns": ["", "Hazard ratio", "95% CI", "P value", ""], "rows": hr_rows})

    shape = math.exp(float(theta[0]))
    base = [
        row("The baseline curve", section=True),
        row("Weibull shape", num(shape), fmt="sig4"),
        row("Weibull scale", num(math.exp(float(theta[1]))), fmt="sig4"),
        row("What the shape says", "The risk rises as time passes." if shape > 1.05 else "The risk falls as time passes." if shape < 0.95 else "The risk stays about the same over time.", fmt="text"),
        row("Log likelihood", num(ll), fmt="sig4"),
        row("Log likelihood ignoring the clusters", num(ll0), fmt="sig4"),
    ]
    tabs.append({"title": "The baseline", "columns": ["", "Value"], "rows": base})

    return {"tabs": tabs, "values": {"frailty": num(th), "kendall": num(kendall), "frailtyP": num(p_lr),
                                     "clusters": len(clusters), "events": int(event.sum())}}
