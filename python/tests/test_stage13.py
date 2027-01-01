"""0.13: one-way ANOVA and t tests from summary data, nonlinear regression and survival from multiple variables tables."""
import math

import numpy as np
import pytest

from graphstat import run


GROUPS = [[4.1, 5.2, 6.3, 5.5, 4.8], [6.9, 7.4, 8.1, 6.6], [5.0, 5.9, 6.1, 7.0, 6.4, 5.7]]


def _raw(groups):
    return {"tableName": "T", "columns": [{"title": f"G{i}", "values": g, "aligned": g} for i, g in enumerate(groups)]}


def _summary(groups, kind="sd"):
    cols = []
    for i, g in enumerate(groups):
        x = np.array(g)
        sd = float(x.std(ddof=1))
        n = len(g)
        s = {"mean": float(x.mean()), "n": n, "sd": sd, "sem": sd / math.sqrt(n)}
        if kind == "sem":
            s["sd"] = None
        cols.append({"title": f"G{i}", "values": [], "summary": s})
    return {"tableName": "T", "columns": cols}


def _cell(res, title, label):
    tab = next(t for t in res["tabs"] if t["title"] == title)
    return next(r for r in tab["rows"] if r["label"] == label)["cells"][0]


@pytest.mark.parametrize("kind", ["sd", "sem"])
def test_anova_from_summary_matches_raw(kind):
    a = run("anova1", _raw(GROUPS), {"posttest": "tukey"})
    b = run("anova1", _summary(GROUPS, kind), {"posttest": "tukey"})
    assert b["values"]["F"] == pytest.approx(a["values"]["F"], rel=1e-9)
    assert b["values"]["p"] == pytest.approx(a["values"]["p"], rel=1e-9)
    pa = [c["p"] for c in a["values"]["comparisons"]]
    pb = [c["p"] for c in b["values"]["comparisons"]]
    assert pb == pytest.approx(pa, rel=1e-6)
    # Bartlett's test from the variances equals scipy's on the raw values.
    assert _cell(b, "ANOVA", "Bartlett's statistic (corrected)") == pytest.approx(_cell(a, "ANOVA", "Bartlett's statistic (corrected)"), rel=1e-9)


def test_welch_anova_from_summary():
    a = run("anova1", _raw(GROUPS), {"test": "welch"})
    b = run("anova1", _summary(GROUPS), {"test": "welch"})
    assert b["values"]["p"] == pytest.approx(a["values"]["p"], rel=1e-9)


def test_summary_without_n_is_explained():
    d = _summary(GROUPS[:2])
    for c in d["columns"]:
        c["summary"]["n"] = None
    with pytest.raises(ValueError, match="needs N"):
        run("ttest", d, {})


def test_nonparametric_needs_raw():
    with pytest.raises(ValueError, match="raw values"):
        run("anova1", _summary(GROUPS), {"test": "kruskal"})


def _mv(cols):
    out = []
    for title, vals in cols:
        if any(isinstance(v, str) for v in vals):
            out.append({"title": title, "values": [], "aligned": [None] * len(vals), "text": vals})
        else:
            out.append({"title": title, "values": vals, "aligned": vals})
    return {"tableName": "MV", "columns": out}


def test_mv_nonlin_matches_xy_table():
    x = [-9, -8, -7, -6, -5, -4] * 2
    y = [11, 15, 32, 70, 92, 99, 9, 14, 35, 66, 95, 101]
    a = run("nonlin", {"kind": "xy", "x": x, "columns": [{"title": "Y", "reps": [y]}]}, {"model": "logAgonist4"})
    b = run("mvNonlin", _mv([("Dose", x), ("Response", y)]), {"x": "Dose", "y": "Response", "model": "logAgonist4"})
    assert b["values"]["fits"][0]["params"] == pytest.approx(a["values"]["fits"][0]["params"], rel=1e-6)
    assert any(t.get("chart", {}).get("kind") == "curves" for t in b["tabs"])


def test_mv_survival_groups_and_text_events():
    t = [5, 8, 12, 3, 9, 14, 20, 7, 11, 2]
    ev = ["Died", "Alive", "Died", "Died", "Died", "Alive", "Died", "Died", "Alive", "Died"]
    arm = ["a", "b"] * 5
    r = run("mvSurvival", _mv([("Days", t), ("Status", ev), ("Arm", arm)]), {"time": "Days", "event": "Status", "group": "Arm"})
    codes = [1 if e == "Died" else 0 for e in ev]
    ref = run("survival", {"x": t, "columns": [{"title": g, "reps": [[codes[i] if arm[i] == g else None for i in range(10)]]} for g in ("a", "b")]}, {})
    assert r["values"]["logrankP"] == pytest.approx(ref["values"]["logrankP"])
    assert r["values"]["groups"] == ["a", "b"]
