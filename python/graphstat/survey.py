"""Questionnaires: item analysis, McDonald's omega and the spread of answers across the scale."""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .mvmodels import variables


def _matrix(data, params):
    """The item columns as a complete matrix of numbers, with their names."""
    vars_, n = variables(data)
    cols = [v for v in vars_ if np.isfinite(v["num"]).sum() >= 3 and (v["text"] is None or not any(v["text"]))]
    pick = params.get("items")
    if isinstance(pick, list) and pick:
        want = {str(p) for p in pick}
        chosen = [v for v in cols if v["name"] in want]
        if len(chosen) >= 2:
            cols = chosen
    if len(cols) < 2:
        raise ValueError("Put each question in its own column, with the answers as numbers (one row per person).")
    M = np.array([v["num"] for v in cols]).T
    keep = np.isfinite(M).all(1)
    dropped = int((~keep).sum())
    X = M[keep]
    if X.shape[0] < 3:
        raise ValueError("At least three people who answered every question are needed.")
    return X, [v["name"] for v in cols], dropped


def _alpha(X):
    k = X.shape[1]
    tv = float(np.var(X.sum(1), ddof=1))
    if tv <= 0 or k < 2:
        return float("nan")
    return k / (k - 1) * (1 - float(np.sum(np.var(X, 0, ddof=1))) / tv)


def _one_factor(S, rounds=200):
    """Loadings of a single common factor, by iterated principal factor on the covariance matrix."""
    k = S.shape[0]
    d = np.sqrt(np.diag(S))
    d[d <= 0] = 1.0
    R = S / np.outer(d, d)
    h2 = np.array([max(0.01, min(0.99, 1 - 1 / max(1e-9, np.linalg.inv(R + 1e-9 * np.eye(k))[j, j]))) for j in range(k)]) \
        if np.linalg.det(R) > 1e-12 else np.full(k, 0.5)
    lam = np.full(k, 0.5)
    for _ in range(rounds):
        A = R.copy()
        np.fill_diagonal(A, h2)
        w, V = np.linalg.eigh(A)
        j = int(np.argmax(w))
        lam = V[:, j] * math.sqrt(max(w[j], 0.0))
        if lam.sum() < 0:
            lam = -lam
        new = np.clip(lam ** 2, 0.001, 0.999)
        if np.max(np.abs(new - h2)) < 1e-8:
            h2 = new
            break
        h2 = new
    return lam * d  # back onto the covariance scale


def _omega(X):
    S = np.cov(X, rowvar=False)
    lam = _one_factor(S)
    psi = np.clip(np.diag(S) - lam ** 2, 0.0, None)
    tot = float(lam.sum() ** 2 + psi.sum())
    om = float(lam.sum() ** 2 / tot) if tot > 0 else float("nan")
    hier = float(lam.sum() ** 2 / np.sum(S)) if np.sum(S) > 0 else float("nan")
    return om, hier, lam, psi


def _discrimination(X, j, tot, share=0.27):
    """How well one item separates the highest scorers from the lowest."""
    n = len(tot)
    m = max(2, int(round(n * share)))
    order = np.argsort(tot)
    low = X[order[:m], j]
    high = X[order[-m:], j]
    lo, hi = float(low.mean()), float(high.mean())
    rng = float(X[:, j].max() - X[:, j].min())
    d = (hi - lo) / rng if rng > 0 else float("nan")
    return lo, hi, d


def run_survey(data, params):
    X, names, dropped = _matrix(data, params)
    n, k = X.shape
    tot = X.sum(1)
    alpha = _alpha(X)
    om, hier, lam, psi = _omega(X)

    levels = sorted({float(v) for v in np.unique(X)})
    whole = all(abs(v - round(v)) < 1e-9 for v in levels)
    scale = levels if whole and len(levels) <= 11 else []

    items, spread, bars, rest_r = [], [], [], []
    for j, name in enumerate(names):
        rest = tot - X[:, j]
        r_it = float(np.corrcoef(X[:, j], rest)[0, 1]) if np.std(rest) > 0 and np.std(X[:, j]) > 0 else None
        a_del = _alpha(np.delete(X, j, 1)) if k > 2 else None
        lo, hi, disc = _discrimination(X, j, tot)
        rest_r.append(r_it if r_it is not None and math.isfinite(r_it) else -2.0)
        items.append(row_cells(name, [num(X[:, j].mean()), num(X[:, j].std(ddof=1)), num(r_it), num(a_del),
                                      num(lam[j]), num(lo), num(hi), num(disc)],
                               ["sig4", "sig4", "sig4", "sig4", "sig4", "sig4", "sig4", "sig4"]))
        if scale:
            counts = [int(np.sum(np.isclose(X[:, j], v))) for v in scale]
            pct = [100.0 * c / n for c in counts]
            spread.append(row_cells(name, [num(p) for p in pct] + [num(float(np.mean(X[:, j])))],
                                    ["sig3"] * len(pct) + ["sig4"]))
            bars.append({"label": name, "values": pct})

    worst = int(np.argmin(rest_r)) if rest_r else 0
    word = "" if not math.isfinite(alpha) else "unacceptable" if alpha < 0.5 else "poor" if alpha < 0.6 else "questionable" if alpha < 0.7 else "acceptable" if alpha < 0.8 else "good" if alpha < 0.9 else "excellent"

    summary = [
        row("How well the questions hang together", section=True),
        row("Cronbach's alpha", num(alpha), fmt="sig4"),
        row("McDonald's omega (total)", num(om), fmt="sig4"),
        row("Share of the total spread the common factor carries", num(hier * 100) if math.isfinite(hier) else None, fmt="sig3"),
        row("Internal consistency", word, fmt="text"),
        row("The scale", section=True),
        row("Questions", k, fmt="int"),
        row("People", n, fmt="int"),
        row("Rows skipped (a blank somewhere)", dropped, fmt="int"),
        row("Mean total score", num(float(tot.mean())), fmt="sig4"),
        row("SD of the total score", num(float(tot.std(ddof=1))), fmt="sig4"),
        row("Lowest and highest total", {"low": num(float(tot.min())), "high": num(float(tot.max()))}, fmt="ci"),
        row("Standard error of measurement", num(float(tot.std(ddof=1)) * math.sqrt(max(0.0, 1 - alpha))) if math.isfinite(alpha) else None, fmt="sig4"),
    ]
    if items:
        summary.append(row("Weakest question", names[worst], fmt="text"))

    tabs = [{"title": "How it holds together", "columns": ["", ""], "rows": summary},
            {"title": "Question by question",
             "columns": ["Question", "Mean", "SD", "Item-rest r", "Alpha without it", "Loading",
                         "Lowest third", "Highest third", "Discrimination"],
             "rows": items}]
    out = {"tabs": tabs,
           "values": {"alpha": num(alpha), "omega": num(om), "items": k, "people": n,
                      "mean": num(float(tot.mean())), "weakest": names[worst] if items else None}}
    if scale:
        tabs.append({"title": "Who answered what",
                     "columns": ["Question"] + [f"{v:g} (%)" for v in scale] + ["Mean"], "rows": spread,
                     "chart": {"kind": "likert", "levels": [f"{v:g}" for v in scale], "items": bars,
                               "label": str(params.get("scaleName") or "Answers (%)")}})
    return out
