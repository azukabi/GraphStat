"""0.33: path models — direct, indirect and total effects through several mediators.

Single mediation (X -> M -> Y) already lives in stage23.py. This is the general case: a chain of
mediators, each one allowed to act on those that come after it, estimated one equation at a time by
ordinary least squares (a recursive, or fully ordered, path model). Every route from X to Y is listed
with its own effect, so you can see which path carries the action, and a bootstrap puts an interval
around each route.
"""
import itertools
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, _index, is_categorical, levels_of, variables


def _as_numbers(v):
    """A column as numbers: text with two values becomes 0 and 1, anything else is refused."""
    if is_categorical(v):
        lev = levels_of(v)
        if len(lev) != 2:
            raise ValueError(f"{v['name']} holds text with {len(lev)} values: a path model needs numbers or a two-level group.")
        return np.array([np.nan if c is None else float(lev.index(c)) for c in _cells(v)]), f"{v['name']} ({lev[1]} vs {lev[0]})"
    return np.asarray(v["num"], float), v["name"]


def _fit(X, y):
    b, *_ = np.linalg.lstsq(X, y, rcond=None)
    e = y - X @ b
    n, k = X.shape
    dof = max(1, n - k)
    s2 = float(e @ e) / dof
    cov = s2 * np.linalg.pinv(X.T @ X)
    se = np.sqrt(np.maximum(0.0, np.diag(cov)))
    ss_tot = float(np.sum((y - np.mean(y)) ** 2))
    r2 = 1.0 - float(e @ e) / ss_tot if ss_tot > 0 else float("nan")
    return b, se, dof, r2


def _coefs(cols, order, covs):
    """Fit every equation of the model. Returns {target: {source: coefficient}} and the full table."""
    paths = {}
    table = []
    for j, target in enumerate(order[1:], start=1):
        sources = order[:j] + covs
        X = np.column_stack([np.ones(len(cols[target]))] + [cols[s] for s in sources])
        b, se, dof, r2 = _fit(X, cols[target])
        paths[target] = {s: float(b[i + 1]) for i, s in enumerate(sources)}
        table.append({"target": target, "sources": sources, "b": b, "se": se, "dof": dof, "r2": r2})
    return paths, table


def run_path(data, params):
    """A path model: X, a chain of mediators and an outcome, with every route from X to Y."""
    vars_, n = variables(data)
    names = [v["name"] for v in vars_]
    xi = _index(vars_, params.get("x"), 0)
    yi = _index(vars_, params.get("outcome"), len(vars_) - 1)
    med_names = [m for m in (params.get("mediators") or []) if m]
    if not med_names:
        med_names = [nm for j, nm in enumerate(names) if j not in (xi, yi)][:2]
    mids = [_index(vars_, m) for m in med_names]
    if len(set([xi, yi] + mids)) != len(mids) + 2:
        raise ValueError("X, the outcome and every mediator must be different columns.")
    if not mids:
        raise ValueError("Choose at least one mediator: a column that X may act through on its way to the outcome.")
    if len(mids) > 4:
        raise ValueError("A path model here takes at most four mediators; with more, the number of routes gets out of hand.")
    cov_idx = [_index(vars_, c) for c in (params.get("covariates") or []) if c]
    level = float(params.get("ciLevel", 0.95))
    nboot = max(200, min(int(params.get("nboot", 2000)), 20000))

    raw = {}
    label = {}
    for j in [xi] + mids + [yi] + cov_idx:
        arr, nm = _as_numbers(vars_[j])
        raw[names[j]] = arr
        label[names[j]] = nm
    keys = list(raw)
    ok = ~np.any(np.isnan(np.column_stack([raw[k] for k in keys])), axis=1)
    cols = {k: raw[k][ok] for k in keys}
    rows_used = int(ok.sum())
    least = 10 + len(mids) + len(cov_idx)
    if rows_used < least:
        raise ValueError(f"This model needs at least {least} complete rows; {rows_used} were found.")

    xn, yn = names[xi], names[yi]
    mn = [names[j] for j in mids]
    covs = [names[j] for j in cov_idx]
    order = [xn] + mn + [yn]

    if params.get("standardise", False):
        for k in cols:
            sd = float(np.std(cols[k], ddof=1))
            if sd > 0:
                cols[k] = (cols[k] - float(np.mean(cols[k]))) / sd

    paths, table = _coefs(cols, order, covs)

    # Every route from X to Y: straight there, or through any ordered run of the mediators.
    routes = [(xn, yn)]
    for r in range(1, len(mn) + 1):
        for chain in itertools.combinations(mn, r):
            routes.append((xn,) + chain + (yn,))

    def route_value(pp, route):
        out = 1.0
        for a, b in zip(route[:-1], route[1:]):
            out *= pp[b][a]
        return out

    def effects(pp):
        vals = [route_value(pp, r) for r in routes]
        direct = vals[0]
        indirect = float(sum(vals[1:]))
        return vals, direct, indirect, direct + indirect

    vals, direct, indirect, total = effects(paths)

    # Bootstrap the routes by resampling whole rows, so every equation moves together.
    rng = np.random.default_rng(int(params.get("seed", 5)))
    boot = np.empty((nboot, len(routes) + 2))
    boot[:] = np.nan
    for b in range(nboot):
        idx = rng.integers(0, rows_used, rows_used)
        try:
            pp, _ = _coefs({k: v[idx] for k, v in cols.items()}, order, covs)
        except Exception:
            continue
        vv, dd, ii, tt = effects(pp)
        boot[b, : len(routes)] = vv
        boot[b, len(routes)] = ii
        boot[b, len(routes) + 1] = tt
    alpha = (1 - level) / 2

    def ci(col):
        v = boot[:, col]
        v = v[np.isfinite(v)]
        if len(v) < 50:
            return None, None, None
        lo, hi = float(np.percentile(v, 100 * alpha)), float(np.percentile(v, 100 * (1 - alpha)))
        return lo, hi, float(np.mean(v > 0)) if np.mean(v) >= 0 else float(np.mean(v < 0))

    def arrow(route):
        return " → ".join(label.get(nm, nm) for nm in route)

    pct = f"{level * 100:g}%"
    eff_rows = []
    for i, r in enumerate(routes):
        lo, hi, share = ci(i)
        kind = "Straight there" if len(r) == 2 else f"Through {len(r) - 2} mediator" + ("s" if len(r) > 3 else "")
        eff_rows.append(row_cells(arrow(r), [num(vals[i]), {"low": num(lo), "high": num(hi)},
                                             num(100 * vals[i] / total if total not in (0, None) and math.isfinite(total) and total != 0 else float("nan")),
                                             "yes" if (lo is not None and lo * hi > 0) else "no", kind],
                                  ["sig4", "ci", "sig2", "text", "text"]))
    lo_i, hi_i, _ = ci(len(routes))
    lo_t, hi_t, _ = ci(len(routes) + 1)
    eff_rows += [
        row("Put together", section=True),
        row_cells("Straight there (direct)", [num(direct), {"low": num(ci(0)[0]), "high": num(ci(0)[1])}, num(100 * direct / total if total else float("nan"))], ["sig4", "ci", "sig2"]),
        row_cells("Through the mediators (indirect)", [num(indirect), {"low": num(lo_i), "high": num(hi_i)}, num(100 * indirect / total if total else float("nan"))], ["sig4", "ci", "sig2"]),
        row_cells("Altogether (total)", [num(total), {"low": num(lo_t), "high": num(hi_t)}, num(100.0)], ["sig4", "ci", "sig2"]),
        row("In words", _words(label.get(xn, xn), label.get(yn, yn), direct, indirect, total, lo_i, hi_i), fmt="text"),
        row("How it was worked out", section=True),
        row("Rows used", rows_used, fmt="int"),
        row("Resamples", int(np.isfinite(boot[:, 0]).sum()), fmt="int"),
        row("Intervals", f"{pct}, from the resampled data (percentile method)", fmt="text"),
        row("Numbers", "Standardised: every column was put on the same scale first." if params.get("standardise", False)
            else "In the units of each column.", fmt="text"),
    ]
    if covs:
        eff_rows.append(row("Held constant", ", ".join(label.get(c, c) for c in covs), fmt="text"))

    # The diagram: X on the left, the mediators in a row across the middle, the outcome on the right.
    nodes = [{"name": label.get(xn, xn), "col": 0, "row": 0}]
    for i, m in enumerate(mn):
        nodes.append({"name": label.get(m, m), "col": i + 1, "row": 1})
    nodes.append({"name": label.get(yn, yn), "col": len(mn) + 1, "row": 0})
    edges = []
    for t in table:
        se_map = {s: float(t["se"][i + 1]) for i, s in enumerate(t["sources"])}
        for s in t["sources"]:
            if s in covs:
                continue
            b = paths[t["target"]][s]
            se = se_map[s]
            p = float(2 * stats.t.sf(abs(b / se), t["dof"])) if se > 0 else float("nan")
            edges.append({"from": label.get(s, s), "to": label.get(t["target"], t["target"]),
                          "label": f"{b:.3g}", "strong": bool(np.isfinite(p) and p < 0.05)})
    chart = {"kind": "path", "nodes": nodes, "edges": edges,
             "note": "A bold arrow is one whose coefficient is larger than its own standard error would explain (P < 0.05)."}

    tabs = [{"title": "Every route from start to finish",
             "columns": ["Route", "Effect", f"{pct} CI", "Share of the total (%)", "Interval clear of zero", "Kind"],
             "rows": eff_rows, "chart": chart}]

    eq_rows = []
    for t in table:
        eq_rows.append(row(f"{label.get(t['target'], t['target'])} explained by " + ", ".join(label.get(s, s) for s in t["sources"]), section=True))
        for i, s in enumerate(t["sources"]):
            b, se = float(t["b"][i + 1]), float(t["se"][i + 1])
            tv = b / se if se > 0 else float("nan")
            p = float(2 * stats.t.sf(abs(tv), t["dof"])) if np.isfinite(tv) else float("nan")
            eq_rows.append(row_cells(label.get(s, s), [num(b), num(se), num(tv), num(p), p_summary(num(p))], ["sig4", "sig4", "sig4", "p", "text"]))
        eq_rows.append(row_cells("How much it explains (R²)", [num(t["r2"])], ["sig4"]))
    tabs.append({"title": "Each equation", "columns": ["", "Coefficient", "Std. Error", "t", "P value", "Summary"], "rows": eq_rows})

    notes = [
        row("What this rests on", section=True),
        row("The order", f"The mediators are taken in the order you gave: {' then '.join(label.get(m, m) for m in mn)}. "
                          "Each one may act on the ones after it, never on the ones before it. Change the order and the routes change.", fmt="text"),
        row("Confounding", "Every effect here assumes nothing left out is driving both ends of an arrow. No amount of data fixes that; only the design does.", fmt="text"),
        row("Shape", "Each arrow is a straight line with no interaction. If an effect depends on the level of something else, this will not show it.", fmt="text"),
        row("Reversed arrows", "The arrows point the way you said. The same numbers would fit a model with the arrows turned round, so the direction comes from what you know, not from the fit.", fmt="text"),
        row("What to read first", section=True),
        row("Advice", "Read the routes whose interval is clear of zero, then check the share of the total. A route can be real and still carry very little.", fmt="text"),
    ]
    tabs.append({"title": "What it assumes", "columns": ["", "Note"], "rows": notes})

    return {"tabs": tabs, "values": {"direct": num(direct), "indirect": num(indirect), "total": num(total),
                                     "routes": len(routes), "n": rows_used, "x": label.get(xn, xn), "y": label.get(yn, yn)}}


def _words(xn, yn, direct, indirect, total, lo, hi):
    if total == 0 or not math.isfinite(total):
        return f"The total effect of {xn} on {yn} is about nothing, so the split into direct and indirect is not worth reading."
    share = 100 * indirect / total
    firm = " The interval for the indirect part is clear of zero." if (lo is not None and lo * hi > 0) else " The interval for the indirect part includes zero, so the mediators may be carrying nothing."
    return (f"Of the total effect of {xn} on {yn} ({total:.4g}), about {share:.0f}% travels through the mediators and the rest goes straight there." + firm)
