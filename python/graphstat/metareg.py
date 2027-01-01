"""0.32: meta-regression and subgroups.

Why the pooled effect moves: a mixed-effects meta-regression (study effects on one or more
moderators, with the leftover between-study variance estimated by REML), the share of that
variance the moderators explain, and the same question asked the simple way, by splitting the
studies into subgroups and testing whether their pooled effects differ.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .mvmodels import _cells, _index, variables
from .stage19 import meta_core


def _tau2_reml_x(y, v, X, start=0.0):
    """Between-study variance left after the moderators, by REML Fisher scoring."""
    k = len(y)
    p = X.shape[1]
    t = float(start)
    for _ in range(300):
        w = 1.0 / (v + t)
        W = np.diag(w)
        XtW = X.T * w
        A = XtW @ X
        try:
            Ai = np.linalg.inv(A)
        except np.linalg.LinAlgError:
            return max(0.0, t)
        P = W - (X * w[:, None]) @ Ai @ XtW
        Py = P @ y
        score = 0.5 * (float(Py @ Py) - float(np.trace(P)))
        info = 0.5 * float(np.trace(P @ P))
        if info <= 0:
            break
        step = score / info
        t_new = max(0.0, t + step)
        if abs(t_new - t) < 1e-12 * max(1.0, t):
            t = t_new
            break
        t = t_new
    if k - p < 1:
        return 0.0
    return float(t)


def _fit(y, v, X, t2, knapp, level):
    """Weighted least squares with weights 1/(v + tau^2)."""
    k, p = X.shape
    w = 1.0 / (v + t2)
    XtW = X.T * w
    A = XtW @ X
    Ai = np.linalg.inv(A)
    b = Ai @ (XtW @ y)
    resid = y - X @ b
    cov = Ai
    df = max(1, k - p)
    if knapp:
        s2 = float(resid @ (w * resid)) / df
        cov = Ai * s2
        crit = float(stats.t.ppf(1 - (1 - level) / 2, df))
        tail = lambda s: 2 * float(stats.t.sf(abs(s), df))
    else:
        crit = float(stats.norm.ppf(1 - (1 - level) / 2))
        tail = lambda s: 2 * float(stats.norm.sf(abs(s)))
    se = np.sqrt(np.diag(cov))
    stat = b / se
    qe = float(resid @ ((1.0 / v) * resid))
    return {"b": b, "se": se, "stat": stat, "p": [tail(s) for s in stat], "crit": crit, "cov": cov,
            "df": df, "resid": resid, "qe": qe, "w": w}


def _design(vars_, idx, n):
    """Columns of the design matrix for one moderator: the numbers, or dummies for the words."""
    vv = vars_[idx]
    title = vv["name"]
    txt = vv["text"]
    if txt is not None and any(t not in (None, "") for t in txt):
        labs = [str(t) if t not in (None, "") else "" for t in txt]
        lv = sorted({t for t in labs if t})
        if len(lv) < 2:
            return [], []
        base = lv[0]
        cols, names = [], []
        for level_name in lv[1:]:
            cols.append(np.array([1.0 if labs[i] == level_name else (0.0 if labs[i] else np.nan) for i in range(n)]))
            names.append(f"{title}: {level_name} vs {base}")
        return cols, names
    return [np.asarray(vv["num"], float)], [title]


def run_metareg(data, params):
    """Meta-regression: does a study feature explain why the effects differ? Also pooled effects
    by subgroup, with a test of whether those subgroups differ."""
    vars_, n = variables(data)
    if len(vars_) < 2:
        raise ValueError("Enter one row per study: an estimate, its standard error, and the study features to test.")
    first_text = next((j for j, vv in enumerate(vars_) if vv["text"] is not None and any(t not in (None, "") for t in vv["text"])), None)
    si = _index(vars_, params.get("study"), first_text)
    num_idx = [j for j in range(len(vars_)) if j != si]
    ei = _index(vars_, params.get("estimate"), num_idx[0] if num_idx else 0)
    rest = [j for j in num_idx if j != ei]
    sei = _index(vars_, params.get("se"), rest[0] if rest else None)
    if sei is None:
        raise ValueError("Choose the column with each study's standard error.")
    measure = params.get("measure", "difference")
    level = float(params.get("ciLevel", 0.95))
    tmeth = params.get("tau2", "reml")
    knapp = bool(params.get("knapp", True))

    est = np.asarray(vars_[ei]["num"], float).copy()
    se0 = np.asarray(vars_[sei]["num"], float).copy()
    if measure == "ratio":
        with np.errstate(divide="ignore", invalid="ignore"):
            est = np.where(est > 0, np.log(est), np.nan)

    want = params.get("mods") or []
    if isinstance(want, str):
        want = [want]
    mod_idx = []
    for name in want:
        j = _index(vars_, name, None)
        if j is not None and j not in (si, ei, sei) and j not in mod_idx:
            mod_idx.append(j)
    if not mod_idx:
        for j in rest:
            if j != sei:
                mod_idx.append(j)
                break
        if not mod_idx and first_text is not None and first_text != si:
            mod_idx.append(first_text)
    if not mod_idx:
        raise ValueError("Choose at least one study feature (a moderator) to explain the differences.")

    cols, names = [], []
    for j in mod_idx:
        c, nm = _design(vars_, j, n)
        cols += c
        names += nm
    if not cols:
        raise ValueError("A moderator needs either numbers or at least two different words.")

    M = np.column_stack(cols)
    ok = ~np.isnan(est) & ~np.isnan(se0) & (se0 > 0) & ~np.isnan(M).any(axis=1)
    y, s = est[ok], se0[ok]
    X = np.column_stack([np.ones(int(ok.sum())), M[ok]])
    k = len(y)
    if k < X.shape[1] + 1:
        raise ValueError(f"A meta-regression with {X.shape[1] - 1} moderator term(s) needs at least {X.shape[1] + 1} studies with complete values; {k} have them.")
    v = s ** 2

    whole = meta_core(y, v, "random", tmeth if tmeth in ("dl", "reml", "pm") else "reml", level)
    t2_full = _tau2_reml_x(y, v, X, whole["tau2"])
    f = _fit(y, v, X, t2_full, knapp, level)
    back = (lambda x: math.exp(x)) if measure == "ratio" else (lambda x: x)
    pct = f"{level * 100:g}%"
    what = "Ratio" if measure == "ratio" else "Effect"
    stat_name = "t" if knapp else "z"

    coef_rows = []
    for i, nm in enumerate(["Intercept"] + names):
        b, se_i = float(f["b"][i]), float(f["se"][i])
        coef_rows.append(row_cells(nm, [num(b), {"low": num(b - f["crit"] * se_i), "high": num(b + f["crit"] * se_i)},
                                         num(se_i), num(float(f["stat"][i])), num(float(f["p"][i])), p_summary(float(f["p"][i]))],
                                   ["sig4", "ci", "sig4", "sig4", "p", "text"]))

    # Omnibus test of all the moderators together.
    p_terms = X.shape[1] - 1
    C = np.eye(X.shape[1])[1:]
    try:
        W = C @ f["cov"] @ C.T
        qm = float((C @ f["b"]) @ np.linalg.solve(W, C @ f["b"]))
    except np.linalg.LinAlgError:
        qm = float("nan")
    if knapp:
        fstat = qm / p_terms
        pm_ = float(stats.f.sf(fstat, p_terms, f["df"])) if np.isfinite(fstat) else float("nan")
        omni = [row("F", num(fstat), fmt="sig4"), row("Numerator df", p_terms, fmt="int"), row("Denominator df", f["df"], fmt="int"), row("P value", num(pm_), fmt="p")]
    else:
        pm_ = float(stats.chi2.sf(qm, p_terms)) if np.isfinite(qm) else float("nan")
        omni = [row("Q (moderators)", num(qm), fmt="sig4"), row("Degrees of freedom", p_terms, fmt="int"), row("P value", num(pm_), fmt="p")]

    r2 = 0.0 if whole["tau2"] <= 0 else max(0.0, 1 - t2_full / whole["tau2"])
    qe_df = k - X.shape[1]
    fit_rows = [
        row("How much the moderators explain", section=True),
        row("tau² with no moderator (between-study variance)", num(whole["tau2"]), fmt="sig4"),
        row("tau² left after the moderators", num(t2_full), fmt="sig4"),
        row("R² (share of that variance explained)", num(100 * r2), fmt="sig4"),
        row("I² left", num(100 * max(0.0, (f["qe"] - qe_df) / f["qe"])) if f["qe"] > 0 else num(0.0), fmt="sig4"),
        row("Are the moderators needed at all?", section=True),
    ] + omni + [
        row("Is anything left unexplained?", section=True),
        row("Q (residual heterogeneity)", num(f["qe"]), fmt="sig4"),
        row("Degrees of freedom", qe_df, fmt="int"),
        row("P value", num(float(stats.chi2.sf(f["qe"], qe_df))) if qe_df > 0 else None, fmt="p"),
        row("Studies", k, fmt="int"),
        row("Weights", "Random effects: 1 / (its variance + tau²)", fmt="text"),
        row("Confidence intervals", "Knapp-Hartung (t)" if knapp else "Normal (z)", fmt="text"),
    ]

    labels_all = _cells(vars_[si]) if si is not None else [None] * n
    labs = [labels_all[i] or f"Study {i + 1}" for i in range(n) if ok[i]]
    tabs = [
        {"title": "Meta-regression", "columns": ["Term", what if measure == "difference" else "Log ratio", f"{pct} CI", "Std. Error", stat_name, "P value", "Summary"], "rows": coef_rows},
        {"title": "How well it fits", "columns": ["", ""], "rows": fit_rows},
    ]

    # The bubble plot: one continuous moderator, each study a circle sized by its weight.
    first_num = next((i for i, c in enumerate(cols) if len(set(np.round(c[~np.isnan(c)], 12))) > 2), None)
    if first_num is None and cols:
        first_num = 0
    if first_num is not None:
        xcol = M[ok][:, first_num]
        wt = f["w"] / float(np.sum(f["w"]))
        others = [i for i in range(M.shape[1]) if i != first_num]
        means = {i: float(np.mean(M[ok][:, i])) for i in others}
        lo_x, hi_x = float(np.min(xcol)), float(np.max(xcol))
        if hi_x <= lo_x:
            hi_x = lo_x + 1.0
        line = []
        for g in np.linspace(lo_x, hi_x, 40):
            xr = np.ones(X.shape[1])
            xr[1 + first_num] = g
            for i in others:
                xr[1 + i] = means[i]
            pred = float(xr @ f["b"])
            sep = float(math.sqrt(max(0.0, xr @ f["cov"] @ xr)))
            line.append({"x": float(g), "y": back(pred), "lo": back(pred - f["crit"] * sep), "hi": back(pred + f["crit"] * sep)})
        tabs.append({
            "title": "Bubble plot",
            "columns": ["", ""],
            "rows": [row("Each circle is a study, sized by its weight; the line is the fitted effect with its confidence band.", fmt="text")],
            "chart": {"kind": "bubble", "xLabel": names[first_num], "yLabel": what, "log": measure == "ratio",
                      "ref": 1.0 if measure == "ratio" else 0.0,
                      "points": [{"label": labs[i], "x": float(xcol[i]), "y": back(float(y[i])), "weight": float(wt[i])} for i in range(k)],
                      "line": line},
        })

    # Subgroups: the same question asked by splitting the studies.
    sub_name = params.get("subgroup")
    sub_idx = _index(vars_, sub_name, None) if sub_name else None
    if sub_idx is None:
        sub_idx = next((j for j in mod_idx if vars_[j]["text"] is not None and any(t not in (None, "") for t in vars_[j]["text"])), None)
    if sub_idx is not None:
        g_all = _cells(vars_[sub_idx])
        groups = [str(g_all[i]) if g_all[i] not in (None, "") else "" for i in range(n)]
        keep = [i for i in range(n) if ~np.isnan(est[i]) and ~np.isnan(se0[i]) and se0[i] > 0 and groups[i]]
        lv = sorted({groups[i] for i in keep})
        if len(lv) >= 2:
            rows_g, mus, ses = [], [], []
            for g in lv:
                idx = [i for i in keep if groups[i] == g]
                yy = est[idx]
                vv = se0[idx] ** 2
                if len(yy) == 1:
                    r = {"k": 1, "mu": float(yy[0]), "se": float(math.sqrt(vv[0])), "I2": 0.0, "tau2": 0.0}
                    r["lo"] = r["mu"] - whole["zcrit"] * r["se"]
                    r["hi"] = r["mu"] + whole["zcrit"] * r["se"]
                    r["p"] = float(2 * stats.norm.sf(abs(r["mu"] / r["se"])))
                else:
                    r = meta_core(yy, vv, "random", tmeth if tmeth in ("dl", "reml", "pm") else "reml", level)
                mus.append(r["mu"])
                ses.append(r["se"])
                rows_g.append(row_cells(g, [r["k"], num(back(r["mu"])), {"low": num(back(r["lo"])), "high": num(back(r["hi"]))},
                                            num(float(r["p"])), num(100 * r["I2"]), num(r["tau2"])],
                                        ["int", "sig4", "ci", "p", "sig4", "sig4"]))
            mus_a, ses_a = np.asarray(mus), np.asarray(ses)
            wq = 1 / ses_a ** 2
            mu_all = float(np.sum(wq * mus_a) / np.sum(wq))
            qb = float(np.sum(wq * (mus_a - mu_all) ** 2))
            dfb = len(lv) - 1
            pb = float(stats.chi2.sf(qb, dfb))
            rows_g += [
                row("Do the subgroups differ?", section=True),
                row("Q between subgroups", num(qb), fmt="sig4"),
                row("Degrees of freedom", dfb, fmt="int"),
                row("P value", num(pb), fmt="p"),
                row("P value summary", p_summary(pb), fmt="text"),
                row("Read it with care", "Subgroups are observed, not assigned, so a difference here suggests a lead, not a cause.", fmt="text"),
            ]
            tabs.append({"title": "Subgroups", "columns": ["Subgroup", "Studies", what, f"{pct} CI", "P value", "I² (%)", "tau²"], "rows": rows_g,
                         "chart": {"kind": "forest", "label": what, "ref": 1.0 if measure == "ratio" else 0.0, "log": measure == "ratio",
                                   "rows": [{"label": lv[i], "est": back(mus[i]), "lo": back(mus[i] - whole["zcrit"] * ses[i]), "hi": back(mus[i] + whole["zcrit"] * ses[i]), "pooled": True} for i in range(len(lv))]}})

    return {"tabs": tabs, "values": {"k": int(k), "r2": num(100 * r2), "pMods": num(pm_), "tau2": num(t2_full), "tau2Total": num(whole["tau2"]), "terms": int(p_terms)}}
