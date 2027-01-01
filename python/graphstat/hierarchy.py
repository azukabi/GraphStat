"""0.33: one curve per subject, fitted together.

Fitting every well, animal or patient on its own throws away what they have in common, and a noisy
one gives a wild EC50. Fitting them all as one curve hides the spread between them. This sits in
between: each subject keeps its own curve, but the curves are taken to come from one population,
so a poorly measured subject is pulled towards the others (shrinkage) and the population curve is
estimated from all of them at once.

The fit is the global two-stage method: each subject is fitted on its own, then an EM loop
estimates the population mean and the between-subject covariance, and gives each subject its
empirical Bayes (shrunken) curve.
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"subject": "Subject", "dose": "Dose", "response": "Response", "group": "Group"}
PNAMES = ["Bottom", "Top", "log10(EC50)", "Hill slope"]


def _read(data, params):
    found, n, _ = read_columns(data, params, ROLES, required=["dose", "response"])
    rows = []
    for i in range(n):
        x = num_at(found, "dose", i)
        y = num_at(found, "response", i)
        if x is None or y is None:
            continue
        rows.append({"id": text_at(found, "subject", i) or "Everyone", "x": float(x), "y": float(y), "g": text_at(found, "group", i) or ""})
    if len(rows) < 8:
        raise ValueError("This needs at least eight readings: several doses for each subject.")
    return rows


def model(x, p):
    """Four-parameter logistic on log10 dose."""
    bottom, top, le, hill = p
    return bottom + (top - bottom) / (1.0 + 10.0 ** ((le - x) * hill))


def _logx(xs, log_dose):
    if log_dose:
        return np.asarray(xs, float)
    out = []
    for v in xs:
        out.append(math.log10(v) if v > 0 else np.nan)
    return np.array(out)


def _fit_one(x, y):
    """One subject's own curve, with the covariance of its parameters."""
    import warnings

    lo, hi = float(np.min(y)), float(np.max(y))
    p0 = [lo, hi, float(np.median(x)), 1.0]
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            p, cov = optimize.curve_fit(lambda xx, b, t, le, h: model(xx, (b, t, le, h)), x, y, p0=p0, maxfev=20000)
    except Exception:  # noqa: BLE001 - a subject that cannot be fitted alone still joins the population
        return None, None, None
    resid = y - model(x, p)
    df = max(1, len(y) - 4)
    s2 = float(resid @ resid) / df
    if cov is None or not np.all(np.isfinite(cov)):
        return np.asarray(p, float), None, s2
    return np.asarray(p, float), np.asarray(cov, float), s2


def _em(theta, C, iters=500):
    """Population mean and between-subject spread, one parameter at a time.

    Each subject's own estimate of a parameter is taken as that subject's true value plus the error
    of its own fit, and the true values as drawn from one population. Treating the parameters one
    by one keeps every shrunken estimate between the subject's own value and the population mean,
    which is what the table claims it is.
    """
    n, k = theta.shape
    mu = np.zeros(k)
    tau2 = np.zeros(k)
    se_mu = np.zeros(k)
    W = np.zeros((n, k))
    for j in range(k):
        t = theta[:, j]
        c = np.array([max(float(C[i][j, j]), 1e-18) for i in range(n)])
        m = float(t.mean())
        v = max(float(t.var(ddof=1)) - float(c.mean()), 1e-12)
        for _ in range(iters):
            w = v / (v + c)                      # how much of each subject's own estimate is kept
            prec = 1.0 / (v + c)
            m_new = float(np.sum(prec * t) / np.sum(prec))
            post = w * c                         # variance left in each subject's shrunken value
            v_new = float(np.mean(post + (m_new + w * (t - m_new) - m_new) ** 2))
            if abs(m_new - m) < 1e-12 and abs(v_new - v) < 1e-14:
                m, v = m_new, v_new
                break
            m, v = m_new, max(v_new, 1e-14)
        mu[j] = m
        tau2[j] = v
        se_mu[j] = math.sqrt(1.0 / float(np.sum(1.0 / (v + c))))
        W[:, j] = v / (v + c)
    shrunk = np.array([[mu[j] + W[i, j] * (theta[i, j] - mu[j]) for j in range(k)] for i in range(n)])
    return mu, tau2, se_mu, shrunk, W


def run_hiercurve(data, params):
    """A dose-response curve for every subject, fitted as one population."""
    rows = _read(data, params)
    log_dose = bool(params.get("logDose", False))
    level = float(params.get("ciLevel", 0.95))
    ids = []
    for r in rows:
        if r["id"] not in ids:
            ids.append(r["id"])
    if len(ids) < 3:
        raise ValueError("This needs at least three subjects. With one or two, fit the curves on their own.")

    fits, failed, groups = {}, [], {}
    for sid in ids:
        mine = [r for r in rows if r["id"] == sid]
        x = _logx([r["x"] for r in mine], log_dose)
        y = np.array([r["y"] for r in mine], float)
        keep = ~np.isnan(x)
        groups[sid] = mine[0]["g"]
        if keep.sum() < 5:
            failed.append((sid, "fewer than five usable doses"))
            continue
        p, cov, s2 = _fit_one(x[keep], y[keep])
        if p is None or cov is None:
            failed.append((sid, "its own curve would not fit"))
            continue
        fits[sid] = {"p": p, "cov": cov, "s2": s2, "x": x[keep], "y": y[keep], "n": int(keep.sum())}
    if len(fits) < 3:
        raise ValueError("Fewer than three subjects could be fitted on their own, so there is no population to share between.")

    order = [s for s in ids if s in fits]
    theta = np.array([fits[s]["p"] for s in order])
    C = [fits[s]["cov"] for s in order]
    mu, tau2, se_mu, shrunk, Ws = _em(theta, C)
    sd_b = np.sqrt(np.maximum(0.0, tau2))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    pct = f"{level * 100:g}%"

    pop_rows = []
    for j, nm in enumerate(PNAMES):
        pop_rows.append(row_cells(nm, [num(mu[j]), num(se_mu[j]), {"low": num(mu[j] - z * se_mu[j]), "high": num(mu[j] + z * se_mu[j])},
                                       num(sd_b[j])], ["sig4", "sig4", "ci", "sig4"]))
    ec50 = 10 ** mu[2]
    pop_rows += [
        row("The population curve", section=True),
        row("EC50 (or IC50)", num(ec50), fmt="sig4"),
        row(f"{pct} confidence interval", {"low": num(10 ** (mu[2] - z * se_mu[2])), "high": num(10 ** (mu[2] + z * se_mu[2]))}, fmt="ci"),
        row("Spread between subjects (fold)", num(10 ** sd_b[2]), fmt="sig4"),
        row("Subjects", len(order), fmt="int"),
        row("Readings", sum(fits[s]["n"] for s in order), fmt="int"),
    ]
    if failed:
        pop_rows.append(row("Subjects left out", "; ".join(f"{s} ({why})" for s, why in failed[:6]), fmt="text"))

    sh_rows = []
    for i, s in enumerate(order):
        own = fits[s]["p"][2]
        pulled = shrunk[i][2]
        # How much of this subject's own estimate was given up to the population: the standard
        # shrinkage measure, 0% for a well-measured subject and 100% for one that says nothing.
        move = float(np.clip(100 * (1 - Ws[i, 2]), 0, 100))
        sh_rows.append(row_cells(s, [fits[s]["n"], num(10 ** own), num(10 ** pulled), num(move), num(shrunk[i][3]), num(shrunk[i][1] - shrunk[i][0])],
                                 ["int", "sig4", "sig4", "sig4", "sig4", "sig4"]))
    sh_rows.append(row("What the pull means", "A subject measured with few or noisy points is pulled further towards the population curve, because its own estimate carries less information.", fmt="text"))

    lo_x = float(min(np.min(fits[s]["x"]) for s in order))
    hi_x = float(max(np.max(fits[s]["x"]) for s in order))
    grid = np.linspace(lo_x, hi_x, 60)
    curves = [{"title": "Population", "x": [float(v) for v in grid], "y": [float(model(v, mu)) for v in grid]}]
    for i, s in enumerate(order[:12]):
        curves.append({"title": s, "x": [float(v) for v in grid], "y": [float(model(v, shrunk[i])) for v in grid]})
    points = [{"title": s, "x": [float(v) for v in fits[s]["x"]], "y": [float(v) for v in fits[s]["y"]]} for s in order[:12]]

    tabs = [
        {"title": "Population curve", "columns": ["", "Estimate", "Std. Error", f"{pct} CI", "Spread between subjects (SD)"], "rows": pop_rows},
        {"title": "Each subject", "columns": ["Subject", "Readings", "Its own EC50", "Pulled EC50", "Pulled by (%)", "Hill slope", "Top − bottom"], "rows": sh_rows,
         "chart": {"kind": "curves", "xLabel": "log10(dose)", "yLabel": "Response", "curves": curves, "points": points}},
    ]

    # Two groups of subjects compared on their subject-level curves.
    gnames = sorted({groups[s] for s in order if groups[s]})
    if len(gnames) >= 2:
        g_rows = []
        est = {}
        for g in gnames:
            mine = [i for i, s in enumerate(order) if groups[s] == g]
            if len(mine) < 2:
                continue
            vals = np.array([shrunk[i][2] for i in mine])
            m, sd = float(vals.mean()), float(vals.std(ddof=1))
            est[g] = (m, sd / math.sqrt(len(mine)), len(mine))
            g_rows.append(row_cells(g, [len(mine), num(10 ** m), num(10 ** (m - z * sd / math.sqrt(len(mine)))), num(10 ** (m + z * sd / math.sqrt(len(mine))))],
                                    ["int", "sig4", "sig4", "sig4"]))
        keys = list(est)
        if len(keys) >= 2:
            (m1, s1, n1), (m2, s2, n2) = est[keys[0]], est[keys[1]]
            sed = math.sqrt(s1 ** 2 + s2 ** 2)
            t = (m1 - m2) / sed if sed > 0 else float("nan")
            df = (s1 ** 2 + s2 ** 2) ** 2 / (s1 ** 4 / max(1, n1 - 1) + s2 ** 4 / max(1, n2 - 1)) if sed > 0 else 1
            p = float(2 * stats.t.sf(abs(t), df)) if np.isfinite(t) else float("nan")
            g_rows += [
                row(f"{keys[0]} against {keys[1]}", section=True),
                row("Fold difference in EC50", num(10 ** (m1 - m2)), fmt="sig4"),
                row("t", num(t), fmt="sig4"),
                row("P value", num(p), fmt="p"),
                row("P value summary", p_summary(num(p)), fmt="text"),
                row("How it was done", "Each subject gives one EC50, and the groups are compared on those, so no subject counts twice.", fmt="text"),
            ]
        tabs.append({"title": "By group", "columns": ["Group", "Subjects", "EC50", f"{pct} low", f"{pct} high"], "rows": g_rows})

    return {"tabs": tabs, "values": {"ec50": num(ec50), "logec50": num(mu[2]), "se": num(se_mu[2]), "foldSpread": num(10 ** sd_b[2]),
                                     "subjects": len(order), "left_out": len(failed), "hill": num(mu[3])}}
