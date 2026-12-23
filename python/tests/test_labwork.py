import numpy as np

from graphstat import run


def _cols(**kw):
    out = []
    for title, vals in kw.items():
        name = title.replace("_", " ")
        if all(isinstance(v, str) for v in vals):
            out.append({"title": name, "text": list(vals)})
        else:
            out.append({"title": name, "values": list(vals)})
    return {"columns": out}


def _oral(dose=100, V=30, ka=1.2, ke=0.12, times=(0, 0.5, 1, 2, 4, 6, 8, 12, 24)):
    return [float(dose / V * ka / (ka - ke) * (np.exp(-ke * t) - np.exp(-ka * t))) for t in times]


def test_pk_recovers_the_curve_it_was_made_from():
    times = [0, 0.5, 1, 2, 4, 6, 8, 12, 24]
    conc = _oral()
    data = _cols(Subject=["S1"] * len(times), Time=times, Concentration=conc, Dose=[100] * len(times))
    pk = run("pk", data, {})["values"]["pk"]["S1"]
    assert abs(pk["halfLife"] - np.log(2) / 0.12) < 0.1
    assert abs(pk["aucInf"] - 100 / (30 * 0.12)) < 0.5
    assert abs(pk["cl"] - 30 * 0.12) < 0.1
    assert abs(pk["vz"] - 30) < 0.5
    assert pk["tmax"] == 2
    assert 0 < pk["extrap"] < 20


def test_pk_summarises_several_subjects_and_offers_a_table():
    times = [0, 1, 2, 4, 8, 12, 24]
    subj, time, conc = [], [], []
    for i, V in enumerate([28, 30, 33]):
        for t, c in zip(times, _oral(V=V, times=times)):
            subj.append(f"S{i + 1}")
            time.append(t)
            conc.append(c)
    r = run("pk", _cols(Subject=subj, Time=time, Concentration=conc), {"dose": 100})
    assert [t["title"] for t in r["tabs"]] == ["Pharmacokinetics", "Summary"]
    assert r["values"]["subjects"] == ["S1", "S2", "S3"]
    assert r["values"]["table"]["columns"][0]["text"] == ["S1", "S2", "S3"]


def test_pk_needs_three_points():
    data = _cols(Subject=["S1", "S1"], Time=[0, 1], Concentration=[0, 5])
    try:
        run("pk", data, {})
    except ValueError as e:
        assert "three time points" in str(e)
    else:
        raise AssertionError("should have refused")


def test_detection_limits_follow_the_noise():
    x = [0, 0, 0, 1, 2, 5, 10, 20]
    quiet = [0.02, 0.015, 0.025, 0.21, 0.41, 1.02, 1.98, 4.05]
    v1 = run("lod", _cols(Concentration=x, Signal=quiet), {})["values"]
    noisy = [0.02, 0.1, -0.06, 0.3, 0.33, 1.1, 1.9, 4.2]
    v2 = run("lod", _cols(Concentration=x, Signal=noisy), {})["values"]
    assert v1["lod"] < v1["loq"]
    assert abs(v1["loq"] / v1["lod"] - 10 / 3.3) < 0.01
    assert v2["lod"] > v1["lod"] * 2


def test_quality_control_catches_a_wild_reading():
    rng = np.random.default_rng(5)
    vals = list(np.round(rng.normal(100, 2, 25), 2))
    r = run("qc", _cols(Value=vals), {"mean": 100, "sd": 2})
    assert r["values"]["levels"]["Control"]["flagged"] == 0
    vals[10] = 110.0
    r2 = run("qc", _cols(Value=vals), {"mean": 100, "sd": 2})
    # The wild point breaks 1-3s, and the jump to the next reading breaks R-4s.
    assert r2["values"]["levels"]["Control"]["flagged"] >= 1
    broke = [row for row in r2["tabs"][0]["rows"] if row["cells"] and "1-3s" in str(row["cells"][-1])]
    assert broke


def test_quality_control_sees_a_drift_of_ten():
    vals = [100.4] * 12 + [99.6] * 12
    r = run("qc", _cols(Value=vals), {"mean": 100, "sd": 1, "rules": ["10x"]})
    assert r["values"]["levels"]["Control"]["flagged"] >= 3


def test_two_levels_get_a_chart_each():
    rng = np.random.default_rng(8)
    vals = list(rng.normal(100, 2, 12)) + list(rng.normal(300, 6, 12))
    level = ["Level 1"] * 12 + ["Level 2"] * 12
    r = run("qc", _cols(Value=vals, Level=level), {})
    assert [t["title"] for t in r["tabs"]] == ["Level 1", "Level 2", "Rules"]
    assert r["tabs"][0]["chart"]["kind"] == "control"


def test_f2_says_alike_and_not_alike():
    t = [5, 10, 15, 30, 45, 60]
    ref = [25, 45, 62, 85, 92, 96]
    close = run("f2", _cols(Time=t, Reference=ref, Test=[22, 42, 60, 83, 90, 95]), {})["values"]
    far = run("f2", _cols(Time=t, Reference=ref, Test=[10, 20, 30, 50, 65, 75]), {})["values"]
    assert close["similar"] and close["f2"] > 50
    assert not far["similar"] and far["f2"] < 50


def test_f2_uses_only_one_point_above_85_percent():
    t = [10, 20, 30, 45, 60]
    ref = [50, 80, 90, 95, 99]
    test = [48, 78, 88, 94, 98]
    v = run("f2", _cols(Time=t, Reference=ref, Test=test), {})["values"]
    assert v["used"] == 3
