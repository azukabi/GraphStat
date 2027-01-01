"""0.18: resampling methods (bootstrap confidence intervals and permutation tests) and the aligned
rank transform (ART) ANOVA for two-factor designs whose residuals are not normal."""
import math

import numpy as np
from scipy import stats

from ._util import clean, matched_rows, num, p_summary, row, row_cells, yes_no
from .twoway import Grouped, _ordinary_fit

STATS = {
    "mean": ("Mean", np.mean),
    "median": ("Median", np.median),
    "sd": ("Standard deviation", lambda x, axis=-1: np.std(x, ddof=1, axis=axis)),
    "trimmed": ("20% trimmed mean", lambda x, axis=-1: stats.trim_mean(x, 0.2, axis=axis)),
}
METHODS = {"bca": "BCa (bias corrected and accelerated)", "percentile": "Percentile", "basic": "Basic (reverse percentile)"}


def _batch(data):
    """Resamples per batch, so memory stays near 20 million values however big the table (0.18)."""
    n = sum(len(c.get("values") or []) for c in data.get("columns") or [])
    return max(1, int(2e7 // max(1, n)))


def _hist(samples, title):
    s = np.asarray(samples, dtype=float)
    s = s[np.isfinite(s)]
    if not len(s):
        return None
    counts, edges = np.histogram(s, bins=40)
    centers = (edges[:-1] + edges[1:]) / 2
    return {"kind": "histogram", "centers": [num(c) for c in centers], "width": num(edges[1] - edges[0]),
            "yLabel": "Number of resamples", "xLabel": title, "sets": [{"title": title, "y": [int(c) for c in counts]}]}


def run_bootstrap(data, params):
    """Bootstrap confidence intervals for a statistic of each data set, and for the difference
    between two data sets (resampled independently, or as pairs when the design is paired)."""
    stat = params.get("statistic", "mean")
    if stat not in STATS:
        raise ValueError(f"Unknown statistic: {stat}")
    label, fn = STATS[stat]
    method = params.get("method", "bca")
    if method not in METHODS:
        raise ValueError(f"Unknown interval method: {method}")
    B = int(params.get("resamples", 10000))
    B = max(200, min(B, 200000))
    level = float(params.get("ciLevel", 0.95))
    seed = int(params.get("seed", 18001))
    diff = params.get("difference", "none")  # none | unpaired | paired
    cols = data.get("columns") or []
    if not cols:
        raise ValueError("Choose at least one data set.")
    rng = np.random.default_rng(seed)
    pct = f"{100 * level:g}%"
    rows = []
    chart = None
    for c in cols:
        x = clean(c.get("values") or [])
        if len(x) < 3:
            rows.append(row_cells(c["title"], [len(x), None, None, None, None, None], ["int", "sig4", "sig4", "sig4", "sig4", "sig4"]))
            continue
        res = stats.bootstrap((x,), fn, n_resamples=B, confidence_level=level, method=method, random_state=rng, vectorized=True, axis=-1, batch=_batch(data))
        est = float(fn(x, axis=-1))
        rows.append(row_cells(c["title"], [len(x), num(est), num(res.confidence_interval.low), num(res.confidence_interval.high), num(res.standard_error),
                                           num(float(np.mean(res.bootstrap_distribution)) - est)], ["int", "sig4", "sig4", "sig4", "sig4", "sig4"]))
        if chart is None:
            chart = _hist(res.bootstrap_distribution, f"{label} of {c['title']}")
    tabs = [{"title": "Bootstrap CIs", "columns": ["", "N", label, f"{pct} CI lower", f"{pct} CI upper", "Bootstrap SE", "Bias"], "rows": rows}]
    values = {"estimates": [num(r["cells"][1]) for r in rows], "lo": [num(r["cells"][2]) for r in rows], "hi": [num(r["cells"][3]) for r in rows]}
    if diff in ("unpaired", "paired"):
        if len(cols) != 2:
            raise ValueError("A difference needs exactly two data sets.")
        a, b = cols
        if diff == "paired":
            mat, _, _ = matched_rows(data)
            if len(mat) < 3:
                raise ValueError("A paired bootstrap needs at least three complete pairs.")
            xa, xb = mat[:, 0], mat[:, 1]
            f2 = lambda u, v, axis=-1: fn(v, axis=axis) - fn(u, axis=axis)  # noqa: E731
            res = stats.bootstrap((xa, xb), f2, paired=True, n_resamples=B, confidence_level=level, method=method, random_state=rng, vectorized=True, axis=-1, batch=_batch(data))
        else:
            xa, xb = clean(a.get("values") or []), clean(b.get("values") or [])
            if len(xa) < 3 or len(xb) < 3:
                raise ValueError("Each data set needs at least three values.")
            f2 = lambda u, v, axis=-1: fn(v, axis=axis) - fn(u, axis=axis)  # noqa: E731
            res = stats.bootstrap((xa, xb), f2, n_resamples=B, confidence_level=level, method=method, random_state=rng, vectorized=True, axis=-1, batch=_batch(data))
        est = float(fn(xb) - fn(xa))
        lo, hi = float(res.confidence_interval.low), float(res.confidence_interval.high)
        dname = f"{label} of {b['title']} − {label.lower()} of {a['title']}" if diff == "unpaired" else f"{label} of {b['title']} − {a['title']} (paired)"
        tabs.append({"title": "Difference", "columns": ["", ""], "rows": [
            row("Difference", dname, fmt="text"),
            row("Estimate", num(est), fmt="sig4"),
            row(f"{pct} CI", f"{lo:.4g} to {hi:.4g}", fmt="text"),
            row("Bootstrap SE", num(res.standard_error), fmt="sig4"),
            row("Does the interval include 0?", yes_no(lo <= 0 <= hi), fmt="text"),
        ], "chart": _hist(res.bootstrap_distribution, "Difference")})
        values.update({"diff": num(est), "diffLo": num(lo), "diffHi": num(hi)})
    tabs.append({"title": "Method", "columns": ["", ""], "rows": [
        row("Statistic", label, fmt="text"),
        row("Interval", METHODS[method], fmt="text"),
        row("Resamples", B, fmt="int"),
        row("Random seed", seed, fmt="int"),
    ]})
    if chart:
        tabs[0]["chart"] = chart
    return {"tabs": tabs, "values": values}


def run_permutation(data, params):
    """Permutation tests: two unpaired groups (difference of means or medians), two paired groups
    (sign flips of the differences) or three or more groups (one-way ANOVA F)."""
    design = params.get("design", "unpaired")  # unpaired | paired | anova
    stat = params.get("statistic", "mean")  # mean | median (two groups)
    B = max(999, min(int(params.get("permutations", 20000)), 500000))
    seed = int(params.get("seed", 18002))
    alt = params.get("tail", "two-sided")  # two-sided | greater | less
    cols = data.get("columns") or []
    if len(cols) > 2:
        design = "anova"
    rng = np.random.default_rng(seed)
    centre = np.median if stat == "median" else np.mean
    if design == "paired":
        if len(cols) != 2:
            raise ValueError("Choose exactly two data sets.")
        mat, _, _ = matched_rows(data)
        if len(mat) < 2:
            raise ValueError("The paired test needs at least two complete pairs.")
        d = mat[:, 1] - mat[:, 0]
        fn = lambda u, axis=-1: centre(u, axis=axis)  # noqa: E731
        res = stats.permutation_test((d,), fn, permutation_type="samples", n_resamples=B, alternative=alt, random_state=rng, vectorized=True, batch=_batch(data))
        what = f"{'Median' if stat == 'median' else 'Mean'} of the differences ({cols[1]['title']} − {cols[0]['title']})"
        n_info = [row("Number of pairs", len(d), fmt="int")]
        total = 2 ** len(d)
    elif design == "anova":
        groups = [clean(c.get("values") or []) for c in cols]
        names = [c["title"] for c in cols]
        keep = [(g, nm) for g, nm in zip(groups, names) if len(g)]
        if len(keep) < 2:
            raise ValueError("Choose at least two data sets with values.")
        groups = [g for g, _ in keep]

        def fstat(*gs, axis=-1):
            allv = np.concatenate(gs, axis=axis)
            gm = allv.mean(axis=axis, keepdims=True)
            ssb = sum(g.shape[axis] * (g.mean(axis=axis, keepdims=True) - gm) ** 2 for g in gs)
            ssw = sum(((g - g.mean(axis=axis, keepdims=True)) ** 2).sum(axis=axis, keepdims=True) for g in gs)
            k, N = len(gs), allv.shape[axis]
            return np.squeeze((ssb / (k - 1)) / (ssw / (N - k)), axis=axis)

        res = stats.permutation_test(groups, fstat, permutation_type="independent", n_resamples=B, alternative="greater", random_state=rng, vectorized=True, batch=_batch(data))
        alt = "greater"
        what = "One-way ANOVA F"
        n_info = [row(f"N ({nm})", len(g), fmt="int") for g, nm in keep]
        N = sum(len(g) for g in groups)
        total = math.factorial(N)
        for g in groups:
            total //= math.factorial(len(g))
        p_classic = float(stats.f_oneway(*groups).pvalue)
    else:
        if len(cols) != 2:
            raise ValueError("Choose exactly two data sets.")
        a, b = clean(cols[0].get("values") or []), clean(cols[1].get("values") or [])
        if len(a) < 2 or len(b) < 2:
            raise ValueError("Each data set needs at least two values.")
        fn = lambda u, v, axis=-1: centre(v, axis=axis) - centre(u, axis=axis)  # noqa: E731
        res = stats.permutation_test((a, b), fn, permutation_type="independent", n_resamples=B, alternative=alt, random_state=rng, vectorized=True, batch=_batch(data))
        what = f"Difference of {'medians' if stat == 'median' else 'means'} ({cols[1]['title']} − {cols[0]['title']})"
        n_info = [row(f"N ({cols[0]['title']})", len(a), fmt="int"), row(f"N ({cols[1]['title']})", len(b), fmt="int")]
        total = math.comb(len(a) + len(b), len(a))
    exact = total <= B
    p = float(res.pvalue)
    rows = [
        row("Test statistic", what, fmt="text"),
        row("Observed value", num(res.statistic), fmt="sig4"),
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row("Significant (alpha = 0.05)?", yes_no(p < 0.05), fmt="text"),
        row("One- or two-tailed", {"two-sided": "Two-tailed", "greater": "One-tailed (greater)", "less": "One-tailed (less)"}[alt], fmt="text"),
        row("Exact or Monte Carlo", "Exact (every rearrangement)" if exact else f"Monte Carlo ({B:,} random rearrangements)", fmt="text"),
        row("Random seed", seed, fmt="int"),
    ]
    if design == "anova":
        rows.insert(4, row("Classic F test P value, for comparison", num(p_classic), fmt="p"))
    return {"tabs": [{"title": "Permutation test", "columns": ["", ""], "rows": rows + n_info, "chart": _hist(res.null_distribution, "Statistic under the null hypothesis")}],
            "values": {"p": num(p), "statistic": num(res.statistic), "exact": exact}}


def _rank_cells(g, aligned):
    """Rank every aligned value in one pool (ties get their average rank), back into cells."""
    flat = [(r, c, i) for r in range(g.R) for c in range(g.C) for i in range(len(aligned[r][c]))]
    ranks = stats.rankdata([aligned[r][c][i] for r, c, i in flat])
    out = [[[] for _ in range(g.C)] for _ in range(g.R)]
    for (r, c, _), k in zip(flat, ranks):
        out[r][c].append(float(k))
    return out


def _cell_stats(cells, R, C):
    n = np.zeros((R, C))
    m = np.zeros((R, C))
    ss = np.zeros((R, C))
    for r in range(R):
        for c in range(C):
            v = np.array(cells[r][c], dtype=float)
            n[r, c] = len(v)
            if len(v):
                m[r, c] = v.mean()
                ss[r, c] = float(((v - v.mean()) ** 2).sum())
    return n, m, ss


def run_art(data, params):
    """Aligned rank transform ANOVA (Wobbrock et al. 2011) for a grouped table: rows are one factor,
    data sets the other. Each effect is tested on its own aligned and ranked copy of the data."""
    g = Grouped(data)
    if g.summary:
        raise ValueError("The aligned rank transform needs the raw values, not means and SDs.")
    if g.R < 2 or g.C < 2:
        raise ValueError("The aligned rank transform needs at least two rows and two data sets.")
    alpha = float(params.get("alpha", 0.05))
    y = [[np.array([v for _, v in g.cells[r][c]], dtype=float) for c in range(g.C)] for r in range(g.R)]
    if any(len(y[r][c]) == 0 for r in range(g.R) for c in range(g.C)):
        raise ValueError("Every row and data set needs at least one value (a cell is empty).")
    allv = np.concatenate([y[r][c] for r in range(g.R) for c in range(g.C)])
    gm = float(allv.mean())
    cm = np.array([[y[r][c].mean() for c in range(g.C)] for r in range(g.R)])
    rm = np.array([np.concatenate(y[r]).mean() for r in range(g.R)])
    colm = np.array([np.concatenate([y[r][c] for r in range(g.R)]).mean() for c in range(g.C)])
    effects = {
        "inter": lambda r, c: cm[r, c] - rm[r] - colm[c] + gm,
        "row": lambda r, c: rm[r] - gm,
        "col": lambda r, c: colm[c] - gm,
    }
    names = {"inter": "Interaction", "row": "Row factor", "col": "Column factor"}
    posthoc = params.get("posthoc", "tukey")  # none | tukey | holm | bonferroni
    post_rows = []
    out_rows = []
    vals = {}
    check = []
    for key in ("inter", "row", "col"):
        aligned = [[list(y[r][c] - cm[r, c] + effects[key](r, c)) for c in range(g.C)] for r in range(g.R)]
        # Wobbrock's check: each aligned response should sum to about zero.
        check.append(abs(sum(sum(a) for rr in aligned for a in [rr[c] for c in range(g.C)])))
        ranked = _rank_cells(g, aligned)
        n, m, ss = _cell_stats(ranked, g.R, g.C)
        fit = _ordinary_fit(n, m, ss, True)
        sst, df = fit["terms"][key]
        F = (sst / df) / fit["ms_res"]
        p = float(stats.f.sf(F, df, fit["df_res"]))
        eta = sst / (sst + fit["ms_res"] * fit["df_res"])  # partial eta squared on the ranks (0.19)
        out_rows.append(row_cells(names[key], [num(F), int(df), int(fit["df_res"]), num(p), p_summary(p), yes_no(p < alpha), num(eta)], ["sig4", "int", "int", "p", "text", "text", "sig4"]))
        vals[key] = {"F": num(F), "df": int(df), "dfd": int(fit["df_res"]), "p": num(p), "eta2": num(eta)}
        if key in ("row", "col") and posthoc != "none":
            post_rows += _art_contrasts(key, g, n, m, fit, posthoc, alpha)
    tabs = [
        {"title": "ART ANOVA", "columns": ["Source of variation", "F", "DFn", "DFd", "P value", "Summary", "Significant?", "Partial η² (ranks)"], "rows": out_rows},
        {"title": "Method", "columns": ["", ""], "rows": [
            row("Method", "Aligned rank transform, then a full factorial ANOVA on the ranks for each effect", fmt="text"),
            row("Rows (levels of the row factor)", g.R, fmt="int"),
            row("Data sets (levels of the column factor)", g.C, fmt="int"),
            row("Total values", int(len(allv)), fmt="int"),
            row("Aligned responses sum to zero?", yes_no(max(check) < 1e-6 * max(1.0, float(np.abs(allv).sum()))), fmt="text"),
            row("Reference", "Wobbrock, Findlater, Gergle and Higgins (2011), CHI", fmt="text"),
        ]},
    ]
    if post_rows:
        adj = {"tukey": "Tukey", "holm": "Holm-Sidak", "bonferroni": "Bonferroni"}[posthoc]
        tabs.insert(1, {"title": "Multiple comparisons", "columns": ["Comparison", "Mean rank diff.", f"{adj} adjusted P", "Summary", "Significant?", "Rank effect size d"], "rows": post_rows})
        tabs[-1]["rows"].append(row("Multiple comparisons", f"Main effects only, on each effect's own aligned ranks (ART-C, Elkin et al. 2021), {adj} adjusted", fmt="text"))
    return {"tabs": tabs, "values": vals}


def _art_contrasts(key, g, n, m, fit, method, alpha):
    """Pairwise comparisons of one factor's levels on that effect's aligned ranks: the levels' marginal means
    (each cell weighted equally), a t test with the ANOVA's residual mean square, and an adjusted P value."""
    L = g.R if key == "row" else g.C
    other = g.C if key == "row" else g.R
    names = g.row_names if key == "row" else g.col_names
    cell = (lambda i, k: (i, k)) if key == "row" else (lambda i, k: (k, i))
    marg = [float(np.mean([m[cell(i, k)] for k in range(other)])) for i in range(L)]
    mse, dfd = fit["ms_res"], fit["df_res"]
    pairs = [(i, j) for i in range(L) for j in range(i + 1, L)]
    out = []
    raw = []
    for i, j in pairs:
        var = mse * sum(1.0 / n[cell(i, k)] + 1.0 / n[cell(j, k)] for k in range(other)) / other ** 2
        diff = marg[i] - marg[j]
        t = diff / math.sqrt(var)
        if method == "tukey":
            p = float(stats.studentized_range.sf(abs(t) * math.sqrt(2), L, dfd)) if L > 2 else float(2 * stats.t.sf(abs(t), dfd))
        else:
            p = float(2 * stats.t.sf(abs(t), dfd))
        raw.append(p)
        out.append([f"{names[i]} vs. {names[j]}", diff, p, diff / math.sqrt(mse)])
    if method in ("holm", "bonferroni"):
        mcount = len(raw)
        if method == "bonferroni":
            adj = [min(1.0, p * mcount) for p in raw]
        else:
            order = np.argsort(raw)
            adj = [0.0] * mcount
            run = 0.0
            for rank, k in enumerate(order):
                run = max(run, 1 - (1 - raw[k]) ** (mcount - rank))
                adj[k] = min(1.0, run)
        for o, a in zip(out, adj):
            o[2] = a
    rows = [row(("Row factor" if key == "row" else "Column factor"), section=True)]
    for lab, diff, p, d in out:
        rows.append(row_cells(lab, [num(diff), num(p), p_summary(p), yes_no(p < alpha), num(d)], ["sig4", "p", "text", "text", "sig4"]))
    return rows
