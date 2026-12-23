"""0.25 lab helpers, checked with invented data against hand calculations."""
import math

import numpy as np
import pytest
from scipy import stats

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from graphstat import run  # noqa: E402


def mv(cols):
    out = []
    for title, vals in cols.items():
        if any(isinstance(v, str) for v in vals):
            out.append({"title": title, "values": [None] * len(vals), "text": [None if v is None else str(v) for v in vals]})
        else:
            out.append({"title": title, "values": vals})
    return {"columns": out}


def test_blot_fold_change_per_blot():
    d = mv({
        "Sample": ["c1", "c2", "t1", "t2", "c3", "c4", "t3", "t4"],
        "Group": ["Control", "Control", "Treated", "Treated"] * 2,
        "Blot": ["1"] * 4 + ["2"] * 4,
        "Target": [100, 120, 220, 260, 50, 70, 130, 110],
        "Loading control": [1000, 1000, 1000, 1000, 500, 500, 500, 500],
    })
    r = run("blot", d, {})
    v = r["values"]
    # Blot 1 control ratios 0.10, 0.12 -> mean 0.11; blot 2 control 0.10, 0.14 -> 0.12.
    folds = [l["fold"] for l in v["lanes"]]
    assert folds[2] == pytest.approx(0.22 / 0.11)
    assert folds[6] == pytest.approx(0.26 / 0.12)
    tr = [l["fold"] for l in v["lanes"] if l["group"] == "Treated"]
    ct = [l["fold"] for l in v["lanes"] if l["group"] == "Control"]
    assert v["test"]["p"] == pytest.approx(stats.ttest_ind(tr, ct, equal_var=False).pvalue)
    assert len(v["table"]["columns"]) == 2


def test_blot_dunnett_three_groups():
    d = mv({
        "Group": ["Vehicle"] * 3 + ["Low"] * 3 + ["High"] * 3,
        "Target": [10, 11, 9, 14, 15, 13, 25, 27, 24],
        "Loading control": [5] * 9,
    })
    r = run("blot", d, {"control": "Vehicle"})
    pairs = r["values"]["test"]["pairs"]
    assert [p["b"] for p in pairs] == ["Low", "High"]
    assert pairs[1]["p"] < pairs[0]["p"]


def test_protein_linear_and_volume():
    # Invented BCA-style standards: reading = 0.05 + 0.001 * conc (µg/mL), blank 0.05.
    std = [0, 125, 250, 500, 1000, 1500, 2000]
    rows = {"Type": [], "Sample": [], "Concentration": [], "Reading": [], "Dilution": []}
    for c in std:
        rows["Type"].append("Standard"); rows["Sample"].append(None); rows["Concentration"].append(c)
        rows["Reading"].append(0.05 + 0.001 * c); rows["Dilution"].append(None)
    for _ in range(2):
        rows["Type"].append("Blank"); rows["Sample"].append(None); rows["Concentration"].append(None); rows["Reading"].append(0.05); rows["Dilution"].append(None)
    for rd in (0.85, 0.85):  # 800 µg/mL on the curve, diluted 1:2 -> 1600 µg/mL = 1.6 µg/µL
        rows["Type"].append("Sample"); rows["Sample"].append("Lysate A"); rows["Concentration"].append(None); rows["Reading"].append(rd); rows["Dilution"].append(2)
    r = run("protein", mv(rows), {"targetUg": 20, "laneVolume": 20})
    s = r["values"]["samples"][0]
    assert s["conc"] == pytest.approx(1600, rel=1e-6)
    assert s["volume"] == pytest.approx(20 / 1.6, rel=1e-6)
    assert s["buffer"] == pytest.approx(20 - 12.5, rel=1e-6)
