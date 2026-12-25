"""0.35: two tools for data nobody randomised.

  Instrumental variables   when the thing you care about was chosen, not assigned, the plain regression
                           carries whatever drove the choice. An instrument is something that moved the
                           treatment but has no other way of touching the outcome; two-stage least
                           squares uses only the part of the treatment the instrument explains.

  Regression discontinuity when a rule decided who got the treatment at some cutoff, the people just
                           either side of it are as good as randomised. The jump in the outcome at the
                           cutoff is the effect.

Both answer the same worry: that the comparison is between people who differ in more ways than the one
you are studying. Neither rescues a badly chosen instrument or a cutoff people could game, so each
comes with the checks that say whether it holds.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


IV_ROLES = {"outcome": "Outcome", "treatment": "Treatment", "instrument": "Instrument", "instrument2": "Instrument 2", "covariate": "Covariate", "covariate2": "Covariate 2"}
RD_ROLES = {"outcome": "Outcome", "running": "Running", "covariate": "Covariate"}


def _ols(X, y):
    b, *_ = np.linalg.lstsq(X, y, rcond=None)
    e = y - X @ b
    n, k = X.shape
    dof = max(1, n - k)
    s2 = float(e @ e) / dof
    xtx_inv = np.linalg.pinv(X.T @ X)
    se = np.sqrt(np.maximum(np.diag(s2 * xtx_inv), 0.0))
    ss = float(np.sum((y - y.mean()) ** 2))
    r2 = 1 - float(e @ e) / ss if ss > 0 else float("nan")
    return b, se, dof, r2, e


def two_stage(y, d, Z, C):
    """Two-stage least squares: d is the treatment, Z the instruments, C the covariates (no constant)."""
    n = len(y)
    one = np.ones((n, 1))
    X1 = np.column_stack([one, Z, C]) if C.shape[1] else np.column_stack([one, Z])
    g, se1, dof1, r2_first, e1 = _ols(X1, d)
    d_hat = X1 @ g
    X2 = np.column_stack([one, d_hat, C]) if C.shape[1] else np.column_stack([one, d_hat])
    b, _se2, _dof, _r2, _e = _ols(X2, d_hat * 0 + y)
    # The residuals must use the real treatment, not the fitted one.
    Xtrue = np.column_stack([one, d, C]) if C.shape[1] else np.column_stack([one, d])
    resid = y - Xtrue @ b
    dof = max(1, n - X2.shape[1])
    s2 = float(resid @ resid) / dof
    cov = s2 * np.linalg.pinv(X2.T @ X2)
    se = np.sqrt(np.maximum(np.diag(cov), 0.0))
    return b, se, dof, resid, {"first": (g, se1, dof1, r2_first), "dhat": d_hat, "X1": X1}


def first_stage_f(d, Z, C):
    """How strongly the instruments move the treatment, once the covariates are allowed for."""
    n = len(d)
    one = np.ones((n, 1))
    full = np.column_stack([one, Z, C]) if C.shape[1] else np.column_stack([one, Z])
    small = np.column_stack([one, C]) if C.shape[1] else one
    _b, _se, _dof, _r2, e_full = _ols(full, d)
    _b0, _se0, _dof0, _r20, e_small = _ols(small, d)
    rss_f = float(e_full @ e_full)
    rss_s = float(e_small @ e_small)
    q = Z.shape[1]
    df2 = max(1, n - full.shape[1])
    f = ((rss_s - rss_f) / q) / (rss_f / df2) if rss_f > 0 else float("inf")
    return float(f), q, df2, float(stats.f.sf(f, q, df2)) if np.isfinite(f) else 0.0


def sargan(resid, Z, C):
    """With more instruments than treatments, do they all tell the same story?"""
    n = len(resid)
    one = np.ones((n, 1))
    X = np.column_stack([one, Z, C]) if C.shape[1] else np.column_stack([one, Z])
    _b, _se, _dof, r2, _e = _ols(X, resid)
    stat = n * r2
    df = Z.shape[1] - 1
    return float(stat), int(df), float(stats.chi2.sf(stat, df)) if df > 0 else float("nan")


def _column(found, key, n_rows):
    v = found.get(key)
    if v is None:
        return None
    out = []
    for i in range(n_rows):
        x = num_at(found, key, i)
        if x is None:
            t = text_at(found, key, i)
            out.append(t if t else None)
        else:
            out.append(float(x))
    return out


def _numeric(col, name):
    """A column of numbers, or a two-value text column turned into 0 and 1."""
    if all(isinstance(x, (int, float)) or x is None for x in col):
        return np.array([np.nan if x is None else float(x) for x in col], float), name
    levels = sorted({str(x) for x in col if x not in (None, "")})
    if len(levels) != 2:
        raise ValueError(f'"{name}" holds words with {len(levels)} values. A model needs numbers, or a column with two values.')
    return np.array([np.nan if x in (None, "") else float(levels.index(str(x))) for x in col], float), f"{name} ({levels[1]} against {levels[0]})"


def run_iv(data, params):
    """Two-stage least squares, with the checks that say whether the instrument holds."""
    found, n_rows, cols = read_columns(data, params, IV_ROLES, required=["outcome", "treatment", "instrument"])
    pieces = {}
    names = {}
    for key in ("outcome", "treatment", "instrument", "instrument2", "covariate", "covariate2"):
        col = _column(found, key, n_rows)
        if col is None:
            continue
        pieces[key], names[key] = _numeric(col, cols.get(key, key))
    Zs = [pieces[k] for k in ("instrument", "instrument2") if k in pieces]
    Cs = [pieces[k] for k in ("covariate", "covariate2") if k in pieces]
    stack = [pieces["outcome"], pieces["treatment"]] + Zs + Cs
    M = np.column_stack(stack)
    keep = np.all(np.isfinite(M), axis=1)
    if int(keep.sum()) < 20:
        raise ValueError(f"Two-stage least squares needs at least twenty complete rows; {int(keep.sum())} were found.")
    M = M[keep]
    y, d = M[:, 0], M[:, 1]
    Z = M[:, 2:2 + len(Zs)]
    C = M[:, 2 + len(Zs):]
    n = len(y)

    f, q, df2, pf = first_stage_f(d, Z, C)
    b, se, dof, resid, extra = two_stage(y, d, Z, C)
    est = float(b[1])
    s = float(se[1])
    tc = stats.t.ppf(0.975, dof)
    pv = float(2 * stats.t.sf(abs(est / s), dof)) if s > 0 else float("nan")

    Xols = np.column_stack([np.ones(n), d, C]) if C.shape[1] else np.column_stack([np.ones(n), d])
    bo, seo, dofo, _r2o, _eo = _ols(Xols, y)
    ols_est, ols_se = float(bo[1]), float(seo[1])
    # Wu-Hausman: put the first-stage residual beside the treatment and see whether it earns its place.
    v = d - extra["dhat"]
    Xh = np.column_stack([Xols, v])
    bh, seh, dofh, _r2h, _eh = _ols(Xh, y)
    t_h = float(bh[-1] / seh[-1]) if seh[-1] > 0 else float("nan")
    p_h = float(2 * stats.t.sf(abs(t_h), dofh)) if np.isfinite(t_h) else float("nan")

    main = [
        row("The effect of the treatment", section=True),
        row_cells("Two-stage least squares", [num(est), num(s), num(pv), {"low": num(est - tc * s), "high": num(est + tc * s)}], ["sig4", "sig4", "p", "ci"]),
        row_cells("Ordinary regression, for comparison", [num(ols_est), num(ols_se), num(float(2 * stats.t.sf(abs(ols_est / ols_se), dofo))) if ols_se > 0 else num(float("nan")),
                                                          {"low": num(ols_est - stats.t.ppf(0.975, dofo) * ols_se), "high": num(ols_est + stats.t.ppf(0.975, dofo) * ols_se)}], ["sig4", "sig4", "p", "ci"]),
        row("Difference between the two", num(est - ols_est), fmt="sig4"),
        row("Rows used", n, fmt="int"),
        row("What it means", section=True),
        row("Verdict", "The instrument changes the answer: what people chose was tangled up with the outcome." if abs(est - ols_est) > 1.96 * max(s, 1e-12) / 2 and np.isfinite(p_h) and p_h < 0.05
            else "The two answers agree, so the plain regression was not badly misled here.", fmt="text"),
        row("Reading it", "Two-stage least squares uses only the part of the treatment the instrument explains, which is why its interval "
                          "is wider than the plain regression's. A wider interval around an honest number beats a narrow one around a "
                          "biased one.", fmt="text"),
    ]
    tabs = [{"title": "What the treatment does", "columns": ["", "Estimate", "Std. Error", "P value", "95% CI"], "rows": main}]

    g, se1, dof1, r2_first = extra["first"]
    checks = [
        row("Is the instrument strong enough?", section=True),
        row_cells("F for the instruments in the first stage", [num(f), q, df2, num(pf)], ["sig4", "int", "int", "p"]),
        row("R\u00b2 of the first stage", num(r2_first), fmt="sig4"),
        row("Verdict", "Strong enough: F is above 10." if f >= 10 else "Weak instrument: F is below 10, so the estimate above can be badly off, and its interval too narrow. Treat it as a hint, not an answer.", fmt="text"),
        row("Was the plain regression misled? (Wu-Hausman)", section=True),
        row_cells("Test", [num(t_h), dofh, num(p_h)], ["sig4", "int", "p"]),
        row("Verdict", "Yes: the treatment was tangled up with the outcome, so the instrument earns its keep."
            if np.isfinite(p_h) and p_h < 0.05 else "No sign of it: the plain regression would have done, and is more precise.", fmt="text"),
    ]
    if Z.shape[1] > 1:
        st, sdf, sp = sargan(resid, Z, C)
        checks += [
            row("Do the instruments agree? (Sargan)", section=True),
            row_cells("Test", [num(st), sdf, num(sp)], ["sig4", "int", "p"]),
            row("Verdict", "They disagree, so at least one of them is doing something to the outcome besides moving the treatment."
                if np.isfinite(sp) and sp < 0.05 else "They tell the same story, as they should.", fmt="text"),
        ]
    checks += [
        row("What it means", section=True),
        row("Reading it", "No test can show that an instrument has no other path to the outcome; that is an argument you make, not a number. "
                          "These checks only catch an instrument that is too weak, or a set of them that disagree.", fmt="text"),
    ]
    tabs.append({"title": "Does the instrument hold?", "columns": ["", "Value", "df", "df 2", "P value"], "rows": checks})

    fs = [row("The first stage", section=True), row(f"What moves {names.get('treatment', 'the treatment')}", "", fmt="text")]
    labels = ["Constant"] + [names[k] for k in ("instrument", "instrument2") if k in pieces] + [names[k] for k in ("covariate", "covariate2") if k in pieces]
    for i, lab in enumerate(labels):
        t_i = float(g[i] / se1[i]) if se1[i] > 0 else float("nan")
        fs.append(row_cells(lab, [num(float(g[i])), num(float(se1[i])), num(float(2 * stats.t.sf(abs(t_i), dof1))) if np.isfinite(t_i) else num(float("nan"))], ["sig4", "sig4", "p"]))
    tabs.append({"title": "The first stage", "columns": ["", "Estimate", "Std. Error", "P value"], "rows": fs})

    return {"tabs": tabs, "values": {"iv": num(est), "ols": num(ols_est), "firstF": num(f), "hausmanP": num(p_h), "rows": n,
                                     "ivP": num(pv)}}


def triangular(u):
    return np.maximum(0.0, 1.0 - np.abs(u))


def local_linear(x, y, h, side):
    """A weighted straight line on one side of the cutoff, read at the cutoff itself."""
    m = (x >= 0) if side == "right" else (x < 0)
    xs, ys = x[m], y[m]
    w = triangular(xs / h)
    use = w > 0
    xs, ys, w = xs[use], ys[use], w[use]
    if len(xs) < 5:
        return float("nan"), float("nan"), 0
    W = np.sqrt(w)
    X = np.column_stack([np.ones(len(xs)), xs]) * W[:, None]
    Y = ys * W
    b, *_ = np.linalg.lstsq(X, Y, rcond=None)
    e = Y - X @ b
    dof = max(1, len(xs) - 2)
    s2 = float(e @ e) / dof
    cov = s2 * np.linalg.pinv(X.T @ X)
    return float(b[0]), float(math.sqrt(max(cov[0, 0], 0.0))), int(len(xs))


def rd_bandwidth(x, y):
    """A workable bandwidth: Silverman's rule on the running variable, widened so each side keeps enough points."""
    s = float(np.std(x))
    n = len(x)
    h = 1.06 * s * n ** (-1 / 5) * 2.5
    for _ in range(40):
        left = int(np.sum((x < 0) & (x > -h)))
        right = int(np.sum((x >= 0) & (x < h)))
        if min(left, right) >= 20 or h > 3 * s:
            break
        h *= 1.15
    return float(h)


def run_rdd(data, params):
    """The jump at the cutoff: a local linear fit each side, read where the rule bites."""
    found, n_rows, cols = read_columns(data, params, RD_ROLES, required=["outcome", "running"])
    cut = float(params.get("cutoff", 0) or 0)
    y_raw = _column(found, "outcome", n_rows)
    x_raw = _column(found, "running", n_rows)
    y, y_name = _numeric(y_raw, cols.get("outcome", "Outcome"))
    x, x_name = _numeric(x_raw, cols.get("running", "Running"))
    keep = np.isfinite(y) & np.isfinite(x)
    y, x = y[keep], x[keep] - cut
    if len(y) < 40:
        raise ValueError(f"A discontinuity needs at least forty rows with both values; {len(y)} were found.")
    if not ((x < 0).sum() >= 10 and (x >= 0).sum() >= 10):
        raise ValueError("There must be at least ten rows on each side of the cutoff. Check that the cutoff is on the same scale as the column.")
    above = str(params.get("above", "higher"))
    h = float(params.get("bandwidth") or 0) or rd_bandwidth(x, y)

    def jump(hh):
        lo, se_lo, n_lo = local_linear(x, y, hh, "left")
        hi, se_hi, n_hi = local_linear(x, y, hh, "right")
        est = hi - lo
        se = math.sqrt(se_lo ** 2 + se_hi ** 2) if np.isfinite(se_lo) and np.isfinite(se_hi) else float("nan")
        return est, se, n_lo, n_hi, lo, hi

    est, se, n_lo, n_hi, lo, hi = jump(h)
    z = est / se if se and np.isfinite(se) and se > 0 else float("nan")
    pv = float(2 * stats.norm.sf(abs(z))) if np.isfinite(z) else float("nan")
    main = [
        row("The jump at the cutoff", section=True),
        row("Just below the cutoff", num(lo), fmt="sig4"),
        row("Just above the cutoff", num(hi), fmt="sig4"),
        row_cells("The jump", [num(est), num(se), num(pv), {"low": num(est - 1.96 * se), "high": num(est + 1.96 * se)} if np.isfinite(se) else num(float("nan"))], ["sig4", "sig4", "p", "ci"]),
        row("P value summary", p_summary(num(pv)), fmt="text"),
        row("Bandwidth used", num(h), fmt="sig4"),
        row_cells("Rows inside it", [n_lo, n_hi], ["int", "int"]),
        row("What it means", section=True),
        row("Verdict", f"The outcome jumps at the cutoff, by {abs(est):.3g} {'up' if est > 0 else 'down'}." if np.isfinite(pv) and pv < 0.05
            else "No jump worth reporting at the cutoff.", fmt="text"),
        row("Reading it", "This is the effect for people right at the cutoff, and only for them. Someone far from it may be helped or "
                          "harmed quite differently, which is the price of this design.", fmt="text"),
    ]
    tabs = [{"title": "The jump at the cutoff", "columns": ["", "Value", "Std. Error", "P value", "95% CI"], "rows": main}]

    # Does the answer hold as the window changes?
    band = [row("The same jump at other bandwidths", section=True)]
    for mult in (0.5, 0.75, 1.0, 1.5, 2.0):
        e2, s2, nl, nr, _lo, _hi = jump(h * mult)
        p2 = float(2 * stats.norm.sf(abs(e2 / s2))) if s2 and np.isfinite(s2) and s2 > 0 else float("nan")
        band.append(row_cells(f"{mult:g} \u00d7 the bandwidth", [num(h * mult), num(e2), num(s2), num(p2), nl + nr], ["sig4", "sig4", "sig4", "p", "int"]))
    band += [
        row("What it means", section=True),
        row("Verdict", "The jump holds as the window widens and narrows." if all(np.isfinite(jump(h * m)[0]) for m in (0.5, 2.0)) and
            abs(jump(h * 0.5)[0] - jump(h * 2.0)[0]) < 1.5 * abs(est if est else 1) else
            "The jump moves about as the window changes, so lean on it lightly.", fmt="text"),
    ]
    tabs.append({"title": "Does it hold at other windows?", "columns": ["", "Bandwidth", "Jump", "Std. Error", "P value", "Rows"], "rows": band})

    # Did people crowd one side of the cutoff, and does the jump appear where no rule is?
    inner = h / 2
    left = int(np.sum((x < 0) & (x > -inner)))
    right = int(np.sum((x >= 0) & (x < inner)))
    pb = float(stats.binomtest(right, left + right, 0.5).pvalue) if left + right else float("nan")
    # Pretend cutoffs sit well away from the real one and use only the rows on their own side of it,
    # so the real jump cannot leak into them.
    placebo = []
    for side in ("left", "right"):
        m = x < 0 if side == "left" else x >= 0
        xs_side, ys_side = x[m], y[m]
        if len(xs_side) < 40:
            continue
        for q in (35.0, 65.0):
            c = float(np.percentile(xs_side, q))
            xs = xs_side - c
            hh = min(h, abs(c) / 1.2) if c else h
            lo_p, se_lo, nl = local_linear(xs, ys_side, hh, "left")
            hi_p, se_hi, nr = local_linear(xs, ys_side, hh, "right")
            e3 = hi_p - lo_p
            s3 = math.sqrt(se_lo ** 2 + se_hi ** 2) if np.isfinite(se_lo) and np.isfinite(se_hi) else float("nan")
            p3 = float(2 * stats.norm.sf(abs(e3 / s3))) if s3 and np.isfinite(s3) and s3 > 0 else float("nan")
            placebo.append((c + cut, e3, s3, p3))
    fake = sum(1 for _c, _e, _s, p3 in placebo if np.isfinite(p3) and p3 < 0.05)
    n_placebo = len(placebo)
    checks = [
        row("Did people crowd one side of the cutoff?", section=True),
        row_cells("Rows just below and just above", [left, right], ["int", "int"]),
        row("P value for an even split", num(pb), fmt="p"),
        row("Verdict", "One side is crowded, which is what you see when people can place themselves. The design may not hold."
            if np.isfinite(pb) and pb < 0.05 else "The two sides are evenly filled, as they should be if nobody could choose their side.", fmt="text"),
        row("A jump where there is no rule", section=True),
        row("How it is tested", "Each pretend cutoff sits away from the real one and uses only the rows on its own side, so the real jump cannot reach it.", fmt="text"),
    ]
    for c, e3, s3, p3 in placebo:
        checks.append(row_cells(f"Pretend cutoff at {c:+.3g}", [num(e3), num(s3), num(p3)], ["sig4", "sig4", "p"]))
    checks += [
        row("What it means", section=True),
        row("Verdict", f"{fake} of the {n_placebo} pretend cutoffs also jump, so the real one is not as special as it looks." if fake
            else "None of the pretend cutoffs jump, which is what you want to see.", fmt="text"),
    ]
    tabs.append({"title": "Checks on the design", "columns": ["", "Value", "Std. Error", "P value"], "rows": checks})

    # The picture: binned averages with the two fitted lines.
    edges = np.linspace(-h, h, 21)
    cx, cy = [], []
    for a, b2 in zip(edges[:-1], edges[1:]):
        m = (x >= a) & (x < b2)
        if m.sum():
            cx.append(float((a + b2) / 2 + cut))
            cy.append(float(np.mean(y[m])))
    gx_l = np.linspace(-h, 0, 30)
    gx_r = np.linspace(0, h, 30)

    def line(side, gx):
        m = (x >= 0) if side == "right" else (x < 0)
        w = triangular(x[m] / h)
        use = w > 0
        X = np.column_stack([np.ones(int(use.sum())), x[m][use]]) * np.sqrt(w[use])[:, None]
        b2, *_ = np.linalg.lstsq(X, y[m][use] * np.sqrt(w[use]), rcond=None)
        return [float(b2[0] + b2[1] * g) for g in gx]

    chart = {"kind": "curves", "xLabel": x_name, "yLabel": y_name,
             "curves": [{"title": "Below the cutoff", "x": [float(g + cut) for g in gx_l], "y": line("left", gx_l)},
                        {"title": "Above the cutoff", "x": [float(g + cut) for g in gx_r], "y": line("right", gx_r)}],
             "points": [{"title": "Averages in bands", "x": cx, "y": cy}]}
    tabs[0]["chart"] = chart

    return {"tabs": tabs, "values": {"jump": num(est), "jumpP": num(pv), "bandwidth": num(h), "rows": len(y),
                                     "crowdP": num(pb), "fakeJumps": fake}}
