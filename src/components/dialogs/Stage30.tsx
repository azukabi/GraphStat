// 0.30: run the whole project again on a new data file, and see every number that moved.
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { Field } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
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
