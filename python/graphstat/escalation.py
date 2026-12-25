"""0.34: dose escalation — the 3+3 rule and the continual reassessment method.

Before a first-in-human trial starts you can only choose the rule you will follow. This runs both of
the usual rules against doses whose true chance of harm you state, many times over, and shows what
each rule would pick, how many people it would treat, and how many would be harmed along the way.

  3 + 3    three patients at a dose; one harmed means three more; two harmed means stop and step
           back. Simple, needs no computer at the bedside, and is known to pick low.
  CRM      a one-parameter model updated after every cohort, aiming at the dose whose chance of
           harm is closest to the target you set.
"""
import math

import numpy as np

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"dose": "Dose", "risk": "Chance of harm", "skeleton": "Guess"}


def run_33(truth, rng, cohort=3):
    """One 3+3 trial. Returns the dose picked (or None), how many were treated and how many were harmed."""
    k = len(truth)
    seen = np.zeros(k, int)
    harmed = np.zeros(k, int)
    level = 0
    stopped_at = None
    while level < k:
        first = int(rng.binomial(cohort, truth[level]))
        seen[level] += cohort
        harmed[level] += first
        if first == 0:
            level += 1
            continue
        if first == 1:
            more = int(rng.binomial(cohort, truth[level]))
            seen[level] += cohort
            harmed[level] += more
            if first + more <= 1:
                level += 1
                continue
        stopped_at = level
        break
    if stopped_at is None:
        pick = k - 1
    else:
        pick = None
        for d in range(stopped_at - 1, -1, -1):
            if seen[d] >= 2 * cohort:
                pick = d
                break
            if seen[d] >= cohort and harmed[d] == 0:
                pick = d
                break
    return pick, int(seen.sum()), int(harmed.sum()), seen, harmed


def crm_posterior(skeleton, level_seen, level_harmed, grid, prior, powers=None):
    """Posterior mean of beta under the power model, by quadrature over a grid."""
    sk = np.asarray(skeleton, float)
    # P[i, d] is the chance of harm at dose d when beta is grid[i]: the whole grid at once.
    P = np.clip(sk[None, :] ** np.exp(grid)[:, None] if powers is None else powers, 1e-9, 1 - 1e-9)
    log_lik = level_harmed[None, :] * np.log(P) + (level_seen - level_harmed)[None, :] * np.log(1 - P)
    ll = log_lik.sum(axis=1)
    w = prior * np.exp(ll - ll.max())
    w = w / np.sum(w)
    return float(np.sum(w * grid)), w


def run_crm(truth, skeleton, target, rng, cohort=3, most=30, no_skip=True):
    """One CRM trial."""
    k = len(truth)
    seen = np.zeros(k, int)
    harmed = np.zeros(k, int)
    grid = np.linspace(-3.0, 3.0, 81)
    prior = np.exp(-(grid ** 2) / (2 * 1.34 ** 2))
    prior = prior / prior.sum()
    powers = np.clip(np.asarray(skeleton, float)[None, :] ** np.exp(grid)[:, None], 1e-9, 1 - 1e-9)
    level = 0
    trace = []
    while seen.sum() < most:
        hits = int(rng.binomial(cohort, truth[level]))
        seen[level] += cohort
        harmed[level] += hits
        beta, w = crm_posterior(skeleton, seen, harmed, grid, prior, powers)
        est = np.asarray(skeleton, float) ** math.exp(beta)
        want = int(np.argmin(np.abs(est - target)))
        trace.append({"level": level, "harmed": hits, "of": cohort, "next": want, "est": [float(v) for v in est]})
        if no_skip:
            want = min(want, level + 1)
        if est[0] > target + 0.25 and seen[0] >= 2 * cohort:
            return None, int(seen.sum()), int(harmed.sum()), seen, harmed, trace
        level = want
    beta, _ = crm_posterior(skeleton, seen, harmed, grid, prior, powers)
    est = np.asarray(skeleton, float) ** math.exp(beta)
    pick = int(np.argmin(np.abs(est - target)))
    return pick, int(seen.sum()), int(harmed.sum()), seen, harmed, trace


def run_escalation(data, params):
    """Run both rules many times against doses whose true chance of harm you state."""
    found, n_rows, _ = read_columns(data, params, ROLES, required=["dose", "risk"])
    target = float(params.get("target", 0.25))
    cohort = max(1, min(int(params.get("cohort", 3)), 6))
    most = max(6, min(int(params.get("mostPatients", 30)), 120))
    sims = max(200, min(int(params.get("sims", 1000)), 20000))
    rng = np.random.default_rng(int(params.get("seed", 23)))

    labels, truth, skeleton = [], [], []
    for i in range(n_rows):
        r = num_at(found, "risk", i)
        if r is None:
            continue
        d = text_at(found, "dose", i)
        labels.append(d if d else f"Dose {len(labels) + 1}")
        truth.append(float(r))
        s = num_at(found, "skeleton", i) if found.get("skeleton") is not None else None
        skeleton.append(float(s) if s is not None else None)
    k = len(truth)
    if k < 3:
        raise ValueError("This needs at least three doses, each with the chance of harm you want to assume.")
    if any(not (0 <= t <= 1) for t in truth):
        raise ValueError("The chance of harm must be between 0 and 1. Write 0.25 for a quarter, not 25.")
    if any(truth[i] > truth[i + 1] for i in range(k - 1)):
        raise ValueError("The chance of harm must not fall as the dose rises. Put the doses in order, lowest first.")
    if all(s is not None for s in skeleton):
        sk = [float(s) for s in skeleton]
    else:
        # A sensible default skeleton: the target in the middle, spreading out by a fixed step.
        mid = (k - 1) // 2
        sk = [float(min(0.95, max(0.01, target + 0.08 * (i - mid)))) for i in range(k)]
    if any(sk[i] >= sk[i + 1] for i in range(k - 1)):
        raise ValueError("The guessed chances must rise with the dose.")

    true_best = int(np.argmin([abs(t - target) for t in truth]))
    counts = {"3+3": np.zeros(k + 1), "CRM": np.zeros(k + 1)}
    patients = {"3+3": [], "CRM": []}
    harms = {"3+3": [], "CRM": []}
    over = {"3+3": [], "CRM": []}
    for _ in range(sims):
        pick, n_pat, n_harm, seen, _h = run_33(truth, rng, cohort)
        counts["3+3"][pick if pick is not None else k] += 1
        patients["3+3"].append(n_pat)
        harms["3+3"].append(n_harm)
        over["3+3"].append(float(np.sum(seen[true_best + 1 :])) / max(1, n_pat))
        pick, n_pat, n_harm, seen, _h, _t = run_crm(truth, sk, target, rng, cohort, most)
        counts["CRM"][pick if pick is not None else k] += 1
        patients["CRM"].append(n_pat)
        harms["CRM"].append(n_harm)
        over["CRM"].append(float(np.sum(seen[true_best + 1 :])) / max(1, n_pat))

    pick_rows = []
    for i in range(k):
        pick_rows.append(row_cells(labels[i], [num(truth[i]), num(sk[i]), num(float(100 * counts["3+3"][i] / sims)),
                                               num(float(100 * counts["CRM"][i] / sims)),
                                               "the right answer" if i == true_best else ""],
                                   ["sig2", "sig2", "pct", "pct", "text"]))
    pick_rows += [
        row_cells("No dose (stopped early)", [None, None, num(float(100 * counts["3+3"][k] / sims)), num(float(100 * counts["CRM"][k] / sims))],
                  ["text", "text", "pct", "pct"]),
        row("What it comes to", section=True),
        row("Dose closest to the target", labels[true_best], fmt="text"),
        row("3 + 3 finds it this often", num(float(100 * counts["3+3"][true_best] / sims)), fmt="pct"),
        row("CRM finds it this often", num(float(100 * counts["CRM"][true_best] / sims)), fmt="pct"),
        row("Target chance of harm", num(target), fmt="sig2"),
        row("Trials simulated", sims, fmt="int"),
        row("Reading it", "Each row is a dose. The two percentage columns are how often each rule ends up recommending that dose, "
                          "over trials run against the chances of harm you typed. The rule that lands on the right dose more often, "
                          "without treating more people above it, is the better rule for this setting.", fmt="text"),
    ]
    chart = {"kind": "bars", "title": "How often each dose is chosen (CRM)",
             "bars": [{"label": labels[i], "value": float(100 * counts["CRM"][i] / sims)} for i in range(k)]}

    cost_rows = []
    for name in ("3+3", "CRM"):
        cost_rows.append(row(name, section=True))
        cost_rows.append(row_cells("Patients treated", [num(float(np.mean(patients[name]))), num(float(np.percentile(patients[name], 90)))], ["sig4", "sig4"]))
        cost_rows.append(row_cells("Patients harmed", [num(float(np.mean(harms[name]))), num(float(np.percentile(harms[name], 90)))], ["sig4", "sig4"]))
        cost_rows.append(row_cells("Share treated above the right dose", [num(float(100 * np.mean(over[name])))], ["pct"]))
        cost_rows.append(row_cells("Share of trials recommending no dose", [num(float(100 * counts[name][k] / sims))], ["pct"]))
    cost_rows.append(row("Reading it", "A rule that stops early harms fewer people but often picks a dose below the right one, "
                                       "which wastes the next trial. Weigh the two columns together, not one at a time.", fmt="text"))

    # One trial of each, written out step by step.
    trace_rng = np.random.default_rng(int(params.get("seed", 23)) + 1)
    pick33, pat33, harm33, seen33, h33 = run_33(truth, trace_rng, cohort)
    pickc, patc, harmc, seenc, hc, trace = run_crm(truth, sk, target, trace_rng, cohort, most)
    one_rows = [row("One 3 + 3 trial", section=True)]
    for i in range(k):
        if seen33[i]:
            one_rows.append(row_cells(labels[i], [int(seen33[i]), int(h33[i])], ["int", "int"]))
    one_rows.append(row("It recommended", labels[pick33] if pick33 is not None else "no dose", fmt="text"))
    one_rows.append(row("One CRM trial", section=True))
    for step, t in enumerate(trace, start=1):
        one_rows.append(row_cells(f"Cohort {step} at {labels[t['level']]}", [f"{t['harmed']} of {t['of']} harmed", labels[t["next"]]], ["text", "text"]))
    one_rows.append(row("It recommended", labels[pickc] if pickc is not None else "no dose", fmt="text"))
    one_rows.append(row("Patients", f"{pat33} in the 3 + 3 trial, {patc} in the CRM trial", fmt="text"))
    one_rows.append(row("A warning", "One trial proves nothing: these two are shown so you can see how each rule moves, "
                                     "not to compare them. The table above is the comparison.", fmt="text"))

    return {"tabs": [
        {"title": "What each rule picks", "columns": ["Dose", "True chance of harm", "Guess used by CRM", "3 + 3 picks it", "CRM picks it", ""], "rows": pick_rows, "chart": chart},
        {"title": "What it costs", "columns": ["", "Average", "9 trials in 10 below"], "rows": cost_rows},
        {"title": "One trial of each", "columns": ["", "Treated", "Harmed"], "rows": one_rows},
    ], "values": {"best": labels[true_best], "crmRight": num(float(100 * counts["CRM"][true_best] / sims)),
                  "threeRight": num(float(100 * counts["3+3"][true_best] / sims)), "doses": k, "sims": sims}}
