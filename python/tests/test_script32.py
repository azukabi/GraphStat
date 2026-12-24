import pytest

from graphstat.script import run_script


DATA = {"columns": [
    {"title": "X", "values": [1.0, 2.0, 3.0, 4.0]},
    {"title": "Y", "values": [2.0, 4.1, 5.9, 8.2]},
    {"title": "Group", "values": [], "text": ["a", "b", "a", "b"]},
]}


def run(code, data=DATA):
    return run_script(data, {"code": code})


def tab(res, title):
    return next(t for t in res["tabs"] if t["title"] == title)


def printed(res):
    return [r["cells"][0] for r in tab(res, "Output")["rows"] if r["label"] == "" and r["cells"]]


def test_an_empty_script_explains_what_you_can_use():
    res = run("")
    rows = tab(res, "Output")["rows"]
    assert rows[0]["label"] == "Nothing to run yet"
    assert any("columns['Name']" in str(r["cells"][0]) for r in rows if r["cells"])


def test_printing_shows_up_as_output():
    res = run("print('hello')\nprint(2 + 2)")
    assert printed(res) == ["hello", "4"]


def test_the_columns_are_there_as_numbers_and_words():
    res = run("print(len(columns['X']), sum(v for v in columns['X']))\nprint(text['Group'][1])\nprint(names)")
    assert printed(res)[:2] == ["4 10.0", "b"]
    assert "['X', 'Y', 'Group']" in printed(res)[2]


def test_numpy_and_scipy_are_ready():
    res = run("print(round(float(np.mean(columns['Y'])), 3))\nprint(round(stats.linregress(columns['X'], columns['Y']).slope, 3))")
    assert printed(res) == ["5.05", "2.04"]


def test_a_script_can_import_what_it_needs():
    res = run("import statistics\nprint(statistics.median(columns['X']))")
    assert printed(res) == ["2.5"]


def test_a_table_becomes_a_tab():
    res = run("table('Fit', {'Term': ['Slope', 'Intercept'], 'Value': [2.0, 0.1]})")
    t = tab(res, "Fit")
    assert t["columns"] == ["Fit", "Value"]
    assert [r["label"] for r in t["rows"]] == ["Slope", "Intercept"]
    assert t["rows"][0]["cells"] == [2.0]


def test_a_chart_holds_lines_and_dots():
    res = run("plot([1, 2], [3, 4], 'fit')\npoints([1, 2], [3.2, 3.8], 'data')")
    ch = tab(res, "Chart")["chart"]
    assert [c["title"] for c in ch["curves"]] == ["fit"]
    assert [p["title"] for p in ch["points"]] == ["data"]


def test_an_error_says_what_and_where():
    res = run("print('one')\nboom()")
    err = tab(res, "Output")["rows"][0]
    assert err["label"] == "Error"
    assert "boom" in err["cells"][0] and "line 2" in err["cells"][0]


def test_work_before_an_error_is_still_shown():
    res = run("print('kept')\n1 / 0")
    rows = tab(res, "Output")["rows"]
    assert rows[0]["label"] == "Error"
    assert "kept" in printed(res)


def test_the_run_says_how_much_it_was_given():
    res = run("print('x')")
    t = tab(res, "Output")
    assert next(r for r in t["rows"] if r["label"] == "Columns given")["cells"][0] == 3
    assert next(r for r in t["rows"] if r["label"] == "Rows given")["cells"][0] == 4


def test_a_bad_table_call_is_reported_not_crashed():
    res = run("table('Oops', [])")
    assert tab(res, "Output")["rows"][0]["label"] == "Error"
    assert "dict" in tab(res, "Output")["rows"][0]["cells"][0]
