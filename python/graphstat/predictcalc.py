"""Prediction calculator, 0.35: fit a model to the chosen columns, then work out what it predicts
for values the user types in, with an interval around the answer and a table they can print."""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .mvmodels import _cells, _index, is_categorical, levels_of, variables

FAMILIES = {
    "linear": "a measured outcome",
    "logistic": "a yes/no outcome",
    "poisson": "a count",
}


def _design(vars_, picks, levels):
    """Columns of the design matrix, the names that go with them, and how each column is built."""
    terms = []
    for j in picks:
        v = vars_[j]
        if is_categorical(v):
            cells = _cells(v)
            base = levels[j][0]
            for lv in levels[j][1:]:
                terms.append({"col": j, "name": f"{v['name']}: {lv}", "kind": "level", "level": lv, "base": base,
                              "values": np.array([1.0 if c == lv else 0.0 for c in cells])})
        else:
            terms.append({"col": j, "name": v["name"], "kind": "number", "values": v["num"].astype(float)})
    return terms


def _rows_kept(vars_, picks, outcome):
    keep = []
    n = len(vars_[outcome]["num"])
    for i in range(n):
        ok = True
        for j in picks + [outcome]:
            v = vars_[j]
            t = v["text"][i] if v["text"] else None
            if (t in (None, "")) and math.isnan(v["num"][i]):
                ok = False
                break
        if ok:
            keep.append(i)
    return keep


def _fit_linear(X, y):
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    n, p = X.shape
    df = max(n - p, 1)
    s2 = float(resid @ resid) / df
    xtx = np.linalg.pinv(X.T @ X)
    return beta, s2 * xtx, df, math.sqrt(s2)


def _irls(X, y, family):
    """Newton steps for the binary and count models; both are well behaved on the scales used here."""
    beta = np.zeros(X.shape[1])
    for _ in range(80):
        eta = np.clip(X @ beta, -30, 30)
        if family == "logistic":
            mu = 1.0 / (1.0 + np.exp(-eta))
            w = np.clip(mu * (1 - mu), 1e-9, None)
        else:
            mu = np.exp(eta)
            w = np.clip(mu, 1e-9, None)
        z = eta + (y - mu) / w
        xw = X * w[:, None]
        step = np.linalg.pinv(X.T @ xw) @ (xw.T @ z)
        if not np.all(np.isfinite(step)):
            break
        move = float(np.max(np.abs(step - beta)))
        beta = step
        if move < 1e-10:
            break
    eta = np.clip(X @ beta, -30, 30)
    mu = 1.0 / (1.0 + np.exp(-eta)) if family == "logistic" else np.exp(eta)
    w = np.clip(mu * (1 - mu), 1e-9, None) if family == "logistic" else np.clip(mu, 1e-9, None)
    cov = np.linalg.pinv(X.T @ (X * w[:, None]))
    return beta, cov, mu


def _at_vector(terms, at, means):
    """One row of the design matrix from the values the user typed; anything left blank takes the
    average of that column, so the answer is 'at an average patient' rather than at zero."""
    x = [1.0]
    notes = []
    for k, t in enumerate(terms):
        key = t["name"]
        if t["kind"] == "level":
            chosen = at.get(f"col{t['col']}")
            if chosen in (None, ""):
                x.append(means[k])
                notes.append((key, "average of the data"))
            else:
                x.append(1.0 if str(chosen) == t["level"] else 0.0)
        else:
            raw = at.get(f"col{t['col']}")
            try:
                val = float(raw)
            except (TypeError, ValueError):
                val = means[k]
                notes.append((key, "average of the data"))
            x.append(val)
    return np.array(x, dtype=float), notes


def _described(terms, at, means):
    out = []
    seen = set()
    for k, t in enumerate(terms):
        if t["col"] in seen:
            continue
        seen.add(t["col"])
        raw = at.get(f"col{t['col']}")
        if t["kind"] == "level":
            shown = str(raw) if raw not in (None, "") else f"{t['base']} (the first group, as nothing was chosen)"
            out.append((t["name"].split(":")[0], shown))
        else:
            try:
                shown = f"{float(raw):g}"
            except (TypeError, ValueError):
                shown = f"{means[k]:g} (the average, as nothing was typed)"
            out.append((t["name"], shown))
    return out


def run_predict(data, params):
    vars_, n = variables(data)
    if len(vars_) < 2:
        raise ValueError("A prediction needs an outcome column and at least one column to predict from.")
    out_i = _index(vars_, params.get("outcome"), 0)
    picks = params.get("predictors")
    if picks:
        picks = [_index(vars_, p) for p in picks]
    else:
        picks = [j for j in range(len(vars_)) if j != out_i]
    picks = [j for j in picks if j != out_i]
    if not picks:
        raise ValueError("Choose at least one column to predict from.")
    family = str(params.get("family") or "linear")
    if family not in FAMILIES:
        family = "linear"
    conf = float(params.get("conf") or 95)
    at = params.get("at") or {}

    keep = _rows_kept(vars_, picks, out_i)
    if len(keep) < len(picks) + 3:
        raise ValueError("Too few complete rows to fit this model.")
    levels = {j: levels_of(vars_[j]) for j in picks if is_categorical(vars_[j])}
    terms = _design(vars_, picks, levels)
    X = np.column_stack([np.ones(n)] + [t["values"] for t in terms])[keep]
    yv = vars_[out_i]
    if family == "logistic":
        cells = _cells(yv)
        lv = levels_of(yv)
        if len(lv) != 2:
            raise ValueError("A yes/no outcome must have exactly two different answers.")
        event = str(params.get("event") or lv[-1])
        y = np.array([1.0 if cells[i] == event else 0.0 for i in keep])
    else:
        y = yv["num"][keep].astype(float)
        if family == "poisson" and np.any(y < 0):
            raise ValueError("A count cannot be negative.")
    means = [float(np.mean(t["values"][keep])) for t in terms]

    tabs = []
    names = ["Constant"] + [t["name"] for t in terms]
    if family == "linear":
        beta, cov, df, sigma = _fit_linear(X, y)
        crit = float(stats.t.ppf(0.5 + conf / 200, df))
    else:
        beta, cov, mu = _irls(X, y, family)
        df = max(len(keep) - X.shape[1], 1)
        sigma = 0.0
        crit = float(stats.norm.ppf(0.5 + conf / 200))
    se_b = np.sqrt(np.clip(np.diag(cov), 0, None))

    x0, _blank = _at_vector(terms, at, means)
    eta = float(x0 @ beta)
    se_eta = float(math.sqrt(max(x0 @ cov @ x0, 0.0)))
    lo_eta, hi_eta = eta - crit * se_eta, eta + crit * se_eta

    rows = []
    for name, shown in _described(terms, at, means):
        rows.append(row(name, shown, fmt="text"))
    if family == "linear":
        rows.append(row("Predicted value", num(eta), fmt="sig4", section="What the model says"))
        rows.append(row(f"{conf:g}% CI for the average at these values", {"low": num(lo_eta), "high": num(hi_eta)}, fmt="ci"))
        pi = crit * math.sqrt(se_eta ** 2 + sigma ** 2)
        rows.append(row(f"{conf:g}% range for one new observation", {"low": num(eta - pi), "high": num(eta + pi)}, fmt="ci"))
        rows.append(row("Spread of the data around the model", num(sigma), fmt="sig4"))
        note = "The first interval says where the average sits; the second says where a single new reading is likely to fall, which is always wider."
    elif family == "logistic":
        p = 1 / (1 + math.exp(-eta))
        rows.append(row("Predicted chance", num(100 * p), fmt="pct", section="What the model says"))
        rows.append(row(f"{conf:g}% CI for the chance", {"low": num(100 / (1 + math.exp(-lo_eta))), "high": num(100 / (1 + math.exp(-hi_eta)))}, fmt="ci"))
        rows.append(row("Odds at these values", num(math.exp(eta)), fmt="sig4"))
        note = "The interval covers the chance for someone with these values, not the spread of individual yes and no answers."
    else:
        rows.append(row("Predicted count", num(math.exp(eta)), fmt="sig4", section="What the model says"))
        rows.append(row(f"{conf:g}% CI for the count", {"low": num(math.exp(lo_eta)), "high": num(math.exp(hi_eta))}, fmt="ci"))
        note = "This is the average count expected at these values; single counts vary around it."
    rows.append(row("Rows the model was fitted to", len(keep), fmt="int"))
    tabs.append({"title": "Your prediction", "columns": ["Value"], "rows": rows, "note": note})

    crows = []
    for i, nm in enumerate(names):
        z = float(beta[i] / se_b[i]) if se_b[i] > 0 else 0.0
        p = float(2 * stats.t.sf(abs(z), df)) if family == "linear" else float(2 * stats.norm.sf(abs(z)))
        crows.append(row_cells(nm, [num(beta[i]), num(se_b[i]), {"low": num(beta[i] - crit * se_b[i]), "high": num(beta[i] + crit * se_b[i])}, num(p)],
                               ["sig4", "sig4", "ci", "p"]))
    tabs.append({"title": "The model behind it", "columns": ["Estimate", "Standard error", f"{conf:g}% CI", "P value"], "rows": crows,
                 "note": f"Fitted to {len(keep)} rows as {FAMILIES[family]}. Change any value above and the prediction moves with it."})

    # What moves the answer: each column shifted on its own, everything else held where it is.
    def predicted(xv):
        e = float(xv @ beta)
        # Percent for a chance, so this table reads in the same units as the prediction above.
        return e if family == "linear" else (100 / (1 + math.exp(-e)) if family == "logistic" else math.exp(e))

    base = predicted(x0)
    mrows = []
    seen = set()
    for k, t in enumerate(terms):
        if t["kind"] == "number":
            sd = float(np.std(t["values"][keep], ddof=1)) if len(keep) > 1 else 0.0
            if sd <= 0:
                continue
            up = x0.copy()
            up[k + 1] += sd
            dn = x0.copy()
            dn[k + 1] -= sd
            mrows.append(row_cells(t["name"], [num(sd), num(predicted(dn) - base), num(predicted(up) - base)], ["sig4", "sig4", "sig4"]))
        else:
            if t["col"] in seen:
                continue
            seen.add(t["col"])
            group = [t2 for t2 in terms if t2["col"] == t["col"]]
            here = x0.copy()
            for t2 in group:
                here[terms.index(t2) + 1] = 0.0
            tried = [(t["base"], predicted(here))]
            for t2 in group:
                v2 = here.copy()
                v2[terms.index(t2) + 1] = 1.0
                tried.append((t2["level"], predicted(v2)))
            tried.sort(key=lambda a: a[1])
            low_name, low_val = tried[0]
            high_name, high_val = tried[-1]
            mrows.append(row_cells(t["name"].split(":")[0], [f"{low_name} \u2192 {high_name}", num(low_val - base), num(high_val - base)],
                                   ["text", "sig4", "sig4"]))
    tabs.append({"title": "What moves the answer", "columns": ["One step", "Lower", "Higher"], "rows": mrows,
                 "note": "For a number, one step is one standard deviation of that column. For a group, the row names the group with the lowest prediction and the one with the highest, and the two figures are how far each sits from your answer. Everything else stays where you set it."})

    # A printable table across the first number column, everything else held.
    first = next((k for k, t in enumerate(terms) if t["kind"] == "number"), None)
    if first is not None:
        vals = terms[first]["values"][keep]
        lo_v, hi_v = float(np.min(vals)), float(np.max(vals))
        grid = np.linspace(lo_v, hi_v, 9) if hi_v > lo_v else np.array([lo_v])
        trows = []
        for gv in grid:
            xv = x0.copy()
            xv[first + 1] = float(gv)
            e = float(xv @ beta)
            s = float(math.sqrt(max(xv @ cov @ xv, 0.0)))
            if family == "linear":
                cell, low, high = e, e - crit * s, e + crit * s
            elif family == "logistic":
                cell = 100 / (1 + math.exp(-e))
                low, high = 100 / (1 + math.exp(-(e - crit * s))), 100 / (1 + math.exp(-(e + crit * s)))
            else:
                cell, low, high = math.exp(e), math.exp(e - crit * s), math.exp(e + crit * s)
            trows.append(row_cells(f"{gv:g}", [num(cell), {"low": num(low), "high": num(high)}], ["sig4", "ci"]))
        tabs.append({"title": "A table to print", "columns": [terms[first]["name"], "Prediction", f"{conf:g}% CI"], "rows": trows,
                     "note": f"{terms[first]['name']} across the range in the data, with every other value held where you set it. Print or copy this sheet to take it with you."})

    values = {"predicted": num(base), "lowCI": num(lo_eta if family == "linear" else (100 / (1 + math.exp(-lo_eta)) if family == "logistic" else math.exp(lo_eta))), "highCI": num(hi_eta if family == "linear" else (100 / (1 + math.exp(-hi_eta)) if family == "logistic" else math.exp(hi_eta))), "family": family, "rows": len(keep)}
    return {"tabs": tabs, "values": values}
