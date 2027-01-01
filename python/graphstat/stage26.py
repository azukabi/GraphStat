"""0.26 statistics: repeated visits with missing values (MMRM), benchmark doses, and batch effects.

All three read one multiple-variables table in long form, one row per reading.
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells
from .assays import ordered, read_columns, text_at, num_at


# ---------- repeated visits with missing values (MMRM) ----------

MMRM_COLUMNS = {"subject": "Subject", "group": "Group", "time": "Time", "value": "Value"}


def _unstructured(theta, t):
    """A covariance matrix from log-Cholesky parameters (diagonal held positive)."""
    L = np.zeros((t, t))
    idx = 0
    for i in range(t):
        for j in range(i + 1):
            L[i, j] = math.exp(theta[idx]) if i == j else theta[idx]
            idx += 1
    return L @ L.T


def _reml(theta, t, subs, kind):
    """−2 × the REML log-likelihood of the fixed-effects model, for one covariance."""
    sigma = _cov(theta, t, kind)
    try:
        np.linalg.cholesky(sigma)
    except np.linalg.LinAlgError:
        return 1e12
    xvx = None
    xvy = None
    total = 0.0
    for s in subs:
        idx = s["idx"]
        v = sigma[np.ix_(idx, idx)]
        try:
            c = np.linalg.cholesky(v)
        except np.linalg.LinAlgError:
            return 1e12
        xi = np.linalg.solve(c, s["X"])
        yi = np.linalg.solve(c, s["y"])
        total += 2.0 * float(np.sum(np.log(np.diag(c))))
        xvx = xi.T @ xi if xvx is None else xvx + xi.T @ xi
        xvy = xi.T @ yi if xvy is None else xvy + xi.T @ yi
    try:
        beta = np.linalg.solve(xvx, xvy)
        sign, logdet = np.linalg.slogdet(xvx)
    except np.linalg.LinAlgError:
        return 1e12
    if sign <= 0:
        return 1e12
    resid = 0.0
    for s in subs:
        idx = s["idx"]
        v = sigma[np.ix_(idx, idx)]
        c = np.linalg.cholesky(v)
        r = np.linalg.solve(c, s["y"] - s["X"] @ beta)
        resid += float(r @ r)
    return total + resid + logdet


def _cov(theta, t, kind):
    if kind == "unstructured":
        return _unstructured(theta, t)
    var = math.exp(theta[0])
    if kind == "cs":  # compound symmetry
        rho = math.tanh(theta[1])
        return var * ((1 - rho) * np.eye(t) + rho * np.ones((t, t)))
    rho = math.tanh(theta[1])  # ar1
    d = np.abs(np.subtract.outer(np.arange(t), np.arange(t)))
    return var * rho ** d


def _gls(sigma, subs):
    xvx = None
    xvy = None
    for s in subs:
        idx = s["idx"]
        c = np.linalg.cholesky(sigma[np.ix_(idx, idx)])
        xi = np.linalg.solve(c, s["X"])
        yi = np.linalg.solve(c, s["y"])
        xvx = xi.T @ xi if xvx is None else xvx + xi.T @ xi
        xvy = xi.T @ yi if xvy is None else xvy + xi.T @ yi
    cov = np.linalg.inv(xvx)
    return cov @ xvy, cov


def run_mmrm(data, params):
    """Readings of the same subjects at several visits, where some visits are missing: a mixed
    model for repeated measures. Time is a factor, every subject keeps the visits it has, and the
    groups are compared visit by visit."""
    found, n, cols = read_columns(data, params, MMRM_COLUMNS, ["subject", "time", "value"])
    recs = []
    for i in range(n):
        s, t, v = text_at(found, "subject", i), text_at(found, "time", i), num_at(found, "value", i)
        if not s or not t or v is None:
            continue
        recs.append((s, text_at(found, "group", i) or "All", t, float(v)))
    if not recs:
        raise ValueError("No rows with a subject, a visit and a reading.")
    kind = params.get("covariance", "unstructured")
    subjects = ordered(r[0] for r in recs)
    groups = ordered(r[1] for r in recs)
    times = _sorted_times(ordered(r[2] for r in recs))
    if len(times) < 2:
        raise ValueError("A repeated measures model needs at least two visits.")
    gof = {s: next(r[1] for r in recs if r[0] == s) for s in subjects}
    ti = {t: k for k, t in enumerate(times)}

    # Saturated means: one mean per group and visit.
    cells = [(g, t) for g in groups for t in times]
    pos = {c: k for k, c in enumerate(cells)}
    subs = []
    for s in subjects:
        rs = [r for r in recs if r[0] == s]
        seen = {}
        for r in rs:
            seen[r[2]] = r[3]  # a repeated visit keeps its last reading
        idx = sorted(ti[t] for t in seen)
        if not idx:
            continue
        X = np.zeros((len(idx), len(cells)))
        y = np.zeros(len(idx))
        for k, j in enumerate(idx):
            t = times[j]
            X[k, pos[(gof[s], t)]] = 1.0
            y[k] = seen[t]
        subs.append({"idx": idx, "X": X, "y": y, "group": gof[s]})
    used = [k for k in range(len(cells)) if any(np.any(s["X"][:, k] > 0) for s in subs)]
    if len(used) < len(cells):
        for s in subs:
            s["X"] = s["X"][:, used]
    cells = [cells[k] for k in used]
    T = len(times)

    theta0 = _theta0(subs, T, kind)
    res = optimize.minimize(_reml, theta0, args=(T, subs, kind), method="Nelder-Mead",
                            options={"maxiter": 4000 * max(1, len(theta0)), "fatol": 1e-8, "xatol": 1e-6})
    sigma = _cov(res.x, T, kind)
    beta, cov = _gls(sigma, subs)
    nsub = len(subs)
    nobs = sum(len(s["idx"]) for s in subs)
    missing = len(subjects) * T - nobs
    df = max(1, nsub - len(groups))
    tcrit = float(stats.t.ppf(0.975, df))

    mrows = []
    for k, (g, t) in enumerate(cells):
        se = math.sqrt(max(cov[k, k], 0.0))
        mrows.append(row_cells(g, [t, num(beta[k]), num(se), f"{beta[k] - tcrit * se:.4g} to {beta[k] + tcrit * se:.4g}"], ["text", "sig4", "sig4", "text"]))

    control = params.get("control") or groups[0]
    crows = []
    comps = []
    if len(groups) > 1 and control in groups:
        crows.append(row(f"Each group against {control}, visit by visit", section=True))
        for g in groups:
            if g == control:
                continue
            for t in times:
                if (g, t) not in pos_of(cells) or (control, t) not in pos_of(cells):
                    continue
                c = np.zeros(len(cells))
                c[pos_of(cells)[(g, t)]] = 1.0
                c[pos_of(cells)[(control, t)]] = -1.0
                d = float(c @ beta)
                se = math.sqrt(max(float(c @ cov @ c), 0.0))
                tv = d / se if se > 0 else float("nan")
                p = float(2 * stats.t.sf(abs(tv), df)) if se > 0 else None
                crows.append({**row_cells(f"{g} − {control}", [t, num(d), num(se), f"{d - tcrit * se:.4g} to {d + tcrit * se:.4g}", num(p)],
                                          ["text", "sig4", "sig4", "text", "p"]), "stars": p_summary(p)})
                comps.append({"group": g, "time": t, "diff": num(d), "p": num(p)})

    cov_rows = [row("Covariance between visits", {"unstructured": "Unstructured (every pair free)", "cs": "Compound symmetry", "ar1": "First-order autoregressive"}[kind])]
    cov_rows.append(row("−2 REML log-likelihood", num(res.fun)))
    cov_rows += [row_cells(times[i], [num(sigma[i, j]) for j in range(T)], ["sig4"] * T) for i in range(T)]
    corr = sigma / np.sqrt(np.outer(np.diag(sigma), np.diag(sigma)))
    cov_rows.append(row("Correlation between visits", section=True))
    cov_rows += [row_cells(times[i], [num(corr[i, j]) for j in range(T)], ["sig4"] * T) for i in range(T)]

    how = [row("Subjects", nsub, fmt="int"), row("Readings", nobs, fmt="int"),
           row("Readings missing", missing, fmt="int"),
           row("Model", "A mean for every group and visit, fitted by REML with the visits of each subject correlated"),
           row("Missing readings", "Subjects keep the visits they have; no value is filled in"),
           row("Degrees of freedom", f"{df} (subjects − groups)")]

    series = []
    for g in groups:
        pts = []
        for t in times:
            k = pos_of(cells).get((g, t))
            if k is None:
                continue
            pts.append({"x": num(float(ti[t] + 1)), "y": num(beta[k]), "err": num(math.sqrt(max(cov[k, k], 0.0)))})
        series.append({"name": g, "points": pts, "curve": {"x": [p["x"] for p in pts], "y": [p["y"] for p in pts]}})

    tabs = [
        {"title": "Means by visit", "columns": ["Group or comparison", "Visit", "Mean", "SE", "95% CI", "P value"], "rows": mrows + crows,
         "chart": {"kind": "fitCurves", "logX": False, "xLabel": "Visit (in order)", "yLabel": "Estimated mean ± SE", "series": series}},
        {"title": "Covariance", "columns": [""] + times, "rows": cov_rows},
        {"title": "How it was worked out", "columns": ["", ""], "rows": how},
    ]
    values = {"times": times, "groups": groups, "comparisons": comps, "missing": missing, "subjects": nsub, "covariance": kind}
    return {"tabs": tabs, "values": values}


def pos_of(cells):
    return {c: k for k, c in enumerate(cells)}


def _sorted_times(times):
    """Visits in number order when they are numbers, else in the order they appear."""
    try:
        return [t for _, t in sorted((float(t), t) for t in times)]
    except ValueError:
        return list(times)


def _theta0(subs, t, kind):
    vals = np.concatenate([s["y"] for s in subs])
    var = float(np.var(vals, ddof=1)) or 1.0
    if kind == "unstructured":
        theta = []
        for i in range(t):
            for j in range(i + 1):
                theta.append(0.5 * math.log(var) if i == j else 0.0)
        return np.array(theta)
    return np.array([math.log(var), 0.5])


# ---------- benchmark dose and the highest dose with no effect ----------

BMD_COLUMNS = {"dose": "Dose", "value": "Response", "affected": "Affected", "total": "Total"}


def run_bmd(data, params):
    """The dose that changes the response by a set amount (the benchmark dose) with its lower
    confidence limit, and the highest dose that does not differ from the control."""
    found, n, cols = read_columns(data, params, BMD_COLUMNS, ["dose"])
    kind = params.get("kind", "continuous")
    bmr = float(params.get("bmr", 0.1))
    level = float(params.get("ciLevel", 0.95))
    du = (params.get("doseUnits") or "").strip()
    rows_ = []
    for i in range(n):
        d = num_at(found, "dose", i)
        if d is None or d < 0:
            continue
        if kind == "quantal":
            a, tot = num_at(found, "affected", i), num_at(found, "total", i)
            if a is None or tot is None or tot <= 0:
                continue
            rows_.append({"dose": float(d), "affected": float(a), "total": float(tot)})
        else:
            v = num_at(found, "value", i)
            if v is None:
                continue
            rows_.append({"dose": float(d), "value": float(v)})
    if not rows_:
        raise ValueError("No rows with a dose and a response.")
    doses = sorted({r["dose"] for r in rows_})
    if len(doses) < 3:
        raise ValueError("A benchmark dose needs a control and at least two more doses.")
    if doses[0] != 0:
        raise ValueError("The lowest dose must be 0: it is the control the benchmark is measured from.")

    if kind == "quantal":
        res = _bmd_quantal(rows_, bmr, level, params.get("bmrType", "extra"))
    else:
        res = _bmd_continuous(rows_, bmr, level, params.get("bmrType", "relative"))
    noel, loel, noel_rows = _noel(rows_, kind, float(params.get("alpha", 0.05)))

    u = f" ({du})" if du else ""
    brows = [row("Benchmark response (BMR)", res["bmrText"]),
             row(f"Benchmark dose (BMD){u}", num(res["bmd"]), fmt="sig4"),
             row(f"Lower confidence limit (BMDL{int(level * 100)}){u}", num(res["bmdl"]), fmt="sig4"),
             row(f"Upper confidence limit (BMDU{int(level * 100)}){u}", num(res["bmdu"]), fmt="sig4"),
             row("Model", res["model"]),
             row("Fit", res["fit"])]
    nrows = [row(f"Highest dose with no clear effect (NOEL){u}", num(noel), fmt="sig4"),
             row(f"Lowest dose with an effect (LOEL){u}", num(loel), fmt="sig4"),
             row("How they were found", "Each dose against the control: Dunnett's test for measurements, Fisher's exact test for counts")]
    nrows += noel_rows
    how = [row("Benchmark dose", "The dose whose response differs from the control by the benchmark response"),
           row("Confidence limits", "Profile likelihood" if res["profile"] else "Delta method"),
           row("Why not only the NOEL", "The NOEL can only be a dose you tested, and a small study pushes it up; the benchmark dose uses the whole curve"),
           row("Doses", len(doses), fmt="int")]

    tabs = [
        {"title": "Benchmark dose", "columns": ["", ""], "rows": brows, "chart": res["chart"]},
        {"title": "Dose by dose", "columns": ["", "Response", "Difference from control", "P value"], "rows": nrows},
        {"title": "How it was worked out", "columns": ["", ""], "rows": how},
    ]
    values = {"bmd": num(res["bmd"]), "bmdl": num(res["bmdl"]), "noel": num(noel), "loel": num(loel), "model": res["model"]}
    return {"tabs": tabs, "values": values}


def _bmd_continuous(rows_, bmr, level, bmr_type):
    """An exponential model: response = a × exp(b × dose). The benchmark dose changes the control
    mean by bmr (a fraction of it), or by bmr standard deviations."""
    d = np.array([r["dose"] for r in rows_], float)
    y = np.array([r["value"] for r in rows_], float)
    ctrl = y[d == 0]
    sd = float(np.std(y - _group_means(d, y), ddof=1)) if len(y) > len(set(d)) else float(np.std(y, ddof=1))
    a0 = float(np.mean(ctrl))
    up = float(np.mean(y[d == d.max()])) > a0

    def f(x, a, b):
        return a * np.exp(b * x)

    try:
        p, cov = optimize.curve_fit(f, d, y, p0=[a0, (0.01 if up else -0.01)], maxfev=20000)
    except Exception:
        raise ValueError("The dose-response model could not be fitted.")
    a, b = float(p[0]), float(p[1])
    if abs(b) < 1e-12:
        raise ValueError("The response does not change with dose, so there is no benchmark dose.")
    change = bmr if bmr_type == "relative" else bmr * sd / abs(a)
    target = math.log1p(change if up else -change)
    bmd = target / b
    # Delta method on BMD = ln(1 ± bmr) / b.
    se_b = math.sqrt(max(cov[1, 1], 0.0)) if np.all(np.isfinite(cov)) else float("nan")
    z = float(stats.norm.ppf(0.5 + level / 2))
    lo = hi = None
    if math.isfinite(se_b) and se_b > 0:
        b_lo, b_hi = b - z * se_b, b + z * se_b
        cand = [target / x for x in (b_lo, b_hi) if abs(x) > 1e-12 and target / x > 0]
        if cand:
            lo, hi = min(cand), max(cand)
    xs = np.linspace(0, float(d.max()) * 1.05, 60)
    chart = {"kind": "fitCurves", "logX": False, "xLabel": "Dose", "yLabel": "Response",
             "refY": num(float(f(bmd, a, b))) if bmd and bmd > 0 else None,
             "series": [{"name": "Readings", "points": [{"x": num(x), "y": num(v)} for x, v in zip(d, y)],
                         "curve": {"x": [num(x) for x in xs], "y": [num(v) for v in f(xs, a, b)]}}]}
    text = f"{bmr * 100:g}% change from the control" if bmr_type == "relative" else f"{bmr:g} standard deviations from the control"
    return {"bmd": bmd if bmd > 0 else None, "bmdl": lo, "bmdu": hi, "bmrText": text,
            "model": "Exponential: response = a × exp(b × dose)", "profile": False,
            "fit": f"a = {a:.4g}, b = {b:.4g}", "chart": chart}


def _group_means(d, y):
    out = np.zeros_like(y)
    for x in set(d):
        out[d == x] = np.mean(y[d == x])
    return out


def _bmd_quantal(rows_, bmr, level, bmr_type):
    """A log-logistic model on the fraction affected, with the benchmark dose at extra risk bmr."""
    d = np.array([r["dose"] for r in rows_], float)
    k = np.array([r["affected"] for r in rows_], float)
    nn = np.array([r["total"] for r in rows_], float)

    def prob(x, bg, a, b):
        bg = min(max(bg, 1e-6), 1 - 1e-6)
        return bg + (1 - bg) / (1 + np.exp(-(a + b * np.log(np.maximum(x, 1e-12)))))

    def nll(q):
        bg, a, b = q
        if not (0 <= bg < 1) or b <= 0:
            return 1e12
        p = np.clip(np.where(d > 0, prob(d, bg, a, b), bg), 1e-9, 1 - 1e-9)
        return float(-np.sum(k * np.log(p) + (nn - k) * np.log(1 - p)))

    bg0 = float(k[d == 0].sum() / max(nn[d == 0].sum(), 1))
    best = None
    for a0 in (-2.0, 0.0, 2.0):
        r = optimize.minimize(nll, [max(bg0, 1e-4), a0, 1.0], method="Nelder-Mead", options={"maxiter": 8000, "fatol": 1e-10})
        if best is None or r.fun < best.fun:
            best = r
    bg, a, b = best.x
    # Extra risk: (p(d) − bg) / (1 − bg) = bmr.
    target = bmr if bmr_type == "extra" else bmr / max(1 - bg, 1e-9)
    if not 0 < target < 1:
        raise ValueError("The benchmark response must be between 0 and 1.")
    bmd = float(math.exp((math.log(target / (1 - target)) - a) / b))
    # BMDL by profile likelihood: the lowest dose whose fit is within the chi-square cut.
    cut = best.fun + stats.chi2.ppf(2 * level - 1, 1) / 2

    def profile(x):
        def nll_fixed(q):
            bgq, bq = q
            if not (0 <= bgq < 1) or bq <= 0:
                return 1e12
            aq = math.log(target / (1 - target)) - bq * math.log(max(x, 1e-12))
            return nll([bgq, aq, bq])

        r = optimize.minimize(nll_fixed, [bg, b], method="Nelder-Mead", options={"maxiter": 4000, "fatol": 1e-10})
        return float(r.fun)

    bmdl = _search(profile, cut, bmd, down=True)
    bmdu = _search(profile, cut, bmd, down=False)
    xs = np.linspace(max(1e-6, float(d[d > 0].min()) / 4), float(d.max()) * 1.2, 60)
    chart = {"kind": "fitCurves", "logX": True, "xLabel": "Dose", "yLabel": "Fraction affected",
             "refY": num(float(bg + (1 - bg) * target)),
             "series": [{"name": "Observed", "points": [{"x": num(x), "y": num(ki / ni)} for x, ki, ni in zip(d, k, nn) if x > 0],
                         "curve": {"x": [num(x) for x in xs], "y": [num(v) for v in prob(xs, bg, a, b)]}}]}
    return {"bmd": bmd, "bmdl": bmdl, "bmdu": bmdu, "bmrText": f"{bmr * 100:g}% {'extra' if bmr_type == 'extra' else 'added'} risk",
            "model": "Log-logistic with a background rate", "profile": True,
            "fit": f"background = {bg:.4g}, a = {a:.4g}, b = {b:.4g}", "chart": chart}


def _search(profile, cut, start, down):
    """Walk out from the best dose until the profile crosses the cut, then bisect."""
    step = 0.8 if down else 1.25
    x = start
    for _ in range(60):
        nxt = x * step
        if nxt <= 0 or nxt > 1e12:
            return None
        if profile(nxt) > cut:
            lo, hi = (nxt, x) if down else (x, nxt)
            for _ in range(40):
                mid = math.sqrt(lo * hi)
                if (profile(mid) > cut) == down:
                    lo = mid
                else:
                    hi = mid
            return float(math.sqrt(lo * hi))
        x = nxt
    return None


def _noel(rows_, kind, alpha):
    """The highest dose that does not differ from the control, and the lowest that does."""
    doses = sorted({r["dose"] for r in rows_})
    out = []
    first_hit = None
    ctrl = [r for r in rows_ if r["dose"] == 0]
    if kind == "quantal":
        c_aff = sum(r["affected"] for r in ctrl)
        c_tot = sum(r["total"] for r in ctrl)
        out.append(row_cells("0 (control)", [f"{c_aff:g}/{c_tot:g}", "", ""], ["text", "text", "text"]))
        for d in doses[1:]:
            rs = [r for r in rows_ if r["dose"] == d]
            aff = sum(r["affected"] for r in rs)
            tot = sum(r["total"] for r in rs)
            p = float(stats.fisher_exact([[aff, tot - aff], [c_aff, c_tot - c_aff]])[1])
            out.append({**row_cells(f"{d:g}", [f"{aff:g}/{tot:g}", num(aff / tot - c_aff / c_tot), num(p)], ["text", "sig4", "p"]), "stars": p_summary(p)})
            if p < alpha and first_hit is None:
                first_hit = d
    else:
        groups = [[r["value"] for r in rows_ if r["dose"] == d] for d in doses]
        cm = float(np.mean(groups[0]))
        out.append(row_cells("0 (control)", [num(cm), "", ""], ["sig4", "text", "text"]))
        ps = {}
        if all(len(g) >= 2 for g in groups) and len(groups) > 1:
            try:
                dn = stats.dunnett(*groups[1:], control=groups[0])
                ps = {doses[i + 1]: float(dn.pvalue[i]) for i in range(len(doses) - 1)}
            except Exception:
                ps = {}
        for d in doses[1:]:
            g = [r["value"] for r in rows_ if r["dose"] == d]
            m = float(np.mean(g))
            p = ps.get(d)
            out.append({**row_cells(f"{d:g}", [num(m), num(m - cm), num(p)], ["sig4", "sig4", "p"]), "stars": p_summary(p)})
            if p is not None and p < alpha and first_hit is None:
                first_hit = d
    if first_hit is None:
        return doses[-1], None, out
    below = [d for d in doses if d < first_hit]
    return (below[-1] if below else None), first_hit, out


# ---------- batch (plate or day) effects ----------

BATCH_COLUMNS = {"group": "Group", "batch": "Batch", "value": "Value"}


def run_batch(data, params):
    """Readings taken on several plates or days: how much of the spread is the batch, the group
    means before and after the batch is taken out, and a table of corrected values."""
    found, n, cols = read_columns(data, params, BATCH_COLUMNS, ["group", "batch", "value"])
    recs = []
    for i in range(n):
        g, b, v = text_at(found, "group", i), text_at(found, "batch", i), num_at(found, "value", i)
        if not g or not b or v is None:
            continue
        recs.append({"group": g, "batch": b, "value": float(v)})
    if not recs:
        raise ValueError("No rows with a group, a batch and a reading.")
    how_fix = params.get("method", "mean")
    log = bool(params.get("log", False))
    groups = ordered(r["group"] for r in recs)
    batches = ordered(r["batch"] for r in recs)
    if len(batches) < 2:
        raise ValueError("Correcting for batches needs at least two batches.")
    control = params.get("control") or groups[0]
    y = np.array([r["value"] for r in recs], float)
    if log:
        if np.any(y <= 0):
            raise ValueError("Working on logs needs every reading above zero.")
        y = np.log(y)
    grand = float(np.mean(y))

    # Fit value ~ group + batch by least squares (treatment coding).
    X = np.column_stack([np.ones(len(recs))]
                        + [[1.0 if r["group"] == g else 0.0 for r in recs] for g in groups[1:]]
                        + [[1.0 if r["batch"] == b else 0.0 for r in recs] for b in batches[1:]])
    if np.linalg.matrix_rank(X) < X.shape[1]:
        raise ValueError("Every batch holds only one group, so the batch and the group cannot be told apart.")
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    fitted = X @ beta
    rss = float(np.sum((y - fitted) ** 2))
    dfe = len(recs) - X.shape[1]

    def drop(keep_groups):
        cols_ = [np.ones(len(recs))]
        if keep_groups:
            cols_ += [[1.0 if r["group"] == g else 0.0 for r in recs] for g in groups[1:]]
        else:
            cols_ += [[1.0 if r["batch"] == b else 0.0 for r in recs] for b in batches[1:]]
        M = np.column_stack(cols_)
        q, *_ = np.linalg.lstsq(M, y, rcond=None)
        return float(np.sum((y - M @ q) ** 2))

    arows = []
    total = float(np.sum((y - grand) ** 2))
    for label, ss, df_ in [("Group", drop(False) - rss, len(groups) - 1), ("Batch", drop(True) - rss, len(batches) - 1)]:
        if df_ > 0 and dfe > 0 and rss > 0:
            f = (ss / df_) / (rss / dfe)
            p = float(stats.f.sf(f, df_, dfe))
            arows.append({**row_cells(label, [num(ss), df_, num(f), num(p)], ["sig4", "int", "sig4", "p"]), "stars": p_summary(p)})
    arows.append(row_cells("Left over", [num(rss), dfe, None, None], ["sig4", "int", "sig4", "p"]))
    share = (total - rss - (drop(False) - rss)) / total * 100 if total > 0 else None
    arows.append(row("Share of the spread that is the batch", num(share), fmt="sig4"))

    # Corrected values: take out each batch's own offset, or divide by its control.
    adj = []
    notes = []
    if how_fix == "control":
        for b in batches:
            cb = [r["value"] for r in recs if r["batch"] == b and r["group"] == control]
            if not cb:
                notes.append(f'Batch "{b}" has no {control} reading, so its values keep the mean of every {control} reading.')
        all_ctrl = [r["value"] for r in recs if r["group"] == control]
        if not all_ctrl:
            raise ValueError(f'No reading belongs to the control group "{control}".')
        base_all = float(np.mean(all_ctrl))
        for r in recs:
            cb = [x["value"] for x in recs if x["batch"] == r["batch"] and x["group"] == control]
            base = float(np.mean(cb)) if cb else base_all
            adj.append(r["value"] / base if base else None)
    else:
        for r in recs:
            vals = [x["value"] for x in recs if x["batch"] == r["batch"]]
            off = float(np.mean(vals))
            v = math.log(r["value"]) if log else r["value"]
            o = math.log(off) if log and off > 0 else off
            out = v - o + grand
            adj.append(math.exp(out) if log else out)
    for r, a in zip(recs, adj):
        r["adj"] = a

    grows = []
    for g in groups:
        raw = [r["value"] for r in recs if r["group"] == g]
        fix = [r["adj"] for r in recs if r["group"] == g and r["adj"] is not None]
        grows.append(row_cells(g, [len(raw), num(float(np.mean(raw))), num(float(np.std(raw, ddof=1))) if len(raw) > 1 else None,
                                   num(float(np.mean(fix))) if fix else None, num(float(np.std(fix, ddof=1))) if len(fix) > 1 else None],
                               ["int", "sig4", "sig4", "sig4", "sig4"]))
    # The same comparison before and after.
    grows.append(row("Comparing the groups", section=True))
    p_raw = _compare(groups, {g: [r["value"] for r in recs if r["group"] == g] for g in groups})
    p_adj = _compare(groups, {g: [r["adj"] for r in recs if r["group"] == g and r["adj"] is not None] for g in groups})
    grows.append({**row_cells("Groups differ?", [num(p_raw), num(p_adj), ""], ["p", "p", "text"]), "stars": p_summary(p_adj)})

    brows = [row_cells(b, [sum(1 for r in recs if r["batch"] == b),
                           num(float(np.mean([r["value"] for r in recs if r["batch"] == b]))),
                           ", ".join(sorted({r["group"] for r in recs if r["batch"] == b}))],
                       ["int", "sig4", "text"]) for b in batches]
    how = [row("Correction", "Each batch is shifted so that all batches share one mean" if how_fix == "mean" else f"Every reading is divided by the mean {control} reading of its own batch"),
           row("Working on", "Logs, so the correction is a ratio" if log else "The readings as they are"),
           row("Readings", len(recs), fmt="int")]
    for nt in notes:
        how.append(row("Note", nt))

    tabs = [
        {"title": "Batch effect", "columns": ["", "Sum of squares", "df", "F", "P value"], "rows": arows},
        {"title": "Groups", "columns": ["Group", "N", "Mean as measured", "SD as measured", "Mean corrected", "SD corrected"], "rows": grows},
        {"title": "Batches", "columns": ["Batch", "Readings", "Mean", "Groups on it"], "rows": brows},
        {"title": "How it was worked out", "columns": ["", ""], "rows": how},
    ]
    values = {"groups": groups, "batches": batches, "pRaw": num(p_raw), "pAdj": num(p_adj), "share": num(share),
              "table": {"kind": "column", "columns": [{"title": g, "values": [num(r["adj"]) for r in recs if r["group"] == g]} for g in groups]},
              "yTitle": "Corrected value"}
    return {"tabs": tabs, "values": values}


def _compare(groups, vals):
    usable = [np.asarray(vals[g], float) for g in groups if len(vals.get(g, [])) >= 2]
    if len(usable) < 2:
        return None
    if len(usable) == 2:
        return float(stats.ttest_ind(usable[1], usable[0], equal_var=False).pvalue)
    return float(stats.f_oneway(*usable).pvalue)
