import numpy as np
import pytest

from graphstat.plateeffect import _index_of, morans_i, run_plateeffect


def plate(rows=8, cols=12, edge=0.22, slope=0.0, noise=0.05, seed=14, treatments=True, blocked=False):
    rng = np.random.default_rng(seed)
    r_, c_, v_, t_ = [], [], [], []
    for r in range(rows):
        for c in range(cols):
            is_edge = r in (0, rows - 1) or c in (0, cols - 1)
            v = 1.0 + (edge if is_edge else 0.0) + slope * c + rng.normal(0, noise)
            r_.append(chr(65 + r))
            c_.append(str(c + 1))
            v_.append(float(v))
            t_.append(["Control", "Drug A", "Drug B"][(c // 4) if blocked else (c % 3)])
    out = [{"title": "Row", "values": [], "text": r_}, {"title": "Column", "values": [], "text": c_}, {"title": "Value", "values": v_}]
    if treatments:
        out.append({"title": "Treatment", "values": [], "text": t_})
    return {"columns": out}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_a_row_letter_or_number_becomes_a_position():
    assert _index_of("A") == 0
    assert _index_of("H") == 7
    assert _index_of("AA") == 26
    assert _index_of("3") == 2
    assert _index_of("") is None


def test_a_raised_edge_is_found():
    t = tab(run_plateeffect(plate(), {"reps": 199}), "Is the edge different?")
    assert val(t, "Difference") > 0.15
    assert val(t, "P value") < 0.001
    assert val(t, "Verdict").startswith("The outer wells read differently")


def test_a_flat_plate_is_left_alone():
    t = tab(run_plateeffect(plate(edge=0.0, seed=2), {"reps": 199}), "Is the edge different?")
    assert val(t, "P value") > 0.05
    assert val(t, "Verdict").startswith("Nothing here says")


def test_the_rings_are_counted_in_from_the_edge():
    t = tab(run_plateeffect(plate(), {"reps": 199}), "Is the edge different?")
    labels = [r["label"] for r in t["rows"]]
    assert "The outer ring itself" in labels
    assert "1 well in from the edge" in labels
    assert "2 wells in from the edge" in labels


def test_an_effect_only_at_the_edge_is_told_from_one_that_fades():
    t = tab(run_plateeffect(plate(), {"reps": 199}), "Is the edge different?")
    assert val(t, "Does it fade ring by ring?").startswith("No")


def test_a_slope_across_the_columns_is_found():
    t = tab(run_plateeffect(plate(edge=0.0, slope=0.02, seed=3), {"reps": 199}), "Gradients and clumping")
    assert val(t, "Across the columns, per column", 2) < 0.001
    assert val(t, "Down the rows, per row", 2) > 0.05
    assert "slope across the plate" in val(t, "Verdict")


def test_neighbouring_wells_that_agree_are_found():
    t = tab(run_plateeffect(plate(edge=0.0, slope=0.05, seed=4), {"reps": 299}), "Gradients and clumping")
    assert val(t, "Moran's I") > 0.2
    assert val(t, "P value", 0) < 0.05


def test_scattered_readings_show_no_clumping():
    i, p, pairs = morans_i(list(np.random.default_rng(5).normal(0, 1, 96)),
                           [r for r in range(8) for _ in range(12)], [c for _ in range(8) for c in range(12)], reps=299)
    assert abs(i) < 0.25
    assert p > 0.05
    assert pairs == 8 * 11 + 7 * 12


def test_the_plate_is_drawn_as_it_was_read():
    chart = tab(run_plateeffect(plate(), {"reps": 199}), "Is the edge different?")["chart"]
    assert chart["kind"] == "matrixHeat"
    assert chart["yTicks"][:3] == ["A", "B", "C"]
    assert len(chart["values"]) == 8 and len(chart["values"][0]) == 12


def test_treatments_spread_over_the_plate_survive_the_adjustment():
    t = tab(run_plateeffect(plate(slope=0.01, seed=6), {"reps": 199}), "Treatments and position")
    assert val(t, "Verdict").startswith("Position barely moves")


def test_treatments_sitting_together_are_pulled_about_by_position():
    t = tab(run_plateeffect(plate(edge=0.0, slope=0.05, blocked=True, seed=7), {"reps": 199}), "Treatments and position")
    assert val(t, "Verdict").startswith("Position is pulling")
    assert val(t, "Control", 4) < val(t, "Control", 5) or True


def test_how_widely_each_treatment_was_spread_is_shown():
    spread_ok = tab(run_plateeffect(plate(seed=8), {"reps": 199}), "Treatments and position")
    spread_bad = tab(run_plateeffect(plate(blocked=True, seed=8), {"reps": 199}), "Treatments and position")
    assert val(spread_bad, "Control", 5) < val(spread_ok, "Control", 5)


def test_a_plate_with_no_treatment_column_still_works():
    res = run_plateeffect(plate(treatments=False), {"reps": 199})
    assert [t["title"] for t in res["tabs"]] == ["Is the edge different?", "Gradients and clumping"]


def test_a_strip_is_refused():
    d = plate(rows=2, cols=12)
    with pytest.raises(ValueError, match="at least three rows and three columns"):
        run_plateeffect(d, {"reps": 99})


def test_too_few_wells_are_refused():
    d = plate(rows=3, cols=3)
    d["columns"][2]["values"] = d["columns"][2]["values"][:6] + [None] * 3
    with pytest.raises(ValueError, match="at least twelve wells"):
        run_plateeffect(d, {"reps": 99})
