"""0.29: checking a model on data it has not seen.

Fitting a model to a table and reading its accuracy off the same table flatters it: the model has
already seen the answers. This splits the rows into folds, fits on all but one fold and predicts
the one left out, and does that until every row has been predicted by a model that never saw it.
Then it says how good those predictions are: a confusion matrix and a ROC curve for a yes-or-no
outcome, how close the predicted chances are to what actually happened, and the errors for a
measured outcome. Rows whose outcome is blank get a prediction from a model fitted on the rest.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .causal import _fit_logit
from .trees import _columns, _design, _folds, _grow, _predict, _predict_probs, _task_of


def _dummies(X, kinds, levels, names):
    """Category columns, coded 0, 1, 2 … by the tree code, become one column per level but the
    first, which is what a regression needs."""
    cols = []
    out_names = []
    for j, kind in enumerate(kinds):
        if kind == "cat":
            lv = levels.get(names[j], [])
            for k in range(1, max(1, len(lv))):
                cols.append((X[:, j] == k).astype(float))
                out_names.append(f"{names[j]} = {lv[k]}")
        else:
            cols.append(X[:, j])
            out_names.append(names[j])
    return (np.column_stack(cols) if cols else np.zeros((len(X), 0))), out_names


class _Linear:
    kind = "linear"

    def fit(self, X, y):
        Xd = np.column_stack([np.ones(len(X)), X])
        self.b, *_ = np.linalg.lstsq(Xd, y, rcond=None)
        return self

    def predict(self, X):
        return np.column_stack([np.ones(len(X)), X]) @ self.b


class _Logistic:
    kind = "logistic"

    def fit(self, X, y):
        self.b, _ = _fit_logit(X, y)
        return self

    def predict(self, X):
        eta = np.column_stack([np.ones(len(X)), X]) @ self.b
        return 1 / (1 + np.exp(-np.clip(eta, -30, 30)))


class _Forest:
    """One tree, or a forest of them, from the code the prediction analyses already use."""

    def __init__(self, task, k, trees, depth, min_leaf, seed):
        self.task = task
        self.k = k
        self.trees = trees
        self.depth = depth
        self.min_leaf = min_leaf
        self.seed = seed
        self.kind = "forest" if trees > 1 else "tree"

    def fit(self, X, y):
        rng = np.random.default_rng(self.seed)
        n, nf = X.shape
        self.roots = []
        mtry = max(1, int(round(math.sqrt(nf)))) if self.trees > 1 else nf
        for _ in range(self.trees):
            rows = rng.integers(0, n, n) if self.trees > 1 else np.arange(n)
            imp = np.zeros(nf)
            self.roots.append(_grow(X, y, rows, self.task, self.k, 0, self.depth, self.min_leaf, 0.0, mtry, rng, imp))
        return self

    def predict(self, X):
        if self.task == "class":
            probs = np.mean([_predict_probs(r, X, self.k) for r in self.roots], axis=0)
            return probs[:, 1] if self.k == 2 else probs
        return np.mean([_predict(r, X) for r in self.roots], axis=0)


def _make(model, task, k, params):
    if model in ("tree", "forest"):
        return _Forest(task, k, int(params.get("trees", 200)) if model == "forest" else 1,
                       int(params.get("depth", 4 if model == "tree" else 8)),
                       max(1, int(params.get("minLeaf", 5))), int(params.get("seed", 1)))
    return _Logistic() if task == "class" else _Linear()


def _roc(y, p):
    """The curve, and the area under it, which is also the chance that a yes scores above a no."""
    order = np.argsort(-p)
    ys = y[order]
    pos = float(ys.sum())
    neg = float(len(ys) - pos)
    if pos == 0 or neg == 0:
        return [0.0, 1.0], [0.0, 1.0], float("nan")
    tpr = np.cumsum(ys) / pos
    fpr = np.cumsum(1 - ys) / neg
    tpr = np.concatenate([[0.0], tpr])
    fpr = np.concatenate([[0.0], fpr])
    auc = float(np.trapezoid(tpr, fpr)) if hasattr(np, "trapezoid") else float(np.trapz(tpr, fpr))
    return fpr.tolist(), tpr.tolist(), auc


def _bins(y, p, nbins):
    """Rows grouped by the chance they were given, to see whether those chances came true."""
    qs = np.quantile(p, np.linspace(0, 1, nbins + 1))
    qs[0] -= 1e-9
    out = []
    for i in range(nbins):
        sel = (p > qs[i]) & (p <= qs[i + 1])
        if sel.sum() < 1:
            continue
        out.append({"n": int(sel.sum()), "mean_p": float(p[sel].mean()), "seen": float(y[sel].mean())})
    return out


def run_modelcheck(data, params):
    """Cross-validate a model and say plainly how well it does."""
    outcome, preds, n = _columns(data, params)
    task = _task_of(outcome, params)
    X0, y, known, unknown, names, kinds, levels, classes = _design(outcome, preds, n, task)
    model = str(params.get("model") or "auto")
    if model in ("auto", "linear", "logistic"):
        X, used_names = _dummies(X0, kinds, levels, names)
        model = "logistic" if task == "class" else "linear"
    else:
        X, used_names = X0, list(names)
    rows_known = np.nonzero(known)[0]
    if len(rows_known) < 10:
        raise ValueError("At least ten complete rows are needed to check a model.")
    if task == "class" and len(classes) > 2 and model == "logistic":
        raise ValueError("Logistic regression here handles two groups; use a tree or a forest for more.")
    k = max(2, len(classes)) if task == "class" else 1
    folds = max(2, min(int(params.get("folds", 5)), len(rows_known) // 2))
    repeats = max(1, min(int(params.get("repeats", 1)), 20))
    rng = np.random.default_rng(int(params.get("seed", 1)))
    Xk, yk = X[rows_known], y[rows_known]

    preds_cv = np.zeros((repeats, len(rows_known)))
    for rep in range(repeats):
        for fold in _folds(len(rows_known), folds, rng):
            mask = np.ones(len(rows_known), bool)
            mask[fold] = False
            if task == "class" and len(np.unique(yk[mask])) < 2:
                preds_cv[rep, fold] = float(np.mean(yk[mask]))
                continue
            m = _make(model, task, k, params).fit(Xk[mask], yk[mask])
            out = m.predict(Xk[fold])
            preds_cv[rep, fold] = out if out.ndim == 1 else np.argmax(out, axis=1)
    pred = preds_cv.mean(axis=0)

    tabs = []
    values = {"task": task, "model": model, "folds": folds, "repeats": repeats, "rows": len(rows_known)}
    if task == "class" and k == 2:
        pos_label = classes[1]
        ybin = (yk == 1).astype(float)
        cut = float(params.get("cutoff", 0.5))
        yes = pred >= cut
        tp = float(np.sum(yes & (ybin == 1)))
        fp = float(np.sum(yes & (ybin == 0)))
        fn = float(np.sum(~yes & (ybin == 1)))
        tn = float(np.sum(~yes & (ybin == 0)))
        acc = (tp + tn) / len(ybin)
        sens = tp / (tp + fn) if tp + fn else float("nan")
        spec = tn / (tn + fp) if tn + fp else float("nan")
        prec = tp / (tp + fp) if tp + fp else float("nan")
        fpr, tpr, auc = _roc(ybin, pred)
        brier = float(np.mean((pred - ybin) ** 2))
        base = float(np.mean(ybin))
        skill = 1 - brier / (base * (1 - base)) if 0 < base < 1 else float("nan")
        rows = [
            row("What is being predicted", f"{outcome['name']} = {pos_label}", section="On rows the model had not seen"),
            row("Model", {"logistic": "Logistic regression", "tree": "One decision tree", "forest": "A forest of trees"}.get(model, model)),
            row(f"Folds (repeated {repeats} time{'s' if repeats > 1 else ''})", num(folds), fmt="int"),
            row("Correct (%)", num(acc * 100), fmt="dec1"),
            row("Caught: of those that were yes (%)", num(sens * 100), fmt="dec1"),
            row("Of those that were no, called no (%)", num(spec * 100), fmt="dec1"),
            row("When it says yes, it is right (%)", num(prec * 100), fmt="dec1"),
            row("Area under the ROC curve", num(auc), fmt="dec3"),
            row("Brier score (lower is better)", num(brier), fmt="dec4"),
            row("Better than always guessing the base rate by", num(skill * 100), fmt="dec1"),
            row("Reading", "These numbers come from predictions made on rows the model had never seen, so they are what to expect on new data."),
        ]
        chart = {"kind": "curves", "xLabel": "1 - specificity", "yLabel": "Sensitivity",
                 "xRange": [num(0), num(1)], "yRange": [num(0), num(1)],
                 "curves": [{"title": "Cross-validated", "x": [num(v) for v in fpr], "y": [num(v) for v in tpr]},
                            {"title": "No better than chance", "x": [num(0), num(1)], "y": [num(0), num(1)]}]}
        tabs.append({"title": "How well it does", "columns": ["", "", "", ""], "rows": rows, "chart": chart})
        cm = [
            row_cells(f"Model says {pos_label}", [num(tp), num(fp)], ["int", "int"]),
            row_cells("Model says the other", [num(fn), num(tn)], ["int", "int"]),
            row("Reading", f"Columns are what happened, rows are what the model said. {int(tp + tn)} of {len(ybin)} rows agree."),
        ]
        tabs.append({"title": "Confusion matrix", "columns": ["", f"Was {pos_label}", "Was not"], "rows": cm})
        bins = _bins(ybin, pred, int(params.get("bins", 10)))
        crows = [row_cells(f"{b['mean_p'] * 100:.0f}%", [num(b["n"]), num(b["mean_p"] * 100), num(b["seen"] * 100)], ["int", "dec1", "dec1"]) for b in bins]
        cal = {"kind": "curves", "xLabel": "Chance the model gave (%)", "yLabel": "How often it happened (%)",
               "curves": [{"title": "Seen", "x": [num(b["mean_p"] * 100) for b in bins], "y": [num(b["seen"] * 100) for b in bins]},
                          {"title": "Perfectly calibrated", "x": [num(0), num(100)], "y": [num(0), num(100)]}]}
        tabs.append({"title": "Are the chances honest?", "columns": ["Group", "Rows", "Chance given (%)", "Happened (%)"], "rows": crows, "chart": cal})
        values.update({"accuracy": num(acc * 100), "sensitivity": num(sens * 100), "specificity": num(spec * 100),
                       "auc": num(auc), "brier": num(brier), "positive": pos_label})
    elif task == "class":
        hits = float(np.sum(np.round(pred) == yk))
        rows = [row("Correct (%)", num(hits / len(yk) * 100), fmt="dec1", section="On rows the model had not seen"),
                row("Groups", num(len(classes)), fmt="int"),
                row("Model", "One decision tree" if model == "tree" else "A forest of trees")]
        counts = np.zeros((len(classes), len(classes)))
        for actual, p in zip(yk.astype(int), np.round(pred).astype(int)):
            if 0 <= p < len(classes):
                counts[p, actual] += 1
        tabs.append({"title": "How well it does", "columns": ["", "", "", ""], "rows": rows})
        tabs.append({"title": "Confusion matrix", "columns": [""] + [f"Was {c}" for c in classes],
                     "rows": [row_cells(f"Model says {c}", [num(v) for v in counts[i]], ["int"] * len(classes)) for i, c in enumerate(classes)]})
        values.update({"accuracy": num(hits / len(yk) * 100), "classes": len(classes)})
    else:
        resid = yk - pred
        sse = float(resid @ resid)
        sst = float(np.sum((yk - yk.mean()) ** 2))
        r2 = 1 - sse / sst if sst else float("nan")
        rmse = math.sqrt(sse / len(yk))
        mae = float(np.mean(np.abs(resid)))
        rows = [
            row("Model", {"linear": "Linear regression", "tree": "One decision tree", "forest": "A forest of trees"}.get(model, model), section="On rows the model had not seen"),
            row(f"Folds (repeated {repeats} time{'s' if repeats > 1 else ''})", num(folds), fmt="int"),
            row("R squared on held-out rows", num(r2), fmt="dec3"),
            row("Typical miss (RMSE)", num(rmse), fmt="sig4"),
            row("Average miss (MAE)", num(mae), fmt="sig4"),
            row("Reading", "A held-out R squared well below the one from fitting the same rows means the model was partly learning the noise."),
        ]
        lo, hi = float(min(yk.min(), pred.min())), float(max(yk.max(), pred.max()))
        chart = {"kind": "curves", "xLabel": "Predicted", "yLabel": outcome["name"],
                 "points": [{"title": "Rows", "x": [num(v) for v in pred.tolist()], "y": [num(v) for v in yk.tolist()]}],
                 "curves": [{"title": "Perfect", "x": [num(lo), num(hi)], "y": [num(lo), num(hi)]}]}
        tabs.append({"title": "How well it does", "columns": ["", "", "", ""], "rows": rows, "chart": chart})
        values.update({"r2": num(r2), "rmse": num(rmse), "mae": num(mae)})

    # Rows with a blank outcome: fitted on everything that has one.
    rows_unknown = np.nonzero(unknown)[0]
    if len(rows_unknown):
        m = _make(model, task, k, params).fit(Xk, yk)
        out = m.predict(X[rows_unknown])
        if task == "class" and k == 2:
            table_rows = [[int(r + 1), float(p), classes[1] if p >= float(params.get("cutoff", 0.5)) else classes[0]] for r, p in zip(rows_unknown, out)]
            cols = ["Row", f"Chance of {classes[1]}", "Called"]
            prows = [row_cells(str(int(r + 1)), [num(float(p)), classes[1] if p >= 0.5 else classes[0]], ["dec3", None]) for r, p in zip(rows_unknown, out)]
        elif task == "class":
            codes = np.argmax(out, axis=1) if out.ndim > 1 else np.round(out).astype(int)
            table_rows = [[int(r + 1), classes[int(c)] if 0 <= int(c) < len(classes) else "?"] for r, c in zip(rows_unknown, codes)]
            cols = ["Row", "Called"]
            prows = [row_cells(str(int(r + 1)), [classes[int(c)] if 0 <= int(c) < len(classes) else "?"], [None]) for r, c in zip(rows_unknown, codes)]
        else:
            table_rows = [[int(r + 1), float(p)] for r, p in zip(rows_unknown, out)]
            cols = ["Row", "Predicted"]
            prows = [row_cells(str(int(r + 1)), [num(float(p))], ["sig4"]) for r, p in zip(rows_unknown, out)]
        tabs.append({"title": "Rows with no answer yet", "columns": cols, "rows": prows})
        values["table"] = {"columns": cols, "rows": table_rows}
        values["predicted"] = len(rows_unknown)
    return {"tabs": tabs, "values": values}
