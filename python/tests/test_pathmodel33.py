import numpy as np
import pytest

from graphstat.pathmodel import run_path


def made_up(n=300, seed=8, direct=0.3, a1=0.6, b1=0.4, a2=0.2, b2=0.5, m12=0.5):
    rng = np.random.default_rng(seed)
    x = rng.normal(0, 1, n)
    m1 = a1 * x + rng.normal(0, 1, n)
    m2 = m12 * m1 + a2 * x + rng.normal(0, 1, n)
    y = direct * x + b1 * m1 + b2 * m2 + rng.normal(0, 1, n)
    return {"kind": "multivar", "columns": [
        {"title": "Dose", "values": [float(v) for v in x]},
        {"title": "Uptake", "values": [float(v) for v in m1]},
        {"title": "Signal", "values": [float(v) for v in m2]},
        {"title": "Growth", "values": [float(v) for v in y]},
    ]}


SETTINGS = {"x": "Dose", "mediators": ["Uptake", "Signal"], "outcome": "Growth", "nboot": 300}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_every_route_from_start_to_finish_is_listed():
    t = tab(run_path(made_up(), SETTINGS), "Every route from start to finish")
    labels = [r["label"] for r in t["rows"]]
    assert "Dose → Growth" in labels
    assert "Dose → Uptake → Growth" in labels
    assert "Dose → Signal → Growth" in labels
    assert "Dose → Uptake → Signal → Growth" in labels


def test_the_direct_effect_is_found():
    t = tab(run_path(made_up(direct=0.3), SETTINGS), "Every route from start to finish")
    assert 0.15 < val(t, "Dose → Growth") < 0.45


def test_the_parts_add_up_to_the_total():
    t = tab(run_path(made_up(), SETTINGS), "Every route from start to finish")
    assert abs(val(t, "Straight there (direct)") + val(t, "Through the mediators (indirect)") - val(t, "Altogether (total)")) < 1e-9


def test_the_shares_add_up_to_a_hundred():
    t = tab(run_path(made_up(), SETTINGS), "Every route from start to finish")
    shares = [r["cells"][2] for r in t["rows"] if r["label"].startswith("Dose →")]
    assert abs(sum(shares) - 100.0) < 1e-6


def test_a_mediator_that_carries_nothing_gets_an_interval_across_zero():
    d = made_up(a1=0.0, b1=0.0, m12=0.0)
    t = tab(run_path(d, SETTINGS), "Every route from start to finish")
    assert val(t, "Dose → Uptake → Growth", 3) == "no"


def test_a_mediator_that_carries_the_action_is_clear_of_zero():
    t = tab(run_path(made_up(a1=0.8, b1=0.8), SETTINGS), "Every route from start to finish")
    assert val(t, "Dose → Uptake → Growth", 3) == "yes"


def test_the_diagram_has_a_box_for_each_column_and_an_arrow_for_each_path():
    chart = tab(run_path(made_up(), SETTINGS), "Every route from start to finish")["chart"]
    assert chart["kind"] == "path"
    assert [nd["name"] for nd in chart["nodes"]] == ["Dose", "Uptake", "Signal", "Growth"]
    assert len(chart["edges"]) == 6
    assert all(e["strong"] for e in chart["edges"])


def test_each_equation_is_shown_with_how_much_it_explains():
    t = tab(run_path(made_up(), SETTINGS), "Each equation")
    r2 = [r["cells"][0] for r in t["rows"] if r["label"].startswith("How much it explains")]
    assert len(r2) == 3 and all(0 < v < 1 for v in r2)


def test_things_held_constant_are_named():
    d = made_up()
    rng = np.random.default_rng(2)
    d["columns"].append({"title": "Batch", "values": [float(v) for v in rng.normal(0, 1, 300)]})
    s = dict(SETTINGS, covariates=["Batch"])
    t = tab(run_path(d, s), "Every route from start to finish")
    assert val(t, "Held constant") == "Batch"


def test_standardising_puts_everything_on_one_scale():
    plain = run_path(made_up(), SETTINGS)["values"]["total"]
    std = run_path(made_up(), dict(SETTINGS, standardise=True))["values"]["total"]
    assert abs(std) < abs(plain) * 2 and abs(std - plain) > 1e-6


def test_a_two_level_group_is_accepted_as_the_cause():
    d = made_up()
    d["columns"][0] = {"title": "Dose", "values": [], "text": ["High" if v > 0 else "Low" for v in d["columns"][1]["values"]]}
    res = run_path(d, SETTINGS)
    assert "High vs Low" in res["values"]["x"]


def test_the_order_of_the_mediators_is_spelled_out():
    t = tab(run_path(made_up(), SETTINGS), "What it assumes")
    assert "Uptake then Signal" in val(t, "The order")


def test_a_mediator_that_is_also_the_outcome_is_refused():
    with pytest.raises(ValueError, match="must be different columns"):
        run_path(made_up(), dict(SETTINGS, mediators=["Uptake", "Growth"]))


def test_the_middle_columns_are_taken_as_mediators_when_none_are_named():
    t = tab(run_path(made_up(), {"x": "Dose", "outcome": "Growth", "nboot": 200}), "What it assumes")
    assert "Uptake then Signal" in val(t, "The order")


def test_a_table_with_nothing_in_the_middle_is_refused():
    d = made_up()
    d["columns"] = [d["columns"][0], d["columns"][3]]
    with pytest.raises(ValueError, match="at least one mediator"):
        run_path(d, {"x": "Dose", "outcome": "Growth"})


def test_too_few_rows_is_refused():
    with pytest.raises(ValueError, match="complete rows"):
        run_path(made_up(n=10), SETTINGS)
