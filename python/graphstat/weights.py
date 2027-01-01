"""0.31: analyses that give some rows more say than others.

Two quite different things are called a weight, and they do not give the same answer:

  Frequency weights   the row stands for that many identical observations, so a weight of 7 is
                      seven rows typed once. The sample is as large as the weights add up to.
  Sampling weights    the row stands for that many members of a population that were not sampled,
                      as in a survey where some groups were deliberately over-sampled. The sample
                      is still the rows you have, so the error bars must not shrink with the weights.

Both are fitted here, side by side with the unweighted answer, so it is plain how much the weights
changed the result.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at, ordered


ROLES = {"value": "Value", "weight": "Weight", "group": "Group", "x": "X"}


def _read(data, params):
    found, n, _ = read_columns(data, params, ROLES, required=["value", "weight"])
    vals, wts, grps, xs = [], [], [], []
    bad = 0
    for i in range(n):
        y = num_at(found, "value", i)
        w = num_at(found, "weight", i)
        if y is None or w is None:
            continue
        if w <= 0 or not np.isfinite(w):
            bad += 1
            continue
        vals.append(float(y))
        wts.append(float(w))
        grps.append(text_at(found, "group", i) or "All rows")
        xs.append(num_at(found, "x", i))
    if len(vals) < 2:
        raise ValueError("Two rows at least need a value and a weight above zero.")
    return np.array(vals), np.array(wts), grps, xs, bad, found.get("group") is not None, found.get("x") is not None


def weighted_mean(y, w):
    return float(np.sum(w * y) / np.sum(w))


def mean_se(y, w, kind):
    """The standard error of a weighted mean, which depends on what the weights mean."""
    sw = float(np.sum(w))
    m = weighted_mean(y, w)
    n = len(y)
    if kind == "frequency":
        if sw <= 1:
            return m, None, sw
        var = float(np.sum(w * (y - m) ** 2) / (sw - 1))
        return m, math.sqrt(var / sw), sw
    # Sampling weights: the linearised (Hájek) variance, which keeps the real sample size.
    if n < 2 or sw <= 0:
        return m, None, sw
    var = (n / (n - 1)) * float(np.sum((w ** 2) * (y - m) ** 2)) / (sw ** 2)
    return m, math.sqrt(max(var, 0.0)), sw


def _df(y, w, kind):
    return (float(np.sum(w)) - 1) if kind == "frequency" else (len(y) - 1)


def _wls(x, y, w, kind):
    """A straight line through weighted points, with an error that suits the kind of weight."""
    keep = np.isfinite(x) & np.isfinite(y)
    x, y, w = x[keep], y[keep], w[keep]
    n = len(x)
    if n < 3:
        return None
    X = np.column_stack([np.ones(n), x])
    W = np.diag(w)
    A = X.T @ W @ X
    try:
        inv = np.linalg.inv(A)
    except np.linalg.LinAlgError:
        return None
    beta = inv @ (X.T @ W @ y)
    resid = y - X @ beta
    if kind == "frequency":
        sw = float(np.sum(w))
        s2 = float(np.sum(w * resid ** 2)) / max(sw - 2, 1)
        cov = s2 * inv
        df = sw - 2
    else:
        # Sandwich: the weights say who the row stands for, not how sure the row is.
        meat = (X * (w * resid)[:, None]).T @ (X * (w * resid)[:, None])
        cov = inv @ meat @ inv * (n / max(n - 2, 1))
        df = n - 2
    se = np.sqrt(np.clip(np.diag(cov), 0, None))
    return {"b": float(beta[1]), "a": float(beta[0]), "seB": float(se[1]), "seA": float(se[0]), "df": float(df),
            "x": [float(v) for v in x], "y": [float(v) for v in y]}


def run_weighted(data, params):
    """Means, group comparisons and a line, with each row counted as its weight says."""
    y, w, grps, xs, bad, has_group, has_x = _read(data, params)
    kind = params.get("weights", "sampling")  # sampling | frequency
    if kind not in ("sampling", "frequency"):
        raise ValueError("The weights are either sampling or frequency weights.")
    level = float(params.get("ciLevel", 0.95))
    names = ordered(grps) if has_group else ["All rows"]
    g = np.array(grps)

    def ci(m, se, df):
        if se is None or not np.isfinite(se) or df <= 0:
            return None, None
        t = float(stats.t.ppf(1 - (1 - level) / 2, df))
        return m - t * se, m + t * se

    m_all, se_all, sw_all = mean_se(y, w, kind)
    lo, hi = ci(m_all, se_all, _df(y, w, kind))
    plain = float(np.mean(y))
    plain_se = float(np.std(y, ddof=1) / math.sqrt(len(y))) if len(y) > 1 else None
    eff = float(np.sum(w) ** 2 / np.sum(w ** 2))
    head = [
        row("Everything together", section=True),
        row("Rows", len(y), fmt="int"),
        row("What the weights mean", "Each row stands for that many identical observations" if kind == "frequency" else "Each row stands for that many members of a population"),
        row("Weights add up to", num(sw_all), fmt="sig4"),
        row("Effective sample size", num(eff), fmt="sig4"),
        row("Weighted mean", num(m_all), fmt="sig4"),
        row_cells("Standard error", [num(se_all)], ["sig4"]),
        row_cells(f"{level * 100:g}% CI", [{"low": num(lo), "high": num(hi)}], ["ci"]),
        row("Unweighted mean", num(plain), fmt="sig4"),
        row("The weights moved the mean by", num(m_all - plain), fmt="sig4"),
        row("Largest weight divided by the smallest", num(float(np.max(w) / np.min(w))), fmt="sig4"),
    ]
    if bad:
        head.append(row("Rows left out (a weight of zero or less)", bad, fmt="int"))
    if kind == "sampling" and eff < 0.5 * len(y):
        head.append(row("Warning", "A few rows carry much of the weight, so the estimate leans on them."))

    rows_g = [row("Each group", section=True)]
    bars = []
    stats_g = {}
    for nm in names:
        sel = g == nm if has_group else np.ones(len(y), bool)
        yy, ww = y[sel], w[sel]
        if not len(yy):
            continue
        m, se, sw = mean_se(yy, ww, kind)
        df = _df(yy, ww, kind)
        glo, ghi = ci(m, se, df)
        stats_g[nm] = (m, se, df, len(yy))
        rows_g.append(row_cells(nm, [len(yy), num(sw), num(m), num(se), {"low": num(glo), "high": num(ghi)}, num(float(np.mean(yy)))],
                                ["int", "sig4", "sig4", "sig4", "ci", "sig4"]))
        bars.append({"label": nm, "est": num(m), "lo": num(glo), "hi": num(ghi)})

    tabs = [{"title": "Weighted summary", "columns": ["", ""], "rows": head}]
    if has_group and len(names) > 1:
        tabs.append({"title": "Each group", "columns": ["", "Rows", "Weight", "Weighted mean", "SE", f"{level * 100:g}% CI", "Unweighted mean"],
                     "rows": rows_g,
                     "chart": {"kind": "forest", "label": "Weighted mean", "ref": None, "log": False, "rows": bars}})
        comp = [row("Group against group", section=True)]
        diffs = []
        best_p = None
        for i in range(len(names)):
            for j in range(i + 1, len(names)):
                a, bnm = names[i], names[j]
                ma, sea, dfa, _ = stats_g[a]
                mb, seb, dfb, _ = stats_g[bnm]
                if sea is None or seb is None:
                    continue
                d = mb - ma
                se = math.sqrt(sea ** 2 + seb ** 2)
                if se <= 0:
                    continue
                df = (sea ** 2 + seb ** 2) ** 2 / (sea ** 4 / max(dfa, 1) + seb ** 4 / max(dfb, 1))
                t = d / se
                p = float(2 * stats.t.sf(abs(t), max(df, 1)))
                tcrit = float(stats.t.ppf(1 - (1 - level) / 2, max(df, 1)))
                comp.append(row_cells(f"{bnm} - {a}", [num(d), {"low": num(d - tcrit * se), "high": num(d + tcrit * se)}, num(p)], ["sig4", "ci", "p"]))
                diffs.append({"label": f"{bnm} - {a}", "diff": num(d), "lo": num(d - tcrit * se), "hi": num(d + tcrit * se)})
                if best_p is None or p < best_p[1]:
                    best_p = (f"{bnm} - {a}", p)
        tabs.append({"title": "Group against group", "columns": ["", "Difference", f"{level * 100:g}% CI", "P value"], "rows": comp,
                     "chart": {"kind": "ciDiff", "label": "Difference between weighted means", "rows": diffs}})
    else:
        best_p = None

    line = None
    if has_x:
        line = _wls(np.array([v if v is not None else np.nan for v in xs], dtype=float), y, w, kind)
    if line:
        t = float(stats.t.ppf(1 - (1 - level) / 2, max(line["df"], 1)))
        p = float(2 * stats.t.sf(abs(line["b"] / line["seB"]), max(line["df"], 1))) if line["seB"] > 0 else None
        tabs.append({"title": "Weighted line", "columns": ["", ""], "rows": [
            row("A straight line through the weighted points", section=True),
            row("Slope", num(line["b"]), fmt="sig4"),
            row_cells("Standard error", [num(line["seB"])], ["sig4"]),
            row_cells(f"{level * 100:g}% CI", [{"low": num(line["b"] - t * line["seB"]), "high": num(line["b"] + t * line["seB"])}], ["ci"]),
            row("P value", num(p), fmt="p"),
            row("Intercept", num(line["a"]), fmt="sig4"),
            row("How the error was worked out", "From the spread of the points" if kind == "frequency" else "Robustly, so the weights do not pretend the sample is larger"),
        ], "chart": {"kind": "lines", "lines": [{"title": "Weighted line", "slope": num(line["b"]), "intercept": num(line["a"]), "x": line["x"], "y": line["y"]}]}})

    return {"tabs": tabs, "values": {
        "kind": kind, "rows": len(y), "weightSum": num(sw_all), "effective": num(eff),
        "mean": num(m_all), "se": num(se_all), "plainMean": num(plain), "plainSe": num(plain_se),
        "shift": num(m_all - plain), "groups": names if has_group else [],
        "biggestDiff": best_p[0] if best_p else None, "biggestDiffP": num(best_p[1]) if best_p else None,
        "slope": num(line["b"]) if line else None,
        "table": {"title": "Weighted mean", "x": names, "y": [num(stats_g[nm][0]) for nm in names if nm in stats_g]},
    }}
