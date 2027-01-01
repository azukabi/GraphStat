"""Kaplan-Meier survival analysis: survival curves, logrank (Mantel-Cox), logrank test for trend,
Gehan-Breslow-Wilcoxon, median survival and hazard ratios.

Input is a survival table: X is the time to the event or to censoring, and each data set holds
1 for an event (death) and 0 for a censored subject. Each subject is one row with a code in only
one data set.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells


def holm_sidak(ps):
    m = len(ps)
    out = [0.0] * m
    running = 0.0
    for rank, idx in enumerate(np.argsort(ps)):
        running = max(running, 1 - (1 - ps[idx]) ** (m - rank))
        out[idx] = min(1.0, running)
    return out


def groups_from(data, event_code=1, censor_code=0):
    xs = data["x"]
    out, titles, bad = [], [], []
    for c in data["columns"]:
        vals = c["reps"][0]
        g, impossible = [], 0
        for t, v in zip(xs, vals):
            if v is None:
                continue
            if t is None or (isinstance(t, float) and math.isnan(t)) or t < 0:
                impossible += 1
                continue
            if v == event_code:
                g.append((float(t), 1))
            elif v == censor_code:
                g.append((float(t), 0))
            else:
                impossible += 1
        out.append(g)
        titles.append(c["title"])
        bad.append(impossible)
    return out, titles, bad


def km_table(g, z):
    """Kaplan-Meier steps: (time, at risk, events, censored, S, SE, lower, upper)."""
    times = sorted(set(t for t, _ in g))
    S, var = 1.0, 0.0
    rows = []
    for t in times:
        n = sum(1 for tt, _ in g if tt >= t)
        d = sum(1 for tt, e in g if tt == t and e == 1)
        cens = sum(1 for tt, e in g if tt == t and e == 0)
        if d:
            S *= 1 - d / n
            var = var + d / (n * (n - d)) if n > d else float("inf")
        se = S * math.sqrt(var) if math.isfinite(var) else None
        # Asymmetric (log-log) confidence band.
        if 0 < S < 1 and math.isfinite(var) and var > 0:
            k = z * math.sqrt(var) / abs(math.log(S))
            lo, hi = S ** math.exp(k), S ** math.exp(-k)
        else:
            lo = hi = S if S in (0.0, 1.0) else None
        rows.append({"t": t, "n": n, "d": d, "c": cens, "S": S, "se": se, "lo": lo, "hi": hi})
    return rows


def median_survival(rows):
    """Time at which the curve first drops to 50% or below; when it sits exactly at 50% the
    middle of that flat stretch. With a log-log band, the CI is where the band crosses 50%."""
    ev = [r for r in rows if r["d"]]
    med = None
    for i, r in enumerate(ev):
        if abs(r["S"] - 0.5) < 1e-12:
            nxt = ev[i + 1]["t"] if i + 1 < len(ev) else None
            med = (r["t"] + nxt) / 2 if nxt is not None else None
            break
        if r["S"] < 0.5:
            med = r["t"]
            break
    lo = next((r["t"] for r in ev if r["lo"] is not None and r["lo"] <= 0.5), None)
    hi = next((r["t"] for r in ev if r["hi"] is not None and r["hi"] <= 0.5), None)
    return med, lo, hi


def compare(groups, weight="logrank"):
    """Observed, expected and covariance of the k-sample logrank (or Gehan-Breslow-Wilcoxon) test."""
    k = len(groups)
    times = sorted(set(t for g in groups for t, e in g if e == 1))
    O, E, V = np.zeros(k), np.zeros(k), np.zeros((k, k))
    for t in times:
        n = np.array([sum(1 for tt, _ in g if tt >= t) for g in groups], float)
        d = np.array([sum(1 for tt, e in g if tt == t and e == 1) for g in groups], float)
        N, D = n.sum(), d.sum()
        w = N if weight == "gbw" else 1.0
        O += w * d
        E += w * n * D / N
        if N > 1:
            V += w * w * D * (N - D) / (N - 1) / (N * N) * (np.diag(n * N) - np.outer(n, n))
    return O, E, V


def chi_from(O, E, V):
    U = (O - E)[:-1]
    Vr = V[:-1, :-1]
    chi = float(U @ np.linalg.solve(Vr, U))
    df = len(O) - 1
    return chi, df, float(stats.chi2.sf(chi, df))


def _nice_times(tmax, n=6):
    """About n round times from 0 to tmax, for the number-at-risk table."""
    if tmax <= 0:
        return [0.0]
    raw = tmax / (n - 1)
    mag = 10 ** math.floor(math.log10(raw))
    step = next(m * mag for m in (1, 2, 2.5, 5, 10) if m * mag >= raw)
    return [round(i * step, 10) for i in range(int(tmax // step) + 1)]


def run(data, params):
    level = float(params.get("ciLevel", 0.95))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    event_code = float(params.get("eventCode", 1))
    censor_code = float(params.get("censorCode", 0))
    groups, titles, bad = groups_from(data, event_code, censor_code)
    keep = [i for i, g in enumerate(groups) if g]
    if not keep:
        raise ValueError("Enter a time in the X column and 1 (event) or 0 (censored) in a data set column.")
    groups = [groups[i] for i in keep]
    titles = [titles[i] for i in keep]
    bad = [bad[i] for i in keep]
    k = len(groups)
    tabs, values = [], {"groups": titles}

    # ---------- curve comparison ----------
    if k >= 2:
        if any(sum(e for _, e in g) == 0 for g in groups) and all(sum(e for _, e in g) == 0 for g in groups):
            raise ValueError("No events (1s) were entered, so the curves cannot be compared.")
        O, E, V = compare(groups)
        chi, df, p = chi_from(O, E, V)
        Og, Eg, Vg = compare(groups, "gbw")
        gchi, gdf, gp = chi_from(Og, Eg, Vg)
        rows = [
            row("Logrank (Mantel-Cox) test" + (" (recommended)" if k > 2 else ""), section=True),
            row("Chi square", num(chi), fmt="sig4"),
            row("df", df, fmt="int"),
            row("P value", num(p), fmt="p"),
            row("P value summary", p_summary(p), fmt="text"),
            row("Are the survival curves sig different?", "Yes" if p < 0.05 else "No", fmt="text"),
        ]
        values.update(logrankChi2=num(chi), logrankDf=df, logrankP=num(p), gbwChi2=num(gchi), gbwP=num(gp))
        if k > 2:
            s = np.arange(1, k + 1, dtype=float)
            T = float(s @ (O - E))
            tchi = T * T / float(s @ V @ s)
            tp = float(stats.chi2.sf(tchi, 1))
            rows += [
                row("Logrank test for trend (recommended)", section=True),
                row("Chi square", num(tchi), fmt="sig4"),
                row("df", 1, fmt="int"),
                row("P value", num(tp), fmt="p"),
                row("P value summary", p_summary(tp), fmt="text"),
                row("Sig. trend?", "Yes" if tp < 0.05 else "No", fmt="text"),
            ]
            values.update(trendChi2=num(tchi), trendP=num(tp))
        rows += [
            row("Gehan-Breslow-Wilcoxon test", section=True),
            row("Chi square", num(gchi), fmt="sig4"),
            row("df", gdf, fmt="int"),
            row("P value", num(gp), fmt="p"),
            row("P value summary", p_summary(gp), fmt="text"),
            row("Are the survival curves sig different?", "Yes" if gp < 0.05 else "No", fmt="text"),
        ]
        meds = [median_survival(km_table(g, z)) for g in groups]
        rows.append(row("Median survival", section=True))
        rows += [row(t, num(m[0]) if m[0] is not None else "Undefined", fmt="sig4") for t, m in zip(titles, meds)]
        if k == 2:
            # Mantel-Haenszel: ln HR = (O-E)/V with SE 1/sqrt(V); logrank: (O1/E1)/(O2/E2) with SE sqrt(1/E1+1/E2).
            # Hazard ratio intervals use z rounded to two decimals (1.96 for 95%), as the reference results do.
            zh = round(z, 2)
            v = V[0, 0]
            lnhr = (O[0] - E[0]) / v
            se = 1 / math.sqrt(v)
            mh = (math.exp(lnhr), math.exp(lnhr - zh * se), math.exp(lnhr + zh * se))
            lr = (O[0] / E[0]) / (O[1] / E[1]) if E[0] > 0 and E[1] > 0 and O[1] > 0 else None
            if lr:
                se2 = math.sqrt(1 / E[0] + 1 / E[1])
                lrr = (lr, lr * math.exp(-zh * se2), lr * math.exp(zh * se2))
            else:
                lrr = (None, None, None)
            ab = f"{titles[0]}/{titles[1]}"
            ba = f"{titles[1]}/{titles[0]}"
            for label, (h, lo, hi) in (("Hazard Ratio (Mantel-Haenszel)", mh), ("Hazard Ratio (logrank)", lrr)):
                rows.append(row_cells(label, [ab, ba], ["text", "text"]) | {"section": True})
                rows.append(row_cells("Ratio (and its reciprocal)", [num(h), num(1 / h) if h else None], ["sig4", "sig4"]))
                rows.append(row_cells(f"{level * 100:g}% CI of ratio", [{"low": num(lo), "high": num(hi)},
                                                                       {"low": num(1 / hi) if hi else None, "high": num(1 / lo) if lo else None}], ["ci", "ci"]))
            values.update(hrMH=num(mh[0]), hrMHLow=num(mh[1]), hrMHHigh=num(mh[2]), hrLogrank=num(lrr[0]), hrLogrankLow=num(lrr[1]), hrLogrankHigh=num(lrr[2]))
        tabs.append({"title": "Curve comparison", "columns": ["", ""], "rows": rows})

        # Pairwise comparisons (3+ groups): logrank for each pair, with a correction, and the Mantel-Haenszel hazard ratio.
        if k > 2 and params.get("pairwise", True):
            corr = str(params.get("pairwiseCorrection", "holmSidak"))
            pairs, raw = [], []
            zh = round(z, 2)
            for i in range(k):
                for j in range(i + 1, k):
                    o, e, vv = compare([groups[i], groups[j]])
                    c2, _, pp = chi_from(o, e, vv)
                    v0 = vv[0, 0]
                    hr = lo = hi = None
                    if v0 > 0:
                        lnhr = (o[0] - e[0]) / v0
                        se = 1 / math.sqrt(v0)
                        hr, lo, hi = math.exp(lnhr), math.exp(lnhr - zh * se), math.exp(lnhr + zh * se)
                    pairs.append((i, j, c2, hr, lo, hi))
                    raw.append(pp)
            m = len(raw)
            if corr == "bonferroni":
                adj = [min(1.0, q * m) for q in raw]
                head = "Bonferroni"
            elif corr == "none":
                adj = list(raw)
                head = "Uncorrected"
            else:
                adj = holm_sidak(raw)
                head = "Holm-Šídák"
            prow = [row_cells(f"{titles[i]} vs. {titles[j]}", [num(c2), num(pr), num(pa), p_summary(pa), num(hr), {"low": num(lo), "high": num(hi)}],
                              ["sig4", "p", "p", "text", "sig4", "ci"]) for (i, j, c2, hr, lo, hi), pr, pa in zip(pairs, raw, adj)]
            tabs.append({"title": "Multiple comparisons", "columns": [f"{head} multiple comparisons (logrank)", "Chi square", "P value", "Adjusted P value", "Summary",
                                                                      "Hazard ratio (M-H)", f"{level * 100:g}% CI of ratio"], "rows": prow})
            values["pairwise"] = [{"i": i, "j": j, "p": num(pa)} for (i, j, *_), pa in zip(pairs, adj)]

    # ---------- data summary ----------
    meds = [median_survival(km_table(g, z)) for g in groups]
    srows = [
        row("Number of subjects", *[len(g) for g in groups], fmt="int"),
        row("# rows with impossible data", *bad, fmt="int"),
        row("# censored subjects", *[sum(1 for _, e in g if e == 0) for g in groups], fmt="int"),
        row("# deaths/events", *[sum(e for _, e in g) for g in groups], fmt="int"),
        row("Median survival", *[num(m[0]) if m[0] is not None else "Undefined" for m in meds], fmt="sig4"),
        row(f"Lower {level * 100:g}% CI", *[num(m[1]) for m in meds], fmt="sig4"),
        row(f"Upper {level * 100:g}% CI", *[num(m[2]) for m in meds], fmt="sig4"),
    ]
    values.update(median=[num(m[0]) for m in meds], medianLow=[num(m[1]) for m in meds], medianHigh=[num(m[2]) for m in meds])
    tabs.append({"title": "Data summary", "columns": ["", *titles], "rows": srows})

    # ---------- number at risk ----------
    tmax = max(t for g in groups for t, _ in g)
    times = _nice_times(tmax)
    rrows = [row_cells(f"{t:g}", [sum(1 for x, _ in g if x >= t) for g in groups], ["int"] * k) for t in times]
    tabs.append({"title": "Number at risk", "columns": ["Time", *titles], "rows": rrows})
    values["atRisk"] = {"times": times, "counts": [[sum(1 for x, _ in g if x >= t) for t in times] for g in groups]}

    # ---------- survival proportions ----------
    for t, g in zip(titles, groups):
        kt = km_table(g, z)
        prow = [row_cells(f"{r['t']:g}", [r["n"], r["d"], r["c"], num(100 * r["S"]), num(100 * (1 - r["S"])), num(100 * r["se"]) if r["se"] is not None else None,
                                          {"low": num(100 * r["lo"]) if r["lo"] is not None else None, "high": num(100 * r["hi"]) if r["hi"] is not None else None}],
                          ["int", "int", "int", "sig4", "sig4", "sig4", "ci"]) for r in kt]
        tabs.append({"title": f"Survival: {t}", "columns": ["Time", "At risk", "Events", "Censored", "% survival", "% cumulative incidence", "SE", f"{level * 100:g}% CI of % survival"], "rows": prow})
    values["single"] = [{"i": 0, "p": values.get("logrankP")}]
    return {"tabs": tabs, "values": values}
