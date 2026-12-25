import math

import numpy as np
import pytest

from graphstat.diversity import chao1, distances, pcoa, permanova, rarefy, run_diversity, shannon, simpson


def table(counts, groups=None, labels=None, kinds=None):
    X = np.asarray(counts, float)
    cols = []
    if labels:
        cols.append({"title": "Sample", "values": [], "text": list(labels)})
    if groups:
        cols.append({"title": "Site", "values": [], "text": list(groups)})
    for j in range(X.shape[1]):
        cols.append({"title": (kinds[j] if kinds else f"Kind {j + 1}"), "values": [float(v) for v in X[:, j]]})
    return {"kind": "multivar", "columns": cols}


def two_sites(n=12, seed=5, depth=600):
    rng = np.random.default_rng(seed)
    rows, groups, labels = [], [], []
    for i in range(n):
        grp = "Gut" if i % 2 else "Skin"
        base = np.array([40, 25, 15, 10, 5, 3, 2, 1.0]) if grp == "Gut" else np.array([5, 8, 30, 35, 12, 4, 3, 2.0])
        rows.append(rng.multinomial(depth, base / base.sum()))
        groups.append(grp)
        labels.append(f"S{i + 1}")
    return table(rows, groups, labels)


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def val(t, label, j=0):
    return next(r for r in t["rows"] if r["label"] == label)["cells"][j]


def test_an_even_community_has_more_diversity_than_a_lopsided_one():
    even = np.array([25.0, 25, 25, 25])
    lopsided = np.array([97.0, 1, 1, 1])
    assert shannon(even) > shannon(lopsided)
    assert simpson(even) > simpson(lopsided)
    assert abs(shannon(even) - math.log(4)) < 1e-9


def test_chao1_adds_the_kinds_you_probably_missed():
    seen_twice = np.array([10.0, 5, 2, 2])
    singletons = np.array([10.0, 5, 1, 1, 1, 1])
    assert chao1(seen_twice) == 4.0
    assert chao1(singletons) > 6.0


def test_rarefaction_falls_back_to_the_count_you_have():
    x = np.array([10.0, 10, 10])
    assert abs(rarefy(x, 30) - 3.0) < 1e-9
    assert rarefy(x, 3) < 3.0
    assert math.isnan(rarefy(x, 31))


def test_identical_samples_are_no_distance_apart_and_opposite_ones_are_one():
    X = np.array([[10.0, 0], [10.0, 0], [0, 10.0]])
    D = distances(X)
    assert D[0, 1] == 0.0
    assert D[0, 2] == 1.0


def test_jaccard_only_asks_which_kinds_are_there():
    X = np.array([[10.0, 1], [1.0, 10]])
    assert distances(X, "jaccard")[0, 1] == 0.0
    assert distances(X, "bray")[0, 1] > 0.5


def test_the_map_keeps_the_distances():
    X = np.array([[10.0, 0, 0], [8.0, 2, 0], [0, 0, 10.0], [0, 1, 9.0]])
    D = distances(X)
    coords, share = pcoa(D)
    far = math.dist(coords[0], coords[2])
    near = math.dist(coords[0], coords[1])
    assert far > near
    assert 0.99 < sum(share) < 1.01


def test_permanova_finds_two_real_communities():
    res = run_diversity(two_sites(), {"group": "Site", "reps": 199})
    t = tab(res, "Do the groups differ?")
    assert val(t, "P value") < 0.05
    assert val(t, "Share of the differences the grouping explains (R²)") > 0.5
    assert val(t, "Verdict").startswith("The groups hold different")


def test_permanova_does_not_invent_a_difference():
    rng = np.random.default_rng(2)
    base = np.array([20.0, 20, 20, 20, 10, 10])
    rows = [rng.multinomial(400, base / base.sum()) for _ in range(12)]
    g = ["A" if i % 2 else "B" for i in range(12)]
    t = tab(run_diversity(table(rows, g), {"group": "Site", "reps": 199}), "Do the groups differ?")
    assert val(t, "P value") > 0.05
    assert val(t, "Verdict").startswith("Nothing here says")


def test_the_scatter_of_each_group_is_checked_too():
    t = tab(run_diversity(two_sites(), {"group": "Site", "reps": 199}), "Do the groups differ?")
    assert isinstance(val(t, "P value for the scatter"), float)
    assert "more varied" in val(t, "Reading it")


def test_each_sample_gets_its_own_indices_and_a_bar_chart():
    res = run_diversity(two_sites(), {"group": "Site", "reps": 99})
    t = tab(res, "Each sample")
    assert val(t, "S1", 1) == 8
    assert t["chart"]["kind"] == "bars"
    assert len(t["chart"]["bars"]) == 12


def test_a_lopsided_depth_is_called_out():
    rows = [[100.0, 50, 10], [3.0, 2, 1], [90.0, 40, 12]]
    t = tab(run_diversity(table(rows), {}), "Each sample")
    assert "times as much as the smallest" in val(t, "Watch out")


def test_the_rarefaction_curves_say_whether_you_went_deep_enough():
    t = tab(run_diversity(two_sites(), {"group": "Site"}), "Did you count deep enough?")
    assert t["chart"]["kind"] == "curves"
    assert len(t["chart"]["curves"]) == 12
    assert "Flat enough" in val(t, "S1", 2)


def test_the_furthest_and_closest_pair_are_named():
    t = tab(run_diversity(two_sites(), {"group": "Site"}), "Distances between samples")
    assert " and " in val(t, "Furthest apart")
    assert val(t, "Distance used").startswith("Bray-Curtis")


def test_the_kinds_that_carry_the_difference_are_listed():
    res = run_diversity(two_sites(), {"group": "Site", "reps": 99})
    labels = [r["label"] for r in tab(res, "Do the groups differ?")["rows"]]
    assert "Which kinds carry the difference" in labels
    assert any(l.startswith("Kind ") for l in labels)


def test_diversity_is_compared_between_the_groups():
    t = tab(run_diversity(two_sites(), {"group": "Site", "reps": 99}), "Diversity by group")
    assert val(t, "Shannon", 2) < 0.05


def test_one_column_of_counts_is_refused():
    with pytest.raises(ValueError, match="at least two columns of counts"):
        run_diversity(table([[1.0], [2.0]]), {})


def test_empty_rows_are_dropped_and_too_few_left_is_refused():
    with pytest.raises(ValueError, match="at least two samples"):
        run_diversity(table([[1.0, 2], [0, 0], [0, 0]]), {})


def test_negative_counts_are_refused():
    with pytest.raises(ValueError, match="cannot be negative"):
        run_diversity(table([[1.0, -2], [3.0, 4]]), {})
