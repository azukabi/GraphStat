import math

import numpy as np


def clean(values):
    """Drop blanks (None) and NaN; return a float numpy array."""
    return np.array([float(v) for v in values if v is not None and not (isinstance(v, float) and math.isnan(v))], dtype=float)


def num(x):
    """Convert numpy scalars to plain floats; NaN/inf become None so JSON stays valid."""
    if x is None:
        return None
    x = float(x)
    return x if math.isfinite(x) else None


def percentile(sorted_vals, p):
    """Percentile by the (n+1)p rule, the definition most statistics programs use for quartiles."""
    n = len(sorted_vals)
    if n == 0:
        return None
    if n == 1:
        return float(sorted_vals[0])
    pos = (n + 1) * p / 100.0
    if pos <= 1:
        return float(sorted_vals[0])
    if pos >= n:
        return float(sorted_vals[-1])
    lo = int(math.floor(pos))
    frac = pos - lo
    return float(sorted_vals[lo - 1] + frac * (sorted_vals[lo] - sorted_vals[lo - 1]))


def p_summary(p):
    if p is None:
        return ""
    if p < 0.0001:
        return "****"
    if p < 0.001:
        return "***"
    if p < 0.01:
        return "**"
    if p < 0.05:
        return "*"
    return "ns"


def row(label, *cells, fmt=None, indent=0, section=False):
    r = {"label": label, "cells": list(cells)}
    if fmt:
        r["fmt"] = fmt
    if indent:
        r["indent"] = indent
    if section:
        r["section"] = True
    return r


def row_cells(label, cells, fmts):
    """A row of a multi-column table, with a format for each cell."""
    return {"label": label, "cells": list(cells), "fmts": list(fmts)}


def yes_no(flag):
    return "Yes" if flag else "No"


def midranks(values):
    """Ranks with ties given their average rank (1-based)."""
    from scipy.stats import rankdata
    return rankdata(values, method="average")


def tie_sum(values):
    """Sum of (t^3 - t) over groups of tied values."""
    _, counts = np.unique(np.asarray(values, dtype=float), return_counts=True)
    return float(np.sum(counts.astype(float) ** 3 - counts))


def columns_raw(data, need=1, label="data set"):
    """Raw values of each column, blanks dropped. Errors if a column is too short."""
    cols = data["columns"]
    out = []
    for c in cols:
        if c.get("summary"):
            raise ValueError("This analysis needs raw values, not mean/SD/N.")
        x = clean(c["values"])
        if len(x) < need:
            raise ValueError(f'"{c["title"]}" needs at least {need} value{"s" if need > 1 else ""}.')
        out.append(x)
    return out


def matched_rows(data):
    """Rows where every chosen column has a value (for paired and repeated measures tests).

    Uses each column's `aligned` list (one entry per table row, None for blank or excluded).
    Returns (matrix n_rows x k, row_labels, number_of_rows_dropped).
    """
    cols = data["columns"]
    aligned = [c.get("aligned") for c in cols]
    if any(a is None for a in aligned):
        raise ValueError("This analysis needs matched rows of raw values.")
    n = max(len(a) for a in aligned) if aligned else 0
    titles = data.get("rowTitles") or []
    mat, labels, dropped = [], [], 0
    for r in range(n):
        vals = [a[r] if r < len(a) else None for a in aligned]
        if all(v is None for v in vals):
            continue
        if any(v is None or (isinstance(v, float) and math.isnan(v)) for v in vals):
            dropped += 1
            continue
        mat.append([float(v) for v in vals])
        labels.append(titles[r] if r < len(titles) and titles[r] else str(r + 1))
    return np.array(mat, dtype=float).reshape(-1, len(cols)), labels, dropped


def letters(n):
    """Column letters A, B, ..., Z, AA, AB ... used to name data sets."""
    s = ""
    n += 1
    while n:
        n, rem = divmod(n - 1, 26)
        s = chr(65 + rem) + s
    return s
