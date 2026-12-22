"""Compare observed with expected counts, plot a function, and simulate data."""
import ast
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells, yes_no
from .transforms import grid, out_table, result_tabs


# ---------- observed vs expected ----------

def run_obsexp(data, params):
    kind, x, titles, cols, n = grid(data)
    if not cols:
        raise ValueError("Choose the column of observed counts.")
    obs_all = cols[0]["reps"][0]
    keep = [i for i, v in enumerate(obs_all) if v is not None]
    obs = np.array([float(obs_all[i]) for i in keep])
    labels = [titles[i] or f"Row {i + 1}" for i in keep]
    if np.any(obs < 0) or not np.allclose(obs, np.round(obs)):
        raise ValueError("Observed values must be counts: whole numbers, zero or more.")
    exp_in = params.get("expected") or []
    if len(exp_in) < len(obs):
        exp_in = list(exp_in) + [None] * (len(obs) - len(exp_in))
    if any(e is None for e in exp_in[: len(obs)]):
        exp_in = [1.0] * len(obs) if not any(e is not None for e in exp_in) else exp_in
        if any(e is None for e in exp_in[: len(obs)]):
            raise ValueError("Enter an expected value for every category.")
    e = np.array([float(v) for v in exp_in[: len(obs)]])
    total = obs.sum()
    if params.get("as", "counts") == "percent" or abs(e.sum() - total) > 1e-6 * max(1, total):
        e = e / e.sum() * total  # percents or ratios: scale to the observed total
    test = params.get("test", "chi2")  # chi2 | binomial
    level = float(params.get("alpha", 0.05))
    rows = []
    vals = {}
    if test == "binomial":
        if len(obs) != 2:
            raise ValueError("The binomial test needs exactly two categories.")
        p0 = e[0] / total
        k = int(obs[0])
        r = stats.binomtest(k, int(total), p0)
        vals = {"p": num(r.pvalue)}
        rows += [row("Binomial test", section=True), row("P value (two-tailed)", num(r.pvalue), fmt="p"), row("P value summary", p_summary(r.pvalue), fmt="text"),
                 row(f"Is discrepancy significant (P < {level:g})?", yes_no(r.pvalue < level), fmt="text")]
    else:
        if params.get("yates") and len(obs) == 2:
            chi = float(np.sum((np.abs(obs - e) - 0.5) ** 2 / e))
        else:
            chi = float(np.sum((obs - e) ** 2 / e))
        df = len(obs) - 1
        p = float(stats.chi2.sf(chi, df))
        vals = {"chi2": num(chi), "df": df, "p": num(p)}
        rows += [row("Chi-square test", section=True), row("Chi-square", num(chi), fmt="sig4"), row("DF", df, fmt="int"),
                 row("P value (two-tailed)", num(p), fmt="p"), row("P value summary", p_summary(p), fmt="text"),
                 row(f"Is discrepancy significant (P < {level:g})?", yes_no(p < level), fmt="text")]
        if np.any(e < 5):
            rows.append(row("Warning", "Some expected counts are below 5, so the chi-square P value is approximate.", fmt="text"))
    tab = [row_cells(labels[i], [num(e[i]), int(obs[i]), num(100 * e[i] / total), num(100 * obs[i] / total)], ["sig4", "int", "sig4", "sig4"]) for i in range(len(obs))]
    tab.append(row_cells("TOTAL", [num(e.sum()), int(total), 100.0, 100.0], ["sig4", "int", "sig4", "sig4"]))
    vals["expected"] = [num(v) for v in e]
    return {"tabs": [{"title": "Goodness of fit", "columns": ["", ""], "rows": rows},
                     {"title": "Observed and expected", "columns": ["Outcome", "Expected #", "Observed #", "Expected %", "Observed %"], "rows": tab}],
            "values": vals}


# ---------- a safe expression evaluator ----------

FUNCS = {
    "exp": np.exp, "ln": np.log, "log": np.log10, "log10": np.log10, "log2": np.log2, "sqrt": np.sqrt, "abs": np.abs,
    "sin": np.sin, "cos": np.cos, "tan": np.tan, "asin": np.arcsin, "acos": np.arccos, "atan": np.arctan,
    "sinh": np.sinh, "cosh": np.cosh, "tanh": np.tanh, "floor": np.floor, "ceil": np.ceil, "round": np.round,
    "min": np.minimum, "max": np.maximum,
}
CONSTS = {"pi": math.pi, "e": math.e}


def compile_expr(text, names):
    """Parse a formula such as  Bottom + (Top-Bottom)/(1+10^((LogEC50-X)*HillSlope)).
    ^ means power. Only numbers, the given names, + - * / ^ and the functions above are allowed."""
    import re
    src = re.sub(r"^\s*[yY]\s*=", "", text.strip()).strip()
    src = src.replace("^", "**")
    try:
        tree = ast.parse(src, mode="eval")
    except SyntaxError as err:
        raise ValueError(f"The equation can't be read: {err.msg}.")
    allowed = set(names) | set(FUNCS) | set(CONSTS)
    for node in ast.walk(tree):
        if isinstance(node, ast.Name):
            if node.id not in allowed:
                raise ValueError(f'"{node.id}" is not a known name. Use X, the parameters you defined, or a function such as exp, ln, log, sqrt.')
        elif isinstance(node, ast.Call):
            if not isinstance(node.func, ast.Name) or node.func.id not in FUNCS:
                raise ValueError("Only these functions can be used: " + ", ".join(sorted(FUNCS)) + ".")
        elif not isinstance(node, (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Constant, ast.Load, ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow, ast.USub, ast.UAdd, ast.Mod)):
            raise ValueError("The equation may only use numbers, X, parameters, + - * / ^ and functions.")
    code = compile(tree, "<equation>", "eval")

    def f(env):
        with np.errstate(all="ignore"):
            return eval(code, {"__builtins__": {}}, {**FUNCS, **CONSTS, **env})

    return f


def _xs(params):
    x0 = float(params.get("xFrom", 0))
    x1 = float(params.get("xTo", 10))
    if params.get("xStep"):
        step = float(params["xStep"])
        if step <= 0:
            raise ValueError("The X step must be more than zero.")
        npts = int(math.floor((x1 - x0) / step + 1e-9)) + 1
        if npts > 100000:
            raise ValueError("That makes too many points (more than 100,000).")
        return x0 + step * np.arange(npts)
    npts = int(params.get("points", 101))
    return np.linspace(x0, x1, max(2, min(100000, npts)))


def run_function(data, params):
    eq = params.get("equation", "Y = 2*X + 1")
    pars = {str(k): float(v) for k, v in (params.get("params") or {}).items()}
    f = compile_expr(eq, ["X", "x"] + list(pars))
    xs = _xs(params)
    ys = np.asarray(f({"X": xs, "x": xs, **pars}), float) * np.ones_like(xs)
    yv = [num(v) for v in ys]
    xv = [num(v) for v in xs]
    cols = [{"title": params.get("title") or "Y", "reps": [yv]}]
    table = out_table("xy", xv, [None] * len(xv), cols, "X")
    step = max(1, len(xv) // 200)
    show = [row_cells(f"{xv[i]:.6g}", [yv[i]], ["sig4"]) for i in range(0, len(xv), step)]
    chart = {"kind": "curves", "yLabel": "Y", "curves": [{"title": eq, "x": xv, "y": yv}]}
    return {"tabs": [{"title": "Function", "columns": ["X", "Y"], "rows": show, "chart": chart}], "values": {"table": table, "x": xv, "y": yv}}


# ---------- simulate data ----------

def _noise(rng, mean, params, size):
    kind = params.get("error", "gaussian")  # gaussian | relative | none
    sd = float(params.get("sd", 1))
    if kind == "none":
        return mean
    if kind == "relative":
        return mean * (1 + rng.normal(0, sd / 100.0, size))
    return mean + rng.normal(0, sd, size)


def run_sim_xy(data, params):
    seed = params.get("seed")
    rng = np.random.default_rng(None if seed in (None, "") else int(seed))
    pars = {str(k): float(v) for k, v in (params.get("params") or {}).items()}
    f = compile_expr(params.get("equation", "Y = 2*X + 1"), ["X", "x"] + list(pars))
    xs = _xs({**params, "points": params.get("points", 11)})
    reps = max(1, int(params.get("replicates", 3)))
    mean = np.asarray(f({"X": xs, "x": xs, **pars}), float) * np.ones_like(xs)
    rep_vals = [[num(v) for v in _noise(rng, mean, params, len(xs))] for _ in range(reps)]
    cols = [{"title": params.get("title") or "Simulated Y", "reps": rep_vals}]
    xv = [num(v) for v in xs]
    return {"tabs": result_tabs("xy", xv, [None] * len(xv), cols, "Simulated XY data", "X"),
            "values": {"table": out_table("xy", xv, [None] * len(xv), cols, "X")}}


def run_sim_column(data, params):
    seed = params.get("seed")
    rng = np.random.default_rng(None if seed in (None, "") else int(seed))
    groups = params.get("groups") or [{"title": "Control", "mean": 10, "sd": 2, "n": 10}, {"title": "Treated", "mean": 13, "sd": 2, "n": 10}]
    dist = params.get("distribution", "gaussian")  # gaussian | lognormal
    cols = []
    for g in groups:
        n = max(1, int(g.get("n", 10)))
        m, sd = float(g.get("mean", 0)), float(g.get("sd", 1))
        if dist == "lognormal":
            if m <= 0:
                raise ValueError("A lognormal distribution needs a mean above zero.")
            s2 = math.log(1 + (sd / m) ** 2)
            v = rng.lognormal(math.log(m) - s2 / 2, math.sqrt(s2), n)
        else:
            v = rng.normal(m, sd, n)
        cols.append({"title": g.get("title") or f"Group {len(cols) + 1}", "reps": [[num(x) for x in v]]})
    nrow = max(len(c["reps"][0]) for c in cols)
    for c in cols:
        c["reps"][0] += [None] * (nrow - len(c["reps"][0]))
    titles = [None] * nrow
    return {"tabs": result_tabs("column", None, titles, cols, "Simulated column data"), "values": {"table": out_table("column", None, titles, cols)}}


def run_sim_2x2(data, params):
    seed = params.get("seed")
    rng = np.random.default_rng(None if seed in (None, "") else int(seed))
    n1, n2 = int(params.get("n1", 50)), int(params.get("n2", 50))
    p1, p2 = float(params.get("p1", 0.3)), float(params.get("p2", 0.5))
    a = int(rng.binomial(n1, p1))
    b = int(rng.binomial(n2, p2))
    cols = [{"title": params.get("outcome1", "Outcome"), "reps": [[float(a), float(b)]]}, {"title": params.get("outcome2", "No outcome"), "reps": [[float(n1 - a), float(n2 - b)]]}]
    titles = [params.get("group1", "Group 1"), params.get("group2", "Group 2")]
    tab = [row_cells(titles[0], [a, n1 - a], ["int", "int"]), row_cells(titles[1], [b, n2 - b], ["int", "int"])]
    table = out_table("grouped", None, titles, cols)
    table["kind"] = "contingency"
    return {"tabs": [{"title": "Simulated 2x2 table", "columns": ["", cols[0]["title"], cols[1]["title"]], "rows": tab}], "values": {"table": table}}


# ---------- Monte Carlo ----------

def _hist(v, bins=20):
    v = np.asarray([x for x in v if x is not None and np.isfinite(x)], float)
    if not len(v):
        return None
    lo, hi = float(v.min()), float(v.max())
    if hi == lo:
        hi = lo + 1
    counts, edges = np.histogram(v, bins=bins, range=(lo, hi))
    w = float(edges[1] - edges[0])
    return {"centers": [float(e + w / 2) for e in edges[:-1]], "width": w, "y": [int(c) for c in counts]}


def run_montecarlo(data, params):
    """Simulate a data set many times, analyze each one and tabulate the results: power, and the spread of an estimate."""
    seed = params.get("seed")
    rng = np.random.default_rng(None if seed in (None, "") else int(seed))
    nsim = max(10, min(20000, int(params.get("simulations", 1000))))
    alpha = float(params.get("alpha", 0.05))
    test = params.get("test", "ttest")  # ttest | welch | mannwhitney | anova1 | kruskal | linreg
    ps, est = [], []
    if test == "linreg":
        pars = {str(k): float(v) for k, v in (params.get("params") or {}).items()}
        f = compile_expr(params.get("equation", "Y = 2*X + 1"), ["X", "x"] + list(pars))
        xs = _xs({**params, "points": params.get("points", 11)})
        reps = max(1, int(params.get("replicates", 1)))
        mean = np.asarray(f({"X": xs, "x": xs, **pars}), float) * np.ones_like(xs)
        X = np.tile(xs, reps)
        M = np.tile(mean, reps)
        for _ in range(nsim):
            y = _noise(rng, M, params, len(M))
            r = stats.linregress(X, y)
            ps.append(float(r.pvalue))
            est.append(float(r.slope))
        est_name = "Slope"
    else:
        groups = params.get("groups") or [{"title": "Control", "mean": 10, "sd": 2, "n": 10}, {"title": "Treated", "mean": 12, "sd": 2, "n": 10}]
        if len(groups) < 2:
            raise ValueError("Monte Carlo needs at least two groups to compare.")
        if test in ("ttest", "welch", "mannwhitney") and len(groups) != 2:
            raise ValueError("A t test or Mann-Whitney test compares exactly two groups. Use one-way ANOVA or Kruskal-Wallis for more.")
        spec = [(max(2, int(g.get("n", 10))), float(g.get("mean", 0)), float(g.get("sd", 1))) for g in groups]
        for _ in range(nsim):
            xs = [rng.normal(m, sd, n) for n, m, sd in spec]
            if test == "ttest":
                r = stats.ttest_ind(xs[1], xs[0])
                p, e = r.pvalue, float(np.mean(xs[1]) - np.mean(xs[0]))
            elif test == "welch":
                r = stats.ttest_ind(xs[1], xs[0], equal_var=False)
                p, e = r.pvalue, float(np.mean(xs[1]) - np.mean(xs[0]))
            elif test == "mannwhitney":
                p = stats.mannwhitneyu(xs[1], xs[0], alternative="two-sided").pvalue
                e = float(np.median(xs[1]) - np.median(xs[0]))
            elif test == "kruskal":
                r = stats.kruskal(*xs)
                p, e = r.pvalue, float(r.statistic)
            else:
                r = stats.f_oneway(*xs)
                p, e = r.pvalue, float(r.statistic)
            ps.append(float(p))
            est.append(e)
        est_name = {"ttest": "Difference between means", "welch": "Difference between means", "mannwhitney": "Difference between medians",
                    "kruskal": "Kruskal-Wallis H", "anova1": "F"}.get(test, "Estimate")
    ps_a = np.asarray(ps)
    est_a = np.asarray(est)
    k = int(np.sum(ps_a < alpha))
    # Wilson 95% interval for the fraction of significant results (the power).
    z = 1.959963984540054
    ph = k / nsim
    den = 1 + z * z / nsim
    mid = (ph + z * z / (2 * nsim)) / den
    half = z * math.sqrt(ph * (1 - ph) / nsim + z * z / (4 * nsim * nsim)) / den
    test_name = {"ttest": "Unpaired t test", "welch": "Welch's t test", "mannwhitney": "Mann-Whitney test", "anova1": "One-way ANOVA",
                 "kruskal": "Kruskal-Wallis test", "linreg": "Linear regression (slope vs. zero)"}.get(test, test)
    rows = [
        row("Simulations", section=True),
        row("Analysis of each simulated data set", test_name, fmt="text"),
        row("Number of simulations", nsim, fmt="int"),
        row("Random seed", "(new each time)" if seed in (None, "") else int(seed), fmt="text" if seed in (None, "") else "int"),
        row("P values", section=True),
        row(f"Simulations with P < {alpha:g}", k, fmt="int"),
        row("Fraction with P < alpha (power)", num(100 * ph), fmt="pct"),
        row("95% CI of the fraction", {"low": num(100 * (mid - half)), "high": num(100 * (mid + half))}, fmt="ci"),
        row("Median P value", num(float(np.median(ps_a))), fmt="p"),
        row(est_name, section=True),
        row("Mean", num(float(np.mean(est_a))), fmt="sig4"),
        row("SD", num(float(np.std(est_a, ddof=1))), fmt="sig4"),
        row("Median", num(float(np.median(est_a))), fmt="sig4"),
        row("2.5th percentile", num(float(np.percentile(est_a, 2.5))), fmt="sig4"),
        row("97.5th percentile", num(float(np.percentile(est_a, 97.5))), fmt="sig4"),
    ]
    hp = _hist(ps_a, 20)
    he = _hist(est_a, 25)
    tabs = [{"title": "Monte Carlo summary", "columns": ["", "Value"], "rows": rows}]
    if hp:
        tabs.append({"title": "P values", "columns": [], "rows": [],
                     "chart": {"kind": "histogram", "centers": hp["centers"], "width": hp["width"], "yLabel": "Simulations", "xLabel": "P value",
                               "sets": [{"title": "P value", "y": hp["y"]}]}})
    if he:
        tabs.append({"title": est_name, "columns": [], "rows": [],
                     "chart": {"kind": "histogram", "centers": he["centers"], "width": he["width"], "yLabel": "Simulations", "xLabel": est_name,
                               "sets": [{"title": est_name, "y": he["y"]}]}})
    return {"tabs": tabs, "values": {"power": ph, "powerLow": mid - half, "powerHigh": mid + half, "p": [num(v) for v in ps_a[:2000]],
                                     "estimate": [num(v) for v in est_a[:2000]]}}
