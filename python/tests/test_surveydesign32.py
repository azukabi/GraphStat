import math

import numpy as np
import pytest

from graphstat.surveydesign import run_surveydesign


def table(**cols):
    out = []
    for t, v in cols.items():
        title = t.replace("_", " ").title()
        if any(isinstance(x, str) for x in v):
            out.append({"title": title, "values": [], "text": [str(x) for x in v]})
        else:
            out.append({"title": title, "values": [float(x) for x in v]})
    return {"columns": out}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    r = next(r for r in t["rows"] if r["label"] == label)
    return r["cells"][j]


def survey(seed=5, strata=4, clusters=5, per=10, icc=0.6):
    rng = np.random.default_rng(seed)
    val_, w, h, c, g = [], [], [], [], []
    for s in range(strata):
        for k in range(clusters):
            base = rng.normal(10 + 2 * s, icc * 3)
            for i in range(per):
                val_.append(base + rng.normal(0, 1))
                w.append(2.0 + s)
                h.append(f"Region {s + 1}")
                c.append(f"Village {s + 1}-{k + 1}")
                g.append("Town" if k % 2 else "Country")
    return table(value=val_, weight=w, stratum=h, cluster=c, group=g)


PARAMS = {"value": "Value", "weight": "Weight", "stratum": "Stratum", "cluster": "Cluster", "group": "Group"}


def test_the_average_uses_the_weights():
    d = table(value=[1, 1, 10, 10], weight=[1, 1, 9, 9], stratum=["A", "A", "A", "A"], cluster=["c1", "c2", "c3", "c4"])
    res = run_surveydesign(d, {"value": "Value", "weight": "Weight", "stratum": "Stratum", "cluster": "Cluster"})
    assert abs(val(tab(res, "Average"), "Average") - 9.1) < 1e-9


def test_clustering_widens_the_interval():
    d = survey()
    design = run_surveydesign(d, PARAMS)
    flat = {"columns": [c for c in d["columns"] if c["title"] in ("Value", "Weight")]}
    plain = run_surveydesign(flat, {"value": "Value", "weight": "Weight"})
    assert val(tab(design, "Average"), "Std. Error") > val(tab(plain, "Average"), "Std. Error")
    assert val(tab(design, "Average"), "Design effect (deff)") > 1.5


def test_degrees_of_freedom_are_clusters_minus_strata():
    res = run_surveydesign(survey(), PARAMS)
    t = tab(res, "Average")
    assert val(t, "Clusters (primary sampling units)") == 20
    assert val(t, "Strata") == 4
    assert val(t, "Degrees of freedom (clusters − strata)") == 16


def test_effective_sample_size_is_below_the_rows():
    res = run_surveydesign(survey(), PARAMS)
    t = tab(res, "Average")
    assert val(t, "Effective sample size") < val(t, "Rows used")


def test_groups_are_compared_as_subpopulations():
    res = run_surveydesign(survey(), PARAMS)
    t = tab(res, "By group")
    assert [r["label"] for r in t["rows"][:2]] == ["Country", "Town"]
    assert val(t, "P value") > 0.05
    assert t["chart"]["kind"] == "forest" and len(t["chart"]["rows"]) == 2


def test_a_real_group_difference_is_found():
    rng = np.random.default_rng(2)
    val_, w, h, c, g = [], [], [], [], []
    for s in range(4):
        for k in range(6):
            town = k % 2 == 1
            base = rng.normal(10 + (4 if town else 0), 0.5)
            for i in range(8):
                val_.append(base + rng.normal(0, 1))
                w.append(3.0)
                h.append(f"Region {s + 1}")
                c.append(f"Village {s}-{k}")
                g.append("Town" if town else "Country")
    res = run_surveydesign(table(value=val_, weight=w, stratum=h, cluster=c, group=g), PARAMS)
    assert val(tab(res, "By group"), "P value") < 0.01


def test_a_share_is_reported_as_a_percentage():
    rng = np.random.default_rng(9)
    yes = (rng.random(160) < 0.3).astype(float)
    h = [f"R{i % 4}" for i in range(160)]
    c = [f"V{i // 8}" for i in range(160)]
    res = run_surveydesign(table(value=yes, weight=[1.0] * 160, stratum=h, cluster=c), {**PARAMS, "statistic": "proportion"})
    t = tab(res, "Share")
    assert 10 < val(t, "Share (%)") < 50
    ci = val(t, "95% confidence interval")
    assert ci["low"] < val(t, "Share (%)") < ci["high"]


def test_a_total_adds_the_weights_up():
    d = table(value=[2, 4, 1], weight=[10, 20, 30], stratum=["A", "A", "A"], cluster=["c1", "c2", "c3"])
    res = run_surveydesign(d, {**PARAMS, "statistic": "total"})
    assert abs(val(tab(res, "Total"), "Total") - 130) < 1e-9


def test_the_population_size_narrows_the_interval():
    d = survey()
    big = run_surveydesign(d, PARAMS)
    small = dict(d)
    small["columns"] = d["columns"] + [{"title": "Population Size", "values": [6.0] * len(d["columns"][0]["values"])}]
    fin = run_surveydesign(small, {**PARAMS, "fpc": "Population Size"})
    assert val(tab(fin, "Average"), "Std. Error") < val(tab(big, "Average"), "Std. Error")
    assert val(tab(fin, "Average"), "Finite population correction").startswith("Used")


def test_a_stratum_with_one_cluster_is_flagged():
    d = table(value=[1, 2, 3, 4, 5, 6], weight=[1] * 6, stratum=["A", "A", "A", "A", "B", "B"], cluster=["c1", "c1", "c2", "c2", "c3", "c3"])
    res = run_surveydesign(d, {"value": "Value", "weight": "Weight", "stratum": "Stratum", "cluster": "Cluster"})
    note = next(r for r in tab(res, "Strata")["rows"] if r["label"] == "Watch out")
    assert "one cluster" in note["cells"][0]


def test_strata_tab_lists_every_layer():
    res = run_surveydesign(survey(), PARAMS)
    t = tab(res, "Strata")
    assert [r["label"] for r in t["rows"][:4]] == ["Region 1", "Region 2", "Region 3", "Region 4"]
    assert abs(sum(r["cells"][4] for r in t["rows"][:4]) - 100) < 1e-6


def test_too_few_rows_is_explained():
    with pytest.raises(ValueError, match="at least three"):
        run_surveydesign(table(value=[1, 2], weight=[1, 1]), {"value": "Value", "weight": "Weight"})
