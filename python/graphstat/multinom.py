"""0.33: multinomial logistic regression — an outcome with three or more choices that have no order.

Which of four phenotypes a cell shows, which treatment a patient chose, which species was found.
One set of coefficients is fitted for each outcome against a reference outcome, so every row of the
table reads as "compared with the reference choice, this makes that choice this many times as likely".
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, _index, design, levels_of, variables


def _ci(lo, hi):
    return {"low": num(lo), "high": num(hi)}


def run_multinom(data, params):
    """Multinomial (unordered) logistic regression."""
    from statsmodels.discrete.discrete_model import MNLogit

    vars_, n = variables(data)
    yi = _index(vars_, params.get("outcome"), 0)
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j != yi]
    idx = [j for j in idx if j is not None and j != yi]
    if not idx:
        raise ValueError("Choose at least one predictor.")
    level = float(params.get("ciLevel", 0.95))
    lev = sorted(levels_of(vars_[yi]), key=str)
    if len(lev) < 3:
        raise ValueError("This needs an outcome with at least three different values. With two, use logistic regression; with ordered categories, use ordinal regression.")
    ref = params.get("reference") if params.get("reference") in lev else lev[0]
    others = [L for L in lev if L != ref]

    X, names, ok, _terms = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    yc = _cells(vars_[yi])
    has_y = np.array([c is not None for c in yc])
    fit_rows = ok & has_y
    order = [ref] + others
    y = np.array([order.index(c) if c in order else -1 for c in yc])
    if fit_rows.sum() <= X.shape[1] * len(others) + len(lev):
        raise ValueError("There are too few rows with complete data for this many predictors and outcomes.")
    Xf = np.column_stack([np.ones(int(fit_rows.sum())), X[fit_rows]])
    try:
        res = MNLogit(y[fit_rows], Xf).fit(method="newton", disp=False, maxiter=200)
    except Exception as exc:  # noqa: BLE001 - shown to the user
        raise ValueError(f"The model could not be fitted: {exc}")
    B = np.asarray(res.params)  # (1 + predictors) x (levels - 1)
    SE = np.asarray(res.bse)
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    pct = f"{level * 100:g}%"
    term_names = ["Intercept"] + names

    tabs = []
    for c, L in enumerate(others):
        rows = [row(f"{L} compared with {ref}", section=True)]
        for j, nm in enumerate(term_names):
            b, se = float(B[j, c]), float(SE[j, c])
            zz = b / se if se > 0 else float("nan")
            p = float(2 * stats.norm.sf(abs(zz))) if np.isfinite(zz) else float("nan")
            cells = [num(b), num(se), _ci(b - z * se, b + z * se), num(p), p_summary(num(p))]
            fmts = ["sig4", "sig4", "ci", "p", "text"]
            if nm != "Intercept":
                cells += [num(math.exp(b)), _ci(math.exp(b - z * se), math.exp(b + z * se))]
                fmts += ["sig4", "ci"]
            else:
                cells += [None, None]
                fmts += ["sig4", "ci"]
            rows.append(row_cells(nm, cells, fmts))
        tabs.append({"title": f"{L} vs {ref}", "columns": ["", "Estimate", "Std. Error", f"{pct} CI", "P value", "Summary", "Odds ratio", f"{pct} CI of OR"], "rows": rows})

    # Does each predictor matter at all? One Wald test over its coefficients in every equation.
    k = len(others)
    cov = np.asarray(res.cov_params())
    overall = []
    for j, nm in enumerate(term_names):
        if nm == "Intercept":
            continue
        pick = [c * len(term_names) + j for c in range(k)]
        b = np.array([B[j, c] for c in range(k)])
        V = cov[np.ix_(pick, pick)]
        try:
            w = float(b @ np.linalg.solve(V, b))
            p = float(stats.chi2.sf(w, k))
        except np.linalg.LinAlgError:
            w, p = float("nan"), float("nan")
        overall.append(row_cells(nm, [num(w), k, num(p), p_summary(num(p))], ["sig4", "int", "p", "text"]))

    # How well does it do? Compared with guessing the commonest outcome.
    probs = np.asarray(res.predict(Xf))
    pred = probs.argmax(axis=1)
    truth = y[fit_rows]
    acc = float(np.mean(pred == truth))
    counts = np.array([np.sum(truth == i) for i in range(len(order))], float)
    base = float(counts.max() / counts.sum())
    ll0 = float(np.sum([cnt * math.log(cnt / counts.sum()) for cnt in counts if cnt]))
    lr = float(2 * (res.llf - ll0))
    df_lr = X.shape[1] * k
    p_lr = float(stats.chi2.sf(lr, df_lr)) if df_lr > 0 else float("nan")
    fit = [
        row("The model as a whole", section=True),
        row_cells("Rows used", [int(fit_rows.sum())], ["int"]),
        row_cells("Outcomes", [len(order)], ["int"]),
        row_cells(f"Likelihood ratio test (chi-square {lr:.4g}, df {df_lr})", [num(p_lr)], ["p"]),
        row_cells("McFadden pseudo R²", [num(1 - res.llf / ll0) if ll0 else None], ["sig4"]),
        row_cells("AIC", [num(float(res.aic))], ["sig4"]),
        row_cells("Right answers (on the rows it was fitted to)", [num(100 * acc)], ["sig4"]),
        row_cells("Always guessing the commonest outcome would give", [num(100 * base)], ["sig4"]),
        row("Each predictor, over every outcome", section=True),
    ]
    tabs.append({"title": "How good is it", "columns": ["", "Chi-square", "df", "P value", "Summary"], "rows": fit + overall})

    # Where the model puts each row, against where it really was.
    conf = [row_cells(order[i], [int(np.sum((truth == i) & (pred == j))) for j in range(len(order))], ["int"] * len(order)) for i in range(len(order))]
    conf.append(row("Read it across", "Each row is where the rows really were; each column is where the model put them.", fmt="text"))
    tabs.append({"title": "Predicted against actual", "columns": ["Really"] + [str(L) for L in order], "rows": conf})

    # Rows with a blank outcome get a prediction, which is the point of fitting it.
    blank = ok & ~has_y
    if blank.any():
        Xb = np.column_stack([np.ones(int(blank.sum())), X[blank]])
        pb = np.asarray(res.predict(Xb))
        where = np.where(blank)[0]
        rows_b = []
        for i, r in enumerate(where[:500]):
            best = int(pb[i].argmax())
            rows_b.append(row_cells(f"Row {r + 1}", [str(order[best]), num(100 * float(pb[i][best]))] + [num(100 * float(v)) for v in pb[i]],
                                    ["text", "sig4"] + ["sig4"] * len(order)))
        tabs.append({"title": "Rows with no outcome", "columns": ["Row", "Most likely", "Its chance (%)"] + [f"{L} (%)" for L in order], "rows": rows_b})

    return {"tabs": tabs, "values": {"levels": [str(L) for L in order], "reference": str(ref), "p": num(p_lr), "accuracy": num(100 * acc),
                                     "baseline": num(100 * base), "aic": num(float(res.aic)), "rows": int(fit_rows.sum())}}
