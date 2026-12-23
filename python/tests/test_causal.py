import numpy as np
import pytest

from graphstat import run


def make(n=400, effect=3.0, seed=12):
    rng = np.random.default_rng(seed)
    age = rng.normal(55, 10, n)
    sev = rng.normal(5, 1.5, n)
    sex = ["M" if v else "F" for v in rng.integers(0, 2, n)]
    p = 1 / (1 + np.exp(-(-6 + 0.07 * age + 0.45 * sev)))
    t = (rng.random(n) < p).astype(int)
    y = 10 + 0.2 * age + 1.5 * sev + effect * t + rng.normal(0, 3, n)
    return {"columns": [
        {"title": "Treatment", "text": ["Treated" if v else "Control" for v in t]},
        {"title": "Outcome", "values": list(y)},
        {"title": "Age", "values": list(age)},
        {"title": "Severity", "values": list(sev)},
        {"title": "Sex", "text": sex}]}


PARAMS = {"treatment": "Treatment", "outcome": "Outcome", "covariates": ["Age", "Severity", "Sex"]}


def test_matching_balances_and_recovers_the_effect():
    r = run("propensity", make(), dict(PARAMS, method="match"))
    v = r["values"]
    assert v["treated"] == "Treated"
    assert v["badBefore"] >= 2 and v["badAfter"] < v["badBefore"]
    eff = v["effect"]
    assert 2.0 < eff["diff"] < 4.5
    assert eff["lo"] < 3.0 < eff["hi"]


def test_weighting_recovers_the_effect():
    v = run("propensity", make(), dict(PARAMS, method="weight"))["values"]
    assert 2.0 < v["effect"]["diff"] < 4.5


def test_the_unadjusted_difference_is_biased():
    """Without any adjustment the gap is clearly bigger than the real effect, which is why the
    balanced comparison is worth doing."""
    d = make()
    y = np.array(d["columns"][1]["values"])
    t = np.array([1 if s == "Treated" else 0 for s in d["columns"][0]["text"]])
    raw = y[t == 1].mean() - y[t == 0].mean()
    assert raw > 4.5


def test_balance_table_and_score_tab():
    r = run("propensity", make(), dict(PARAMS, method="match"))
    titles = [t["title"] for t in r["tabs"]]
    assert titles[:2] == ["Propensity score", "Balance"]
    assert r["tabs"][0]["chart"]["kind"] == "histogram"
    names = [b["name"] for b in r["values"]["balance"]]
    assert "Age" in names and any(n.startswith("Sex[") for n in names)


def test_a_binary_outcome_gives_a_risk_difference():
    rng = np.random.default_rng(3)
    n = 500
    age = rng.normal(50, 12, n)
    p = 1 / (1 + np.exp(-(-5 + 0.09 * age)))
    t = (rng.random(n) < p).astype(int)
    py = 1 / (1 + np.exp(-(-3 + 0.04 * age + 0.8 * t)))
    y = (rng.random(n) < py).astype(int)
    data = {"columns": [
        {"title": "Group", "text": ["Treated" if v else "Control" for v in t]},
        {"title": "Cured", "text": ["Yes" if v else "No" for v in y]},
        {"title": "Age", "values": list(age)}]}
    v = run("propensity", data, {"treatment": "Group", "outcome": "Cured", "covariates": ["Age"], "method": "weight"})["values"]
    assert v["effect"]["rr"] > 1
    assert 0 < v["effect"]["treated"] < 1


def test_a_caliper_can_leave_treated_rows_unmatched():
    v = run("propensity", make(), dict(PARAMS, method="match", caliper=0.001))["values"]
    assert v["unmatched"] > 0


def test_two_groups_are_required():
    d = make(n=60)
    d["columns"][0]["text"] = ["A", "B", "C"] * 20
    with pytest.raises(ValueError, match="exactly two values"):
        run("propensity", d, dict(PARAMS, method="match"))


def test_tiny_groups_are_refused():
    d = make(n=10)
    d["columns"][0]["text"] = ["Treated"] * 2 + ["Control"] * 8
    with pytest.raises(ValueError, match="at least three"):
        run("propensity", d, dict(PARAMS, method="match"))
