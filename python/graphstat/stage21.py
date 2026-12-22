"""0.21: Bayesian t tests and one-way ANOVA (Bayes factors), robust regression, restricted mean
survival time, repeated-measures correlation and qPCR relative quantification (delta-delta Ct)."""
import math

import numpy as np
from scipy import integrate, stats

from ._util import clean, num, p_summary, row, row_cells
from .mvmodels import _cells, _index, variables
from .survival import groups_from, km_table


def _ci(lo, hi):
    return {"low": num(lo), "high": num(hi)}


def evidence_words(bf10):
    """Words for a Bayes factor (BF10), on the usual scale of 1, 3, 10, 30 and 100."""
    if bf10 is None or not math.isfinite(bf10):
        return "Not available"
    b = bf10 if bf10 >= 1 else 1 / bf10
    side = "for a difference (H1)" if bf10 >= 1 else "for no difference (H0)"
    if b < 1.0001:
        return "No evidence either way"
    for cut, word in ((3, "Anecdotal"), (10, "Moderate"), (30, "Strong"), (100, "Very strong")):
        if b < cut:
            return f"{word} evidence {side}"
    return f"Extreme evidence {side}"


# ---------------------------------------------------------------- Bayesian t test


def jzs_bf10(t, n1, n2=None, r=math.sqrt(2) / 2):
    """Bayes factor BF10 of a t test with a Cauchy(0, r) prior on the effect size (Rouder et al. 2009).

    One-sample or paired: n2 is None. Two independent groups: n1 and n2 are the group sizes."""
    if n2 is None:
        n, df = n1, n1 - 1
    else:
        n, df = n1 * n2 / (n1 + n2), n1 + n2 - 2

    def f(g):
        if g <= 0:
            return 0.0
        a = 1 + n * g * r * r
        return a ** -0.5 * (1 + t * t / (a * df)) ** (-(df + 1) / 2) * (2 * math.pi) ** -0.5 * g ** -1.5 * math.exp(-1 / (2 * g))

    num_ = integrate.quad(f, 0, np.inf, limit=200)[0]
    return num_ / (1 + t * t / df) ** (-(df + 1) / 2)


def run_bayes_t(data, params):
    cols = data["columns"]
    test = params.get("test", "unpaired")
    r = float(params.get("prior", math.sqrt(2) / 2))
    if r <= 0:
        raise ValueError("The prior width (Cauchy scale) must be more than 0.")
    mu = float(params.get("hypothetical", 0) or 0)
    if test == "oneSample":
        x = clean(cols[0].get("values", []))
        if len(x) < 2:
            raise ValueError("A one-sample test needs at least two values.")
        res = stats.ttest_1samp(x, mu)
        bf = jzs_bf10(float(res.statistic), len(x), None, r)
        d = (x.mean() - mu) / x.std(ddof=1)
        ns, what = [len(x)], f"Mean compared with {mu:g}"
    else:
        if len(cols) < 2:
            raise ValueError("Choose two columns to compare.")
        if test == "paired":
            a, b = cols[0].get("aligned") or cols[0]["values"], cols[1].get("aligned") or cols[1]["values"]
            pairs = [(float(u), float(v)) for u, v in zip(a, b) if u is not None and v is not None]
            if len(pairs) < 2:
                raise ValueError("A paired test needs at least two rows with values in both columns.")
            diff = np.array([v - u for u, v in pairs])
            res = stats.ttest_1samp(diff, 0)
            bf = jzs_bf10(float(res.statistic), len(diff), None, r)
            d = diff.mean() / diff.std(ddof=1)
            ns, what = [len(diff)], f"Paired difference ({cols[1]['title']} − {cols[0]['title']})"
        else:
            x, y = clean(cols[0].get("values", [])), clean(cols[1].get("values", []))
            if len(x) < 2 or len(y) < 2:
                raise ValueError("Each group needs at least two values.")
            res = stats.ttest_ind(y, x)
            bf = jzs_bf10(float(res.statistic), len(x), len(y), r)
            sp = math.sqrt(((len(x) - 1) * x.var(ddof=1) + (len(y) - 1) * y.var(ddof=1)) / (len(x) + len(y) - 2))
            d = (y.mean() - x.mean()) / sp
            ns, what = [len(x), len(y)], f"Difference ({cols[1]['title']} − {cols[0]['title']})"
    t, p = float(res.statistic), float(res.pvalue)
    df = float(res.df) if hasattr(res, "df") else (sum(ns) - 2 if len(ns) == 2 else ns[0] - 1)
    rows = [
        row("Comparison", what, fmt="text"),
        row("Prior on the effect size", f"Cauchy, scale {r:.3g}", fmt="text"),
        row("Bayes factor", section=True),
        row("BF10 (evidence for a difference)", num(bf), fmt="sig4"),
        row("BF01 (evidence for no difference)", num(1 / bf) if bf else None, fmt="sig4"),
        row("Interpretation", evidence_words(bf), fmt="text"),
        row("For comparison: classical t test", section=True),
        row("t, df", f"{t:.4g}, {df:g}", fmt="text"),
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row("Effect size (Cohen's d)", num(d), fmt="sig4"),
    ]
    rows += [row(f"N ({c['title']})", n, fmt="int") for c, n in zip(cols, ns)] if len(ns) == 2 else [row("N", ns[0], fmt="int")]
    return {"tabs": [{"title": "Bayesian t test", "columns": ["", ""], "rows": rows}],
            "values": {"bf10": num(bf), "bf01": num(1 / bf) if bf else None, "t": num(t), "df": num(df), "p": num(p), "d": num(d), "prior": r}}


# ---------------------------------------------------------------- Bayesian one-way ANOVA (BIC approximation)


def run_bayes_anova(data, params):
    groups = [(c["title"], clean(c.get("values", []))) for c in data["columns"]]
    groups = [(t, g) for t, g in groups if len(g)]
    if len(groups) < 2:
        raise ValueError("Choose at least two columns (groups) with values.")
    allv = np.concatenate([g for _, g in groups])
    N, k = len(allv), len(groups)
    if N <= k:
        raise ValueError("There are too few values for this many groups.")
    sst = float(((allv - allv.mean()) ** 2).sum())
    sse = float(sum(((g - g.mean()) ** 2).sum() for _, g in groups))
    if sse <= 0:
        raise ValueError("The values within each group are all identical, so there is nothing to compare.")
    # BIC of the one-way model against the intercept-only model (Wagenmakers 2007; Masson 2011).
    dbic = N * math.log(sse / sst) + (k - 1) * math.log(N)
    bf10 = math.exp(-dbic / 2)
    f = stats.f_oneway(*[g for _, g in groups])
    eta2 = 1 - sse / sst
    post = bf10 / (1 + bf10)
    rows = [
        row("Bayes factor (BIC approximation, unit-information prior)", section=True),
        row("BF10 (evidence that the group means differ)", num(bf10), fmt="sig4"),
        row("BF01 (evidence that the means are the same)", num(1 / bf10), fmt="sig4"),
        row("Interpretation", evidence_words(bf10), fmt="text"),
        row("Probability that the means differ (equal prior odds)", num(post), fmt="sig4"),
        row("For comparison: ordinary one-way ANOVA", section=True),
        row("F (DFn, DFd)", f"{f.statistic:.4g} ({k - 1}, {N - k})", fmt="text"),
        row("P value", num(f.pvalue), fmt="p"),
        row("P value summary", p_summary(f.pvalue), fmt="text"),
        row("Eta squared", num(eta2), fmt="sig4"),
        row("Number of groups", k, fmt="int"),
        row("Total N", N, fmt="int"),
    ]
    means = [row(t, num(g.mean()), num(g.std(ddof=1)) if len(g) > 1 else None, len(g), fmt="sig4") for t, g in groups]
    return {"tabs": [{"title": "Bayesian ANOVA", "columns": ["", ""], "rows": rows},
                     {"title": "Group means", "columns": ["", "Mean", "SD", "N"], "rows": means}],
            "values": {"bf10": num(bf10), "bf01": num(1 / bf10), "F": num(f.statistic), "p": num(f.pvalue), "posterior": num(post)}}


# ---------------------------------------------------------------- robust regression


def run_robust(data, params):
    """Robust linear regression (M-estimation): outlying points get less weight than in least squares."""
    import statsmodels.api as sm

    xs = data.get("x") or []
    cols = data.get("columns") or []
    if not cols:
        raise ValueError("The table has no Y data set.")
    norm = params.get("norm", "huber")
    level = float(params.get("ciLevel", 0.95))
    pct = f"{level * 100:g}%"
    M = {"huber": sm.robust.norms.HuberT(), "tukey": sm.robust.norms.TukeyBiweight(), "hampel": sm.robust.norms.Hampel()}.get(norm)
    if M is None:
        raise ValueError("Unknown weighting function.")
    tabs, fits, points, curves = [], [], [], []
    for c in cols:
        xy = []
        for x, reps in zip(xs, zip(*c["reps"])) if c.get("reps") else []:
            for y in reps:
                if x is not None and y is not None:
                    xy.append((float(x), float(y)))
        if len(xy) < 3:
            raise ValueError(f"{c['title']}: robust regression needs at least three points.")
        x = np.array([u for u, _ in xy])
        y = np.array([v for _, v in xy])
        X = sm.add_constant(x)
        res = sm.RLM(y, X, M=M).fit()
        ols = sm.OLS(y, X).fit()
        b, se = res.params, res.bse
        q = stats.norm.ppf(1 - (1 - level) / 2)
        z = b / se
        pv = 2 * stats.norm.sf(np.abs(z))
        w = res.weights
        low = int(np.sum(w < 0.5))
        rows = [
            row("Robust fit", section=True),
            row_cells("Slope", [num(b[1]), num(se[1]), _ci(b[1] - q * se[1], b[1] + q * se[1]), num(pv[1])], ["sig4", "sig4", "ci", "p"]),
            row_cells("Intercept", [num(b[0]), num(se[0]), _ci(b[0] - q * se[0], b[0] + q * se[0]), num(pv[0])], ["sig4", "sig4", "ci", "p"]),
            row("Least squares, for comparison", section=True),
            row_cells("Slope", [num(ols.params[1]), num(ols.bse[1]), None, num(ols.pvalues[1])], ["sig4", "sig4", "text", "p"]),
            row_cells("Intercept", [num(ols.params[0]), num(ols.bse[0]), None, num(ols.pvalues[0])], ["sig4", "sig4", "text", "p"]),
            row("Points", section=True),
            row_cells("Number of points", [len(y), None, None, None], ["int", "text", "text", "text"]),
            row_cells("Points with weight below 0.5 (treated as outliers)", [low, None, None, None], ["int", "text", "text", "text"]),
            row_cells("Robust scale of the residuals", [num(res.scale), None, None, None], ["sig4", "text", "text", "text"]),
        ]
        tabs.append({"title": c["title"], "columns": ["", "Estimate", "Std. Error", f"{pct} CI", "P value"], "rows": rows})
        xr = np.linspace(x.min(), x.max(), 50)
        points.append({"title": c["title"], "x": [num(v) for v in x], "y": [num(v) for v in y]})
        curves.append({"title": f"{c['title']}: robust", "x": [num(v) for v in xr], "y": [num(b[0] + b[1] * v) for v in xr]})
        curves.append({"title": f"{c['title']}: least squares", "x": [num(v) for v in xr], "y": [num(ols.params[0] + ols.params[1] * v) for v in xr]})
        fits.append({"title": c["title"], "slope": num(b[1]), "intercept": num(b[0]), "seSlope": num(se[1]), "olsSlope": num(ols.params[1]),
                     "weights": [num(v) for v in w], "lowWeight": low})
    tabs.append({"title": "Graph", "columns": ["", ""], "rows": [], "chart": {"kind": "curves", "points": points, "curves": curves, "yLabel": "Y"},
                 "xTitle": data.get("xTitle") or "X"})
    return {"tabs": tabs, "values": {"fits": fits, "norm": norm}}


# ---------------------------------------------------------------- restricted mean survival time


def rmst(g, tau):
    """Restricted mean survival time up to tau from Kaplan-Meier, with its standard error."""
    steps = km_table(g, 1.96)
    times, surv = [0.0], [1.0]
    events = []
    for s in steps:
        t, n, d, S = s["t"], s["n"], s["d"], s["S"]
        if t > tau:
            break
        if d:
            times.append(t)
            surv.append(S)
            events.append((t, n, d))
    times.append(tau)
    area = sum(surv[i] * (times[i + 1] - times[i]) for i in range(len(surv)))
    var = 0.0
    for t, n, d in events:
        if n - d <= 0:
            continue
        i = times.index(t)
        a = sum(surv[j] * (times[j + 1] - times[j]) for j in range(i, len(surv)))
        var += a * a * d / (n * (n - d))
    return area, math.sqrt(var)


def run_rmst(data, params):
    groups, titles, _ = groups_from(data)
    keep = [(t, g) for t, g in zip(titles, groups) if g]
    if not keep:
        raise ValueError("There are no subjects with a time and a 1 (event) or 0 (censored) code.")
    level = float(params.get("ciLevel", 0.95))
    z = stats.norm.ppf(1 - (1 - level) / 2)
    pct = f"{level * 100:g}%"
    tau_auto = min(max(t for t, _ in g) for _, g in keep)
    tau = params.get("tau")
    tau = float(tau) if tau not in (None, "") else tau_auto
    if tau <= 0:
        raise ValueError("The time limit must be more than 0.")
    res = []
    for title, g in keep:
        m, se = rmst(g, tau)
        res.append((title, m, se))
    rows = [row(f"Restricted mean survival time up to {tau:g}", section=True)]
    rows += [row_cells(t, [num(m), num(se), _ci(m - z * se, m + z * se)], ["sig4", "sig4", "ci"]) for t, m, se in res]
    values = {"tau": tau, "rmst": [num(m) for _, m, _ in res], "se": [num(se) for _, _, se in res]}
    if len(res) >= 2:
        (t1, m1, s1), (t2, m2, s2) = res[0], res[1]
        diff, sed = m2 - m1, math.sqrt(s1 * s1 + s2 * s2)
        p = 2 * stats.norm.sf(abs(diff / sed)) if sed > 0 else None
        lr, slr = math.log(m2 / m1), math.sqrt((s1 / m1) ** 2 + (s2 / m2) ** 2)
        rows += [row(f"{t2} compared with {t1}", section=True),
                 row_cells("Difference in RMST", [num(diff), num(sed), _ci(diff - z * sed, diff + z * sed)], ["sig4", "sig4", "ci"]),
                 row_cells("Ratio of RMST", [num(m2 / m1), None, _ci(math.exp(lr - z * slr), math.exp(lr + z * slr))], ["sig4", "text", "ci"]),
                 row_cells("P value (difference = 0)", [num(p), None, None], ["p", "text", "text"])]
        values.update(diff=num(diff), diffSE=num(sed), ratio=num(m2 / m1), p=num(p))
    note = "The time limit is the shortest of the groups' longest follow-up times." if tau == tau_auto else "The time limit was set in the parameters."
    rows.append(row_cells("Note", [note, None, None], ["text", "text", "text"]))
    return {"tabs": [{"title": "Restricted mean survival", "columns": ["", "RMST", "Std. Error", f"{pct} CI"], "rows": rows}], "values": values}


# ---------------------------------------------------------------- repeated-measures correlation


def run_rmcorr(data, params):
    """Correlation between two measures taken repeatedly on each subject (Bakdash and Marusich 2017)."""
    vars_, n = variables(data)
    if len(vars_) < 3:
        raise ValueError("Choose a subject column and two measurement columns.")
    si = _index(vars_, params.get("subject"), 0)
    xi = _index(vars_, params.get("x"), 1)
    yi = _index(vars_, params.get("y"), 2)
    if len({si, xi, yi}) < 3:
        raise ValueError("The subject column and the two measurements must be three different columns.")
    subj = _cells(vars_[si])
    x, y = vars_[xi]["num"], vars_[yi]["num"]
    ok = ~np.isnan(x) & ~np.isnan(y) & np.array([s is not None for s in subj])
    s = np.array([str(v) for v in subj], dtype=object)[ok]
    x, y = x[ok], y[ok]
    levs = list(dict.fromkeys(s))
    k, N = len(levs), len(x)
    if k < 2 or N - k - 1 < 1:
        raise ValueError("Repeated-measures correlation needs at least two subjects, each measured more than once.")
    xc, yc = x.copy(), y.copy()
    for L in levs:
        m = s == L
        xc[m] -= x[m].mean()
        yc[m] -= y[m].mean()
    sxx, syy, sxy = float((xc * xc).sum()), float((yc * yc).sum()), float((xc * yc).sum())
    if sxx <= 0 or syy <= 0:
        raise ValueError("Within each subject the values do not vary, so there is nothing to correlate.")
    r = sxy / math.sqrt(sxx * syy)
    df = N - k - 1
    t = r * math.sqrt(df / (1 - r * r)) if abs(r) < 1 else math.inf
    p = 2 * stats.t.sf(abs(t), df)
    level = float(params.get("ciLevel", 0.95))
    zq = stats.norm.ppf(1 - (1 - level) / 2)
    zr = math.atanh(max(min(r, 0.999999), -0.999999))
    se = 1 / math.sqrt(df - 2) if df > 2 else math.inf
    lo, hi = math.tanh(zr - zq * se), math.tanh(zr + zq * se)
    slope = sxy / sxx
    naive = stats.pearsonr(x, y)
    pct = f"{level * 100:g}%"
    rows = [
        row("Repeated-measures correlation", section=True),
        row("r (rm)", num(r), fmt="sig4"),
        row(f"{pct} CI", _ci(lo, hi), fmt="ci"),
        row("Degrees of freedom", df, fmt="int"),
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row("Common slope within subjects", num(slope), fmt="sig4"),
        row("Data", section=True),
        row("Subjects", k, fmt="int"),
        row("Pairs of values", N, fmt="int"),
        row("For comparison: ordinary Pearson r (ignores subjects)", num(naive.statistic), fmt="sig4"),
    ]
    lines = []
    for L in levs:
        m = s == L
        xm, ym = x[m].mean(), y[m].mean()
        xr = np.array([x[m].min(), x[m].max()])
        lines.append({"title": L, "x": [num(v) for v in xr], "y": [num(ym + slope * (v - xm)) for v in xr]})
    chart = {"kind": "curves", "points": [{"title": L, "x": [num(v) for v in x[s == L]], "y": [num(v) for v in y[s == L]]} for L in levs],
             "curves": lines, "yLabel": vars_[yi]["name"]}
    return {"tabs": [{"title": "rm correlation", "columns": ["", ""], "rows": rows},
                     {"title": "Graph", "columns": ["", ""], "rows": [], "chart": chart, "xTitle": vars_[xi]["name"]}],
            "values": {"r": num(r), "p": num(p), "df": df, "ci": [num(lo), num(hi)], "slope": num(slope), "subjects": k}}


# ---------------------------------------------------------------- qPCR relative quantification


def run_qpcr(data, params):
    """Relative expression by delta-delta Ct (Livak), or with amplification efficiencies (Pfaffl).

    Table: a group (sample) column, the target gene's Ct, and one or more reference gene Ct columns."""
    vars_, n = variables(data)
    if len(vars_) < 3:
        raise ValueError("Choose a group column, the target gene's Ct column and at least one reference gene Ct column.")
    gi = _index(vars_, params.get("group"), 0)
    ti = _index(vars_, params.get("target"), 1)
    refs = params.get("references")
    ri = [_index(vars_, r) for r in refs] if refs else [j for j in range(len(vars_)) if j not in (gi, ti)]
    ri = [j for j in ri if j not in (gi, ti)]
    if not ri:
        raise ValueError("Choose at least one reference (housekeeping) gene column.")
    e_t = float(params.get("effTarget", 100)) / 100
    e_r = float(params.get("effRef", 100)) / 100
    if not (0.5 <= e_t <= 1.5 and 0.5 <= e_r <= 1.5):
        raise ValueError("Efficiencies must be between 50% and 150%.")
    base_t, base_r = 1 + e_t, 1 + e_r
    groups = _cells(vars_[gi])
    ct_t = vars_[ti]["num"]
    ct_r = np.column_stack([vars_[j]["num"] for j in ri])
    ok = ~np.isnan(ct_t) & ~np.isnan(ct_r).any(axis=1) & np.array([g is not None for g in groups])
    if ok.sum() < 2:
        raise ValueError("There are too few rows with a group and all Ct values.")
    g = np.array([str(v) for v in groups], dtype=object)[ok]
    ct_t, ref = ct_t[ok], ct_r[ok].mean(axis=1)
    levs = list(dict.fromkeys(g))
    ctrl = params.get("control") or levs[0]
    if ctrl not in levs:
        raise ValueError(f"The control group '{ctrl}' has no complete rows.")
    level = float(params.get("ciLevel", 0.95))
    pct = f"{level * 100:g}%"
    pfaffl = abs(e_t - 1) > 1e-9 or abs(e_r - 1) > 1e-9
    # Log2 relative quantity per sample, so groups can be averaged and tested on a log scale.
    if pfaffl:
        lq = -ct_t * math.log2(base_t) + ref * math.log2(base_r)
    else:
        lq = -(ct_t - ref)  # = -delta Ct
    mc = lq[g == ctrl].mean()
    l2fc = lq - mc  # log2 fold change against the control mean (= -delta-delta Ct)
    rows, summary = [], []
    ctrl_vals = l2fc[g == ctrl]
    for L in levs:
        v = l2fc[g == L]
        m = v.mean()
        if len(v) > 1:
            q = stats.t.ppf(1 - (1 - level) / 2, len(v) - 1)
            h = q * v.std(ddof=1) / math.sqrt(len(v))
        else:
            h = None
        p = None
        if L != ctrl and len(v) > 1 and len(ctrl_vals) > 1:
            p = float(stats.ttest_ind(v, ctrl_vals).pvalue)
        dct = float(np.mean((ct_t - ref)[g == L]))
        rows.append(row_cells(L, [len(v), num(dct), num(-m), num(2 ** m), _ci(2 ** (m - h), 2 ** (m + h)) if h is not None else None, num(p), p_summary(p) if p is not None else ""],
                              ["int", "sig4", "sig4", "sig4", "ci", "p", "text"]))
        summary.append({"group": L, "n": len(v), "fold": num(2 ** m), "lo": num(2 ** (m - h)) if h is not None else None,
                        "hi": num(2 ** (m + h)) if h is not None else None, "p": num(p), "ddct": num(-m)})
    per = [row_cells(str(g[i]), [num(ct_t[i]), num(ref[i]), num(ct_t[i] - ref[i]), num(-l2fc[i]), num(2 ** l2fc[i])], ["sig4"] * 5) for i in range(len(g))]
    method = ("Pfaffl: efficiencies " + f"{e_t * 100:g}% (target) and {e_r * 100:g}% (reference)") if pfaffl else "Livak (2^-ΔΔCt), both efficiencies 100%"
    refnames = ", ".join(vars_[j]["name"] for j in ri)
    info = [row("Method", method, fmt="text"), row("Target gene", vars_[ti]["name"], fmt="text"),
            row("Reference gene(s)", refnames + (" (mean Ct)" if len(ri) > 1 else ""), fmt="text"),
            row("Control group", ctrl, fmt="text"),
            row("P values", "Unpaired t test of each group against the control, on the log2 scale (ΔCt).", fmt="text"),
            row("Rows analyzed", int(ok.sum()), fmt="int"), row("Rows skipped", int(n - ok.sum()), fmt="int")]
    return {"tabs": [{"title": "Fold change", "columns": ["Group", "N", "Mean ΔCt", "ΔΔCt", "Fold change", f"{pct} CI", "P value", "Summary"], "rows": rows},
                     {"title": "Each sample", "columns": ["", "Target Ct", "Reference Ct", "ΔCt", "ΔΔCt", "Fold change"], "rows": per},
                     {"title": "Method", "columns": ["", ""], "rows": info}],
            "values": {"groups": summary, "control": ctrl, "pfaffl": pfaffl, "table": {"kind": "column",
                       "columns": [{"title": L, "values": [num(2 ** v) for v in l2fc[g == L]]} for L in levs]}}}
