// 0.25 dialogs: Import Folder (every data file as its own table, with the same analysis on each)
// and Project Summary (one page listing every table, result and graph, with the key P values).
import { useMemo, useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, setActive, showToast, useStore } from '../../model/store';
import { guessPlan, type ImportedFile } from '../../file/importData';
import { duplicateTable, gridHasText, tableFromGrid } from '../../file/importTables';
import { addAnalysis, addTable, uniqueName } from '../../actions';
import type { AnalysisResult, Id, Project, ResultRow } from '../../model/types';
import { formatResult } from '../../model/format';
import { typeLabel } from '../../graph/defaults';

const KIND_NAMES: Record<string, string> = {
  column: 'Column',
  xy: 'XY',
  grouped: 'Grouped',
  contingency: 'Contingency',
  survival: 'Survival',
  parts: 'Parts of a total',
  nested: 'Nested',
  multivar: 'Multiple variables',
};

interface Piece {
  name: string;
  grid: string[][];
}

/** Each file, or each worksheet of a workbook when asked, as one piece to import. */
function piecesOf(files: ImportedFile[], everySheet: boolean): Piece[] {
  const out: Piece[] = [];
  for (const f of files) {
    const base = f.name.replace(/\.[^.]+$/, '');
    const sheets = f.sheets.filter((s) => s.grid.length > 0);
    if (!sheets.length) continue;
    if (everySheet && sheets.length > 1) sheets.forEach((s) => out.push({ name: `${base} – ${s.name}`, grid: s.grid }));
    else out.push({ name: base, grid: sheets[0].grid });
  }
  return out;
}

export function ImportFolderDialog({ folder, files, more }: { folder: string; files: ImportedFile[]; more: number }) {
  const project = useStore((s) => s.project);
  const anyText = useMemo(() => files.some((f) => f.sheets.some((s) => gridHasText(s.grid))), [files]);
  const multiSheet = files.some((f) => f.sheets.filter((s) => s.grid.length > 0).length > 1);
  const [asVars, setAsVars] = useState(anyText);
  const [everySheet, setEverySheet] = useState(false);
  const [repeat, setRepeat] = useState<string>('');
  const pieces = useMemo(() => piecesOf(files, everySheet), [files, everySheet]);
  const analyses = Object.values(project.analyses).filter((a) => a.type !== 'batchSummary');

  const create = () => {
    const tpl = repeat ? project.analyses[repeat] : null;
    const tplTable = tpl ? project.tables[tpl.tableId] : null;
    const made: Id[] = [];
    let skipped = 0;
    let same = 0;
    for (const p of pieces) {
      const { table } = tableFromGrid(uniqueName(p.name), p.grid, asVars);
      if (!table) {
        skipped++;
        continue;
      }
      if (duplicateTable(useStore.getState().project.tables, table)) same++;
      addTable(table);
      made.push(table.id);
      if (tpl && tplTable) {
        // Columns are matched by their place in the table, as when a saved method is applied.
        const idx = tpl.dataSetIds.map((id) => tplTable.dataSets.findIndex((d) => d.id === id)).filter((i) => i >= 0);
        const sets = idx.map((i) => table.dataSets[i]?.id).filter((x): x is Id => !!x);
        addAnalysis(tpl.type, table.id, sets.length ? sets : table.dataSets.map((d) => d.id), structuredClone(tpl.params), false);
      }
    }
    closeDialog();
    if (made.length) setActive(made[0]);
    showToast(
      made.length
        ? `Imported ${made.length} table${made.length === 1 ? '' : 's'} from ${folder}${tpl ? `, each with ${tpl.name.replace(/ of .*$/, '')}` : ''}.${skipped ? ` ${skipped} file${skipped === 1 ? ' had' : 's had'} nothing to import.` : ''}${same ? ` ${same} hold data the project already had.` : ''}`
        : 'None of the files had data to import.',
      made.length ? 'info' : 'error',
    );
  };

  return (
    <Modal title={`Import folder: ${folder}`} onOk={create} okLabel={`Import ${pieces.length} table${pieces.length === 1 ? '' : 's'}`} okDisabled={!pieces.length} onCancel={closeDialog} width={620}>
      <div className="form import-folder">
        <p className="muted">
          {files.length} data file{files.length === 1 ? '' : 's'} (CSV, text and Excel) found{more ? `; only the first 200 are read, ${more} more were left out` : ''}. Each becomes its own table, with a graph, laid out as Import Data would guess it.
        </p>
        <label className="check-row">
          <input type="radio" className="folder-as-column" checked={!asVars} onChange={() => setAsVars(false)} /> Column tables: numbers only
        </label>
        <label className="check-row">
          <input type="radio" className="folder-as-vars" checked={asVars} onChange={() => setAsVars(true)} /> Multiple variables tables: keep text such as group names
        </label>
        {multiSheet && (
          <label className="check-row">
            <input type="checkbox" className="folder-every-sheet" checked={everySheet} onChange={(e) => setEverySheet(e.target.checked)} /> Every worksheet of a workbook as its own table (otherwise the first sheet with data)
          </label>
        )}
        <Field label="Run the same analysis on each table">
          <select className="inp folder-repeat" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            <option value="">(none)</option>
            {analyses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="side-head">Tables to make</div>
        <div className="import-preview folder-list">
          <table>
            <tbody>
              {pieces.slice(0, 60).map((p, i) => (
                <tr key={i}>
                  <td>{p.name}</td>
                  <td className="muted">
                    {p.grid.length - (guessPlan(p.grid).titlesInFirstRow ? 1 : 0)} rows × {Math.max(0, ...p.grid.map((r) => r.length))} columns
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pieces.length > 60 && <p className="muted">…and {pieces.length - 60} more</p>}
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Project summary ----------------

/** The first P value in a result, with the row it belongs to, as the app shows it. */
export function keyResult(result: AnalysisResult | undefined): string {
  if (!result) return '';
  for (const t of result.tabs) {
    for (const r of t.rows as ResultRow[]) {
      const cells = r.cells ?? [];
      for (let j = 0; j < cells.length; j++) {
        const fmt = r.fmts?.[j] ?? r.fmt;
        if (fmt === 'p' && typeof cells[j] === 'number') return `${r.label}: ${formatResult(r, cells[j] as never, j)}${r.stars ? ` ${r.stars}` : ''}`;
      }
    }
  }
  return '';
}

interface SummaryRows {
  tables: string[][];
  results: string[][];
  graphs: string[][];
  ids: { tables: Id[]; results: Id[]; graphs: Id[] };
}

export function summaryRows(p: Project, results: Record<string, { status: string; result?: AnalysisResult; error?: string }>): SummaryRows {
  const order = p.order;
  const tIds = order.filter((id) => p.tables[id]);
  const aIds = order.filter((id) => p.analyses[id]);
  const gIds = order.filter((id) => p.graphs[id]);
  const tables = tIds.map((id) => {
    const t = p.tables[id];
    const used = aIds.filter((a) => p.analyses[a].tableId === id).length;
    return [t.name, KIND_NAMES[t.kind] ?? t.kind, String(t.dataSets.length), String(t.rowCount), String(used)];
  });
  const res = aIds.map((id) => {
    const a = p.analyses[id];
    const r = results[id];
    const status = !r ? 'Not calculated yet' : r.status === 'ok' ? keyResult(r.result) || 'Done' : r.status === 'error' ? `Error: ${r.error ?? ''}` : 'Calculating…';
    return [a.name, p.tables[a.tableId]?.name ?? '', status];
  });
  const graphs = gIds.map((id) => {
    const g = p.graphs[id];
    return [g.name, typeLabel(g.type), p.tables[g.tableId]?.name ?? ''];
  });
  return { tables, results: res, graphs, ids: { tables: tIds, results: aIds, graphs: gIds } };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function summaryHtml(title: string, s: SummaryRows): string {
  const table = (head: string[], rows: string[][]) =>
    `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}: summary</title><style>body{font-family:Arial,Helvetica,sans-serif;margin:32px;color:#1b1b3a}h1{font-size:22px}h2{font-size:16px;margin-top:28px}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #dde1e7;padding:6px 8px;text-align:left;font-size:13px}th{background:#f3f5f8}</style></head><body><h1>${esc(title)}</h1><p>${s.tables.length} data tables, ${s.results.length} results, ${s.graphs.length} graphs. Made with Graph stat on ${esc(new Date().toLocaleDateString())}.</p><h2>Data tables</h2>${table(['Table', 'Kind', 'Columns', 'Rows', 'Analyses'], s.tables)}<h2>Results</h2>${table(['Analysis', 'Data table', 'Key result'], s.results)}<h2>Graphs</h2>${table(['Graph', 'Type', 'Data table'], s.graphs)}</body></html>`;
}

export function ProjectSummaryDialog() {
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  const s = useMemo(() => summaryRows(project, results), [project, results]);
  const title = project.title || 'Untitled';
  const go = (id: Id) => {
    closeDialog();
    setActive(id);
  };
  const copy = async () => {
    const block = (head: string[], rows: string[][]) => [head, ...rows].map((r) => r.join('\t')).join('\n');
    const text = [title, '', 'Data tables', block(['Table', 'Kind', 'Columns', 'Rows', 'Analyses'], s.tables), '', 'Results', block(['Analysis', 'Data table', 'Key result'], s.results), '', 'Graphs', block(['Graph', 'Type', 'Data table'], s.graphs)].join('\n');
    await navigator.clipboard.writeText(text);
    showToast('Copied the summary. Paste it into a spreadsheet or a document.');
  };
  const save = async () => {
    const where = await window.gs.exportSave({ defaultName: `${title} summary.html`, ext: 'html', bytes: new TextEncoder().encode(summaryHtml(title, s)) });
    if (where) showToast('Saved the summary page.');
  };
  const section = (head: string[], rows: string[][], ids: Id[], cls: string) =>
    rows.length ? (
      <table className={`summary-table ${cls}`}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={ids[i]}>
              <td>
                <button className="linkish" onClick={() => go(ids[i])}>
                  {r[0]}
                </button>
              </td>
              {r.slice(1).map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      <p className="muted">None yet.</p>
    );
  return (
    <Modal
      title={`Project summary: ${title}`}
      onOk={closeDialog}
      okLabel="Close"
      onCancel={closeDialog}
      width={820}
      extraButtons={
        <>
          <button className="btn summary-copy" onClick={() => void copy()}>
            Copy
          </button>
          <button className="btn summary-save" onClick={() => void save()}>
            Save as Web Page…
          </button>
        </>
      }
    >
      <div className="project-summary">
        <p className="muted">
          {s.tables.length} data table{s.tables.length === 1 ? '' : 's'}, {s.results.length} result{s.results.length === 1 ? '' : 's'}, {s.graphs.length} graph{s.graphs.length === 1 ? '' : 's'}. Click a name to open it.
        </p>
        <div className="side-head">Data tables</div>
        {section(['Table', 'Kind', 'Columns', 'Rows', 'Analyses'], s.tables, s.ids.tables, 'summary-tables')}
        <div className="side-head">Results</div>
        {section(['Analysis', 'Data table', 'Key result'], s.results, s.ids.results, 'summary-results')}
        <div className="side-head">Graphs</div>
        {section(['Graph', 'Type', 'Data table'], s.graphs, s.ids.graphs, 'summary-graphs')}
      </div>
    </Modal>
  );
}
