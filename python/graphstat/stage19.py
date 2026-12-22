"""0.19: meta-analysis, generalized linear models, comparing two ROC curves (DeLong),
competing risks (cumulative incidence and a Gray-type test), and post-hoc comparisons with
rank effect sizes after the aligned rank transform ANOVA."""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells, yes_no
from .mvmodels import _cells, _index, default_positive, design, levels_of, variables

# ---------------------------------------------------------------- meta-analysis


def _tau2_dl(y, v):
    w = 1 / v
    mu = np.sum(w * y) / np.sum(w)
    Q = float(np.sum(w * (y - mu) ** 2))
    c = np.sum(w) - np.sum(w ** 2) / np.sum(w)
    return max(0.0, (Q - (len(y) - 1)) / c) if c > 0 else 0.0


def _tau2_pm(y, v):
    """Paule-Mandel: the tau^2 at which the generalized Q equals its degrees of freedom."""
    k = len(y)

    def gq(t):
        w = 1 / (v + t)
        mu = np.sum(w * y) / np.sum(w)
        return float(np.sum(w * (y - mu) ** 2)) - (k - 1)

    if gq(0.0) <= 0:
        return 0.0
    hi = max(1e-8, float(np.var(y)) * 4 + 1e-8)
    while gq(hi) > 0:
        hi *= 4
    return float(optimize.brentq(gq, 0.0, hi, xtol=1e-14))


def _tau2_reml(y, v):
    """Restricted maximum likelihood, by Fisher scoring from the DerSimonian-Laird start."""
    t = _tau2_dl(y, v)
    for _ in range(200):
        w = 1 / (v + t)
        mu = np.sum(w * y) / np.sum(w)
        # Score and information of the REML log-likelihood for tau^2 (Viechtbauer 2005).
        P_diag_sum = np.sum(w) - np.sum(w ** 2) / np.sum(w)
        r = y - mu
        score = 0.5 * (np.sum(w ** 2 * r ** 2) - P_diag_sum)
        info = 0.5 * np.sum(w ** 2) - np.sum(w ** 3) / np.sum(w) + 0.5 * np.sum(w ** 2) ** 2 / np.sum(w) ** 2
        step = score / info if info > 0 else 0.0
        t_new = max(0.0, t + step)
        if abs(t_new - t) < 1e-12 * max(1.0, t):
            t = t_new
            break
        t = t_new
    return float(t)


TAU2 = {"dl": ("DerSimonian-Laird", _tau2_dl), "reml": ("Restricted maximum likelihood (REML)", _tau2_reml), "pm": ("Paule-Mandel", _tau2_pm)}


def meta_core(y, v, model="random", tau2_method="dl", level=0.95):
    """Pooled effect of estimates y with variances v. Returns a dict of everything the tables need."""
    y = np.asarray(y, float)
    v = np.asarray(v, float)
    k = len(y)
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    w_f = 1 / v
    mu_f = float(np.sum(w_f * y) / np.sum(w_f))
    se_f = float(math.sqrt(1 / np.sum(w_f)))
    Q = float(np.sum(w_f * (y - mu_f) ** 2))
    df = k - 1
    pQ = float(stats.chi2.sf(Q, df)) if df > 0 else None
    I2 = max(0.0, (Q - df) / Q) if Q > 0 else 0.0
    t2 = TAU2[tau2_method][1](y, v) if k > 1 else 0.0
    w_r = 1 / (v + t2)
    mu_r = float(np.sum(w_r * y) / np.sum(w_r))
    se_r = float(math.sqrt(1 / np.sum(w_r)))
    mu, se, w = (mu_r, se_r, w_r) if model == "random" else (mu_f, se_f, w_f)
    zz = mu / se
    p = float(2 * stats.norm.sf(abs(zz)))
    pi = None
    if model == "random" and k >= 3:
        tq = float(stats.t.ppf(1 - (1 - level) / 2, k - 2))
        half = tq * math.sqrt(t2 + se_r ** 2)
        pi = (mu_r - half, mu_r + half)
    return {"k": k, "mu": mu, "se": se, "lo": mu - z * se, "hi": mu + z * se, "z": zz, "p": p, "w": w / np.sum(w),
            "mu_f": mu_f, "se_f": se_f, "mu_r": mu_r, "se_r": se_r, "Q": Q, "df": df, "pQ": pQ, "I2": I2, "H2": (Q / df if df > 0 and Q > 0 else None),
            "tau2": t2, "pi": pi, "zcrit": z}


def egger(y, v):
    """Egger's regression test for funnel-plot asymmetry: standardized effect on precision; the intercept is the test."""
    se = np.sqrt(v)
    Y = y / se
    X = np.column_stack([np.ones(len(y)), 1 / se])
    b, *_ = np.linalg.lstsq(X, Y, rcond=None)
    res = Y - X @ b
    df = len(y) - 2
    s2 = float(res @ res) / df
    cov = s2 * np.linalg.inv(X.T @ X)
    t = b[0] / math.sqrt(cov[0, 0])
    return float(b[0]), float(math.sqrt(cov[0, 0])), float(t), df, float(2 * stats.t.sf(abs(t), df))


def run_meta(data, params):
    """Meta-analysis of one estimate per study (a mean difference, a log ratio, a correlation...) with its
    standard error or confidence interval. Fixed effect (inverse variance) or random effects."""
    vars_, n = variables(data)
    if len(vars_) < 2:
        raise ValueError("Enter one row per study: an estimate and its standard error, or its confidence limits.")
    names_txt = None
    first_text = next((j for j, vv in enumerate(vars_) if vv["text"] is not None and any(t not in (None, "") for t in vv["text"])), None)
    si = _index(vars_, params.get("study"), first_text)
    num_idx = [j for j in range(len(vars_)) if j != si]
    ei = _index(vars_, params.get("estimate"), num_idx[0] if num_idx else 0)
    measure = params.get("measure", "difference")  # difference | ratio
    level = float(params.get("ciLevel", 0.95))
    model = params.get("model", "random")
    tmeth = params.get("tau2", "reml")
    if tmeth not in TAU2:
        raise ValueError(f"Unknown tau² method: {tmeth}")
    input_kind = params.get("input", "se")  # se | ci
    zin = float(stats.norm.ppf(1 - (1 - float(params.get("inputLevel", 0.95))) / 2))
    est = vars_[ei]["num"].copy()
    if input_kind == "se":
        rest = [j for j in num_idx if j != ei]
        sei = _index(vars_, params.get("se"), rest[0] if rest else None)
        if sei is None:
            raise ValueError("Choose the column with each study's standard error.")
        se = vars_[sei]["num"].copy()
        if measure == "ratio":
            # A ratio with the SE of its logarithm (as most papers report it).
            with np.errstate(divide="ignore", invalid="ignore"):
                est = np.where(est > 0, np.log(est), np.nan)
    else:
        rest = [j for j in num_idx if j != ei]
        li = _index(vars_, params.get("lower"), rest[0] if len(rest) > 0 else None)
        ui = _index(vars_, params.get("upper"), rest[1] if len(rest) > 1 else None)
        if li is None or ui is None:
            raise ValueError("Choose the columns with each study's lower and upper confidence limits.")
        lo, hi = vars_[li]["num"], vars_[ui]["num"]
        with np.errstate(divide="ignore", invalid="ignore"):
            if measure == "ratio":
                est = np.where(est > 0, np.log(est), np.nan)
                se = (np.log(np.where(hi > 0, hi, np.nan)) - np.log(np.where(lo > 0, lo, np.nan))) / (2 * zin)
            else:
                se = (hi - lo) / (2 * zin)
    labels = _cells(vars_[si]) if si is not None else [None] * n
    ok = ~np.isnan(est) & ~np.isnan(se) & (se > 0)
    y, s = est[ok], se[ok]
    labs = [labels[i] or f"Study {i + 1}" for i in range(n) if ok[i]]
    if len(y) < 2:
        raise ValueError("A meta-analysis needs at least two studies with an estimate and a standard error above 0.")
    r = meta_core(y, s ** 2, model, tmeth, level)
    back = (lambda x: math.exp(x)) if measure == "ratio" else (lambda x: x)
    pct = f"{level * 100:g}%"
    z = r["zcrit"]
    study_rows = [row_cells(labs[i], [num(back(y[i])), {"low": num(back(y[i] - z * s[i])), "high": num(back(y[i] + z * s[i]))}, num(s[i]), num(100 * r["w"][i])],
                            ["sig4", "ci", "sig4", "sig4"]) for i in range(len(y))]
    mlabel = "Random effects" if model == "random" else "Fixed effect (inverse variance)"
    what = "Ratio" if measure == "ratio" else "Effect"
    pooled = [
        row(f"Pooled {what.lower()} ({mlabel.lower()})", section=True),
        row(what, num(back(r["mu"])), fmt="sig4"),
        row(f"{pct} confidence interval", {"low": num(back(r["lo"])), "high": num(back(r["hi"]))}, fmt="ci"),
        row("Std. Error" + (" (of the log ratio)" if measure == "ratio" else ""), num(r["se"]), fmt="sig4"),
        row("Z", num(r["z"]), fmt="sig4"),
        row("P value", num(r["p"]), fmt="p"),
        row("P value summary", p_summary(r["p"]), fmt="text"),
    ]
    if r["pi"]:
        pooled.append(row(f"{pct} prediction interval (a new study)", {"low": num(back(r["pi"][0])), "high": num(back(r["pi"][1]))}, fmt="ci"))
    other_mu, other_se = (r["mu_f"], r["se_f"]) if model == "random" else (r["mu_r"], r["se_r"])
    pooled += [
        row("Other model, for comparison", section=True),
        row("Fixed effect" if model == "random" else "Random effects", num(back(other_mu)), fmt="sig4"),
        row(f"{pct} confidence interval", {"low": num(back(other_mu - z * other_se)), "high": num(back(other_mu + z * other_se))}, fmt="ci"),
        row("Studies", r["k"], fmt="int"),
    ]
    het = [
        row("Cochran's Q", num(r["Q"]), fmt="sig4"),
        row("Degrees of freedom", r["df"], fmt="int"),
        row("P value", num(r["pQ"]), fmt="p"),
        row("I² (percent of variation from heterogeneity)", num(100 * r["I2"]), fmt="sig4"),
        row("H²", num(r["H2"]), fmt="sig4"),
        row("tau² (between-study variance)", num(r["tau2"]), fmt="sig4"),
        row("tau", num(math.sqrt(r["tau2"])), fmt="sig4"),
        row("tau² method", TAU2[tmeth][0], fmt="text"),
    ]
    tabs = [
        {"title": "Pooled estimate", "columns": ["", ""], "rows": pooled},
        {"title": "Studies", "columns": ["Study", what, f"{pct} CI", "Std. Error" + (" (log)" if measure == "ratio" else ""), "Weight (%)"], "rows": study_rows},
        {"title": "Heterogeneity", "columns": ["", ""], "rows": het},
    ]
    if len(y) >= 3:
        b0, se0, t, df, p = egger(y, s ** 2)
        tabs.append({"title": "Small-study effects", "columns": ["", ""], "rows": [
            row("Egger's regression test", section=True),
            row("Intercept", num(b0), fmt="sig4"),
            row("Std. Error", num(se0), fmt="sig4"),
            row("t", num(t), fmt="sig4"),
            row("Degrees of freedom", df, fmt="int"),
            row("P value", num(p), fmt="p"),
            row("Funnel plot asymmetric?", yes_no(p < 0.10), fmt="text"),
            row("Note", "With fewer than 10 studies this test has little power.", fmt="text") if len(y) < 10 else row("Note", "", fmt="text"),
        ]})
    frows = [{"label": labs[i], "est": num(back(y[i])), "lo": num(back(y[i] - z * s[i])), "hi": num(back(y[i] + z * s[i])), "weight": num(r["w"][i])} for i in range(len(y))]
    frows.append({"label": "Pooled" if model == "fixed" else "Pooled (random effects)", "est": num(back(r["mu"])), "lo": num(back(r["lo"])), "hi": num(back(r["hi"])), "pooled": True})
    tabs.append({"title": "Forest plot", "columns": ["", ""], "rows": [], "chart": {"kind": "forest", "label": what, "ref": 1 if measure == "ratio" else 0, "log": measure == "ratio", "rows": frows}})
    vals = {"pooled": num(back(r["mu"])), "lo": num(back(r["lo"])), "hi": num(back(r["hi"])), "p": num(r["p"]), "Q": num(r["Q"]), "I2": num(r["I2"]), "tau2": num(r["tau2"]), "k": r["k"]}
    return {"tabs": tabs, "values": vals}


# ---------------------------------------------------------------- generalized linear models

FAMILIES = {
    "gaussian": ("Normal (Gaussian)", "identity"),
    "binomial": ("Binomial (logistic)", "logit"),
    "poisson": ("Poisson", "log"),
    "gamma": ("Gamma", "log"),
    "invgauss": ("Inverse Gaussian", "log"),
    "negbin": ("Negative binomial", "log"),
}
LINKS = {"identity", "log", "logit", "probit", "cloglog", "inverse"}


def _sm_family(fam, link, alpha=1.0):
    import statsmodels.api as sm
    L = sm.families.links
    lk = {"identity": L.Identity, "log": L.Log, "logit": L.Logit, "probit": L.Probit, "cloglog": L.CLogLog, "inverse": L.InversePower}[link]()
    return {
        "gaussian": lambda: sm.families.Gaussian(lk),
        "binomial": lambda: sm.families.Binomial(lk),
        "poisson": lambda: sm.families.Poisson(lk),
        "gamma": lambda: sm.families.Gamma(lk),
        "invgauss": lambda: sm.families.InverseGaussian(lk),
        "negbin": lambda: sm.families.NegativeBinomial(lk, alpha=alpha),
    }[fam]()


def run_glm(data, params):
    """A generalized linear model: choose the outcome's distribution (family) and the link."""
    import statsmodels.api as sm

    vars_, n = variables(data)
    yi = _index(vars_, params.get("outcome"), 0)
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j != yi]
    if not idx:
        raise ValueError("Choose at least one predictor.")
    fam = params.get("family", "gaussian")
    if fam not in FAMILIES:
        raise ValueError(f"Unknown family: {fam}")
    link = params.get("link") or FAMILIES[fam][1]
    if link not in LINKS:
        raise ValueError(f"Unknown link: {link}")
    level = float(params.get("ciLevel", 0.95))
    X, names, ok, terms = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    yv = vars_[yi]
    if fam == "binomial":
        lev = levels_of(yv)
        if len(lev) != 2:
            raise ValueError(f"For a binomial model the outcome ({yv['name']}) must have exactly two values, such as 0 and 1.")
        pos = params.get("positive") or default_positive(lev)
        yc = _cells(yv)
        ok &= np.array([c is not None for c in yc])
        y = np.array([1.0 if c == str(pos) else 0.0 for c in yc])
    else:
        y = yv["num"].copy()
        ok &= ~np.isnan(y)
        if fam in ("poisson", "negbin") and np.any((y[ok] < 0) | (y[ok] != np.floor(y[ok]))):
            raise ValueError(f"For a {FAMILIES[fam][0]} model the outcome ({yv['name']}) must be counts: whole numbers of 0 or more.")
        if fam in ("gamma", "invgauss") and np.any(y[ok] <= 0):
            raise ValueError(f"For a {FAMILIES[fam][0]} model every outcome value must be above 0.")
    y, X = y[ok], X[ok]
    m = len(y)
    Xd = np.column_stack([np.ones(m), X])
    names = ["Intercept"] + names
    k = Xd.shape[1]
    if m <= k:
        raise ValueError("There are too few rows with complete data for this many predictors.")
    alpha_nb = None
    if fam == "negbin":
        # Estimate the dispersion (alpha) by maximum likelihood, then fit the GLM at that alpha.
        nb = sm.NegativeBinomial(y, Xd).fit(disp=0, maxiter=200)
        alpha_nb = float(nb.params[-1])
    family = _sm_family(fam, link, alpha_nb or 1.0)
    try:
        res = sm.GLM(y, Xd, family=family).fit()
    except Exception as e:  # noqa: BLE001 - shown to the user
        raise ValueError(f"The model could not be fitted: {e}")
    null = sm.GLM(y, np.ones((m, 1)), family=_sm_family(fam, link, alpha_nb or 1.0)).fit()
    b, se = np.asarray(res.params), np.asarray(res.bse)
    ci = np.asarray(res.conf_int(alpha=1 - level))
    zt = np.asarray(res.tvalues)
    pv = np.asarray(res.pvalues)
    pct = f"{level * 100:g}%"
    stat_name = "t" if fam in ("gaussian", "gamma", "invgauss") else "z"
    coef_rows = [row_cells(names[j], [num(b[j]), num(se[j]), {"low": num(ci[j, 0]), "high": num(ci[j, 1])}, num(zt[j]), num(pv[j]), p_summary(pv[j])],
                           ["sig4", "sig4", "ci", "sig4", "p", "text"]) for j in range(k)]
    tabs = [{"title": "Coefficients", "columns": ["", "Estimate", "Std. Error", f"{pct} CI", stat_name, "P value", "Summary"], "rows": coef_rows}]
    if link in ("log", "logit"):
        what = "Odds ratio" if link == "logit" else ("Rate ratio" if fam in ("poisson", "negbin") else "Ratio (exp of the estimate)")
        tabs.append({"title": what + "s", "columns": ["", what, f"{pct} CI"], "rows": [
            row_cells(names[j], [num(math.exp(b[j])), {"low": num(math.exp(ci[j, 0])), "high": num(math.exp(ci[j, 1]))}], ["sig4", "ci"]) for j in range(1, k)]})
        tabs.append({"title": "Forest plot", "columns": ["", ""], "rows": [], "chart": {"kind": "forest", "label": what, "ref": 1, "log": True,
                     "rows": [{"label": names[j], "est": num(math.exp(b[j])), "lo": num(math.exp(ci[j, 0])), "hi": num(math.exp(ci[j, 1]))} for j in range(1, k)]}})
    lr = float(null.deviance - res.deviance) if fam in ("gaussian", "gamma", "invgauss") else float(2 * (res.llf - null.llf))
    if fam in ("gaussian", "gamma", "invgauss"):
        # With an estimated scale: an F test on the drop in deviance.
        F = (lr / (k - 1)) / float(res.scale) if k > 1 else None
        p_model = float(stats.f.sf(F, k - 1, m - k)) if F is not None else None
        test = [row("F (model vs intercept only)", num(F), fmt="sig4"), row("DFn, DFd", f"{k - 1}, {m - k}", fmt="text")]
    else:
        p_model = float(stats.chi2.sf(lr, k - 1))
        test = [row("Likelihood ratio chi-square (model vs intercept only)", num(lr), fmt="sig4"), row("Degrees of freedom", k - 1, fmt="int")]
    fit = [
        row("Model", section=True),
        row("Family", FAMILIES[fam][0], fmt="text"),
        row("Link", link, fmt="text"),
        row("Rows analyzed", m, fmt="int"),
        row("Rows skipped (missing values)", int(n - m), fmt="int"),
        row("Goodness of fit", section=True),
        row("Deviance", num(res.deviance), fmt="sig4"),
        row("Null deviance", num(null.deviance), fmt="sig4"),
        row("Pearson chi-square", num(res.pearson_chi2), fmt="sig4"),
        row("Dispersion (scale)", num(res.scale), fmt="sig4"),
        row("Log likelihood", num(res.llf), fmt="sig4"),
        row("AIC", num(res.aic), fmt="sig4"),
        row("Pseudo R² (deviance explained)", num(1 - res.deviance / null.deviance) if null.deviance > 0 else None, fmt="sig4"),
    ]
    if alpha_nb is not None:
        fit.append(row("Negative binomial alpha (ML)", num(alpha_nb), fmt="sig4"))
    fit += [row("Does the model fit better than no predictors?", section=True), *test, row("P value", num(p_model), fmt="p"), row("P value summary", p_summary(p_model), fmt="text")]
    if fam == "poisson" and res.pearson_chi2 / (m - k) > 1.5:
        fit.append(row("Note", "The Pearson dispersion is above 1.5: the counts vary more than a Poisson model allows. Try the negative binomial family.", fmt="text"))
    tabs.insert(1, {"title": "Model fit", "columns": ["", ""], "rows": fit})
    mu = np.asarray(res.fittedvalues)
    resid = np.asarray(res.resid_deviance)
    tabs.append({"title": "Residuals", "columns": ["", ""], "rows": [], "chart": {"kind": "residuals", "sets": [{"title": "Deviance residuals", "x": [num(v) for v in mu], "r": [num(v) for v in resid]}]}})
    return {"tabs": tabs, "values": {"coef": [num(v) for v in b], "se": [num(v) for v in se], "names": names, "deviance": num(res.deviance), "aic": num(res.aic), "p": num(p_model)}}


# ---------------------------------------------------------------- two ROC curves (DeLong)


def _placements(pos, neg):
    """DeLong placement values, from sorted arrays (no n x m matrix): V10 for each positive, V01 for each negative."""
    ns = np.sort(neg)
    ps = np.sort(pos)
    v10 = (np.searchsorted(ns, pos, "left") + 0.5 * (np.searchsorted(ns, pos, "right") - np.searchsorted(ns, pos, "left"))) / len(neg)
    v01 = (len(pos) - np.searchsorted(ps, neg, "right") + 0.5 * (np.searchsorted(ps, neg, "right") - np.searchsorted(ps, neg, "left"))) / len(pos)
    return v10, v01


def _roc_curve(pos, neg):
    cuts = np.unique(np.concatenate([pos, neg]))[::-1]
    if len(cuts) > 2000:
        cuts = np.quantile(cuts, np.linspace(1, 0, 2000))
    sens = [(pos >= c).mean() * 100 for c in cuts]
    fpr = [(neg >= c).mean() * 100 for c in cuts]
    return [0.0] + fpr + [100.0], [0.0] + sens + [100.0]


def delong_paired(s1, s2, y):
    pos, neg = y == 1, y == 0
    a10, a01 = _placements(s1[pos], s1[neg])
    b10, b01 = _placements(s2[pos], s2[neg])
    A, B = float(a10.mean()), float(b10.mean())
    m, n = int(pos.sum()), int(neg.sum())
    S10 = np.cov(np.vstack([a10, b10]))
    S01 = np.cov(np.vstack([a01, b01]))
    S = S10 / m + S01 / n
    var_d = S[0, 0] + S[1, 1] - 2 * S[0, 1]
    return A, B, math.sqrt(S[0, 0]), math.sqrt(S[1, 1]), var_d, float(S[0, 1] / math.sqrt(S[0, 0] * S[1, 1])) if S[0, 0] > 0 and S[1, 1] > 0 else None


def delong_single(pos, neg):
    v10, v01 = _placements(pos, neg)
    return float(v10.mean()), math.sqrt(v10.var(ddof=1) / len(pos) + v01.var(ddof=1) / len(neg))


def run_roccompare(data, params):
    """Compare the areas under two ROC curves. Paired (both tests on the same subjects, from a multiple
    variables table: outcome, test 1, test 2) by DeLong's method; unpaired (a column table: controls and
    patients for test 1, then for test 2) from the two independent areas."""
    level = float(params.get("ciLevel", 0.95))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    pct = f"{level * 100:g}%"
    higher = params.get("direction", "higher") == "higher"
    sign = 1.0 if higher else -1.0
    if data.get("tableKind") == "multivar" or data.get("kind") == "multivar":
        vars_, n = variables(data)
        if len(vars_) < 3:
            raise ValueError("Choose three columns: the outcome (0/1 or two labels), then the two tests.")
        yi = _index(vars_, params.get("outcome"), 0)
        rest = [j for j in range(len(vars_)) if j != yi]
        t1 = _index(vars_, params.get("test1"), rest[0])
        t2 = _index(vars_, params.get("test2"), rest[1])
        lev = levels_of(vars_[yi])
        if len(lev) != 2:
            raise ValueError(f"The outcome ({vars_[yi]['name']}) must have exactly two values, such as 0 and 1.")
        pos_l = params.get("positive") or default_positive(lev)
        yc = _cells(vars_[yi])
        s1, s2 = vars_[t1]["num"] * sign, vars_[t2]["num"] * sign
        ok = np.array([c is not None for c in yc]) & ~np.isnan(s1) & ~np.isnan(s2)
        y = np.array([1 if c == str(pos_l) else 0 for c in yc])[ok]
        s1, s2 = s1[ok], s2[ok]
        if y.sum() < 2 or (1 - y).sum() < 2:
            raise ValueError("There must be at least two subjects in each outcome group with both tests measured.")
        A, B, seA, seB, var_d, r = delong_paired(s1, s2, y)
        names = (vars_[t1]["name"], vars_[t2]["name"])
        curves = [_roc_curve(s1[y == 1], s1[y == 0]), _roc_curve(s2[y == 1], s2[y == 0])]
        design_txt = "Paired: both tests on the same subjects (DeLong, DeLong and Clarke-Pearson 1988)"
        counts = [row("Subjects with the condition", int(y.sum()), fmt="int"), row("Subjects without", int((1 - y).sum()), fmt="int"),
                  row("Correlation of the two areas", num(r), fmt="sig4")]
    else:
        cols = data.get("columns") or []
        if len(cols) != 4:
            raise ValueError("For two independent ROC curves choose four columns: controls and patients for the first test, then controls and patients for the second.")
        arr = [np.array([v for v in c.get("values") or [] if v is not None], float) * sign for c in cols]
        if any(len(a) < 2 for a in arr):
            raise ValueError("Every column needs at least two values.")
        A, seA = delong_single(arr[1], arr[0])
        B, seB = delong_single(arr[3], arr[2])
        var_d = seA ** 2 + seB ** 2
        names = (f"{cols[1]['title']} vs {cols[0]['title']}", f"{cols[3]['title']} vs {cols[2]['title']}")
        curves = [_roc_curve(arr[1], arr[0]), _roc_curve(arr[3], arr[2])]
        design_txt = "Unpaired: the two tests on different subjects (independent areas, DeLong standard errors)"
        counts = [row("Controls, patients (test 1)", f"{len(arr[0])}, {len(arr[1])}", fmt="text"), row("Controls, patients (test 2)", f"{len(arr[2])}, {len(arr[3])}", fmt="text")]
    d = A - B
    se_d = math.sqrt(max(var_d, 0.0))
    zs = d / se_d if se_d > 0 else float("inf")
    p = float(2 * stats.norm.sf(abs(zs)))
    rows = [
        row("Areas", section=True),
        row(f"Area: {names[0]}", num(A), fmt="sig4"),
        row(f"{pct} CI", {"low": num(max(0, A - z * seA)), "high": num(min(1, A + z * seA))}, fmt="ci", indent=1),
        row(f"Area: {names[1]}", num(B), fmt="sig4"),
        row(f"{pct} CI", {"low": num(max(0, B - z * seB)), "high": num(min(1, B + z * seB))}, fmt="ci", indent=1),
        row("Difference between the areas", section=True),
        row("Difference (first minus second)", num(d), fmt="sig4"),
        row("Std. Error", num(se_d), fmt="sig4"),
        row(f"{pct} CI", {"low": num(d - z * se_d), "high": num(d + z * se_d)}, fmt="ci"),
        row("Z", num(zs), fmt="sig4"),
        row("P value", num(p), fmt="p"),
        row("P value summary", p_summary(p), fmt="text"),
        row("Data", section=True),
        row("Design", design_txt, fmt="text"),
        *counts,
    ]
    chart = {"kind": "curves", "yLabel": "Sensitivity %", "xRange": [0, 100], "yRange": [0, 100],
             "curves": [{"title": names[0], "x": [num(v) for v in curves[0][0]], "y": [num(v) for v in curves[0][1]]},
                        {"title": names[1], "x": [num(v) for v in curves[1][0]], "y": [num(v) for v in curves[1][1]]},
                        {"title": "Chance", "x": [0, 100], "y": [0, 100]}]}
    tabs = [{"title": "Compare areas", "columns": ["", ""], "rows": rows},
            {"title": "ROC curves", "columns": ["", ""], "rows": [], "chart": chart, "xTitle": "100% - Specificity %"}]
    return {"tabs": tabs, "values": {"A": num(A), "B": num(B), "diff": num(d), "se": num(se_d), "p": num(p)}}


# ---------------------------------------------------------------- competing risks


def aalen_johansen(t, code, cause):
    """Cumulative incidence of one cause with competing causes (Aalen-Johansen), with the delta-method
    standard error of Marubini and Valsecchi (1995). code 0 = censored. Returns (times, cif, se, at_risk)."""
    t = np.asarray(t, float)
    code = np.asarray(code, float)
    times = np.unique(t[code != 0])
    n = len(t)
    if not len(times):
        return np.array([0.0]), np.array([0.0]), np.array([0.0]), np.array([n])
    ts = np.sort(t)
    Y = n - np.searchsorted(ts, times, "left")
    ti = np.searchsorted(times, t)
    hit = (ti < len(times)) & (times[np.minimum(ti, len(times) - 1)] == t)
    d_all = np.zeros(len(times))
    d_c = np.zeros(len(times))
    np.add.at(d_all, ti[hit & (code != 0)], 1)
    np.add.at(d_c, ti[hit & (code == cause)], 1)
    S_after = np.cumprod(1 - d_all / Y)
    S_prev = np.concatenate([[1.0], S_after[:-1]])
    F = np.cumsum(S_prev * d_c / Y)
    # var_j = sum_k<=j [(F_j - F_k)^2 a_k + b_k - 2 (F_j - F_k) c_k], expanded into running sums.
    with np.errstate(divide="ignore", invalid="ignore"):
        a = np.where(Y - d_all > 0, d_all / (Y * (Y - d_all)), 0.0)
    bterm = S_prev ** 2 * d_c * (Y - d_c) / Y ** 3
    c = S_prev * d_c / Y ** 2
    A, FA, F2A = np.cumsum(a), np.cumsum(F * a), np.cumsum(F * F * a)
    Bs, C, FC = np.cumsum(bterm), np.cumsum(c), np.cumsum(F * c)
    var = F * F * A - 2 * F * FA + F2A + Bs - 2 * (F * C - FC)
    return (np.concatenate([[0.0], times]), np.concatenate([[0.0], F]), np.concatenate([[0.0], np.sqrt(np.maximum(var, 0))]), np.concatenate([[n], Y]))


def _gray_parts(t, code, cause):
    """What Gray's statistic needs that does not depend on the groups: the event times and each row's place among them."""
    times = np.unique(t[code != 0])
    ti = np.searchsorted(times, t)
    hit = (ti < len(times)) & (times[np.minimum(ti, len(times) - 1)] == t)
    return times, ti, hit, (code == cause), (code != 0)


def gray_stat(t, code, grp, cause, G, parts=None):
    """Gray's (1988) score statistic with rho = 0: for each group, events of the cause minus those expected
    from risk sets weighted by (1 - F) / S, the subdistribution form. Returns the score vector and the
    log-rank (hypergeometric) covariance on the weighted risk sets."""
    times, ti, hit, is_c, is_e = parts or _gray_parts(t, code, cause)
    T = len(times)
    # Y[g, j] = number in group g with time >= times[j]: count of rows at each time index, cumulated from the end.
    cnt = np.zeros((G, T + 1))
    np.add.at(cnt, (grp, np.minimum(ti, T)), 1)
    Y = np.cumsum(cnt[:, ::-1], axis=1)[:, ::-1][:, :T]
    d = np.zeros((G, T))
    dall = np.zeros((G, T))
    np.add.at(d, (grp[hit & is_c], ti[hit & is_c]), 1)
    np.add.at(dall, (grp[hit & is_e], ti[hit & is_e]), 1)
    with np.errstate(divide="ignore", invalid="ignore"):
        h_all = np.where(Y > 0, dall / Y, 0.0)
        h_c = np.where(Y > 0, d / Y, 0.0)
    S_after = np.cumprod(1 - h_all, axis=1)
    S_prev = np.concatenate([np.ones((G, 1)), S_after[:, :-1]], axis=1)
    F_after = np.cumsum(S_prev * h_c, axis=1)
    F_prev = np.concatenate([np.zeros((G, 1)), F_after[:, :-1]], axis=1)
    with np.errstate(divide="ignore", invalid="ignore"):
        R = np.where(S_prev > 0, Y * (1 - F_prev) / S_prev, 0.0)
    Rt = R.sum(axis=0)
    Dt = d.sum(axis=0)
    use = (Dt > 0) & (Rt > 0)
    R, Rt, Dt, d = R[:, use], Rt[use], Dt[use], d[:, use]
    z = (d - R / Rt * Dt).sum(axis=1)
    f = np.where(Rt > 1, Dt * (Rt - Dt) / np.maximum(Rt - 1, 1e-12), 0.0)
    P = R / Rt
    V = np.einsum("t,gt->g", f, P) * np.eye(G) - np.einsum("t,gt,ht->gh", f, P, P)
    return z, V


def run_cmprisk(data, params):
    """Competing risks: cumulative incidence of one cause of failure when other causes also end follow-up,
    per group, and a test of whether the groups' cumulative incidence curves differ."""
    vars_, n = variables(data)
    if len(vars_) < 2:
        raise ValueError("Choose a time column and an event code column (0 = censored, 1 = the event of interest, 2 or more = competing events).")
    ti = _index(vars_, params.get("time"), 0)
    ci_ = _index(vars_, params.get("status"), 1)
    gi = None if params.get("group") == "" else _index(vars_, params.get("group"), 2 if len(vars_) > 2 else None)
    cause = float(params.get("cause", 1))
    level = float(params.get("ciLevel", 0.95))
    zc = float(stats.norm.ppf(1 - (1 - level) / 2))
    t = vars_[ti]["num"]
    code = vars_[ci_]["num"]
    ok = ~np.isnan(t) & ~np.isnan(code)
    groups = _cells(vars_[gi]) if gi is not None else ["All"] * n
    ok &= np.array([g is not None for g in groups])
    if np.any(t[ok] < 0):
        raise ValueError("Times must be 0 or more.")
    t, code = t[ok], code[ok]
    gl = [groups[i] for i in range(n) if ok[i]]
    levs = []
    for g in gl:
        if g not in levs:
            levs.append(g)
    gidx = np.array([levs.index(g) for g in gl])
    if not np.any(code == cause):
        raise ValueError(f"No events with code {cause:g} (the event of interest) were found.")
    pct = f"{level * 100:g}%"
    curves = []
    summary = []
    detail_rows = []
    for g, name in enumerate(levs):
        m = gidx == g
        rc = np.where(code[m] == 0, 0, np.where(code[m] == cause, 1, 2))
        tt, f, se, nr = aalen_johansen(t[m], rc, 1)
        fc = aalen_johansen(t[m], rc, 2)[1]
        curves.append({"title": name, "x": [num(v) for v in np.repeat(tt, 2)[1:]], "y": [num(v * 100) for v in np.repeat(f, 2)[:-1]]})
        summary.append(row_cells(name, [int(m.sum()), int(np.sum(code[m] == cause)), int(np.sum((code[m] != 0) & (code[m] != cause))), int(np.sum(code[m] == 0)),
                                        num(100 * f[-1]), num(100 * fc[-1])], ["int", "int", "int", "int", "sig4", "sig4"]))
        for j in range(1, len(tt)):
            lo, hi = _cif_ci(f[j], se[j], zc)
            detail_rows.append(row_cells(name, [num(tt[j]), int(nr[j]), num(100 * f[j]), num(100 * se[j]), {"low": num(100 * lo), "high": num(100 * hi)}], ["sig4", "int", "sig4", "sig4", "ci"]))
    tabs = [
        {"title": "Summary", "columns": ["Group", "N", f"Events (code {cause:g})", "Competing events", "Censored", "Final cumulative incidence %", "Final incidence of competing events %"], "rows": summary},
        {"title": "Cumulative incidence", "columns": ["Group", "Time", "At risk", "Cumulative incidence %", "Std. Error %", f"{pct} CI (log-log)"], "rows": detail_rows},
    ]
    vals = {"cif": [num(r["cells"][4]) for r in summary]}
    if len(levs) >= 2:
        G = len(levs)
        parts = _gray_parts(t, code, cause)
        zs, V = gray_stat(t, code, gidx, cause, G, parts)
        zz, VV = zs[1:], V[1:, 1:]
        try:
            stat = float(zz @ np.linalg.solve(VV, zz))
        except np.linalg.LinAlgError:
            stat = float("nan")
        p_asym = float(stats.chi2.sf(stat, G - 1)) if math.isfinite(stat) else None
        # The P value is checked by permuting the group labels: it needs no variance formula.
        B = int(params.get("permutations", 2000))
        rng = np.random.default_rng(int(params.get("seed", 19001)))
        ge = 0
        for _ in range(B):
            gp = rng.permutation(gidx)
            z2, V2 = gray_stat(t, code, gp, cause, G, parts)
            try:
                s2 = float(z2[1:] @ np.linalg.solve(V2[1:, 1:], z2[1:]))
            except np.linalg.LinAlgError:
                continue
            ge += s2 >= stat - 1e-12
        p_perm = (ge + 1) / (B + 1)
        tabs.insert(1, {"title": "Compare groups", "columns": ["", ""], "rows": [
            row("Test for equal cumulative incidence (Gray-type, rho = 0)", section=True),
            row("Chi-square", num(stat), fmt="sig4"),
            row("Degrees of freedom", G - 1, fmt="int"),
            row("P value (chi-square approximation)", num(p_asym), fmt="p"),
            row(f"P value ({B} permutations of the groups)", num(p_perm), fmt="p"),
            row("P value summary", p_summary(p_perm), fmt="text"),
            row("Note", "Scores as in Gray's test (risk sets weighted by (1 - cumulative incidence) / survival). The variance is the log-rank form on those weighted risk sets, an approximation, so report the permutation P value.", fmt="text"),
        ]})
        vals.update({"chi2": num(stat), "p": num(p_perm), "pAsym": num(p_asym)})
    tabs.append({"title": "Cumulative incidence curves", "columns": ["", ""], "rows": [], "xTitle": vars_[ti]["name"], "chart": {"kind": "curves", "yLabel": "Cumulative incidence %", "xRange": [0, None], "yRange": [0, None], "curves": curves}})
    return {"tabs": tabs, "values": vals}


def _cif_ci(f, se, z):
    """Log(-log) interval for a cumulative incidence, which stays inside 0 to 1."""
    if f <= 0 or f >= 1 or se <= 0:
        return f, f
    s = se / (f * abs(math.log(f)))
    return f ** math.exp(z * s), f ** math.exp(-z * s)
