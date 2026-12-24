import pytest

from graphstat import run


def net(rows):
    """rows: (study, t1, t2, effect, se)"""
    return {"columns": [
        {"title": "Study", "values": [], "text": [r[0] for r in rows]},
        {"title": "Treatment 1", "values": [], "text": [r[1] for r in rows]},
        {"title": "Treatment 2", "values": [], "text": [r[2] for r in rows]},
        {"title": "Effect", "values": [r[3] for r in rows]},
        {"title": "SE", "values": [r[4] for r in rows]},
    ]}


STAR = [
    ("S1", "Placebo", "A", -1.0, 0.2),
    ("S2", "Placebo", "A", -1.2, 0.25),
    ("S3", "Placebo", "B", -2.0, 0.2),
    ("S4", "Placebo", "C", -0.5, 0.3),
    ("S5", "A", "B", -1.0, 0.3),
]


def test_a_star_network_places_every_treatment_against_the_reference():
    v = run("netmeta", net(STAR), {"reference": "Placebo", "model": "fixed"})["values"]
    assert v["reference"] == "Placebo"
    assert set(v["treatments"]) == {"Placebo", "A", "B", "C"}
    assert v["best"] == "B"


def test_direct_and_indirect_evidence_are_pooled_together():
    # A against placebo is told by its own trials and through B.
    out = run("netmeta", net(STAR), {"reference": "Placebo", "model": "fixed"})
    rows = {r["label"]: r["cells"] for r in out["tabs"][1]["rows"] if r.get("cells")}
    est = rows["A"][0]
    assert -1.3 < est < -0.9


def test_a_pair_never_compared_head_to_head_still_gets_an_estimate():
    out = run("netmeta", net(STAR), {"reference": "Placebo", "model": "fixed"})
    head = {r["label"]: r["cells"][0] for r in out["tabs"][0]["rows"] if r.get("cells")}
    assert head["Pairs with no direct comparison"] >= 2
    league = [r for r in out["tabs"][2]["rows"] if len(r.get("cells") or []) == 4]
    assert len(league) == 4


def test_the_ranking_runs_from_one_to_zero_and_follows_the_direction():
    small = run("netmeta", net(STAR), {"reference": "Placebo", "smallerBetter": True})["values"]["pscore"]
    large = run("netmeta", net(STAR), {"reference": "Placebo", "smallerBetter": False})["values"]["pscore"]
    assert small["B"] > small["Placebo"]
    assert large["B"] < large["Placebo"]
    assert all(0 <= v <= 1 for v in small.values())


def test_evidence_that_agrees_shows_no_disagreement():
    rows = [
        ("S1", "P", "A", -1.0, 0.2),
        ("S2", "P", "B", -2.0, 0.2),
        ("S3", "A", "B", -1.0, 0.2),
    ]
    v = run("netmeta", net(rows), {"reference": "P", "model": "fixed"})["values"]
    assert v["inconsistencyP"] > 0.5


def test_a_loop_that_contradicts_itself_is_flagged():
    rows = [
        ("S1", "P", "A", -1.0, 0.1),
        ("S2", "P", "B", -2.0, 0.1),
        ("S3", "A", "B", 2.0, 0.1),
    ]
    v = run("netmeta", net(rows), {"reference": "P", "model": "fixed"})["values"]
    assert v["inconsistencyP"] < 0.001
    assert v["worstP"] < 0.001


def test_spread_between_studies_widens_the_intervals():
    rows = [
        ("S1", "P", "A", -1.0, 0.2),
        ("S2", "P", "A", -3.0, 0.2),
        ("S3", "P", "B", -2.0, 0.2),
    ]
    def width(model):
        out = run("netmeta", net(rows), {"reference": "P", "model": model})
        ci = out["tabs"][1]["rows"][1]["cells"][1]
        return ci["high"] - ci["low"]
    assert run("netmeta", net(rows), {"reference": "P"})["values"]["tau2"] > 0
    assert width("random") > width("fixed")


def test_ratios_are_given_back_on_their_own_scale():
    import math
    rows = [("S1", "P", "A", math.log(0.5), 0.1), ("S2", "P", "B", math.log(0.25), 0.1)]
    out = run("netmeta", net(rows), {"reference": "P", "measure": "ratio", "model": "fixed"})
    est = out["tabs"][1]["rows"][1]["cells"][0]
    assert abs(est - 0.5) < 0.01


def test_the_network_picture_has_a_node_per_treatment_and_an_edge_per_pair():
    chart = run("netmeta", net(STAR), {"reference": "Placebo"})["tabs"][0]["chart"]
    assert chart["kind"] == "network"
    assert len(chart["nodes"]) == 4
    assert sorted(e["n"] for e in chart["edges"]) == [1, 1, 1, 2]


def test_too_little_to_work_with_is_refused():
    with pytest.raises(ValueError):
        run("netmeta", net([("S1", "P", "A", -1.0, 0.2)]), {})
