"""0.35: trials that randomised whole clusters, not people.

When a trial assigns schools, wards or villages rather than individuals, two people in the same cluster
answer more alike than two strangers, and treating them as independent makes every interval too narrow
and every P value too small. This module reports:

  how alike   the intraclass correlation, the design effect and what the trial is worth in independent
              subjects once the clustering is paid for
  the answer  three analyses side by side: ignoring the clusters (shown only to see the damage), the
              cluster-level summary, and a random-intercept mixed model
  the next one  how many clusters a future trial would need, over a range of cluster sizes and ICCs

Unequal cluster sizes cost power of their own, so the design effect uses the spread of the sizes as
well as their mean.
"""
import math

import numpy as np
import statsmodels.api as sm
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"outcome": "Outcome", "group": "Group", "cluster": "Cluster"}


def icc_anova(values, cluster_ix, n_clusters):
    """The intraclass correlation from a one-way ANOVA, the estimator that works with unequal clusters."""
    sizes = np.array([int(np.sum(cluster_ix == c)) for c in range(n_clusters)], float)
    sizes = sizes[sizes > 0]
    k = len(sizes)
    n = float(sizes.sum())
    grand = float(np.mean(values))
    means = np.array([float(np.mean(values[cluster_ix == c])) for c in range(n_clusters) if np.sum(cluster_ix == c)])
    ms_between = float(np.sum(sizes * (means - grand) ** 2) / (k - 1)) if k > 1 else float("nan")
    within = float(np.sum([np.sum((values[cluster_ix == c] - np.mean(values[cluster_ix == c])) ** 2)
                           for c in range(n_clusters) if np.sum(cluster_ix == c)]))
    ms_within = within / (n - k) if n > k else float("nan")
    m0 = (n - float(np.sum(sizes ** 2)) / n) / (k - 1) if k > 1 else float("nan")
    icc = (ms_between - ms_within) / (ms_between + (m0 - 1) * ms_within) if np.isfinite(ms_between) and ms_between + (m0 - 1) * ms_within != 0 else float("nan")
    return float(min(max(icc, 0.0), 1.0)) if np.isfinite(icc) else float("nan"), float(ms_between), float(ms_within), float(m0), int(k), sizes


def icc_interval(icc, k, m0, level=0.95):
    """A confidence interval for the ICC from the F ratio it came from (Searle)."""
    if not np.isfinite(icc) or k < 3:
        return float("nan"), float("nan")
    f_obs = (1 + m0 * icc / max(1 - icc, 1e-9))
    df1, df2 = k - 1, max(1, int(round(k * (m0 - 1))))
    a = (1 - level) / 2
    fl = f_obs / stats.f.ppf(1 - a, df1, df2)
    fu = f_obs / stats.f.ppf(a, df1, df2)
    lo = (fl - 1) / (fl + m0 - 1)
    hi = (fu - 1) / (fu + m0 - 1)
    return float(max(lo, 0.0)), float(min(hi, 1.0))


def design_effect(icc, sizes):
    """1 + ((1 + CV^2) * average size - 1) * ICC: the price of clustering, unequal sizes included."""
    m = float(np.mean(sizes))
    cv = float(np.std(sizes) / m) if m else 0.0
    de = 1 + ((1 + cv * cv) * m - 1) * icc
    return float(max(de, 1.0)), m, cv


def clusters_needed(delta, sd, m, icc, power=0.8, alpha=0.05, cv=0.0):
    """Clusters per arm for a difference of delta, with m subjects in each."""
    if delta == 0 or sd <= 0 or m <= 0:
        return float("nan")
    de = 1 + ((1 + cv * cv) * m - 1) * icc
    z_a = stats.norm.ppf(1 - alpha / 2)
    z_b = stats.norm.ppf(power)
    n_per_arm = 2 * ((z_a + z_b) ** 2) * (sd ** 2) / (delta ** 2) * de
    return float(math.ceil(n_per_arm / m))


def run_crt(data, params):
    """A trial that randomised clusters: the ICC, the answer three ways, and the next trial's size."""
    found, n_rows, cols = read_columns(data, params, ROLES, required=["outcome", "group", "cluster"])
    rows = []
    for i in range(n_rows):
        y = num_at(found, "outcome", i)
        g = text_at(found, "group", i)
        c = text_at(found, "cluster", i)
        if y is None or not g or not c:
            continue
        rows.append({"y": float(y), "g": g, "c": c})
    arms = sorted({r["g"] for r in rows})
    if len(arms) != 2:
        raise ValueError(f"This needs exactly two arms; the Group column holds {len(arms)}.")
    clusters = sorted({r["c"] for r in rows})
    if len(clusters) < 4:
        raise ValueError("A cluster trial needs at least four clusters, two in each arm, and far more to say anything firm.")
    y = np.array([r["y"] for r in rows], float)
    arm = np.array([arms.index(r["g"]) for r in rows], int)
    cl = np.array([clusters.index(r["c"]) for r in rows], int)
    for a, name in enumerate(arms):
        if len({rows[i]["c"] for i in range(len(rows)) if arm[i] == a}) < 2:
            raise ValueError(f'The arm "{name}" has only one cluster, so its arm and its cluster cannot be told apart.')
    mixed = [c for c in range(len(clusters)) if len({int(arm[i]) for i in range(len(rows)) if cl[i] == c}) > 1]

    icc, msb, msw, m0, k, sizes = icc_anova(y, cl, len(clusters))
    lo, hi = icc_interval(icc, k, m0)
    de, m_bar, cv = design_effect(icc, sizes)
    eff_n = len(y) / de if de > 0 else float("nan")

    alike = [
        row("How alike the subjects in a cluster are", section=True),
        row_cells("Intraclass correlation", [num(icc), {"low": num(lo), "high": num(hi)}], ["sig4", "ci"]),
        row("Design effect", num(de), fmt="sig4"),
        row("Subjects", len(y), fmt="int"),
        row("Worth this many independent subjects", num(eff_n), fmt="sig4"),
        row("Clusters", k, fmt="int"),
        row_cells("Cluster size: smallest, average, largest", [int(sizes.min()), num(m_bar), int(sizes.max())], ["int", "sig4", "int"]),
        row("Spread of the cluster sizes (CV)", num(cv), fmt="sig4"),
        row("What it means", section=True),
        row("Verdict", f"The clustering costs about {100 * (1 - 1 / de):.0f}% of the trial: {len(y)} subjects do the work of {eff_n:.0f}."
            if de > 1.05 else "The clustering costs almost nothing here, but it must still be allowed for.", fmt="text"),
        row("Reading it", "The intraclass correlation is the share of the spread that sits between clusters rather than within them. "
                          "Even 0.02 matters when the clusters are large, because the design effect multiplies it by the cluster size.", fmt="text"),
    ]
    if mixed:
        alike.insert(1, row("Careful", f"{len(mixed)} cluster(s) hold subjects from both arms, so this was not a cluster-randomised trial as it stands.", fmt="text"))
    tabs = [{"title": "How much the clustering costs", "columns": ["", "Value", "95% CI"], "rows": alike}]

    # Three ways of answering, side by side.
    means = {a: float(np.mean(y[arm == a])) for a in (0, 1)}
    diff_naive = means[1] - means[0]
    t_naive = stats.ttest_ind(y[arm == 1], y[arm == 0], equal_var=False)
    cl_rows = []
    cmeans, carm, csize = [], [], []
    for c in range(len(clusters)):
        m = cl == c
        if not m.any():
            continue
        cmeans.append(float(np.mean(y[m])))
        carm.append(int(round(float(np.mean(arm[m])))))
        csize.append(int(m.sum()))
    cmeans = np.array(cmeans); carm = np.array(carm); csize = np.array(csize, float)
    a1 = cmeans[carm == 1]; a0 = cmeans[carm == 0]
    tt = stats.ttest_ind(a1, a0, equal_var=False)
    diff_cl = float(np.mean(a1) - np.mean(a0))
    se_cl = math.sqrt(np.var(a1, ddof=1) / len(a1) + np.var(a0, ddof=1) / len(a0))
    df_cl = float(tt.df) if hasattr(tt, "df") else len(a1) + len(a0) - 2
    tc = stats.t.ppf(0.975, max(df_cl, 1))

    def _at(x, i):
        return float(x.iloc[i]) if hasattr(x, "iloc") else float(np.asarray(x)[i])

    try:
        X_mm = np.column_stack([np.ones(len(y)), arm.astype(float)])
        md = sm.MixedLM(y, X_mm, groups=cl, exog_re=np.ones((len(y), 1))).fit(reml=True)
        diff_mm = _at(md.params, 1)
        se_mm = _at(md.bse, 1)
        p_mm = _at(md.pvalues, 1)
        re = np.asarray(md.cov_re.values if hasattr(md.cov_re, "values") else md.cov_re, float).reshape(-1)[0]
        icc_mm = float(re / (re + float(md.scale))) if re + float(md.scale) > 0 else float("nan")
    except Exception:
        diff_mm = se_mm = p_mm = icc_mm = float("nan")

    # A permutation test that respects the randomisation: shuffle the arms between clusters.
    rng = np.random.default_rng(int(params.get("seed", 17)))
    reps = max(199, min(int(params.get("reps", 1999)), 9999))
    obs = abs(diff_cl)
    bigger = 1
    for _ in range(reps):
        perm = rng.permutation(carm)
        if len(set(perm.tolist())) < 2:
            continue
        d = abs(float(np.mean(cmeans[perm == 1]) - np.mean(cmeans[perm == 0])))
        if d >= obs - 1e-12:
            bigger += 1
    p_perm = bigger / (reps + 1)

    ans = [
        row("What the trial found", section=True),
        row_cells("Cluster-level summary (the safe answer)", [num(diff_cl), num(se_cl), num(float(tt.pvalue)), {"low": num(diff_cl - tc * se_cl), "high": num(diff_cl + tc * se_cl)}], ["sig4", "sig4", "p", "ci"]),
        row_cells("Random-intercept mixed model", [num(diff_mm), num(se_mm), num(p_mm), {"low": num(diff_mm - 1.96 * se_mm), "high": num(diff_mm + 1.96 * se_mm)} if np.isfinite(se_mm) else num(float("nan"))], ["sig4", "sig4", "p", "ci"]),
        row_cells("Permutation of the arms between clusters", [num(diff_cl), num(float("nan")), num(p_perm), num(float("nan"))], ["sig4", "sig4", "p", "sig4"]),
        row_cells("Ignoring the clusters (do not report this)", [num(diff_naive), num(float(np.sqrt(np.var(y[arm == 1], ddof=1) / max((arm == 1).sum(), 1) + np.var(y[arm == 0], ddof=1) / max((arm == 0).sum(), 1)))), num(float(t_naive.pvalue)), num(float("nan"))], ["sig4", "sig4", "p", "sig4"]),
        row(f"Average in {arms[0]}", num(means[0]), fmt="sig4"),
        row(f"Average in {arms[1]}", num(means[1]), fmt="sig4"),
        row_cells("Clusters in each arm", [int((carm == 0).sum()), int((carm == 1).sum())], ["int", "int"]),
        row("What it means", section=True),
        row("Verdict", "The arms differ." if float(tt.pvalue) < 0.05 else "Nothing here says the arms differ.", fmt="text"),
        row("Reading it", "The cluster-level summary is the answer that cannot go wrong: it has one number per cluster and as many degrees "
                          "of freedom as there are clusters. The mixed model is more efficient and can carry covariates, but it leans on "
                          "its assumptions. The permutation test follows exactly what was randomised. The last row is what you would have "
                          "got by ignoring the clustering, and is there only to show the damage.", fmt="text"),
        row("How far out the naive answer was", f"Its standard error is {se_cl / max(float(np.sqrt(np.var(y[arm == 1], ddof=1) / max((arm == 1).sum(), 1) + np.var(y[arm == 0], ddof=1) / max((arm == 0).sum(), 1))), 1e-12):.2g} times too small.", fmt="text"),
    ]
    tabs.append({"title": "What the trial found", "columns": ["", "Difference", "Std. Error", "P value", "95% CI"], "rows": ans})

    # The next trial.
    sd = float(np.sqrt(np.var(y, ddof=1)))
    delta = float(params.get("delta") or 0) or abs(diff_cl) or 0.5 * sd
    power = float(params.get("power", 0.8) or 0.8)
    plan = [
        row("Clusters needed in each arm", section=True),
        row(f"For a difference of {delta:.3g} at {int(power * 100)}% power", "", fmt="text"),
    ]
    for size in (10, 20, 30, 50, 100):
        cells = [clusters_needed(delta, sd, size, i, power=power, cv=cv) for i in (0.01, 0.02, 0.05, icc if np.isfinite(icc) else 0.05)]
        plan.append(row_cells(f"{size} per cluster", cells, ["int", "int", "int", "int"]))
    plan += [
        row("What it means", section=True),
        row("The ICC this trial saw", num(icc), fmt="sig4"),
        row("The ICC the mixed model fitted", num(icc_mm), fmt="sig4"),
        row("Subjects needed without clustering", num(2 * ((stats.norm.ppf(0.975) + stats.norm.ppf(power)) ** 2) * sd ** 2 / delta ** 2), fmt="int"),
        row("Reading it", "More subjects in each cluster buys less and less: once the design effect is large, the only thing that helps "
                          "is more clusters. Where the choice is between twenty clusters of ten and ten clusters of twenty, take the twenty "
                          "clusters.", fmt="text"),
    ]
    tabs.append({"title": "How many clusters the next trial needs", "columns": ["", "ICC 0.01", "ICC 0.02", "ICC 0.05", f"ICC {icc:.3g} (this trial)" if np.isfinite(icc) else "ICC seen"], "rows": plan})

    chart = {"kind": "bars", "title": "Cluster averages, by arm",
             "bars": [{"label": f"{clusters[c]} ({arms[int(round(float(np.mean(arm[cl == c]))))]})", "value": float(np.mean(y[cl == c]))}
                      for c in range(len(clusters)) if np.sum(cl == c)]}
    tabs[1]["chart"] = chart

    return {"tabs": tabs, "values": {"icc": num(icc), "designEffect": num(de), "diff": num(diff_cl), "clusterP": num(float(tt.pvalue)),
                                     "naiveP": num(float(t_naive.pvalue)), "permP": num(p_perm), "clusters": k}}
