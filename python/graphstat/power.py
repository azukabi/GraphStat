"""Power and sample size: how many subjects a study needs, or what power it has.

Designs:
  ttest2   unpaired t test       (difference between means, SD; unequal groups allowed)
  onemean  one group against a known value
  oneprop  one proportion against a known value
  regress  predictors added to a regression (effect size f²)
  paired   paired t test         (mean difference, SD of differences)
  anova1   one-way ANOVA         (group means, SD)
  prop2    two proportions       (p1, p2; normal approximation)
  logrank  survival, logrank     (hazard ratio, fraction with an event)
Power for t tests and ANOVA uses the noncentral t and F distributions.
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, row, row_cells


def _f(params, k, default=None):
    v = params.get(k, default)
    if v in (None, ""):
        if default is None:
            raise ValueError(f"Enter a value for {k}.")
        return default
    return float(v)


def _power_t(n, delta, sd, alpha, tails, paired, ratio=1.0):
    """Paired (or one-sample) with ratio ignored; unpaired with ratio = the second group over the first."""
    if n < 2:
        return 0.0
    if paired:
        df = n - 1
        nc = delta / sd * math.sqrt(n)
    else:
        n2 = max(2.0, n * ratio)
        df = n + n2 - 2
        nc = delta / sd * math.sqrt((n * n2) / (n + n2))
    if tails == 2:
        tc = stats.t.ppf(1 - alpha / 2, df)
        return float(stats.nct.sf(tc, df, nc) + stats.nct.cdf(-tc, df, nc))
    tc = stats.t.ppf(1 - alpha, df)
    return float(stats.nct.sf(tc, df, abs(nc)))


def _power_anova(n, means, sd, alpha):
    k = len(means)
    if n < 2:
        return 0.0
    m = np.asarray(means, float)
    lam = n * float(np.sum((m - m.mean()) ** 2)) / sd ** 2
    d1, d2 = k - 1, k * (n - 1)
    fc = stats.f.ppf(1 - alpha, d1, d2)
    return float(stats.ncf.sf(fc, d1, d2, lam))


def _power_prop(n, p1, p2, alpha, tails, ratio=1.0):
    pbar = (p1 + ratio * p2) / (1 + ratio)
    se0 = math.sqrt(pbar * (1 - pbar) * (1 + 1 / ratio) / n)
    se1 = math.sqrt((p1 * (1 - p1) + p2 * (1 - p2) / ratio) / n)
    z = stats.norm.ppf(1 - alpha / (2 if tails == 2 else 1))
    d = abs(p1 - p2)
    return float(stats.norm.cdf((d - z * se0) / se1)) if se1 > 0 else 1.0


def _power_logrank(n, hr, pevent, alpha, tails):
    # Schoenfeld: events d, equal allocation.
    d = 2 * n * pevent
    z = stats.norm.ppf(1 - alpha / (2 if tails == 2 else 1))
    return float(stats.norm.cdf(abs(math.log(hr)) * math.sqrt(d / 4) - z))


def _power_oneprop(n, p0, p1, alpha, tails):
    """One proportion against a value that is already known, by the normal approximation."""
    if n < 2 or p0 == p1:
        return 0.0
    z = stats.norm.ppf(1 - alpha / (2 if tails == 2 else 1))
    se0 = math.sqrt(p0 * (1 - p0) / n)
    se1 = math.sqrt(p1 * (1 - p1) / n)
    return float(stats.norm.cdf((abs(p1 - p0) - z * se0) / se1)) if se1 > 0 else 1.0


def _power_regress(n, f2, tested, total, alpha):
    """An F test of the predictors being added: lambda = f² n, as in Cohen."""
    df1 = max(1, int(tested))
    df2 = n - max(int(total), df1) - 1
    if df2 < 1 or f2 <= 0:
        return 0.0
    fc = stats.f.ppf(1 - alpha, df1, df2)
    return float(stats.ncf.sf(fc, df1, df2, f2 * n))


def _power_corr(n, r, alpha, tails):
    # Fisher z: z(r) * sqrt(n - 3) against the normal critical value.
    if n < 4:
        return 0.0
    z = stats.norm.ppf(1 - alpha / (2 if tails == 2 else 1))
    return float(stats.norm.cdf(abs(math.atanh(r)) * math.sqrt(n - 3) - z))


def _power_mcnemar(n, p10, p01, alpha, tails):
    # Connor (1987): n pairs, discordant proportions p10 and p01.
    pd_, d = p10 + p01, abs(p10 - p01)
    z = stats.norm.ppf(1 - alpha / (2 if tails == 2 else 1))
    den = math.sqrt(max(1e-300, pd_ - d * d))
    return float(stats.norm.cdf((d * math.sqrt(n) - z * math.sqrt(pd_)) / den))


def _power_rmanova(n, means, sd, rho, eps, alpha):
    # One group measured m times: noncentral F with lambda = n m f^2 / (1 - rho), sphericity epsilon.
    m = len(means)
    if n < 2:
        return 0.0
    mu = np.asarray(means, float)
    f2 = float(np.mean((mu - mu.mean()) ** 2)) / sd ** 2
    lam = n * m * f2 / (1 - rho) * eps
    d1, d2 = (m - 1) * eps, (n - 1) * (m - 1) * eps
    fc = stats.f.ppf(1 - alpha, d1, d2)
    return float(stats.ncf.sf(fc, d1, d2, lam))


def _p_event(rate, accrual, follow):
    # Exponential survival, entry spread evenly over the accrual time, then extra follow-up.
    if accrual <= 0:
        return 1 - math.exp(-rate * follow)
    return 1 - (math.exp(-rate * follow) - math.exp(-rate * (accrual + follow))) / (rate * accrual)


def _power_surv(n, median, hr, accrual, follow, ratio, alpha, tails):
    # Schoenfeld with unequal allocation: n in the control group, ratio * n in the other.
    lam1 = math.log(2) / median
    p1, p2 = _p_event(lam1, accrual, follow), _p_event(lam1 * hr, accrual, follow)
    d = n * p1 + ratio * n * p2
    z = stats.norm.ppf(1 - alpha / (2 if tails == 2 else 1))
    return float(stats.norm.cdf(abs(math.log(hr)) * math.sqrt(d * ratio / (1 + ratio) ** 2) - z))


def _solve_n(power_fn, target):
    lo, hi = 2, 4
    while power_fn(hi) < target:
        lo, hi = hi, hi * 2
        if hi > 10_000_000:
            raise ValueError("More than ten million subjects would be needed. Check the effect size.")
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if power_fn(mid) >= target:
            hi = mid
        else:
            lo = mid
    return hi if power_fn(lo) < target else lo


def run(data, params):
    design = params.get("design", "ttest2")
    alpha = _f(params, "alpha", 0.05)
    tails = int(params.get("tails", 2))
    find = params.get("find", "n")  # n | power
    if not 0 < alpha < 1:
        raise ValueError("Alpha must be between 0 and 1.")
    ratio = _f(params, "ratio", 1.0)
    if ratio <= 0:
        raise ValueError("The second group cannot be empty: give its size as a multiple of the first.")
    drop = _f(params, "dropout", 0.0) / 100.0
    if not 0 <= drop < 1:
        raise ValueError("Dropout is a percentage below 100.")
    names = {"ttest2": "Unpaired t test", "paired": "Paired t test", "onemean": "One group against a known value",
             "anova1": "One-way ANOVA", "prop2": "Compare two proportions", "oneprop": "One proportion against a known value",
             "regress": "Predictors added to a regression", "logrank": "Survival (logrank test)",
             "corr": "Correlation (Pearson r)", "mcnemar": "Paired proportions (McNemar)",
             "rmanova": "Repeated measures (one group, several times)", "rm2": "Two groups, each subject measured several times",
             "surv": "Survival from median survival, accrual and follow-up"}
    if design not in names:
        raise ValueError(f"Unknown design: {design}")
    rows = [row("Design", names[design], fmt="text"),
            row("Alpha", f"{alpha:g}", fmt="text")]
    # effect_key names the setting that "what could this size detect" solves for.
    effect_key = {"ttest2": "delta", "paired": "delta", "onemean": "delta", "prop2": "p2", "oneprop": "p1",
                  "regress": "f2", "corr": "r", "logrank": "hr", "surv": "hr", "mcnemar": "p10",
                  "anova1": None, "rmanova": None, "rm2": "delta"}[design]
    if design in ("ttest2", "paired", "onemean"):
        delta, sd = _f(params, "delta"), _f(params, "sd")
        if sd <= 0 or delta == 0:
            raise ValueError("Enter a difference other than zero and an SD above zero.")
        pf = lambda n, delta=delta: _power_t(n, delta, sd, alpha, tails, design != "ttest2", ratio)
        label = {"ttest2": "Difference to detect", "paired": "Mean difference to detect", "onemean": "Difference from the known value"}[design]
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"),
                 row(label, num(delta), fmt="sig4"),
                 row("SD" if design != "paired" else "SD of differences", num(sd), fmt="sig4"),
                 row("Effect size (d)", num(abs(delta) / sd), fmt="sig4")]
        if design == "ttest2" and ratio != 1:
            rows.append(row("Second group, as a multiple of the first", num(ratio), fmt="sig4"))
        unit = "per group" if design == "ttest2" else ("pairs" if design == "paired" else "subjects")
    elif design == "anova1":
        means = [float(v) for v in str(params.get("means", "")).replace(";", ",").split(",") if v.strip()]
        sd = _f(params, "sd")
        if len(means) < 2 or sd <= 0:
            raise ValueError("Enter at least two group means, separated by commas, and an SD above zero.")
        pf = lambda n: _power_anova(n, means, sd, alpha)
        m = np.asarray(means)
        rows += [row("Group means", ", ".join(f"{v:g}" for v in means), fmt="text"), row("SD", num(sd), fmt="sig4"),
                 row("Effect size (Cohen's f)", num(float(np.sqrt(np.mean((m - m.mean()) ** 2))) / sd), fmt="sig4")]
        unit = "per group"
    elif design == "prop2":
        p1, p2 = _f(params, "p1"), _f(params, "p2")
        if not (0 < p1 < 1 and 0 < p2 < 1) or p1 == p2:
            raise ValueError("Enter two different proportions between 0 and 1.")
        pf = lambda n, p2=p2: _power_prop(n, p1, p2, alpha, tails, ratio)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"),
                 row("Proportion, group 1", num(p1), fmt="sig4"), row("Proportion, group 2", num(p2), fmt="sig4")]
        if ratio != 1:
            rows.append(row("Second group, as a multiple of the first", num(ratio), fmt="sig4"))
        unit = "per group"
    elif design == "oneprop":
        p0, p1 = _f(params, "p0"), _f(params, "p1")
        if not (0 < p0 < 1 and 0 < p1 < 1) or p0 == p1:
            raise ValueError("Enter two different proportions between 0 and 1: the known one and the one to detect.")
        pf = lambda n, p1=p1: _power_oneprop(n, p0, p1, alpha, tails)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"),
                 row("Known proportion", num(p0), fmt="sig4"), row("Proportion to detect", num(p1), fmt="sig4")]
        unit = "subjects"
    elif design == "regress":
        f2 = _f(params, "f2", 0.15)
        tested = int(_f(params, "tested", 1))
        total = int(_f(params, "predictors", tested))
        if f2 <= 0 or tested < 1 or total < tested:
            raise ValueError("Enter an effect size f² above zero, at least one predictor tested, and a model holding at least that many.")
        pf = lambda n, f2=f2: _power_regress(n, f2, tested, total, alpha)
        rows += [row("Effect size f² of the predictors tested", num(f2), fmt="sig4"),
                 row("Predictors tested", tested, fmt="int"), row("Predictors in the model", total, fmt="int"),
                 row("As a share of the variance", num(f2 / (1 + f2)), fmt="sig4")]
        unit = "subjects"
    elif design == "logrank":
        hr, pev = _f(params, "hr"), _f(params, "pevent")
        if hr <= 0 or hr == 1 or not 0 < pev <= 1:
            raise ValueError("Enter a hazard ratio other than 1, and the fraction of subjects with an event (0 to 1).")
        pf = lambda n, hr=hr: _power_logrank(n, hr, pev, alpha, tails)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"),
                 row("Hazard ratio", num(hr), fmt="sig4"), row("Fraction with an event", num(pev), fmt="sig4")]
        unit = "per group"
    elif design == "corr":
        r = _f(params, "r")
        if not 0 < abs(r) < 1:
            raise ValueError("Enter a correlation between -1 and 1, other than 0.")
        pf = lambda n, r=r: _power_corr(n, r, alpha, tails)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"), row("Correlation to detect (r)", num(r), fmt="sig4")]
        unit = "subjects"
    elif design == "mcnemar":
        p10, p01 = _f(params, "p10"), _f(params, "p01")
        if not (0 <= p10 < 1 and 0 <= p01 < 1) or p10 == p01 or p10 + p01 > 1:
            raise ValueError("Enter two different proportions of discordant pairs (0 to 1, adding up to at most 1).")
        pf = lambda n, p10=p10: _power_mcnemar(n, p10, p01, alpha, tails)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"),
                 row("Pairs positive then negative", num(p10), fmt="sig4"), row("Pairs negative then positive", num(p01), fmt="sig4")]
        unit = "pairs"
    elif design == "rmanova":
        means = [float(v) for v in str(params.get("rmmeans", params.get("means", ""))).replace(";", ",").split(",") if v.strip()]
        sd, rho, eps = _f(params, "sd"), _f(params, "rho", 0.5), _f(params, "eps", 1.0)
        if len(means) < 2 or sd <= 0 or not -1 < rho < 1 or not 0 < eps <= 1:
            raise ValueError("Enter the mean at each time (at least two), an SD above zero, a correlation between -1 and 1 and a sphericity epsilon from 0 to 1.")
        pf = lambda n: _power_rmanova(n, means, sd, rho, eps, alpha)
        m = np.asarray(means)
        rows += [row("Mean at each time", ", ".join(f"{v:g}" for v in means), fmt="text"), row("SD", num(sd), fmt="sig4"),
                 row("Correlation between repeated readings", num(rho), fmt="sig4"), row("Sphericity (epsilon)", num(eps), fmt="sig4"),
                 row("Effect size (Cohen's f)", num(float(np.sqrt(np.mean((m - m.mean()) ** 2))) / sd), fmt="sig4")]
        unit = "subjects"
    elif design == "rm2":
        delta, sd, reps, rho = _f(params, "delta"), _f(params, "sd"), int(_f(params, "reps", 3)), _f(params, "rho", 0.5)
        if sd <= 0 or delta == 0 or reps < 1 or not 0 <= rho < 1:
            raise ValueError("Enter a difference other than zero, an SD above zero, at least one reading per subject and a correlation from 0 to 1.")
        sd_eff = sd * math.sqrt((1 + (reps - 1) * rho) / reps)
        pf = lambda n, delta=delta: _power_t(n, delta, sd_eff, alpha, tails, False, ratio)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"), row("Difference between group means", num(delta), fmt="sig4"),
                 row("SD of one reading", num(sd), fmt="sig4"), row("Readings per subject", reps, fmt="int"),
                 row("Correlation between readings", num(rho), fmt="sig4"), row("SD of a subject's mean", num(sd_eff), fmt="sig4")]
        unit = "per group"
    elif design == "surv":
        median, hr = _f(params, "median"), _f(params, "hr")
        accrual, follow, ratio = _f(params, "accrual", 12), _f(params, "follow", 12), _f(params, "ratio", 1)
        if median <= 0 or hr <= 0 or hr == 1 or accrual < 0 or follow < 0 or accrual + follow <= 0 or ratio <= 0:
            raise ValueError("Enter a median survival above zero, a hazard ratio other than 1, accrual and follow-up times, and an allocation ratio above zero.")
        pf = lambda n, hr=hr: _power_surv(n, median, hr, accrual, follow, ratio, alpha, tails)
        lam1 = math.log(2) / median
        p1, p2 = _p_event(lam1, accrual, follow), _p_event(lam1 * hr, accrual, follow)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"), row("Median survival, control group", num(median), fmt="sig4"),
                 row("Hazard ratio", num(hr), fmt="sig4"), row("Median survival, other group", num(median / hr), fmt="sig4"),
                 row("Accrual time", num(accrual), fmt="sig4"), row("Extra follow-up", num(follow), fmt="sig4"),
                 row("Allocation (other : control)", f"{ratio:g} : 1", fmt="text"),
                 row("Chance of an event, control group", num(p1), fmt="sig4"), row("Chance of an event, other group", num(p2), fmt="sig4")]
        unit = "in the control group"
    else:
        raise ValueError(f"Unknown design: {design}")

    values = {}
    total_of = lambda n: (
        int(math.ceil(n + n * ratio)) if design in ("ttest2", "prop2") else
        int(math.ceil(n + n * ratio)) if design == "surv" else
        n * len([v for v in str(params.get("means", "")).replace(";", ",").split(",") if v.strip()]) if design == "anova1" else
        int(math.ceil(n + n * ratio)) if design == "rm2" else
        2 * n if design == "logrank" else n
    )
    if find == "n":
        target = _f(params, "power", 0.8)
        if not 0 < target < 1:
            raise ValueError("Power must be between 0 and 1.")
        n = _solve_n(pf, target)
        rows += [row("Result", section=True), row("Desired power", f"{target * 100:g}%", fmt="text"),
                 row(f"Sample size ({unit})", n, fmt="int"), row("Actual power with that size", f"{pf(n) * 100:.1f}%", fmt="text")]
        if design in ("ttest2", "prop2", "rm2") and ratio != 1:
            rows.append(row("Second group", int(math.ceil(n * ratio)), fmt="int"))
        if design == "logrank":
            rows.append(row("Events needed (total)", int(math.ceil(2 * n * _f(params, "pevent"))), fmt="int"))
        if design == "surv":
            rows.append(row("Other group", int(math.ceil(ratio * n)), fmt="int"))
            rows.append(row("Events expected (total)", int(math.ceil(n * p1 + ratio * n * p2)), fmt="int"))
        rows.append(row("Total to study", total_of(n), fmt="int"))
        if drop:
            rows.append(row(f"Recruit, to allow for {drop * 100:g}% dropout", int(math.ceil(total_of(n) / (1 - drop))), fmt="int"))
        values.update({"n": n, "power": pf(n), "total": total_of(n)})
    elif find == "power":
        n = int(_f(params, "n"))
        if n < 2:
            raise ValueError("Enter a sample size of at least 2.")
        pw = pf(n)
        rows += [row("Result", section=True), row(f"Sample size ({unit})", n, fmt="int"), row("Power", f"{pw * 100:.1f}%", fmt="text"),
                 row("In plain words", f"About {pw * 100:.0f} studies in 100 like this would find the effect, if it is really there.", fmt="text"),
                 row("Total to study", total_of(n), fmt="int")]
        values.update({"n": n, "power": pw, "total": total_of(n)})
    else:
        # What could a study of this size see? The smallest effect that reaches the power asked for.
        n = int(_f(params, "n"))
        target = _f(params, "power", 0.8)
        if n < 2:
            raise ValueError("Enter a sample size of at least 2.")
        if effect_key is None:
            raise ValueError("This design is described by a set of means, so there is no single effect to solve for. Ask for the power of a size instead.")
        got = _detectable(pf, n, target, design, params)
        rows += [row("Result", section=True), row(f"Sample size ({unit})", n, fmt="int"),
                 row("Power asked for", f"{target * 100:g}%", fmt="text")]
        if got is None:
            rows.append(row("Smallest effect it could see", "No effect in range reaches that power at this size.", fmt="text"))
        else:
            rows += [row("Smallest effect it could see", num(got), fmt="sig4"),
                     row("In plain words", f"An effect smaller than this would be missed more often than {100 - target * 100:.0f} times in 100 by a study this size. "
                                           f"This is the honest question to ask of a study that found nothing; power worked out from the result it got says nothing new.", fmt="text")]
        values.update({"n": n, "power": target, "detect": num(got)})
    base = values.get("n") or 20
    top = max(8, int(base * 2.2))
    xs = sorted(set(int(round(v)) for v in np.linspace(2, top, 60)))
    curve = {"kind": "curves", "yLabel": "Power (%)", "curves": [{"title": "Power", "x": xs, "y": [100 * pf(v) for v in xs]}],
             "points": [{"title": "This design", "x": [base], "y": [100 * pf(base)]}],
             "xRange": [0, None], "yRange": [0, 100]}
    values["curve"] = curve
    tabs = [{"title": "Power and sample size", "columns": ["", ""], "rows": rows, "chart": curve}]

    # The same question at a few effect sizes, so a plan can be seen whole before it is fixed.
    if effect_key is not None:
        here = _f(params, effect_key, 0.0)
        grid = [row("If the effect turned out to be…", section=True)]
        for f in (0.5, 0.75, 1.0, 1.5, 2.0):
            v = _scaled(design, effect_key, here, f, params)
            if v is None:
                continue
            try:
                n80 = _solve_n(lambda n, v=v: pf(n, v), 0.8)
                n90 = _solve_n(lambda n, v=v: pf(n, v), 0.9)
            except ValueError:
                n80 = n90 = None
            grid.append(row_cells(f"{v:.4g}", [n80, n90, num(pf(base, v))], ["int", "int", "sig4"]))
        tabs.append({"title": "At other effect sizes", "columns": [_effect_name(design), f"For 80% power ({unit})", f"For 90% power ({unit})", f"Power at {base}"], "rows": grid})

    tabs.append({"title": "How to say it", "columns": ["", ""], "rows": [
        row("A sentence for the protocol", _sentence(names[design], unit, values, total_of, alpha, tails, drop), fmt="text"),
        row("A warning worth keeping", "Power worked out after the event, from the result the study got, adds nothing: a study that found nothing always has low power by that sum. Ask instead what effect the size could have seen.", fmt="text"),
    ]})
    return {"tabs": tabs, "values": values}


def _effect_name(design):
    return {"ttest2": "Difference between means", "paired": "Mean difference", "onemean": "Difference from the known value",
            "prop2": "Proportion in group 2", "oneprop": "Proportion to detect", "regress": "Effect size f²",
            "corr": "Correlation", "logrank": "Hazard ratio", "surv": "Hazard ratio", "mcnemar": "Pairs positive then negative",
            "rm2": "Difference between group means"}.get(design, "Effect")


def _scaled(design, key, here, factor, params):
    """The effect multiplied by a factor, kept inside the range the design allows."""
    v = here * factor
    if key in ("p1", "p2", "p10", "p01"):
        if not 0 < v < 1:
            return None
    if key == "hr" and (v <= 0 or abs(v - 1) < 1e-9):
        return None
    if key == "p2" and abs(v - _f(params, "p1", 0.5)) < 1e-9:
        return None
    return v


def _detectable(pf, n, target, design, params):
    """Solve the power curve the other way round: the effect that this size would just see."""
    lo_hi = {"hr": (1e-3, 0.999), "p2": None, "p1": None, "p10": None, "corr": (1e-4, 0.999)}
    if design in ("logrank", "surv"):
        lo, hi = 1e-3, 0.999
        if _f(params, "hr", 0.5) > 1:
            lo, hi = 1.001, 1000.0
    elif design == "corr":
        lo, hi = 1e-4, 0.999
    elif design == "prop2":
        p1 = _f(params, "p1", 0.5)
        lo, hi = (p1 + 1e-6, 0.999) if _f(params, "p2", 0.6) > p1 else (1e-6, p1 - 1e-6)
    elif design == "oneprop":
        p0 = _f(params, "p0", 0.5)
        lo, hi = (p0 + 1e-6, 0.999) if _f(params, "p1", 0.6) > p0 else (1e-6, p0 - 1e-6)
    elif design == "mcnemar":
        p01 = _f(params, "p01", 0.08)
        lo, hi = (p01 + 1e-6, 0.999 - p01) if _f(params, "p10", 0.2) > p01 else (1e-6, max(1e-6, p01 - 1e-6))
    else:
        lo, hi = 1e-9, abs(_f(params, "delta", 1.0) or 1.0) * 200 + 100 if design != "regress" else 50.0
    f = lambda v: pf(n, v) - target
    try:
        if f(lo) * f(hi) > 0:
            return None
        return float(optimize.brentq(f, lo, hi))
    except (ValueError, ZeroDivisionError):
        return None


def _sentence(design_name, unit, values, total_of, alpha, tails, drop):
    n = values.get("n")
    pw = values.get("power") or 0
    if values.get("detect") is not None:
        return (f"{design_name}: with {n} {unit}, the smallest effect this study could detect at {pw * 100:.0f}% power "
                f"and a {tails}-sided alpha of {alpha:g} is {values['detect']:.4g}.")
    tail = f" Allowing for {drop * 100:g}% dropout, {int(math.ceil(total_of(n) / (1 - drop)))} would be recruited." if drop and n else ""
    return (f"{design_name}: a sample of {total_of(n)} ({n} {unit}) gives {pw * 100:.0f}% power at a "
            f"{tails}-sided alpha of {alpha:g}.{tail}")
