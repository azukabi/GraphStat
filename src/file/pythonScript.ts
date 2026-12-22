// Export an analysis as a Python script (0.23): a zip with the data, the parameters, Graph stat's own
// statistics code and a short script that prints the same results, so anyone can check them.
import { strToU8, zipSync } from 'fflate';
import type { Analysis, AnalysisResult, Project } from '../model/types';
import { analysisInput } from '../model/table';

const SOURCES = import.meta.glob('../../python/graphstat/*.py', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function slug(s: string) {
  return s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'analysis';
}

export function scriptText(a: Analysis, projectTitle: string, version: string): string {
  return `"""Reproduce "${a.name.replace(/"/g, "'")}" from the Graph stat project "${projectTitle.replace(/"/g, "'")}".

Made by Graph stat ${version}. The folder graphstat/ holds the same statistics code the app runs.

Needs Python 3.10 or later with numpy, scipy, pandas and statsmodels:
    pip install numpy scipy pandas statsmodels
Run:
    python analysis.py
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import graphstat  # noqa: E402

with open(os.path.join(HERE, "analysis.json"), encoding="utf-8") as f:
    job = json.load(f)

result = graphstat.run(job["type"], job["data"], job["params"])


def cell(v):
    if isinstance(v, dict) and "low" in v:
        return f"{cell(v['low'])} to {cell(v['high'])}"
    if isinstance(v, dict) and "pm" in v:
        return f"{cell(v.get('value'))} ± {cell(v['pm'])}"
    if isinstance(v, dict):
        return ", ".join(f"{k} = {cell(x)}" for k, x in v.items())
    if isinstance(v, float):
        return f"{v:.6g}"
    return "" if v is None else str(v)


for tab in result.get("tabs", []):
    if not tab.get("rows"):
        continue
    print()
    print("=" * 72)
    print(tab["title"])
    print("=" * 72)
    cols = tab.get("columns") or []
    if any(cols[1:]):
        print(" | ".join(str(c) for c in cols))
    for r in tab["rows"]:
        cells = r.get("cells") or []
        line = ("  " * r.get("indent", 0)) + str(r.get("label", ""))
        if cells:
            line += " | " + " | ".join(cell(c) for c in cells)
        print(line)

# Compare with the numbers the app showed when this script was made.
saved = job.get("appValues")
if saved:
    print()
    print("Key values from the app:", json.dumps(saved)[:400])
`;
}

/** The zip's files: analysis.py, analysis.json and graphstat/*.py. */
export function pythonScriptZip(p: Project, a: Analysis, result: AnalysisResult | undefined, version: string): Uint8Array {
  const table = p.tables[a.tableId];
  if (!table) throw new Error('The analysis has no data table.');
  const job = {
    type: a.type,
    name: a.name,
    table: table.name,
    params: a.params,
    data: analysisInput(table, a.dataSetIds),
    appValues: result?.values ? Object.fromEntries(Object.entries(result.values).filter(([, v]) => typeof v === 'number' || typeof v === 'string')) : undefined,
  };
  const files: Record<string, Uint8Array> = {
    'analysis.py': strToU8(scriptText(a, p.title, version)),
    'analysis.json': strToU8(JSON.stringify(job, null, 1)),
    'README.txt': strToU8(`Run analysis.py with Python to print the results of "${a.name}".\nThe data table "${table.name}" is in analysis.json.\n`),
  };
  for (const [path, src] of Object.entries(SOURCES)) files[`graphstat/${path.split('/').pop()}`] = strToU8(src);
  const top = slug(a.name);
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [`${top}/${k}`, v])));
}

export function scriptFileName(a: Analysis) {
  return slug(a.name);
}
