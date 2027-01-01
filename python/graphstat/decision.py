"""0.33: is the test worth using? Decision curve analysis.

A test can be accurate and still not worth doing, because acting on it costs something and missing a
case costs something else. The threshold probability at which you would act says how those two costs
compare: if you would treat anyone with a 1 in 5 chance, a false positive costs you a quarter of what
a missed case does. Net benefit puts true positives and false positives on that single scale:

    net benefit = (true positives - false positives * pt / (1 - pt)) / n

and the strategy with the highest net benefit at your threshold is the one to use. The two strategies
to beat are treating everybody and treating nobody.
"""
import math

import numpy as np

from ._util import num, row, row_cells
from .assays import read_columns, num_at, text_at


ROLES = {"truth": "Actual", "model": "Predicted", "model2": "Predicted 2", "test": "Test"}
POSITIVE_WORDS = {"yes", "1", "true", "positive", "disease", "case", "event", "y"}


def _positive(v, want):
    s = str(v).strip().lower()
    if want:
        return s == str(want).strip().lower()
    return s in POSITIVE_WORDS


def _net_benefit(y, p, pt):
    """Net benefit of acting whenever the predicted chance reaches pt."""
    n = len(y)
    act = p >= pt
    tp = float(np.sum(act & (y == 1)))
    fp = float(np.sum(act & (y == 0)))
    w = pt / (1.0 - pt) if pt < 1 else float("inf")
    return (tp - fp * w) / n


def _nb_all(y, pt):
    prev = float(np.mean(y))
    return prev - (1.0 - prev) * (pt / (1.0 - pt))


def run_dca(data, params):
    """Decision curve analysis: net benefit against the threshold you would act at."""
    found, n_rows, _ = read_columns(data, params, ROLES, required=["truth", "model"])
    want = params.get("positive")
    lo = float(params.get("lowThreshold", 0.01))
    hi = float(params.get("highThreshold", 0.5))
    at = float(params.get("threshold", 0.2))
    harm = float(params.get("harm", 0.0))
    if not (0 < lo < hi < 1):
        raise ValueError("The range of thresholds must lie between 0 and 1, with the lower one first.")
    if not (0 < at < 1):
        raise ValueError("The threshold you care about must lie between 0 and 1, for example 0.2 for one in five.")

    names, preds, ys = [], [], []
    keep = []
    for i in range(n_rows):
        t = text_at(found, "truth", i)
        tv = num_at(found, "truth", i)
        if not t and tv is None:
            continue
        y = 1 if (_positive(t, want) if t else (tv or 0) > 0) else 0
        vals = []
        ok = True
        for key in ("model", "model2", "test"):
            if found.get(key) is None:
                continue
            v = num_at(found, key, i)
            if v is None:
                ok = False
                break
            vals.append(float(v))
        if not ok:
            continue
        keep.append((y, vals))
    if len(keep) < 20:
        raise ValueError("This needs at least twenty rows with both an actual outcome and a predicted chance.")
    y = np.array([k[0] for k in keep], int)
    if y.sum() == 0 or y.sum() == len(y):
        raise ValueError("The actual outcome must have both kinds of row: some who had the event and some who did not.")
    cols = list(zip(*[k[1] for k in keep]))
    for key, vals in zip([k for k in ("model", "model2", "test") if found.get(k) is not None], cols):
        arr = np.array(vals, float)
        if arr.max() > 1.0 + 1e-9:
            arr = arr / 100.0 if arr.max() <= 100.0 + 1e-9 else arr
        if arr.min() < -1e-9 or arr.max() > 1.0 + 1e-9:
            raise ValueError(f"The column used as '{ROLES[key]}' must hold predicted chances between 0 and 1 (or percentages).")
        names.append(found[key]["title"] if isinstance(found[key], dict) and "title" in found[key] else ROLES[key])
        preds.append(arr)
    n = len(y)
    prev = float(np.mean(y))

    grid = np.linspace(lo, hi, 60)
    curves = [{"title": "Treat everybody", "x": [float(v) for v in grid], "y": [float(_nb_all(y, pt)) for pt in grid]},
              {"title": "Treat nobody", "x": [float(v) for v in grid], "y": [0.0 for _ in grid]}]
    nbs = []
    for nm, p in zip(names, preds):
        vals = [float(_net_benefit(y, p, pt) - harm) for pt in grid]
        nbs.append(vals)
        curves.insert(0, {"title": nm, "x": [float(v) for v in grid], "y": vals})

    # What happens at the threshold the person actually cares about.
    w = at / (1.0 - at)
    rows = [row("How many rows", n, fmt="int"),
            row("How many had the event", int(y.sum()), fmt="int"),
            row("How often the event happened", num(100 * prev), fmt="pct"),
            row(f"At a threshold of {at:g} ({_one_in(at)})", section=True)]
    best_name, best_nb = "Treat nobody", 0.0
    nb_all = _nb_all(y, at)
    if nb_all > best_nb:
        best_name, best_nb = "Treat everybody", nb_all
    per = []
    for nm, p in zip(names, preds):
        nb = _net_benefit(y, p, at) - harm
        if nb > best_nb:
            best_name, best_nb = nm, nb
        gain_vs_all = nb - nb_all
        reduce_per_100 = 100.0 * gain_vs_all / w if w > 0 else float("nan")
        per.append((nm, nb, gain_vs_all, reduce_per_100))
        rows.append(row_cells(nm, [num(nb), num(gain_vs_all)], ["sig4", "sig4"]))
    rows += [
        row_cells("Treat everybody", [num(nb_all), num(0.0)], ["sig4", "sig4"]),
        row_cells("Treat nobody", [num(0.0), num(-nb_all)], ["sig4", "sig4"]),
        row("What it means", section=True),
        row("Best strategy here", best_name, fmt="text"),
    ]
    for nm, nb, gain_all, red in per:
        if nb <= 0:
            rows.append(row(f"{nm}", "Worse than treating nobody at this threshold, so it is not worth acting on here.", fmt="text"))
        elif nb < nb_all:
            rows.append(row(f"{nm}", "Worse than simply treating everybody at this threshold.", fmt="text"))
        else:
            rows.append(row(f"{nm}", f"Using it is worth as much as finding {100 * nb:.1f} more true cases in every 100 people with no extra false positives, "
                                     f"and {red:.1f} fewer people in every 100 treated for nothing than treating everybody.", fmt="text"))

    # How firm is the lead over treating everybody? Resample the rows.
    if params.get("bootstrap", True) and len(names) >= 1:
        rng = np.random.default_rng(int(params.get("seed", 7)))
        reps = int(params.get("reps", 400))
        rows.append(row("How firm is the lead over treating everybody?", section=True))
        for nm, p in zip(names, preds):
            diffs = np.empty(reps)
            for b in range(reps):
                idx = rng.integers(0, n, n)
                yb, pb = y[idx], p[idx]
                if yb.sum() == 0 or yb.sum() == len(yb):
                    diffs[b] = np.nan
                    continue
                diffs[b] = _net_benefit(yb, pb, at) - harm - _nb_all(yb, at)
            d = diffs[np.isfinite(diffs)]
            if len(d) > 20:
                loq, hiq = (float(np.percentile(d, 2.5)), float(np.percentile(d, 97.5)))
                share = float(np.mean(d > 0))
                rows.append(row_cells(nm, [{"low": num(loq), "high": num(hiq)}, num(100 * share)], ["ci", "pct"]))
        rows.append(row("Reading it", "The interval is for the gain in net benefit over treating everybody; the last column is how often the resampled data kept that gain.", fmt="text"))

    tabs = [{"title": "Net benefit", "columns": ["Strategy", "Net benefit", "Gain over treating everybody"], "rows": rows,
             "chart": {"kind": "curves", "xLabel": "Threshold probability (the chance at which you would act)",
                       "yLabel": "Net benefit", "xRange": [float(lo), float(hi)],
                       "yRange": [float(min(-0.02, min(min(v) for v in nbs) if nbs else -0.02)), None],
                       "curves": curves}}]

    # Where does each strategy win?
    win_rows = []
    for nm, vals in zip(names, nbs):
        best_lo, best_hi = None, None
        for pt, v in zip(grid, vals):
            if v >= max(0.0, _nb_all(y, pt)) - 1e-12:
                if best_lo is None:
                    best_lo = float(pt)
                best_hi = float(pt)
        if best_lo is None:
            win_rows.append(row(nm, "Never ahead of both simple strategies in this range of thresholds.", fmt="text"))
        else:
            win_rows.append(row_cells(nm, [num(best_lo), num(best_hi), f"{_one_in(best_lo)} to {_one_in(best_hi)}"], ["sig4", "sig4", "text"]))
    win_rows += [
        row("The two simple strategies", section=True),
        row("Treating everybody is ahead of treating nobody below", num(float(prev)), fmt="sig4"),
        row("In words", f"If you would act on a chance below {100 * prev:.1f}%, treating everybody already beats treating nobody, "
                        f"because that is how often the event happened here.", fmt="text"),
    ]
    tabs.append({"title": "Where each one wins", "columns": ["Strategy", "From threshold", "To threshold", "In plain words"], "rows": win_rows})

    # Interventions avoided, the other way of reading the same curve.
    av_rows = []
    for nm, p in zip(names, preds):
        cells = []
        for pt in (0.05, 0.1, 0.2, 0.3, 0.5):
            if lo - 1e-9 <= pt <= hi + 1e-9:
                ww = pt / (1 - pt)
                red = 100.0 * (_net_benefit(y, p, pt) - harm - _nb_all(y, pt)) / ww
                cells.append(num(red))
            else:
                cells.append(None)
        av_rows.append(row_cells(nm, cells, ["sig4"] * 5))
    av_rows.append(row("Reading it", "Out of every 100 people, this many fewer are treated for nothing than if everybody were treated, "
                                     "while just as many real cases are still treated. A negative number means the opposite.", fmt="text"))
    tabs.append({"title": "People spared, per 100", "columns": ["Strategy", "At 0.05", "At 0.1", "At 0.2", "At 0.3", "At 0.5"], "rows": av_rows})

    return {"tabs": tabs, "values": {"best": best_name, "threshold": at, "prevalence": num(prev),
                                     "netBenefit": num(per[0][1]) if per else None, "n": n}}


def _one_in(pt):
    if pt <= 0:
        return "never"
    k = 1.0 / pt
    return f"about 1 in {k:.0f}" if abs(k - round(k)) < 0.2 else f"about {100 * pt:.0f} in 100"
