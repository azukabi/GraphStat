"""0.32: a survey that was not a simple random sample.

A real survey picks whole places first (clusters), inside layers chosen on purpose (strata), and
gives each person a weight. Ignore that and the estimate is biased and the error bars are far too
narrow. This fits the design the proper way: Hajek estimates for means and shares, Horvitz-Thompson
for totals, and Taylor linearisation for the standard errors, taken between clusters within each
stratum, with an optional finite population correction. Groups are compared as subpopulations
(domains), which keeps the design intact instead of cutting the data up.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"value": "Value", "weight": "Weight", "stratum": "Stratum", "cluster": "Cluster", "group": "Group", "fpc": "Population size"}


def _read(data, params):
    found, n, _ = read_columns(data, params, ROLES, required=["value"])
    rows = []
    for i in range(n):
        y = num_at(found, "value", i)
        if y is None:
            continue
        w = num_at(found, "weight", i)
        if w is None:
            w = 1.0
        if w <= 0 or not np.isfinite(w):
            continue
        rows.append({
            "y": float(y),
            "w": float(w),
            "h": text_at(found, "stratum", i) or "All",
            "c": text_at(found, "cluster", i) or f"row {i + 1}",
            "g": text_at(found, "group", i),
            "N": num_at(found, "fpc", i),
        })
    if len(rows) < 3:
        raise ValueError("A survey needs at least three rows with a value and a weight above zero.")
    return rows, found


def _cluster_sums(rows, u):
    """Add the linearised values up within each cluster, keeping the stratum each cluster sits in."""
    out = {}
    for r, uv in zip(rows, u):
        key = (r["h"], r["c"])
        if key not in out:
            out[key] = np.zeros(len(uv))
        out[key] = out[key] + np.asarray(uv, float)
    return out


def _design_cov(rows, U, fpc):
    """Covariance of the estimates, between clusters within strata (Taylor linearisation)."""
    sums = _cluster_sums(rows, U)
    by_h = {}
    for (h, _c), vec in sums.items():
        by_h.setdefault(h, []).append(vec)
    p = U.shape[1]
    cov = np.zeros((p, p))
    psu = 0
    for h, vecs in by_h.items():
        m = len(vecs)
        psu += m
        if m < 2:
            continue
        A = np.array(vecs)
        mean = A.mean(axis=0)
        d = A - mean
        f = fpc.get(h, 0.0)
        cov += (1 - f) * m / (m - 1) * (d.T @ d)
    return cov, psu, len(by_h)


def _fpc(rows):
    """Sampling fraction per stratum, from the population size given for that stratum."""
    out = {}
    for r in rows:
        if r["N"] and r["N"] > 0:
            out.setdefault(r["h"], {"N": float(r["N"]), "n": 0})
            out[r["h"]]["n"] += 1
    frac = {}
    for h, d in out.items():
        clusters = len({r["c"] for r in rows if r["h"] == h})
        f = min(1.0, clusters / d["N"]) if d["N"] >= clusters else 1.0
        frac[h] = f
    return frac


def _domains(rows, groups, kind):
    """Linearised values, one column per domain, for a mean, a share or a total."""
    n = len(rows)
    p = len(groups)
    U = np.zeros((n, p))
    est = np.zeros(p)
    tot_w = np.zeros(p)
    for j, g in enumerate(groups):
        inc = np.array([1.0 if (g is None or r["g"] == g) else 0.0 for r in rows])
        w = np.array([r["w"] for r in rows])
        y = np.array([r["y"] for r in rows])
        W = float(np.sum(w * inc))
        tot_w[j] = W
        if kind == "total":
            est[j] = float(np.sum(w * inc * y))
            U[:, j] = w * inc * y
        else:
            if W <= 0:
                raise ValueError("A group has no weight at all, so its average cannot be worked out.")
            mu = float(np.sum(w * inc * y) / W)
            est[j] = mu
            U[:, j] = w * inc * (y - mu) / W
    return est, U, tot_w


def run_surveydesign(data, params):
    """Estimates from a survey with strata, clusters and weights, with design-based standard errors."""
    rows, found = _read(data, params)
    kind = params.get("statistic", "mean")  # mean | total | proportion
    level = float(params.get("ciLevel", 0.95))
    has_group = found.get("group") is not None and any(r["g"] for r in rows)
    if kind == "proportion":
        target = params.get("level")
        vals = sorted({r["y"] for r in rows})
        if len(vals) > 2 or (len(vals) == 2 and set(vals) - {0.0, 1.0}):
            raise ValueError("For a share, the value column must hold 1 for yes and 0 for no.")
        if target is not None:
            try:
                t = float(target)
                for r in rows:
                    r["y"] = 1.0 if r["y"] == t else 0.0
            except (TypeError, ValueError):
                pass

    fpc = _fpc(rows)
    groups = [None]
    if has_group:
        groups = sorted({r["g"] for r in rows if r["g"]})

    est_all, U_all, W_all = _domains(rows, [None], kind)
    cov_all, psu, n_strata = _design_cov(rows, U_all, fpc)
    df = max(1, psu - n_strata)
    crit = float(stats.t.ppf(1 - (1 - level) / 2, df))
    se = float(math.sqrt(max(0.0, cov_all[0, 0])))
    n = len(rows)
    w = np.array([r["w"] for r in rows])
    y = np.array([r["y"] for r in rows])

    # What the same numbers would have given from a simple random sample, for the design effect.
    if kind == "total":
        srs_var = float(np.sum(w) ** 2 * np.var(y, ddof=1) / n)
    else:
        mu = est_all[0]
        # Weighted variance of the values, divided by the number of rows: what a simple random
        # sample of this size would have given.
        s2 = float(np.sum(w * (y - mu) ** 2) / np.sum(w)) * n / max(1, n - 1)
        srs_var = s2 / n
    deff = (se ** 2 / srs_var) if srs_var > 0 else None
    n_eff = (n / deff) if deff and deff > 0 else None
    name = {"mean": "Average", "total": "Total", "proportion": "Share"}[kind]
    scale = 100.0 if kind == "proportion" else 1.0
    unit = " (%)" if kind == "proportion" else ""

    main = [
        row(f"{name}{unit}", num(scale * est_all[0]), fmt="sig4"),
        row("Std. Error", num(scale * se), fmt="sig4"),
        row(f"{level * 100:g}% confidence interval", {"low": num(scale * (est_all[0] - crit * se)), "high": num(scale * (est_all[0] + crit * se))}, fmt="ci"),
        row("Degrees of freedom (clusters − strata)", df, fmt="int"),
        row("How the design changes it", section=True),
        row("Design effect (deff)", num(deff), fmt="sig4"),
        row("Effective sample size", num(n_eff), fmt="sig4"),
        row("Rows used", n, fmt="int"),
        row("Clusters (primary sampling units)", psu, fmt="int"),
        row("Strata", n_strata, fmt="int"),
        row("Sum of the weights (population represented)", num(float(np.sum(w))), fmt="sig4"),
        row("Finite population correction", "Used, from the population sizes given" if fpc else "Not used", fmt="text"),
    ]
    if deff and deff > 1.5:
        main.append(row("Note", f"The clustering widens the interval by about {math.sqrt(deff):.1f} times. Treating this survey as a simple random sample would make it look far more precise than it is.", fmt="text"))
    tabs = [{"title": name, "columns": ["", ""], "rows": main}]

    if has_group and len(groups) >= 2:
        est_g, U_g, W_g = _domains(rows, groups, kind)
        cov_g, _psu2, _h2 = _design_cov(rows, U_g, fpc)
        ses = np.sqrt(np.maximum(0.0, np.diag(cov_g)))
        rows_g = []
        for j, g in enumerate(groups):
            k_rows = sum(1 for r in rows if r["g"] == g)
            rows_g.append(row_cells(g, [k_rows, num(scale * est_g[j]), num(scale * ses[j]),
                                        {"low": num(scale * (est_g[j] - crit * ses[j])), "high": num(scale * (est_g[j] + crit * ses[j]))},
                                        num(float(W_g[j]))],
                                    ["int", "sig4", "sig4", "ci", "sig4"]))
        # Design-based Wald test that every group is the same.
        p = len(groups)
        C = np.zeros((p - 1, p))
        for i in range(p - 1):
            C[i, 0] = 1.0
            C[i, i + 1] = -1.0
        d = C @ est_g
        V = C @ cov_g @ C.T
        try:
            wald = float(d @ np.linalg.solve(V, d))
            dfn = p - 1
            fstat = wald / dfn * (df - dfn + 1) / df
            pw = float(stats.f.sf(fstat, dfn, max(1, df - dfn + 1)))
            rows_g += [
                row("Do the groups differ?", section=True),
                row("Design-based Wald F", num(fstat), fmt="sig4"),
                row("Numerator df", dfn, fmt="int"),
                row("Denominator df", max(1, df - dfn + 1), fmt="int"),
                row("P value", num(pw), fmt="p"),
                row("P value summary", p_summary(pw), fmt="text"),
                row("How this was done", "Each group is a subpopulation of the one design, so the strata and clusters outside it still count towards the error.", fmt="text"),
            ]
        except np.linalg.LinAlgError:
            rows_g.append(row("Do the groups differ?", "Not enough clusters to compare the groups under this design.", fmt="text"))
        tabs.append({"title": "By group", "columns": ["Group", "Rows", f"{name}{unit}", "Std. Error", f"{level * 100:g}% CI", "Weight"], "rows": rows_g,
                     "chart": {"kind": "forest", "label": f"{name}{unit}", "ref": 0, "log": False,
                               "rows": [{"label": groups[j], "est": scale * est_g[j], "lo": scale * (est_g[j] - crit * ses[j]), "hi": scale * (est_g[j] + crit * ses[j])} for j in range(len(groups))]}})

    # What each stratum contributed.
    by_h = {}
    for r in rows:
        d = by_h.setdefault(r["h"], {"rows": 0, "clusters": set(), "w": 0.0, "sy": 0.0})
        d["rows"] += 1
        d["clusters"].add(r["c"])
        d["w"] += r["w"]
        d["sy"] += r["w"] * r["y"]
    rows_h = [row_cells(h, [d["rows"], len(d["clusters"]), num(scale * (d["sy"] / d["w"]) if d["w"] else None), num(d["w"]), num(100 * d["w"] / float(np.sum(w)))],
                        ["int", "int", "sig4", "sig4", "sig4"]) for h, d in sorted(by_h.items())]
    thin = [h for h, d in by_h.items() if len(d["clusters"]) < 2]
    if thin:
        rows_h.append(row("Watch out", f"{len(thin)} stratum/strata hold only one cluster, so they add nothing to the standard error. Usual practice is to join such a stratum to its neighbour.", fmt="text"))
    tabs.append({"title": "Strata", "columns": ["Stratum", "Rows", "Clusters", f"{name}{unit}", "Weight", "Share of the weight (%)"], "rows": rows_h})

    return {"tabs": tabs, "values": {"estimate": num(est_all[0]), "se": num(se), "deff": num(deff), "neff": num(n_eff), "df": int(df), "clusters": int(psu), "strata": int(n_strata)}}
