"""0.30: counts with the time or the population they came from.

Twelve cases is a different thing in a village and in a city, and in a month and in a decade, so a
count on its own says little. Here every count is paired with the person-time or the population
behind it: rates with exact intervals, rate ratios between groups, rates standardised so that
groups of different ages can be compared fairly, and a scan for stretches where the count ran
higher than the rest of the record would lead you to expect.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at


def _exact_ci(k, level=0.95):
    """An exact interval for a Poisson count (Garwood)."""
    a = 1 - level
    lo = 0.0 if k == 0 else float(stats.chi2.ppf(a / 2, 2 * k) / 2)
    hi = float(stats.chi2.ppf(1 - a / 2, 2 * (k + 1)) / 2)
    return lo, hi


def _rows(found, n):
    out = []
    for i in range(n):
        c = num_at(found, "count", i)
        t = num_at(found, "time", i)
        if c is None or t is None or t <= 0:
            continue
        out.append({
            "group": text_at(found, "group", i) or "All",
            "stratum": text_at(found, "stratum", i) or "",
            "count": float(c),
            "time": float(t),
            "standard": num_at(found, "standard", i),
            "label": text_at(found, "period", i) or "",
            "order": num_at(found, "period", i),
        })
    if not out:
        raise ValueError("The table needs a column of counts and a column of person-time or population, both numbers.")
    return out


def _rate_ratio_p(a, ta, b, tb):
    """Exact conditional test: given the total, how the cases split between the two groups."""
    total = int(round(a + b))
    if total == 0:
        return None
    p = ta / (ta + tb)
    k = int(round(a))
    lo = float(stats.binom.cdf(k, total, p))
    hi = float(stats.binom.sf(k - 1, total, p))
    return float(min(1.0, 2 * min(lo, hi)))


def _scan(series, per, level):
    """Windows of w periods where the count ran higher than the record as a whole suggests."""
    counts = np.array([s["count"] for s in series], float)
    times = np.array([s["time"] for s in series], float)
    overall = counts.sum() / times.sum() if times.sum() else 0.0
    out = []
    best = None
    for w in (1, 2, 3):
        if w > len(series):
            break
        for i in range(len(series) - w + 1):
            k = float(counts[i:i + w].sum())
            exp = overall * float(times[i:i + w].sum())
            if exp <= 0:
                continue
            p = float(stats.poisson.sf(k - 1, exp))
            windows = sum(max(0, len(series) - v + 1) for v in (1, 2, 3) if v <= len(series))
            adj = min(1.0, p * windows)
            cand = {"from": series[i]["label"] or str(i + 1), "to": series[i + w - 1]["label"] or str(i + w),
                    "w": w, "k": k, "exp": exp, "p": p, "adj": adj}
            if adj < (1 - level):
                out.append(cand)
            if best is None or adj < best["adj"]:
                best = cand
    out.sort(key=lambda d: d["adj"])
    return out[:10], best, overall


def run_rates(data, params):
    found, n, _cols = read_columns(
        data, params,
        {"count": "Cases", "time": "Person-time", "group": "Group", "stratum": "Stratum", "standard": "Standard population", "period": "Period"},
        ["count", "time"])
    recs = _rows(found, n)
    per = float(params.get("per", 1000))
    level = float(params.get("ciLevel", 0.95))

    groups = {}
    for r in recs:
        g = groups.setdefault(r["group"], {"count": 0.0, "time": 0.0, "strata": {}})
        g["count"] += r["count"]
        g["time"] += r["time"]
        if r["stratum"]:
            st = g["strata"].setdefault(r["stratum"], {"count": 0.0, "time": 0.0, "standard": r["standard"]})
            st["count"] += r["count"]
            st["time"] += r["time"]
            if r["standard"] is not None:
                st["standard"] = r["standard"]

    rate_rows = []
    for g, d in groups.items():
        rate = d["count"] / d["time"]
        lo, hi = _exact_ci(d["count"], level)
        rate_rows.append(row_cells(g, [d["count"], num(d["time"]), num(rate * per),
                                       {"low": num(lo / d["time"] * per), "high": num(hi / d["time"] * per)}],
                                   ["int", "sig4", "sig4", "ci"]))
    tabs = [{"title": "Rates", "columns": ["Group", "Cases", "Person-time", f"Rate per {per:g}", f"{level * 100:g}% CI"], "rows": rate_rows}]

    values = {"groups": len(groups), "per": per}
    first = next(iter(groups.items()))
    values.update(rate=num(first[1]["count"] / first[1]["time"] * per), cases=first[1]["count"])

    # Group against group.
    if len(groups) >= 2:
        names = list(groups)
        ref = str(params.get("reference") or names[0])
        if ref not in groups:
            ref = names[0]
        rr_rows = []
        forest = []
        for g in names:
            if g == ref:
                continue
            a, ta = groups[g]["count"], groups[g]["time"]
            b, tb = groups[ref]["count"], groups[ref]["time"]
            rr = (a / ta) / (b / tb) if b > 0 and tb > 0 else float("nan")
            se = math.sqrt(1 / max(a, 1e-9) + 1 / max(b, 1e-9))
            z = float(stats.norm.ppf(1 - (1 - level) / 2))
            lo, hi = (rr * math.exp(-z * se), rr * math.exp(z * se)) if np.isfinite(rr) and rr > 0 else (None, None)
            p = _rate_ratio_p(a, ta, b, tb)
            diff = (a / ta - b / tb) * per
            rr_rows.append(row_cells(f"{g} vs {ref}", [num(rr), {"low": num(lo), "high": num(hi)}, num(diff), p],
                                     ["sig4", "ci", "sig4", "p"]))
            forest.append({"label": f"{g} vs {ref}", "est": num(rr), "lo": num(lo), "hi": num(hi)})
        tabs.append({"title": "Group against group",
                     "columns": ["", "Rate ratio", f"{level * 100:g}% CI", f"Difference per {per:g}", "P value"],
                     "rows": rr_rows,
                     "chart": {"kind": "forest", "label": "Rate ratio", "ref": 1, "log": True, "rows": forest}})
        if rr_rows:
            values.update(rateRatio=forest[0]["est"], rateRatioP=rr_rows[0]["cells"][3])

    # Fair comparison when the groups differ in make-up.
    has_strata = any(d["strata"] for d in groups.values())
    if has_strata and len(groups) >= 2:
        all_strata = sorted({s for d in groups.values() for s in d["strata"]})
        weights = {}
        for s in all_strata:
            w = next((d["strata"][s].get("standard") for d in groups.values() if s in d["strata"] and d["strata"][s].get("standard") is not None), None)
            # With no standard population given, the groups together are the standard.
            weights[s] = w if w is not None else sum(d["strata"][s]["time"] for d in groups.values() if s in d["strata"])
        W = sum(weights.values())
        _ = W
        std_rows = []
        ref = str(params.get("reference") or list(groups)[0])
        if ref not in groups:
            ref = list(groups)[0]
        ref_rates = {s: (groups[ref]["strata"][s]["count"] / groups[ref]["strata"][s]["time"]) for s in groups[ref]["strata"]}
        for g, d in groups.items():
            # A group with no one in a stratum is standardised over the strata it does have.
            Wg = sum(weights[s] for s in d["strata"] if d["strata"][s]["time"] > 0) or W
            direct = sum(weights[s] * (d["strata"][s]["count"] / d["strata"][s]["time"]) for s in d["strata"] if d["strata"][s]["time"] > 0) / Wg if Wg else float("nan")
            var = sum((weights[s] / Wg) ** 2 * d["strata"][s]["count"] / max(d["strata"][s]["time"], 1e-9) ** 2 for s in d["strata"]) if Wg else float("nan")
            z = float(stats.norm.ppf(1 - (1 - level) / 2))
            half = z * math.sqrt(max(var, 0))
            expected = sum(ref_rates.get(s, 0) * d["strata"][s]["time"] for s in d["strata"])
            smr = d["count"] / expected if expected > 0 else float("nan")
            slo, shi = _exact_ci(d["count"], level)
            std_rows.append(row_cells(g, [num(direct * per), {"low": num((direct - half) * per), "high": num((direct + half) * per)},
                                          num(d["count"]), num(expected), num(smr),
                                          {"low": num(slo / expected) if expected > 0 else None, "high": num(shi / expected) if expected > 0 else None}],
                                      ["sig4", "ci", "int", "sig4", "sig4", "ci"]))
        tabs.append({"title": "Made fair for the make-up of the groups",
                     "columns": ["Group", f"Standardised rate per {per:g}", f"{level * 100:g}% CI", "Observed", "Expected", "SMR", f"{level * 100:g}% CI"],
                     "rows": std_rows})
        values["standardised"] = True

    # Stretches where the count ran high.
    series = [r for r in recs if r["label"] or r["order"] is not None]
    if len(series) >= 4 and len(groups) == 1:
        series = sorted(series, key=lambda r: (r["order"] if r["order"] is not None else 0, r["label"]))
        hits, best, overall = _scan(series, per, level)
        scan_rows = [row("The record as a whole", section=True),
                     row(f"Rate per {per:g}", num(overall * per), fmt="sig4"),
                     row("Periods", len(series), fmt="int"),
                     row("Stretches that stand out", section=True)]
        if hits:
            for h in hits:
                scan_rows.append(row_cells(f"{h['from']} to {h['to']}" if h["w"] > 1 else str(h["from"]),
                                           [num(h["k"]), num(h["exp"]), h["p"], h["adj"]], ["int", "sig4", "p", "p"]))
        else:
            scan_rows.append(row("Nothing stands out", "No stretch of one, two or three periods ran higher than chance would explain.", fmt="text"))
            if best:
                scan_rows.append(row_cells(f"Closest: {best['from']} to {best['to']}", [num(best["k"]), num(best["exp"]), best["p"], best["adj"]], ["int", "sig4", "p", "p"]))
        tabs.append({"title": "Stretches that ran high", "columns": ["Period", "Cases", "Expected", "P value", "After allowing for every window"], "rows": scan_rows})
        values["flagged"] = len(hits)
    return {"tabs": tabs, "values": values}
