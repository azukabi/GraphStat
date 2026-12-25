import numpy as np
import pytest

from graphstat.escalation import crm_posterior, run_33, run_crm, run_escalation


def table(labels, risks, guess=None):
    cols = [{"title": "Dose", "values": [], "text": list(labels)},
            {"title": "Chance of harm", "values": [float(r) for r in risks]}]
    if guess:
        cols.append({"title": "Guess", "values": [float(g) for g in guess]})
    return {"columns": cols}


LABELS = ["10 mg", "20 mg", "40 mg", "80 mg", "160 mg"]
RISKS = [0.02, 0.06, 0.15, 0.28, 0.45]


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_a_safe_ladder_is_climbed_to_the_top():
    pick, treated, harmed, *_ = run_33([0.0, 0.0, 0.0], np.random.default_rng(1))
    assert pick == 2
    assert treated == 9
    assert harmed == 0


def test_a_dangerous_first_dose_ends_the_trial_with_no_dose():
    pick, treated, harmed, *_ = run_33([1.0, 1.0, 1.0], np.random.default_rng(1))
    assert pick is None
    assert treated == 3


def test_three_plus_three_adds_three_more_after_one_harm():
    rng = np.random.default_rng(5)
    picks = [run_33([0.3, 0.3, 0.3], rng)[1] for _ in range(50)]
    assert any(p in (6, 9, 12) for p in picks)


def test_the_crm_walks_up_and_stops_at_the_patient_limit():
    pick, treated, _h, _s, _hh, trace = run_crm([0.02, 0.06, 0.15, 0.28, 0.45], [0.05, 0.12, 0.25, 0.4, 0.55], 0.25, np.random.default_rng(2), most=24)
    assert treated == 24
    assert pick is not None
    assert all(t["level"] <= t["next"] + 4 for t in trace)


def test_the_crm_never_skips_a_dose_on_the_way_up():
    _p, _t, _h, _s, _hh, trace = run_crm([0.0] * 5, [0.05, 0.12, 0.25, 0.4, 0.55], 0.25, np.random.default_rng(3), most=30)
    levels = [t["level"] for t in trace]
    assert all(b - a <= 1 for a, b in zip(levels, levels[1:]))


def test_the_crm_gives_up_when_even_the_lowest_dose_harms_everyone():
    pick, *_ = run_crm([0.95] * 4, [0.05, 0.12, 0.25, 0.4], 0.25, np.random.default_rng(4), most=30)
    assert pick is None


def test_harm_seen_pushes_the_estimated_chance_up():
    grid = np.linspace(-3, 3, 81)
    prior = np.exp(-(grid ** 2) / (2 * 1.34 ** 2))
    prior = prior / prior.sum()
    sk = [0.05, 0.12, 0.25, 0.4]
    quiet, _ = crm_posterior(sk, np.array([6, 0, 0, 0]), np.array([0, 0, 0, 0]), grid, prior)
    nasty, _ = crm_posterior(sk, np.array([6, 0, 0, 0]), np.array([5, 0, 0, 0]), grid, prior)
    assert nasty < quiet  # a smaller beta means a steeper curve, so a higher chance of harm


def test_both_rules_are_run_and_compared():
    res = run_escalation(table(LABELS, RISKS), {"sims": 400})
    t = tab(res, "What each rule picks")
    assert val(t, "Dose closest to the target") == "80 mg"
    assert 0 <= val(t, "3 + 3 finds it this often") <= 100
    assert 0 <= val(t, "CRM finds it this often") <= 100


def test_the_crm_finds_the_right_dose_more_often_than_three_plus_three():
    res = run_escalation(table(LABELS, RISKS), {"sims": 800})
    assert res["values"]["crmRight"] > res["values"]["threeRight"]


def test_the_shares_add_up_to_every_trial():
    t = tab(run_escalation(table(LABELS, RISKS), {"sims": 400}), "What each rule picks")
    picked = [r["cells"][3] for r in t["rows"] if r["label"] in LABELS] + [val(t, "No dose (stopped early)", 3)]
    assert abs(sum(picked) - 100) < 1e-6


def test_what_it_costs_is_counted_for_both():
    t = tab(run_escalation(table(LABELS, RISKS), {"sims": 400, "mostPatients": 24}), "What it costs")
    treated = [r["cells"][0] for r in t["rows"] if r["label"] == "Patients treated"]
    assert len(treated) == 2
    assert treated[1] <= 24


def test_one_trial_of_each_is_written_out():
    t = tab(run_escalation(table(LABELS, RISKS), {"sims": 300}), "One trial of each")
    assert any(r["label"].startswith("Cohort 1 at ") for r in t["rows"])
    assert "A warning" in [r["label"] for r in t["rows"]]


def test_your_own_guesses_are_used_when_given():
    t = tab(run_escalation(table(LABELS, RISKS, guess=[0.04, 0.1, 0.2, 0.33, 0.5]), {"sims": 300}), "What each rule picks")
    assert val(t, "10 mg", 1) == 0.04


def test_guesses_that_do_not_rise_are_refused():
    with pytest.raises(ValueError, match="guessed chances must rise"):
        run_escalation(table(LABELS, RISKS, guess=[0.3, 0.2, 0.25, 0.4, 0.5]), {"sims": 200})


def test_a_chance_written_as_a_percentage_is_refused():
    with pytest.raises(ValueError, match="between 0 and 1"):
        run_escalation(table(LABELS, [2, 6, 15, 28, 45]), {"sims": 200})


def test_risks_out_of_order_are_refused():
    with pytest.raises(ValueError, match="must not fall as the dose rises"):
        run_escalation(table(LABELS, [0.02, 0.3, 0.15, 0.28, 0.45]), {"sims": 200})


def test_two_doses_are_refused():
    with pytest.raises(ValueError, match="at least three doses"):
        run_escalation(table(LABELS[:2], RISKS[:2]), {"sims": 200})
