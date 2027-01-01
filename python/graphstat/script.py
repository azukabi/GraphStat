"""0.32: your own Python, run on a sheet of the project.

The code runs in the same engine as every other analysis, with NumPy, SciPy and the project's
columns already to hand. It can print, make result tables and draw a line or points on a chart.
Nothing leaves the app: there is no network and no access to your disk from here.
"""
import io
import math
import traceback

import numpy as np
from scipy import stats

from ._util import num, row, row_cells


HELP = [
    "columns['Name']     the numbers in that column, blanks as None",
    "text['Name']        the words in that column",
    "names               the column titles, in order",
    "np, stats, math     NumPy, scipy.stats and math",
    "print(...)          shows up under Output",
    "table('Title', {'Name': [...], 'Value': [...]})  makes a result table; the first column names the rows",
    "plot(x, y, 'Name')  draws a line; points(x, y, 'Name') draws dots",
]


def _columns(data):
    cols = data.get("columns", []) if isinstance(data, dict) else []
    n = 0
    for c in cols:
        n = max(n, len(c.get("values") or []), len(c.get("text") or []))
    nums, texts, names = {}, {}, []
    for j, c in enumerate(cols):
        title = c.get("title") or f"Column {j + 1}"
        names.append(title)
        vals = list(c.get("values") or [])
        vals += [None] * (n - len(vals))
        nums[title] = [None if v is None else float(v) for v in vals]
        txt = list(c.get("text") or [])
        txt += [""] * (n - len(txt))
        texts[title] = ["" if t is None else str(t) for t in txt]
    return nums, texts, names, n


def _cell(v):
    if v is None:
        return None
    if isinstance(v, (bool, str)):
        return str(v)
    try:
        return num(float(v))
    except (TypeError, ValueError):
        return str(v)


def run_script(data, params):
    """Run the code on this sheet and give back whatever it printed, made or drew."""
    code = params.get("code") or ""
    if not str(code).strip():
        return {"tabs": [{"title": "Output", "columns": ["", ""], "rows": [
            row("Nothing to run yet", "Write some Python on the left, then press Run.", fmt="text"),
            row("What you can use", section=True),
        ] + [row("", h, fmt="text") for h in HELP]}]}

    nums, texts, names, n = _columns(data)
    out = io.StringIO()
    made = []
    drawn = []

    def _print(*args, sep=" ", end="\n", **_kw):
        out.write(sep.join(str(a) for a in args) + end)

    def table(title, columns):
        """Make a result table from a dict of column name to list of values. The first column
        names the rows, and the table's own title heads it."""
        if not isinstance(columns, dict) or not columns:
            raise ValueError("table() needs a dict such as {'Name': ['a', 'b'], 'Mean': [1, 2]}.")
        heads = list(columns.keys())
        seqs = {h: list(columns[h]) for h in heads}
        rows_n = max(len(v) for v in seqs.values())
        at = lambda h, i: seqs[h][i] if i < len(seqs[h]) else None
        rows_ = []
        for i in range(rows_n):
            label = at(heads[0], i)
            label = f"{i + 1}" if label is None else str(label)
            cells = [_cell(at(h, i)) for h in heads[1:]]
            rows_.append(row_cells(label, cells, ["sig4" if not isinstance(c, str) else "text" for c in cells]))
        made.append({"title": str(title), "columns": [str(title)] + heads[1:], "rows": rows_})

    def plot(x, y, title="Line"):
        drawn.append({"title": str(title), "x": [None if v is None else float(v) for v in x], "y": [None if v is None else float(v) for v in y], "dots": False})

    def points(x, y, title="Points"):
        drawn.append({"title": str(title), "x": [None if v is None else float(v) for v in x], "y": [None if v is None else float(v) for v in y], "dots": True})

    env = {
        "columns": nums, "text": texts, "names": names, "rows": n,
        "np": np, "stats": stats, "math": math,
        "print": _print, "table": table, "plot": plot, "points": points,
    }
    error = None
    try:
        exec(compile(str(code), "<your script>", "exec"), env, env)
    except Exception as exc:  # the user's own code: report it, never crash the sheet
        tb = traceback.extract_tb(exc.__traceback__)
        line = next((f.lineno for f in reversed(tb) if f.filename == "<your script>"), None)
        error = f"{type(exc).__name__}: {exc}" + (f"  (line {line})" if line else "")

    printed = out.getvalue().rstrip("\n")
    rows_out = []
    if error:
        rows_out.append(row("Error", error, fmt="text"))
    for ln in (printed.split("\n") if printed else []):
        rows_out.append(row("", ln, fmt="text"))
    if not rows_out:
        rows_out.append(row("", "The script ran and printed nothing.", fmt="text"))
    rows_out += [row("About this run", section=True), row("Columns given", len(names), fmt="int"), row("Rows given", n, fmt="int"), row("Tables made", len(made), fmt="int")]
    tabs = [{"title": "Output", "columns": ["", ""], "rows": rows_out}] + made
    if drawn:
        tabs.append({"title": "Chart", "columns": ["", ""], "rows": [row("What this shows", f"{len(drawn)} series drawn by the script.", fmt="text")],
                     "chart": {"kind": "curves", "xLabel": "x", "yLabel": "y",
                               "curves": [d for d in drawn if not d["dots"]],
                               "points": [d for d in drawn if d["dots"]]}})
    return {"tabs": tabs, "values": {"error": error, "printed": printed, "tables": len(made), "series": len(drawn)}}
