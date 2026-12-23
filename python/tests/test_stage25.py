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


def _logistic(x, b, t, lic, h):
    return b + (t - b) / (1 + 10 ** ((x - lic) * h))


def test_viability_ic50_recovers_truth():
    rng = np.random.default_rng(1)
    rows = {"Type": [], "Compound": [], "Concentration": [], "Reading": []}
    for _ in range(3):
        rows["Type"].append("Blank"); rows["Compound"].append(None); rows["Concentration"].append(None); rows["Reading"].append(0.1)
        rows["Type"].append("Control"); rows["Compound"].append(None); rows["Concentration"].append(None); rows["Reading"].append(1.1)
    for name, lic in (("Drug A", 0.0), ("Drug B", 1.0)):
        for d in (0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100):
            for _ in range(3):
                pct = _logistic(math.log10(d), 0, 100, lic, 1.0) + rng.normal(0, 1.5)
                rows["Type"].append("Sample"); rows["Compound"].append(name); rows["Concentration"].append(d); rows["Reading"].append(0.1 + pct / 100)
    r = run("viability", mv(rows), {})
    ic = r["values"]["ic50"]
    assert ic["Drug A"] == pytest.approx(1.0, rel=0.15)
    assert ic["Drug B"] == pytest.approx(10.0, rel=0.15)
    assert r["values"]["test"]["p"] < 0.001
    assert r["values"]["table"]["kind"] == "xy"


def test_kinetics_competitive_wins():
    rng = np.random.default_rng(3)
    S, V, I = [], [], []
    for i_ in (0, 5, 15):
        for s in (0.5, 1, 2, 4, 8, 16, 32):
            v = 100 * s / (4 * (1 + i_ / 5) + s)
            S.append(s); I.append(i_); V.append(v * (1 + rng.normal(0, 0.02)))
    r = run("kinetics", mv({"Substrate": S, "Rate": V, "Inhibitor": I}), {})
    assert r["values"]["best"] in ("competitive", "mixed")
    p = r["values"]["params"]
    assert p["Km"] == pytest.approx(4, rel=0.15)
    assert p["Vmax"] == pytest.approx(100, rel=0.1)


def test_kinetics_plain_mm():
    S = [0.5, 1, 2, 4, 8, 16]
    V = [100 * s / (2 + s) for s in S]
    r = run("kinetics", mv({"Substrate": S, "Rate": V}), {})
    assert r["values"]["params"]["Km"] == pytest.approx(2, rel=1e-4)


def test_timecourse_auc_and_peak():
    rows = {"Subject": [], "Group": [], "Time": [], "Value": []}
    for s, g, k in (("m1", "Saline", 0), ("m2", "Saline", 0), ("m3", "Drug", 2), ("m4", "Drug", 3)):
        for t, rise in ((0, 0), (10, 1), (20, 2), (30, 1)):
            rows["Subject"].append(s); rows["Group"].append(g); rows["Time"].append(t); rows["Value"].append(50 + rise * k)
    r = run("timecourse", mv(rows), {})
    subj = {p["subject"]: p for p in r["values"]["subjects"]}
    # change for m3: 0, 2, 4, 2 -> trapezoid AUC = 10*(1 + 3 + 3) = 70; peak 4 at 20.
    assert subj["m3"]["auc"] == pytest.approx(70)
    assert subj["m3"]["peak"] == pytest.approx(4)
    assert subj["m3"]["tpeak"] == pytest.approx(20)
    assert subj["m1"]["auc"] == pytest.approx(0)


def test_particles_per_particle_rows_and_size_filter():
    rows = {"Label": [], "Group": [], "Area": []}
    for img, g, areas in (("a1.tif:1", "WT", [5, 6, 7, 0.5]), ("a2.tif:1", "WT", [6, 6]), ("b1.tif:1", "KO", [9, 9, 9, 9, 9]), ("b2.tif:1", "KO", [8, 8, 8, 8])):
        for a in areas:
            rows["Label"].append(img); rows["Group"].append(g); rows["Area"].append(a)
    r = run("particles", mv(rows), {"minArea": 1})
    im = r["values"]["images"]
    assert im["a1.tif"]["count"] == 3
    assert im["b1.tif"]["count"] == 5
    assert r["values"]["mode"] == "particles"


def test_particles_summary_rows():
    r = run("particles", mv({"Slice": ["x1", "x2", "y1", "y2"], "Group": ["A", "A", "B", "B"], "Count": [10, 12, 20, 22], "Total Area": [1, 1, 1, 1]}), {})
    assert r["values"]["mode"] == "summary"
    assert r["values"]["images"]["y2"]["count"] == 22
