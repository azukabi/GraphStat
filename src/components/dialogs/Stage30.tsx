// 0.30: run the whole project again on a new data file, and see every number that moved.
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { Field } from '../Modal';
import { closeDialog, edit, setActive, showToast, useStore } from '../../model/store';
import { gridPlacement, groupingColumns, sharedRange, tableForLevel, textLevels } from '../../model/smallMultiples';
import { makeGraph } from '../../graph/defaults';
import { uniqueName } from '../../actions';
import { newId } from '../../model/ids';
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
