"""Unpaired t test: standard (equal SDs) and Welch, from raw values or from mean/SD/n."""
import math

import numpy as np
from scipy import stats

from . import exact
from . import effect
from ._util import clean, columns_raw, matched_rows, midranks, num, p_summary, row, row_cells, tie_sum
from .multcomp import s4


def _summ(col):
    """Return (mean, sd, n) for a column given as raw values or as summary data."""
    if "summary" in col:
        s = col["summary"]
        if not s or s.get("mean") is None:
            raise ValueError(f'"{col["title"]}" has no mean entered.')
        if s.get("n") is None:
            raise ValueError(f'"{col["title"]}": this test needs N. Use a table format that includes N (mean, SD and N).')
        n = int(s["n"])
        if s.get("sd") is not None:
            sd = float(s["sd"])
        elif s.get("sem") is not None:
            sd = float(s["sem"]) * math.sqrt(n)
        else:
            raise ValueError(f'"{col["title"]}": this test needs an SD, SEM or %CV.')
        return float(s["mean"]), sd, n
    x = clean(col["values"])
    if len(x) < 2:
        raise ValueError(f'"{col["title"]}" needs at least two values.')
    return float(np.mean(x)), float(np.std(x, ddof=1)), len(x)


def run_unpaired(data, params):
    cols = data["columns"]
    if len(cols) != 2:
        raise ValueError("Choose exactly two data sets to compare.")
    welch = params.get("welch", True)
    tails = int(params.get("tails", 2))
    ci_level = float(params.get("ciLevel", 0.95))
    direction = params.get("direction", "BminusA")  # or AminusB
    alpha = 1 - ci_level

    a, b = cols
    m1, s1, n1 = _summ(a)
    m2, s2, n2 = _summ(b)
    v1, v2 = s1 * s1, s2 * s2
    diff = (m2 - m1) if direction == "BminusA" else (m1 - m2)

    if welch:
        se = math.sqrt(v1 / n1 + v2 / n2)
        df = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1))
    else:
        df = n1 + n2 - 2
        sp2 = ((n1 - 1) * v1 + (n2 - 1) * v2) / df
        se = math.sqrt(sp2 * (1 / n1 + 1 / n2))
    if se == 0:
        raise ValueError("Both groups have no variation, so a t test is not possible.")
    t = diff / se
    if tails == 2:
        p = 2 * stats.t.sf(abs(t), df)
        tcrit = stats.t.ppf(1 - alpha / 2, df)
        ci = (diff - tcrit * se, diff + tcrit * se)
    else:
        p = stats.t.sf(abs(t), df)
        tcrit = stats.t.ppf(1 - alpha, df)
        ci = (diff - tcrit * se, math.inf) if diff > 0 else (-math.inf, diff + tcrit * se)
    r2 = t * t / (t * t + df)

    # F test to compare variances (larger variance on top)
    if v1 > 0 and v2 > 0:
        if v2 >= v1:
            F, dfn, dfd = v2 / v1, n2 - 1, n1 - 1
        else:
            F, dfn, dfd = v1 / v2, n1 - 1, n2 - 1
        pF = min(1.0, 2 * stats.f.sf(F, dfn, dfd))
    else:
        F = dfn = dfd = pF = None

    test_name = "Welch's t test" if welch else "Unpaired t test"
    diff_label = "Difference between means (B - A) ± SEM" if direction == "BminusA" else "Difference between means (A - B) ± SEM"
    ci_label = f"{ci_level * 100:g}% confidence interval"
    sig = p < (1 - ci_level) if ci_level else p < 0.05
    rows = [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Column B", b["title"], fmt="text"),
        row("vs.", "vs.", fmt="text"),
        row("Column A", a["title"], fmt="text"),
        row(test_name, section=True),
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row(f"Significantly different (P < {1 - ci_level:.2g})?", "Yes" if sig else "No", fmt="text"),
        row("One- or two-tailed P value?", "Two-tailed" if tails == 2 else "One-tailed", fmt="text"),
        row("t, df", {"t": num(t), "df": num(df)}, fmt="tdf"),
        row("How big is the difference?", section=True),
        row("Mean of column A", num(m1), fmt="sig4"),
        row("Mean of column B", num(m2), fmt="sig4"),
        row(diff_label, {"value": num(diff), "pm": num(se)}, fmt="pm"),
        row(ci_label, {"low": num(ci[0]), "high": num(ci[1])}, fmt="ci"),
        row("R squared (eta squared)", num(r2), fmt="sig4"),
    ]
    es = effect.two_group(m1, s1, n1, m2, s2, n2, diff, ci_level)
    if es:
        L = f"{ci_level * 100:g}% CI"
        rows += [
            row("Effect size (standardized difference)", section=True),
            row("Cohen's d (difference / pooled SD)", num(es["d"]), fmt="sig4"),
            row(f"{L} of Cohen's d", {"low": num(es["dLow"]), "high": num(es["dHigh"])}, fmt="ci"),
            row("Hedges' g (corrected for small samples)", num(es["g"]), fmt="sig4"),
            row(f"{L} of Hedges' g", {"low": num(es["gLow"]), "high": num(es["gHigh"])}, fmt="ci"),
            row("Glass's delta (difference / SD of the reference group)", num(es["glass"]), fmt="sig4"),
        ]
    if F is not None:
        rows += [
            row("F test to compare variances", section=True),
            row("F, DFn, Dfd", {"F": num(F), "dfn": dfn, "dfd": dfd}, fmt="fdf"),
            row("P value", num(pF), fmt="p"),
            row("P value summary", p_summary(pF), fmt="text"),
            row("Significantly different (P < 0.05)?", "Yes" if pF < 0.05 else "No", fmt="text"),
        ]
    rows += [
        row("Data analyzed", section=True),
        row("Sample size, column A", n1, fmt="int"),
        row("Sample size, column B", n2, fmt="int"),
    ]
    est = _estimation_tab(a, b, m1, m2, diff, ci, ci_level, direction, False)
    return {
        "tabs": [{"title": test_name, "columns": ["", ""], "rows": rows}, est],
        "values": {"p": num(p), "t": num(t), "df": num(df), "diff": num(diff), "se": num(se),
                   "ciLow": num(ci[0]), "ciHigh": num(ci[1]), "r2": num(r2), "F": num(F), "pF": num(pF),
                   "cohenD": num(es["d"]) if es else None, "hedgesG": num(es["g"]) if es else None,
                   "comparisons": [{"i": 0, "j": 1, "p": num(p)}]},
    }


def _estimation_tab(a, b, m1, m2, diff, ci, level, direction, paired, names=None):
    """Estimation plot: the data of both groups, and the difference with its CI on its own axis."""
    va = [float(v) for v in (a.get("values") or []) if v is not None]
    vb = [float(v) for v in (b.get("values") or []) if v is not None]
    na, nb = names or (a.get("title", "A"), b.get("title", "B"))
    ref = 0 if direction == "BminusA" else 1
    dl = "B - A" if direction == "BminusA" else "A - B"
    label = ("Mean of differences" if paired else "Difference between means") + f" ({dl})"
    lo, hi = ci
    chart = {"kind": "estimation", "names": [na, nb], "values": [va or [m1], vb or [m2]], "means": [float(m1), float(m2)], "ref": ref,
             "diff": float(diff), "lo": float(lo) if math.isfinite(lo) else None, "hi": float(hi) if math.isfinite(hi) else None,
             "diffLabel": label, "paired": paired}
    rows = [row_cells(na, [num(m1)], ["sig4"]), row_cells(nb, [num(m2)], ["sig4"]),
            row_cells(label, [num(diff)], ["sig4"]),
            row_cells(f"{level * 100:g}% CI", [f"{s4(lo) if math.isfinite(lo) else '-inf'} to {s4(hi) if math.isfinite(hi) else 'inf'}"], ["text"])]
    return {"title": "Estimation plot", "columns": ["", "Value"], "rows": rows, "chart": chart}


# ---------------------------------------------------------------------------
# Header shared by the two-group tests


def _header(data, a_title, b_title):
    return [
        row("Table analyzed", data.get("tableName", ""), fmt="text"),
        row("Column B", b_title, fmt="text"),
        row("vs.", "vs.", fmt="text"),
        row("Column A", a_title, fmt="text"),
    ]


def _sig_rows(p, tails, alpha=0.05, exact=None):
    out = [row("P value", num(p), fmt="p")]
    if exact is not None:
        out.append(row("Exact or approximate P value?", "Exact" if exact else "Approximate", fmt="text"))
    out += [
        row("P value summary", p_summary(p), fmt="text"),
        row(f"Significantly different (P < {alpha:g})?", "Yes" if p is not None and p < alpha else "No", fmt="text"),
        row("One- or two-tailed P value?", "Two-tailed" if tails == 2 else "One-tailed", fmt="text"),
    ]
    return out


def _ci(est, se, df, level, tails):
    alpha = 1 - level
    if tails == 2:
        tc = stats.t.ppf(1 - alpha / 2, df)
        return est - tc * se, est + tc * se
    tc = stats.t.ppf(1 - alpha, df)
    return (est - tc * se, math.inf) if est > 0 else (-math.inf, est + tc * se)


def _t_p(t, df, tails):
    return float(2 * stats.t.sf(abs(t), df)) if tails == 2 else float(stats.t.sf(abs(t), df))


# ---------------------------------------------------------------------------
# Paired t test and ratio paired t test


def run_paired(data, params, ratio=False):
    if len(data["columns"]) != 2:
        raise ValueError("Choose exactly two data sets to compare.")
    tails = int(params.get("tails", 2))
    level = float(params.get("ciLevel", 0.95))
    direction = params.get("direction", "BminusA")
    mat, _, dropped = matched_rows(data)
    a_t, b_t = data["columns"][0]["title"], data["columns"][1]["title"]
    if len(mat) < 2:
        raise ValueError("A paired test needs at least two complete pairs.")
    a, b = mat[:, 0], mat[:, 1]
    if ratio:
        if np.any(a <= 0) or np.any(b <= 0):
            raise ValueError("The ratio paired t test needs every value to be greater than zero.")
        d = np.log10(b / a) if direction == "BminusA" else np.log10(a / b)
    else:
        d = (b - a) if direction == "BminusA" else (a - b)
    n = len(d)
    md, sd = float(np.mean(d)), float(np.std(d, ddof=1))
    se = sd / math.sqrt(n)
    if se == 0:
        raise ValueError("Every pair has the same difference, so a t test is not possible.")
    t = md / se
    df = n - 1
    p = _t_p(t, df, tails)
    lo, hi = _ci(md, se, df, level, tails)
    r2 = t * t / (t * t + df)
    rows = _header(data, a_t, b_t)
    name = "Ratio paired t test" if ratio else "Paired t test"
    rows += [row(name, section=True)] + _sig_rows(p, tails, 1 - level)
    rows += [row("t, df", {"t": num(t), "df": df}, fmt="tdf"), row("Number of pairs", n, fmt="int")]
    lab = "B / A" if direction == "BminusA" else "A / B"
    if ratio:
        rows += [
            row("How big is the difference?", section=True),
            row(f"Mean of differences of log10({lab})", num(md), fmt="sig4"),
            row(f"Geometric mean of ratios ({lab})", num(10 ** md), fmt="sig4"),
            row(f"{level * 100:g}% CI of the ratio", {"low": num(10 ** lo) if math.isfinite(lo) else 0.0, "high": num(10 ** hi)}, fmt="ci"),
            row("R squared (partial eta squared)", num(r2), fmt="sig4"),
        ]
    else:
        dl = "B - A" if direction == "BminusA" else "A - B"
        es = effect.one_group(md, sd, n, level) or {}
        cohen = es.get("d")
        hedges = es.get("g")
        rows += [
            row("How big is the difference?", section=True),
            row(f"Mean of differences ({dl})", num(md), fmt="sig4"),
            row("SD of differences", num(sd), fmt="sig4"),
            row("SEM of differences", num(se), fmt="sig4"),
            row(f"{level * 100:g}% confidence interval", {"low": num(lo), "high": num(hi)}, fmt="ci"),
            row("R squared (partial eta squared)", num(r2), fmt="sig4"),
            row("Cohen's dz (mean difference / SD of differences)", num(cohen), fmt="sig4"),
            row(f"{level * 100:g}% CI of Cohen's dz", {"low": num(es.get("dLow")), "high": num(es.get("dHigh"))}, fmt="ci"),
            row("Hedges' g", num(hedges), fmt="sig4"),
        ]
    # Was the pairing effective? One-tailed test that r > 0.
    xa, xb = (np.log(a), np.log(b)) if ratio else (a, b)
    if n >= 3 and np.std(xa) > 0 and np.std(xb) > 0:
        r = float(np.corrcoef(xa, xb)[0, 1])
        tr = r * math.sqrt((n - 2) / max(1e-300, 1 - r * r))
        pr = float(stats.t.sf(tr, n - 2)) if r < 1 else 0.0
        rows += [
            row("How effective was the pairing?", section=True),
            row("Correlation coefficient (r)", num(r), fmt="sig4"),
            row("P value (one tailed)", num(pr), fmt="p"),
            row("P value summary", p_summary(pr), fmt="text"),
            row("Was the pairing significantly effective?", "Yes" if pr < 0.05 else "No", fmt="text"),
        ]
    else:
        r = pr = None
    if dropped:
        rows.append(row("Rows skipped (a value missing)", dropped, fmt="int"))
    tabs = [{"title": name, "columns": ["", ""], "rows": rows}]
    if not ratio:
        cols2 = [{"values": list(mat[:, 0])}, {"values": list(mat[:, 1])}]
        tabs.append(_estimation_tab(*cols2, float(a.mean()), float(b.mean()), md, (lo, hi), level, direction, True,
                                    names=(a_t, b_t)))
    return {
        "tabs": tabs,
        "values": {"p": num(p), "t": num(t), "df": df, "n": n, "meanDiff": num(md), "sdDiff": num(sd), "se": num(se),
                   "ciLow": num(lo), "ciHigh": num(hi), "r2": num(r2), "r": num(r), "pPairing": num(pr),
                   "comparisons": [{"i": 0, "j": 1, "p": num(p)}]},
    }


# ---------------------------------------------------------------------------
# Mann-Whitney test


def run_mann_whitney(data, params):
    if len(data["columns"]) != 2:
        raise ValueError("Choose exactly two data sets to compare.")
    tails = int(params.get("tails", 2))
    method = params.get("pMethod", "auto")  # auto | exact | approx
    a, b = columns_raw(data, 1)
    a_t, b_t = data["columns"][0]["title"], data["columns"][1]["title"]
    n1, n2 = len(a), len(b)
    N = n1 + n2
    ranks = midranks(np.concatenate([a, b]))
    ra, rb = float(ranks[:n1].sum()), float(ranks[n1:].sum())
    ua = ra - n1 * (n1 + 1) / 2
    ub = rb - n2 * (n2 + 1) / 2
    u = min(ua, ub)
    p = None
    if method != "approx" and N <= 60:
        p = exact.mann_whitney_p(a, b, tails)
    exact_used = p is not None
    if p is None:
        mu = n1 * n2 / 2
        sigma = math.sqrt(n1 * n2 / 12 * ((N + 1) - tie_sum(np.concatenate([a, b])) / (N * (N - 1))))
        z = (abs(ua - mu) - 0.5) / sigma if sigma > 0 else 0.0
        p = float(2 * stats.norm.sf(z)) if tails == 2 else float(stats.norm.sf(z))
        p = min(1.0, p)
    hl = hodges_lehmann(a, b)
    ma, mb = float(np.median(a)), float(np.median(b))
    rows = _header(data, a_t, b_t) + [row("Mann-Whitney test", section=True)] + _sig_rows(p, tails, exact=exact_used)
    rows += [
        row("Sum of ranks in column A, B", f"{ra:g} , {rb:g}", fmt="text"),
        row("Mann-Whitney U", num(u), fmt="sig4"),
        row("Difference between medians", section=True),
        row("Median of column A", f"{_s4(ma)}, n={n1}", fmt="text"),
        row("Median of column B", f"{_s4(mb)}, n={n2}", fmt="text"),
        row("Difference: actual (B - A)", num(mb - ma), fmt="sig4"),
        row("Difference: Hodges-Lehmann", num(hl), fmt="sig4"),
    ]
    return {
        "tabs": [{"title": "Mann-Whitney test", "columns": ["", ""], "rows": rows}],
        "values": {"p": num(p), "exact": exact_used, "U": num(u), "sumRanksA": ra, "sumRanksB": rb, "hl": num(hl),
                   "comparisons": [{"i": 0, "j": 1, "p": num(p)}]},
    }


def _kth_diff(a, b, k):
    """The k-th smallest (0-based) of all differences b[j] - a[i], without forming them all:
    bisection on the value, counting pairs with sorted arrays, then the exact pair value."""
    a = np.sort(a)
    b = np.sort(b)
    lo, hi = float(b[0] - a[-1]) - 1.0, float(b[-1] - a[0])

    def count_le(t):  # pairs with b - a <= t, i.e. a >= b - t
        return int((len(a) - np.searchsorted(a, b - t, "left")).sum())

    for _ in range(200):
        mid = (lo + hi) / 2
        if mid <= lo or mid >= hi:
            break
        if count_le(mid) > k:
            hi = mid
        else:
            lo = mid
    # The answer is the smallest difference above lo.
    idx = np.searchsorted(a, b - lo, "left") - 1  # largest a with b - a > lo
    ok = idx >= 0
    return float(np.min(b[ok] - a[idx[ok]]))


def hodges_lehmann(a, b):
    """Median of all pairwise differences b - a (the Hodges-Lehmann estimate)."""
    m = len(a) * len(b)
    if m <= 4_000_000:
        return float(np.median(np.subtract.outer(b, a)))
    if m % 2:
        return _kth_diff(a, b, m // 2)
    return (_kth_diff(a, b, m // 2 - 1) + _kth_diff(a, b, m // 2)) / 2


def _s4(x):
    return f"{x:.4g}" if abs(x) < 1e4 else f"{x:.0f}"


# ---------------------------------------------------------------------------
# Kolmogorov-Smirnov two-sample test


def run_ks(data, params):
    if len(data["columns"]) != 2:
        raise ValueError("Choose exactly two data sets to compare.")
    a, b = columns_raw(data, 1)
    a_t, b_t = data["columns"][0]["title"], data["columns"][1]["title"]
    res = stats.ks_2samp(a, b, alternative="two-sided", method="auto")
    p = float(res.pvalue)
    rows = _header(data, a_t, b_t) + [row("Kolmogorov-Smirnov test", section=True)] + _sig_rows(p, 2)
    rows += [
        row("Kolmogorov-Smirnov D", num(res.statistic), fmt="sig4"),
        row("Number of values, column A", len(a), fmt="int"),
        row("Number of values, column B", len(b), fmt="int"),
    ]
    return {
        "tabs": [{"title": "Kolmogorov-Smirnov test", "columns": ["", ""], "rows": rows}],
        "values": {"p": p, "D": num(res.statistic), "comparisons": [{"i": 0, "j": 1, "p": p}]},
    }


# ---------------------------------------------------------------------------
# Wilcoxon matched-pairs signed rank test


def _spearman_one_tailed(x, y):
    """Spearman rs and the one-tailed P that rs > 0 (exact for n <= 9)."""
    n = len(x)
    rx, ry = midranks(x), midranks(y)
    rs = float(np.corrcoef(rx, ry)[0, 1]) if np.std(rx) > 0 and np.std(ry) > 0 else None
    if rs is None:
        return None, None
    if n <= 9:
        import itertools
        count = total = 0
        for perm in itertools.permutations(ry):
            total += 1
            r = np.corrcoef(rx, perm)[0, 1]
            if r >= rs - 1e-9:
                count += 1
        return rs, count / total
    t = rs * math.sqrt((n - 2) / max(1e-300, 1 - rs * rs))
    return rs, float(stats.t.sf(t, n - 2))


def run_wilcoxon_pairs(data, params):
    if len(data["columns"]) != 2:
        raise ValueError("Choose exactly two data sets to compare.")
    tails = int(params.get("tails", 2))
    method = params.get("pMethod", "auto")
    direction = params.get("direction", "BminusA")
    mat, _, dropped = matched_rows(data)
    a_t, b_t = data["columns"][0]["title"], data["columns"][1]["title"]
    if len(mat) < 1:
        raise ValueError("The Wilcoxon test needs at least one complete pair.")
    a, b = mat[:, 0], mat[:, 1]
    d_all = (b - a) if direction == "BminusA" else (a - b)
    res = _signed_rank(d_all, tails, method)
    rs, prs = _spearman_one_tailed(a, b) if len(a) >= 3 else (None, None)
    rows = _header(data, a_t, b_t) + [row("Wilcoxon matched-pairs signed rank test", section=True)]
    rows += _sig_rows(res["p"], tails, exact=res["exact"])
    rows += [
        row("Sum of positive, negative ranks", f"{_s4(res['pos'])} , {_s4(res['neg'])}", fmt="text"),
        row("Sum of signed ranks (W)", num(res["W"]), fmt="sig4"),
        row("Number of pairs", len(d_all), fmt="int"),
        row("Number of ties (ignored)", res["zeros"], fmt="int"),
        row("Median of differences", section=True),
        row("Median", num(float(np.median(d_all))), fmt="sig4"),
    ]
    if rs is not None:
        rows += [
            row("How effective was the pairing?", section=True),
            row("rs (Spearman)", num(rs), fmt="sig4"),
            row("P value (one tailed)", num(prs), fmt="p"),
            row("P value summary", p_summary(prs), fmt="text"),
            row("Was the pairing significantly effective?", "Yes" if prs < 0.05 else "No", fmt="text"),
        ]
    if dropped:
        rows.append(row("Rows skipped (a value missing)", dropped, fmt="int"))
    return {
        "tabs": [{"title": "Wilcoxon test", "columns": ["", ""], "rows": rows}],
        "values": {"p": num(res["p"]), "exact": res["exact"], "W": num(res["W"]), "pos": res["pos"], "neg": res["neg"],
                   "median": num(float(np.median(d_all))), "rs": num(rs), "pPairing": num(prs),
                   "comparisons": [{"i": 0, "j": 1, "p": num(res["p"])}]},
    }


def _signed_rank(d_all, tails, method="auto"):
    """Wilcoxon signed-rank statistic on differences (zeros ignored)."""
    d = d_all[d_all != 0]
    zeros = int(len(d_all) - len(d))
    n = len(d)
    if n == 0:
        return {"p": 1.0, "exact": True, "pos": 0.0, "neg": 0.0, "W": 0.0, "zeros": zeros}
    r = midranks(np.abs(d))
    pos, neg = float(r[d > 0].sum()), float(r[d < 0].sum())
    W = pos - neg
    p = exact.signed_rank_p(d, tails) if method != "approx" and n <= 60 else None
    exact_used = p is not None
    if p is None:
        var = n * (n + 1) * (2 * n + 1) / 24 - tie_sum(np.abs(d)) / 48
        z = (abs(pos - n * (n + 1) / 4) - 0.5) / math.sqrt(var) if var > 0 else 0.0
        p = float(2 * stats.norm.sf(z)) if tails == 2 else float(stats.norm.sf(z))
        p = min(1.0, p)
    return {"p": p, "exact": exact_used, "pos": pos, "neg": neg, "W": W, "zeros": zeros}


# ---------------------------------------------------------------------------
# The t tests dialog: one entry point, the test chosen by params["test"]

TESTS = {
    "unpaired": lambda d, p: run_unpaired(d, {**p, "welch": False}),
    "welch": lambda d, p: run_unpaired(d, {**p, "welch": True}),
    "mannWhitney": run_mann_whitney,
    "ks": run_ks,
    "paired": run_paired,
    "ratioPaired": lambda d, p: run_paired(d, p, ratio=True),
    "wilcoxon": run_wilcoxon_pairs,
}


def run_ttests(data, params):
    test = params.get("test", "welch")
    if test not in TESTS:
        raise ValueError(f"Unknown test: {test}")
    return TESTS[test](data, params)
