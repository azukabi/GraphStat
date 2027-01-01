"""Nonlinear regression (curve fitting) of XY data with a library of models.

Least squares on every replicate (mean/SD/N rows count as N points). Parameters can be
fixed to a value or kept positive. Confidence intervals are profile likelihood (default)
or asymptotic. Fitted curves can interpolate unknown X values from Y.
"""
import math

import numpy as np
from scipy import optimize, stats

from ._util import num, p_summary, row, row_cells
from .multcomp import s4
from .xy import Series, _row_label, residual_tab

LN2 = math.log(2)


def _pow10(v):
    return 10.0 ** np.clip(v, -300, 300)


class Model:
    def __init__(self, key, label, params, f, guess, positive=(), derived=(), log_x=False, equation=""):
        self.key, self.label, self.params, self.f, self.guess = key, label, params, f, guess
        self.positive = set(positive)
        self.derived = derived  # (name, fn(p dict) -> value, monotone base param or None, increasing?)
        self.log_x = log_x
        self.equation = equation


def _g_sigmoid(x, y):
    order = np.argsort(x)
    xs, ys = x[order], y[order]
    lo, hi = float(np.min(y)), float(np.max(y))
    first, last = float(np.mean(ys[: max(1, len(ys) // 5)])), float(np.mean(ys[-max(1, len(ys) // 5):]))
    mid = (lo + hi) / 2
    idx = int(np.argmin(np.abs(ys - mid)))
    slope = 1.0 if last >= first else -1.0
    return {"Bottom": min(first, last) if slope > 0 else min(first, last), "Top": max(first, last), "x50": float(xs[idx]), "Hill": slope}


def _guess_log4(x, y, name):
    g = _g_sigmoid(x, y)
    return {"Bottom": g["Bottom"], "Top": g["Top"], name: g["x50"], "HillSlope": g["Hill"]}


def _sig_log(x, p, name):
    return p["Bottom"] + (p["Top"] - p["Bottom"]) / (1 + _pow10((p[name] - x) * p["HillSlope"]))


def _decay_guess(x, y):
    order = np.argsort(x)
    ys = y[order]
    xs = x[order]
    span = max(1e-12, float(xs[-1] - xs[0]))
    return {"Y0": float(ys[0]), "Plateau": float(ys[-1]), "K": 3.0 / span}


def _mm_guess(x, y):
    vmax = float(np.max(y))
    half = vmax / 2
    idx = int(np.argmin(np.abs(y - half)))
    return {"Vmax": vmax * 1.2, "Km": max(float(x[idx]), 1e-12)}


def _gauss_guess(x, y):
    i = int(np.argmax(y))
    sd = max(1e-12, float(np.std(x)) / 2)
    return {"Amplitude": float(y[i]), "Mean": float(x[i]), "SD": sd}


def _poly_guess(x, y, deg):
    c = np.polyfit(x, y, deg)[::-1]
    return {f"B{i}": float(c[i]) for i in range(deg + 1)}


MODELS = {}


def _add(m):
    MODELS[m.key] = m


_add(Model(
    "logAgonist4", "Dose-response, rising: 4-parameter logistic (log dose)",
    ["Bottom", "Top", "LogEC50", "HillSlope"],
    lambda x, p: _sig_log(x, p, "LogEC50"),
    lambda x, y: _guess_log4(x, y, "LogEC50"),
    derived=[("EC50", lambda p: 10 ** p["LogEC50"], "LogEC50", True), ("Span", lambda p: p["Top"] - p["Bottom"], None, None)],
    equation="Y=Bottom + (Top-Bottom)/(1+10^((LogEC50-X)*HillSlope))",
))
_add(Model(
    "logAgonist3", "Dose-response, rising: 3-parameter logistic, slope 1 (log dose)",
    ["Bottom", "Top", "LogEC50"],
    lambda x, p: p["Bottom"] + (p["Top"] - p["Bottom"]) / (1 + _pow10(p["LogEC50"] - x)),
    lambda x, y: {k: v for k, v in _guess_log4(x, y, "LogEC50").items() if k != "HillSlope"},
    derived=[("EC50", lambda p: 10 ** p["LogEC50"], "LogEC50", True), ("Span", lambda p: p["Top"] - p["Bottom"], None, None)],
    equation="Y=Bottom + (Top-Bottom)/(1+10^(LogEC50-X))",
))
_add(Model(
    "logInhibitor4", "Dose-response, falling: 4-parameter logistic (log dose)",
    ["Bottom", "Top", "LogIC50", "HillSlope"],
    lambda x, p: _sig_log(x, p, "LogIC50"),
    lambda x, y: _guess_log4(x, y, "LogIC50"),
    derived=[("IC50", lambda p: 10 ** p["LogIC50"], "LogIC50", True), ("Span", lambda p: p["Top"] - p["Bottom"], None, None)],
    equation="Y=Bottom + (Top-Bottom)/(1+10^((LogIC50-X)*HillSlope))",
))
_add(Model(
    "agonist4", "Dose-response: Hill equation (linear dose)",
    ["Bottom", "Top", "EC50", "HillSlope"],
    lambda x, p: p["Bottom"] + (p["Top"] - p["Bottom"]) / (1 + np.power(np.maximum(p["EC50"], 1e-300) / np.maximum(x, 1e-300), p["HillSlope"])),
    lambda x, y: (lambda g: {"Bottom": g["Bottom"], "Top": g["Top"], "EC50": max(g["x50"], float(np.min(x[x > 0])) if np.any(x > 0) else 1.0), "HillSlope": 1.0})(_g_sigmoid(x, y)),
    positive=["EC50"],
    derived=[("logEC50", lambda p: math.log10(p["EC50"]) if p["EC50"] > 0 else math.nan, "EC50", True), ("Span", lambda p: p["Top"] - p["Bottom"], None, None)],
    equation="Y=Bottom + (Top-Bottom)/(1+(EC50/X)^HillSlope)",
))
_add(Model(
    "decay1", "Single exponential decay",
    ["Y0", "Plateau", "K"],
    lambda x, p: (p["Y0"] - p["Plateau"]) * np.exp(-p["K"] * x) + p["Plateau"],
    _decay_guess,
    positive=["K"],
    derived=[("Half Life", lambda p: LN2 / p["K"], "K", False), ("Tau", lambda p: 1 / p["K"], "K", False),
             ("Span", lambda p: p["Y0"] - p["Plateau"], None, None)],
    equation="Y=(Y0 - Plateau)*exp(-K*X) + Plateau",
))
_add(Model(
    "assoc1", "Single exponential rise to plateau",
    ["Y0", "Plateau", "K"],
    lambda x, p: p["Y0"] + (p["Plateau"] - p["Y0"]) * (1 - np.exp(-p["K"] * x)),
    _decay_guess,
    positive=["K"],
    derived=[("Half Life", lambda p: LN2 / p["K"], "K", False), ("Tau", lambda p: 1 / p["K"], "K", False),
             ("Span", lambda p: p["Plateau"] - p["Y0"], None, None)],
    equation="Y=Y0 + (Plateau-Y0)*(1-exp(-K*X))",
))
_add(Model(
    "growth", "Exponential growth",
    ["Y0", "K"],
    lambda x, p: p["Y0"] * np.exp(p["K"] * x),
    lambda x, y: (lambda c: {"Y0": float(math.exp(c[1])), "K": float(c[0])})(np.polyfit(x, np.log(np.maximum(y, 1e-12)), 1)),
    derived=[("Doubling Time", lambda p: LN2 / p["K"] if p["K"] else math.nan, "K", False)],
    equation="Y=Y0*exp(K*X)",
))
_add(Model(
    "mm", "Michaelis-Menten",
    ["Vmax", "Km"],
    lambda x, p: p["Vmax"] * x / (p["Km"] + x),
    _mm_guess,
    positive=["Km"],
    equation="Y = Vmax*X/(Km + X)",
))
_add(Model(
    "binding1", "Saturation binding, specific",
    ["Bmax", "Kd"],
    lambda x, p: p["Bmax"] * x / (p["Kd"] + x),
    lambda x, y: (lambda g: {"Bmax": g["Vmax"], "Kd": g["Km"]})(_mm_guess(x, y)),
    positive=["Kd"],
    equation="Y = Bmax*X/(Kd + X)",
))
_add(Model(
    "gauss", "Gaussian",
    ["Amplitude", "Mean", "SD"],
    lambda x, p: p["Amplitude"] * np.exp(-0.5 * ((x - p["Mean"]) / p["SD"]) ** 2),
    _gauss_guess,
    positive=["SD"],
    equation="Y=Amplitude*exp(-0.5*((X-Mean)/SD)^2)",
))
_add(Model(
    "line", "Straight line",
    ["YIntercept", "Slope"],
    lambda x, p: p["YIntercept"] + p["Slope"] * x,
    lambda x, y: (lambda c: {"YIntercept": float(c[1]), "Slope": float(c[0])})(np.polyfit(x, y, 1)),
    equation="Y=YIntercept + Slope*X",
))
_add(Model(
    "poly2", "Second order polynomial (quadratic)",
    ["B0", "B1", "B2"],
    lambda x, p: p["B0"] + p["B1"] * x + p["B2"] * x * x,
    lambda x, y: _poly_guess(x, y, 2),
    equation="Y=B0 + B1*X + B2*X^2",
))
_add(Model(
    "poly3", "Third order polynomial (cubic)",
    ["B0", "B1", "B2", "B3"],
    lambda x, p: p["B0"] + p["B1"] * x + p["B2"] * x * x + p["B3"] * x ** 3,
    lambda x, y: _poly_guess(x, y, 3),
    equation="Y=B0 + B1*X + B2*X^2 + B3*X^3",
))

# 0.15: more built-in models.
_add(Model(
    "logInhibitor3", "Dose-response, falling: 3-parameter logistic, slope -1 (log dose)",
    ["Bottom", "Top", "LogIC50"],
    lambda x, p: p["Bottom"] + (p["Top"] - p["Bottom"]) / (1 + _pow10(x - p["LogIC50"])),
    lambda x, y: {k: v for k, v in _guess_log4(x, y, "LogIC50").items() if k != "HillSlope"},
    derived=[("IC50", lambda p: 10 ** p["LogIC50"], "LogIC50", True), ("Span", lambda p: p["Top"] - p["Bottom"], None, None)],
    equation="Y=Bottom + (Top-Bottom)/(1+10^(X-LogIC50))",
))


def _ecf_model(F):
    F = float(F)
    if not 0 < F < 100:
        raise ValueError("F must be between 0 and 100.")
    shift = math.log10(F / (100 - F))

    def f(x, p):
        log50 = p["LogECF"] - shift / p["HillSlope"] if p["HillSlope"] else p["LogECF"]
        return p["Bottom"] + (p["Top"] - p["Bottom"]) / (1 + _pow10((log50 - x) * p["HillSlope"]))

    def guess(x, y):
        g = _guess_log4(x, y, "LogECF")
        g["LogECF"] = g["LogECF"] + shift / (g["HillSlope"] or 1)
        return g

    m = Model("logAgonistF", f"Dose-response, rising: find EC{F:g}", ["Bottom", "Top", "LogECF", "HillSlope"], f, guess,
              derived=[(f"EC{F:g}", lambda p: 10 ** p["LogECF"], "LogECF", True),
                       ("LogEC50", lambda p: p["LogECF"] - shift / p["HillSlope"] if p["HillSlope"] else math.nan, None, None),
                       ("Span", lambda p: p["Top"] - p["Bottom"], None, None)],
              equation=f"logEC50=logECF - (1/HillSlope)*log10(F/(100-F)); Y=Bottom + (Top-Bottom)/(1+10^((LogEC50-X)*HillSlope)); F={F:g}")
    return m


_add(_ecf_model(80))
_add(Model(
    "competitive1", "Competition binding, fit log IC50",
    ["Bottom", "Top", "LogIC50"],
    lambda x, p: p["Bottom"] + (p["Top"] - p["Bottom"]) / (1 + _pow10(x - p["LogIC50"])),
    lambda x, y: {k: v for k, v in _guess_log4(x, y, "LogIC50").items() if k != "HillSlope"},
    derived=[("IC50", lambda p: 10 ** p["LogIC50"], "LogIC50", True)],
    equation="Y=Bottom + (Top-Bottom)/(1+10^(X-LogIC50))",
))
_add(Model(
    "bindingTotal", "Saturation binding, total and nonspecific",
    ["Bmax", "Kd", "NS", "Background"],
    lambda x, p: p["Bmax"] * x / (p["Kd"] + x) + p["NS"] * x + p["Background"],
    lambda x, y: (lambda g: {"Bmax": g["Vmax"], "Kd": g["Km"], "NS": 0.0, "Background": float(np.min(y)) * 0.1})(_mm_guess(x, y)),
    positive=["Kd"],
    equation="Y=Bmax*X/(Kd + X) + NS*X + Background",
))
_add(Model(
    "substrateInhibition", "Substrate inhibition",
    ["Vmax", "Km", "Ki"],
    lambda x, p: p["Vmax"] * x / (p["Km"] + x * (1 + x / p["Ki"])),
    lambda x, y: (lambda g: {"Vmax": g["Vmax"] * 1.5, "Km": g["Km"], "Ki": float(np.max(x)) * 2})(_mm_guess(x, y)),
    positive=["Km", "Ki"],
    equation="Y=Vmax*X/(Km + X*(1+X/Ki))",
))
_add(Model(
    "allosteric", "Sigmoidal enzyme kinetics (Hill)",
    ["Vmax", "Khalf", "h"],
    lambda x, p: p["Vmax"] * np.power(np.maximum(x, 0), p["h"]) / (np.power(p["Khalf"], p["h"]) + np.power(np.maximum(x, 0), p["h"])),
    lambda x, y: (lambda g: {"Vmax": g["Vmax"], "Khalf": g["Km"], "h": 1.5})(_mm_guess(x, y)),
    positive=["Khalf", "h"],
    equation="Y=Vmax*X^h/(Khalf^h + X^h)",
))
_add(Model(
    "decay2", "Double exponential decay",
    ["Y0", "Plateau", "PercentFast", "KFast", "KSlow"],
    lambda x, p: p["Plateau"] + (p["Y0"] - p["Plateau"]) * (p["PercentFast"] / 100 * np.exp(-p["KFast"] * x)
                                                            + (1 - p["PercentFast"] / 100) * np.exp(-p["KSlow"] * x)),
    lambda x, y: (lambda g: {"Y0": g["Y0"], "Plateau": g["Plateau"], "PercentFast": 50.0, "KFast": g["K"] * 3, "KSlow": g["K"] / 3})(_decay_guess(x, y)),
    positive=["KFast", "KSlow"],
    derived=[("Half Life (fast)", lambda p: LN2 / p["KFast"], "KFast", False), ("Half Life (slow)", lambda p: LN2 / p["KSlow"], "KSlow", False)],
    equation="Y=Plateau + (Y0-Plateau)*(PercentFast*.01*exp(-KFast*X) + (1-PercentFast*.01)*exp(-KSlow*X))",
))
_add(Model(
    "plateau", "Exponential plateau",
    ["Y0", "YM", "K"],
    lambda x, p: p["YM"] - (p["YM"] - p["Y0"]) * np.exp(-p["K"] * x),
    lambda x, y: (lambda g: {"Y0": g["Y0"], "YM": g["Plateau"], "K": g["K"]})(_decay_guess(x, y)),
    positive=["K"],
    derived=[("Half Life", lambda p: LN2 / p["K"], "K", False)],
    equation="Y=YM - (YM-Y0)*exp(-K*X)",
))
_add(Model(
    "logistic", "Logistic growth",
    ["Y0", "YM", "K"],
    lambda x, p: p["YM"] * p["Y0"] / ((p["YM"] - p["Y0"]) * np.exp(-p["K"] * x) + p["Y0"]),
    lambda x, y: {"Y0": max(float(y[np.argmin(x)]), 1e-9), "YM": float(np.max(y)) * 1.05, "K": 4.0 / max(1e-12, float(np.ptp(x)))},
    positive=["K"],
    equation="Y=YM*Y0/((YM-Y0)*exp(-K*X) + Y0)",
))
_add(Model(
    "boltzmann", "Boltzmann sigmoid",
    ["Bottom", "Top", "V50", "Slope"],
    lambda x, p: p["Bottom"] + (p["Top"] - p["Bottom"]) / (1 + np.exp(np.clip((p["V50"] - x) / p["Slope"], -700, 700))),
    lambda x, y: (lambda g: {"Bottom": g["Bottom"], "Top": g["Top"], "V50": g["x50"], "Slope": g["Hill"] * max(1e-12, float(np.ptp(x))) / 8})(_g_sigmoid(x, y)),
    equation="Y=Bottom + (Top-Bottom)/(1+exp((V50-X)/Slope))",
))
_add(Model(
    "lorentzian", "Lorentzian",
    ["Amplitude", "Center", "Width"],
    lambda x, p: p["Amplitude"] / (1 + ((x - p["Center"]) / p["Width"]) ** 2),
    lambda x, y: (lambda g: {"Amplitude": g["Amplitude"], "Center": g["Mean"], "Width": g["SD"]})(_gauss_guess(x, y)),
    positive=["Width"],
    equation="Y=Amplitude/(1+((X-Center)/Width)^2)",
))
_add(Model(
    "poly4", "Fourth order polynomial (quartic)",
    ["B0", "B1", "B2", "B3", "B4"],
    lambda x, p: p["B0"] + p["B1"] * x + p["B2"] * x * x + p["B3"] * x ** 3 + p["B4"] * x ** 4,
    lambda x, y: _poly_guess(x, y, 4),
    equation="Y=B0 + B1*X + B2*X^2 + B3*X^3 + B4*X^4",
))


# 0.22: the operational model of agonism (Black and Leff, 1983), transducer slope 1, X = log agonist.
# Em is the system maximum: fix it (Constrain tab) from a full agonist, or KA and tau cannot both be found.
def _op_f(x, p):
    a = _pow10(x)
    tau, ka = _pow10(p["LogTau"]), _pow10(p["LogKA"])
    return p["Basal"] + (p["Em"] - p["Basal"]) * tau * a / (ka + a * (1 + tau))


def _op_guess(x, y):
    g = _g_sigmoid(x, y)
    return {"Basal": g["Bottom"], "Em": g["Top"] * 1.25 if g["Top"] > 0 else g["Top"] + abs(g["Top"] - g["Bottom"]) * 0.25,
            "LogKA": g["x50"] + 0.6, "LogTau": 0.6}


_add(Model(
    "operational", "Operational model of agonism (log dose; fix Em)",
    ["Basal", "Em", "LogKA", "LogTau"],
    _op_f,
    _op_guess,
    derived=[("KA", lambda p: 10 ** p["LogKA"], "LogKA", True), ("Tau", lambda p: 10 ** p["LogTau"], "LogTau", True),
             ("LogEC50", lambda p: p["LogKA"] - math.log10(1 + 10 ** p["LogTau"]), None, None),
             ("Emax (observed)", lambda p: p["Basal"] + (p["Em"] - p["Basal"]) * 10 ** p["LogTau"] / (1 + 10 ** p["LogTau"]), None, None)],
    equation="Y=Basal + (Em-Basal)*Tau*10^X/(KA + 10^X*(1+Tau)); KA=10^LogKA; Tau=10^LogTau",
))


# ---------------------------------------------------------------------------


WEIGHTS = {
    "none": "No weighting",
    "y2": "Weighted by 1/Y² (relative)",
    "y": "Weighted by 1/Y (Poisson)",
    "x2": "Weighted by 1/X²",
    "x": "Weighted by 1/X",
}


def _weight_factor(kind, x, yfit):
    """Square root of the weight of each point (residuals are multiplied by it)."""
    if kind == "y2":
        return 1.0 / np.maximum(np.abs(yfit), 1e-300)
    if kind == "y":
        return 1.0 / np.sqrt(np.maximum(np.abs(yfit), 1e-300))
    if kind == "x2":
        return 1.0 / np.maximum(np.abs(x), 1e-300)
    if kind == "x":
        return 1.0 / np.sqrt(np.maximum(np.abs(x), 1e-300))
    return 1.0


def _limits(params, model):
    """Lower and upper limits typed for each parameter, merged with the model's 'must be positive'."""
    out = {}
    for n in model.params:
        lo, hi = -np.inf, np.inf
        if n in model.positive:
            lo = 0.0
        lim = (params.get("limits") or {}).get(n)
        if lim:
            a, b = (list(lim) + [None, None])[:2]
            if a is not None and a != "":
                lo = max(lo, float(a))
            if b is not None and b != "":
                hi = float(b)
        out[n] = (lo, hi)
    return out


class Fit:
    def __init__(self, model, s, fixed, weighting="none", limits=None):
        self.model, self.s = model, s
        self.fixed = {k: float(v) for k, v in fixed.items() if k in model.params and v is not None}
        self.free = [p for p in model.params if p not in self.fixed]
        self.sw = np.sqrt(s.w)
        self.weighting = weighting or "none"
        self.limits = limits or {}

    def full(self, vec, extra=None):
        p = dict(self.fixed)
        if extra:
            p.update(extra)
        names = [n for n in self.free if not extra or n not in extra]
        for n, v in zip(names, vec):
            p[n] = float(v)
        return p

    def resid(self, vec, extra=None):
        p = self.full(vec, extra)
        with np.errstate(all="ignore"):
            yf = self.model.f(self.s.x, p)
            r = (self.s.y - yf) * self.sw * _weight_factor(self.weighting, self.s.x, yf)
        return np.where(np.isfinite(r), r, 1e12)

    def bounds(self, names):
        lo = [self.limits.get(n, (0.0 if n in self.model.positive else -np.inf, np.inf))[0] for n in names]
        hi = [self.limits.get(n, (-np.inf, np.inf))[1] for n in names]
        return lo, hi

    def solve(self, start, extra=None, max_nfev=4000):
        names = [n for n in self.free if not extra or n not in extra]
        if not names:
            r = self.resid([], extra)
            return np.array([]), float(np.sum(r * r)) + self.s.within, None
        x0 = np.array([start[n] for n in names], dtype=float)
        lo, hi = self.bounds(names)
        lo_a, hi_a = np.array(lo, dtype=float), np.array(hi, dtype=float)
        x0 = np.where(lo_a == 0, np.maximum(x0, 1e-12), x0)
        # Start inside the limits.
        span = np.where(np.isfinite(hi_a - lo_a), hi_a - lo_a, 1.0)
        x0 = np.minimum(np.maximum(x0, lo_a + 1e-9 * span), hi_a - 1e-9 * span)
        res = optimize.least_squares(lambda v: self.resid(v, extra), x0, bounds=(lo, hi), method="trf", x_scale="jac",
                                     xtol=1e-12, ftol=1e-12, gtol=1e-12, max_nfev=max_nfev)
        ss = float(np.sum(res.fun ** 2)) + self.s.within
        return res.x, ss, res


def _fit_one(model, s, params):
    fixed = (params.get("fixed") or {})
    if len(s.x) < 1:
        raise ValueError(f'"{s.title}" has no points to fit.')
    F = Fit(model, s, fixed, params.get("weighting", "none"), _limits(params, model))
    N = s.N
    df = N - len(F.free)
    if df < 1:
        raise ValueError(f'"{s.title}" has too few points for {len(F.free)} parameters.')
    g = model.guess(s.x, s.y)
    init = params.get("initial") or {}
    g = {**g, **{k: float(v) for k, v in init.items() if k in model.params and v not in (None, "")}}
    starts = [dict(g)]
    # A few alternative starts make sigmoid fits robust.
    if "HillSlope" in g:
        starts.append({**g, "HillSlope": -g["HillSlope"]})
    best = None
    for st in starts:
        try:
            vec, ss, _ = F.solve(st)
        except Exception:
            continue
        if best is None or ss < best[1]:
            best = (vec, ss)
    if best is None:
        raise ValueError(f'The fit of "{s.title}" did not converge.')
    vec, ss = best
    p = F.full(vec)
    # The same sigmoid can be written with Bottom and Top swapped and the Hill slope negated.
    # Report it with Bottom below Top.
    if {"Bottom", "Top", "HillSlope"} <= set(F.free) and p["Bottom"] > p["Top"]:
        try:
            v2, ss2, _ = F.solve({**p, "Bottom": p["Top"], "Top": p["Bottom"], "HillSlope": -p["HillSlope"]})
            if ss2 <= ss * (1 + 1e-6) + 1e-12:
                vec, ss = v2, ss2
                p = F.full(vec)
        except Exception:
            pass
    # Jacobian and covariance (asymptotic)
    J = _jac(F, vec)
    cov = None
    try:
        JTJ = J.T @ J
        cov = np.linalg.inv(JTJ) * (ss / df)
        if not np.all(np.isfinite(cov)):
            cov = None
    except np.linalg.LinAlgError:
        cov = None
    se = {n: (math.sqrt(cov[i, i]) if cov is not None and cov[i, i] >= 0 else None) for i, n in enumerate(F.free)}
    wt = s.w
    if F.weighting != "none":
        with np.errstate(all="ignore"):
            wt = s.w * _weight_factor(F.weighting, s.x, model.f(s.x, p)) ** 2
    ybar = float(np.sum(wt * s.y) / np.sum(wt))
    sstot = float(np.sum(wt * (s.y - ybar) ** 2)) + s.within
    return {"F": F, "vec": vec, "p": p, "ss": ss, "df": df, "cov": cov, "se": se, "N": N,
            "r2": 1 - ss / sstot if sstot > 0 else None, "adjR2": 1 - (ss / df) / (sstot / (N - 1)) if sstot > 0 and N > 1 else None,
            "sy": math.sqrt(ss / df)}


def custom_model(equation, initial=None):
    from .equation import compile_equation, parse

    f, names = compile_equation(equation)
    src, _ = parse(equation)
    init = initial or {}

    def guess(x, y):
        return {n: float(init[n]) if init.get(n) not in (None, "") else 1.0 for n in names}

    return Model("custom", "User-defined equation", names, f, guess, equation="Y=" + src.replace("**", "^"))


def get_model(key, params, which="equation"):
    if key == "custom":
        return custom_model(params.get(which), params.get("initial"))
    if key == "logAgonistF" and params.get("ecF") not in (None, ""):
        return _ecf_model(params.get("ecF"))
    if key not in MODELS:
        raise ValueError(f"Unknown model: {key}")
    m = MODELS[key]
    ecs = _ec_list(params.get("ecList"))
    if ecs and key in ("logAgonist4", "logAgonist3", "logInhibitor4", "logInhibitor3"):
        name = "LogEC50" if "Agonist" in key else "LogIC50"
        lab = "EC" if "Agonist" in key else "IC"
        extra = []
        for F in ecs:
            # Agonists: F% of the way up from Bottom. Inhibitors: F% inhibition, so (100-F)% of the way up.
            shift = math.log10(F / (100 - F)) if "Agonist" in key else math.log10((100 - F) / F)
            if key.endswith("3"):
                hill = (lambda p: 1.0) if "Agonist" in key else (lambda p: -1.0)
            else:
                hill = (lambda p: p["HillSlope"])
            # Response F% of the way from Bottom to Top: log X = logEC50 + log10(F/(100-F))/HillSlope.
            extra.append((f"{lab}{F:g}", (lambda s_, h_: (lambda p: 10 ** (p[name] + s_ / h_(p)) if h_(p) else math.nan))(shift, hill), None, None))
        m = Model(m.key, m.label, m.params, m.f, m.guess, positive=m.positive, derived=list(m.derived) + extra, log_x=m.log_x, equation=m.equation)
    return m


def _ec_list(raw):
    if raw in (None, ""):
        return []
    out = []
    for v in str(raw).replace(";", ",").split(","):
        v = v.strip().lstrip("ECIec")
        if not v:
            continue
        F = float(v)
        if not 0 < F < 100:
            raise ValueError("Each EC value must be between 0 and 100 (for example 10, 20, 80, 90).")
        if F != 50:
            out.append(F)
    return out


class _GlobalFree:
    """Stand-in for Fit in the global (shared parameter) fit: the parameters this data set estimates."""

    def __init__(self, free):
        self.free = free


def _global_fit(model, ser, params, level):
    """Fit every data set at once, with the parameters in params['shared'] taking one value for all.
    Returns per-set fit dicts and asymptotic CIs (the usual layout of the results)."""
    fixed = {k: float(v) for k, v in (params.get("fixed") or {}).items() if k in model.params and v is not None}
    shared = [n for n in model.params if n in (params.get("shared") or []) and n not in fixed]
    local = [n for n in model.params if n not in fixed and n not in shared]
    weighting = params.get("weighting", "none")
    lims = _limits(params, model)
    K = len(ser)
    names = [("s", n, None) for n in shared] + [("l", n, i) for i in range(K) for n in local]
    guesses = []
    init = params.get("initial") or {}
    for s_ in ser:
        g = model.guess(s_.x, s_.y)
        guesses.append({**g, **{k: float(v) for k, v in init.items() if k in model.params and v not in (None, "")}})
    x0 = np.array([float(np.mean([g[n] for g in guesses])) if kind == "s" else guesses[i][n] for kind, n, i in names], dtype=float)
    lo = np.array([lims[n][0] for _, n, _ in names], dtype=float)
    hi = np.array([lims[n][1] for _, n, _ in names], dtype=float)
    span = np.where(np.isfinite(hi - lo), hi - lo, 1.0)
    x0 = np.minimum(np.maximum(np.where(lo == 0, np.maximum(x0, 1e-12), x0), lo + 1e-9 * span), hi - 1e-9 * span)

    def pset(vec, i):
        p = dict(fixed)
        for v, (kind, n, j) in zip(vec, names):
            if kind == "s" or j == i:
                p[n] = float(v)
        return p

    def resid(vec):
        out = []
        for i, s_ in enumerate(ser):
            with np.errstate(all="ignore"):
                yf = model.f(s_.x, pset(vec, i))
                r = (s_.y - yf) * np.sqrt(s_.w) * _weight_factor(weighting, s_.x, yf)
            out.append(np.where(np.isfinite(r), r, 1e12))
        return np.concatenate(out)

    best = None
    starts = [x0]
    hill = [k for k, (kind, n, _) in enumerate(names) if n == "HillSlope"]
    if hill:
        x1 = x0.copy()
        x1[hill] = -x1[hill]
        starts.append(x1)
    for st in starts:
        try:
            res = optimize.least_squares(resid, st, bounds=(lo, hi), method="trf", x_scale="jac", xtol=1e-12, ftol=1e-12, gtol=1e-12, max_nfev=8000)
        except Exception:
            continue
        if best is None or res.cost < best.cost:
            best = res
    if best is None:
        raise ValueError("The global fit did not converge.")
    # As in single fits, report sigmoids with Bottom below Top (the same curve can be written either way).
    idx = {(kind, n, j): k for k, (kind, n, j) in enumerate(names)}
    if {"Bottom", "Top", "HillSlope"} <= set(shared + local):
        def key(n, i):
            return ("s", n, None) if n in shared else ("l", n, i)
        if any(best.x[idx[key("Bottom", i)]] > best.x[idx[key("Top", i)]] for i in range(K)):
            x2 = best.x.copy()
            for i in range(K):
                b, t = idx[key("Bottom", i)], idx[key("Top", i)]
                x2[b], x2[t] = best.x[t], best.x[b]
                x2[idx[key("HillSlope", i)]] = -best.x[idx[key("HillSlope", i)]]
            try:
                r2 = optimize.least_squares(resid, np.minimum(np.maximum(x2, lo + 1e-9 * span), hi - 1e-9 * span), bounds=(lo, hi), method="trf", x_scale="jac", xtol=1e-12, ftol=1e-12, gtol=1e-12, max_nfev=8000)
                if r2.cost <= best.cost * (1 + 1e-6) + 1e-12:
                    best = r2
            except Exception:
                pass
    vec = best.x
    within = sum(s_.within for s_ in ser)
    ss_all = float(np.sum(best.fun ** 2)) + within
    N_all = sum(s_.N for s_ in ser)
    df_all = N_all - len(names)
    if df_all < 1:
        raise ValueError("Too few points for a global fit with these parameters.")
    # Jacobian of the stacked residuals -> covariance of every parameter.
    base = resid(vec)
    J = []
    for k in range(len(vec)):
        h = 1e-7 * max(1.0, abs(vec[k]))
        v2 = vec.copy()
        v2[k] += h
        J.append((resid(v2) - base) / h)
    J = -np.array(J).T
    try:
        cov = np.linalg.inv(J.T @ J) * (ss_all / df_all)
    except np.linalg.LinAlgError:
        cov = None
    tc = float(stats.t.ppf(0.5 + level / 2, df_all))
    fits, cis = [], []
    for i, s_ in enumerate(ser):
        p = pset(vec, i)
        se, ci = {}, {}
        for k, (kind, n, j) in enumerate(names):
            if kind == "s" or j == i:
                e = math.sqrt(cov[k, k]) if cov is not None and cov[k, k] >= 0 else None
                se[n] = e
                ci[n] = (p[n] - tc * e, p[n] + tc * e) if e is not None else (None, None)
        with np.errstate(all="ignore"):
            r = s_.y - model.f(s_.x, p)
        ss_i = float(np.sum(s_.w * r * r)) + s_.within
        ybar = float(np.sum(s_.w * s_.y) / s_.N)
        sstot = float(np.sum(s_.w * (s_.y - ybar) ** 2)) + s_.within
        fits.append({"F": _GlobalFree(shared + local), "vec": None, "p": p, "ss": ss_i, "df": df_all, "cov": None, "se": se, "N": s_.N,
                     "r2": 1 - ss_i / sstot if sstot > 0 else None, "adjR2": None, "sy": math.sqrt(ss_all / df_all), "global": True})
        cis.append(ci)
    return fits, cis, {"ss": ss_all, "df": df_all, "shared": shared, "N": N_all}


def _aicc(ss, n, k):
    """Corrected Akaike information criterion of a least-squares fit with k parameters (plus one for the scatter)."""
    k1 = k + 1
    if n - k1 - 1 <= 0 or ss <= 0:
        return None
    return n * math.log(ss / n) + 2 * k1 + 2 * k1 * (k1 + 1) / (n - k1 - 1)


def compare_fits(name1, f1, name2, f2):
    """Extra sum-of-squares F test (when the parameter counts differ) and AICc for two fits of one data set."""
    n = f1["N"]
    k1, k2 = len(f1["F"].free), len(f2["F"].free)
    out = {"ss": (f1["ss"], f2["ss"]), "df": (f1["df"], f2["df"]), "k": (k1, k2)}
    if k1 != k2:
        simple, complex_ = (f1, f2) if k1 < k2 else (f2, f1)
        dfn = simple["df"] - complex_["df"]
        if dfn > 0 and complex_["df"] > 0 and complex_["ss"] > 0:
            Fv = ((simple["ss"] - complex_["ss"]) / dfn) / (complex_["ss"] / complex_["df"])
            out["F"] = Fv
            out["dfn"], out["dfd"] = dfn, complex_["df"]
            out["p"] = float(stats.f.sf(Fv, dfn, complex_["df"])) if Fv > 0 else 1.0
            out["simple"] = name1 if k1 < k2 else name2
            out["complex"] = name2 if k1 < k2 else name1
    a1, a2 = _aicc(f1["ss"], n, k1), _aicc(f2["ss"], n, k2)
    if a1 is not None and a2 is not None:
        d = a2 - a1
        prob1 = 1 / (1 + math.exp(-0.5 * d)) if abs(d) < 700 else (1.0 if d > 0 else 0.0)
        out["aicc"] = (a1, a2)
        out["probability"] = (prob1, 1 - prob1)
        out["preferred"] = name1 if prob1 >= 0.5 else name2
    return out


def _jac(F, vec):
    eps = 1e-7
    base = F.resid(vec)
    cols = []
    for i in range(len(vec)):
        h = eps * max(1.0, abs(vec[i]))
        v2 = np.array(vec, dtype=float)
        v2[i] += h
        cols.append((F.resid(v2) - base) / h)
    return -np.array(cols).T if cols else np.zeros((len(base), 0))


def _profile_ci(fit, level):
    """Profile likelihood interval for each free parameter."""
    F, vec, ss, df = fit["F"], fit["vec"], fit["ss"], fit["df"]
    thresh = ss * (1 + float(stats.f.ppf(level, 1, df)) / df)
    out = {}
    import time
    # A time budget per parameter: a profile that wanders far (a parameter the data barely pin down)
    # gives up and reports the limit as unknown instead of stalling the analysis.
    t_all = time.monotonic() + 4.0
    for i, name in enumerate(F.free):
        t_end = min(t_all, time.monotonic() + 1.5)
        best = float(vec[i])
        se = fit["se"].get(name) or max(abs(best) * 0.1, 1e-6)
        others_start = {n: float(v) for n, v in zip(F.free, vec)}

        def ssmin(v, name=name, t_end=t_end):
            if name in F.model.positive and v <= 0:
                return math.inf
            if time.monotonic() > t_end:
                raise TimeoutError
            _, s2, _ = F.solve(others_start, extra={name: v}, max_nfev=400)
            return s2

        bounds = []
        positive = name in F.model.positive

        def g(v):
            s2 = ssmin(v)
            return (s2 if math.isfinite(s2) else thresh * 10) - thresh

        for direction in (-1, 1):
            last_ok = best
            step = se
            found = None
            for _ in range(45):
                v = best + direction * step
                if positive and v <= 0:
                    v = last_ok / 2
                    if v < 1e-12 * max(1.0, abs(best)):
                        break
                try:
                    s_v = ssmin(v)
                except TimeoutError:
                    break
                except Exception:
                    s_v = math.inf
                if s_v >= thresh:
                    found = v
                    break
                last_ok = v
                step *= 1.6
                if step > 1e6 * max(1.0, abs(best)):
                    break
            if found is None or time.monotonic() > t_end:
                bounds.append(None)
                continue
            try:
                a, b = sorted([last_ok, found])
                bounds.append(optimize.brentq(g, a, b, xtol=1e-12 * max(1.0, abs(best)), rtol=1e-10, maxiter=100))
            except Exception:
                bounds.append(None)
        out[name] = (bounds[0], bounds[1])
    return out


def _asym_ci(fit, level):
    tc = float(stats.t.ppf(0.5 + level / 2, fit["df"]))
    return {n: ((fit["p"][n] - tc * se, fit["p"][n] + tc * se) if se is not None else (None, None)) for n, se in fit["se"].items()}


def _derived_ci(model, fit, cis, level, method):
    out = {}
    for name, fn, base, inc in model.derived:
        if base and base in cis:
            lo, hi = cis[base]
            try:
                vals = [fn({**fit["p"], base: v}) if v is not None else None for v in (lo, hi)]
            except (ZeroDivisionError, ValueError, OverflowError):
                vals = [None, None]
            if inc is False:
                vals = vals[::-1]
            out[name] = tuple(vals)
        elif base is None and method == "asymptotic" and fit["cov"] is not None:
            # delta method for a combination of parameters
            F = fit["F"]
            grad = []
            base_v = fn(fit["p"])
            for n in F.free:
                h = 1e-6 * max(1.0, abs(fit["p"][n]))
                grad.append((fn({**fit["p"], n: fit["p"][n] + h}) - base_v) / h)
            grad = np.array(grad)
            var = float(grad @ fit["cov"] @ grad)
            tc = float(stats.t.ppf(0.5 + level / 2, fit["df"]))
            out[name] = (base_v - tc * math.sqrt(max(0, var)), base_v + tc * math.sqrt(max(0, var)))
    return out


def _lack_of_fit(s, fit):
    """Replicates test: compare scatter of replicates with scatter of the means around the curve."""
    groups = {}
    for x, y, w in zip(s.x, s.y, s.w):
        groups.setdefault(float(x), []).append((y, w))
    ss_pure = s.within
    df_pure = s.within_df
    for vals in groups.values():
        if len(vals) > 1:
            ys = np.array([v[0] for v in vals])
            ss_pure += float(np.sum((ys - ys.mean()) ** 2))
            df_pure += len(vals) - 1
    nx = len(groups)
    df_lof = nx - len(fit["F"].free)
    if df_pure < 1 or df_lof < 1:
        return None
    ss_lof = fit["ss"] - ss_pure
    Fv = (ss_lof / df_lof) / (ss_pure / df_pure) if ss_pure > 0 else math.inf
    p = float(stats.f.sf(Fv, df_lof, df_pure)) if math.isfinite(Fv) else 0.0
    return {"sdRep": math.sqrt(ss_pure / df_pure), "sdLof": math.sqrt(max(0, ss_lof) / df_lof), "F": Fv, "p": p}


def _curve_bands(model, fit, xs, level):
    """Confidence and prediction bands along the curve, by the delta method.

    The gradient of the curve with respect to the free parameters gives the standard error of the
    fitted Y at each X; the prediction band adds the scatter of a single point.
    """
    cov = fit.get("cov")
    F = fit.get("F")
    if cov is None or F is None or not len(xs):
        return None
    x = np.asarray(xs, float)
    p = fit["p"]
    try:
        base = model.f(x, p)
        grad = []
        for n in F.free:
            h = 1e-6 * max(1.0, abs(p[n]))
            with np.errstate(all="ignore"):
                grad.append((model.f(x, {**p, n: p[n] + h}) - base) / h)
        G = np.column_stack(grad)
        var = np.einsum("ij,jk,ik->i", G, np.asarray(cov, float), G)
    except Exception:
        return None
    if not np.all(np.isfinite(var)):
        return None
    tc = float(stats.t.ppf(0.5 + level / 2, max(fit["df"], 1)))
    se = np.sqrt(np.clip(var, 0, None))
    sy = fit.get("sy") or 0.0
    sp = np.sqrt(np.clip(var, 0, None) + sy ** 2)
    return {
        "lo": [float(v) for v in base - tc * se],
        "hi": [float(v) for v in base + tc * se],
        "plo": [float(v) for v in base - tc * sp],
        "phi": [float(v) for v in base + tc * sp],
    }


def _curve_points(model, p, s, n=240):
    x = s.x
    if len(x) == 0:
        return [], []
    lo, hi = float(np.min(x)), float(np.max(x))
    if hi == lo:
        hi = lo + 1
    xs = np.linspace(lo, hi, n)
    pos = x[x > 0]
    if len(pos) and lo >= 0 and float(np.max(pos)) / float(np.min(pos)) > 50:
        xs = np.unique(np.concatenate([xs, np.geomspace(float(np.min(pos)), hi, n)]))
    with np.errstate(all="ignore"):
        ys = model.f(xs, p)
    ok = np.isfinite(ys)
    return [float(v) for v in xs[ok]], [float(v) for v in ys[ok]]


def _interpolate(model, p, s, yv):
    """X where the curve equals yv, searched over the data range extended by half its width."""
    if len(s.x) == 0:
        return None
    lo, hi = float(np.min(s.x)), float(np.max(s.x))
    w = (hi - lo) or 1.0
    a, b = lo - 0.5 * w, hi + 0.5 * w
    if lo > 0 and model.key in ("agonist4", "mm", "binding1"):
        a = lo / 10
    grid = np.linspace(a, b, 2001)
    with np.errstate(all="ignore"):
        g = model.f(grid, p) - yv
    for i in range(len(grid) - 1):
        if np.isfinite(g[i]) and np.isfinite(g[i + 1]) and g[i] * g[i + 1] <= 0:
            if g[i] == 0:
                return float(grid[i])
            return float(optimize.brentq(lambda t: float(model.f(np.array([t]), p)[0]) - yv, grid[i], grid[i + 1]))
    return None



# ---------------------------------------------------------------------------
# 0.15: checks on a fit


def _subset(s, keep):
    """A copy of a Series with only the points where keep is True."""
    import copy
    t = copy.copy(s)
    t.x, t.y, t.w = s.x[keep], s.y[keep], s.w[keep]
    t.n_values = int(round(float(t.w.sum())))
    return t


def rout_fit(model, s, params, q):
    """ROUT (Motulsky and Brown 2006): a robust (Lorentzian) fit, then a false discovery rate test of each
    residual against the robust SD of the residuals (RSDR). Returns the indices of outliers."""
    fit = _fit_one(model, s, params)
    F = fit["F"]
    N, K = len(s.x), len(F.free)
    if N - K < 2:
        return []
    names = list(F.free)
    start = np.array([fit["p"][n] for n in names], dtype=float)
    lo, hi = F.bounds(names)
    r = F.resid(start)
    for _ in range(3):
        scale = float(np.percentile(np.abs(r), 68.27)) * N / (N - K)
        if scale <= 0:
            return []
        res = optimize.least_squares(F.resid, start, bounds=(lo, hi), loss="cauchy", f_scale=scale, x_scale="jac", max_nfev=2000)
        start = res.x
        r = F.resid(start)
    rsdr = float(np.percentile(np.abs(r), 68.27)) * N / (N - K)
    if rsdr <= 0:
        return []
    order = np.argsort(-np.abs(r))
    df = N - K
    cut = -1
    for rank, i in enumerate(order):
        pv = 2 * stats.t.sf(abs(r[i]) / rsdr, df)
        if pv < q * (N - rank) / N:
            cut = rank
    return sorted(int(order[i]) for i in range(cut + 1)) if cut >= 0 else []


def runs_test(x, resid):
    """Wald-Wolfowitz runs test of the signs of the residuals in X order (replicates averaged).
    P is the chance of this few runs or fewer if the curve follows the data."""
    xs = np.asarray(x, float)
    rs = np.asarray(resid, float)
    ux = np.unique(xs)
    m = np.array([rs[xs == u].mean() for u in ux])
    sg = m[m != 0] > 0
    n1, n2 = int(sg.sum()), int((~sg).sum())
    if n1 == 0 or n2 == 0:
        return {"runs": 1, "p": None, "n1": n1, "n2": n2}
    runs = 1 + int(np.sum(sg[1:] != sg[:-1]))
    C = math.comb
    tot = C(n1 + n2, n1)

    def pr(R):
        k = R // 2
        if R % 2 == 0:
            return 2 * C(n1 - 1, k - 1) * C(n2 - 1, k - 1) / tot
        return (C(n1 - 1, k - 1) * C(n2 - 1, k) + C(n1 - 1, k) * C(n2 - 1, k - 1)) / tot

    p = sum(pr(R) for R in range(2, runs + 1))
    return {"runs": runs, "p": min(1.0, p), "n1": n1, "n2": n2}


def residual_normality(resid):
    r = np.asarray(resid, float)
    out = {}
    if len(r) >= 3 and np.std(r) > 0:
        out["shapiro"] = float(stats.shapiro(r).pvalue)
    if len(r) >= 8 and np.std(r) > 0:
        out["dagostino"] = float(stats.normaltest(r).pvalue)
    return out


def interp_ci(model, fit, s, yv, xv, level):
    """CI of an X interpolated from Y, by the delta method on the fitted parameters."""
    cov = fit.get("cov")
    if cov is None or xv is None:
        return None
    F = fit["F"]
    grad = []
    for i, n in enumerate(F.free):
        h = 1e-6 * max(1.0, abs(fit["p"][n]))
        p2 = {**fit["p"], n: fit["p"][n] + h}
        x2 = _interpolate(model, p2, s, yv)
        if x2 is None:
            return None
        grad.append((x2 - xv) / h)
    g = np.array(grad)
    var = float(g @ cov @ g)
    if not np.isfinite(var) or var < 0:
        return None
    tc = float(stats.t.ppf(0.5 + level / 2, fit["df"]))
    return (xv - tc * math.sqrt(var), xv + tc * math.sqrt(var))


def run(data, params):
    key = params.get("model", "logAgonist4")
    model = get_model(key, params)
    level = float(params.get("ciLevel", 0.95))
    method = params.get("ciMethod", "profile")  # profile | asymptotic
    interpolate = bool(params.get("interpolate", True))
    ser = [Series(data, c) for c in data["columns"]]
    if not ser:
        raise ValueError("Choose at least one data set.")
    titles = [s.title for s in ser]
    removed = []  # per set: list of (x, y) taken out as outliers
    if params.get("outliers") == "remove":
        q = float(params.get("routQ", 1)) / 100
        for k, s_ in enumerate(ser):
            out = []
            try:
                out = rout_fit(model, s_, params, q) if np.all(s_.w == 1) else []
            except ValueError:
                out = []
            removed.append([(float(s_.x[i]), float(s_.y[i])) for i in out])
            if out:
                keep = np.ones(len(s_.x), bool)
                keep[out] = False
                ser[k] = _subset(s_, keep)
    else:
        removed = [[] for _ in ser]
    fits, cis, dcis, lofs, errors = [], [], [], [], []
    shared = [n for n in model.params if n in (params.get("shared") or []) and n not in {k for k, v in (params.get("fixed") or {}).items() if v is not None}]
    glob = None
    if shared and len(ser) > 1:
        fits, cis, glob = _global_fit(model, ser, params, level)
        method = "asymptotic"
        dcis = [_derived_ci(model, f, c, level, method) for f, c in zip(fits, cis)]
        lofs = [None] * len(ser)
    for s in ([] if glob else ser):
        try:
            fit = _fit_one(model, s, params)
        except ValueError as e:
            fits.append(None)
            cis.append({})
            dcis.append({})
            lofs.append(None)
            errors.append(str(e))
            continue
        ci = _profile_ci(fit, level) if method == "profile" else _asym_ci(fit, level)
        fits.append(fit)
        cis.append(ci)
        dcis.append(_derived_ci(model, fit, ci, level, method))
        lofs.append(_lack_of_fit(s, fit))
    if all(f is None for f in fits):
        raise ValueError(errors[0] if errors else "No data set could be fit.")

    fixed = params.get("fixed") or {}
    def cell_val(f, n):
        if f is None:
            return "Not fit"
        if n in fixed and fixed[n] is not None:
            return f"= {s4(float(fixed[n]))}"
        return num(f["p"][n])

    rows = [row("Best-fit values", section=True)]
    for n in model.params:
        rows.append({"label": n, "cells": [cell_val(f, n) for f in fits], "fmt": "sig4"})
    for name, fn, _, _ in model.derived:
        rows.append(row(name, *[num(fn(f["p"])) if f else None for f in fits], fmt="sig4"))
    rows.append(row(f"{level * 100:g}% CI ({'profile likelihood' if method == 'profile' else 'asymptotic'})", section=True))

    def ci_cell(c):
        if c is None:
            return None
        lo, hi = c
        if lo is None and hi is None:
            return "(Very wide)"
        return f"{'???' if lo is None else s4(lo)} to {'???' if hi is None else s4(hi)}"

    for n in model.params:
        if n in fixed and fixed[n] is not None:
            continue
        rows.append(row(n, *[ci_cell(c.get(n)) for c in cis], fmt="text"))
    for name, *_ in model.derived:
        if any(name in d for d in dcis):
            rows.append(row(name, *[ci_cell(d.get(name)) for d in dcis], fmt="text"))
    if method == "asymptotic":
        rows.append(row("Std. Error", section=True))
        for n in model.params:
            if n in fixed and fixed[n] is not None:
                continue
            rows.append(row(n, *[num(f["se"].get(n)) if f else None for f in fits], fmt="sig4"))
    rows += [
        row("Goodness of Fit", section=True),
        row("Degrees of Freedom", *[num(f["df"]) if f else None for f in fits], fmt="df"),
        row("R squared", *[num(f["r2"]) if f else None for f in fits], fmt="sig4"),
        row("Adjusted R squared", *[num(f["adjR2"]) if f else None for f in fits], fmt="sig4"),
        row("Sum of Squares", *[num(f["ss"]) if f else None for f in fits], fmt="sig4"),
        row("Sy.x", *[num(f["sy"]) if f else None for f in fits], fmt="sig4"),
    ]
    if any(l for l in lofs):
        rows += [
            row("Replicates test for lack of fit", section=True),
            row("SD replicates", *[num(l["sdRep"]) if l else None for l in lofs], fmt="sig4"),
            row("SD lack of fit", *[num(l["sdLof"]) if l else None for l in lofs], fmt="sig4"),
            row("Discrepancy (F)", *[num(l["F"]) if l else None for l in lofs], fmt="sig4"),
            row("P value", *[num(l["p"]) if l else None for l in lofs], fmt="p"),
            row("Evidence of inadequate model?", *[("Yes" if l["p"] < 0.05 else "No") if l else "" for l in lofs], fmt="text"),
        ]
    weighting = params.get("weighting", "none")
    if weighting != "none":
        rows.append(row("Weighting", *[WEIGHTS.get(weighting, weighting)] * len(ser), fmt="text"))
    if glob:
        rows += [
            row("Global (shared) fit", section=True),
            row("Shared parameters", *[", ".join(glob["shared"])] * len(ser), fmt="text"),
            row("Global sum of squares", *[num(glob["ss"])] * len(ser), fmt="sig4"),
            row("Global degrees of freedom", *[glob["df"]] * len(ser), fmt="df"),
        ]
    lims = params.get("limits") or {}
    def lim_text(n):
        if n in fixed and fixed[n] is not None:
            return f"{n} = {s4(float(fixed[n]))}"
        lo, hi = (list(lims.get(n) or []) + [None, None])[:2]
        lo = None if lo in (None, "") else float(lo)
        hi = None if hi in (None, "") else float(hi)
        if n in model.positive and (lo is None or lo < 0):
            lo = 0.0
        if lo is not None and hi is not None:
            return f"{s4(lo)} < {n} < {s4(hi)}"
        if lo is not None:
            return f"{n} > {s4(lo)}"
        if hi is not None:
            return f"{n} < {s4(hi)}"
        return None
    cons = [n for n in model.params if lim_text(n)]
    if cons:
        rows.append(row("Constraints", section=True))
        for n in cons:
            rows.append(row(n, *[lim_text(n) + (" (shared)" if n in shared and glob else "")] * len(ser), fmt="text"))
    if glob:
        for n in glob["shared"]:
            if n not in cons:
                rows.append(row(n, *["Shared by all data sets"] * len(ser), fmt="text"))
    if params.get("residualTests", True):
        rts, nts = [], []
        for s_, f in zip(ser, fits):
            if f is None:
                rts.append(None)
                nts.append({})
                continue
            with np.errstate(all="ignore"):
                rr = s_.y - model.f(s_.x, f["p"])
            rts.append(runs_test(s_.x, rr))
            nts.append(residual_normality(rr))
        rows += [
            row("Runs test", section=True),
            row("Points above curve", *[r_["n1"] if r_ else None for r_ in rts], fmt="int"),
            row("Points below curve", *[r_["n2"] if r_ else None for r_ in rts], fmt="int"),
            row("Number of runs", *[r_["runs"] if r_ else None for r_ in rts], fmt="int"),
            row("P value (runs test)", *[num(r_["p"]) if r_ else None for r_ in rts], fmt="p"),
            row("Deviation from model", *[("Significant" if r_["p"] is not None and r_["p"] < 0.05 else "Not significant") if r_ else "" for r_ in rts], fmt="text"),
            row("Normality of residuals", section=True),
            row("D'Agostino-Pearson P value", *[num(n_.get("dagostino")) if n_.get("dagostino") is not None else "N too small" for n_ in nts], fmt="p"),
            row("Shapiro-Wilk P value", *[num(n_.get("shapiro")) if n_.get("shapiro") is not None else "N too small" for n_ in nts], fmt="p"),
            row("Passed normality test (alpha = 0.05)?", *[("Yes" if min(n_.values()) >= 0.05 else "No") if n_ else "" for n_ in nts], fmt="text"),
        ]
    if params.get("outliers") == "remove":
        rows += [
            row("Outliers (ROUT)", section=True),
            row("Q (maximum desired FDR)", *[f"{float(params.get('routQ', 1)):g}%"] * len(ser), fmt="text"),
            row("Number of outliers removed", *[len(r_) for r_ in removed], fmt="int"),
        ]
    rows += [
        row("Number of points", section=True),
        row("# of X values", *[s.n_x_values for s in ser], fmt="int"),
        row("# Y values analyzed", *[s.n_values for s in ser], fmt="int"),
        row("Equation", section=True),
        row("Equation", *[model.equation] * len(ser), fmt="text"),
    ]
    tabs = [{"title": model.label.split(" -- ")[0], "columns": ["", *titles], "rows": rows}]
    values = {"model": key, "fits": [], "curves": []}
    for s, f, c, d, l in zip(ser, fits, cis, dcis, lofs):
        if f is None:
            values["fits"].append(None)
            values["curves"].append(None)
            continue
        derived = {name: fn(f["p"]) for name, fn, _, _ in model.derived}
        values["fits"].append({"params": f["p"], "derived": derived, "ci": {k: list(v) for k, v in {**c, **d}.items()},
                               "se": f["se"], "ss": f["ss"], "df": f["df"], "r2": f["r2"], "sy": f["sy"], "lackOfFit": l})
        xs, ys = _curve_points(model, f["p"], s)
        curve = {"kind": "points", "x": xs, "y": ys}
        bands = _curve_bands(model, f, xs, level)
        if bands:
            curve.update(bands)
        values["curves"].append(curve)
    if interpolate:
        irows, unknowns = [], []
        for s, f in zip(ser, fits):
            if f is None:
                continue
            for r, yv in s.unknown_y:
                xv = _interpolate(model, f["p"], s, yv)
                ci = interp_ci(model, f, s, yv, xv, level) if xv is not None and not f.get("global") else None
                ci_txt = f"{s4(ci[0])} to {s4(ci[1])}" if ci else ""
                irows.append(row_cells(f"{_row_label(data, r)} ({s.title})", [num(xv) if xv is not None else "Out of range", ci_txt, num(yv)], ["sig4", "text", "sig4"]))
                unknowns.append({"set": s.title, "row": r, "x": num(xv) if xv is not None else None, "y": yv,
                                 "lo": num(ci[0]) if ci else None, "hi": num(ci[1]) if ci else None})
        if irows:
            tabs.append({"title": "Interpolated X values",
                         "columns": ["", f"{data.get('xTitle') or 'X'} (interpolated)", f"{level * 100:g}% CI", "Y (entered)"], "rows": irows})
            values["interpolated"] = unknowns
    if params.get("residuals", True) and any(f for f in fits):
        res = []
        for s, f in zip(ser, fits):
            if f is None:
                continue
            with np.errstate(all="ignore"):
                res.append((s.title, s.x, s.y - model.f(s.x, f["p"])))
        tabs.append(residual_tab(data, res))
    if any(removed):
        orows = [row_cells(f"{t}", [num(x), num(y)], ["sig4", "sig4"]) for t, rm in zip(titles, removed) for x, y in rm]
        tabs.append({"title": "Outliers", "columns": ["Data set", "X", "Y"], "rows": orows})
        values["outliers"] = [{"set": t, "x": x, "y": y} for t, rm in zip(titles, removed) for x, y in rm]
    cmp_params = [n for n in (params.get("compareParams") or []) if n in model.params]
    if cmp_params and len(ser) > 1 and not glob:
        tabs.append(_compare_params_tab(model, ser, fits, params, level, cmp_params))
        which = params.get("comparePairs", "none")
        if which in ("first", "all"):
            pt = _compare_pairs_tab(model, ser, fits, params, level, cmp_params, which)
            if pt:
                tabs.append(pt)
    comp_key = params.get("compareWith")
    if comp_key and comp_key != "none":
        tabs.append(_compare_tab(model, get_model(comp_key, params, "compareEquation"), ser, fits, params))
    if any(e for e in errors):
        tabs[0]["rows"].append(row("Problems", section=True))
        for e in errors:
            tabs[0]["rows"].append(row("", e, *[""] * (len(ser) - 1), fmt="text"))
    return {"tabs": tabs, "values": values}


def _compare_params_tab(model, ser, fits, params, level, names):
    """Do the best-fit values of the chosen parameters (such as LogEC50) differ between data sets?
    The null fit shares them across every data set; the alternative fits each set on its own.
    Extra sum-of-squares F test and AICc (0.20)."""
    sets = [(s_, f) for s_, f in zip(ser, fits) if f is not None]
    if len(sets) < 2:
        return {"title": "Compare data sets", "columns": ["", ""], "rows": [row("Note", "At least two data sets must fit to compare them.", fmt="text")]}
    ser_ok = [s_ for s_, _ in sets]
    try:
        _, _, glob = _global_fit(model, ser_ok, {**params, "shared": names}, level)
    except ValueError as e:
        return {"title": "Compare data sets", "columns": ["", ""], "rows": [row("Note", f"The shared fit failed: {e}", fmt="text")]}
    ss1 = float(sum(f["ss"] for _, f in sets))
    df1 = int(sum(f["df"] for _, f in sets))
    ss0, df0 = float(glob["ss"]), int(glob["df"])
    N = int(sum(f["N"] for _, f in sets))
    k1 = N - df1
    k0 = N - df0
    rows = [row("Null hypothesis", f"{', '.join(names)} {'is' if len(names) == 1 else 'are'} the same for all data sets", fmt="text"),
            row("Alternative hypothesis", f"{', '.join(names)} {'differs' if len(names) == 1 else 'differ'} between data sets", fmt="text"),
            row("Extra sum-of-squares F test", section=True)]
    dfn = df0 - df1
    if dfn > 0 and df1 > 0 and ss1 > 0:
        Fv = ((ss0 - ss1) / dfn) / (ss1 / df1)
        pv = float(stats.f.sf(Fv, dfn, df1)) if Fv > 0 else 1.0
        rows += [row("F (DFn, DFd)", f"{s4(Fv)} ({dfn}, {df1})", fmt="text"), row("P value", num(pv), fmt="p"), row("P value summary", p_summary(pv), fmt="text"),
                 row("Conclusion (alpha = 0.05)", "Reject the null: the values differ" if pv < 0.05 else "Do not reject: one value fits all data sets", fmt="text")]
    else:
        pv = None
    rows += [row("Sum of squares, shared (null)", num(ss0), fmt="sig4"), row("Sum of squares, separate (alternative)", num(ss1), fmt="sig4"),
             row("Degrees of freedom, null / alternative", f"{df0} / {df1}", fmt="text")]
    a0, a1 = _aicc(ss0, N, k0), _aicc(ss1, N, k1)
    if a0 is not None and a1 is not None:
        d = a1 - a0
        p0 = 1 / (1 + math.exp(-0.5 * d)) if abs(d) < 700 else (1.0 if d > 0 else 0.0)
        rows += [row("Akaike's information criterion (AICc)", section=True), row("AICc, null / alternative", f"{s4(a0)} / {s4(a1)}", fmt="text"),
                 row("Probability the null is correct", num(100 * p0), fmt="pct"), row("Probability the alternative is correct", num(100 * (1 - p0)), fmt="pct")]
    rows.append(row("Best-fit values (each data set fit on its own)", section=True))
    for n in names:
        rows.append(row(n, ", ".join(f"{s_.title}: {s4(f['p'][n])}" for s_, f in sets), fmt="text"))
    if "LogEC50" in names or "LogIC50" in names:
        key = "LogEC50" if "LogEC50" in names else "LogIC50"
        base = sets[0][1]["p"][key]
        for s_, f in sets[1:]:
            rows.append(row(f"{key[3:]} ratio, {s_.title} / {sets[0][0].title}", num(10 ** (f["p"][key] - base)), fmt="sig4"))
    return {"title": "Compare data sets", "columns": ["", ""], "rows": rows}



def _pair_test(model, pair, params, level, names):
    """The extra sum-of-squares F test for one pair of data sets: is one value of the chosen
    parameters enough for both?"""
    ser2 = [s_ for s_, _ in pair]
    try:
        _, _, glob = _global_fit(model, ser2, {**params, "shared": names}, level)
    except ValueError:
        return None
    ss1 = float(sum(f["ss"] for _, f in pair))
    df1 = int(sum(f["df"] for _, f in pair))
    ss0, df0 = float(glob["ss"]), int(glob["df"])
    dfn = df0 - df1
    if dfn <= 0 or df1 <= 0 or ss1 <= 0:
        return None
    Fv = ((ss0 - ss1) / dfn) / (ss1 / df1)
    pv = float(stats.f.sf(Fv, dfn, df1)) if Fv > 0 else 1.0
    return {"F": Fv, "dfn": dfn, "dfd": df1, "p": pv}


def _compare_pairs_tab(model, ser, fits, params, level, names, mode):
    """Only the comparisons asked for: every pair, or each data set against the first.
    The P values are adjusted by Holm's method, because several tests are made."""
    sets = [(s_, f) for s_, f in zip(ser, fits) if f is not None]
    if len(sets) < 3:
        return None
    pairs = []
    if mode == "first":
        pairs = [(0, j) for j in range(1, len(sets))]
    else:
        pairs = [(i, j) for i in range(len(sets)) for j in range(i + 1, len(sets))]
    out = []
    for i, j in pairs:
        r = _pair_test(model, [sets[i], sets[j]], params, level, names)
        out.append((sets[i][0].title, sets[j][0].title, r))
    got = [(k, o[2]["p"]) for k, o in enumerate(out) if o[2] is not None]
    adj = {}
    order = sorted(got, key=lambda t: t[1])
    m = len(order)
    run = 0.0
    for rank, (k, pv) in enumerate(order):
        val = min(1.0, (m - rank) * pv)
        run = max(run, val)
        adj[k] = run
    rows = [row("Comparing", ", ".join(names), fmt="text"),
            row("Pairs", "Each data set against the first" if mode == "first" else "Every pair", fmt="text"),
            row_cells("", ["F (DFn, DFd)", "P value", "P value (Holm)", "Different?"], ["text"] * 4)]
    for k, (a, b, r) in enumerate(out):
        if r is None:
            rows.append(row_cells(f"{b} vs {a}", ["The shared fit failed", "", "", ""], ["text"] * 4))
            continue
        pa = adj.get(k)
        rows.append(row_cells(f"{b} vs {a}", [f"{s4(r['F'])} ({r['dfn']}, {r['dfd']})", num(r["p"]), num(pa), "Yes" if pa is not None and pa < 0.05 else "No"],
                              ["text", "p", "p", "text"]))
    return {"title": "Chosen comparisons", "columns": ["", "", "", "", ""], "rows": rows}


def _compare_tab(model1, model2, ser, fits1, params):
    """Which of two models fits each data set better: extra sum-of-squares F test and AICc."""
    name1 = model1.label.split(" -- ")[0]
    name2 = model2.label.split(" -- ")[0]
    if name1 == name2:
        name1, name2 = "Model 1", "Model 2"
    p2 = {**params, "fixed": {}, "limits": {}, "initial": params.get("compareInitial") or {}, "shared": []}
    cols = []
    for s_, f1 in zip(ser, fits1):
        if f1 is None or f1.get("global"):
            cols.append(None)
            continue
        try:
            f2 = _fit_one(model2, s_, p2)
        except ValueError:
            cols.append(None)
            continue
        cols.append(compare_fits(name1, f1, name2, f2))
    def cell(c, fn):
        return fn(c) if c else None
    rows = [
        row("Models", section=True),
        row("Model 1", *[name1] * len(ser), fmt="text"),
        row("Model 2", *[name2] * len(ser), fmt="text"),
        row("Sum of squares, model 1", *[cell(c, lambda c: num(c["ss"][0])) for c in cols], fmt="sig4"),
        row("Sum of squares, model 2", *[cell(c, lambda c: num(c["ss"][1])) for c in cols], fmt="sig4"),
        row("Parameters fit, model 1 / model 2", *[cell(c, lambda c: f'{c["k"][0]} / {c["k"][1]}') for c in cols], fmt="text"),
        row("Extra sum-of-squares F test", section=True),
        row("Null hypothesis", *[cell(c, lambda c: f'{c["simple"]} (the simpler model)' if "F" in c else "Needs models with different numbers of parameters") for c in cols], fmt="text"),
        row("F (DFn, DFd)", *[cell(c, lambda c: f'{s4(c["F"])} ({c["dfn"]:g}, {c["dfd"]:g})' if "F" in c else "") for c in cols], fmt="text"),
        row("P value", *[cell(c, lambda c: num(c.get("p"))) for c in cols], fmt="p"),
        row("Conclusion (alpha = 0.05)", *[cell(c, lambda c: (f'Reject the null: prefer {c["complex"]}' if c["p"] < 0.05 else f'Do not reject: prefer {c["simple"]}') if "p" in c else "") for c in cols], fmt="text"),
        row("Akaike's information criterion (AICc)", section=True),
        row("AICc, model 1", *[cell(c, lambda c: num(c["aicc"][0]) if "aicc" in c else None) for c in cols], fmt="sig4"),
        row("AICc, model 2", *[cell(c, lambda c: num(c["aicc"][1]) if "aicc" in c else None) for c in cols], fmt="sig4"),
        row("Difference (model 2 - model 1)", *[cell(c, lambda c: num(c["aicc"][1] - c["aicc"][0]) if "aicc" in c else None) for c in cols], fmt="sig4"),
        row("Probability model 1 is correct", *[cell(c, lambda c: num(100 * c["probability"][0]) if "probability" in c else None) for c in cols], fmt="pct"),
        row("Probability model 2 is correct", *[cell(c, lambda c: num(100 * c["probability"][1]) if "probability" in c else None) for c in cols], fmt="pct"),
        row("Preferred model", *[cell(c, lambda c: c.get("preferred", "")) for c in cols], fmt="text"),
    ]
    return {"title": "Compare models", "columns": ["", *[s_.title for s_ in ser]], "rows": rows}


def model_list():
    return [{"key": m.key, "label": m.label, "params": m.params, "equation": m.equation} for m in MODELS.values()]
