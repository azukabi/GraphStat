"""Write small invented data files in other programs' formats for the import tests.
Needs pandas, pyreadstat and odfpy:  python scripts/make-import-fixtures.py"""
import datetime as dt, json, os
import numpy as np, pandas as pd, pyreadstat

out = os.path.join(os.path.dirname(__file__), "..", "src", "file", "__fixtures__")
os.makedirs(out, exist_ok=True)
df = pd.DataFrame({
    "subject": ["S1", "S2", "S3", "S4", "S5"],
    "group": [1, 2, 1, 2, 1],
    "weight": [70.5, 82.25, np.nan, 90.125, 65.0],
    "dose": [0.1, 1e-3, 12.0, -4.5, 3.0],
    "visit": [dt.datetime(2024, 1, 5), dt.datetime(2024, 2, 9), dt.datetime(2023, 12, 31), dt.datetime(2024, 3, 1), dt.datetime(2024, 3, 2)],
})
labels = {"group": {1: "Control", 2: "Treated"}}
expect = [["subject", "group", "weight", "dose", "visit"],
          ["S1", "Control", "70.5", "0.1", "2024-01-05"],
          ["S2", "Treated", "82.25", "0.001", "2024-02-09"],
          ["S3", "Control", "", "12", "2023-12-31"],
          ["S4", "Treated", "90.125", "-4.5", "2024-03-01"],
          ["S5", "Control", "65", "3", "2024-03-02"]]

# SPSS: uncompressed, bytecode-compressed and zlib (.zsav)
d2 = df.copy(); d2["visit"] = d2["visit"].dt.date
pyreadstat.write_sav(d2, f"{out}/sample.sav", variable_value_labels=labels)
pyreadstat.write_sav(d2, f"{out}/sample-rows.sav", variable_value_labels=labels, row_compress=True)
pyreadstat.write_sav(d2, f"{out}/sample.zsav", variable_value_labels=labels, compress=True)
# Stata: old (114) and new (117, 118, 119) layouts
for v in (114, 117, 118, 119):
    sd = df.copy()
    sd["group"] = pd.Categorical.from_codes([c - 1 for c in sd["group"]], ["Control", "Treated"])
    kw = {"convert_strl": ["subject"]} if v >= 117 else {}
    sd.to_stata(f"{out}/sample-{v}.dta", version=v, write_index=False, convert_dates={"visit": "td"}, **kw)
# SAS transport v5
xd = df.copy(); xd["group"] = xd["group"].map(labels["group"]); xd["visit"] = xd["visit"].dt.date
pyreadstat.write_xport(xd, f"{out}/sample.xpt", file_format_version=5, table_name="TRIAL")
# OpenDocument
od = df.copy(); od["group"] = od["group"].map(labels["group"]); od["visit"] = od["visit"].dt.date
od.to_excel(f"{out}/sample.ods", engine="odf", index=False, sheet_name="Trial")
with open(f"{out}/expected.json", "w") as f:
    json.dump(expect, f, indent=1)
print("written to", os.path.abspath(out))
