import numpy as np
import pytest

from graphstat.metareg import run_metareg


def cols(*pairs):
    out = []
    for t, v in pairs:
        if any(isinstance(x, str) for x in v):
            out.append({"title": t, "values": [], "text": [str(x) for x in v]})
        else:
            out.append({"title": t, "values": [float(x) for x in v]})
    return {"columns": out}


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(tab_, label, j=0):
    r = next(r for r in tab_["rows"] if r["label"] == label)
    return r["cells"][j]["value"] if isinstance(r["cells"][j], dict) else r["cells"][j]


def made(seed=3, k=16, slope=0.4):
    rng = np.random.default_rng(seed)
    x = rng.uniform(0, 10, k)
    se = rng.uniform(0.08, 0.3, k)
    y = 0.2 + slope * x / 10 + rng.normal(0, se)
    names = [f"Trial {i + 1}" for i in range(k)]
    return names, y, se, x


def test_slope_is_found():
    names, y, se, x = made()
    res = run_metareg(cols(("Study", names), ("Effect", y), ("SE", se), ("Dose", x)), {"mods": ["Dose"]})
    t = tab(res, "Meta-regression")
    slope = next(r for r in t["rows"] if r["label"] == "Dose")
    assert slope["cells"][0] > 0
    assert slope["cells"][4] < 0.05


def test_no_slope_when_there_is_none():
    names, y, se, x = made(seed=7, slope=0.0)
    res = run_metareg(cols(("Study", names), ("Effect", y), ("SE", se), ("Dose", x)), {"mods": ["Dose"]})
    slope = next(r for r in tab(res, "Meta-regression")["rows"] if r["label"] == "Dose")
    assert slope["cells"][4] > 0.05


def test_r_squared_and_tau_drop():
    names, y, se, x = made(slope=2.0)
    res = run_metareg(cols(("Study", names), ("Effect", y), ("SE", se), ("Dose", x)), {"mods": ["Dose"]})
    fit = tab(res, "How well it fits")
    assert val(fit, "tau² with no moderator (between-study variance)") >= val(fit, "tau² left after the moderators")
    assert val(fit, "R² (share of that variance explained)") > 50


def test_knapp_widens_the_interval():
    names, y, se, x = made()
    d = cols(("Study", names), ("Effect", y), ("SE", se), ("Dose", x))
    kh = run_metareg(d, {"mods": ["Dose"], "knapp": True})
    z = run_metareg(d, {"mods": ["Dose"], "knapp": False})
    w = lambda r: next(x_ for x_ in tab(r, "Meta-regression")["rows"] if x_["label"] == "Dose")["cells"][1]
    assert w(kh)["high"] - w(kh)["low"] > w(z)["high"] - w(z)["low"]
    assert any(r["label"] == "F" for r in tab(kh, "How well it fits")["rows"])
    assert any(r["label"] == "Q (moderators)" for r in tab(z, "How well it fits")["rows"])


def test_bubble_chart_has_a_point_per_study_and_a_band():
    names, y, se, x = made()
    res = run_metareg(cols(("Study", names), ("Effect", y), ("SE", se), ("Dose", x)), {"mods": ["Dose"]})
    ch = tab(res, "Bubble plot")["chart"]
    assert ch["kind"] == "bubble"
    assert len(ch["points"]) == 16
    assert abs(sum(p["weight"] for p in ch["points"]) - 1) < 1e-9
    assert all(p["lo"] <= p["y"] <= p["hi"] for p in ch["line"])


def test_a_word_moderator_becomes_subgroups():
    names, y, se, x = made()
    g = ["Adults" if i % 2 else "Children" for i in range(len(y))]
    y = np.asarray(y) + np.where(np.array(g) == "Adults", 0.8, 0.0)
    res = run_metareg(cols(("Study", names), ("Effect", y), ("SE", se), ("Who", g)), {"mods": ["Who"]})
    term = next(r for r in tab(res, "Meta-regression")["rows"] if r["label"].startswith("Who:"))
    assert term["label"] == "Who: Children vs Adults"
    assert term["cells"][0] < 0
    sub = tab(res, "Subgroups")
    assert [r["label"] for r in sub["rows"][:2]] == ["Adults", "Children"]
    assert val(sub, "P value") < 0.05


def test_subgroup_forest_has_one_row_per_group():
    names, y, se, x = made()
    g = ["A" if i < 8 else "B" for i in range(len(y))]
    res = run_metareg(cols(("Study", names), ("Effect", y), ("SE", se), ("Dose", x), ("Arm", g)), {"mods": ["Dose"], "subgroup": "Arm"})
    ch = tab(res, "Subgroups")["chart"]
    assert ch["kind"] == "forest" and len(ch["rows"]) == 2


def test_two_moderators_together():
    names, y, se, x = made()
    z = np.linspace(0, 1, len(y))
    res = run_metareg(cols(("Study", names), ("Effect", y), ("SE", se), ("Dose", x), ("Year", z)), {"mods": ["Dose", "Year"]})
    labels = [r["label"] for r in tab(res, "Meta-regression")["rows"]]
    assert labels == ["Intercept", "Dose", "Year"]
    fit = tab(res, "How well it fits")
    assert val(fit, "Numerator df") == 2


def test_ratios_are_fitted_on_the_log_scale():
    names, y, se, x = made()
    ratios = np.exp(y)
    res = run_metareg(cols(("Study", names), ("Ratio", ratios), ("SE", se), ("Dose", x)), {"mods": ["Dose"], "measure": "ratio"})
    ch = tab(res, "Bubble plot")["chart"]
    assert ch["log"] is True and ch["ref"] == 1.0
    assert all(p["y"] > 0 for p in ch["points"])


def test_too_few_studies_is_explained():
    with pytest.raises(ValueError, match="at least"):
        run_metareg(cols(("Study", ["a", "b"]), ("Effect", [1.0, 2.0]), ("SE", [0.2, 0.3]), ("Dose", [1.0, 2.0])), {"mods": ["Dose"]})


def test_values_carry_r2_and_the_omnibus_p():
    names, y, se, x = made(slope=2.0)
    res = run_metareg(cols(("Study", names), ("Effect", y), ("SE", se), ("Dose", x)), {"mods": ["Dose"]})
    v = res["values"]
    assert v["k"] == 16 and v["terms"] == 1
    assert v["r2"] > 50 and v["pMods"] < 0.05
