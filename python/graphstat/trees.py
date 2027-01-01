"""0.27 prediction: a decision tree you can read, and a random forest built from many of them.

Everything here is written for this program on top of numpy: the split search, the tree, the
bagging, the out-of-bag error and the variable importance.
"""
import math

import numpy as np

from ._util import num, row, row_cells
from .mvmodels import variables


# ---------- reading the table ----------

def _columns(data, params):
    vars_, n = variables(data)
    by_name = {v["name"]: v for v in vars_}
    outcome = params.get("outcome") or (vars_[0]["name"] if vars_ else "")
    if outcome not in by_name:
        raise ValueError(f'Pick the column to predict. "{outcome}" is not a column of this table.')
    wanted = params.get("predictors") or [v["name"] for v in vars_ if v["name"] != outcome]
    preds = [by_name[w] for w in wanted if w in by_name and w != outcome]
    if not preds:
        raise ValueError("Pick at least one column to predict from.")
    return by_name[outcome], preds, n


def _as_text(v, i):
    t = v["text"][i] if v["text"] else None
    if t not in (None, ""):
        return str(t).strip()
    x = v["num"][i]
    return "" if np.isnan(x) else f"{x:g}"


def _is_text(v):
    """A column counts as categories when it holds words, or few whole numbers used as labels."""
    if v["text"] and any(t not in (None, "") for t in v["text"]):
        return True
    return False


def _design(outcome, preds, n, task):
    """Rows with an outcome, as a numeric matrix. Category columns become 0, 1, 2 … codes."""
    levels = {}
    cols = []
    names = []
    kinds = []
    for v in preds:
        if _is_text(v):
            vals = [_as_text(v, i) for i in range(n)]
            lv = sorted({x for x in vals if x != ""})
            levels[v["name"]] = lv
            idx = {x: k for k, x in enumerate(lv)}
            cols.append(np.array([idx.get(x, np.nan) if x != "" else np.nan for x in vals], float))
            kinds.append("cat")
        else:
            cols.append(np.asarray(v["num"], float))
            kinds.append("num")
        names.append(v["name"])
    X = np.column_stack(cols) if cols else np.zeros((n, 0))
    if task == "class":
        ytxt = [_as_text(outcome, i) for i in range(n)]
        classes = sorted({t for t in ytxt if t != ""})
        if len(classes) < 2:
            raise ValueError("The column to predict must hold at least two different groups.")
        if len(classes) > 20:
            raise ValueError("That column has more than 20 different values, so it looks like a measurement rather than a group.")
        code = {c: k for k, c in enumerate(classes)}
        y = np.array([code.get(t, -1) for t in ytxt], float)
        y[np.array([t == "" for t in ytxt])] = np.nan
    else:
        classes = []
        y = np.asarray(outcome["num"], float)
    known = ~np.isnan(y) & ~np.any(np.isnan(X), axis=1) if X.size else ~np.isnan(y)
    unknown = np.isnan(y) & (~np.any(np.isnan(X), axis=1) if X.size else np.ones(n, bool))
    return X, y, known, unknown, names, kinds, levels, classes


def _task_of(outcome, params):
    want = params.get("task", "auto")
    if want in ("class", "regress"):
        return want
    return "class" if _is_text(outcome) else "regress"


# ---------- one tree ----------

class Node:
    __slots__ = ("feature", "thr", "left", "right", "pred", "n", "impurity", "counts")

    def __init__(self):
        self.feature = -1
        self.thr = 0.0
        self.left = None
        self.right = None
        self.pred = 0.0
        self.n = 0
        self.impurity = 0.0
        self.counts = None


def _gini(counts):
    tot = counts.sum()
    if tot <= 0:
        return 0.0
    p = counts / tot
    return float(1.0 - np.sum(p * p))


def _best_split(X, y, rows, feats, task, k, min_leaf):
    """The split that lowers impurity most, searched over every value of every chosen column."""
    best = (0.0, -1, 0.0)  # gain, feature, threshold
    n = len(rows)
    if n < 2 * min_leaf:
        return best
    for f in feats:
        x = X[rows, f]
        order = np.argsort(x, kind="mergesort")
        xs = x[order]
        cut = np.nonzero(np.diff(xs) > 0)[0]  # last index of each run of equal values
        cut = cut[(cut + 1 >= min_leaf) & (n - cut - 1 >= min_leaf)]
        if not len(cut):
            continue
        if task == "class":
            ys = y[rows][order].astype(int)
            onehot = np.zeros((n, k))
            onehot[np.arange(n), ys] = 1.0
            cum = np.cumsum(onehot, axis=0)
            total = cum[-1]
            left = cum[cut]
            right = total - left
            nl = (cut + 1).astype(float)
            nr = n - nl
            gl = 1.0 - np.sum((left / nl[:, None]) ** 2, axis=1)
            gr = 1.0 - np.sum((right / nr[:, None]) ** 2, axis=1)
            parent = _gini(total)
            gain = parent - (nl * gl + nr * gr) / n
        else:
            ys = y[rows][order]
            cum = np.cumsum(ys)
            cum2 = np.cumsum(ys * ys)
            nl = (cut + 1).astype(float)
            nr = n - nl
            sl = cum[cut]
            sr = cum[-1] - sl
            ql = cum2[cut]
            qr = cum2[-1] - ql
            var_l = ql / nl - (sl / nl) ** 2
            var_r = qr / nr - (sr / nr) ** 2
            parent = float(np.var(ys))
            gain = parent - (nl * var_l + nr * var_r) / n
        j = int(np.argmax(gain))
        if gain[j] > best[0] + 1e-12:
            thr = (xs[cut[j]] + xs[cut[j] + 1]) / 2
            best = (float(gain[j]), int(f), float(thr))
    return best


def _grow(X, y, rows, task, k, depth, max_depth, min_leaf, min_gain, mtry, rng, importance):
    node = Node()
    node.n = len(rows)
    if task == "class":
        counts = np.bincount(y[rows].astype(int), minlength=k).astype(float)
        node.counts = counts
        node.pred = float(np.argmax(counts))
        node.impurity = _gini(counts)
    else:
        node.pred = float(np.mean(y[rows]))
        node.impurity = float(np.var(y[rows]))
    if depth >= max_depth or node.n < 2 * min_leaf or node.impurity <= 0:
        return node
    nf = X.shape[1]
    feats = np.arange(nf) if mtry >= nf else rng.choice(nf, size=mtry, replace=False)
    gain, f, thr = _best_split(X, y, rows, feats, task, k, min_leaf)
    if f < 0 or gain < min_gain:
        return node
    left = rows[X[rows, f] <= thr]
    right = rows[X[rows, f] > thr]
    if len(left) < min_leaf or len(right) < min_leaf:
        return node
    importance[f] += gain * node.n
    node.feature = f
    node.thr = thr
    node.left = _grow(X, y, left, task, k, depth + 1, max_depth, min_leaf, min_gain, mtry, rng, importance)
    node.right = _grow(X, y, right, task, k, depth + 1, max_depth, min_leaf, min_gain, mtry, rng, importance)
    return node


def _predict(node, X):
    out = np.empty(len(X))
    for i in range(len(X)):
        nd = node
        while nd.feature >= 0:
            nd = nd.left if X[i, nd.feature] <= nd.thr else nd.right
        out[i] = nd.pred
    return out


def _predict_probs(node, X, k):
    out = np.zeros((len(X), k))
    for i in range(len(X)):
        nd = node
        while nd.feature >= 0:
            nd = nd.left if X[i, nd.feature] <= nd.thr else nd.right
        out[i] = nd.counts / max(nd.counts.sum(), 1)
    return out


def _leaves(node):
    return 1 if node.feature < 0 else _leaves(node.left) + _leaves(node.right)


def _depth_of(node):
    return 0 if node.feature < 0 else 1 + max(_depth_of(node.left), _depth_of(node.right))


def _label(names, kinds, levels, f, thr, left):
    name = names[f]
    if kinds[f] == "cat":
        lv = levels.get(name, [])
        picked = [lv[i] for i in range(len(lv)) if (i <= thr) == left]
        if len(picked) == 1:
            return f"{name} is {picked[0]}"
        return f"{name} is {' or '.join(picked)}" if picked else name
    return f"{name} ≤ {thr:.4g}" if left else f"{name} > {thr:.4g}"


def _rules(node, names, kinds, levels, classes, task, depth=0, cond="every row", out=None):
    if out is None:
        out = []
    if node.feature < 0:
        value = classes[int(node.pred)] if task == "class" else f"{node.pred:.4g}"
        share = ""
        if task == "class" and node.counts is not None:
            share = f" ({node.counts.max():.0f} of {node.n})"
        out.append(row(f"{'    ' * depth}{cond} → {value}{share}", node.n, fmt="int", indent=depth))
        return out
    out.append(row(f"{'    ' * depth}{cond}", node.n, fmt="int", indent=depth))
    _rules(node.left, names, kinds, levels, classes, task, depth + 1, _label(names, kinds, levels, node.feature, node.thr, True), out)
    _rules(node.right, names, kinds, levels, classes, task, depth + 1, _label(names, kinds, levels, node.feature, node.thr, False), out)
    return out


def _tree_spec(node, names, kinds, levels, classes, task):
    """The tree as boxes and branches for the picture beside the results."""
    nodes = []

    def walk(nd, depth):
        idx = len(nodes)
        nodes.append({"depth": depth, "n": nd.n, "left": None, "right": None, "label": "", "value": ""})
        if nd.feature < 0:
            nodes[idx]["value"] = classes[int(nd.pred)] if task == "class" else f"{nd.pred:.4g}"
            if task == "class" and nd.counts is not None and nd.counts.sum() > 0:
                nodes[idx]["label"] = f"{100 * nd.counts.max() / nd.counts.sum():.0f}% of {nd.n}"
            else:
                nodes[idx]["label"] = f"n = {nd.n}"
            return idx
        nodes[idx]["label"] = _label(names, kinds, levels, nd.feature, nd.thr, True)
        nodes[idx]["left"] = walk(nd.left, depth + 1)
        nodes[idx]["right"] = walk(nd.right, depth + 1)
        return idx

    walk(node, 0)
    return {"kind": "tree", "nodes": nodes}


# ---------- scoring ----------

def _class_scores(y, pred, k, classes):
    hit = float(np.mean(y == pred)) if len(y) else float("nan")
    cm = np.zeros((k, k))
    for a, b in zip(y.astype(int), pred.astype(int)):
        cm[a, b] += 1
    rows_ = [row_cells("", [f"Predicted {c}" for c in classes] + ["Correct"], ["text"] * (k + 1))]
    for i, c in enumerate(classes):
        tot = cm[i].sum()
        rows_.append(row_cells(f"Really {c}", [int(v) for v in cm[i]] + [num(cm[i, i] / tot * 100 if tot else None)], ["int"] * k + ["sig4"]))
    return hit, rows_, cm


def _regress_scores(y, pred):
    ss = float(np.sum((y - pred) ** 2))
    tot = float(np.sum((y - np.mean(y)) ** 2))
    return {
        "r2": 1 - ss / tot if tot > 0 else float("nan"),
        "rmse": math.sqrt(ss / len(y)) if len(y) else float("nan"),
        "mae": float(np.mean(np.abs(y - pred))) if len(y) else float("nan"),
    }


def _folds(n, k, rng):
    idx = rng.permutation(n)
    return [idx[i::k] for i in range(k)]


# ---------- the two analyses ----------

def run_tree(data, params):
    """One decision tree: the rules it found, how well it does on data it has not seen, and
    which columns it used."""
    outcome, preds, n = _columns(data, params)
    task = _task_of(outcome, params)
    X, y, known, unknown, names, kinds, levels, classes = _design(outcome, preds, n, task)
    rows_known = np.nonzero(known)[0]
    if len(rows_known) < 8:
        raise ValueError("At least 8 complete rows are needed to grow a tree.")
    k = max(2, len(classes)) if task == "class" else 1
    max_depth = int(params.get("depth", 3))
    min_leaf = max(1, int(params.get("minLeaf", 5)))
    min_gain = float(params.get("minGain", 0.001))
    rng = np.random.default_rng(int(params.get("seed", 1)))
    importance = np.zeros(X.shape[1])
    root = _grow(X, y, rows_known, task, k, 0, max_depth, min_leaf, min_gain, X.shape[1], rng, importance)

    fitted = _predict(root, X[rows_known])
    yk = y[rows_known]
    tabs = []
    values = {"task": task, "leaves": _leaves(root), "depth": _depth_of(root)}
    rule_rows = _rules(root, names, kinds, levels, classes, task)
    tabs.append({"title": "The tree", "columns": ["Rule", "Rows"], "rows": rule_rows, "chart": _tree_spec(root, names, kinds, levels, classes, task)})

    # How well it does: on the rows it was grown from, and on rows held back (cross-validation).
    folds = max(0, int(params.get("folds", 5)))
    cv_pred = np.full(len(rows_known), np.nan)
    if folds >= 2 and len(rows_known) >= folds * 2:
        for hold in _folds(len(rows_known), folds, np.random.default_rng(int(params.get("seed", 1)) + 7)):
            keep = np.setdiff1d(np.arange(len(rows_known)), hold)
            sub = _grow(X, y, rows_known[keep], task, k, 0, max_depth, min_leaf, min_gain, X.shape[1], rng, np.zeros(X.shape[1]))
            cv_pred[hold] = _predict(sub, X[rows_known[hold]])
    srows = []
    if task == "class":
        hit, cm_rows, _ = _class_scores(yk, fitted, k, classes)
        srows.append(row("Correct on the rows it learned from", num(hit * 100), fmt="sig4"))
        if np.all(np.isfinite(cv_pred)):
            srows.append(row(f"Correct on rows held back ({folds}-fold cross-validation)", num(float(np.mean(yk == cv_pred)) * 100), fmt="sig4"))
            values["cvAccuracy"] = num(float(np.mean(yk == cv_pred)) * 100)
        base = float(np.max(np.bincount(yk.astype(int), minlength=k)) / len(yk))
        srows.append(row("Correct by always guessing the commonest group", num(base * 100), fmt="sig4"))
        srows.append(row("Groups", ", ".join(classes)))
        srows += [row("Where it is right and wrong", section=True)] + cm_rows
        values["accuracy"] = num(hit * 100)
    else:
        sc = _regress_scores(yk, fitted)
        srows.append(row("R² on the rows it learned from", num(sc["r2"]), fmt="sig4"))
        srows.append(row("Typical error (RMSE)", num(sc["rmse"]), fmt="sig4"))
        if np.all(np.isfinite(cv_pred)):
            cv = _regress_scores(yk, cv_pred)
            srows.append(row(f"R² on rows held back ({folds}-fold cross-validation)", num(cv["r2"]), fmt="sig4"))
            srows.append(row("Typical error on rows held back", num(cv["rmse"]), fmt="sig4"))
            values["cvR2"] = num(cv["r2"])
        values["r2"] = num(sc["r2"])
    srows.append(row("Leaves", _leaves(root), fmt="int"))
    srows.append(row("Depth", _depth_of(root), fmt="int"))
    srows.append(row("Rows used", len(rows_known), fmt="int"))
    tabs.append({"title": "How well it does", "columns": ["", "", "", "", ""], "rows": srows})

    imp = importance / max(importance.sum(), 1e-12) * 100
    order = np.argsort(-imp)
    irows = [row_cells(names[i], [num(imp[i])], ["sig4"]) for i in order if imp[i] > 0]
    if not irows:
        irows = [row("No column improved the split enough to be used.")]
    tabs.append({
        "title": "Which columns matter",
        "columns": ["Column", "Share of the improvement (%)"],
        "rows": irows,
        "chart": {"kind": "bars", "title": "Share of the improvement (%)", "bars": [{"label": names[i], "value": num(imp[i])} for i in order if imp[i] > 0]},
    })
    values["importance"] = [{"name": names[i], "share": num(imp[i])} for i in order]

    tabs.append(_predicted_tab(root, X, unknown, task, classes, k, outcome["name"], values))
    return {"tabs": tabs, "values": values}


def _predicted_tab(model, X, unknown, task, classes, k, outcome_name, values, forest=None):
    rows_ = []
    idx = np.nonzero(unknown)[0]
    preds = []
    if len(idx):
        if forest is not None:
            pr = _forest_predict(forest, X[idx], task, k)
        else:
            pr = _predict_probs(model, X[idx], k) if task == "class" else _predict(model, X[idx])
        for j, i in enumerate(idx):
            if task == "class":
                p = pr[j]
                best = int(np.argmax(p))
                rows_.append(row_cells(f"Row {i + 1}", [classes[best], num(float(p[best]) * 100)], ["text", "sig4"]))
                preds.append({"row": int(i) + 1, "value": classes[best], "chance": num(float(p[best]) * 100)})
            else:
                rows_.append(row_cells(f"Row {i + 1}", [num(float(pr[j])), ""], ["sig4", "text"]))
                preds.append({"row": int(i) + 1, "value": num(float(pr[j]))})
    if not rows_:
        rows_ = [row(f"Every row has a value for {outcome_name}. Leave that cell blank in a row and its prediction appears here.")]
    values["predictions"] = preds
    return {"title": "Rows with no value yet", "columns": ["", f"Predicted {outcome_name}", "How sure (%)"], "rows": rows_}


def _forest_predict(trees, X, task, k):
    if task == "class":
        out = np.zeros((len(X), k))
        for t in trees:
            out += _predict_probs(t, X, k)
        return out / max(len(trees), 1)
    out = np.zeros(len(X))
    for t in trees:
        out += _predict(t, X)
    return out / max(len(trees), 1)


def run_forest(data, params):
    """A random forest: many trees grown on bootstrap samples, each split choosing among a few
    columns at random. Rows left out of a tree score it, so no data has to be held back."""
    outcome, preds, n = _columns(data, params)
    task = _task_of(outcome, params)
    X, y, known, unknown, names, kinds, levels, classes = _design(outcome, preds, n, task)
    rows_known = np.nonzero(known)[0]
    if len(rows_known) < 10:
        raise ValueError("At least 10 complete rows are needed to grow a forest.")
    k = max(2, len(classes)) if task == "class" else 1
    ntree = min(500, max(10, int(params.get("trees", 200))))
    nf = X.shape[1]
    default_mtry = max(1, int(round(math.sqrt(nf)))) if task == "class" else max(1, nf // 3)
    mtry = int(params.get("mtry") or 0) or default_mtry
    mtry = min(nf, max(1, mtry))
    min_leaf = max(1, int(params.get("minLeaf", 1 if task == "class" else 5)))
    max_depth = int(params.get("depth", 20))
    rng = np.random.default_rng(int(params.get("seed", 1)))

    m = len(rows_known)
    trees = []
    oob_sum = np.zeros((m, k)) if task == "class" else np.zeros(m)
    oob_count = np.zeros(m)
    importance = np.zeros(nf)
    Xk = X[rows_known]
    yk = y[rows_known]
    for _ in range(ntree):
        pick = rng.integers(0, m, m)
        rows_b = rows_known[pick]
        imp = np.zeros(nf)
        t = _grow(X, y, rows_b, task, k, 0, max_depth, min_leaf, 0.0, mtry, rng, imp)
        trees.append(t)
        importance += imp
        out = np.setdiff1d(np.arange(m), np.unique(pick))
        if len(out):
            if task == "class":
                oob_sum[out] += _predict_probs(t, Xk[out], k)
            else:
                oob_sum[out] += _predict(t, Xk[out])
            oob_count[out] += 1
    scored = oob_count > 0
    tabs = []
    values = {"task": task, "trees": ntree, "mtry": mtry}
    srows = [row("Trees", ntree, fmt="int"), row("Columns tried at each split", mtry, fmt="int"), row("Rows used", m, fmt="int")]
    if task == "class":
        oob_pred = np.argmax(oob_sum[scored], axis=1).astype(float)
        hit = float(np.mean(yk[scored] == oob_pred))
        base = float(np.max(np.bincount(yk.astype(int), minlength=k)) / m)
        srows.append(row("Correct on rows each tree had not seen (out of bag)", num(hit * 100), fmt="sig4"))
        srows.append(row("Correct by always guessing the commonest group", num(base * 100), fmt="sig4"))
        _, cm_rows, _ = _class_scores(yk[scored], oob_pred, k, classes)
        srows += [row("Where it is right and wrong, out of bag", section=True)] + cm_rows
        values["oobAccuracy"] = num(hit * 100)
        values["baseline"] = num(base * 100)
    else:
        oob_pred = oob_sum[scored] / oob_count[scored]
        sc = _regress_scores(yk[scored], oob_pred)
        srows.append(row("R² on rows each tree had not seen (out of bag)", num(sc["r2"]), fmt="sig4"))
        srows.append(row("Typical error (RMSE), out of bag", num(sc["rmse"]), fmt="sig4"))
        srows.append(row("Average error, out of bag", num(sc["mae"]), fmt="sig4"))
        values["oobR2"] = num(sc["r2"])
    srows.append(row("Rows scored out of bag", int(scored.sum()), fmt="int"))
    tabs.append({"title": "How well it does", "columns": ["", "", "", "", ""], "rows": srows})

    imp = importance / max(importance.sum(), 1e-12) * 100
    order = np.argsort(-imp)
    tabs.append({
        "title": "Which columns matter",
        "columns": ["Column", "Share of the improvement (%)"],
        "rows": [row_cells(names[i], [num(imp[i])], ["sig4"]) for i in order],
        "chart": {"kind": "bars", "title": "Share of the improvement (%)", "bars": [{"label": names[i], "value": num(imp[i])} for i in order]},
    })
    values["importance"] = [{"name": names[i], "share": num(imp[i])} for i in order]

    tabs.append(_predicted_tab(None, X, unknown, task, classes, k, outcome["name"], values, forest=trees))
    how = [row("Model", "Random forest: every tree grown on a bootstrap sample of the rows, each split choosing among a few columns at random"),
           row("Scoring", "Each row is predicted by the trees that did not see it (out of bag), so nothing has to be held back"),
           row("Which columns matter", "The share of the total drop in impurity that each column brought")]
    tabs.append({"title": "How it was worked out", "columns": ["", ""], "rows": how})
    return {"tabs": tabs, "values": values}
