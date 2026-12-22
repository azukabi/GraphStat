"""Multiple comparisons after ANOVA: Tukey, Dunnett, Sidak, Bonferroni, Holm-Sidak,
Fisher's LSD, Games-Howell and Dunn's test."""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells

LABELS = {
    "tukey": "Tukey's multiple comparisons test",
    "dunnett": "Dunnett's multiple comparisons test",
    "sidak": "Šídák's multiple comparisons test",
    "bonferroni": "Bonferroni's multiple comparisons test",
    "holmSidak": "Holm-Šídák's multiple comparisons test",
    "fisher": "Uncorrected Fisher's LSD",
    "gamesHowell": "Games-Howell's multiple comparisons test",
    "dunn": "Dunn's multiple comparisons test",
}


def s4(x):
    if x is None or not math.isfinite(x):
        return ""
    if x == 0:
        return "0.000"
    a = abs(x)
    if 1e4 <= a < 1e12:
        return f"{x:.0f}"
    if a < 1e-4 or a >= 1e12:
        return f"{x:.3e}"
    return _pad(x)


def _pad(x):
    """Four significant digits, keeping trailing zeros (3.500, not 3.5)."""
    digits = 4 - int(math.floor(math.log10(abs(x)))) - 1
    return f"{x:.{max(0, digits)}f}"


def p_text(p):
    if p is None:
        return ""
    if p < 0.0001:
        return "<0.0001"
    if p > 0.9999:
        return ">0.9999"
    return f"{p:.4f}"


def pairs(k, mode="all", control=0):
    if mode == "control":
        return [(control, j) for j in range(k) if j != control]
    return [(i, j) for i in range(k) for j in range(i + 1, k)]


def _dunnett_cdf(c, corr, df, seed=12345):
    m = corr.shape[0]
    if m == 1:
        return float(stats.t.cdf(c, df) - stats.t.cdf(-c, df)) if np.isfinite(df) else float(stats.norm.cdf(c) - stats.norm.cdf(-c))
    dist = stats.multivariate_t(loc=np.zeros(m), shape=corr, df=df if np.isfinite(df) else 1e6, seed=seed)
    return float(dist.cdf(np.full(m, c), lower_limit=np.full(m, -c), random_state=np.random.default_rng(seed)))


def compare(comps, method, k, alpha=0.05, level=None, corr=None):
    """Adjusted P values and confidence intervals.

    comps: list of dicts with diff, se, df (and n1, n2 for display). For Dunn's test,
    `diff` is the rank difference and `se` its standard error (df = inf).
    Returns the same dicts with keys t (or q or z), p, lo, hi added.
    """
    level = level if level is not None else 1 - alpha
    m = len(comps)
    out = []
    for c in comps:
        c = dict(c)
        d, se, df = c["diff"], c["se"], c.get("df", math.inf)
        stat = d / se if se > 0 else math.inf
        c["t"] = stat
        if method in ("tukey", "gamesHowell"):
            q = abs(stat) * math.sqrt(2)
            c["q"] = q
            c["p"] = float(stats.studentized_range.sf(q, k, df)) if math.isfinite(q) else 0.0
            qc = float(stats.studentized_range.ppf(level, k, df))
            c["lo"], c["hi"] = d - qc / math.sqrt(2) * se, d + qc / math.sqrt(2) * se
        elif method == "dunn":
            c["z"] = abs(stat)
            p1 = float(2 * stats.norm.sf(abs(stat)))
            c["p"] = min(1.0, p1 * m)
        else:
            p1 = float(2 * (stats.t.sf(abs(stat), df) if math.isfinite(df) else stats.norm.sf(abs(stat))))
            c["pUnadj"] = p1
            if method == "fisher":
                c["p"] = p1
                a = 1 - level
            elif method == "bonferroni":
                c["p"] = min(1.0, p1 * m)
                a = (1 - level) / m
            else:  # sidak, holmSidak (adjusted below), dunnett (replaced below)
                c["p"] = 1 - (1 - p1) ** m
                a = 1 - level ** (1 / m)
            tc = float(stats.t.ppf(1 - a / 2, df)) if math.isfinite(df) else float(stats.norm.ppf(1 - a / 2))
            c["lo"], c["hi"] = d - tc * se, d + tc * se
        out.append(c)

    if method == "holmSidak":
        order = np.argsort([c["pUnadj"] for c in out])
        running = 0.0
        for rank, idx in enumerate(order):
            adj = 1 - (1 - out[idx]["pUnadj"]) ** (m - rank)
            running = max(running, adj)
            out[idx]["p"] = min(1.0, running)
            out[idx]["lo"] = out[idx]["hi"] = None

    if method == "dunnett":
        if corr is None:
            corr = np.full((m, m), 0.5)
            np.fill_diagonal(corr, 1.0)
        df = out[0].get("df", math.inf)
        for c in out:
            c["p"] = max(0.0, min(1.0, 1 - _dunnett_cdf(abs(c["t"]), corr, df)))
        try:
            crit = optimize.brentq(lambda x: _dunnett_cdf(x, corr, df) - level, 0.5, 50, xtol=1e-6)
        except ValueError:
            crit = float(stats.t.ppf(1 - (1 - level) / 2, df))
        for c in out:
            c["lo"], c["hi"] = c["diff"] - crit * c["se"], c["diff"] + crit * c["se"]
    return out


def tables(comps, names, method, alpha, level, kind="mean"):
    """Result tabs for a set of comparisons."""
    m = len(comps)
    diff_lab = {"mean": "Mean diff.", "rank": "Mean rank diff.", "ranksum": "Rank sum diff."}[kind]
    has_ci = kind == "mean" and method != "holmSidak"
    cols = ["Comparison", diff_lab]
    if has_ci:
        cols.append(f"{level * 100:.2f}% CI of diff.")
    cols += ["Below threshold?", "Summary", "Adjusted P Value"]
    rows = [
        row("Number of families", 1, fmt="int"),
        row("Number of comparisons per family", m, fmt="int"),
        row("Alpha", f"{alpha:g}", fmt="text"),
        row(LABELS[method], section=True),
    ]
    for c in comps:
        label = f"{names[c['i']]} vs. {names[c['j']]}"
        cells = [s4(c["diff"])]
        fmts = ["text"]
        if has_ci:
            cells.append(f"{s4(c['lo'])} to {s4(c['hi'])}")
            fmts.append("text")
        cells += ["Yes" if c["p"] < alpha else "No", p_summary(c["p"]), p_text(c["p"])]
        fmts += ["text", "text", "text"]
        rows.append(row_cells(label, cells, fmts))
    main = {"title": "Multiple comparisons", "columns": cols, "rows": rows}

    if kind == "mean":
        stat_lab = {"tukey": "q", "gamesHowell": "q"}.get(method, "t")
        dcols = ["Test details", "Mean 1", "Mean 2", "Mean diff.", "SE of diff.", "n1", "n2", stat_lab, "DF"]
        drows = []
        for c in comps:
            st = c.get("q") if stat_lab == "q" else abs(c["t"])
            drows.append(row_cells(f"{names[c['i']]} vs. {names[c['j']]}",
                                   [num(c["m1"]), num(c["m2"]), num(c["diff"]), num(c["se"]), c["n1"], c["n2"], num(st),
                                    num(c["df"])],
                                   ["sig4", "sig4", "sig4", "sig4", "int", "int", "sig4", "df"]))
    else:
        lab = "Mean rank" if kind == "rank" else "Rank sum"
        dcols = ["Test details", f"{lab} 1", f"{lab} 2", diff_lab, "n1", "n2", "Z"]
        drows = [row_cells(f"{names[c['i']]} vs. {names[c['j']]}",
                           [num(c["m1"]), num(c["m2"]), num(c["diff"]), c["n1"], c["n2"], num(c["z"])],
                           ["sig4", "sig4", "sig4", "int", "int", "sig4"]) for c in comps]
    details = {"title": "Test details", "columns": dcols, "rows": drows}
    return [main, details]


def compact_letters(k, comps, alpha, order):
    """Compact letter display (groups sharing a letter are not significantly different).

    `order` lists group indices from the highest mean to the lowest.
    """
    sig = set()
    for c in comps:
        if c["p"] < alpha:
            sig.add((c["i"], c["j"]))
            sig.add((c["j"], c["i"]))
    # insert-and-absorb
    sets = [set(range(k))]
    for i, j in sorted(p for p in sig if p[0] < p[1]):
        new = []
        for s in sets:
            if i in s and j in s:
                new.append(s - {i})
                new.append(s - {j})
            else:
                new.append(s)
        # absorb sets contained in others
        new = [s for s in new if s]
        sets = [s for idx, s in enumerate(new) if not any((s < t) or (s == t and jdx < idx) for jdx, t in enumerate(new) if jdx != idx)]
    # name letters in order of the best-ranked member
    sets.sort(key=lambda s: min(order.index(g) for g in s))
    labels = {g: [] for g in range(k)}
    for n, s in enumerate(sets):
        for g in s:
            labels[g].append(chr(65 + n) if n < 26 else f"L{n}")
    return {g: " ".join(v) for g, v in labels.items()}
