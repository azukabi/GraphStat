"""Power and sample size: how many subjects a study needs, or what power it has.

Designs:
  ttest2   unpaired t test       (difference between means, SD)
  paired   paired t test         (mean difference, SD of differences)
  anova1   one-way ANOVA         (group means, SD)
  prop2    two proportions       (p1, p2; normal approximation)
  logrank  survival, logrank     (hazard ratio, fraction with an event)
Power for t tests and ANOVA uses the noncentral t and F distributions.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row


def _f(params, k, default=None):
    v = params.get(k, default)
    if v in (None, ""):
        if default is None:
            raise ValueError(f"Enter a value for {k}.")
        return default
    return float(v)


def _power_t(n, delta, sd, alpha, tails, paired):
    if n < 2:
        return 0.0
    if paired:
        df = n - 1
        nc = delta / sd * math.sqrt(n)
    else:
        df = 2 * n - 2
        nc = delta / sd * math.sqrt(n / 2)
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


def _power_prop(n, p1, p2, alpha, tails):
    pbar = (p1 + p2) / 2
    se0 = math.sqrt(2 * pbar * (1 - pbar) / n)
    se1 = math.sqrt((p1 * (1 - p1) + p2 * (1 - p2)) / n)
    z = stats.norm.ppf(1 - alpha / (2 if tails == 2 else 1))
    d = abs(p1 - p2)
    return float(stats.norm.cdf((d - z * se0) / se1)) if se1 > 0 else 1.0


def _power_logrank(n, hr, pevent, alpha, tails):
    # Schoenfeld: events d, equal allocation.
    d = 2 * n * pevent
    z = stats.norm.ppf(1 - alpha / (2 if tails == 2 else 1))
    return float(stats.norm.cdf(abs(math.log(hr)) * math.sqrt(d / 4) - z))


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
    rows = [row("Design", {"ttest2": "Unpaired t test", "paired": "Paired t test", "anova1": "One-way ANOVA",
                           "prop2": "Compare two proportions", "logrank": "Survival (logrank test)",
                           "corr": "Correlation (Pearson r)", "mcnemar": "Paired proportions (McNemar)",
                           "rmanova": "Repeated measures (one group, several times)", "rm2": "Two groups, each subject measured several times",
                           "surv": "Survival from median survival, accrual and follow-up"}[design], fmt="text"),
            row("Alpha", f"{alpha:g}", fmt="text")]
    if design in ("ttest2", "paired"):
        delta, sd = _f(params, "delta"), _f(params, "sd")
        if sd <= 0 or delta == 0:
            raise ValueError("Enter a difference other than zero and an SD above zero.")
        pf = lambda n: _power_t(n, delta, sd, alpha, tails, design == "paired")
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"),
                 row("Difference to detect" if design == "ttest2" else "Mean difference to detect", num(delta), fmt="sig4"),
                 row("SD" if design == "ttest2" else "SD of differences", num(sd), fmt="sig4"),
                 row("Effect size (d)", num(abs(delta) / sd), fmt="sig4")]
        unit = "per group" if design == "ttest2" else "pairs"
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
        pf = lambda n: _power_prop(n, p1, p2, alpha, tails)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"),
                 row("Proportion, group 1", num(p1), fmt="sig4"), row("Proportion, group 2", num(p2), fmt="sig4")]
        unit = "per group"
    elif design == "logrank":
        hr, pev = _f(params, "hr"), _f(params, "pevent")
        if hr <= 0 or hr == 1 or not 0 < pev <= 1:
            raise ValueError("Enter a hazard ratio other than 1, and the fraction of subjects with an event (0 to 1).")
        pf = lambda n: _power_logrank(n, hr, pev, alpha, tails)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"),
                 row("Hazard ratio", num(hr), fmt="sig4"), row("Fraction with an event", num(pev), fmt="sig4")]
        unit = "per group"
    elif design == "corr":
        r = _f(params, "r")
        if not 0 < abs(r) < 1:
            raise ValueError("Enter a correlation between -1 and 1, other than 0.")
        pf = lambda n: _power_corr(n, r, alpha, tails)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"), row("Correlation to detect (r)", num(r), fmt="sig4")]
        unit = "subjects"
    elif design == "mcnemar":
        p10, p01 = _f(params, "p10"), _f(params, "p01")
        if not (0 <= p10 < 1 and 0 <= p01 < 1) or p10 == p01 or p10 + p01 > 1:
            raise ValueError("Enter two different proportions of discordant pairs (0 to 1, adding up to at most 1).")
        pf = lambda n: _power_mcnemar(n, p10, p01, alpha, tails)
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
        pf = lambda n: _power_t(n, delta, sd_eff, alpha, tails, False)
        rows += [row("Tails", "Two" if tails == 2 else "One", fmt="text"), row("Difference between group means", num(delta), fmt="sig4"),
                 row("SD of one reading", num(sd), fmt="sig4"), row("Readings per subject", reps, fmt="int"),
                 row("Correlation between readings", num(rho), fmt="sig4"), row("SD of a subject's mean", num(sd_eff), fmt="sig4")]
        unit = "per group"
    elif design == "surv":
        median, hr = _f(params, "median"), _f(params, "hr")
        accrual, follow, ratio = _f(params, "accrual", 12), _f(params, "follow", 12), _f(params, "ratio", 1)
        if median <= 0 or hr <= 0 or hr == 1 or accrual < 0 or follow < 0 or accrual + follow <= 0 or ratio <= 0:
            raise ValueError("Enter a median survival above zero, a hazard ratio other than 1, accrual and follow-up times, and an allocation ratio above zero.")
        pf = lambda n: _power_surv(n, median, hr, accrual, follow, ratio, alpha, tails)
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
    if find == "n":
        target = _f(params, "power", 0.8)
        if not 0 < target < 1:
            raise ValueError("Power must be between 0 and 1.")
        n = _solve_n(pf, target)
        rows += [row("Result", section=True), row("Desired power", f"{target * 100:g}%", fmt="text"),
                 row(f"Sample size ({unit})", n, fmt="int"), row("Actual power with that size", f"{pf(n) * 100:.1f}%", fmt="text")]
        if design == "logrank":
            rows.append(row("Events needed (total)", int(math.ceil(2 * n * _f(params, "pevent"))), fmt="int"))
        if design == "surv":
            ratio = _f(params, "ratio", 1)
            rows.append(row("Other group", int(math.ceil(ratio * n)), fmt="int"))
            rows.append(row("Events expected (total)", int(math.ceil(n * p1 + ratio * n * p2)), fmt="int"))
        values.update({"n": n, "power": pf(n)})
    else:
        n = int(_f(params, "n"))
        if n < 2:
            raise ValueError("Enter a sample size of at least 2.")
        pw = pf(n)
        rows += [row("Result", section=True), row(f"Sample size ({unit})", n, fmt="int"), row("Power", f"{pw * 100:.1f}%", fmt="text")]
        values.update({"n": n, "power": pw})
    top = max(8, int(values["n"] * 2.2))
    xs = sorted(set(int(round(v)) for v in np.linspace(2, top, 60)))
    curve = {"kind": "curves", "yLabel": "Power (%)", "curves": [{"title": "Power", "x": xs, "y": [100 * pf(v) for v in xs]}],
             "points": [{"title": "This design", "x": [values["n"]], "y": [100 * values["power"]]}],
             "xRange": [0, None], "yRange": [0, 100]}
    values["curve"] = curve
    return {"tabs": [{"title": "Power and sample size", "columns": ["", ""], "rows": rows, "chart": curve}], "values": values}
