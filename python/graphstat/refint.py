"""0.33: reference intervals — the range a lab calls normal.

The central 95% of results from a healthy reference sample, with confidence limits on each end so
it is plain how firm those ends are. Three ways of finding it, chosen the way laboratory guidance
does: rank-based (no distribution assumed, needs about 120 samples), parametric after a transform
if one helps, and a robust method for small samples. Groups (men and women, children and adults)
are tested to see whether they need intervals of their own.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"value": "Value", "group": "Group"}


def _read(data, params):
    found, n, _ = read_columns(data, params, ROLES, required=["value"])
    vals, groups = [], []
    for i in range(n):
        v = num_at(found, "value", i)
        if v is None:
            continue
        vals.append(float(v))
        groups.append(text_at(found, "group", i) or "")
    if len(vals) < 20:
        raise ValueError("A reference interval needs at least 20 results; laboratory guidance asks for 120 for the rank-based method.")
    return np.array(vals), groups


def robust_centre(x, iters=50):
    """Horn's biweight location and scale, for a small reference sample."""
    x = np.asarray(x, float)
    med = float(np.median(x))
    mad = float(np.median(np.abs(x - med))) or 1e-12
    T, S = med, 1.4826 * mad
    for _ in range(iters):
        u = (x - T) / (9 * 1.4826 * mad if mad else 1e-12)
        w = np.where(np.abs(u) < 1, (1 - u ** 2) ** 2, 0.0)
        T_new = float(np.sum(w * x) / np.sum(w)) if np.sum(w) else T
        u2 = (x - T_new) / (9 * 1.4826 * mad if mad else 1e-12)
        inside = np.abs(u2) < 1
        num_ = np.sum((x[inside] - T_new) ** 2 * (1 - u2[inside] ** 2) ** 4)
        den = np.sum((1 - u2[inside] ** 2) * (1 - 5 * u2[inside] ** 2))
        S_new = math.sqrt(len(x) * num_) / abs(den) if den else S
        if abs(T_new - T) < 1e-12 and abs(S_new - S) < 1e-12:
            T, S = T_new, S_new
            break
        T, S = T_new, S_new
    return T, S


def _rank_ci(n, p, conf=0.90):
    """Confidence limits of a percentile by rank (binomial), as laboratory guidance gives them."""
    lo = stats.binom.ppf((1 - conf) / 2, n, p)
    hi = stats.binom.ppf(1 - (1 - conf) / 2, n, p) + 1
    return int(max(1, lo)), int(min(n, hi))


def _parametric(x, cover, conf):
    z = float(stats.norm.ppf(0.5 + cover / 2))
    n = len(x)
    m, sd = float(np.mean(x)), float(np.std(x, ddof=1))
    se = sd * math.sqrt(1 / n + z * z / (2 * (n - 1)))
    t = float(stats.t.ppf(0.5 + conf / 2, n - 1))
    return (m - z * sd, m + z * sd), (t * se, t * se)


def _log_helps(x):
    """Does a log transform make the sample look more normal?"""
    if np.any(x <= 0) or len(x) < 8:
        return False, None, None
    p_raw = float(stats.shapiro(x).pvalue) if len(x) <= 5000 else 1.0
    lg = np.log(x)
    p_log = float(stats.shapiro(lg).pvalue) if len(lg) <= 5000 else 1.0
    return p_log > p_raw and p_log > 0.05 and p_raw < 0.05, p_raw, p_log


def _interval(x, cover, conf, how):
    """Returns (low, high, low CI, high CI, method name, notes)."""
    n = len(x)
    xs = np.sort(x)
    p_lo, p_hi = (1 - cover) / 2, 0.5 + cover / 2
    use_log, p_raw, p_log = _log_helps(x)
    if how == "auto":
        how = "rank" if n >= 120 else ("robust" if n < 40 else "parametric")
    if how == "rank":
        lo = float(np.quantile(xs, p_lo))
        hi = float(np.quantile(xs, p_hi))
        a1, a2 = _rank_ci(n, p_lo, conf)
        b1, b2 = _rank_ci(n, p_hi, conf)
        lo_ci = (float(xs[a1 - 1]), float(xs[a2 - 1]))
        hi_ci = (float(xs[b1 - 1]), float(xs[b2 - 1]))
        return lo, hi, lo_ci, hi_ci, "Rank-based (no distribution assumed)", []
    if how == "robust":
        T, S = robust_centre(x)
        z = float(stats.norm.ppf(p_hi))
        lo, hi = T - z * S, T + z * S
        # Bootstrap the ends, which is how the robust method is usually given a confidence interval.
        rng = np.random.default_rng(7)
        boot = []
        for _ in range(400):
            s = rng.choice(x, size=n, replace=True)
            Tb, Sb = robust_centre(s)
            boot.append((Tb - z * Sb, Tb + z * Sb))
        bl = np.array([b[0] for b in boot])
        bh = np.array([b[1] for b in boot])
        q = [(1 - conf) / 2, 0.5 + conf / 2]
        return lo, hi, (float(np.quantile(bl, q[0])), float(np.quantile(bl, q[1]))), (float(np.quantile(bh, q[0])), float(np.quantile(bh, q[1]))), "Robust (biweight), for a small sample", []
    work = np.log(x) if use_log else x
    (lo, hi), (hw_lo, hw_hi) = _parametric(work, cover, conf)
    back = (lambda v: math.exp(v)) if use_log else (lambda v: v)
    notes = []
    if use_log:
        notes.append(f"The results were skewed (normality P = {p_raw:.4g}), so the interval was worked out on the logarithm (P = {p_log:.4g}) and turned back.")
    return back(lo), back(hi), (back(lo - hw_lo), back(lo + hw_lo)), (back(hi - hw_hi), back(hi + hw_hi)), "Parametric" + (" on the logarithm" if use_log else ""), notes


def run_refint(data, params):
    """A reference interval for a laboratory test, with confidence limits on each end."""
    x, groups = _read(data, params)
    cover = float(params.get("coverage", 0.95))
    conf = float(params.get("ciLevel", 0.90))
    how = params.get("method", "auto")
    n = len(x)
    lo, hi, lo_ci, hi_ci, name, notes = _interval(x, cover, conf, how)
    pc = f"{cover * 100:g}%"
    cc = f"{conf * 100:g}%"

    main = [
        row(f"Lower limit ({(1 - cover) / 2 * 100:g}th percentile)", num(lo), fmt="sig4"),
        row(f"{cc} confidence interval of that limit", {"low": num(lo_ci[0]), "high": num(lo_ci[1])}, fmt="ci"),
        row(f"Upper limit ({(0.5 + cover / 2) * 100:g}th percentile)", num(hi), fmt="sig4"),
        row(f"{cc} confidence interval of that limit", {"low": num(hi_ci[0]), "high": num(hi_ci[1])}, fmt="ci"),
        row("The sample", section=True),
        row("Results used", n, fmt="int"),
        row("Median", num(float(np.median(x))), fmt="sig4"),
        row("Mean", num(float(np.mean(x))), fmt="sig4"),
        row("SD", num(float(np.std(x, ddof=1))), fmt="sig4"),
        row("Method", name, fmt="text"),
    ]
    for t in notes:
        main.append(row("Note", t, fmt="text"))
    if n < 120:
        main.append(row("How firm is it", f"Laboratory guidance asks for 120 results before the rank-based interval; with {n} the ends are uncertain, which the confidence intervals above show. {'A robust method was used instead.' if n < 40 else 'A parametric interval was used instead.'}", fmt="text"))
    else:
        main.append(row("How firm is it", "With 120 results or more the rank-based interval is the one laboratory guidance prefers, because it assumes no particular distribution.", fmt="text"))

    # Values that would sit outside the interval, and whether any look like outliers worth a second look.
    out_lo = int(np.sum(x < lo))
    out_hi = int(np.sum(x > hi))
    q1, q3 = float(np.quantile(x, 0.25)), float(np.quantile(x, 0.75))
    fence = 3.0 * (q3 - q1)
    far = [float(v) for v in x if v < q1 - fence or v > q3 + fence]
    checks = [
        row_cells("Below the lower limit", [out_lo, num(100 * out_lo / n)], ["int", "sig4"]),
        row_cells("Above the upper limit", [out_hi, num(100 * out_hi / n)], ["int", "sig4"]),
        row("Far-out values", section=True),
        row_cells("Values more than three box-widths beyond the quartiles", [len(far)], ["int"]),
    ]
    if far:
        kept_lo, kept_hi, *_ = _interval(np.array([v for v in x if v not in far]), cover, conf, how)
        checks += [
            row("Without them the limits would be", f"{kept_lo:.4g} to {kept_hi:.4g}", fmt="text"),
            row("What to do", "Check those results in the laboratory record before dropping them: a real but rare value belongs in the interval, a transcription error does not.", fmt="text"),
        ]

    # Bigger sample, firmer ends.
    want = []
    for m in (40, 80, 120, 200, 400):
        xs = np.sort(x)
        z = float(stats.norm.ppf(0.5 + cover / 2))
        sd = float(np.std(x, ddof=1))
        se = sd * math.sqrt(1 / m + z * z / (2 * (m - 1)))
        want.append(row_cells(f"{m} results", [num(2 * float(stats.norm.ppf(0.5 + conf / 2)) * se)], ["sig4"]))
    checks += [row("How wide the confidence interval of a limit would be", section=True)] + want

    tabs = [
        {"title": f"{pc} reference interval", "columns": ["", ""], "rows": main,
         "chart": {"kind": "histogram", "xLabel": "Result", "yLabel": "How many",
                   "centers": [float(v) for v in (np.histogram(x, bins=min(25, max(8, n // 8)))[1][:-1] + np.diff(np.histogram(x, bins=min(25, max(8, n // 8)))[1]) / 2)],
                   "width": float(np.diff(np.histogram(x, bins=min(25, max(8, n // 8)))[1])[0]),
                   "sets": [{"title": "Reference sample", "y": [int(v) for v in np.histogram(x, bins=min(25, max(8, n // 8)))[0]]}]}},
        {"title": "Checks", "columns": ["", "How many", "Percent"], "rows": checks},
    ]

    # Do the groups need intervals of their own? Harris and Boyd's criterion.
    names = sorted({g for g in groups if g})
    if len(names) >= 2:
        rows_g = []
        parts = {}
        for g in names:
            gx = x[np.array([gg == g for gg in groups])]
            if len(gx) < 20:
                rows_g.append(row_cells(g, [len(gx), None, None, None], ["int", "sig4", "sig4", "text"]))
                continue
            glo, ghi, *_rest = _interval(gx, cover, conf, how)
            parts[g] = gx
            rows_g.append(row_cells(g, [len(gx), num(glo), num(ghi), f"{np.mean(gx):.4g} ± {np.std(gx, ddof=1):.4g}"], ["int", "sig4", "sig4", "text"]))
        keys = list(parts)
        if len(keys) >= 2:
            a, b = parts[keys[0]], parts[keys[1]]
            n1, n2 = len(a), len(b)
            # Harris and Boyd: the difference in means against its own standard error, judged
            # against a bar that rises with the sample size, so a tiny difference in a big sample
            # does not split the interval.
            sed = math.sqrt(np.var(a, ddof=1) / n1 + np.var(b, ddof=1) / n2)
            z_star = abs(float(np.mean(a) - np.mean(b))) / sed if sed > 0 else float("inf")
            crit = 3.0 * math.sqrt((n1 + n2) / 2 / 120.0)
            t_, p_ = stats.ttest_ind(a, b, equal_var=False)
            rows_g += [
                row("Do they need their own intervals?", section=True),
                row("Harris and Boyd's z*", num(z_star), fmt="sig4"),
                row("Above this, split them", num(crit), fmt="sig4"),
                row("Verdict", "Give each group its own reference interval." if z_star > crit else "One interval for everyone is enough.", fmt="text"),
                row("Difference in means, Welch's t test", num(float(p_)), fmt="p"),
                row("P value summary", p_summary(num(float(p_))), fmt="text"),
                row("Why not the t test alone", "With many results even a tiny difference is significant, so laboratory guidance asks whether the groups differ enough to matter, not merely whether they differ.", fmt="text"),
            ]
        tabs.append({"title": "By group", "columns": ["Group", "Results", "Lower limit", "Upper limit", "Mean ± SD"], "rows": rows_g})

    return {"tabs": tabs, "values": {"low": num(lo), "high": num(hi), "n": n, "method": name, "coverage": cover,
                                     "lowCI": [num(lo_ci[0]), num(lo_ci[1])], "highCI": [num(hi_ci[0]), num(hi_ci[1])]}}
