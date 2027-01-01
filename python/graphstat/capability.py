"""0.34: tolerance intervals and process capability.

A confidence interval says where the average sits. That is rarely what a laboratory or a production
line needs: the question is where the next results will fall, and whether they fit inside the limits
you were given.

  Tolerance interval   the range that holds a stated share of all future results, with a stated
                       confidence. Normal-based (Howe's factor) or distribution-free from the
                       order statistics.
  Capability           Cp, Cpk, Pp, Ppk and Cpm against your own specification limits, with the
                       short-term spread taken from within subgroups and the long-term spread from
                       everything at once.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"value": "Value", "group": "Subgroup"}
# Hartley's d2: the average range of n normal readings, in standard deviations.
D2 = {2: 1.128, 3: 1.693, 4: 2.059, 5: 2.326, 6: 2.534, 7: 2.704, 8: 2.847, 9: 2.970, 10: 3.078,
      11: 3.173, 12: 3.258, 13: 3.336, 14: 3.407, 15: 3.472, 16: 3.532, 17: 3.588, 18: 3.640, 19: 3.689, 20: 3.735}


def k_two_sided(n, cover, conf):
    """Howe's factor: the interval mean ± k·SD holds this share of results, with this confidence."""
    z = float(stats.norm.ppf(0.5 + cover / 2))
    chi = float(stats.chi2.ppf(1 - conf, n - 1))
    if chi <= 0:
        return float("nan")
    u = 1.0 + 1.0 / n
    return float(z * math.sqrt(u * (n - 1) / chi) * math.sqrt(1 + (n - 3 - chi) / (2 * (n + 1) ** 2)))


def k_one_sided(n, cover, conf):
    """The factor for a single limit, from the non-central t distribution."""
    z = float(stats.norm.ppf(cover))
    nc = z * math.sqrt(n)
    t = float(stats.nct.ppf(conf, n - 1, nc))
    return float(t / math.sqrt(n))


def rank_interval(x, cover, conf):
    """A distribution-free interval: how far in from each end you must come, and whether n allows it."""
    n = len(x)
    xs = np.sort(x)
    for r in range(1, n // 2 + 1):
        # The chance that the inner range holds at least `cover` of the distribution.
        k = n - 2 * r + 1
        p = float(stats.beta.sf(cover, k, n + 1 - k))
        if p >= conf:
            keep = r
            break
    else:
        return None
    return float(xs[keep - 1]), float(xs[n - keep]), keep


def within_sigma(values, groups):
    """The short-term spread: from the subgroup ranges, or from the moving range of single readings."""
    if groups:
        order = []
        seen = {}
        for v, g in zip(values, groups):
            seen.setdefault(g, []).append(v)
            if g not in order:
                order.append(g)
        ranges, sizes = [], []
        for g in order:
            vals = seen[g]
            if len(vals) >= 2:
                ranges.append(max(vals) - min(vals))
                sizes.append(len(vals))
        if ranges:
            size = int(round(float(np.mean(sizes))))
            d2 = D2.get(min(max(size, 2), 20), 3.735)
            return float(np.mean(ranges)) / d2, f"the average range of {len(ranges)} subgroups of about {size}"
    mr = np.abs(np.diff(np.asarray(values, float)))
    if len(mr) == 0:
        return float("nan"), "nothing to work from"
    return float(np.mean(mr)) / D2[2], "the average moving range between one reading and the next"


def run_capability(data, params):
    """Where future results will fall, and whether they fit the specification."""
    found, n_rows, _ = read_columns(data, params, ROLES, required=["value"])
    cover = float(params.get("coverage", 0.99))
    conf = float(params.get("confidence", 0.95))
    lsl = params.get("lower")
    usl = params.get("upper")
    target = params.get("target")
    lsl = float(lsl) if lsl not in (None, "") else None
    usl = float(usl) if usl not in (None, "") else None
    target = float(target) if target not in (None, "") else None
    if not (0.5 <= cover < 1) or not (0.5 <= conf < 1):
        raise ValueError("The share covered and the confidence must each lie between 0.5 and 1.")
    if lsl is not None and usl is not None and lsl >= usl:
        raise ValueError("The lower specification limit must be below the upper one.")

    values, groups = [], []
    for i in range(n_rows):
        v = num_at(found, "value", i)
        if v is None:
            continue
        values.append(float(v))
        groups.append(text_at(found, "group", i) if found.get("group") is not None else "")
    n = len(values)
    if n < 10:
        raise ValueError(f"This needs at least ten results; {n} were found. Thirty or more makes the limits worth quoting.")
    x = np.asarray(values, float)
    mean = float(np.mean(x))
    sd = float(np.std(x, ddof=1))
    groups = groups if any(groups) else None

    shapiro_p = float(stats.shapiro(x).pvalue) if 3 <= n <= 5000 else float("nan")
    k2 = k_two_sided(n, cover, conf)
    lo, hi = mean - k2 * sd, mean + k2 * sd
    k1 = k_one_sided(n, cover, conf)
    free = rank_interval(x, cover, conf)
    pct = f"{100 * cover:g}%"
    cpct = f"{100 * conf:g}%"

    t_rows = [
        row(f"The range holding {pct} of future results, {cpct} confident", section=True),
        row_cells("Normal-based", [num(lo), num(hi), num(k2)], ["sig4", "sig4", "sig4"]),
    ]
    if free:
        t_rows.append(row_cells("Distribution-free (from the order of the values)", [num(free[0]), num(free[1]), f"{free[2]} in from each end"], ["sig4", "sig4", "text"]))
    else:
        t_rows.append(row("Distribution-free", f"Not possible with {n} results: a {pct} interval at {cpct} confidence needs more.", fmt="text"))
    t_rows += [
        row_cells("One-sided: at least this share lies above", [num(mean - k1 * sd)], ["sig4"]),
        row_cells("One-sided: at least this share lies below", [num(mean + k1 * sd)], ["sig4"]),
        row("The sample", section=True),
        row("Results", n, fmt="int"),
        row("Average", num(mean), fmt="sig4"),
        row("SD", num(sd), fmt="sig4"),
        row("Smallest and largest", {"low": num(float(x.min())), "high": num(float(x.max()))}, fmt="ci"),
        row("Normal enough? (Shapiro-Wilk P)", num(shapiro_p), fmt="p"),
        row("Reading it", "A confidence interval says where the average sits; this says where the results themselves fall. "
                          "It is always the wider of the two, and it widens further when you ask for more confidence.", fmt="text"),
    ]
    if np.isfinite(shapiro_p) and shapiro_p < 0.05:
        t_rows.append(row("Watch out", "These results do not look normal, so the normal-based row above is the wrong tool. "
                                       "Use the distribution-free row, or work on the logarithm if the values are all positive and skewed.", fmt="text"))

    edges = np.histogram_bin_edges(x, bins="auto")
    counts, _ = np.histogram(x, bins=edges)
    centres = [float((edges[i] + edges[i + 1]) / 2) for i in range(len(counts))]
    width = float(edges[1] - edges[0]) if len(edges) > 1 else 1.0
    grid = np.linspace(float(min(x.min(), lo)), float(max(x.max(), hi)), 120)
    bell = [float(len(x) * width * stats.norm.pdf(v, mean, sd)) for v in grid]
    chart = {"kind": "histogram", "centers": centres, "width": width,
             "xLabel": str(found["value"]["name"]) if isinstance(found.get("value"), dict) and "name" in found["value"] else "Value",
             "yLabel": "How many", "sets": [{"title": "Results", "y": [int(c) for c in counts]}],
             "density": [{"title": "Normal fit", "x": [float(v) for v in grid], "y": bell}]}
    tabs = [{"title": "Where future results will fall", "columns": ["", "Lower", "Upper", "Factor"], "rows": t_rows, "chart": chart}]

    if lsl is None and usl is None:
        tabs.append({"title": "Capability", "columns": ["", "Note"], "rows": [
            row("No specification limits", "Type the limits your product or assay must keep in the settings, and this tab fills in with "
                                           "Cp, Cpk, Pp and Ppk.", fmt="text")]})
        return {"tabs": tabs, "values": {"n": n, "low": num(lo), "high": num(hi), "mean": num(mean), "sd": num(sd)}}

    sw, how = within_sigma(values, groups)
    overall = sd
    def indices(sigma):
        cp = (usl - lsl) / (6 * sigma) if (lsl is not None and usl is not None and sigma > 0) else float("nan")
        cpu = (usl - mean) / (3 * sigma) if (usl is not None and sigma > 0) else float("inf")
        cpl = (mean - lsl) / (3 * sigma) if (lsl is not None and sigma > 0) else float("inf")
        return cp, min(cpu, cpl), cpu, cpl

    cp, cpk, cpu, cpl = indices(sw)
    pp, ppk, _, _ = indices(overall)
    cpm = float("nan")
    if target is not None and lsl is not None and usl is not None:
        tau = math.sqrt(overall ** 2 + (mean - target) ** 2)
        cpm = (usl - lsl) / (6 * tau) if tau > 0 else float("nan")

    # A confidence interval for Cpk, from the usual large-sample standard error.
    if math.isfinite(cpk) and n > 2:
        se = math.sqrt(1 / (9 * n) + cpk ** 2 / (2 * (n - 1)))
        z = float(stats.norm.ppf(0.5 + conf / 2))
        cpk_lo, cpk_hi = cpk - z * se, cpk + z * se
    else:
        cpk_lo = cpk_hi = float("nan")

    out_low = float(np.mean(x < lsl)) if lsl is not None else 0.0
    out_high = float(np.mean(x > usl)) if usl is not None else 0.0
    exp_low = float(stats.norm.cdf(lsl, mean, overall)) if lsl is not None else 0.0
    exp_high = float(stats.norm.sf(usl, mean, overall)) if usl is not None else 0.0
    ppm = 1e6 * (exp_low + exp_high)

    verdict = ("Not capable: the spread alone is too wide for these limits." if math.isfinite(cp) and cp < 1
               else "Capable but off centre: the spread would fit, but the average is not in the middle." if math.isfinite(cpk) and cpk < 1
               else "Capable, if only just. One in a thousand or so will fall outside." if math.isfinite(cpk) and cpk < 1.33
               else "Comfortably capable." if math.isfinite(cpk) else "")

    c_rows = [
        row("Against your limits", section=True),
        row("Lower limit", num(lsl) if lsl is not None else "none", fmt="sig4" if lsl is not None else "text"),
        row("Upper limit", num(usl) if usl is not None else "none", fmt="sig4" if usl is not None else "text"),
        row("Target", num(target) if target is not None else "none", fmt="sig4" if target is not None else "text"),
        row("Short term, within subgroups", section=True),
        row_cells("Cp (would it fit at all)", [num(cp)], ["sig4"]),
        row_cells("Cpk (does it fit where it sits)", [num(cpk)], ["sig4"]),
        row(f"{cpct} confidence interval for Cpk", {"low": num(cpk_lo), "high": num(cpk_hi)}, fmt="ci"),
        row_cells("Room above", [num(cpu if math.isfinite(cpu) else float("nan"))], ["sig4"]),
        row_cells("Room below", [num(cpl if math.isfinite(cpl) else float("nan"))], ["sig4"]),
        row("Short-term spread (SD)", num(sw), fmt="sig4"),
        row("Taken from", how, fmt="text"),
        row("Long term, everything at once", section=True),
        row_cells("Pp", [num(pp)], ["sig4"]),
        row_cells("Ppk", [num(ppk)], ["sig4"]),
        row("Long-term spread (SD)", num(overall), fmt="sig4"),
    ]
    if math.isfinite(cpm):
        c_rows.append(row("Cpm (counts drift from the target as well)", num(cpm), fmt="sig4"))
    c_rows += [
        row("How much falls outside", section=True),
        row("Below the lower limit, seen", num(100 * out_low), fmt="pct"),
        row("Above the upper limit, seen", num(100 * out_high), fmt="pct"),
        row("Expected outside, per million", num(ppm), fmt="int"),
        row("Verdict", verdict, fmt="text"),
        row("Reading it", "Cp asks whether the spread could fit between the limits; Cpk also asks whether it sits in the right place. "
                          "1.33 is the usual bar, 1.0 means one result in about 370 falls outside. Pp and Ppk ask the same of the whole "
                          "run rather than of a steady moment, so a gap between Cpk and Ppk means the process moved while you watched.", fmt="text"),
    ]
    if math.isfinite(cpk) and math.isfinite(ppk) and cpk - ppk > 0.3:
        c_rows.append(row("Watch out", "Cpk is well above Ppk: inside a subgroup the process is steady, but it shifts between subgroups. "
                                       "Find the shift before trusting the short-term numbers.", fmt="text"))
    tabs.append({"title": "Capability", "columns": ["", "Value"], "rows": c_rows})
    return {"tabs": tabs, "values": {"n": n, "cp": num(cp), "cpk": num(cpk), "pp": num(pp), "ppk": num(ppk),
                                     "low": num(lo), "high": num(hi), "ppm": num(ppm)}}
