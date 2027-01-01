"""Exact permutation distributions for rank tests, computed by dynamic programming.

Ranks are doubled so that midranks of ties become whole numbers. Each function
returns the exact P value, or None when the problem is too big to do exactly
(the caller then uses the usual large-sample approximation).
"""
import itertools
import math

import numpy as np

from ._util import midranks

EPS = 1e-7
MAX_CELLS = 4_000_000


def _doubled(ranks):
    return np.rint(np.asarray(ranks) * 2).astype(int)


def subset_sum_counts(weights, k):
    """counts[s] = number of k-element subsets of `weights` (non-negative ints) whose sum is s."""
    total = int(sum(weights))
    dp = np.zeros((k + 1, total + 1))
    dp[0, 0] = 1.0
    for w in weights:
        w = int(w)
        # go downwards in count so each weight is used once
        for c in range(k, 0, -1):
            if w == 0:
                dp[c] += dp[c - 1]
            else:
                dp[c, w:] += dp[c - 1, : total + 1 - w]
    return dp[k]


def mann_whitney_p(a, b, tails=2):
    """Exact P for the rank sum of group A (ties allowed)."""
    n1, n2 = len(a), len(b)
    N = n1 + n2
    if N > 60 or n1 == 0 or n2 == 0:
        return None
    r = _doubled(midranks(np.concatenate([a, b])))
    obs = int(r[:n1].sum())
    counts = subset_sum_counts(r, n1)
    total = counts.sum()
    s = np.arange(len(counts))
    mean = n1 * (N + 1)  # doubled
    if tails == 2:
        p = counts[np.abs(s - mean) >= abs(obs - mean) - EPS].sum() / total
    else:
        if obs >= mean:
            p = counts[s >= obs].sum() / total
        else:
            p = counts[s <= obs].sum() / total
    return float(min(1.0, p))


def signed_rank_p(d, tails=2):
    """Exact P for the Wilcoxon signed-rank statistic. `d` excludes zeros."""
    n = len(d)
    if n == 0 or n > 60:
        return None
    r = _doubled(midranks(np.abs(d)))
    total_sum = int(r.sum())
    obs_pos = int(r[d > 0].sum())
    # number of subsets (any size) with each sum
    dp = np.zeros(total_sum + 1)
    dp[0] = 1.0
    for w in r:
        w = int(w)
        dp[w:] = dp[w:] + dp[: total_sum + 1 - w].copy()
    s = np.arange(total_sum + 1)
    W = 2 * s - total_sum  # signed-rank sum (doubled) for each T+ value
    w_obs = 2 * obs_pos - total_sum
    tot = dp.sum()
    if tails == 2:
        p = dp[np.abs(W) >= abs(w_obs) - EPS].sum() / tot
    else:
        p = (dp[W >= w_obs].sum() if w_obs >= 0 else dp[W <= w_obs].sum()) / tot
    return float(min(1.0, p))


def kruskal_wallis_p(groups):
    """Exact P for Kruskal-Wallis with three groups and a small total."""
    k = len(groups)
    sizes = [len(g) for g in groups]
    N = sum(sizes)
    if k != 3 or N > 24:
        return None
    r = _doubled(midranks(np.concatenate(groups)))
    n1, n2, n3 = sizes
    sorted_r = np.sort(r)[::-1]
    m1 = int(sorted_r[:n1].sum())
    m2 = int(sorted_r[:n2].sum())
    if (n1 + 1) * (n2 + 1) * (m1 + 1) * (m2 + 1) > MAX_CELLS:
        return None
    dp = np.zeros((n1 + 1, n2 + 1, m1 + 1, m2 + 1))
    dp[0, 0, 0, 0] = 1.0
    for idx, w in enumerate(r):
        w = int(w)
        new = np.zeros_like(dp)
        # to group 3: counts unchanged, but only if group 3 still has room
        for c1 in range(n1 + 1):
            for c2 in range(n2 + 1):
                if idx - c1 - c2 < n3 and idx - c1 - c2 >= 0:
                    new[c1, c2] += dp[c1, c2]
        if w <= m1:
            new[1:, :, w:, :] += dp[:-1, :, : m1 + 1 - w, :]
        if w <= m2:
            new[:, 1:, :, w:] += dp[:, :-1, :, : m2 + 1 - w]
        dp = new
    final = dp[n1, n2]
    total_r = int(r.sum())
    s1 = np.arange(m1 + 1)[:, None].astype(float)
    s2 = np.arange(m2 + 1)[None, :].astype(float)
    s3 = total_r - s1 - s2
    stat = s1 ** 2 / n1 + s2 ** 2 / n2 + s3 ** 2 / n3
    g = [r[:n1].sum(), r[n1:n1 + n2].sum(), r[n1 + n2:].sum()]
    obs = g[0] ** 2 / n1 + g[1] ** 2 / n2 + g[2] ** 2 / n3
    mask = (stat >= obs * (1 - 1e-9)) & (s3 >= 0)
    p = final[mask].sum() / final.sum()
    return float(min(1.0, p))


def friedman_p(mat):
    """Exact P for Friedman's test (rows are subjects, columns treatments)."""
    n, k = mat.shape
    if k < 2 or n < 1:
        return None
    maxs = 2 * k * n
    if k - 1 > 4 or (maxs + 1) ** (k - 1) > MAX_CELLS:
        return None
    rows = [_doubled(midranks(row)) for row in mat]
    perms_per_row = [sorted(set(itertools.permutations(r))) for r in rows]
    if math.prod(len(p) for p in perms_per_row) <= 1:
        return 1.0
    shape = (maxs + 1,) * (k - 1)
    dp = np.zeros(shape)
    dp[(0,) * (k - 1)] = 1.0
    for perms in perms_per_row:
        new = np.zeros(shape)
        for p in perms:
            shift = p[: k - 1]
            dst = tuple(slice(s, None) for s in shift)
            src = tuple(slice(0, maxs + 1 - s) for s in shift)
            new[dst] += dp[src]
        dp = new
    total = sum(int(sum(r)) for r in rows)
    grids = np.meshgrid(*[np.arange(maxs + 1, dtype=float)] * (k - 1), indexing="ij")
    last = total - sum(grids)
    stat = sum(g ** 2 for g in grids) + last ** 2
    obs_sums = np.sum(np.array(rows), axis=0).astype(float)
    obs = float(np.sum(obs_sums ** 2))
    mask = (stat >= obs * (1 - 1e-9)) & (last >= 0)
    p = dp[mask].sum() / dp.sum()
    return float(min(1.0, p))
