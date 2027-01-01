"""Descriptive statistics for each column."""
import math

import numpy as np
from scipy import stats

from ._util import clean, num, percentile, row


def describe(values, ci_level=0.95):
    x = clean(values)
    n = len(x)
    out = {"n": n}
    if n == 0:
        return out
    s = np.sort(x)
    mean = float(np.mean(x))
    out.update(
        min=float(s[0]),
        p25=percentile(s, 25),
        median=float(np.median(x)),
        p75=percentile(s, 75),
        max=float(s[-1]),
        range=float(s[-1] - s[0]),
        mean=mean,
        sum=float(np.sum(x)),
    )
    if n >= 2:
        sd = float(np.std(x, ddof=1))
        sem = sd / math.sqrt(n)
        tcrit = float(stats.t.ppf(0.5 + ci_level / 2, n - 1))
        out.update(
            sd=sd,
            sem=sem,
            ci_low=mean - tcrit * sem,
            ci_high=mean + tcrit * sem,
            cv=(sd / mean * 100.0) if mean != 0 else None,
        )
    if np.all(x > 0):
        logs = np.log(x)
        out["geomean"] = float(math.exp(np.mean(logs)))
        if n >= 2:
            out["geosd"] = float(math.exp(np.std(logs, ddof=1)))
    if n >= 3:
        out["skewness"] = num(stats.skew(x, bias=False))
    if n >= 4:
        out["kurtosis"] = num(stats.kurtosis(x, fisher=True, bias=False))
    return out


ROWS = [
    # key, label, format, option that turns it on
    ("n", "Number of values", "int", None),
    ("min", "Minimum", "sig4", "quartiles"),
    ("p25", "25% Percentile", "sig4", "quartiles"),
    ("median", "Median", "sig4", "quartiles"),
    ("p75", "75% Percentile", "sig4", "quartiles"),
    ("max", "Maximum", "sig4", "quartiles"),
    ("range", "Range", "sig4", "quartiles"),
    ("mean", "Mean", "sig4", None),
    ("sd", "Std. Deviation", "sig4", None),
    ("sem", "Std. Error of Mean", "sig4", None),
    ("ci_low", "Lower {ci}% CI of mean", "sig4", "ci"),
    ("ci_high", "Upper {ci}% CI of mean", "sig4", "ci"),
    ("cv", "Coefficient of variation", "pct", "cv"),
    ("geomean", "Geometric mean", "sig4", "advanced"),
    ("geosd", "Geometric SD factor", "sig4", "advanced"),
    ("skewness", "Skewness", "sig4", "advanced"),
    ("kurtosis", "Kurtosis", "sig4", "advanced"),
    ("sum", "Sum", "sig4", "sum"),
]


def run(data, params):
    ci_level = float(params.get("ciLevel", 0.95))
    opts = {
        "quartiles": params.get("quartiles", True),
        "ci": params.get("ci", True),
        "cv": params.get("cv", True),
        "advanced": params.get("advanced", True),
        "sum": params.get("sum", True),
    }
    cols = data["columns"]
    if not cols:
        raise ValueError("Choose at least one data set to describe.")
    described = [describe(c["values"], ci_level) for c in cols]
    ci_txt = f"{ci_level * 100:g}"
    rows = []
    for key, label, fmt, opt in ROWS:
        if opt and not opts[opt]:
            continue
        rows.append(row(label.replace("{ci}", ci_txt), *[num(d.get(key)) for d in described], fmt=fmt))
    return {
        "tabs": [
            {
                "title": "Descriptive statistics",
                "columns": [""] + [c["title"] for c in cols],
                "rows": rows,
            }
        ],
        "summary": described,
    }
