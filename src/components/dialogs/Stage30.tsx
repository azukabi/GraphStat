// 0.30: run the whole project again on a new data file, and see every number that moved.
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { Field } from '../Modal';
import { closeDialog, edit, setActive, showToast, useStore } from '../../model/store';
import { gridPlacement, groupingColumns, sharedRange, tableForLevel, textLevels } from '../../model/smallMultiples';
import { makeGraph } from '../../graph/defaults';
import { uniqueName } from '../../actions';
import { newId } from '../../model/ids';
import { DEFAULT_STYLE, laidOut, rowsFromResult, toLatex, toText, type JournalStyle } from '../../model/journalTable';
import { buildDocx } from '../../file/docx';
import { writeXlsx } from '../../file/xlsxWriter';
import { readImportFile } from '../../file/importData';
import { tableFromGrid } from '../../file/importTables';
import { compare, diffText, fits, replaceData, snapshot, type Diff } from '../../model/reanalyse';
import type { DataTable } from '../../model/types';

const show = (v: number | null) => (v === null ? '—' : Math.abs(v) >= 1e5 || (v !== 0 && Math.abs(v) < 1e-4) ? v.toExponential(3) : String(Number(v.toPrecision(6))));

export function ReanalyseDialog() {
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  const tables = useMemo(() => Object.values(project.tables) as DataTable[], [project.tables]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const a of Object.values(project.analyses)) c[a.tableId] = (c[a.tableId] ?? 0) + 1;
    return c;
  }, [project.analyses]);
  const [tableId, setTableId] = useState(() => [...tables].sort((a, b) => (counts[b.id] ?? 0) - (counts[a.id] ?? 0))[0]?.id ?? '');
  const [fresh, setFresh] = useState<{ name: string; table: DataTable } | null>(null);
  const [asVars, setAsVars] = useState(true);
  const [diff, setDiff] = useState<Diff | null>(null);
  const [busy, setBusy] = useState(false);
  const table = project.tables[tableId] as DataTable | undefined;

  const pick = async () => {
    try {
      const picked = await window.gs.importPick();
      if (!picked) return;
      const file = readImportFile(picked.name, picked.bytes);
      const sheet = file.sheets.find((s) => s.grid.length > 0);
      if (!sheet) return showToast('That file holds no rows.', 'error');
      const built = tableFromGrid(picked.name.replace(/\.[^.]+$/, ''), sheet.grid, asVars);
      if (!built.table) return showToast('Nothing could be read from that file.', 'error');
      setFresh({ name: picked.name, table: built.table });
      setDiff(null);
    } catch (e) {
      showToast(`The file could not be read: ${String(e)}`, 'error');
    }
  };

  const note = table && fresh ? fits(table, fresh.table.dataSets.length, fresh.table.rowCount) : null;

  const run = async () => {
    if (!table || !fresh) return;
    setBusy(true);
    const before = snapshot(project, results);
    edit(`Run "${table.name}" again on ${fresh.name}`, (p) => {
      p.tables[table.id] = replaceData(p.tables[table.id] as DataTable, fresh.table);
    });
    // Wait for every analysis to finish recalculating, then line the numbers up against the old ones.
    const started = Date.now();
    for (;;) {
      await new Promise((r) => setTimeout(r, 300));
      const st = useStore.getState();
      const running = Object.values(st.results).some((r) => r.status === 'running');
      if (!running && Date.now() - started > 700) {
        setDiff(compare(before, snapshot(st.project, st.results)));
        break;
      }
      if (Date.now() - started > 120000) {
        showToast('The analyses are still running; try again in a moment.', 'error');
        break;
      }
    }
    setBusy(false);
  };

  const copy = async () => {
    if (!diff) return;
    await navigator.clipboard.writeText(diffText(diff, project.title || 'this project'));
    showToast('Copied.');
  };

  const save = async () => {
    if (!diff) return;
    const path = await window.gs.saveDialog('What changed.txt');
    if (!path) return;
    await window.gs.writeFile(path, new TextEncoder().encode(diffText(diff, project.title || 'this project')));
    showToast('Saved.');
  };

  return (
    <Modal
      title="Run Again on New Data"
      width={760}
      onCancel={closeDialog}
      okLabel={diff ? 'Done' : busy ? 'Running…' : 'Run again'}
      okDisabled={busy || (!diff && (!table || !fresh))}
      onOk={diff ? closeDialog : () => void run()}
      extraButtons={
        diff ? (
          <>
            <button className="btn re-copy" onClick={() => void copy()}>Copy</button>
            <button className="btn re-save" onClick={() => void save()}>Save as Text</button>
          </>
        ) : undefined
      }
    >
      <div className="reanalyse">
        <p className="hint">
          A repeat run, a corrected batch or next month's export can go straight into the table the analyses already point at. Everything recalculates, and every number is
          lined up against the one it replaced.
        </p>
        <Field label="Replace the data in">
          <select className="inp sm re-table" value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({counts[t.id] ?? 0} analys{(counts[t.id] ?? 0) === 1 ? 'is' : 'es'})
              </option>
            ))}
          </select>
        </Field>
        <label className="check re-vars">
          <input type="checkbox" checked={asVars} onChange={(e) => setAsVars(e.target.checked)} /> Read every column, words included
        </label>
        <div className="re-file">
          <button className="btn re-pick" onClick={() => void pick()}>
            Choose a File…
          </button>{' '}
          {fresh ? <span className="re-name">{fresh.name}</span> : <span className="muted">No file chosen yet.</span>}
        </div>
        {note && <p className="hint re-fit">{note.note}</p>}
        {diff && (
          <div className="re-result">
            <p className="hint">
              <b>{diff.changed.length}</b> number{diff.changed.length === 1 ? '' : 's'} moved, <b>{diff.same}</b> stayed the same
              {diff.gone.length ? `, ${diff.gone.length} are gone` : ''}
              {diff.added.length ? `, ${diff.added.length} are new` : ''}. Undo puts the old data back.
            </p>
            <div className="re-list">
              <table className="res-table">
                <thead>
                  <tr>
                    <th>Analysis</th>
                    <th>Where</th>
                    <th>Before</th>
                    <th>After</th>
                    <th>Change</th>
                  </tr>
                </thead>
                <tbody>
                  {diff.changed.slice(0, 300).map((c, i) => (
                    <tr key={i} className="re-row">
                      <td>{c.analysis}</td>
                      <td>
                        {c.tab} — {c.row}
                      </td>
                      <td>{show(c.before)}</td>
                      <td>{show(c.after)}</td>
                      <td>{c.percent === null ? '—' : `${c.percent > 0 ? '+' : ''}${c.percent.toFixed(1)}%`}</td>
                    </tr>
                  ))}
                  {diff.changed.length === 0 && (
                    <tr>
                      <td colSpan={5}>Every number came out the same.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

// 0.30: one panel per level of a grouping column, laid out on a page.
export function SmallMultiplesDialog() {
  const project = useStore((s) => s.project);
  const tables = useMemo(() => (Object.values(project.tables) as DataTable[]).filter((t) => groupingColumns(t).length > 0), [project.tables]);
  const [tableId, setTableId] = useState(() => tables[0]?.id ?? '');
  const table = project.tables[tableId] as DataTable | undefined;
  const cols = useMemo(() => (table ? groupingColumns(table) : []), [table]);
  const [colId, setColId] = useState('');
  const col = cols.find((c) => c.id === colId) ?? cols[0];
  const [perRow, setPerRow] = useState(2);
  const [sameAxis, setSameAxis] = useState(true);

  const make = () => {
    if (!table || !col) return;
    const levels = textLevels(table, col.id);
    const built = levels.map((lv) => tableForLevel(table, col.id, lv, uniqueName(`${table.name} – ${lv}`)));
    const range = sameAxis ? sharedRange(built) : null;
    const graphs = built.map((t) => {
      const g = makeGraph(t);
      g.name = uniqueName(t.name);
      g.title = t.name.split('–').pop()?.trim() || t.name;
      g.showTitle = true;
      if (range) g.y = { ...g.y, min: range.min, max: range.max };
      return g;
    });
    const page = gridPlacement(built.length, perRow, 816, 1056);
    // Draw each panel at the size of its box, so the page is filled rather than dotted with small graphs.
    graphs.forEach((g, i) => {
      const box = page[i];
      g.plotHeight = Math.max(90, Math.round(box.h - 90));
      const n = Math.max(1, g.dataSetIds.length);
      g.columnWidth = Math.max(16, Math.round((box.w - 90) / n));
      if (g.plotWidth) g.plotWidth = Math.max(80, Math.round(box.w - 90));
    });
    const lid = newId();
    edit(`Small multiples by ${col.title}`, (p) => {
      built.forEach((t, i) => {
        p.tables[t.id] = t;
        p.graphs[graphs[i].id] = graphs[i];
        p.order.push(t.id, graphs[i].id);
      });
      p.layouts ??= {};
      p.layouts[lid] = {
        id: lid,
        name: uniqueName(`${table.name} by ${col.title}`),
        orientation: 'portrait',
        autoLetters: true,
        items: graphs.map((g, i) => ({ id: newId(), kind: 'graph' as const, graphId: g.id, ...page[i] })),
      };
      p.order.push(lid);
    });
    setActive(lid);
    closeDialog();
    showToast(`${levels.length} panels, one for each ${col.title.toLowerCase()}.`);
  };

  return (
    <Modal title="Small Multiples" width={520} onCancel={closeDialog} okLabel="Make the Panels" okDisabled={!table || !col} onOk={make}>
      <div className="small-mult">
        <p className="hint">One panel for each level of a column, all on one page, drawn the same way so they can be read against each other.</p>
        <Field label="Data">
          <select className="inp sm sm-table" value={tableId} onChange={(e) => setTableId(e.target.value)}>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="One panel for each">
          <select className="inp sm sm-col" value={col?.id ?? ''} onChange={(e) => setColId(e.target.value)}>
            {cols.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} ({c.levels} levels)
              </option>
            ))}
          </select>
        </Field>
        <Field label="Panels across the page">
          <select className="inp sm sm-per-row" value={perRow} onChange={(e) => setPerRow(Number(e.target.value))}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </Field>
        <label className="check sm-same">
          <input type="checkbox" checked={sameAxis} onChange={(e) => setSameAxis(e.target.checked)} /> The same Y axis on every panel
        </label>
        {tables.length === 0 && <p className="hint">No table here has a column with 2 to 12 repeated levels to split on.</p>}
      </div>
    </Modal>
  );
}

// 0.30: the table a journal asks for, built from the analyses in the project.
export function JournalTableDialog() {
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  const analyses = useMemo(() => Object.values(project.analyses), [project.analyses]);
  const [chosen, setChosen] = useState<string[]>(() => analyses.map((a) => a.id));
  const [style, setStyle] = useState<JournalStyle>(DEFAULT_STYLE);
  const [caption, setCaption] = useState('Table 1. Estimates with confidence intervals.');
  const rows = useMemo(
    () => analyses.filter((a) => chosen.includes(a.id)).flatMap((a) => rowsFromResult(a.name, results[a.id]?.result)),
    [analyses, chosen, results],
  );
  const out = useMemo(() => laidOut(rows, style), [rows, style]);
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const copy = async (what: 'text' | 'latex') => {
    await navigator.clipboard.writeText(what === 'latex' ? toLatex(rows, style, caption) : toText(rows, style));
    showToast(what === 'latex' ? 'LaTeX copied.' : 'Copied; paste it into a manuscript or a spreadsheet.');
  };

  const saveWord = async () => {
    const bytes = buildDocx([{ kind: 'table', head: out.head, rows: out.rows, note: caption }], { title: caption });
    const path = await window.gs.exportSave({ defaultName: 'Table 1.docx', ext: 'docx', bytes });
    if (path) showToast('Saved as Word.');
  };

  const saveExcel = async () => {
    const bytes = writeXlsx([{ name: 'Table 1', rows: [out.head, ...out.rows.map((r) => r.cells)], bold: [0], widths: [34, 14, 22, 12, 8] }]);
    const path = await window.gs.exportSave({ defaultName: 'Table 1.xlsx', ext: 'xlsx', bytes });
    if (path) showToast('Saved as Excel.');
  };

  const saveLatex = async () => {
    const path = await window.gs.exportSave({ defaultName: 'Table 1.tex', ext: 'tex', bytes: new TextEncoder().encode(toLatex(rows, style, caption)) });
    if (path) showToast('Saved as LaTeX.');
  };

  return (
    <Modal
      title="Table for a Journal"
      width={820}
      onCancel={closeDialog}
      okLabel="Done"
      onOk={closeDialog}
      extraButtons={
        <>
          <button className="btn jt-copy" disabled={!rows.length} onClick={() => void copy('text')}>Copy</button>
          <button className="btn jt-word" disabled={!rows.length} onClick={() => void saveWord()}>Word</button>
          <button className="btn jt-excel" disabled={!rows.length} onClick={() => void saveExcel()}>Excel</button>
          <button className="btn jt-latex" disabled={!rows.length} onClick={() => void saveLatex()}>LaTeX</button>
        </>
      }
    >
      <div className="journal-table">
        <p className="hint">Every estimate, its interval and its P value from the analyses you tick, written one way throughout.</p>
        <div className="jt-pick">
          {analyses.map((a) => (
            <label key={a.id} className="check jt-an">
              <input type="checkbox" checked={chosen.includes(a.id)} onChange={() => toggle(a.id)} /> {a.name}
            </label>
          ))}
          {analyses.length === 0 && <span className="muted">No analyses in this project yet.</span>}
        </div>
        <Field label="Caption">
          <input className="inp jt-caption" value={caption} onChange={(e) => setCaption(e.target.value)} />
        </Field>
        <div className="jt-style">
          <Field label="Decimals">
            <select className="inp sm jt-decimals" value={style.decimals} onChange={(e) => setStyle({ ...style, decimals: Number(e.target.value) })}>
              {[0, 1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <Field label="P values">
            <select className="inp sm jt-p" value={style.pStyle} onChange={(e) => setStyle({ ...style, pStyle: e.target.value as JournalStyle['pStyle'] })}>
              <option value="three">Three decimals, &lt;0.001 below that</option>
              <option value="two">Two significant figures</option>
              <option value="exact">Exact</option>
            </select>
          </Field>
          <Field label="Interval written">
            <select className="inp sm jt-sep" value={style.ciSep} onChange={(e) => setStyle({ ...style, ciSep: e.target.value as JournalStyle['ciSep'] })}>
              <option value=" to ">1.2 to 3.4</option>
              <option value=", ">1.2, 3.4</option>
              <option value=" – ">1.2 – 3.4</option>
            </select>
          </Field>
          <label className="check jt-stars">
            <input type="checkbox" checked={style.stars} onChange={(e) => setStyle({ ...style, stars: e.target.checked })} /> A column of stars
          </label>
        </div>
        <div className="jt-preview">
          <table className="res-table">
            <thead>
              <tr>
                {out.head.map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {out.rows.map((r, i) => (
                <tr key={i} className={r.section ? 'jt-section' : 'jt-row'}>
                  {r.cells.map((c, k) => (
                    <td key={k}>{c}</td>
                  ))}
                </tr>
              ))}
              {out.rows.length === 0 && (
                <tr>
                  <td colSpan={out.head.length}>Nothing with an estimate or a P value yet.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
