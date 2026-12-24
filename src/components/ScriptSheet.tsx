// Script sheets (0.32): your own Python, run in the app's own engine against a data table.
import { useState } from 'react';
import { edit, showToast, useStore } from '../model/store';
import { runOnce } from '../stats/engine';
import type { AnalysisResult, Id, ScriptSheet as Script } from '../model/types';
import { analysisInput } from '../model/table';
import { SpecChart, type SpecChartData } from '../graph/ResultCharts';

const EXAMPLE = `# Your own Python, run in the app's engine.
# columns['Name'] numbers, text['Name'] words, names, rows, np, stats, math.
xs = [v for v in columns[names[0]] if v is not None]
print('rows:', rows, ' mean of', names[0], ':', round(float(np.mean(xs)), 4))
table('My table', {'What': ['Mean', 'SD'], 'Value': [float(np.mean(xs)), float(np.std(xs, ddof=1))]})
`;

function change(id: Id, label: string, fn: (s: Script) => void) {
  edit(label, (p) => {
    const s = p.scripts?.[id];
    if (s) fn(s as Script);
  });
}

export function ScriptSheet({ id }: { id: Id }) {
  const script = useStore((s) => s.project.scripts?.[id]);
  const tables = useStore((s) => s.project.tables);
  const [out, setOut] = useState<AnalysisResult | null>(null);
  const [busy, setBusy] = useState(false);
  if (!script) return null;
  const list = Object.values(tables);
  const table = (script.tableId && tables[script.tableId]) || list[0];

  const run = async () => {
    setBusy(true);
    try {
      const res = await runOnce('script', table ? analysisInput(table, table.dataSets.map((d) => d.id)) : { columns: [] }, { code: script.code });
      setOut(res);
      change(id, 'Run script', (s) => {
        s.lastRun = Date.now();
      });
    } catch (err) {
      showToast(String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sheet script-sheet">
      <div className="sheet-head">
        <h2>{script.name}</h2>
        <span className="muted">Your own Python, run in the app's engine. It sees the table you pick here and nothing else: no network, no files.</span>
      </div>
      <div className="script-bar">
        <label>
          Data table{' '}
          <select className="inp script-table" value={table?.id ?? ''} onChange={(e) => change(id, 'Script table', (s) => (s.tableId = e.target.value))}>
            {list.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn primary script-run" onClick={run} disabled={busy}>
          {busy ? 'Running…' : 'Run'}
        </button>
        <button className="btn script-example" onClick={() => change(id, 'Script example', (s) => (s.code = EXAMPLE))}>
          Put an example in
        </button>
      </div>
      <textarea
        className="script-code"
        spellCheck={false}
        value={script.code}
        placeholder={EXAMPLE}
        onChange={(e) => change(id, 'Edit script', (s) => (s.code = e.target.value))}
      />
      <div className="script-out">
        {out ? <ScriptOut result={out} /> : <p className="muted">Press Run to see what your code prints, the tables it makes and anything it draws.</p>}
      </div>
    </div>
  );
}

function ScriptOut({ result }: { result: AnalysisResult }) {
  const [tab, setTab] = useState(0);
  const tabs = result.tabs ?? [];
  const t = tabs[Math.min(tab, tabs.length - 1)];
  if (!t) return null;
  return (
    <>
      {tabs.length > 1 && (
        <div className="res-tabs">
          {tabs.map((x, i) => (
            <button key={i} className={`tab ${i === Math.min(tab, tabs.length - 1) ? 'on' : ''}`} onClick={() => setTab(i)}>
              {x.title}
            </button>
          ))}
        </div>
      )}
      {typeof t.chart === 'object' && t.chart && (
        <div className="graph-page">
          <SpecChart spec={t.chart as unknown as SpecChartData} xTitle="x" />
        </div>
      )}
      <table className="res-table script-table">
        <thead>
          <tr>
            {t.columns.map((c, i) => (
              <th key={i}>{i === 0 ? t.title : c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r, i) =>
            r.section ? (
              <tr key={i} className="res-section">
                <td colSpan={Math.max(2, t.columns.length)}>{r.label}</td>
              </tr>
            ) : (
              <tr key={i}>
                <td className="res-label">{r.label}</td>
                {r.cells.map((c, j) => (
                  <td key={j} className={typeof c === 'number' ? 'num' : ''}>
                    {c === null || c === undefined ? '' : typeof c === 'number' ? String(Number(c.toPrecision(6))) : String(c)}
                  </td>
                ))}
              </tr>
            ),
          )}
        </tbody>
      </table>
    </>
  );
}
