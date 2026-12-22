"""Standardized effect sizes (0.16): Cohen's d and Hedges' g with exact confidence intervals."""
import math

from scipy import optimize, stats


def _ncp_interval(t, df, level):
    """Confidence interval of the noncentrality parameter of a t statistic (inverting the noncentral t)."""
    a = (1 - level) / 2

    def solve(target):
        f = lambda ncp: stats.nct.sf(t, df, ncp) - target  # noqa: E731
        lo, hi = t - 10 - abs(t), t + 10 + abs(t)
        for _ in range(8):
            if f(lo) < 0 < f(hi):
                break
            lo, hi = lo - 10 - abs(lo), hi + 10 + abs(hi)
        try:
            return optimize.brentq(f, lo, hi, xtol=1e-10)
        except ValueError:
            return math.nan

    return solve(a), solve(1 - a)


def hedges_j(df):
    """Small-sample correction J = 1 - 3 / (4 df - 1), the usual approximation (as in the reference results)."""
    if df <= 0:
        return math.nan
    return 1 - 3 / (4 * df - 1)


def two_group(m1, s1, n1, m2, s2, n2, diff, level=0.95):
    """d, g and their CIs for two independent groups. `diff` sets the sign (B - A or A - B)."""
    df = n1 + n2 - 2
    if df < 1:
        return None
    sp = math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df)
    if sp == 0:
        return None
    d = diff / sp
    k = math.sqrt(1 / n1 + 1 / n2)
    lo, hi = _ncp_interval(d / k, df, level)
    j = hedges_j(df)
    sd_ref = s1 if diff == (m2 - m1) else s2
    glass = diff / sd_ref if sd_ref > 0 else None
    return {"d": d, "dLow": lo * k, "dHigh": hi * k, "g": d * j, "gLow": lo * k * j, "gHigh": hi * k * j, "glass": glass, "sdPooled": sp}


def one_group(mean_diff, sd, n, level=0.95):
    """d (dz for paired data) and g with CIs for one sample of n values."""
    df = n - 1
    if df < 1 or sd <= 0:
        return None
    d = mean_diff / sd
    k = 1 / math.sqrt(n)
    lo, hi = _ncp_interval(d / k, df, level)
    j = hedges_j(df)
    return {"d": d, "dLow": lo * k, "dHigh": hi * k, "g": d * j, "gLow": lo * k * j, "gHigh": hi * k * j}
