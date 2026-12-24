"""0.32: events that happen more than once, and illnesses that move through states.

Ordinary survival analysis stops at the first event. Two common studies do not:

  Repeated events   the same person can be admitted, exacerbate or relapse again and again. The
                    mean cumulative function counts how many events an average person has had by
                    each time, and the Andersen-Gill model compares rates between groups with a
                    standard error that allows for one person's events being alike (clustered).
  Several states    well, ill, recovered, dead. Aalen-Johansen follows where people are over time
                    and how long they spend in each state, with every transition counted.
"""
import math

import numpy as np
from scipy import stats

from ._util import num, p_summary, row, row_cells
from .assays import read_columns, num_at, text_at
from .survextra import _newton_tv, _tv_nll


REC_ROLES = {"subject": "Subject", "start": "Start", "stop": "Time", "event": "Event", "group": "Group"}
MS_ROLES = {"subject": "Subject", "time": "Time", "fromState": "From", "toState": "To"}
END_WORDS = {"", "end", "censored", "censor", "last seen", "lost", "none", "-"}


def _rec_rows(data, params):
    found, n, _ = read_columns(data, params, REC_ROLES, required=["subject", "stop"])
    rows = []
    for i in range(n):
        subj = text_at(found, "subject", i)
        stop = num_at(found, "stop", i)
        if not subj or stop is None:
            continue
        start = num_at(found, "start", i)
        ev = num_at(found, "event", i)
        rows.append({"id": subj, "start": 0.0 if start is None else float(start), "stop": float(stop),
                     "event": 1 if (ev is None or ev != 0) else 0, "g": text_at(found, "group", i) or "All"})
    if len(rows) < 4:
        raise ValueError("Repeated events need at least four rows: one per event, plus a last row per person with the event column set to 0 for the end of follow-up.")
    # Rows given as plain event times (no start column) become periods: each row starts where the
    # person's previous row stopped.
    if found.get("start") is None:
        by = {}
        for r in sorted(rows, key=lambda r: (r["id"], r["stop"])):
            prev = by.get(r["id"], 0.0)
            r["start"] = prev
            by[r["id"]] = r["stop"]
    bad = [r for r in rows if r["stop"] <= r["start"]]
    for r in bad:
        rows.remove(r)
    if not rows:
        raise ValueError("Every row ends at or before it starts; check the time column.")
    return rows, len(bad)


def _mcf(rows, ids):
    """Mean cumulative function (Nelson-Aalen for counts) with the robust variance of Lawless and Nadeau."""
    times = sorted({r["stop"] for r in rows if r["event"] == 1})
    ev_at = {}
    for r in rows:
        if r["event"] == 1:
            ev_at.setdefault(r["stop"], {})
            ev_at[r["stop"]][r["id"]] = ev_at[r["stop"]].get(r["id"], 0) + 1
    out = []
    mcf = 0.0
    per_subject = {i: 0.0 for i in ids}
    for t in times:
        risk_ids = {r["id"] for r in rows if r["start"] < t <= r["stop"]}
        n_at = len(risk_ids)
        if n_at == 0:
            continue
        here = ev_at.get(t, {})
        d = sum(here.values())
        dm = d / n_at
        mcf += dm
        for i in risk_ids:
            per_subject[i] += (here.get(i, 0) - dm) / n_at
        var = sum(v * v for v in per_subject.values())
        out.append({"t": float(t), "mcf": float(mcf), "se": float(math.sqrt(max(0.0, var))), "at": int(n_at), "events": int(d)})
    return out


def _mcf_at(curve, t):
    best = None
    for p in curve:
        if p["t"] <= t:
            best = p
    return best


def run_recurrent(data, params):
    """Events that happen more than once per person: the mean cumulative function, and the
    Andersen-Gill rate ratio with a standard error clustered by person."""
    rows, dropped = _rec_rows(data, params)
    level = float(params.get("ciLevel", 0.95))
    z = float(stats.norm.ppf(1 - (1 - level) / 2))
    ids = sorted({r["id"] for r in rows})
    groups = sorted({r["g"] for r in rows})
    whole = _mcf(rows, ids)
    end = max(r["stop"] for r in rows)
    last = _mcf_at(whole, end) or {"mcf": 0.0, "se": 0.0}

    n_ev = sum(r["event"] for r in rows)
    ptime = sum(r["stop"] - r["start"] for r in rows)
    summary = [
        row("People", len(ids), fmt="int"),
        row("Events in all", int(n_ev), fmt="int"),
        row("Time at risk in all", num(ptime), fmt="sig4"),
        row("Events per person", num(n_ev / len(ids)), fmt="sig4"),
        row("Rate (events per unit of time)", num(n_ev / ptime) if ptime > 0 else None, fmt="sig4"),
        row(f"Expected events by time {end:g} (mean cumulative function)", num(last["mcf"]), fmt="sig4"),
        row(f"{level * 100:g}% confidence interval", {"low": num(last["mcf"] - z * last["se"]), "high": num(last["mcf"] + z * last["se"])}, fmt="ci"),
        row("Most events in one person", int(max(sum(r["event"] for r in rows if r["id"] == i) for i in ids)), fmt="int"),
    ]
    if dropped:
        summary.append(row("Rows ignored", f"{dropped} row(s) ended at or before they started.", fmt="text"))
    tabs = [{"title": "Repeated events", "columns": ["", ""], "rows": summary}]

    curves = []
    per_group = {}
    for g in groups:
        gr = [r for r in rows if r["g"] == g]
        gids = sorted({r["id"] for r in gr})
        cv = _mcf(gr, gids)
        per_group[g] = (cv, gids)
        if cv:
            curves.append({"title": g, "x": [0.0] + [p["t"] for p in cv], "y": [0.0] + [p["mcf"] for p in cv]})
    tabs.append({
        "title": "Expected number of events",
        "columns": ["Time", "Events so far", "Std. Error", "People still followed", "New events"],
        "rows": [row_cells(f"{p['t']:g}", [num(p["mcf"]), num(p["se"]), p["at"], p["events"]], ["sig4", "sig4", "int", "int"]) for p in whole],
        "chart": {"kind": "curves", "xLabel": "Time", "yLabel": "Events per person so far", "xRange": [0, None], "yRange": [0, None],
                  "curves": curves or [{"title": "All", "x": [0.0] + [p["t"] for p in whole], "y": [0.0] + [p["mcf"] for p in whole]}]},
    })

    if len(groups) >= 2:
        # Andersen-Gill: a Cox model on the counting process, with a robust (clustered) standard error.
        base = groups[0]
        X = np.array([[1.0 if r["g"] == g else 0.0 for g in groups[1:]] for r in rows])
        start = np.array([r["start"] for r in rows])
        stop = np.array([r["stop"] for r in rows])
        E = np.array([r["event"] for r in rows])
        f = _tv_nll(X, start, stop, E)
        b = _newton_tv(f, np.zeros(X.shape[1]))
        _nll, _g, H = f(b)
        Hi = np.linalg.inv(H + 1e-10 * np.eye(len(b)))
        # Score residuals, added up within each person, give the clustered sandwich.
        w = np.exp(np.clip(X @ b, -500, 500))
        U = np.zeros_like(X)
        for t in sorted({r["stop"] for r in rows if r["event"] == 1}):
            risk = (start < t) & (stop >= t)
            dead = (stop == t) & (E == 1)
            s0 = float(w[risk].sum())
            if s0 <= 0:
                continue
            xbar = (w[risk][:, None] * X[risk]).sum(0) / s0
            d = int(dead.sum())
            U[dead] += X[dead] - xbar
            U[risk] -= (w[risk][:, None] * (X[risk] - xbar)) * d / s0
        by_id = {}
        for r, u in zip(rows, U):
            by_id[r["id"]] = by_id.get(r["id"], np.zeros(len(b))) + u
        M = np.array(list(by_id.values()))
        V = Hi @ (M.T @ M) @ Hi
        se = np.sqrt(np.maximum(0.0, np.diag(V)))
        rr_rows = []
        for j, g in enumerate(groups[1:]):
            est, s = float(b[j]), float(se[j])
            zz = est / s if s > 0 else float("nan")
            p = float(2 * stats.norm.sf(abs(zz))) if np.isfinite(zz) else float("nan")
            rr_rows.append(row_cells(f"{g} against {base}", [num(math.exp(est)), {"low": num(math.exp(est - z * s)), "high": num(math.exp(est + z * s))},
                                                             num(s), num(zz), num(p), p_summary(p)],
                                     ["sig4", "ci", "sig4", "sig4", "p", "text"]))
        rr_rows += [
            row("How this was worked out", section=True),
            row("Model", "Andersen-Gill: a Cox model on all the events, not only the first", fmt="text"),
            row("Standard errors", "Robust, grouped by person, so one person's events are not counted as independent", fmt="text"),
            row("People", len(by_id), fmt="int"),
        ]
        tabs.append({"title": "Rate ratio", "columns": ["Comparison", "Rate ratio", f"{level * 100:g}% CI", "Std. Error (log)", "z", "P value", "Summary"], "rows": rr_rows})

        gr_rows = []
        for g in groups:
            cv, gids = per_group[g]
            pt = sum(r["stop"] - r["start"] for r in rows if r["g"] == g)
            ev = sum(r["event"] for r in rows if r["g"] == g)
            lastg = _mcf_at(cv, end) if cv else None
            gr_rows.append(row_cells(g, [len(gids), int(ev), num(pt), num(ev / pt) if pt > 0 else None,
                                         num(lastg["mcf"]) if lastg else None], ["int", "int", "sig4", "sig4", "sig4"]))
        tabs.append({"title": "By group", "columns": ["Group", "People", "Events", "Time at risk", "Rate", f"Events by time {end:g}"], "rows": gr_rows})

    return {"tabs": tabs, "values": {"people": len(ids), "events": int(n_ev), "mcf": num(last["mcf"]), "rate": num(n_ev / ptime) if ptime > 0 else None}}


def _paths(data, params):
    found, n, _ = read_columns(data, params, MS_ROLES, required=["subject", "time", "toState"])
    moves = []
    for i in range(n):
        subj = text_at(found, "subject", i)
        t = num_at(found, "time", i)
        if not subj or t is None:
            continue
        to = text_at(found, "toState", i)
        moves.append({"id": subj, "t": float(t), "from": text_at(found, "fromState", i), "to": to})
    if len(moves) < 3:
        raise ValueError("Several states need at least three rows: one per move, plus a last row per person whose To column is blank for the end of follow-up.")
    by = {}
    for m in sorted(moves, key=lambda m: (m["id"], m["t"])):
        by.setdefault(m["id"], []).append(m)
    paths = {}
    for pid, ms in by.items():
        start_state = ms[0]["from"] or "Start"
        spells = []
        cur, t0 = start_state, 0.0
        for m in ms:
            if m["from"]:
                cur = m["from"] if not spells else cur
            to = (m["to"] or "").strip()
            if to.lower() in END_WORDS:
                spells.append({"state": cur, "from": t0, "to": m["t"], "censored": True})
                t0 = m["t"]
                cur = None
                break
            spells.append({"state": cur, "from": t0, "to": m["t"], "censored": False})
            cur, t0 = to, m["t"]
        if cur is not None:
            spells.append({"state": cur, "from": t0, "to": t0, "censored": True})
        paths[pid] = spells
    return paths


def run_multistate(data, params):
    """People moving between states (well, ill, recovered, dead): every transition counted, where
    people are over time by Aalen-Johansen, and how long they spend in each state."""
    paths = _paths(data, params)
    states = sorted({sp["state"] for spells in paths.values() for sp in spells if sp["state"]})
    if len(states) < 2:
        raise ValueError("Several states need at least two different states in the To column.")
    idx = {s: i for i, s in enumerate(states)}
    k = len(states)

    # Transition times and counts.
    trans = {}
    times = set()
    for spells in paths.values():
        for a, b in zip(spells, spells[1:]):
            if a["censored"]:
                continue
            trans.setdefault((a["state"], b["state"]), []).append(b["from"])
            times.add(b["from"])
    if not trans:
        raise ValueError("No completed move from one state to another was found.")
    times = sorted(times)
    horizon = float(params.get("horizon") or max(sp["to"] for spells in paths.values() for sp in spells))

    def occupied(t):
        """Who is in which state just before t."""
        counts = np.zeros(k)
        for spells in paths.values():
            for sp in spells:
                if sp["from"] < t <= sp["to"] and sp["state"] in idx:
                    counts[idx[sp["state"]]] += 1
                    break
        return counts

    # Aalen-Johansen: multiply (I + dA) over the event times.
    P = np.eye(k)
    start_counts = np.zeros(k)
    for spells in paths.values():
        s = spells[0]["state"]
        if s in idx:
            start_counts[idx[s]] += 1
    p0 = start_counts / max(1.0, start_counts.sum())
    grid = []
    probs = [p0.copy()]
    grid_t = [0.0]
    for t in times:
        at = occupied(t)
        dA = np.zeros((k, k))
        for (a, b), ts in trans.items():
            d = sum(1 for x in ts if x == t)
            if d and a in idx and b in idx and at[idx[a]] > 0:
                dA[idx[a], idx[b]] += d / at[idx[a]]
        for i in range(k):
            dA[i, i] = -dA[i].sum() + dA[i, i]
        P = P @ (np.eye(k) + dA)
        grid.append(t)
        grid_t.append(float(t))
        probs.append((p0 @ P).copy())

    # Time spent in each state up to the horizon: the area under its probability curve.
    area = np.zeros(k)
    for a, b, pv in zip(grid_t, grid_t[1:] + [horizon], probs):
        hi = min(b, horizon)
        if hi > a:
            area += np.asarray(pv) * (hi - a)

    tr_rows = []
    for (a, b), ts in sorted(trans.items()):
        time_in_a = sum(min(sp["to"], horizon) - sp["from"] for spells in paths.values() for sp in spells if sp["state"] == a and sp["from"] < horizon)
        tr_rows.append(row_cells(f"{a} → {b}", [len(ts), num(float(np.median(ts))), num(time_in_a), num(len(ts) / time_in_a) if time_in_a > 0 else None],
                                 ["int", "sig4", "sig4", "sig4"]))
    tr_rows += [
        row("Everyone", section=True),
        row("People", len(paths), fmt="int"),
        row("Moves in all", sum(len(v) for v in trans.values()), fmt="int"),
        row("States", k, fmt="int"),
        row("Followed up to", num(horizon), fmt="sig4"),
    ]

    last = probs[-1]
    where_rows = [row_cells(states[i], [num(100 * float(last[i])), num(float(area[i])), num(100 * float(area[i]) / horizon) if horizon > 0 else None],
                            ["sig4", "sig4", "sig4"]) for i in range(k)]
    where_rows.append(row("How this was worked out", "Aalen-Johansen: at every move the chance of being in each state is updated from who was at risk just before it, so people still being followed count correctly.", fmt="text"))

    curves = [{"title": states[i], "x": grid_t, "y": [float(p[i]) for p in probs]} for i in range(k)]
    tabs = [
        {"title": "Moves between states", "columns": ["Move", "How many", "Median time", "Time at risk in the first state", "Rate"], "rows": tr_rows},
        {"title": "Where people are", "columns": ["State", f"At time {horizon:g} (%)", f"Time spent by time {horizon:g}", "Share of that time (%)"], "rows": where_rows,
         "chart": {"kind": "curves", "xLabel": "Time", "yLabel": "Chance of being in the state", "xRange": [0, None], "yRange": [0, 1], "curves": curves}},
    ]
    return {"tabs": tabs, "values": {"states": k, "people": len(paths), "moves": sum(len(v) for v in trans.values()), "horizon": num(horizon)}}
