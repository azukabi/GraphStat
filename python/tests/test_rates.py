import pytest

from graphstat import run


def simple(cases, times, groups=None, strata=None, periods=None):
    cols = []
    if groups:
        cols.append({"title": "Group", "values": [], "text": groups})
    if strata:
        cols.append({"title": "Stratum", "values": [], "text": strata})
    if periods:
        cols.append({"title": "Period", "values": periods})
    cols.append({"title": "Cases", "values": cases})
    cols.append({"title": "Person-time", "values": times})
    return {"columns": cols}


def test_a_rate_is_the_count_over_the_time():
    v = run("rates", simple([25], [5000]), {"per": 1000})["values"]
    assert abs(v["rate"] - 5.0) < 1e-9


def test_the_interval_is_wider_when_there_are_fewer_cases():
    def width(cases, time):
        out = run("rates", simple([cases], [time]), {"per": 1000})
        ci = out["tabs"][0]["rows"][0]["cells"][3]
        return ci["high"] - ci["low"]

    assert width(5, 1000) > width(500, 100000)


def test_two_groups_give_a_rate_ratio_with_a_p_value():
    v = run("rates", simple([40, 20], [10000, 10000], groups=["Exposed", "Not exposed"]), {"reference": "Not exposed"})["values"]
    assert abs(v["rateRatio"] - 2.0) < 1e-9
    assert v["rateRatioP"] < 0.05


def test_the_same_rate_in_both_groups_is_not_a_difference():
    v = run("rates", simple([30, 30], [10000, 10000], groups=["A", "B"]), {})["values"]
    assert abs(v["rateRatio"] - 1.0) < 1e-9
    assert v["rateRatioP"] > 0.5


def test_standardising_undoes_a_difference_in_make_up():
    # The same rate in every stratum, but one group is much older.
    cases = [5, 5, 50, 50, 5, 5]
    times = [1000, 1000, 10000, 10000, 1000, 1000]
    groups = ["Young town", "Young town", "Old town", "Old town", "Young town", "Young town"]
    strata = ["A", "B", "A", "B", "C", "C"]
    out = run("rates", simple(cases, times, groups=groups, strata=strata), {})
    tab = [t for t in out["tabs"] if t["title"].startswith("Made fair")][0]
    rates = [r["cells"][0] for r in tab["rows"]]
    assert abs(rates[0] - rates[1]) < 1e-6


def test_an_smr_of_one_means_as_expected():
    out = run("rates", simple([10, 10], [1000, 1000], groups=["A", "B"], strata=["X", "X"]), {"reference": "A"})
    tab = [t for t in out["tabs"] if t["title"].startswith("Made fair")][0]
    smr = [r["cells"][4] for r in tab["rows"]]
    assert abs(smr[0] - 1.0) < 1e-9 and abs(smr[1] - 1.0) < 1e-9


def test_a_run_of_high_counts_is_found():
    cases = [3, 2, 4, 3, 2, 3, 18, 3, 2, 4, 3, 2]
    times = [1000] * 12
    v = run("rates", simple(cases, times, periods=list(range(1, 13))), {})["values"]
    assert v["flagged"] >= 1


def test_a_steady_record_flags_nothing():
    cases = [3, 4, 3, 2, 4, 3, 3, 4, 2, 3, 4, 3]
    v = run("rates", simple(cases, [1000] * 12, periods=list(range(1, 13))), {})["values"]
    assert v["flagged"] == 0


def test_the_rate_ratios_are_drawn_as_a_forest_plot():
    out = run("rates", simple([40, 20, 30], [10000, 10000, 10000], groups=["A", "B", "C"]), {"reference": "A"})
    tab = [t for t in out["tabs"] if t["title"] == "Group against group"][0]
    assert tab["chart"]["kind"] == "forest"
    assert tab["chart"]["log"] is True
    assert len(tab["chart"]["rows"]) == 2


def test_a_table_with_no_person_time_is_refused():
    with pytest.raises(ValueError, match="person-time"):
        run("rates", {"columns": [{"title": "Cases", "values": [1, 2]}, {"title": "Person-time", "values": [0, 0]}]}, {})
