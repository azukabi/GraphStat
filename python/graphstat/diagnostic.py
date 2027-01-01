"""0.30: how good a diagnostic test is.

Sensitivity and specificity are what a test does to people whose answer is already known. What a
doctor wants is the other way round: this patient tested positive, how likely is the disease? That
depends on how common the disease is, so the predictive values are given at the prevalence of the
sample and at whatever prevalence the user names, with a curve across the whole range. Likelihood
ratios say the same thing without a prevalence. Two tests measured on the same patients are
compared where they disagree, which is the only part that carries information.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, row, row_cells
from .assays import read_columns, text_at


POSITIVE = {"yes", "y", "positive", "pos", "+", "1", "true", "disease", "present", "ill", "case", "abnormal", "detected"}
NEGATIVE = {"no", "n", "negative", "neg", "-", "0", "false", "healthy", "absent", "well", "control", "normal", "clear"}


def _is_positive(word, seen):
    w = (word or "").strip().lower()
    if w in POSITIVE:
        return True
    if w in NEGATIVE:
        return False
    # Anything else: the level that sorts first is taken as the negative one, once and for all.
    order = sorted(seen)
    return bool(order) and w == order[-1]


def _clopper(x, n, level=0.95):
    """An exact interval for a proportion, which a near-perfect test needs."""
    if n == 0:
        return (None, None)
    a = 1 - level
    lo = 0.0 if x == 0 else float(stats.beta.ppf(a / 2, x, n - x + 1))
    hi = 1.0 if x == n else float(stats.beta.ppf(1 - a / 2, x + 1, n - x))
    return (lo, hi)


def _ratio_ci(est, se_log, level=0.95):
    if est is None or not np.isfinite(est) or est <= 0 or not np.isfinite(se_log):
        return (None, None)
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    return (float(est * math.exp(-z * se_log)), float(est * math.exp(z * se_log)))


def _counts(found, n, test_key="test"):
    """True positives, false positives, false negatives, true negatives, and the rows skipped."""
    t_seen, d_seen = set(), set()
    for i in range(n):
        t = text_at(found, test_key, i).strip().lower()
        d = text_at(found, "truth", i).strip().lower()
        if t:
            t_seen.add(t)
        if d:
            d_seen.add(d)
    tp = fp = fn = tn = skipped = 0
    for i in range(n):
        t = text_at(found, test_key, i)
        d = text_at(found, "truth", i)
        if not t or not d:
            skipped += 1
            continue
        tpos = _is_positive(t, t_seen)
        dpos = _is_positive(d, d_seen)
        if tpos and dpos:
            tp += 1
        elif tpos and not dpos:
            fp += 1
        elif not tpos and dpos:
            fn += 1
        else:
            tn += 1
    return tp, fp, fn, tn, skipped


def _measures(tp, fp, fn, tn, level):
    sens = tp / (tp + fn) if tp + fn else None
    spec = tn / (tn + fp) if tn + fp else None
    out = {"sens": sens, "spec": spec}
    out["sensCi"] = _clopper(tp, tp + fn, level)
    out["specCi"] = _clopper(tn, tn + fp, level)
    out["accuracy"] = (tp + tn) / (tp + fp + fn + tn) if tp + fp + fn + tn else None
    out["accuracyCi"] = _clopper(tp + tn, tp + fp + fn + tn, level)
    out["youden"] = sens + spec - 1 if sens is not None and spec is not None else None
    if sens is not None and spec is not None and spec < 1 and sens > 0:
        lrp = sens / (1 - spec)
        se = math.sqrt((1 - sens) / max(tp, 1e-9) + spec / max(fp, 1e-9)) if fp else float("inf")
        out["lrPlus"], out["lrPlusCi"] = lrp, _ratio_ci(lrp, se, level)
    else:
        out["lrPlus"], out["lrPlusCi"] = None, (None, None)
    if sens is not None and spec is not None and spec > 0 and sens < 1:
        lrm = (1 - sens) / spec
        se = math.sqrt(sens / max(fn, 1e-9) + (1 - spec) / max(tn, 1e-9)) if fn else float("inf")
        out["lrMinus"], out["lrMinusCi"] = lrm, _ratio_ci(lrm, se, level)
    else:
        out["lrMinus"], out["lrMinusCi"] = None, (None, None)
    if tp and tn and fp and fn:
        dor = (tp * tn) / (fp * fn)
        se = math.sqrt(1 / tp + 1 / tn + 1 / fp + 1 / fn)
        out["dor"], out["dorCi"] = dor, _ratio_ci(dor, se, level)
    else:
        out["dor"], out["dorCi"] = None, (None, None)
    return out


def _predictive(sens, spec, prev):
    """What a positive and a negative result mean when the disease is this common."""
    if sens is None or spec is None or prev is None:
        return (None, None)
    pos = sens * prev + (1 - spec) * (1 - prev)
    neg = (1 - sens) * prev + spec * (1 - prev)
    ppv = sens * prev / pos if pos > 0 else None
    npv = spec * (1 - prev) / neg if neg > 0 else None
    return (ppv, npv)


def _n_for(p, half, level=0.95):
    """How many people with the disease (or without it) a given precision needs."""
    if p is None or half <= 0:
        return None
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    return int(math.ceil(z * z * p * (1 - p) / (half * half)))


def run_diagnostic(data, params):
    found, n, cols = read_columns(data, params, {"truth": "Disease", "test": "Test", "test2": "Second test"}, ["truth", "test"])
    level = float(params.get("ciLevel", 0.95))
    tp, fp, fn, tn, skipped = _counts(found, n)
    total = tp + fp + fn + tn
    if total < 4:
        raise ValueError("At least four patients with both the test result and the true answer are needed.")
    m = _measures(tp, fp, fn, tn, level)
    sample_prev = (tp + fn) / total
    prev = params.get("prevalence")
    # The setting is a percentage, so 1 means one patient in a hundred.
    prev = sample_prev if prev in (None, "") else max(0.0001, min(0.9999, float(prev) / 100))
    ppv_s, npv_s = _predictive(m["sens"], m["spec"], sample_prev)
    ppv_p, npv_p = _predictive(m["sens"], m["spec"], prev)

    pc = lambda v: num(v * 100) if v is not None and np.isfinite(v) else None
    pci = lambda t: {"low": pc(t[0]), "high": pc(t[1])}
    main = [
        row("What the test does", section=True),
        row_cells("Sensitivity (%)", [pc(m["sens"]), pci(m["sensCi"])], ["sig4", "ci"]),
        row_cells("Specificity (%)", [pc(m["spec"]), pci(m["specCi"])], ["sig4", "ci"]),
        row_cells("Correct overall (%)", [pc(m["accuracy"]), pci(m["accuracyCi"])], ["sig4", "ci"]),
        row("Youden's J (sensitivity + specificity − 1)", num(m["youden"]), fmt="sig4"),
        row("What a result is worth", section=True),
        row_cells("Likelihood ratio of a positive result", [num(m["lrPlus"]), {"low": num(m["lrPlusCi"][0]), "high": num(m["lrPlusCi"][1])}], ["sig4", "ci"]),
        row_cells("Likelihood ratio of a negative result", [num(m["lrMinus"]), {"low": num(m["lrMinusCi"][0]), "high": num(m["lrMinusCi"][1])}], ["sig4", "ci"]),
        row_cells("Diagnostic odds ratio", [num(m["dor"]), {"low": num(m["dorCi"][0]), "high": num(m["dorCi"][1])}], ["sig4", "ci"]),
        row("What a result means for this patient", section=True),
        row("How common the disease is here (%)", pc(sample_prev), fmt="sig4"),
        row("A positive result means disease (%)", pc(ppv_s), fmt="sig4"),
        row("A negative result means no disease (%)", pc(npv_s), fmt="sig4"),
        row("At a prevalence of (%)", pc(prev), fmt="sig4"),
        row("Positive predictive value there (%)", pc(ppv_p), fmt="sig4"),
        row("Negative predictive value there (%)", pc(npv_p), fmt="sig4"),
        row("The patients", section=True),
        row("With the disease", tp + fn, fmt="int"),
        row("Without it", fp + tn, fmt="int"),
        row("Rows skipped (something blank)", skipped, fmt="int"),
    ]

    table_tab = {
        "title": "The four counts",
        "columns": ["", "Disease", "No disease", "Total"],
        "rows": [
            row_cells("Test positive", [tp, fp, tp + fp], ["int", "int", "int"]),
            row_cells("Test negative", [fn, tn, fn + tn], ["int", "int", "int"]),
            row_cells("Total", [tp + fn, fp + tn, total], ["int", "int", "int"]),
        ],
    }

    # Predictive values across every prevalence, which is what makes a good test useless in screening.
    xs = [i / 100 for i in range(1, 100)]
    ppvs = [_predictive(m["sens"], m["spec"], x)[0] for x in xs]
    npvs = [_predictive(m["sens"], m["spec"], x)[1] for x in xs]
    prev_tab = {
        "title": "As the disease gets rarer",
        "columns": ["Prevalence (%)", "Positive means disease (%)", "Negative means no disease (%)"],
        "rows": [
            row_cells(f"{x * 100:g}", [pc(_predictive(m['sens'], m['spec'], x)[0]), pc(_predictive(m['sens'], m['spec'], x)[1])], ["sig3", "sig3"])
            for x in [0.001, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9]
        ],
        "chart": {
            "kind": "curves",
            "xLabel": "How common the disease is (%)",
            "yLabel": "Chance the result is right (%)",
            "yRange": [0, 100],
            "curves": [
                {"title": "A positive result means disease", "x": [x * 100 for x in xs], "y": [None if v is None else v * 100 for v in ppvs]},
                {"title": "A negative result means no disease", "x": [x * 100 for x in xs], "y": [None if v is None else v * 100 for v in npvs]},
            ],
        },
    }

    half = float(params.get("precision", 5)) / 100
    plan = [
        row("How many patients a study would need", section=True),
        row(f"To pin sensitivity down to ±{half * 100:g}%: patients with the disease", _n_for(m["sens"], half, level), fmt="int"),
        row(f"To pin specificity down to ±{half * 100:g}%: patients without it", _n_for(m["spec"], half, level), fmt="int"),
        row("Total at this prevalence", None if _n_for(m["sens"], half, level) is None else
            int(math.ceil(max(_n_for(m["sens"], half, level) / max(sample_prev, 1e-6),
                              _n_for(m["spec"], half, level) / max(1 - sample_prev, 1e-6)))), fmt="int"),
    ]
    tabs = [{"title": "How good the test is", "columns": ["", "", f"{level * 100:g}% CI"], "rows": main}, table_tab, prev_tab,
            {"title": "Planning the next study", "columns": ["", ""], "rows": plan}]

    values = {"sensitivity": num(m["sens"]), "specificity": num(m["spec"]), "ppv": num(ppv_s), "npv": num(npv_s),
              "lrPlus": num(m["lrPlus"]), "lrMinus": num(m["lrMinus"]), "dor": num(m["dor"]),
              "prevalence": num(sample_prev), "atPrevalence": num(prev), "ppvAt": num(ppv_p), "npvAt": num(npv_p),
              "tp": tp, "fp": fp, "fn": fn, "tn": tn}

    # A second test on the same patients: only the patients the two tests disagree about carry information.
    if found.get("test2") is not None:
        tp2, fp2, fn2, tn2, _ = _counts(found, n, "test2")
        m2 = _measures(tp2, fp2, fn2, tn2, level)
        t_seen = {text_at(found, "test", i).strip().lower() for i in range(n) if text_at(found, "test", i)}
        t2_seen = {text_at(found, "test2", i).strip().lower() for i in range(n) if text_at(found, "test2", i)}
        d_seen = {text_at(found, "truth", i).strip().lower() for i in range(n) if text_at(found, "truth", i)}
        pairs = {"sens": [0, 0], "spec": [0, 0]}  # [only test 1 right, only test 2 right]
        for i in range(n):
            t1, t2, d = text_at(found, "test", i), text_at(found, "test2", i), text_at(found, "truth", i)
            if not t1 or not t2 or not d:
                continue
            a1, a2, dd = _is_positive(t1, t_seen), _is_positive(t2, t2_seen), _is_positive(d, d_seen)
            right1, right2 = a1 == dd, a2 == dd
            if right1 == right2:
                continue
            key = "sens" if dd else "spec"
            pairs[key][0 if right1 else 1] += 1
        comp = [row("Where the two tests disagree", section=True)]
        for key, label in (("sens", "Among patients with the disease"), ("spec", "Among patients without it")):
            b, c = pairs[key]
            p_val = float(stats.binomtest(b, b + c, 0.5).pvalue) if b + c else None
            comp += [
                row(label, section=True),
                row("Only the first test was right", b, fmt="int"),
                row("Only the second test was right", c, fmt="int"),
                row("P value (exact McNemar)", p_val, fmt="p"),
            ]
        comp += [
            row("Side by side", section=True),
            row_cells("Sensitivity (%)", [pc(m["sens"]), pc(m2["sens"])], ["sig4", "sig4"]),
            row_cells("Specificity (%)", [pc(m["spec"]), pc(m2["spec"])], ["sig4", "sig4"]),
            row_cells("Correct overall (%)", [pc(m["accuracy"]), pc(m2["accuracy"])], ["sig4", "sig4"]),
        ]
        tabs.append({"title": "The second test", "columns": ["", "First test", "Second test"], "rows": comp})
        values.update(sensitivity2=num(m2["sens"]), specificity2=num(m2["spec"]))

    return {"tabs": tabs, "values": values}
