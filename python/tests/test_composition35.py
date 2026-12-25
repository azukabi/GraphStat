import numpy as np
import pytest

from graphstat.composition import aitchison, clr, close, geometric_centre, replace_zeros, run_composition, total_variance, variation_matrix

NAMES = ["Firmicutes", "Bacteroidetes", "Actinobacteria", "Proteobacteria", "Other"]


def comp(n=40, seed=21, shift=True, zeros=False, tied=False, groups=True):
    rng = np.random.default_rng(seed)
    rows, grp = [], []
    for i in range(n):
        g = "Treated" if i % 2 else "Control"
        base = np.array([40.0, 25.0, 20.0, 10.0, 5.0])
        if shift and g == "Treated":
            base = base * np.array([0.7, 1.5, 1.0, 1.0, 1.2])
        x = base * np.exp(rng.normal(0, 0.25, 5))
        if tied:
            x[4] = x[3] * 0.5
        rows.append(x / x.sum() * 100)
        grp.append(g)
    R = np.array(rows)
    if zeros:
        R[0, 4] = 0.0
        R[1, 4] = 0.0
    cols = [{"title": "Sample", "values": [], "text": [f"S{i + 1}" for i in range(n)]}]
    if groups:
        cols.append({"title": "Group", "values": [], "text": grp})
    cols += [{"title": nm, "values": [float(v) for v in R[:, j]]} for j, nm in enumerate(NAMES)]
    return {"columns": cols}


def tab(res, part):
    return next(t for t in res["tabs"] if part in t["title"])


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_closing_a_table_makes_every_row_add_to_the_whole():
    X = np.array([[2.0, 3.0, 5.0], [1.0, 1.0, 2.0]])
    assert np.allclose(close(X).sum(axis=1), 1.0)
    assert np.allclose(close(X, 100).sum(axis=1), 100.0)


def test_the_clr_of_a_row_adds_to_zero_and_ignores_the_total():
    X = np.array([[20.0, 30.0, 50.0]])
    assert float(np.sum(clr(X))) == pytest.approx(0.0, abs=1e-12)
    assert np.allclose(clr(X), clr(X * 7.0))


def test_the_geometric_centre_is_a_composition_in_its_own_right():
    X = close(np.array([[60.0, 30.0, 10.0], [20.0, 40.0, 40.0], [30.0, 30.0, 40.0]]))
    c = geometric_centre(X)
    assert float(c.sum()) == pytest.approx(1.0, abs=1e-12)
    assert np.all(c > 0)


def test_the_variation_matrix_is_zero_for_parts_that_keep_their_ratio():
    X = close(np.array([[40.0, 20.0, 10.0], [20.0, 10.0, 5.0], [60.0, 30.0, 15.0]]))
    T = variation_matrix(X)
    assert T[0, 1] == pytest.approx(0.0, abs=1e-12)
    assert np.allclose(T, T.T)
    assert np.allclose(np.diag(T), 0.0)


def test_the_aitchison_distance_does_not_care_about_the_total():
    X = close(np.array([[40.0, 40.0, 20.0], [10.0, 70.0, 20.0], [30.0, 30.0, 40.0]]))
    D1 = aitchison(X)
    D2 = aitchison(X * np.array([[1.0], [5.0], [0.2]]))
    assert np.allclose(D1, D2)
    assert np.allclose(np.diag(D1), 0.0)


def test_zeros_are_replaced_by_a_small_share_and_counted():
    X = np.array([[50.0, 30.0, 20.0, 0.0]])
    Y, replaced = replace_zeros(X)
    assert replaced == 1
    assert Y[0, 3] > 0
    assert Y.sum() == pytest.approx(X.sum(), rel=1e-9)


def test_the_average_make_up_is_reported_with_both_kinds_of_average():
    t = tab(run_composition(comp(), {"reps": 199, "group": "Group"}), "average make-up")
    for nm in NAMES:
        assert 0 < val(t, nm) < 100
    assert val(t, "Parts") == 5
    assert val(t, "Samples") == 40


def test_a_table_with_zeros_warns_and_still_runs():
    t = tab(run_composition(comp(zeros=True), {"reps": 199, "group": "Group"}), "average make-up")
    assert val(t, "Zeros replaced") == 2
    assert "zero(s) were replaced" in val(t, "Careful")


def test_parts_that_keep_their_ratio_come_top_of_the_list():
    t = tab(run_composition(comp(tied=True), {"reps": 199, "group": "Group"}), "move together")
    first = t["rows"][1]
    assert first["label"] in ("Other and Proteobacteria", "Proteobacteria and Other")
    assert first["cells"][0] == pytest.approx(0.0, abs=1e-9)


def test_the_heat_map_covers_every_pair():
    chart = tab(run_composition(comp(), {"reps": 199, "group": "Group"}), "move together")["chart"]
    assert chart["kind"] == "matrixHeat"
    assert chart["xTicks"] == NAMES
    assert len(chart["values"]) == 5 and len(chart["values"][0]) == 5


def test_the_map_of_the_samples_is_drawn_and_says_which_parts_pull_each_way():
    res = run_composition(comp(), {"reps": 199, "group": "Group"})
    t = tab(res, "Map of the samples")
    assert 0 < val(t, "Spread held by the first axis") <= 100
    assert "(" in val(t, "Parts that pull one way")
    chart = t["chart"]
    assert chart["kind"] == "clusterScatter"
    assert len(chart["x"]) == 40


def test_groups_that_differ_in_make_up_are_found():
    t = tab(run_composition(comp(shift=True), {"reps": 299, "group": "Group"}), "groups differ")
    assert val(t, "PERMANOVA on the Aitchison distance", 1) < 0.05
    assert val(t, "Verdict").startswith("The groups differ")


def test_groups_that_do_not_differ_are_left_alone():
    t = tab(run_composition(comp(shift=False, seed=9), {"reps": 299, "group": "Group"}), "groups differ")
    assert val(t, "PERMANOVA on the Aitchison distance", 1) > 0.05
    assert val(t, "Verdict").startswith("Nothing here says")


def test_the_parts_that_carry_the_difference_are_named_with_a_q_value():
    t = tab(run_composition(comp(), {"reps": 199, "group": "Group"}), "groups differ")
    firm = next(r for r in t["rows"] if r["label"] == "Firmicutes")
    assert firm["cells"][0] < 0.01
    assert firm["cells"][1] >= firm["cells"][0]
    assert "Control" in firm["cells"][2] and "%" in firm["cells"][2]


def test_it_shows_why_the_raw_percentages_mislead():
    t = tab(run_composition(comp(), {"reps": 199, "group": "Group"}), "mislead")
    assert val(t, "Average correlation between the raw parts") < 0
    assert "r = " in val(t, "The most negative pair, as raw percentages")


def test_the_total_variance_rises_with_how_much_the_make_up_moves():
    tight = total_variance(close(np.array([[40.0, 30.0, 30.0], [41.0, 29.0, 30.0], [39.0, 31.0, 30.0]])))
    loose = total_variance(close(np.array([[80.0, 10.0, 10.0], [10.0, 80.0, 10.0], [10.0, 10.0, 80.0]])))
    assert loose > tight


def test_too_few_parts_or_samples_are_refused():
    d = comp()
    d["columns"] = d["columns"][:4]
    with pytest.raises(ValueError, match="at least three parts"):
        run_composition(d, {"reps": 99, "group": "Group"})
    small = comp(n=3)
    with pytest.raises(ValueError, match="at least four samples"):
        run_composition(small, {"reps": 99, "group": "Group"})
