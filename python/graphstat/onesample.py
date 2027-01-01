"""One-sample t test and Wilcoxon signed-rank test against a hypothetical value."""
import math

import numpy as np
from scipy import stats

from ._util import columns_raw, num, p_summary, row
from .ttest import _signed_rank


def run(data, params):
    mu = float(params.get("hypothetical", 0))
    test = params.get("test", "t")  # t | wilcoxon
    tails = int(params.get("tails", 2))
    level = float(params.get("ciLevel", 0.95))
    cols = data["columns"]
    xs = columns_raw(data, 1 if test == "wilcoxon" else 2)
    titles = [c["title"] for c in cols]
    head = ["", *titles]
    comps = []
    if test == "t":
        stats_rows = {k: [] for k in ("mean", "n", "t", "p", "sum", "sig", "disc", "sd", "sem", "ci", "r2")}
        for x in xs:
            n = len(x)
            m, sd = float(np.mean(x)), float(np.std(x, ddof=1))
            se = sd / math.sqrt(n)
            if se == 0:
                raise ValueError("All values are identical, so a t test is not possible.")
            t = (m - mu) / se
            df = n - 1
            p = float(2 * stats.t.sf(abs(t), df)) if tails == 2 else float(stats.t.sf(abs(t), df))
            alpha = 1 - level
            if tails == 2:
                tc = stats.t.ppf(1 - alpha / 2, df)
                lo, hi = m - mu - tc * se, m - mu + tc * se
            else:
                tc = stats.t.ppf(1 - alpha, df)
                lo, hi = ((m - mu - tc * se), None) if m > mu else (None, m - mu + tc * se)
            stats_rows["mean"].append(num(m))
            stats_rows["n"].append(n)
            stats_rows["t"].append({"t": num(t), "df": df})
            stats_rows["p"].append(num(p))
            stats_rows["sum"].append(p_summary(p))
            stats_rows["sig"].append("Yes" if p < alpha else "No")
            stats_rows["disc"].append(num(m - mu))
            stats_rows["sd"].append(num(sd))
            stats_rows["sem"].append(num(se))
            stats_rows["ci"].append({"low": num(lo), "high": num(hi)})
            stats_rows["r2"].append(num(t * t / (t * t + df)))
            comps.append({"i": len(comps), "p": num(p)})
        k = len(xs)
        rows = [
            row("Theoretical mean", *[mu] * k, fmt="sig4"),
            row("Actual mean", *stats_rows["mean"], fmt="sig4"),
            row("Number of values", *stats_rows["n"], fmt="int"),
            row("One sample t test", section=True),
            row("t, df", *stats_rows["t"], fmt="tdf"),
            row("P value (two tailed)" if tails == 2 else "P value (one tailed)", *stats_rows["p"], fmt="p"),
            row("P value summary", *stats_rows["sum"], fmt="text"),
            row(f"Significant (alpha={1 - level:.2g})?", *stats_rows["sig"], fmt="text"),
            row("How big is the discrepancy?", section=True),
            row("Discrepancy", *stats_rows["disc"], fmt="sig4"),
            row("SD of discrepancy", *stats_rows["sd"], fmt="sig4"),
            row("SEM of discrepancy", *stats_rows["sem"], fmt="sig4"),
            row(f"{level * 100:g}% confidence interval", *stats_rows["ci"], fmt="ci"),
            row("R squared (partial eta squared)", *stats_rows["r2"], fmt="sig4"),
        ]
        title = "One sample t test"
        values = {"p": stats_rows["p"], "t": [c["t"] for c in stats_rows["t"]], "mean": stats_rows["mean"],
                  "discrepancy": stats_rows["disc"], "sd": stats_rows["sd"], "sem": stats_rows["sem"],
                  "ciLow": [c["low"] for c in stats_rows["ci"]], "ciHigh": [c["high"] for c in stats_rows["ci"]],
                  "r2": stats_rows["r2"]}
    else:
        res = [_signed_rank(x - mu, tails) for x in xs]
        medians = [num(float(np.median(x))) for x in xs]
        rows = [
            row("Theoretical median", *[mu] * len(xs), fmt="sig4"),
            row("Actual median", *medians, fmt="sig4"),
            row("Number of values", *[len(x) for x in xs], fmt="int"),
            row("Wilcoxon signed rank test", section=True),
            row("Sum of signed ranks (W)", *[num(r["W"]) for r in res], fmt="sig4"),
            row("Sum of positive ranks", *[num(r["pos"]) for r in res], fmt="sig4"),
            row("Sum of negative ranks", *[num(r["neg"]) for r in res], fmt="sig4"),
            row("P value (two tailed)" if tails == 2 else "P value (one tailed)", *[num(r["p"]) for r in res], fmt="p"),
            row("Exact or estimate?", *["Exact" if r["exact"] else "Estimate" for r in res], fmt="text"),
            row("P value summary", *[p_summary(r["p"]) for r in res], fmt="text"),
            row("Significant (alpha=0.05)?", *["Yes" if r["p"] < 0.05 else "No" for r in res], fmt="text"),
            row("How big is the discrepancy?", section=True),
            row("Discrepancy", *[num(m - mu) if m is not None else None for m in medians], fmt="sig4"),
            row("Values equal to the theoretical median (ignored)", *[r["zeros"] for r in res], fmt="int"),
        ]
        title = "Wilcoxon signed rank test"
        values = {"p": [r["p"] for r in res], "W": [r["W"] for r in res], "median": medians}
        comps = [{"i": i, "p": num(r["p"])} for i, r in enumerate(res)]
    values["single"] = comps
    return {"tabs": [{"title": title, "columns": head, "rows": rows}], "values": values}
