"""Normality tests (D'Agostino-Pearson, Anderson-Darling, Shapiro-Wilk, Kolmogorov-Smirnov)
and outlier detection (ROUT and Grubbs)."""
import math

import numpy as np
from scipy import stats

from ._util import columns_raw, num, p_summary, row, row_cells


def anderson_darling(x):
    """Anderson-Darling A2 (mean and SD estimated from the data) and its P value.

    The P value uses the small-sample adjustment A2 * (1 + 0.75/n + 2.25/n^2) with
    D'Agostino and Stephens' formulas. The statistic shown is A2 itself.
    """
    n = len(x)
    z = np.sort((x - np.mean(x)) / np.std(x, ddof=1))
    F = np.clip(stats.norm.cdf(z), 1e-300, 1 - 1e-16)
    i = np.arange(1, n + 1)
    a2 = float(-n - np.mean((2 * i - 1) * (np.log(F) + np.log(1 - F[::-1]))))
    a = a2 * (1 + 0.75 / n + 2.25 / (n * n))
    if a >= 0.6:
        p = math.exp(1.2937 - 5.709 * a + 0.0186 * a * a)
    elif a >= 0.34:
        p = math.exp(0.9177 - 4.279 * a - 1.38 * a * a)
    elif a >= 0.2:
        p = 1 - math.exp(-8.318 + 42.796 * a - 59.938 * a * a)
    else:
        p = 1 - math.exp(-13.436 + 101.14 * a - 223.73 * a * a)
    return a2, min(1.0, max(0.0, p))


def lilliefors(x):
    """Kolmogorov-Smirnov distance from a normal distribution with estimated mean and SD,
    with the Dallal-Wilkinson approximation for the P value."""
    n = len(x)
    z = np.sort((x - np.mean(x)) / np.std(x, ddof=1))
    cdf = stats.norm.cdf(z)
    i = np.arange(1, n + 1)
    d = float(max(np.max(i / n - cdf), np.max(cdf - (i - 1) / n)))
    nn = n
    dd = d
    if n > 100:
        dd = d * (n / 100) ** 0.49
        nn = 100
    p = math.exp(-7.01256 * dd * dd * (nn + 2.78019) + 2.99587 * dd * math.sqrt(nn + 2.78019) - 0.122119 + 0.974598 / math.sqrt(nn) + 1.67997 / nn)
    if p > 0.1:
        # Use the modified statistic of Stephens for larger P values.
        kk = (math.sqrt(n) - 0.01 + 0.85 / math.sqrt(n)) * d
        if kk <= 0.302:
            p = 1.0
        elif kk <= 0.5:
            p = 2.76773 - 19.828315 * kk + 80.709644 * kk ** 2 - 138.55152 * kk ** 3 + 81.218052 * kk ** 4
        elif kk <= 0.9:
            p = -4.901232 + 40.662806 * kk - 97.490286 * kk ** 2 + 94.029866 * kk ** 3 - 32.355711 * kk ** 4
        elif kk <= 1.31:
            p = 6.198765 - 19.558097 * kk + 23.186922 * kk ** 2 - 12.234627 * kk ** 3 + 2.423045 * kk ** 4
        else:
            p = 0.0
    return d, min(1.0, max(0.0, p))


def run_normality(data, params):
    which = {k: params.get(k, True) for k in ("dagostino", "anderson", "shapiro", "ks")}
    alpha = float(params.get("alpha", 0.05))
    cols = data["columns"]
    xs = [np.asarray(x) for x in columns_raw(data, 3)]
    titles = [c["title"] for c in cols]
    k = len(xs)
    rows = []
    values = {}

    def block(title, stat_label, results, key):
        nonlocal rows
        rows.append(row(title, section=True))
        rows.append(row(stat_label, *[num(r[0]) if r else None for r in results], fmt="sig4"))
        rows.append(row("P value", *[num(r[1]) if r else None for r in results], fmt="p"))
        rows.append(row(f"Passed normality test (alpha={alpha:g})?", *[("Yes" if r[1] >= alpha else "No") if r else "n too small" for r in results], fmt="text"))
        rows.append(row("P value summary", *[p_summary(r[1]) if r else "" for r in results], fmt="text"))
        values[key] = {"stat": [num(r[0]) if r else None for r in results], "p": [num(r[1]) if r else None for r in results]}

    if which["dagostino"]:
        res = []
        for x in xs:
            if len(x) >= 8:
                t = stats.normaltest(x)
                res.append((float(t.statistic), float(t.pvalue)))
            else:
                res.append(None)
        block("D'Agostino & Pearson test", "K2", res, "dagostino")
    if which["anderson"]:
        block("Anderson-Darling test", "A2*", [anderson_darling(x) if len(x) >= 8 else None for x in xs], "anderson")
    if which["shapiro"]:
        block("Shapiro-Wilk test", "W", [tuple(map(float, stats.shapiro(x))) for x in xs], "shapiro")
    if which["ks"]:
        block("Kolmogorov-Smirnov test", "KS distance", [lilliefors(x) if len(x) >= 5 else None for x in xs], "ks")
    rows += [row("Data analyzed", section=True), row("Number of values", *[len(x) for x in xs], fmt="int")]
    # Q-Q plot: each sorted value against the normal quantile of its position (Blom), with the line mean + SD * z.
    qq = []
    for title, x in zip(titles, xs):
        n = len(x)
        if n < 3:
            continue
        srt = np.sort(x)
        z = stats.norm.ppf((np.arange(1, n + 1) - 0.375) / (n + 0.25))
        qq.append({"title": title, "z": [float(a) for a in z], "y": [float(a) for a in srt], "mean": float(np.mean(x)), "sd": float(np.std(x, ddof=1))})
    tabs = [{"title": "Normality tests", "columns": ["", *titles], "rows": rows}]
    if qq:
        tabs.append({"title": "Q-Q plot", "columns": ["", ""], "rows": [], "chart": {"kind": "qq", "sets": qq}})
    return {"tabs": tabs, "values": values}


# ---------------------------------------------------------------------------
# Outliers


def _rout_one(x, q):
    """ROUT for a column of values (the model is one constant). Returns indices of outliers."""
    n = len(x)
    if n < 3:
        return [], float(np.median(x)), 0.0
    # Robust fit: Lorentzian (Cauchy) M-estimate of the centre, by reweighting.
    c = float(np.median(x))
    s = None
    for _ in range(200):
        r = x - c
        rsdr = float(np.percentile(np.abs(r), 68.27)) * n / (n - 1)
        if rsdr <= 0:
            rsdr = 1e-12
        w = 1 / (1 + (r / rsdr) ** 2)
        c_new = float(np.sum(w * x) / np.sum(w))
        if abs(c_new - c) <= 1e-12 * max(1.0, abs(c)):
            c = c_new
            break
        c = c_new
    r = x - c
    s = float(np.percentile(np.abs(r), 68.27)) * n / (n - 1)
    if s <= 0:
        return [], c, s
    # False discovery rate step: test from the largest residual down.
    order = np.argsort(-np.abs(r))
    df = n - 1
    pvals = 2 * stats.t.sf(np.abs(r[order]) / s, df)
    below = np.nonzero(pvals < q * (n - np.arange(n)) / n)[0]
    cut = int(below[-1]) if len(below) else -1
    outliers = sorted(int(order[i]) for i in range(cut + 1)) if cut >= 0 else []
    return outliers, c, s


def _grubbs_once(x, alpha):
    n = len(x)
    if n < 3:
        return None, 1.0, 0.0
    m, sd = np.mean(x), np.std(x, ddof=1)
    if sd == 0:
        return None, 1.0, 0.0
    idx = int(np.argmax(np.abs(x - m)))
    G = abs(x[idx] - m) / sd
    t2 = n * (n - 2) * G * G / ((n - 1) ** 2 - n * G * G) if (n - 1) ** 2 > n * G * G else math.inf
    t = math.sqrt(t2) if math.isfinite(t2) else math.inf
    p = min(1.0, 2 * n * stats.t.sf(t, n - 2))
    return idx, p, G


def run_outliers(data, params):
    method = params.get("method", "rout")  # rout | grubbs | iterGrubbs
    q = float(params.get("Q", 1)) / 100
    alpha = float(params.get("alpha", 0.05))
    cols = data["columns"]
    xs = columns_raw(data, 1)
    titles = [c["title"] for c in cols]
    found = []
    for x in xs:
        if method == "rout":
            out, _, _ = _rout_one(x, q)
        else:
            out = []
            idx_map = list(range(len(x)))
            cur = x.copy()
            while len(cur) >= 3:
                idx, p, _ = _grubbs_once(cur, alpha)
                if idx is None or p >= alpha:
                    break
                out.append(idx_map[idx])
                cur = np.delete(cur, idx)
                del idx_map[idx]
                if method == "grubbs":
                    break
        found.append(sorted(out))
    label = {"rout": f"ROUT (Q = {q * 100:g}%)", "grubbs": f"Grubbs (alpha = {alpha:g})",
             "iterGrubbs": f"Iterative Grubbs (alpha = {alpha:g})"}[method]
    rows = [
        row("Method", *[label] * len(xs), fmt="text"),
        row("Number of values analyzed", *[len(x) for x in xs], fmt="int"),
        row("Outliers found", *[len(f) for f in found], fmt="int"),
        row("Number of values kept", *[len(x) - len(f) for x, f in zip(xs, found)], fmt="int"),
    ]
    longest = max((len(f) for f in found), default=0)
    if longest:
        rows.append(row("Outliers", section=True))
        for i in range(longest):
            rows.append(row(f"Outlier {i + 1}", *[num(float(x[f[i]])) if i < len(f) else None for x, f in zip(xs, found)], fmt="sig4"))
    kept = []
    for x, f in zip(xs, found):
        mask = np.ones(len(x), bool)
        mask[list(f)] = False
        kept.append([float(v) for v in x[mask]])
    cleaned_len = max((len(k) for k in kept), default=0)
    clean_rows = [{"label": str(r + 1), "cells": [k[r] if r < len(k) else None for k in kept], "fmt": "sig4"} for r in range(cleaned_len)]
    return {
        "tabs": [
            {"title": "Outliers summary", "columns": ["", *titles], "rows": rows},
            {"title": "Cleaned data", "columns": ["Row", *titles], "rows": clean_rows},
        ],
        "values": {"outliers": [[float(x[i]) for i in f] for x, f in zip(xs, found)], "count": [len(f) for f in found],
                   # The cleaned data, for a new table without the outliers (0.17).
                   "table": {"kind": "column", "columns": [{"title": t, "values": k} for t, k in zip(titles, kept)]}},
    }


def tests_for(x, alpha=0.05):
    """Rows of normality tests for one sample (used for regression residuals)."""
    x = np.asarray(x, dtype=float)
    out = []
    def add(name, res):
        if res is None:
            return
        s, p = float(res[0]), float(res[1])
        out.append(row_cells(name, [s, p, "Yes" if p >= alpha else "No", p_summary(p)], ["sig4", "p", "text", "text"]))
    if len(x) >= 8:
        t = stats.normaltest(x)
        add("D'Agostino-Pearson omnibus (K2)", (t.statistic, t.pvalue))
        add("Anderson-Darling (A2*)", anderson_darling(x))
    add("Shapiro-Wilk (W)", tuple(stats.shapiro(x)) if len(x) >= 3 else None)
    add("Kolmogorov-Smirnov (distance)", lilliefors(x) if len(x) >= 5 else None)
    return out
