"""0.29: bioequivalence.

Two formulations are equivalent when the ratio of what the body sees is close enough to 1. The
work is done on the logarithm of the measurement (AUC or Cmax), because those measurements are
multiplicative: the difference of the logs is the log of the ratio. The usual reading is the 90%
confidence interval of that ratio, which has to lie inside the accepted limits (80% to 125%).

Two designs are handled. In a crossover every subject takes both formulations, in one order or the
other, so each subject is their own control and the comparison is within a subject. In a parallel
study two groups of subjects take one formulation each.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at
from .mvmodels import variables

COLUMNS = {"subject": "Subject", "period": "Period", "treatment": "Treatment", "value": "Value"}


def _records(data, params):
    """One record per measurement: subject, period, treatment and the measurement itself."""
    found, n, names = read_columns(data, params, COLUMNS, ("treatment",))
    if found.get("value") is None:
        # The measurement is often named for what it is (AUC, Cmax): take the last number column
        # that no other role is using.
        vars_, _ = variables(data)
        used = {id(v) for v in found.values() if v is not None}
        numeric = [v for v in vars_ if id(v) not in used and not (v["text"] and any(t for t in v["text"]))]
        if not numeric:
            raise ValueError('The table needs a column of measurements. Pick the columns in the analysis settings.')
        found["value"] = numeric[-1]
        names = {**names, "value": numeric[-1]["name"]}
    recs = []
    for i in range(n):
        v = num_at(found, "value", i)
        subject = text_at(found, "subject", i)
        treat = text_at(found, "treatment", i)
        period = text_at(found, "period", i)
        if v is None or not treat:
            continue
        if v <= 0:
            raise ValueError("Bioequivalence works on the logarithm of the measurement, so every value must be above zero.")
        recs.append({"subject": subject or f"S{i + 1}", "period": period, "treatment": treat, "y": math.log(v), "raw": v})
    if len(recs) < 4:
        raise ValueError("At least four measurements are needed.")
    return recs, names


def _levels(recs, key):
    out = []
    for r in recs:
        if r[key] and r[key] not in out:
            out.append(r[key])
    return out


def _pick_test(levels, params):
    """Which formulation is the test one: the setting if it names a level, else a word in the name,
    else the second level seen."""
    want = str(params.get("test") or "").strip()
    if want and want in levels:
        return want
    for lv in levels:
        if any(w in lv.lower() for w in ("test", "new", "generic", "t ", "formulation t")):
            return lv
    return levels[1] if len(levels) > 1 else levels[0]


def _fit(y, X):
    """Least squares with the rank of the design taken into account."""
    beta, _, rank, _ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    df = len(y) - rank
    if df < 1:
        raise ValueError("There are not enough measurements to fit the model.")
    mse = float(resid @ resid) / df
    xtx_inv = np.linalg.pinv(X.T @ X)
    return beta, mse, df, xtx_inv


def _crossover(recs, test, ref, alpha):
    """Subject, period and treatment as fixed effects, on the log scale."""
    subjects = _levels(recs, "subject")
    periods = _levels(recs, "period")
    y = np.array([r["y"] for r in recs])
    cols = [np.ones(len(recs))]
    for s in subjects[1:]:
        cols.append(np.array([1.0 if r["subject"] == s else 0.0 for r in recs]))
    for p in periods[1:]:
        cols.append(np.array([1.0 if r["period"] == p else 0.0 for r in recs]))
    tcol = np.array([1.0 if r["treatment"] == test else 0.0 for r in recs])
    cols.append(tcol)
    X = np.column_stack(cols)
    beta, mse, df, xtx_inv = _fit(y, X)
    k = X.shape[1] - 1
    diff = float(beta[k])
    se = math.sqrt(mse * float(xtx_inv[k, k]))
    return {"diff": diff, "se": se, "df": df, "mse": mse, "subjects": len(subjects), "periods": len(periods)}


def _parallel(recs, test, ref, alpha, equal_var):
    a = np.array([r["y"] for r in recs if r["treatment"] == test])
    b = np.array([r["y"] for r in recs if r["treatment"] == ref])
    if len(a) < 2 or len(b) < 2:
        raise ValueError("Each formulation needs at least two subjects.")
    m1, m2 = float(a.mean()), float(b.mean())
    v1, v2 = float(a.var(ddof=1)), float(b.var(ddof=1))
    n1, n2 = len(a), len(b)
    if equal_var:
        mse = ((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2)
        se = math.sqrt(mse * (1 / n1 + 1 / n2))
        df = n1 + n2 - 2
    else:
        se = math.sqrt(v1 / n1 + v2 / n2)
        df = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1))
        mse = (v1 + v2) / 2
    return {"diff": m1 - m2, "se": se, "df": df, "mse": mse, "subjects": n1 + n2, "periods": 1}


def _sequence_test(recs, alpha):
    """A sequence (carryover) effect shows up between subjects: compare the subject means of the
    two orders, which is the only honest way to test it in a two-period crossover."""
    order = {}
    for r in recs:
        order.setdefault(r["subject"], []).append((r["period"], r["treatment"]))
    seq_of = {}
    for s, items in order.items():
        items.sort(key=lambda it: it[0])
        seq_of[s] = " then ".join(t for _, t in items)
    means = {}
    for r in recs:
        means.setdefault(r["subject"], []).append(r["y"])
    groups = {}
    for s, ys in means.items():
        groups.setdefault(seq_of.get(s, "?"), []).append(float(np.mean(ys)))
    names = [k for k in groups if len(groups[k]) >= 2]
    if len(names) != 2:
        return None
    a, b = np.array(groups[names[0]]), np.array(groups[names[1]])
    t, p = stats.ttest_ind(a, b, equal_var=True)
    return {"names": names, "n": [len(a), len(b)], "t": float(t), "p": float(p), "df": len(a) + len(b) - 2}


def _power(diff, cv_log_sd, n_per_sequence, lower, upper, alpha):
    """The chance a study of this size would show equivalence, if the true ratio is this one."""
    se = cv_log_sd * math.sqrt(1 / (2 * n_per_sequence) + 1 / (2 * n_per_sequence)) if n_per_sequence else float("inf")
    df = max(1, 2 * n_per_sequence - 2)
    t_crit = stats.t.isf(alpha, df)
    if se <= 0:
        return 1.0
    lo = (diff - math.log(lower)) / se
    hi = (math.log(upper) - diff) / se
    # Both one-sided tests have to pass; the two statistics are strongly related, and the usual
    # approximation subtracts one from their separate chances.
    p = stats.t.cdf(lo - t_crit, df) + stats.t.cdf(hi - t_crit, df) - 1
    return max(0.0, min(1.0, p))


def _n_for_power(diff, sd, lower, upper, alpha, want):
    for n in range(2, 301):
        if _power(diff, sd, n, lower, upper, alpha) >= want:
            return n
    return None


def run_bioeq(data, params):
    """The ratio of two formulations, with the confidence interval the decision rests on."""
    design = str(params.get("design", "crossover"))
    alpha = float(params.get("alpha", 0.05))
    lower = float(params.get("lower", 80)) / 100
    upper = float(params.get("upper", 125)) / 100
    if not 0 < lower < 1 < upper:
        raise ValueError("The limits must straddle 100%, such as 80 and 125.")
    recs, names = _records(data, params)
    levels = _levels(recs, "treatment")
    if len(levels) != 2:
        raise ValueError(f"Bioequivalence compares two formulations; this table has {len(levels)}.")
    test = _pick_test(levels, params)
    ref = [lv for lv in levels if lv != test][0]

    fit = _parallel(recs, test, ref, alpha, bool(params.get("equalVar", True))) if design == "parallel" else _crossover(recs, test, ref, alpha)
    diff, se, df = fit["diff"], fit["se"], fit["df"]
    t_crit = stats.t.isf(alpha, df)
    lo, hi = diff - t_crit * se, diff + t_crit * se
    ratio, rlo, rhi = math.exp(diff) * 100, math.exp(lo) * 100, math.exp(hi) * 100
    inside = rlo >= lower * 100 - 1e-9 and rhi <= upper * 100 + 1e-9
    sd_log = math.sqrt(fit["mse"])
    cv = math.sqrt(math.exp(fit["mse"]) - 1) * 100

    geo = {}
    for lv in levels:
        vals = [r["raw"] for r in recs if r["treatment"] == lv]
        geo[lv] = math.exp(float(np.mean(np.log(vals)))) if vals else float("nan")

    conf = int(round((1 - 2 * alpha) * 100))
    rows = [
        row("What was compared", f"{test} against {ref}", section="The ratio"),
        row(f"Geometric mean, {test}", num(geo[test]), fmt="sig4"),
        row(f"Geometric mean, {ref}", num(geo[ref]), fmt="sig4"),
        row("Ratio of geometric means (%)", num(ratio), fmt="dec2"),
        row(f"{conf}% confidence interval (%)", f"{rlo:.2f} to {rhi:.2f}"),
        row("Accepted limits (%)", f"{lower * 100:g} to {upper * 100:g}"),
        row("Equivalent?", "Yes" if inside else "No"),
    ]
    rows.append(row("Within-subject CV (%)" if design != "parallel" else "CV (%)", num(cv), fmt="dec2", section="Spread and size"))
    rows.append(row("Subjects", num(fit["subjects"]), fmt="int"))
    rows.append(row("Degrees of freedom", num(df), fmt="int"))
    per_seq = max(2, int(round(fit["subjects"] / 2)))
    rows.append(row("Power of this study at the observed ratio (%)", num(_power(diff, sd_log, per_seq, lower, upper, alpha) * 100), fmt="dec1"))
    want = float(params.get("power", 0.8))
    for assumed in (ratio / 100, 0.95):
        n = _n_for_power(math.log(assumed), sd_log, lower, upper, alpha, want)
        label = "the observed ratio" if abs(assumed - ratio / 100) < 1e-12 else "a ratio of 95%"
        rows.append(row(f"Subjects per sequence for {int(want * 100)}% power at {label}", num(n) if n else "over 300", fmt="int" if n else None))

    tabs = [{"title": "Bioequivalence", "columns": ["", "", "", ""], "rows": rows,
             "chart": {"kind": "ciDiff", "label": "Ratio (%)",
                       "rows": [{"label": f"{test} / {ref}", "diff": num(ratio), "lo": num(rlo), "hi": num(rhi)}],
                       "margins": [num(lower * 100), num(upper * 100)]}}]

    mrows = [row("Model", "Subject, period and formulation, on the log scale" if design != "parallel" else "Two groups, on the log scale", section="How it was worked out"),
             row("Residual mean square (log scale)", num(fit["mse"]), fmt="sig4"),
             row("Difference of the log means", num(diff), fmt="sig4"),
             row("Standard error of that difference", num(se), fmt="sig4")]
    if design != "parallel":
        seq = _sequence_test(recs, alpha)
        if seq:
            mrows.append(row("Orders compared", f"{seq['names'][0]} ({seq['n'][0]}) against {seq['names'][1]} ({seq['n'][1]})", section="Was the order a problem?"))
            mrows.append(row_cells("Sequence (carryover) effect", [num(seq["t"]), num(seq["p"])], ["dec3", "p"]))
            mrows.append(row("Note", "A sequence effect is tested between subjects, so this test is weak. A clear one usually means the washout was too short."))
    tabs.append({"title": "The model", "columns": ["", "t", "P value", ""], "rows": mrows})

    subs = {}
    for r in recs:
        subs.setdefault(r["subject"], {})[r["treatment"]] = r["raw"]
    srows = [row_cells(s, [num(v.get(ref)), num(v.get(test)), num(v[test] / v[ref]) if v.get(test) and v.get(ref) else None], ["sig4", "sig4", "dec3"])
             for s, v in subs.items()]
    tabs.append({"title": "Subjects", "columns": ["Subject", ref, test, "Ratio"], "rows": srows})

    return {"tabs": tabs,
            "values": {"ratio": num(ratio), "lo": num(rlo), "hi": num(rhi), "cv": num(cv), "equivalent": inside,
                       "test": test, "reference": ref, "design": design, "df": num(df),
                       "table": {"columns": ["Subject", ref, test, "Ratio"],
                                 "rows": [[s, v.get(ref), v.get(test), (v[test] / v[ref]) if v.get(test) and v.get(ref) else None] for s, v in subs.items()]}}}
