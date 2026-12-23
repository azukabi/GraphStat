"""0.30: directions, times of day and anything else measured round a circle.

An angle of 359 degrees and one of 1 degree are two degrees apart, not 358, so the ordinary mean
and SD are wrong for compass bearings, times of day, days of the year and phases. Everything here
works on the unit circle: the mean direction, how tightly the readings cluster, whether there is a
preferred direction at all, and whether two or more groups point the same way.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at


FULL = {"degrees": 360.0, "radians": 2 * math.pi, "hours": 24.0, "days": 365.25, "months": 12.0}


def _angles(found, n, unit):
    """Readings as radians, grouped."""
    full = FULL.get(unit, 360.0)
    groups = {}
    skipped = 0
    for i in range(n):
        v = num_at(found, "angle", i)
        if v is None:
            skipped += 1
            continue
        g = text_at(found, "group", i) or "All readings"
        groups.setdefault(g, []).append(float(v) % full / full * 2 * math.pi)
    if not groups:
        raise ValueError("The table needs a column of angles, bearings, times or days.")
    return {g: np.array(v) for g, v in groups.items()}, skipped


def _mean(a):
    """Mean direction and resultant length: the average of the points on the circle."""
    c, s = float(np.mean(np.cos(a))), float(np.mean(np.sin(a)))
    R = math.hypot(c, s)
    mu = math.atan2(s, c) % (2 * math.pi)
    return mu, R


def _kappa(R):
    """How tightly the readings cluster, on the von Mises scale."""
    if R < 0.53:
        return 2 * R + R ** 3 + 5 * R ** 5 / 6
    if R < 0.85:
        return -0.4 + 1.39 * R + 0.43 / max(1 - R, 1e-9)
    return 1 / max(R ** 3 - 4 * R ** 2 + 3 * R, 1e-9)


def _ci(a, mu, R, level=0.95):
    """An interval for the mean direction (Fisher 1993), from the spread of the readings."""
    n = len(a)
    if n < 3 or R <= 0:
        return (None, None)
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    c, s = np.cos(a), np.sin(a)
    Rb = R * n
    rho2 = float(np.mean(np.cos(2 * (a - mu))))
    sigma = math.sqrt((1 - rho2) / (2 * n * R * R)) if R > 0 else float("nan")
    if not np.isfinite(sigma) or z * sigma >= 1:
        return (None, None)
    half = math.asin(z * sigma)
    _ = (c, s, Rb)
    return ((mu - half) % (2 * math.pi), (mu + half) % (2 * math.pi))


def _rayleigh(R, n):
    """Is there any preferred direction, or are the readings spread evenly?"""
    Z = n * R * R
    p = math.exp(-Z) * (1 + (2 * Z - Z * Z) / (4 * n) - (24 * Z - 132 * Z ** 2 + 76 * Z ** 3 - 9 * Z ** 4) / (288 * n * n))
    return Z, float(min(1.0, max(0.0, p)))


def _v_test(a, mu0):
    """Is there a preferred direction, and is it the one expected?"""
    n = len(a)
    _mu, R = _mean(a)
    V = R * n * math.cos(_mean(a)[0] - mu0)
    u = V * math.sqrt(2 / n)
    p = float(1 - stats.norm.cdf(u))
    return u, p


def _watson_williams(groups):
    """Do two or more groups point the same way? (Each must be reasonably tightly clustered.)"""
    ks = list(groups)
    ns = [len(groups[g]) for g in ks]
    N = sum(ns)
    Rs = []
    for g in ks:
        a = groups[g]
        Rs.append(math.hypot(float(np.sum(np.cos(a))), float(np.sum(np.sin(a)))))
    all_a = np.concatenate([groups[g] for g in ks])
    Rt = math.hypot(float(np.sum(np.cos(all_a))), float(np.sum(np.sin(all_a))))
    sR = sum(Rs)
    rbar = sR / N
    k = _kappa(rbar)
    correction = 1 + 3 / (8 * k) if k > 0 else 1
    num_ = (N - len(ks)) * (sR - Rt)
    den = (N - sR) * (len(ks) - 1)
    F = correction * num_ / den if den > 0 else float("nan")
    # Rounding can make the pooled fit look a hair better than the separate ones; that means no difference.
    if np.isfinite(F) and F < 0:
        F = 0.0
    p = float(1 - stats.f.cdf(F, len(ks) - 1, N - len(ks))) if np.isfinite(F) else None
    return F, len(ks) - 1, N - len(ks), p, rbar


def _rose(a, bins):
    counts, edges = np.histogram(a, bins=bins, range=(0, 2 * math.pi))
    return [{"from": float(edges[i]), "to": float(edges[i + 1]), "count": int(counts[i])} for i in range(bins)]


def run_circular(data, params):
    found, n, _cols = read_columns(data, params, {"angle": "Angle", "group": "Group"}, ["angle"])
    unit = str(params.get("unit", "degrees"))
    full = FULL.get(unit, 360.0)
    level = float(params.get("ciLevel", 0.95))
    bins = max(4, min(int(params.get("bins", 16)), 72))
    groups, skipped = _angles(found, n, unit)

    out_unit = lambda r: (r % (2 * math.pi)) / (2 * math.pi) * full
    rows = []
    charts = []
    values_by_group = {}
    for g, a in groups.items():
        if len(a) < 3:
            continue
        mu, R = _mean(a)
        lo, hi = _ci(a, mu, R, level)
        Z, p = _rayleigh(R, len(a))
        sd = math.sqrt(-2 * math.log(R)) if R > 0 else float("inf")
        rows.append(row_cells(g, [num(out_unit(mu)),
                                  {"low": num(out_unit(lo)) if lo is not None else None, "high": num(out_unit(hi)) if hi is not None else None},
                                  num(R), num(sd / (2 * math.pi) * full), num(_kappa(R)), num(Z), p, len(a)],
                              ["sig4", "ci", "sig4", "sig4", "sig4", "sig4", "p", "int"]))
        values_by_group[g] = {"mean": num(out_unit(mu)), "R": num(R), "p": p, "n": len(a)}
        charts.append({"name": g, "mean": float(out_unit(mu)), "length": R, "bars": [
            {"from": b["from"] / (2 * math.pi) * full, "to": b["to"] / (2 * math.pi) * full, "count": b["count"]} for b in _rose(a, bins)
        ]})
    if not rows:
        raise ValueError("At least three readings are needed, and each group needs three of its own.")

    word = {"degrees": "degrees", "radians": "radians", "hours": "hours", "days": "days of the year", "months": "months"}.get(unit, unit)
    tabs = [{
        "title": "Which way they point",
        "columns": ["Group", f"Mean direction ({word})", f"{level * 100:g}% CI", "How tight (R)", f"Circular SD ({word})",
                    "Concentration (kappa)", "Rayleigh Z", "P value", "Readings"],
        "rows": rows,
        "chart": {"kind": "rose", "full": full, "unit": word, "series": charts},
    }]

    notes = [row("What the test asks", section=True),
             row("Rayleigh test", "Is there a preferred direction at all, or are the readings spread evenly round the circle?", fmt="text")]
    expected = params.get("expected")
    if expected not in (None, ""):
        mu0 = float(expected) % full / full * 2 * math.pi
        for g, a in groups.items():
            if len(a) < 3:
                continue
            u, p = _v_test(a, mu0)
            notes.append(row_cells(f"{g}: pointing towards {float(expected):g} {word}?", [num(u), p], ["sig4", "p"]))
        notes.append(row("V test", "Stronger than the Rayleigh test when a direction was expected beforehand.", fmt="text"))
    tabs.append({"title": "Is there a direction?", "columns": ["", "u", "P value"], "rows": notes})

    values = {"groups": len(values_by_group), "unit": unit, "by": values_by_group}
    first = next(iter(values_by_group.values()))
    values.update(mean=first["mean"], R=first["R"], p=first["p"])

    if len(values_by_group) >= 2:
        usable = {g: a for g, a in groups.items() if len(a) >= 3}
        F, df1, df2, p, rbar = _watson_williams(usable)
        comp = [
            row("Do the groups point the same way?", section=True),
            row_cells("Watson-Williams F", [num(F), df1, df2, p], ["sig4", "int", "int", "p"]),
            row("Mean R of the groups", num(rbar), fmt="sig4"),
            row("Note", "The test assumes each group is reasonably tightly clustered (R above about 0.45). Below that, read it with care.", fmt="text"),
        ]
        tabs.append({"title": "Comparing the groups", "columns": ["", "F", "DF1", "DF2", "P value"], "rows": comp})
        values.update(compareF=num(F), compareP=p)
    if skipped:
        tabs[0]["rows"].append(row("Rows skipped (blank)", skipped, fmt="int"))
    return {"tabs": tabs, "values": values}
