import numpy as np
import pytest

from graphstat import run
from graphstat.trials import boundaries


def test_boundaries_keep_the_false_positive_rate():
    """Simulated studies cross a boundary 5% of the time when nothing is going on."""
    info = [0.25, 0.5, 0.75, 1.0]
    for kind in ("obf", "pocock", "linear"):
        b = boundaries(info, 0.05, kind)
        rng = np.random.default_rng(1)
        inc = rng.normal(0, np.sqrt(0.25), size=(80000, 4))
        z = np.cumsum(inc, axis=1) / np.sqrt(np.array(info))
        crossed = (np.abs(z) >= np.array(b)).any(axis=1)
        assert 0.04 < crossed.mean() < 0.06, (kind, crossed.mean())


def test_obrien_fleming_is_strict_early_and_pocock_is_even():
    obf = boundaries([0.25, 0.5, 0.75, 1.0], 0.05, "obf")
    poc = boundaries([0.25, 0.5, 0.75, 1.0], 0.05, "pocock")
    assert obf[0] > 3.5 and obf[-1] < 2.2
    assert max(poc) - min(poc) < 0.1
    # The last look is stricter than a single test would be, which is the price of looking early.
    assert obf[-1] > 1.96 and poc[-1] > 1.96


def test_interim_says_when_to_stop():
    v = run("interim", {"columns": []}, {"looks": 4, "alpha": 0.05, "spending": "obf", "z": [1.2, 3.1, None, None]})["values"]
    assert v["stopAt"] == 2
    v2 = run("interim", {"columns": []}, {"looks": 4, "alpha": 0.05, "spending": "obf", "z": [1.2, 1.9]})["values"]
    assert v2["stopAt"] is None


def test_uneven_looks_are_allowed():
    v = run("interim", {"columns": []}, {"info": [0.3, 0.9, 1.0], "alpha": 0.05})["values"]
    assert v["looks"] == 3
    assert v["boundaries"][0] > v["boundaries"][-1]


def pilot(seed=4, n=8, sd=2.0, gap=2.0):
    rng = np.random.default_rng(seed)
    return {"columns": [
        {"title": "Control", "values": list(rng.normal(10, sd, n))},
        {"title": "Treated", "values": list(rng.normal(10 + gap, sd, n))}]}


def test_sample_size_from_a_pilot_allows_for_the_pilot_being_small():
    v = run("pilotn", pilot(), {"power": 0.8})["values"]
    assert v["n"] >= 4
    assert v["nSafe"] > v["n"]
    assert v["nShrunk"] > v["n"]
    assert v["sdHigh"] > v["sd"]


def test_a_smaller_effect_needs_more_subjects():
    small = run("pilotn", pilot(gap=1.0), {"power": 0.8})["values"]
    large = run("pilotn", pilot(gap=4.0), {"power": 0.8})["values"]
    assert small["n"] > large["n"]


def test_more_power_needs_more_subjects():
    a = run("pilotn", pilot(), {"power": 0.8})["values"]
    b = run("pilotn", pilot(), {"power": 0.95})["values"]
    assert b["n"] > a["n"]


def test_a_pilot_with_one_group_is_refused():
    d = pilot()
    d["columns"] = d["columns"][:1]
    with pytest.raises(ValueError, match="Two groups"):
        run("pilotn", d, {})


def counts(x1, n1, x2, n2):
    """The app's layout: a row for each group, a column for each outcome."""
    return {"rowTitles": ["New", "Standard"],
            "columns": [
                {"title": "With the outcome", "reps": [[x1, x2]]},
                {"title": "Without", "reps": [[n1 - x1, n2 - x2]]}]}


def test_non_inferiority_of_a_proportion():
    v = run("ni", counts(85, 100, 80, 100), {"measure": "difference", "margin": -0.1})["values"]
    assert v["lo"] > -0.1
    assert "Non-inferior" in v["verdict"]


def test_a_worse_treatment_is_not_non_inferior():
    v = run("ni", counts(60, 100, 80, 100), {"measure": "difference", "margin": -0.1})["values"]
    assert "Not shown" in v["verdict"]


def test_the_ratio_of_two_proportions_has_its_own_margin():
    v = run("ni", counts(85, 100, 80, 100), {"measure": "ratio", "margin": 0.8})["values"]
    assert v["estimate"] > 1
    assert v["lo"] > 0.8


def test_equivalence_needs_both_sides():
    close = run("ni", counts(160, 400, 164, 400), {"measure": "difference", "margin": 0.1, "goal": "equivalence"})["values"]
    far = run("ni", counts(240, 400, 164, 400), {"measure": "difference", "margin": 0.1, "goal": "equivalence"})["values"]
    assert "Equivalent" in close["verdict"]
    assert "Not shown" in far["verdict"]


def curves(gap, seed=9, n=3):
    rng = np.random.default_rng(seed)
    x = [-9, -8.5, -8, -7.5, -7, -6.5, -6, -5.5, -5]
    def one(ec50):
        return [[100 / (1 + 10 ** ((ec50 - xx))) + float(rng.normal(0, 3)) for xx in x] for _ in range(n)]
    return {"x": x, "columns": [{"title": "Batch A", "reps": one(-7)}, {"title": "Batch B", "reps": one(-7 - gap)}]}


def test_two_alike_curves_are_equivalent():
    v = run("nicurve", curves(0.05), {"parameter": "LogEC50", "margin": 0.3, "goal": "equivalence"})["values"]
    assert "Equivalent" in v["verdict"]
    assert abs(v["diff"]) < 0.3


def test_two_curves_far_apart_are_not():
    v = run("nicurve", curves(0.8), {"parameter": "LogEC50", "margin": 0.3, "goal": "equivalence"})["values"]
    assert "Not shown" in v["verdict"]


def test_a_parameter_the_model_does_not_have_is_refused():
    with pytest.raises(ValueError, match="not a parameter"):
        run("nicurve", curves(0.1), {"parameter": "Nonsense", "margin": 0.3})
