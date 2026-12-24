import pytest

from graphstat import run


def table(values, weights, groups=None, xs=None):
    cols = [{"title": "Value", "values": values}, {"title": "Weight", "values": weights}]
    if groups:
        cols.append({"title": "Group", "values": [], "text": groups})
    if xs:
        cols.append({"title": "X", "values": xs})
    return {"columns": cols}


def test_a_frequency_weight_is_the_same_as_typing_the_row_again():
    short = run("weighted", table([2.0, 5.0], [3, 1]), {"weights": "frequency"})["values"]
    long = run("weighted", table([2.0, 2.0, 2.0, 5.0], [1, 1, 1, 1]), {"weights": "frequency"})["values"]
    assert abs(short["mean"] - long["mean"]) < 1e-9
    assert abs(short["se"] - long["se"]) < 1e-9


def test_weights_pull_the_mean_towards_the_heavier_rows():
    v = run("weighted", table([1.0, 10.0], [9, 1]), {"weights": "frequency"})["values"]
    assert abs(v["mean"] - 1.9) < 1e-9
    assert v["plainMean"] == 5.5
    assert v["shift"] < 0


def test_sampling_weights_do_not_shrink_the_error_bars():
    y = [4.0, 6.0, 5.0, 7.0, 3.0, 8.0]
    freq = run("weighted", table(y, [50] * 6), {"weights": "frequency"})["values"]
    samp = run("weighted", table(y, [50] * 6), {"weights": "sampling"})["values"]
    assert abs(freq["mean"] - samp["mean"]) < 1e-9
    assert samp["se"] > 5 * freq["se"]


def test_equal_sampling_weights_give_the_ordinary_standard_error():
    y = [4.0, 6.0, 5.0, 7.0, 3.0, 8.0]
    v = run("weighted", table(y, [1] * 6), {"weights": "sampling"})["values"]
    assert abs(v["se"] - v["plainSe"]) < 1e-9


def test_the_effective_sample_size_falls_when_a_few_rows_carry_the_weight():
    even = run("weighted", table([1.0] * 10, [1] * 10), {})["values"]
    lopsided = run("weighted", table([1.0] * 10, [91] + [1] * 9), {})["values"]
    assert abs(even["effective"] - 10) < 1e-9
    assert lopsided["effective"] < 3


def test_groups_are_compared_on_their_weighted_means():
    y = [2.0, 3.0, 2.5, 8.0, 9.0, 8.5]
    g = ["A", "A", "A", "B", "B", "B"]
    out = run("weighted", table(y, [2, 1, 1, 1, 2, 1], groups=g), {"weights": "sampling"})
    titles = [t["title"] for t in out["tabs"]]
    assert "Each group" in titles and "Group against group" in titles
    v = out["values"]
    assert v["biggestDiff"] == "B - A"
    assert v["biggestDiffP"] < 0.01


def test_a_weighted_line_follows_the_heavier_points():
    xs = [1.0, 2.0, 3.0, 4.0]
    y = [1.0, 2.0, 3.0, 10.0]
    light = run("weighted", table(y, [1, 1, 1, 1], xs=xs), {"weights": "frequency"})["values"]["slope"]
    heavy = run("weighted", table(y, [1, 1, 1, 20], xs=xs), {"weights": "frequency"})["values"]["slope"]
    assert heavy > light


def test_a_row_with_no_weight_is_left_out_and_counted():
    out = run("weighted", table([1.0, 2.0, 3.0], [1, 0, 1]), {})
    labels = [r["label"] for r in out["tabs"][0]["rows"]]
    assert any("left out" in s for s in labels)
    assert out["values"]["rows"] == 2


def test_the_kind_of_weight_must_be_one_of_the_two():
    with pytest.raises(ValueError):
        run("weighted", table([1.0, 2.0], [1, 1]), {"weights": "magic"})


def test_one_usable_row_is_refused():
    with pytest.raises(ValueError):
        run("weighted", table([1.0, 2.0], [1, 0]), {})
