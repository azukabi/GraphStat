"""Multiple variables tables, stage 11: Cox proportional hazards regression, multiple logistic
regression, multifactor ANOVA, hierarchical and k-means clustering, extract and rearrange, and
select and transform. Columns may hold numbers or text (categories)."""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells, yes_no


# ---------- reading the table ----------

def variables(data):
    """Each column as {name, num: array (nan = blank or text), text: list or None}."""
    out = []
    cols = data.get("columns", [])
    n = max([len(c.get("aligned") or c.get("values") or []) for c in cols] + [len(c.get("text") or []) for c in cols] + [0])
    for j, c in enumerate(cols):
        vals = list(c.get("aligned") or c.get("values") or [])
        vals += [None] * (n - len(vals))
        txt = c.get("text")
        if txt is not None:
            txt = list(txt) + [None] * (n - len(txt))
        arr = np.array([np.nan if v is None else float(v) for v in vals])
        out.append({"name": c.get("title") or f"Variable {j + 1}", "num": arr, "text": txt})
    return out, n


def _index(vars_, key, default=None):
    if key is None:
        return default
    if isinstance(key, (int, float)):
        return int(key)
    for i, v in enumerate(vars_):
        if v["name"] == key:
            return i
    raise ValueError(f"No variable named {key}.")


def _cells(v):
    """The value of each row as a string category (text, or the number written out), None if blank."""
    out = []
    for i in range(len(v["num"])):
        t = v["text"][i] if v["text"] else None
        if t not in (None, ""):
            out.append(str(t))
        elif not math.isnan(v["num"][i]):
            x = v["num"][i]
            out.append(f"{x:g}")
        else:
            out.append(None)
    return out


def is_categorical(v, forced=()):
    return v["name"] in forced or (v["text"] is not None and any(t not in (None, "") for t in v["text"]))


POSITIVE_WORDS = ("1", "yes", "y", "true", "pass", "passed", "success", "positive", "event", "case", "died", "dead")


def default_positive(lev):
    """The outcome value that counts as 1 when none is chosen: 1, Yes, Pass and the like, else the last in sort order."""
    for w in POSITIVE_WORDS:
        for L in lev:
            if L.strip().lower() == w:
                return L
    return sorted(lev)[-1]


def levels_of(v):
    seen = []
    for c in _cells(v):
        if c is not None and c not in seen:
            seen.append(c)
    return seen


def design(vars_, idx, refs=None, forced=()):
    """Columns of the design matrix for the chosen predictors: numbers as they are,
    categories as 0/1 columns for each level except the reference. Returns (X, names, ok_rows, terms)."""
    refs = refs or {}
    n = len(vars_[0]["num"]) if vars_ else 0
    ok = np.ones(n, bool)
    cols, names, terms = [], [], []
    for j in idx:
        v = vars_[j]
        if is_categorical(v, forced):
            cells = _cells(v)
            lev = levels_of(v)
            if len(lev) < 2:
                raise ValueError(f"{v['name']} has only one level.")
            ref = refs.get(v["name"]) if refs.get(v["name"]) in lev else lev[0]
            ok &= np.array([c is not None for c in cells])
            first = len(cols)
            for L in lev:
                if L == ref:
                    continue
                cols.append(np.array([1.0 if c == L else 0.0 for c in cells]))
                names.append(f"{v['name']}[{L}]")
            terms.append({"name": v["name"], "cols": list(range(first, len(cols))), "ref": ref, "levels": lev})
        else:
            ok &= ~np.isnan(v["num"])
            terms.append({"name": v["name"], "cols": [len(cols)]})
            cols.append(np.nan_to_num(v["num"]))
            names.append(v["name"])
    X = np.column_stack(cols) if cols else np.zeros((n, 0))
    return X, names, ok, terms


def _profile(f_max, nll_fixed, est, se, level=0.95):
    """Profile-likelihood interval of one parameter. nll_fixed(v) = minimum negative log-likelihood
    with that parameter held at v."""
    crit = float(stats.chi2.ppf(level, 1)) / 2

    def g(v):
        return (nll_fixed(v) - f_max) - crit

    res = []
    for sgn in (-1, 1):
        step = se if se and math.isfinite(se) and se > 0 else 1.0
        far = est + sgn * step * 1.5
        k = 0
        while g(far) < 0 and k < 30:
            far = est + sgn * step * 1.5 * (2 ** (k + 1))
            k += 1
        try:
            res.append(optimize.brentq(g, est, far, xtol=1e-9) if sgn > 0 else optimize.brentq(g, far, est, xtol=1e-9))
        except ValueError:
            res.append(None)
    return res[0], res[1]


def _newton(nll_grad_hess, b0, iters=60):
    b = np.array(b0, float)
    for _ in range(iters):
        f, g, H = nll_grad_hess(b)
        try:
            step = np.linalg.solve(H, g)
        except np.linalg.LinAlgError:
            step = np.linalg.lstsq(H, g, rcond=None)[0]
        t = 1.0
        while t > 1e-6:
            nb = b - t * step
            if nll_grad_hess(nb, value_only=True) <= f + 1e-12:
                break
            t /= 2
        b = b - t * step
        if np.max(np.abs(t * step)) < 1e-10:
            break
    return b


def _fixed_fit(nll_gh, b_hat, j, v):
    """Minimize with parameter j held at v (Newton on the others)."""
    k = len(b_hat)
    free = [i for i in range(k) if i != j]
    if not free:
        b = np.array(b_hat, float)
        b[j] = v
        return nll_gh(b, value_only=True)

    def sub(bf, value_only=False):
        b = np.array(b_hat, float)
        b[free] = bf
        b[j] = v
        if value_only:
            return nll_gh(b, value_only=True)
        f, g, H = nll_gh(b)
        return f, g[free], H[np.ix_(free, free)]

    bf = _newton(sub, np.array(b_hat)[free], iters=30)
    b = np.array(b_hat, float)
    b[free] = bf
    b[j] = v
    return nll_gh(b, value_only=True)


# ---------- Cox proportional hazards regression ----------

def _cox_nll(X, T, E, ties):
    """Negative partial log-likelihood with its gradient and Hessian. ties: exact | efron | breslow.
    'exact' is the discrete (conditional logistic) likelihood: each tied group of d events
    contributes log of the elementary symmetric polynomial of degree d of the risk-set weights."""
    order = np.argsort(T)
    X, T, E = X[order], T[order], E[order]
    times = np.unique(T[E == 1])
    groups = []
    for t in times:
        risk = np.where(T >= t)[0]
        dead = np.where((T == t) & (E == 1))[0]
        groups.append((risk, dead))
    k = X.shape[1]

    def esp_parts(w, d):
        """e_0..e_d of w, and for each element the derivative pieces, via Newton's identities."""
        p = [None] + [np.sum(w ** m) for m in range(1, d + 1)]
        e = [1.0]
        for m in range(1, d + 1):
            e.append(sum(((-1) ** (i - 1)) * e[m - i] * p[i] for i in range(1, m + 1)) / m)
        return e

    def f(b, value_only=False):
        eta = X @ b
        mx = eta.max()
        total, grad, hess = 0.0, np.zeros(k), np.zeros((k, k))
        for risk, dead in groups:
            d = len(dead)
            total += eta[dead].sum()
            if not value_only:
                grad += X[dead].sum(axis=0)
            er = eta[risk]
            shift = er.max()
            w = np.exp(er - shift)
            Xr = X[risk]
            if ties == "breslow" or d == 1:
                S0 = w.sum()
                total -= d * (math.log(S0) + shift)
                if not value_only:
                    S1 = w @ Xr
                    S2 = (Xr * w[:, None]).T @ Xr
                    grad -= d * S1 / S0
                    hess += d * (S2 / S0 - np.outer(S1, S1) / (S0 * S0))
            elif ties == "efron":
                wd = np.exp(eta[dead] - shift)
                Xd = X[dead]
                S0, S1, S2 = w.sum(), w @ Xr, (Xr * w[:, None]).T @ Xr
                D0, D1, D2 = wd.sum(), wd @ Xd, (Xd * wd[:, None]).T @ Xd
                for l in range(d):
                    a = l / d
                    s0 = S0 - a * D0
                    total -= math.log(s0) + shift
                    if not value_only:
                        s1 = S1 - a * D1
                        s2 = S2 - a * D2
                        grad -= s1 / s0
                        hess += s2 / s0 - np.outer(s1, s1) / (s0 * s0)
            else:
                e = esp_parts(w, d)
                ed = e[d]
                total -= math.log(ed) + d * shift
                if not value_only:
                    # derivative of e_d with respect to w_i is e_{d-1} of the others
                    m = len(w)
                    Em1 = np.zeros(m)
                    for kk in range(d):
                        Em1 += ((-w) ** kk) * e[d - 1 - kk]
                    # second derivative pieces: e_{d-2} of the others without i and j
                    dlog = (w * Em1) @ Xr / ed
                    grad -= dlog
                    # Hessian of log e_d: use e_{d-2}^{(-i,-j)} via the same expansion
                    if d >= 2:
                        Em2 = np.zeros((m, m))
                        for kk in range(d - 1):
                            # sum over a+b=kk of (-w_i)^a(-w_j)^b e_{d-2-kk}
                            acc = np.zeros((m, m))
                            for aa in range(kk + 1):
                                acc += np.outer((-w) ** aa, (-w) ** (kk - aa))
                            Em2 += acc * e[d - 2 - kk]
                        np.fill_diagonal(Em2, 0.0)
                        W2 = np.outer(w, w) * Em2
                    else:
                        W2 = np.zeros((m, m))
                    first = (Xr * (w * Em1)[:, None]).T @ Xr / ed
                    second = Xr.T @ W2 @ Xr / ed
                    hess += first + second - np.outer(dlog, dlog)
        if value_only:
            return -total
        return -total, -grad, hess

    return f


def run_cox(data, params):
    vars_, n = variables(data)
    ti = _index(vars_, params.get("time"), 0)
    ei = _index(vars_, params.get("event"), 1)
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j not in (ti, ei)]
    ties = params.get("ties", "efron")
    level = float(params.get("ciLevel", 0.95))
    refs = params.get("refs") or {}
    forced = tuple(params.get("categorical") or ())
    X, names, ok, terms = design(vars_, idx, refs, forced)
    T = vars_[ti]["num"]
    ev = _cells(vars_[ei])
    code = params.get("eventCode")
    if code is None:
        lev = levels_of(vars_[ei])
        code = "1" if "1" in lev else next((L for L in lev if L.lower() in ("died", "death", "dead", "event", "yes", "1")), lev[-1] if lev else "1")
    E = np.array([1.0 if c == str(code) else 0.0 for c in ev])
    ok &= ~np.isnan(T) & np.array([c is not None for c in ev])
    skipped = int(n - ok.sum())
    X, T, E = X[ok], T[ok], E[ok]
    if E.sum() < 1:
        raise ValueError(f'No events: the event variable must hold "{code}" for an event.')
    k = X.shape[1]
    f = _cox_nll(X, T, E, ties)
    b = np.zeros(k)
    if k:
        # start from Breslow, which is fast and close
        b = _newton(_cox_nll(X, T, E, "breslow"), b)
        b = _newton(f, b)
    nll, g, H = f(b) if k else (f(np.zeros(0), value_only=True), None, None)
    nll0 = _cox_nll(X, T, E, ties)(np.zeros(k), value_only=True) if k else nll
    cov = np.linalg.inv(H) if k else np.zeros((0, 0))
    se = np.sqrt(np.diag(cov)) if k else np.zeros(0)
    cis = [_profile(nll, lambda v, j=j: _fixed_fit(f, b, j, v), b[j], se[j], level) for j in range(k)]
    z = b / se if k else b
    pz = 2 * stats.norm.sf(np.abs(z)) if k else z
    aic0 = 2 * nll0
    aic = 2 * nll + 2 * k
    lr = 2 * (nll0 - nll)
    nties = 0
    for t in np.unique(T[E == 1]):
        d = int(((T == t) & (E == 1)).sum())
        if d > 1:
            nties += d
    S = ["text", "sig4", "ci"]
    est_rows = [row_cells(f"β{j + 1}", [names[j], num(b[j]), {"low": num(cis[j][0]), "high": num(cis[j][1])}], S) for j in range(k)]
    hr_rows = [row_cells(f"exp(β{j + 1})", [names[j], num(math.exp(b[j])), {"low": num(math.exp(cis[j][0])) if cis[j][0] is not None else None, "high": num(math.exp(cis[j][1])) if cis[j][1] is not None else None}], S) for j in range(k)]
    se_rows = [row_cells(f"β{j + 1}", [names[j], num(se[j]), num(z[j]), num(pz[j]), p_summary(pz[j])], ["text", "sig4", "sig4", "p", "text"]) for j in range(k)]
    ties_name = {"exact": "Exact", "efron": "Efron", "breslow": "Breslow"}[ties]
    summary = [
        row("Time variable", vars_[ti]["name"], fmt="text"),
        row("Censor/Event variable", f'{vars_[ei]["name"]} (event = {code})', fmt="text"),
        row("Estimation method (ties)", ties_name, fmt="text"),
        row("Model diagnostics", section=True),
        row_cells("Empty model (no covariates)", [0, num(aic0)], ["int", "sig4"]),
        row_cells("Selected model", [k, num(aic)], ["int", "sig4"]),
        row("Likelihood ratio test", section=True),
        row("Chi-square (G squared)", num(lr), fmt="sig4"),
        row("DF", k, fmt="int"),
        row("P value", num(stats.chi2.sf(lr, k)) if k else None, fmt="p"),
        row("Data summary", section=True),
        row("Rows in table", n, fmt="int"),
        row("Rows skipped (missing data)", skipped, fmt="int"),
        row("Rows analyzed (#observations)", int(len(T)), fmt="int"),
        row("Number of tied events", nties, fmt="int"),
        row("Number of censored", int(len(E) - E.sum()), fmt="int"),
        row("Number of deaths/events", int(E.sum()), fmt="int"),
        row("Events per parameter", num(E.sum() / k) if k else None, fmt="sig4"),
    ]
    head = ["Parameter estimates", "Variable", "Estimate", f"{level * 100:g}% CI (profile likelihood)"]
    tabs = [
        {"title": "Parameter estimates", "columns": head, "rows": est_rows},
        {"title": "Hazard ratios", "columns": ["Hazard ratios", "Variable", "Estimate", f"{level * 100:g}% CI (profile likelihood)"], "rows": hr_rows},
        forest_tab(names, b, cis, f"Hazard ratio with {level * 100:g}% CI"),
        {"title": "Standard errors", "columns": ["Wald tests", "Variable", "SE", "Z", "P value", "Summary"], "rows": se_rows},
        {"title": "Model", "columns": ["", "", ""], "rows": summary},
    ]
    return {"tabs": tabs, "values": {"names": names, "beta": [num(v) for v in b], "se": [num(v) for v in se],
                                     "ci": [[num(c[0]), num(c[1])] for c in cis], "aic0": num(aic0), "aic": num(aic),
                                     "events": int(E.sum()), "censored": int(len(E) - E.sum()), "ties": nties}}


# ---------- multiple logistic regression ----------

def _logit_nll(X, y):
    def f(b, value_only=False):
        eta = X @ b
        ll = float(np.sum(y * eta - np.logaddexp(0, eta)))
        if value_only:
            return -ll
        p = 1 / (1 + np.exp(-eta))
        g = X.T @ (y - p)
        H = X.T @ (X * (p * (1 - p))[:, None])
        return -ll, -g, H

    return f


def _auc_delong(scores, y):
    pos, neg = scores[y == 1], scores[y == 0]
    v10 = np.array([np.mean((q > neg) + 0.5 * (q == neg)) for q in pos])
    v01 = np.array([np.mean((pos > q) + 0.5 * (pos == q)) for q in neg])
    auc = float(v10.mean())
    se = math.sqrt(v10.var(ddof=1) / len(pos) + v01.var(ddof=1) / len(neg))
    return auc, se


def run_mlogistic(data, params):
    vars_, n = variables(data)
    yi = _index(vars_, params.get("outcome"), 0)
    preds = params.get("predictors")
    idx = [_index(vars_, p) for p in preds] if preds else [j for j in range(len(vars_)) if j != yi]
    level = float(params.get("ciLevel", 0.95))
    cutoff = float(params.get("cutoff", 0.5))
    X, names, ok, terms = design(vars_, idx, params.get("refs") or {}, tuple(params.get("categorical") or ()))
    ycells = _cells(vars_[yi])
    lev = levels_of(vars_[yi])
    if len(lev) != 2:
        raise ValueError(f"The outcome ({vars_[yi]['name']}) must have exactly two values, such as 0 and 1, or Died and Survived.")
    pos = params.get("positive")
    if pos is None:
        pos = default_positive(lev)
    neg = [L for L in lev if L != str(pos)][0]
    ok &= np.array([c is not None for c in ycells])
    y = np.array([1.0 if c == str(pos) else 0.0 for c in ycells])[ok]
    X = X[ok]
    m = len(y)
    Xd = np.column_stack([np.ones(m), X])
    names = ["Intercept"] + names
    k = Xd.shape[1]
    f = _logit_nll(Xd, y)
    b = _newton(f, np.zeros(k))
    nll, g, H = f(b)
    cov = np.linalg.inv(H)
    se = np.sqrt(np.diag(cov))
    cis = [_profile(nll, lambda v, j=j: _fixed_fit(f, b, j, v), b[j], se[j], level) for j in range(k)]
    p = 1 / (1 + np.exp(-(Xd @ b)))
    p0 = y.mean()
    nll0 = -float(np.sum(y * math.log(p0) + (1 - y) * math.log(1 - p0)))

    def aicc(nl, kk):
        return 2 * nl + 2 * kk + (2 * kk * (kk + 1)) / (m - kk - 1)

    auc, auc_se = _auc_delong(p, y)
    pred = p >= cutoff
    tn = int(np.sum(~pred & (y == 0)))
    fp = int(np.sum(pred & (y == 0)))
    fn = int(np.sum(~pred & (y == 1)))
    tp = int(np.sum(pred & (y == 1)))
    # Hosmer-Lemeshow: ten groups cut at the deciles of the predicted probabilities (tied values kept together)
    q = np.quantile(p, np.linspace(0, 1, 11), method="inverted_cdf")
    glab = np.searchsorted(q[1:-1], p, side="left")
    hl = 0.0
    ng = 0
    for gk in range(10):
        gi = np.where(glab == gk)[0]
        if not len(gi):
            continue
        ng += 1
        o1, e1, n_g = y[gi].sum(), p[gi].sum(), len(gi)
        if e1 > 0:
            hl += (o1 - e1) ** 2 / e1
        if n_g - e1 > 0:
            hl += (o1 - e1) ** 2 / (n_g - e1)
    hl_p = float(stats.chi2.sf(hl, max(1, ng - 2)))
    lr = 2 * (nll0 - nll)
    S = ["text", "sig4", "ci"]
    est = [row_cells(f"β{j}", [names[j], num(b[j]), {"low": num(cis[j][0]), "high": num(cis[j][1])}], S) for j in range(k)]
    ors = [row_cells(f"β{j}", [names[j], num(math.exp(b[j])), {"low": num(math.exp(cis[j][0])) if cis[j][0] is not None else None, "high": num(math.exp(cis[j][1])) if cis[j][1] is not None else None}], S) for j in range(k)]
    zs = b / se
    wald = [row_cells(f"β{j}", [names[j], num(se[j]), num(zs[j]), num(2 * stats.norm.sf(abs(zs[j]))), p_summary(2 * stats.norm.sf(abs(zs[j])))], ["text", "sig4", "sig4", "p", "text"]) for j in range(k)]
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    cls = [
        row_cells(f"Observed {neg}", [tn, fp, tn + fp, num(100 * tn / (tn + fp)) if tn + fp else None], ["int", "int", "int", "sig4"]),
        row_cells(f"Observed {pos}", [fn, tp, fn + tp, num(100 * tp / (fn + tp)) if fn + tp else None], ["int", "int", "int", "sig4"]),
        row_cells("Total", [tn + fn, fp + tp, m, num(100 * (tn + tp) / m)], ["int", "int", "int", "sig4"]),
    ]
    diag = [
        row("Model diagnostics", section=True),
        row_cells("Intercept-only model", [m - 1, num(aicc(nll0, 1))], ["int", "sig4"]),
        row_cells("Selected model", [m - k, num(aicc(nll, k))], ["int", "sig4"]),
        row("Likelihood ratio test", section=True),
        row("G squared", num(lr), fmt="sig4"),
        row("P value", num(stats.chi2.sf(lr, k - 1)), fmt="p"),
        row("Area under the ROC curve", section=True),
        row("Area", num(auc), fmt="sig4"),
        row("Std. Error", num(auc_se), fmt="sig4"),
        row(f"{level * 100:g}% CI", {"low": num(auc - z * auc_se), "high": num(min(1, auc + z * auc_se))}, fmt="ci"),
        row("P value", num(2 * stats.norm.sf(abs((auc - 0.5) / auc_se))), fmt="p"),
        row("Negative predictive power (%)", num(100 * tn / (tn + fn)) if tn + fn else None, fmt="sig4"),
        row("Positive predictive power (%)", num(100 * tp / (tp + fp)) if tp + fp else None, fmt="sig4"),
        row("Classification cutoff", cutoff, fmt="sig4"),
        row("Tjur's R squared", num(p[y == 1].mean() - p[y == 0].mean()), fmt="sig4"),
        row("Hosmer-Lemeshow", section=True),
        row("Statistic", num(hl), fmt="sig4"),
        row("P value", num(hl_p), fmt="p"),
        row("Reject 'selected model is correct'?", yes_no(hl_p < 0.05), fmt="text"),
        row("Data summary", section=True),
        row("Rows in table", n, fmt="int"),
        row("Rows skipped (missing data)", int(n - m), fmt="int"),
        row("Rows analyzed (#observations)", m, fmt="int"),
        row(f"Number of {pos}", int(y.sum()), fmt="int"),
        row(f"Number of {neg}", int(m - y.sum()), fmt="int"),
        row("Number of parameter estimates", k, fmt="int"),
        row("#observations/#parameters", num(m / k), fmt="sig4"),
    ]
    head_ci = f"{level * 100:g}% CI (profile likelihood)"
    tabs = [
        {"title": "Parameter estimates", "columns": ["Parameter estimates", "Variable", "Estimate", head_ci], "rows": est},
        {"title": "Odds ratios", "columns": ["Odds ratios", "Variable", "Estimate", head_ci], "rows": ors},
        forest_tab(names, b, cis, f"Odds ratio with {level * 100:g}% CI", start=1 if k > 1 and str(names[0]).lower().startswith("intercept") else 0),
        {"title": "Wald tests", "columns": ["Wald tests", "Variable", "SE", "Z", "P value", "Summary"], "rows": wald},
        {"title": "Classification", "columns": ["Classification table", f"Predicted {neg}", f"Predicted {pos}", "Total", "% Correctly classified"], "rows": cls},
        {"title": "Model", "columns": ["", ""], "rows": diag},
    ]
    return {"tabs": tabs, "values": {"names": names, "beta": [num(v) for v in b], "ci": [[num(c[0]), num(c[1])] for c in cis],
                                     "aicc0": num(aicc(nll0, 1)), "aicc": num(aicc(nll, k)), "auc": num(auc), "aucSe": num(auc_se),
                                     "table": [[tn, fp], [fn, tp]], "tjur": num(p[y == 1].mean() - p[y == 0].mean()), "hl": num(hl), "hlP": num(hl_p)}}


# ---------- multifactor ANOVA ----------

def forest_tab(names, b, cis, what, start=0):
    """A forest plot tab: each ratio with its CI on a log axis, a line at 1."""
    rows = []
    for j in range(start, len(names)):
        lo, hi = cis[j]
        rows.append({"label": str(names[j]), "est": num(math.exp(b[j])),
                     "lo": num(math.exp(lo)) if lo is not None else None, "hi": num(math.exp(hi)) if hi is not None else None})
    return {"title": "Forest plot", "columns": ["", ""], "rows": [], "chart": {"kind": "forest", "label": what, "ref": 1, "log": True, "rows": rows}}


def _effect_cols(cells, lev):
    """Sum-to-zero coding: one column per level except the last."""
    last = lev[-1]
    return [np.array([1.0 if c == L else (-1.0 if c == last else 0.0) for c in cells]) for L in lev[:-1]]


def run_multifactor(data, params):
    vars_, n = variables(data)
    yi = _index(vars_, params.get("response"), len(vars_) - 1)
    fac = params.get("factors")
    fidx = [_index(vars_, f) for f in fac] if fac else [j for j in range(len(vars_)) if j != yi and is_categorical(vars_[j])]
    if not fidx:
        raise ValueError("Choose one or more grouping variables (factors). Columns with text are used as factors.")
    alpha = float(params.get("alpha", 0.05))
    interactions = params.get("interactions", "all")  # all | none | two
    y = vars_[yi]["num"]
    cells = [_cells(vars_[j]) for j in fidx]
    ok = ~np.isnan(y)
    for c in cells:
        ok &= np.array([x is not None for x in c])
    y = y[ok]
    cells = [[c[i] for i in range(n) if ok[i]] for c in cells]
    fnames = [vars_[j]["name"] for j in fidx]
    levs = [[L for L in levels_of(vars_[j]) if L in set(c)] for j, c in zip(fidx, cells)]
    main = [_effect_cols(c, L) for c, L in zip(cells, levs)]
    from itertools import combinations
    terms = [((i,), main[i]) for i in range(len(fidx))]
    maxo = {"none": 1, "two": 2}.get(interactions, len(fidx))
    for o in range(2, maxo + 1):
        for combo in combinations(range(len(fidx)), o):
            colsets = [main[i] for i in combo]
            prod = [np.ones(len(y))]
            for cs in colsets:
                prod = [a * b for a in prod for b in cs]
            terms.append((combo, prod))
    X = [np.ones(len(y))]
    spans = []
    for combo, cs in terms:
        start = sum(1 if c.ndim == 1 else c.shape[1] for c in X)
        X.extend(cs)
        spans.append((combo, list(range(start, start + len(cs)))))
    Xf = np.column_stack(X)
    beta, *_ = np.linalg.lstsq(Xf, y, rcond=None)
    resid = y - Xf @ beta
    sse = float(resid @ resid)
    dfe = int(len(y) - np.linalg.matrix_rank(Xf))
    if dfe <= 0:
        raise ValueError("No degrees of freedom are left for the residuals: replicates are needed in at least some groups.")
    mse = sse / dfe
    cov = np.linalg.pinv(Xf.T @ Xf)
    sst = float(((y - y.mean()) ** 2).sum())
    res = []
    for combo, ii in spans:
        bt = beta[ii]
        ss = float(bt @ np.linalg.solve(cov[np.ix_(ii, ii)], bt))
        df = len(ii)
        F = ss / df / mse
        p = float(stats.f.sf(F, df, dfe))
        label = " : ".join(fnames[i] for i in combo)
        eta = ss / sst
        peta = ss / (ss + sse)
        res.append({"label": label, "ss": ss, "df": df, "ms": ss / df, "F": F, "p": p, "pct": 100 * eta, "eta": eta, "peta": peta, "f": math.sqrt(peta / (1 - peta)) if peta < 1 else None})
    top = [row_cells(r["label"], [num(r["pct"]), num(r["eta"]), num(r["peta"]), num(r["f"]), num(r["p"]), p_summary(r["p"]), yes_no(r["p"] < alpha)],
                     ["sig4", "sig4", "sig4", "sig4", "p", "text", "text"]) for r in res]
    tab = [row_cells(r["label"], [num(r["ss"]), r["df"], num(r["ms"]), {"F": num(r["F"]), "dfn": r["df"], "dfd": dfe}, num(r["p"])], ["sig4", "int", "sig4", "fdf", "p"]) for r in res]
    tab.append(row_cells("Residual", [num(sse), dfe, num(mse), None, None], ["sig4", "int", "sig4", "text", "text"]))
    tab.append(row_cells("Total", [num(sst), len(y) - 1, None, None, None], ["sig4", "int", "text", "text", "text"]))
    # main-effect comparisons on each factor's marginal means: Dunnett (each level with the first) or Tukey (every pair)
    comp = params.get("compare", "none")  # none | control | all
    ctabs = []
    mc_values = []
    if comp != "none":
        from . import multcomp
        method = "dunnett" if comp == "control" else "tukey"
        for fi, (c, L) in enumerate(zip(cells, levs)):
            if len(L) < 2:
                continue
            means = [float(np.mean([y[i] for i in range(len(y)) if c[i] == l])) for l in L]
            ns = [sum(1 for x in c if x == l) for l in L]
            comps = [{"i": i, "j": j, "m1": means[i], "m2": means[j], "diff": means[i] - means[j], "se": math.sqrt(mse * (1 / ns[i] + 1 / ns[j])),
                      "df": dfe, "n1": ns[i], "n2": ns[j]} for i, j in multcomp.pairs(len(L), "control" if comp == "control" else "all")]
            out = multcomp.compare(comps, method, len(L), alpha)
            mc_values.append({"factor": fnames[fi], "comparisons": [{"a": L[o["i"]], "b": L[o["j"]], "diff": num(o["diff"]), "se": num(o["se"]), "lo": num(o["lo"]), "hi": num(o["hi"]), "p": num(o["p"])} for o in out]})
            t1, t2 = multcomp.tables(out, L, method, alpha, 1 - alpha)
            t1["title"] = f"Compare {fnames[fi]}"
            t2["title"] = f"{fnames[fi]}: details"
            ctabs += [t1, t2]
    tabs = [
        {"title": "Multifactor ANOVA", "columns": ["Source of Variation", "% of total variation", "η²", "Partial η²", "Cohen's f", "P value", "P value summary", "Significant?"], "rows": top},
        {"title": "ANOVA table", "columns": ["ANOVA table", "SS (Type III)", "DF", "MS", "F (DFn, DFd)", "P value"], "rows": tab},
    ] + ctabs
    return {"tabs": tabs, "values": {"terms": [{k2: (num(v) if isinstance(v, float) else v) for k2, v in r.items()} for r in res], "dfResidual": dfe, "ssResidual": num(sse), "comparisons": mc_values}}


# ---------- clustering ----------

def _numeric_matrix(vars_, idx, scale):
    M = np.column_stack([vars_[j]["num"] for j in idx])
    ok = ~np.isnan(M).any(axis=1)
    M = M[ok]
    if scale == "standardize":
        sd = M.std(axis=0, ddof=1)
        sd[sd == 0] = 1
        M = (M - M.mean(axis=0)) / sd
    elif scale == "center":
        M = M - M.mean(axis=0)
    return M, ok


def _silhouette(M, lab):
    from scipy.spatial.distance import cdist
    D = cdist(M, M)
    k = lab.max() + 1
    if k < 2:
        return 0.0
    s = np.zeros(len(M))
    for i in range(len(M)):
        own = lab == lab[i]
        if own.sum() <= 1:
            s[i] = 0
            continue
        a = D[i, own].sum() / (own.sum() - 1)
        b = min(D[i, lab == c].mean() for c in range(k) if c != lab[i] and (lab == c).any())
        s[i] = (b - a) / max(a, b) if max(a, b) > 0 else 0
    return float(s.mean())


def run_kmeans(data, params):
    vars_, n = variables(data)
    idx = [_index(vars_, v) for v in params["variables"]] if params.get("variables") else [j for j in range(len(vars_)) if not is_categorical(vars_[j])]
    M, ok = _numeric_matrix(vars_, idx, params.get("scale", "standardize"))
    kmin, kmax = int(params.get("kMin", 1)), int(params.get("kMax", 8))
    seed = int(params.get("seed", 53273))
    starts = int(params.get("starts", 25))
    rng = np.random.default_rng(seed)
    total = float(((M - M.mean(axis=0)) ** 2).sum())
    results = []
    for k in range(kmin, kmax + 1):
        best = None
        for _ in range(starts if k > 1 else 1):
            C = M[rng.choice(len(M), k, replace=False)]
            it = 0
            for it in range(1, 101):
                d = ((M[:, None, :] - C[None]) ** 2).sum(axis=2)
                lab = d.argmin(axis=1)
                newC = np.array([M[lab == c].mean(axis=0) if (lab == c).any() else C[c] for c in range(k)])
                if np.allclose(newC, C):
                    break
                C = newC
            w = float(sum(((M[lab == c] - C[c]) ** 2).sum() for c in range(k)))
            if best is None or w < best[0] - 1e-9:
                best = (w, lab.copy(), C.copy(), it)
        w, lab, C, it = best
        # number clusters by size, largest first
        order = np.argsort(-np.bincount(lab, minlength=k), kind="stable")
        remap = np.empty(k, int)
        remap[order] = np.arange(k)
        lab = remap[lab]
        results.append({"k": k, "wcss": w, "sil": _silhouette(M, lab) if k > 1 else 0.0, "iter": it, "labels": lab, "sizes": np.bincount(lab, minlength=k).tolist()})
    best_k = max(results, key=lambda r: r["sil"])["k"] if len(results) > 1 else results[0]["k"]
    cols = [str(r["k"]) for r in results]
    rows = [
        row_cells("WCSS", [num(r["wcss"]) for r in results], ["sig4"] * len(results)),
        row_cells("Percent of total variation", [num(100 * r["wcss"] / total) for r in results], ["pct"] * len(results)),
        row_cells("Percent of explained variation", [num(100 - 100 * r["wcss"] / total) for r in results], ["pct"] * len(results)),
        row_cells("Silhouette score", [num(r["sil"]) for r in results], ["sig4"] * len(results)),
        row_cells("Cluster sizes", [", ".join(map(str, r["sizes"])) for r in results], ["text"] * len(results)),
        row_cells("Number of iterations", [r["iter"] for r in results], ["int"] * len(results)),
    ]
    chosen = next(r for r in results if r["k"] == int(params.get("show", best_k)))
    full = [None] * n
    oi = np.where(ok)[0]
    for i, L in zip(oi, chosen["labels"]):
        full[i] = int(L) + 1
    assign = [row_cells(f"Row {i + 1}", [full[i]], ["int"]) for i in range(n) if full[i] is not None]
    elbow = {"kind": "curves", "yLabel": "Within-cluster sum of squares", "curves": [{"title": "WCSS", "x": [r["k"] for r in results], "y": [num(r["wcss"]) for r in results]}],
             "points": [{"title": "WCSS", "x": [r["k"] for r in results], "y": [num(r["wcss"]) for r in results]}]}
    # 0.18: the rows on their first two principal components, coloured by cluster.
    Mc = M - M.mean(axis=0)
    pcs = None
    if M.shape[1] >= 2 and len(M) >= 3:
        U, S, Vt = np.linalg.svd(Mc, full_matrices=False)
        P = Mc @ Vt[:2].T
        var = S ** 2 / max(1e-300, (S ** 2).sum())
        pcs = {"kind": "clusterScatter", "x": [num(v) for v in P[:, 0]], "y": [num(v) for v in P[:, 1]], "cluster": [int(v) + 1 for v in chosen["labels"]],
               "xLabel": f"PC1 ({100 * var[0]:.1f}%)", "yLabel": f"PC2 ({100 * var[1]:.1f}%)"}
    tabs = [
        {"title": "K-means summary", "columns": ["Number of clusters"] + cols, "rows": rows + [row("Best cluster count (silhouette)", best_k, fmt="int"), row("Random seed", seed, fmt="int")], **({"chart": elbow} if len(results) > 1 else {})},
        {"title": f"Clusters (k = {chosen['k']})", "columns": ["Row", "Cluster"], "rows": assign, **({"chart": pcs} if pcs else {})},
    ]
    return {"tabs": tabs, "values": {"wcss": [num(r["wcss"]) for r in results], "silhouette": [num(r["sil"]) for r in results], "best": best_k, "clusters": full}}


def run_hclust(data, params):
    from scipy.cluster.hierarchy import cophenet, dendrogram, fcluster, linkage
    from scipy.spatial.distance import pdist
    vars_, n = variables(data)
    idx = [_index(vars_, v) for v in params["variables"]] if params.get("variables") else [j for j in range(len(vars_)) if not is_categorical(vars_[j])]
    M, ok = _numeric_matrix(vars_, idx, params.get("scale", "standardize"))
    metric = params.get("distance", "euclidean")  # euclidean | cityblock | correlation | cosine
    method = params.get("linkage", "average")  # average | complete | single | ward | centroid
    nclus = int(params.get("clusters", 3))
    D = pdist(M, metric=metric)
    Z = linkage(M, method=method, metric=metric) if method in ("ward", "centroid") else linkage(D, method=method)
    coph, _ = cophenet(Z, D)
    lab = fcluster(Z, nclus, criterion="maxclust")
    labels = data.get("rowTitles") or []
    names = [(labels[i] if i < len(labels) and labels[i] else f"Row {i + 1}") for i in range(n) if ok[i]]
    dn = dendrogram(Z, no_plot=True, labels=names)
    full = [None] * n
    for i, L in zip(np.where(ok)[0], lab):
        full[i] = int(L)
    rows = [row_cells(names[i], [int(lab[i])], ["int"]) for i in np.argsort(lab, kind="stable")]
    summary = [
        row("Distance", {"euclidean": "Euclidean", "cityblock": "Manhattan", "correlation": "Correlation (1 − r)", "cosine": "Cosine"}.get(metric, metric), fmt="text"),
        row("Linkage", {"average": "Group average (UPGMA)", "complete": "Complete", "single": "Single", "ward": "Ward", "centroid": "Centroid"}.get(method, method), fmt="text"),
        row("Cophenetic correlation", num(coph), fmt="sig4"),
        row("Number of clusters", nclus, fmt="int"),
        row("Rows analyzed", int(ok.sum()), fmt="int"),
    ]
    chart = {"kind": "dendrogram", "icoord": dn["icoord"], "dcoord": dn["dcoord"], "leaves": dn["ivl"]}
    tabs = [{"title": "Dendrogram", "columns": ["", ""], "rows": summary, "chart": chart},
            {"title": "Clusters", "columns": ["", "Cluster"], "rows": rows}]
    # 0.18: a clustered heat map, rows (and, by default, variables) ordered by their dendrograms.
    var_names = [vars_[j]["name"] for j in idx]
    row_order = dn["leaves"]
    col_dn = None
    col_order = list(range(len(idx)))
    if params.get("clusterColumns", True) and len(idx) > 2:
        Zc = linkage(M.T, method="average", metric="correlation" if len(M) > 2 else "euclidean")
        col_dn = dendrogram(Zc, no_plot=True, labels=var_names)
        col_order = col_dn["leaves"]
    Zm = M[row_order][:, col_order]
    heat = {
        "kind": "clusterHeat",
        "rows": [names[i] for i in row_order],
        "cols": [var_names[j] for j in col_order],
        "z": [[num(v) for v in r] for r in Zm],
        "rowTree": {"icoord": dn["icoord"], "dcoord": dn["dcoord"]},
        "colTree": {"icoord": col_dn["icoord"], "dcoord": col_dn["dcoord"]} if col_dn else None,
        "clusters": [int(lab[i]) for i in row_order],
        "scale": params.get("scale", "standardize"),
    }
    tabs.append({"title": "Clustered heat map", "columns": ["", ""], "rows": [row("Rows ordered by", "the row dendrogram", fmt="text"), row("Variables ordered by", "their own dendrogram (1 − r, average linkage)" if col_dn else "table order", fmt="text")], "chart": heat})
    return {"tabs": tabs, "values": {"cophenetic": num(coph), "clusters": full}}


# ---------- extract and rearrange; select and transform ----------

def run_extract(data, params):
    """Keep chosen variables (in the chosen order) and, optionally, only rows that meet a condition."""
    vars_, n = variables(data)
    keep = [_index(vars_, v) for v in params.get("variables") or []] or list(range(len(vars_)))
    cond = params.get("where")  # {"variable": i, "op": "=", "value": "..."}
    rows_ok = list(range(n))
    if cond and cond.get("variable") is not None:
        v = vars_[_index(vars_, cond["variable"])]
        cells = _cells(v)
        op = cond.get("op", "=")
        val = str(cond.get("value", ""))
        try:
            fv = float(val)
        except ValueError:
            fv = None

        def test(i):
            c = cells[i]
            if c is None:
                return False
            if op in ("=", "!="):
                eq = c == val or (fv is not None and not math.isnan(v["num"][i]) and v["num"][i] == fv)
                return eq if op == "=" else not eq
            x = v["num"][i]
            if fv is None or math.isnan(x):
                return False
            return {"<": x < fv, "<=": x <= fv, ">": x > fv, ">=": x >= fv}[op]

        rows_ok = [i for i in rows_ok if test(i)]
    if params.get("dropMissing"):
        rows_ok = [i for i in rows_ok if all(_cells(vars_[j])[i] is not None for j in keep)]
    cols = []
    for j in keep:
        v = vars_[j]
        cols.append({"title": v["name"], "values": [None if math.isnan(v["num"][i]) else float(v["num"][i]) for i in rows_ok],
                     "text": [v["text"][i] for i in rows_ok] if v["text"] else None})
    titles = data.get("rowTitles") or []
    rt = [titles[i] if i < len(titles) else None for i in rows_ok]
    head = [""] + [c["title"] for c in cols]
    show = [row_cells(rt[r] or f"Row {rows_ok[r] + 1}", [(c["text"][r] if c["text"] and c["text"][r] not in (None, "") else c["values"][r]) for c in cols], ["sig4"] * len(cols)) for r in range(min(len(rows_ok), 500))]
    return {"tabs": [{"title": "Extracted data", "columns": head, "rows": show}],
            "values": {"table": {"kind": "multivar", "rowTitles": rt, "columns": cols}}}


def run_select_transform(data, params):
    """Make new variables: each chosen variable transformed (log, ln, square root, reciprocal, Z score…),
    or two variables combined (sum, difference, product, ratio)."""
    from .transforms import _apply
    vars_, n = variables(data)
    specs = params.get("new") or []
    keep_old = params.get("keep", True)
    cols = []
    if keep_old:
        for v in vars_:
            cols.append({"title": v["name"], "values": [None if math.isnan(x) else float(x) for x in v["num"]], "text": v["text"]})
    for s in specs:
        a = vars_[_index(vars_, s.get("a", 0))]
        fn = s.get("fn", "log10")
        if fn in ("sum", "diff", "prod", "ratio"):
            b = vars_[_index(vars_, s.get("b", 1))]
            vals = []
            for x, y in zip(a["num"], b["num"]):
                if math.isnan(x) or math.isnan(y):
                    vals.append(None)
                elif fn == "sum":
                    vals.append(x + y)
                elif fn == "diff":
                    vals.append(x - y)
                elif fn == "prod":
                    vals.append(x * y)
                else:
                    vals.append(x / y if y else None)
            name = s.get("name") or f"{a['name']} {'+-×/'[['sum', 'diff', 'prod', 'ratio'].index(fn)]} {b['name']}"
        elif fn == "zscore":
            arr = a["num"]
            mu, sd = np.nanmean(arr), np.nanstd(arr, ddof=1)
            vals = [None if math.isnan(x) else float((x - mu) / sd) for x in arr]
            name = s.get("name") or f"Z({a['name']})"
        else:
            k = float(s.get("k", 1))
            vals = [None if math.isnan(x) else _apply(fn, float(x), k) for x in a["num"]]
            vals = [None if v is None or not math.isfinite(v) else v for v in vals]
            name = s.get("name") or {"log10": f"log({a['name']})", "ln": f"ln({a['name']})", "sqrt": f"√{a['name']}", "recip": f"1/{a['name']}", "square": f"{a['name']}²"}.get(fn, f"{fn}({a['name']})")
        cols.append({"title": name, "values": vals, "text": None})
    titles = data.get("rowTitles") or []
    rt = [titles[i] if i < len(titles) else None for i in range(n)]
    head = [""] + [c["title"] for c in cols]
    show = [row_cells(rt[r] or f"Row {r + 1}", [(c["text"][r] if c["text"] and c["text"][r] not in (None, "") else c["values"][r]) for c in cols], ["sig4"] * len(cols)) for r in range(min(n, 500))]
    return {"tabs": [{"title": "Transformed variables", "columns": head, "rows": show}],
            "values": {"table": {"kind": "multivar", "rowTitles": rt, "columns": cols}}}


# ---------------------------------------------------------------------------
# Simple nonlinear regression and Kaplan-Meier survival from a multiple variables table (0.13).
# The chosen columns are turned into the XY or survival layout, then the usual analysis runs.


def _group_split(vars_, gi, n):
    """Rows of each level of a grouping variable, or one group with every row."""
    if gi is None:
        return [("", list(range(n)))]
    cells = _cells(vars_[gi])
    return [(lev, [r for r in range(n) if cells[r] == lev]) for lev in levels_of(vars_[gi])]


def _opt_index(vars_, key):
    return None if key in (None, "", "none") else _index(vars_, key)


def run_mv_nonlin(data, params):
    from . import nonlin

    vars_, n = variables(data)
    if len(vars_) < 2:
        raise ValueError("Choose at least two variables: X and Y.")
    xi = _index(vars_, params.get("x"), 0)
    yi = _index(vars_, params.get("y"), 1)
    gi = _opt_index(vars_, params.get("group"))
    X, Y = vars_[xi]["num"], vars_[yi]["num"]
    xs = [None if math.isnan(v) else float(v) for v in X]
    cols = []
    for lev, rows in _group_split(vars_, gi, n):
        rs = set(rows)
        reps = [None if (r not in rs or math.isnan(Y[r])) else float(Y[r]) for r in range(n)]
        cols.append({"id": f"g{len(cols)}", "title": lev or vars_[yi]["name"], "reps": [reps]})
    xy = {"kind": "xy", "tableName": data.get("tableName", ""), "format": "raw", "x": xs, "xTitle": vars_[xi]["name"],
          "rowTitles": data.get("rowTitles") or [], "columns": cols}
    out = nonlin.run(xy, params)
    # A graph of the data with the fitted curves, as a results tab.
    curves = [{"title": c["title"], "x": list(map(float, cv["x"])), "y": [None if y is None or not math.isfinite(y) else float(y) for y in cv["y"]]}
              for c, cv in zip(cols, out["values"].get("curves") or []) if cv]
    points = [{"title": c["title"], "x": xs, "y": c["reps"][0]} for c in cols]
    if curves:
        out["tabs"].append({"title": "Graph", "columns": ["", ""], "rows": [],
                            "chart": {"kind": "curves", "yLabel": vars_[yi]["name"], "curves": curves, "points": points}})
    out["tabs"][0]["rows"].insert(0, row("Variables", f'X = {vars_[xi]["name"]}, Y = {vars_[yi]["name"]}' + (f', grouped by {vars_[gi]["name"]}' if gi is not None else ""), fmt="text"))
    return out


def run_mv_survival(data, params):
    from . import survival

    vars_, n = variables(data)
    if len(vars_) < 2:
        raise ValueError("Choose at least two variables: the time and the event.")
    ti = _index(vars_, params.get("time"), 0)
    ei = _index(vars_, params.get("event"), 1)
    gi = _opt_index(vars_, params.get("group"))
    T = vars_[ti]["num"]
    ev = _cells(vars_[ei])
    code = params.get("eventCode")
    if code is None:
        lev = levels_of(vars_[ei])
        code = "1" if "1" in lev else next((L for L in lev if L.lower() in ("died", "death", "dead", "event", "yes")), lev[-1] if lev else "1")
    xs = [None if math.isnan(v) else float(v) for v in T]
    cols = []
    for lev, rows in _group_split(vars_, gi, n):
        rs = set(rows)
        reps = [None if (r not in rs or ev[r] is None) else (1 if ev[r] == str(code) else 0) for r in range(n)]
        cols.append({"id": f"g{len(cols)}", "title": lev or "All subjects", "reps": [reps]})
    sd = {"kind": "survival", "tableName": data.get("tableName", ""), "format": "raw", "x": xs, "xTitle": vars_[ti]["name"],
          "rowTitles": data.get("rowTitles") or [], "columns": cols}
    p = dict(params)
    p["eventCode"], p["censorCode"] = 1, 0
    out = survival.run(sd, p)
    note = f'Time = {vars_[ti]["name"]}, event = {vars_[ei]["name"]} is "{code}"' + (f', groups from {vars_[gi]["name"]}' if gi is not None else "")
    out["tabs"].append({"title": "Variables", "columns": ["", ""], "rows": [row("Variables used", note, fmt="text")]})
    # Kaplan-Meier steps of each group, drawn as a results graph.
    curves = []
    for c in cols:
        ts = [(xs[r], v) for r, v in enumerate(c["reps"][0]) if v is not None and xs[r] is not None and xs[r] >= 0]
        if not ts:
            continue
        ts.sort()
        at_risk, surv, X, Y = len(ts), 1.0, [0.0], [100.0]
        i = 0
        while i < len(ts):
            t = ts[i][0]
            d = sum(1 for tt, e in ts if tt == t and e == 1)
            m = sum(1 for tt, _ in ts if tt == t)
            if d:
                X += [t, t]
                Y += [100 * surv, 100 * surv * (1 - d / at_risk)]
                surv *= 1 - d / at_risk
            at_risk -= m
            i += m
        X.append(ts[-1][0])
        Y.append(100 * surv)
        curves.append({"title": c["title"], "x": X, "y": Y})
    if curves:
        out["tabs"].append({"title": "Survival curves", "columns": ["", ""], "rows": [],
                            "chart": {"kind": "curves", "yLabel": "Percent survival", "curves": curves}})
    return out
