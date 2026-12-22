"""Graph stat's own way of laying out results (0.24).

Every analysis builds its rows; this pass then applies one house style to all of them:
- the estimate and its interval come first, the test after it;
- groups are called by their names, not "column A" and "column B";
- the star summary of a P value sits beside the P value instead of on its own row;
- questions such as "Significantly different?" become plain statements.
"""
import re

DROP = {"Table analyzed", "Table Analyzed", "vs."}

RENAME = {
    "How big is the difference?": "Size of the effect",
    "How big is the discrepancy?": "Size of the discrepancy",
    "How effective was the pairing?": "Effect of pairing",
    "Was the pairing significantly effective?": "Pairing helped (P < 0.05)",
    "Was the matching effective?": "Effect of matching",
    "Is there significant matching (P < 0.05)?": "Matching helped (P < 0.05)",
    "Is slope significantly non-zero?": "Slope differs from 0 (P < 0.05)",
    "One- or two-tailed P value?": "Sides of the test",
    "Exact or approximate P value?": "P value method",
    "Data analyzed": "Sample sizes",
    "Data summary": "Data used",
    "Best-fit values": "Estimates",
    "Goodness of fit": "How well it fits",
    "Goodness of Fit": "How well it fits",
    "Assume sphericity?": "Sphericity assumed",
    "Number of treatments (columns)": "Number of groups",
    "Number of rows (Row Factor)": "Levels of the row factor",
    "Number of columns (Column Factor)": "Levels of the column factor",
    "Number of subjects (rows)": "Subjects",
    "Number of subjects (Subject)": "Subjects",
    "Subjects (rows) analyzed": "Subjects used",
    "Rows analyzed": "Rows used",
    "Rows analyzed (#observations)": "Rows used",
    "Rows analyzed (# cases)": "Rows used",
    "Rows in table": "Rows in the table",
    "Rows skipped (missing values)": "Rows left out (blank values)",
    "Rows skipped (missing data)": "Rows left out (blank values)",
    "Rows skipped (a value missing)": "Rows left out (blank values)",
    "Rows skipped (a blank in some column)": "Rows left out (blank values)",
    "F test to compare variances": "Equal spread check (F test)",
    "t, df": "t (df)",
    "F (DFn, DFd)": "F (df1, df2)",
    "F, DFn, Dfd": "F (df1, df2)",
    "F, DFn, DFd": "F (df1, df2)",
    "DFn, DFd": "df1, df2",
    "Chi-square, df": "Chi-square (df)",
    "Sy.x": "Residual SD",
    "Number of values": "n",
    "Total number of values": "n, all groups",
    "Number of values (total)": "n, all groups",
    "Number of missing values": "Blank values",
    "Std. Error": "SE",
}

VALUE_RENAME = {"Two-tailed": "Two-sided", "One-tailed": "One-sided"}

_SIG = re.compile(r"^(Significantly different|Statistically significant|Significant) \(P < ([0-9.]+)\)\?$")
_ANY_Q = re.compile(r"^(.*) \(P < ([0-9.]+)\)\?$")
_EFFECT = {"Size of the effect", "Size of the discrepancy", "Effect size (standardized difference)"}


def _names(rows):
    """Group names from the old "Column B / vs. / Column A" header rows."""
    a = b = None
    for r in rows:
        if r.get("section"):
            continue
        cells = r.get("cells") or []
        if r.get("label") == "Column A" and cells and isinstance(cells[0], str):
            a = cells[0]
        if r.get("label") == "Column B" and cells and isinstance(cells[0], str):
            b = cells[0]
    return a, b


def _relabel(label, a, b):
    if label in RENAME:
        label = RENAME[label]
    m = _SIG.match(label)
    if m:
        return f"Significant at α = {m.group(2)}"
    m = _ANY_Q.match(label)
    if m:
        return f"{m.group(1)} at α = {m.group(2)}"
    if a and b:
        label = (label.replace("column A, B", f"{a}, {b}").replace("Column A, B", f"{a}, {b}")
                 .replace("(B - A)", f"({b} − {a})").replace("B - A", f"{b} − {a}")
                 .replace("column A", a).replace("column B", b).replace("Column A", a).replace("Column B", b))
    return label


def _tab(tab):
    rows = tab.get("rows") or []
    if not rows or not isinstance(rows, list):
        return tab
    a, b = _names(rows)
    out = []
    compared_done = False
    for r in rows:
        lab = r.get("label", "")
        if not r.get("section") and lab in DROP:
            continue
        if not r.get("section") and lab in ("Column A", "Column B"):
            if a and b and not compared_done:
                out.append({"label": "Compared", "cells": [f"{b} − {a}"], "fmt": "text"})
                compared_done = True
            continue
        if not r.get("section") and lab in ("P value summary", "P value summary (* = P < 0.05)"):
            cells = r.get("cells") or []
            star = cells[0] if cells and isinstance(cells[0], str) else None
            # Put the stars beside the P value they summarize.
            for prev in reversed(out):
                if prev.get("section"):
                    break
                if prev.get("fmt") == "p" or (prev.get("label", "").startswith("P value") and prev.get("fmt") in (None, "p")):
                    if star:
                        prev["stars"] = star
                    break
            continue
        r = dict(r)
        r["label"] = _relabel(lab, a, b)
        cells = r.get("cells")
        if cells and any(isinstance(c, str) and c in VALUE_RENAME for c in cells):
            r["cells"] = [VALUE_RENAME.get(c, c) if isinstance(c, str) else c for c in cells]
        out.append(r)
    out = _effect_first(out)
    tab = dict(tab)
    tab["rows"] = out
    if tab.get("columns"):
        tab["columns"] = [RENAME.get(c, c) if isinstance(c, str) else c for c in tab["columns"]]
    return tab


def _effect_first(rows):
    """Move the "Size of the effect" block to just after the opening rows, before the test."""
    starts = [i for i, r in enumerate(rows) if r.get("section")]
    if not starts:
        return rows
    blocks = []
    head = rows[: starts[0]]
    for k, s in enumerate(starts):
        e = starts[k + 1] if k + 1 < len(starts) else len(rows)
        blocks.append(rows[s:e])
    eff = [bl for bl in blocks if bl[0].get("label") in _EFFECT]
    if not eff or blocks[0][0].get("label") in _EFFECT:
        return rows
    rest = [bl for bl in blocks if bl[0].get("label") not in _EFFECT]
    out = list(head)
    for bl in eff + rest:
        out += bl
    return out


def house_style(result):
    if not isinstance(result, dict) or not isinstance(result.get("tabs"), list):
        return result
    result = dict(result)
    result["tabs"] = [_tab(t) if isinstance(t, dict) else t for t in result["tabs"]]
    return result
