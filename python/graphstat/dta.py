"""0.35: pooling studies of a diagnostic test.

Sensitivity and specificity cannot be pooled one at a time: a study that used a looser threshold has a
higher sensitivity and a lower specificity, so the two move against each other across studies. The
bivariate random-effects model pools them together, keeping that trade-off, and the summary ROC curve
is what it implies.

Each study contributes four counts, and the within-study variance of each logit is known from them, so
only the between-study spread and the correlation have to be estimated.
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"study": "Study", "tp": "TP", "fp": "FP", "fn": "FN", "tn": "TN"}


def logit(p):
    return math.log(p / (1 - p))


def expit(x):
    return 1.0 / (1.0 + math.exp(-x))


def wilson(k, n, level=0.95):
    if n <= 0:
        return float("nan"), float("nan"), float("nan")
    z = stats.norm.ppf(1 - (1 - level) / 2)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return p, max(c - h, 0.0), min(c + h, 1.0)


def study_logits(tp, fp, fn, tn):
    """The two logits and their within-study variances, with a half added where a cell is empty."""
    a, b, c, d = float(tp), float(fp), float(fn), float(tn)
    if min(a, b, c, d) == 0:
        a, b, c, d = a + 0.5, b + 0.5, c + 0.5, d + 0.5
    sens = a / (a + c)
    spec = d / (b + d)
    v1 = 1 / a + 1 / c
    v2 = 1 / d + 1 / b
    return logit(sens), logit(spec), v1, v2


def bivariate_loglik(theta, Y, V):
    mu = theta[:2]
    s1, s2 = math.exp(theta[2]), math.exp(theta[3])
    rho = 0.99 * math.tanh(theta[4])
    Sigma = np.array([[s1 * s1, rho * s1 * s2], [rho * s1 * s2, s2 * s2]])
    ll = 0.0
    for i in range(len(Y)):
        C = Sigma + np.diag(V[i])
        sign, logdet = np.linalg.slogdet(C)
        if sign <= 0:
            return 1e6
        r = Y[i] - mu
        ll += -0.5 * (logdet + float(r @ np.linalg.solve(C, r)))
    return -ll if np.isfinite(ll) else 1e6


def fit_bivariate(Y, V):
    start = np.array([float(np.mean(Y[:, 0])), float(np.mean(Y[:, 1])), math.log(0.5), math.log(0.5), 0.0])
    out = optimize.minimize(bivariate_loglik, start, args=(Y, V), method="Nelder-Mead",
                            options={"maxiter": 20000, "maxfev": 40000, "xatol": 1e-8, "fatol": 1e-10})
    out2 = optimize.minimize(bivariate_loglik, out.x, args=(Y, V), method="BFGS", options={"maxiter": 2000})
    theta = out2.x if out2.fun <= out.fun else out.x
    return theta, -float(bivariate_loglik(theta, Y, V))


def _hessian(f, theta, step=1e-4):
    n = len(theta)
    H = np.zeros((n, n))
    f0 = f(theta)
    for i in range(n):
        for j in range(i, n):
            ei = np.zeros(n); ei[i] = step
            ej = np.zeros(n); ej[j] = step
            if i == j:
                H[i, i] = (f(theta + ei) - 2 * f0 + f(theta - ei)) / step ** 2
            else:
                H[i, j] = H[j, i] = (f(theta + ei + ej) - f(theta + ei - ej) - f(theta - ei + ej) + f(theta - ei - ej)) / (4 * step ** 2)
    return H


def sroc_curve(mu1, mu2, s1, s2, rho, x_lo, x_hi, n=60):
    """The summary curve the bivariate model implies, over the range of specificities the studies had."""
    slope = rho * s1 / s2 if s2 > 0 else 0.0
    xs = np.linspace(x_lo, x_hi, n)
    out = []
    for x in xs:
        logit_sens = mu1 + slope * (x - mu2)
        out.append((1 - expit(x), expit(logit_sens)))
    out.sort()
    return out


def auc_of(points):
    """Area under the curve by the trapezium rule, with the ends carried out to 0 and 1."""
    if len(points) < 2:
        return float("nan")
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    xs = [0.0] + xs + [1.0]
    ys = [ys[0]] + ys + [1.0]
    return float(np.trapezoid(ys, xs)) if hasattr(np, "trapezoid") else float(np.trapz(ys, xs))


def run_dta(data, params):
    """Pool studies of one diagnostic test, keeping the trade-off between its two kinds of error."""
    found, n_rows, cols = read_columns(data, params, ROLES, required=["tp", "fp", "fn", "tn"])
    studies = []
    for i in range(n_rows):
        vals = [num_at(found, k, i) for k in ("tp", "fp", "fn", "tn")]
        if any(v is None for v in vals):
            continue
        tp, fp, fn, tn = (float(v) for v in vals)
        if min(tp, fp, fn, tn) < 0 or (tp + fn) <= 0 or (fp + tn) <= 0:
            continue
        name = text_at(found, "study", i) if found.get("study") is not None else f"Study {len(studies) + 1}"
        studies.append({"name": name or f"Study {len(studies) + 1}", "tp": tp, "fp": fp, "fn": fn, "tn": tn})
    if len(studies) < 4:
        raise ValueError(f"Pooling needs at least four studies with all four counts; {len(studies)} were found.")

    per = [row("Each study", section=True)]
    Y, V = [], []
    for s in studies:
        sens, lo_se, hi_se = wilson(s["tp"], s["tp"] + s["fn"])
        spec, lo_sp, hi_sp = wilson(s["tn"], s["tn"] + s["fp"])
        per.append(row_cells(s["name"], [int(s["tp"] + s["fn"] + s["fp"] + s["tn"]), num(100 * sens), {"low": num(100 * lo_se), "high": num(100 * hi_se)},
                                        num(100 * spec), {"low": num(100 * lo_sp), "high": num(100 * hi_sp)}],
                             ["int", "pct", "ci", "pct", "ci"]))
        l1, l2, v1, v2 = study_logits(s["tp"], s["fp"], s["fn"], s["tn"])
        Y.append([l1, l2])
        V.append([v1, v2])
    Y = np.array(Y, float)
    V = np.array(V, float)
    theta, ll = fit_bivariate(Y, V)
    mu1, mu2 = float(theta[0]), float(theta[1])
    s1, s2 = math.exp(float(theta[2])), math.exp(float(theta[3]))
    rho = 0.99 * math.tanh(float(theta[4]))
    f = lambda th: bivariate_loglik(th, Y, V)
    try:
        se_all = np.sqrt(np.maximum(np.diag(np.linalg.pinv(_hessian(f, theta))), 0.0))
    except (np.linalg.LinAlgError, ValueError):
        se_all = np.full(5, float("nan"))
    se1, se2 = float(se_all[0]), float(se_all[1])
    sens = expit(mu1)
    spec = expit(mu2)
    sens_lo, sens_hi = expit(mu1 - 1.96 * se1), expit(mu1 + 1.96 * se1)
    spec_lo, spec_hi = expit(mu2 - 1.96 * se2), expit(mu2 + 1.96 * se2)
    per += [
        row("What it means", section=True),
        row("Reading it", "Each study's own sensitivity and specificity, with exact-style intervals. Studies with a looser threshold sit "
                          "high on sensitivity and low on specificity; that is the trade-off the pooled model keeps.", fmt="text"),
    ]
    tabs = [{"title": "Each study", "columns": ["", "Subjects", "Sensitivity", "95% CI", "Specificity", "95% CI"], "rows": per}]

    lr_pos = sens / (1 - spec) if spec < 1 else float("inf")
    lr_neg = (1 - sens) / spec if spec > 0 else float("inf")
    dor = (sens / (1 - sens)) / ((1 - spec) / spec) if 0 < sens < 1 and 0 < spec < 1 else float("nan")
    pooled = [
        row("The test, pooled across studies", section=True),
        row_cells("Sensitivity", [num(100 * sens), {"low": num(100 * sens_lo), "high": num(100 * sens_hi)}], ["pct", "ci"]),
        row_cells("Specificity", [num(100 * spec), {"low": num(100 * spec_lo), "high": num(100 * spec_hi)}], ["pct", "ci"]),
        row("Positive likelihood ratio", num(lr_pos), fmt="sig4"),
        row("Negative likelihood ratio", num(lr_neg), fmt="sig4"),
        row("Diagnostic odds ratio", num(dor), fmt="sig4"),
        row("Studies", len(studies), fmt="int"),
        row("Subjects in all", int(sum(s["tp"] + s["fp"] + s["fn"] + s["tn"] for s in studies)), fmt="int"),
        row("What it means", section=True),
        row("What it would do to 1000 people with the condition", f"{1000 * sens:.0f} found, {1000 * (1 - sens):.0f} missed.", fmt="text"),
        row("And to 1000 without it", f"{1000 * spec:.0f} cleared, {1000 * (1 - spec):.0f} wrongly flagged.", fmt="text"),
        row("Verdict", "Good at ruling in and out." if lr_pos >= 10 and lr_neg <= 0.1 else
            "Good at ruling in, weaker at ruling out." if lr_pos >= 10 else
            "Good at ruling out, weaker at ruling in." if lr_neg <= 0.1 else
            "Moves the odds only a little either way: useful alongside other evidence, not on its own.", fmt="text"),
        row("Reading it", "A positive likelihood ratio of 10 or more, or a negative one of 0.1 or less, is what usually counts as "
                          "decisive on its own.", fmt="text"),
    ]
    tabs.append({"title": "The pooled test", "columns": ["", "Value", "95% CI"], "rows": pooled})

    # How much the studies differ, and whether a threshold effect is behind it.
    het = [
        row("How much the studies differ", section=True),
        row("Spread between studies, sensitivity (on the logit scale)", num(s1), fmt="sig4"),
        row("Spread between studies, specificity (on the logit scale)", num(s2), fmt="sig4"),
        row("Correlation between the two", num(rho), fmt="sig4"),
        row("Careful", "The correlation has run to the edge of what it can be, which happens when the studies differ almost only in "
                        "their threshold. The pooled pair is still sound; the curve's slope leans on few studies.", fmt="text") if abs(rho) > 0.985 else None,
        row("Verdict", "The two move against each other across studies, which is the mark of studies using different thresholds."
            if rho < -0.3 else "No sign that the studies were using different thresholds." if rho > -0.1 else
            "A hint that the studies were using different thresholds.", fmt="text"),
        row("Sensitivity in 95 studies out of 100 like these", f"{100 * expit(mu1 - 1.96 * s1):.0f}% to {100 * expit(mu1 + 1.96 * s1):.0f}%", fmt="text"),
        row("Specificity in 95 studies out of 100 like these", f"{100 * expit(mu2 - 1.96 * s2):.0f}% to {100 * expit(mu2 + 1.96 * s2):.0f}%", fmt="text"),
        row("What it means", section=True),
        row("Reading it", "The confidence interval above says where the average of these studies lies; this range says where the next "
                          "study would land. It is always the wider of the two, and the honest one to quote when asking what the test "
                          "will do somewhere new.", fmt="text"),
    ]
    tabs.append({"title": "How much the studies differ", "columns": ["", "Value"], "rows": [r for r in het if r]})

    # The summary ROC curve, with each study on it.
    x_lo, x_hi = float(np.min(Y[:, 1])), float(np.max(Y[:, 1]))
    pad = 0.5
    pts = sroc_curve(mu1, mu2, s1, s2, rho, x_lo - pad, x_hi + pad)
    auc = auc_of(pts)
    chart = {"kind": "curves", "xLabel": "1 - specificity (false alarms)", "yLabel": "Sensitivity (found)",
             "xRange": [0, 1], "yRange": [0, 1],
             "curves": [{"title": "Summary ROC", "x": [p[0] for p in pts], "y": [p[1] for p in pts]}],
             "points": [{"title": "Studies", "x": [float(1 - expit(Y[i, 1])) for i in range(len(Y))], "y": [float(expit(Y[i, 0])) for i in range(len(Y))]},
                        {"title": "Pooled", "x": [float(1 - spec)], "y": [float(sens)]}]}
    curve_rows = [
        row("The summary curve", section=True),
        row("Area under it, over the range the studies covered", num(auc), fmt="sig4"),
        row("Slope of the curve on the logit scale", num(rho * s1 / s2 if s2 > 0 else float("nan")), fmt="sig4"),
        row("Specificities the studies covered", f"{100 * expit(x_lo):.0f}% to {100 * expit(x_hi):.0f}%", fmt="text"),
        row("What it means", section=True),
        row("Reading it", "The curve is only drawn where the studies were: outside that range it is a guess. The area under it is not "
                          "the area under one study's ROC curve, and it should not be compared with one.", fmt="text"),
    ]
    tabs.append({"title": "The summary ROC curve", "columns": ["", "Value"], "rows": curve_rows, "chart": chart})

    return {"tabs": tabs, "values": {"sens": num(100 * sens), "spec": num(100 * spec), "lrPos": num(lr_pos), "lrNeg": num(lr_neg),
                                     "dor": num(dor), "auc": num(auc), "rho": num(rho), "studies": len(studies)}}
