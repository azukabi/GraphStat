"""Data-producing analyses: Transform, Transform concentrations (X), Normalize, Prune rows,
Remove baseline / column math and Transpose. Each returns its result table in values["table"],
which the app can turn into a new data table with a graph."""
import math

import numpy as np

from ._util import num, row_cells


# ---------- a common grid for every table kind ----------

def grid(data):
    """Return (kind, x, rowTitles, cols) where cols = [{title, reps: [[v or None per row], ...]}]."""
    kind = data.get("kind") or "column"
    cols = []
    for c in data.get("columns", []):
        if "reps" in c:
            reps = [list(r) for r in c["reps"]]
        elif "aligned" in c:
            reps = [list(c["aligned"])]
        elif "values" in c and c["values"]:
            reps = [list(c["values"])]
        else:
            raise ValueError("This analysis needs raw data (not mean with SD or SEM). Enter the replicate values.")
        cols.append({"title": c.get("title") or "", "reps": reps})
    nrows = max((len(r) for c in cols for r in c["reps"]), default=0)
    for c in cols:
        c["reps"] = [r + [None] * (nrows - len(r)) for r in c["reps"]]
    x = list(data.get("x") or [])[:nrows] if kind in ("xy", "survival") else None
    if x is not None:
        x += [None] * (nrows - len(x))
    titles = list(data.get("rowTitles") or [])[:nrows]
    titles += [None] * (nrows - len(titles))
    return ("column" if kind not in ("xy", "grouped") else kind), x, titles, cols, nrows


def out_table(kind, x, titles, cols, x_title=None, name=None):
    t = {"kind": kind, "rowTitles": titles, "columns": [{"title": c["title"], "reps": c["reps"]} for c in cols]}
    if kind == "xy":
        t["x"] = x
        t["xTitle"] = x_title or "X"
    if name:
        t["name"] = name
    return t


def _f(v):
    return None if v is None or (isinstance(v, float) and not math.isfinite(v)) else float(v)


def result_tabs(kind, x, titles, cols, title="Result", x_title="X"):
    """Show a result table as one results tab: X (or row title) then every replicate column."""
    head = [x_title if kind == "xy" else ""]
    fm = []
    for c in cols:
        nrep = len(c["reps"])
        for s in range(nrep):
            head.append(c["title"] if nrep == 1 else f"{c['title']} ({s + 1})")
            fm.append("sig4")
    rows = []
    n = len(titles)
    for i in range(n):
        lab = (f"{x[i]:g}" if x is not None and x[i] is not None else ("" if x is not None else (titles[i] or f"Row {i + 1}")))
        cells = [_f(c["reps"][s][i]) for c in cols for s in range(len(c["reps"]))]
        if x is None and all(v is None for v in cells) and not titles[i]:
            continue
        rows.append(row_cells(lab, cells, fm))
    return [{"title": title, "columns": head, "rows": rows}]


# ---------- Transform ----------

def _apply(fn, v, k):
    if v is None:
        return None
    try:
        if fn == "none":
            return v
        if fn == "mulK":
            return v * k
        if fn == "addK":
            return v + k
        if fn == "subK":
            return v - k
        if fn == "divK":
            return v / k
        if fn == "square":
            return v * v
        if fn == "powK":
            return v ** k
        if fn == "log10":
            return math.log10(v)
        if fn == "ln":
            return math.log(v)
        if fn == "log2":
            return math.log2(v)
        if fn == "pow10":
            return 10 ** v
        if fn == "exp":
            return math.exp(v)
        if fn == "recip":
            return 1 / v
        if fn == "sqrt":
            return math.sqrt(v)
        if fn == "logit":
            return math.log(v / (1 - v))
        if fn == "arcsin":
            return math.asin(math.sqrt(v))
        if fn == "abs":
            return abs(v)
        if fn == "kMinusY":
            return k - v
        if fn == "kDivY":
            return k / v
        if fn == "logK":
            return math.log(v) / math.log(k)
    except (ValueError, ZeroDivisionError, OverflowError):
        return None
    raise ValueError(f"Unknown transform: {fn}")


def run_transform(data, params):
    kind, x, titles, cols, n = grid(data)
    fy = params.get("y", "log10")
    ky = float(params.get("yK", 1))
    fx = params.get("x", "none")
    kx = float(params.get("xK", 1))
    whole = params.get("yFunction", "")  # zscore | rank | centre | fractionOfTotal | none
    for c in cols:
        c["reps"] = [[_f(_apply(fy, v, ky)) for v in r] for r in c["reps"]]
        if whole:
            for r in c["reps"]:
                vals = np.array([v for v in r if v is not None], float)
                if len(vals) == 0:
                    continue
                mu, sd, tot = vals.mean(), (vals.std(ddof=1) if len(vals) > 1 else float("nan")), vals.sum()
                from scipy.stats import rankdata
                ranks = iter(rankdata(vals))
                for i, v in enumerate(r):
                    if v is None:
                        continue
                    if whole == "zscore":
                        r[i] = _f((v - mu) / sd) if sd and math.isfinite(sd) else None
                    elif whole == "centre":
                        r[i] = v - mu
                    elif whole == "rank":
                        r[i] = float(next(ranks))
                    elif whole == "fractionOfTotal":
                        r[i] = v / tot if tot else None
    x_title = data.get("xTitle") or "X"
    if kind == "xy" and fx != "none":
        x = [_f(_apply(fx, v, kx)) for v in x]
        x_title = {"log10": "log(" + x_title + ")", "ln": "ln(" + x_title + ")"}.get(fx, x_title)
    if params.get("drop", False) and kind == "xy":
        keep = [i for i in range(n) if x[i] is not None]
        x = [x[i] for i in keep]
        titles = [titles[i] for i in keep]
        for c in cols:
            c["reps"] = [[r[i] for i in keep] for r in c["reps"]]
    table = out_table(kind, x, titles, cols, x_title)
    return {"tabs": result_tabs(kind, x, titles, cols, "Transformed data", x_title), "values": {"table": table}}


def run_transform_conc(data, params):
    """Transform concentrations (X): change units, replace a zero, then take the log."""
    kind, x, titles, cols, n = grid(data)
    if kind != "xy":
        raise ValueError("Transform concentrations needs an XY table: concentrations go in the X column.")
    scale = float(params.get("multiply", 1))
    zero = params.get("zero", "lowerDecades")  # lowerDecades | value | leave
    decades = float(params.get("decades", 2))
    zero_value = float(params.get("zeroValue", 1e-10))
    log = params.get("log", "log10")  # log10 | ln | none
    xs = [None if v is None else v * scale for v in x]
    pos = [v for v in xs if v is not None and v > 0]
    for i, v in enumerate(xs):
        if v is not None and v == 0:
            if zero == "lowerDecades" and pos:
                xs[i] = min(pos) / (10 ** decades)
            elif zero == "value":
                xs[i] = zero_value
    if log != "none":
        f = math.log10 if log == "log10" else math.log
        xs = [f(v) if v is not None and v > 0 else None for v in xs]
    x_title = data.get("xTitle") or "X"
    if log != "none":
        x_title = ("log" if log == "log10" else "ln") + "(" + x_title + ")"
    table = out_table(kind, xs, titles, cols, x_title)
    return {"tabs": result_tabs(kind, xs, titles, cols, "Transformed X", x_title), "values": {"table": table}}


# ---------- Normalize ----------

def run_normalize(data, params):
    kind, x, titles, cols, n = grid(data)
    zero = params.get("zero", "smallest")  # smallest | first | value
    hundred = params.get("hundred", "largest")  # largest | last | sum | mean | value
    z_val = float(params.get("zeroValue", 0))
    h_val = float(params.get("hundredValue", 100))
    as_frac = params.get("as", "percent") == "fraction"
    per_rep = params.get("perReplicate", False)
    k = 1.0 if as_frac else 100.0
    summary = []
    for c in cols:
        # by default, one 0% and one 100% for the data set, from the row means
        means = [np.nanmean([r[i] if r[i] is not None else np.nan for r in c["reps"]]) if any(r[i] is not None for r in c["reps"]) else None for i in range(n)]

        def anchors(vals):
            vv = [v for v in vals if v is not None]
            if not vv:
                return None, None
            z = min(vv) if zero == "smallest" else (vv[0] if zero == "first" else z_val)
            if hundred == "largest":
                h = max(vv)
            elif hundred == "last":
                h = vv[-1]
            elif hundred == "sum":
                z, h = (z_val if zero == "value" else 0.0), sum(vv)
            elif hundred == "mean":
                h = float(np.mean(vv))
            else:
                h = h_val
            return z, h

        if per_rep:
            new = []
            for r in c["reps"]:
                z, h = anchors(r)
                new.append([None if v is None or h == z else (v - z) / (h - z) * k for v in r])
                summary.append((c["title"], z, h))
            c["reps"] = new
        else:
            z, h = anchors(means)
            c["reps"] = [[None if v is None or h == z else (v - z) / (h - z) * k for v in r] for r in c["reps"]]
            summary.append((c["title"], z, h))
    rows = [row_cells(t, [num(z), num(h)], ["sig4", "sig4"]) for t, z, h in summary]
    tabs = result_tabs(kind, x, titles, cols, "Normalized data", data.get("xTitle") or "X")
    tabs.append({"title": "Anchors", "columns": ["", "0% (zero)", "100%" if not as_frac else "1.0"], "rows": rows})
    return {"tabs": tabs, "values": {"table": out_table(kind, x, titles, cols, data.get("xTitle"))}}


# ---------- Prune rows ----------

def run_prune(data, params):
    kind, x, titles, cols, n = grid(data)
    mode = params.get("mode", "average")  # average | keepEvery | range
    k = max(1, int(params.get("k", 2)))
    keep = list(range(n))
    if mode == "range":
        lo = params.get("xMin")
        hi = params.get("xMax")
        if kind != "xy":
            raise ValueError("Pruning by X range needs an XY table.")
        keep = [i for i in range(n) if x[i] is not None and (lo is None or x[i] >= float(lo)) and (hi is None or x[i] <= float(hi))]
    elif mode == "keepEvery":
        keep = list(range(0, n, k))
    if mode == "average":
        groups = [list(range(s, min(n, s + k))) for s in range(0, n, k)]

        def avg(vals):
            vv = [v for v in vals if v is not None]
            return float(np.mean(vv)) if vv else None

        nx = [avg([x[i] for i in g]) for g in groups] if x is not None else None
        nt = [titles[g[0]] for g in groups]
        for c in cols:
            c["reps"] = [[avg([r[i] for i in g]) for g in groups] for r in c["reps"]]
        x, titles = nx, nt
    else:
        x = [x[i] for i in keep] if x is not None else None
        titles = [titles[i] for i in keep]
        for c in cols:
            c["reps"] = [[r[i] for i in keep] for r in c["reps"]]
    tabs = result_tabs(kind, x, titles, cols, "Pruned data", data.get("xTitle") or "X")
    return {"tabs": tabs, "values": {"table": out_table(kind, x, titles, cols, data.get("xTitle"))}}


# ---------- Remove baseline and column math ----------

def _op(a, b, how):
    if a is None or b is None:
        return None
    if how == "difference":
        return a - b
    if how == "ratio":
        return a / b if b else None
    if how == "percentDiff":
        return (a - b) / b * 100 if b else None
    if how == "percent":
        return a / b * 100 if b else None
    if how == "sum":
        return a + b
    raise ValueError(f"Unknown operation: {how}")


def run_baseline(data, params):
    kind, x, titles, cols, n = grid(data)
    base = params.get("baseline", "lastColumn")  # firstColumn | lastColumn | firstRow | lastRow | value
    how = params.get("operation", "difference")
    value = float(params.get("value", 0))
    if not cols:
        raise ValueError("Choose the data sets to use.")
    out = []
    if base in ("firstColumn", "lastColumn"):
        if len(cols) < 2:
            raise ValueError("Removing a baseline column needs at least two data sets.")
        b = cols[0] if base == "firstColumn" else cols[-1]
        others = cols[1:] if base == "firstColumn" else cols[:-1]
        pair = params.get("pairReplicates", False)
        bmean = [(lambda vv: float(np.mean(vv)) if vv else None)([r[i] for r in b["reps"] if r[i] is not None]) for i in range(n)]
        for c in others:
            reps = []
            for s, r in enumerate(c["reps"]):
                br = b["reps"][s] if pair and s < len(b["reps"]) else None
                reps.append([_f(_op(r[i], (br[i] if br is not None else bmean[i]), how)) for i in range(n)])
            out.append({"title": c["title"], "reps": reps})
    else:
        for c in cols:
            reps = []
            for r in c["reps"]:
                vv = [(i, v) for i, v in enumerate(r) if v is not None]
                if base == "value":
                    bv = value
                elif not vv:
                    bv = None
                else:
                    bv = vv[0][1] if base == "firstRow" else vv[-1][1]
                reps.append([_f(_op(v, bv, how)) for v in r])
            out.append({"title": c["title"], "reps": reps})
    tabs = result_tabs(kind, x, titles, out, "Baseline removed", data.get("xTitle") or "X")
    return {"tabs": tabs, "values": {"table": out_table(kind, x, titles, out, data.get("xTitle"))}}


# ---------- Transpose ----------

def run_transpose(data, params):
    """Each row becomes a data set and each data set (or replicate) becomes a row."""
    kind, x, titles, cols, n = grid(data)
    flat = []
    for c in cols:
        nrep = len(c["reps"])
        for s, r in enumerate(c["reps"]):
            flat.append((c["title"] if nrep == 1 else f"{c['title']} ({s + 1})", r))
    new_cols = []
    for i in range(n):
        if x is not None and x[i] is None and all(r[i] is None for _, r in flat):
            continue
        name = (f"{x[i]:g}" if x is not None and x[i] is not None else (titles[i] or f"Row {i + 1}"))
        new_cols.append({"title": name, "reps": [[r[i] for _, r in flat]]})
    new_titles = [t for t, _ in flat]
    out_kind = params.get("output", "grouped" if kind != "column" else "column")
    if out_kind == "xy":
        xs = list(range(1, len(flat) + 1))
        tabs = result_tabs("xy", xs, new_titles, new_cols, "Transposed", "Row")
        table = out_table("xy", xs, new_titles, new_cols, "Row")
    else:
        tabs = result_tabs("grouped", None, new_titles, new_cols, "Transposed")
        table = out_table(out_kind, None, new_titles, new_cols)
    return {"tabs": tabs, "values": {"table": table}}
