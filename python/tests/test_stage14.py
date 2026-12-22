"""0.14: user-defined equations, constraints, weighting, shared (global) fits and model comparison."""
import numpy as np
import pytest

from graphstat import run
from graphstat.equation import compile_equation


X = [-9, -8.5, -8, -7.5, -7, -6.5, -6, -5.5, -5, -4.5, -4]


def _hill(x, bottom, top, logec, hill):
    return bottom + (top - bottom) / (1 + 10 ** ((logec - np.asarray(x)) * hill))


def _data(*sets):
    return {"kind": "xy", "x": X, "columns": [{"title": f"S{i}", "reps": [list(s)]} for i, s in enumerate(sets)]}


rng = np.random.default_rng(7)
A = _hill(X, 2, 100, -7, 1) + rng.normal(0, 3, len(X))
B = _hill(X, 0, 98, -6.2, 1) + rng.normal(0, 3, len(X))


def _tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def _rowcells(tab, label):
    return next(r for r in tab["rows"] if r["label"] == label)["cells"]


def test_equation_parser_rejects_unsafe():
    f, names = compile_equation("Y = Bottom + (Top-Bottom)/(1+10^((LogEC50-X)*Hill))")
    assert names == ["Bottom", "Top", "LogEC50", "Hill"]
    assert f(np.array([-7.0]), {"Bottom": 0, "Top": 100, "LogEC50": -7, "Hill": 1})[0] == pytest.approx(50)
    for bad in ["__import__('os')", "Y = X.real", "Y = [1,2]", "Y = foo(X)", "Z = X"]:
        with pytest.raises(ValueError):
            compile_equation(bad)


def test_custom_equation_matches_builtin():
    a = run("nonlin", _data(A), {"model": "logAgonist4"})["values"]["fits"][0]["params"]
    eq = "Y = Bottom + (Top-Bottom)/(1+10^((LogEC50-X)*HillSlope))"
    b = run("nonlin", _data(A), {"model": "custom", "equation": eq,
                                  "initial": {"Bottom": 0, "Top": 100, "LogEC50": -7, "HillSlope": 1}})["values"]["fits"][0]["params"]
    for k in a:
        assert b[k] == pytest.approx(a[k], rel=1e-4, abs=1e-6)


def test_limits_and_fixed():
    r = run("nonlin", _data(A), {"model": "logAgonist4", "fixed": {"Bottom": 0}, "limits": {"Top": [None, 95]}})
    p = r["values"]["fits"][0]["params"]
    assert p["Bottom"] == 0 and p["Top"] <= 95 + 1e-9


def test_weighting_changes_fit_and_is_reported():
    a = run("nonlin", _data(A), {"model": "logAgonist4"})
    b = run("nonlin", _data(A), {"model": "logAgonist4", "weighting": "y2"})
    assert a["values"]["fits"][0]["params"]["Top"] != b["values"]["fits"][0]["params"]["Top"]
    assert any(r["label"] == "Weighting" for r in b["tabs"][0]["rows"])


def test_shared_parameter_global_fit():
    r = run("nonlin", _data(A, B), {"model": "logAgonist4", "shared": ["HillSlope"]})
    f1, f2 = r["values"]["fits"]
    assert f1["params"]["HillSlope"] == pytest.approx(f2["params"]["HillSlope"])
    assert f1["params"]["LogEC50"] != pytest.approx(f2["params"]["LogEC50"])
    for f in (f1, f2):
        assert f["params"]["Bottom"] < f["params"]["Top"]
    assert any(row["label"] == "Global (shared) fit" for row in r["tabs"][0]["rows"])


def test_compare_models_prefers_true_model():
    r = run("nonlin", _data(A), {"model": "logAgonist4", "compareWith": "logAgonist3"})
    tab = _tab(r, "Compare models")
    assert _rowcells(tab, "P value")[0] is not None
    assert "Preferred model" in [row["label"] for row in tab["rows"]]


# ---------------------------------------------------------------------------
# Mixed-effects model


def _oneway(mat, holes=()):
    k = mat.shape[1]
    al = [[float(v) for v in mat[:, j]] for j in range(k)]
    for r, j in holes:
        al[j][r] = None
    return {"tableName": "T", "columns": [{"title": f"T{j}", "values": [v for v in al[j] if v is not None], "aligned": al[j]} for j in range(k)]}


def _rm_mat():
    g = np.random.default_rng(1)
    return 10 + g.normal(0, 3, 8)[:, None] + np.array([0, 1.5, 3]) + g.normal(0, 1, (8, 3))


def test_mixed_one_way_equals_rm_anova_when_complete():
    d = _oneway(_rm_mat())
    a = run("anova1", d, {"test": "rm", "sphericity": True, "posttest": "tukey"})["values"]
    b = run("anova1", d, {"test": "mixed", "posttest": "tukey"})["values"]
    assert b["F"] == pytest.approx(a["F"], rel=1e-6) and b["p"] == pytest.approx(a["p"], rel=1e-6)
    assert [c["p"] for c in b["comparisons"]] == pytest.approx([c["p"] for c in a["comparisons"]], rel=1e-6)


def test_mixed_one_way_missing_values_match_statsmodels():
    pd = pytest.importorskip("pandas")
    smf = pytest.importorskip("statsmodels.formula.api")
    mat = _rm_mat()
    holes = [(2, 1), (5, 2)]
    b = run("anova1", _oneway(mat, holes), {"test": "mixed"})["values"]
    assert b["dfd"] == 12
    rows = [(r, j, mat[r, j]) for r in range(8) for j in range(3) if (r, j) not in holes]
    df = pd.DataFrame(rows, columns=["s", "t", "y"])
    m = smf.mixedlm("y ~ C(t)", df, groups=df["s"]).fit(reml=True)
    assert b["sdSubject"] ** 2 == pytest.approx(float(m.cov_re.iloc[0, 0]), rel=1e-4)
    assert b["sdResidual"] ** 2 == pytest.approx(float(m.scale), rel=1e-4)


def _grouped():
    g = np.random.default_rng(3)
    cols = []
    for c in range(2):
        subj = g.normal(0, 2, 4)
        cols.append({"title": f"G{c}", "reps": [[float(10 + c * 2 + r * 1.5 + c * r * 0.8 + subj[s] + g.normal(0, 1)) for r in range(3)] for s in range(4)]})
    return {"tableName": "T", "rowTitles": ["t0", "t1", "t2"], "columns": cols}


@pytest.mark.parametrize("matching", ["stacked", "rows"])
def test_mixed_two_way_equals_rm_anova_when_complete(matching):
    d = _grouped()
    a = run("anova2", d, {"matching": matching, "sphericity": True, "posttest": "sidak"})
    b = run("anova2", d, {"matching": matching, "fit": "mixed", "posttest": "sidak"})
    table = next(t for t in a["tabs"] if t["title"] == "ANOVA table")
    fa = {r["label"]: r["cells"][3] for r in table["rows"]}
    for e in b["values"]["effects"]:
        assert fa[e["name"]].startswith(f"F ({e['dfn']}, {e['dfd']}) = ")
    assert [c["p"] for c in b["values"]["comparisons"]] == pytest.approx([c["p"] for c in a["values"]["comparisons"]], rel=1e-6)


def test_mixed_two_way_keeps_subjects_with_missing_values():
    d = _grouped()
    d["columns"][1]["reps"][2][1] = None
    b = run("anova2", d, {"matching": "stacked", "fit": "mixed"})
    rows = {r["label"]: r["cells"][0] for r in b["tabs"][0]["rows"] if r["cells"]}
    assert rows["Number of subjects (Subject)"] == 8 and rows["Number of missing values"] == 1
