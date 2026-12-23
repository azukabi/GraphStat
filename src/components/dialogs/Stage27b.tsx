// 0.27: work on many sheets at once. Tick the sheets, then rename, duplicate, delete or tag them
// with a colour, and repeat one analysis on the data tables you tick.
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, deleteSheet, edit, sheetKind, sheetName, showToast, useStore } from '../../model/store';
import { addAnalysis, duplicateSheet } from '../../actions';
import type { Id } from '../../model/types';

export const SHEET_TAGS: { id: string; label: string; color: string }[] = [
  { id: '', label: 'No colour', color: 'transparent' },
  { id: 'red', label: 'Red', color: '#e23b52' },
  { id: 'orange', label: 'Orange', color: '#ef8a2b' },
  { id: 'green', label: 'Green', color: '#17a673' },
  { id: 'blue', label: 'Blue', color: '#2f6fd0' },
  { id: 'purple', label: 'Purple', color: '#8457d6' },
  { id: 'grey', label: 'Grey', color: '#8b94a0' },
];

export function tagColor(id: string | undefined) {
  return SHEET_TAGS.find((t) => t.id === id)?.color ?? 'transparent';
}

const KIND_LABEL: Record<string, string> = { table: 'Data table', analysis: 'Results', graph: 'Graph', layout: 'Layout', info: 'Info' };

export function SheetsDialog() {
  const project = useStore((s) => s.project);
  const [picked, setPicked] = useState<Set<Id>>(new Set());
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [prefix, setPrefix] = useState('');
  const [repeat, setRepeat] = useState('');
  const sheets = useMemo(
    () => project.order.map((id) => ({ id, kind: sheetKind(project, id), name: sheetName(project, id) })).filter((s) => s.kind),
    [project],
  );
  const chosen = sheets.filter((s) => picked.has(s.id));
  const tables = chosen.filter((s) => s.kind === 'table');
  const analyses = Object.values(project.analyses).filter((a) => a.type !== 'batchSummary');
  const toggle = (id: Id, on: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  const all = (on: boolean) => setPicked(on ? new Set(sheets.map((s) => s.id)) : new Set());

  const rename = () => {
    if (!chosen.length) return showToast('Tick the sheets to rename first.');
    let n = 0;
    edit('Rename sheets', (p) => {
      for (const s of chosen) {
        const old = sheetName(p, s.id);
        let next = find ? old.split(find).join(replace) : old;
        if (prefix) next = prefix + next;
        if (next === old || !next.trim()) continue;
        n++;
        if (p.tables[s.id]) p.tables[s.id].name = next;
        if (p.analyses[s.id]) p.analyses[s.id].name = next;
        if (p.graphs[s.id]) p.graphs[s.id].name = next;
        if (p.layouts?.[s.id]) p.layouts[s.id].name = next;
        if (p.infos?.[s.id]) p.infos[s.id].name = next;
      }
    });
    showToast(n ? `Renamed ${n} sheet${n === 1 ? '' : 's'}.` : 'No name changed.');
  };

  const tag = (id: string) => {
    if (!chosen.length) return showToast('Tick the sheets to colour first.');
    edit('Colour sheets', (p) => {
      p.tags = { ...(p.tags ?? {}) };
      for (const s of chosen) {
        if (id) p.tags[s.id] = id;
        else delete p.tags[s.id];
      }
    });
    showToast(`${chosen.length} sheet${chosen.length === 1 ? '' : 's'} ${id ? 'tagged' : 'untagged'}.`);
  };

  const duplicate = () => {
    const ids = chosen.filter((s) => s.kind === 'table' || s.kind === 'graph' || s.kind === 'layout').map((s) => s.id);
    if (!ids.length) return showToast('Tick data tables, graphs or layouts to duplicate.');
    for (const id of ids) duplicateSheet(id);
    showToast(`Duplicated ${ids.length} sheet${ids.length === 1 ? '' : 's'}.`);
    setPicked(new Set());
  };

  const remove = () => {
    if (!chosen.length) return showToast('Tick the sheets to delete first.');
    const n = chosen.length;
    for (const s of chosen) deleteSheet(s.id);
    setPicked(new Set());
    showToast(`Deleted ${n} sheet${n === 1 ? '' : 's'}. Undo brings ${n === 1 ? 'it' : 'them'} back.`);
  };

  const runRepeat = () => {
    const tpl = project.analyses[repeat];
    const tplTable = tpl ? project.tables[tpl.tableId] : null;
    if (!tpl || !tplTable) return showToast('Pick the analysis to repeat.');
    const targets = tables.filter((s) => s.id !== tpl.tableId);
    if (!targets.length) return showToast('Tick the data tables to run it on.');
    let n = 0;
    for (const t of targets) {
      const table = project.tables[t.id];
      if (!table || table.kind !== tplTable.kind) continue;
      // Columns are matched by their place in the table, as when a saved method is applied.
      const idx = tpl.dataSetIds.map((id) => tplTable.dataSets.findIndex((d) => d.id === id)).filter((i) => i >= 0);
      const sets = idx.map((i) => table.dataSets[i]?.id).filter((x): x is Id => !!x);
      addAnalysis(tpl.type, table.id, sets.length ? sets : table.dataSets.map((d) => d.id), structuredClone(tpl.params), false);
      n++;
    }
    const skipped = targets.length - n;
    showToast(
      n
        ? `${tpl.name.replace(/ of .*$/, '')} run on ${n} table${n === 1 ? '' : 's'}.${skipped ? ` ${skipped} ${skipped === 1 ? 'is' : 'are'} a different kind of table and ${skipped === 1 ? 'was' : 'were'} left out.` : ''}`
        : 'Those tables are a different kind from the one the analysis came from.',
      n ? 'info' : 'error',
    );
    if (n) closeDialog();
  };

  return (
    <Modal title="Manage Sheets" onOk={closeDialog} okLabel="Done" onCancel={closeDialog} width={700}>
      <div className="form sheets-manage">
        <p className="muted">Tick the sheets, then use the buttons below. Everything here can be undone.</p>
        <div className="sheets-head">
          <button className="btn sm sheets-all" onClick={() => all(true)}>
            Tick all
          </button>
          <button className="btn sm sheets-none" onClick={() => all(false)}>
            Tick none
          </button>
          <span className="muted">{chosen.length} of {sheets.length} ticked</span>
        </div>
        <div className="sheets-list">
          {sheets.map((s) => (
            <label key={s.id} className="check-row sheet-row" data-sheet={s.id}>
              <input type="checkbox" checked={picked.has(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} />
              <span className="sheet-tag" style={{ background: tagColor(project.tags?.[s.id]) }} />
              <span className="sheet-name">{s.name}</span>
              <span className="muted small">{KIND_LABEL[s.kind as string]}</span>
            </label>
          ))}
        </div>
        <div className="side-head">Rename</div>
        <div className="pg sheets-rename">
          <label>
            Replace{' '}
            <input className="inp sm sheets-find" value={find} onChange={(e) => setFind(e.target.value)} placeholder="text to find" />
          </label>
          <label>
            with{' '}
            <input className="inp sm sheets-replace" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="new text" />
          </label>
          <label>
            and put{' '}
            <input className="inp sm sheets-prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="prefix" /> in front
          </label>
          <button className="btn sm sheets-rename-go" onClick={rename}>
            Rename ticked
          </button>
        </div>
        <div className="side-head">Colour tag</div>
        <div className="sheets-tags">
          {SHEET_TAGS.map((t) => (
            <button key={t.id || 'none'} className={`btn sm tag-btn tag-${t.id || 'none'}`} onClick={() => tag(t.id)}>
              <span className="sheet-tag" style={{ background: t.color, border: t.id ? 'none' : '1px solid #b7bec6' }} /> {t.label}
            </button>
          ))}
        </div>
        <div className="side-head">Duplicate or delete</div>
        <div className="sheets-actions">
          <button className="btn sm sheets-duplicate" onClick={duplicate}>
            Duplicate ticked
          </button>
          <button className="btn sm danger sheets-delete" onClick={remove}>
            Delete ticked
          </button>
        </div>
        <div className="side-head">Repeat an analysis on the ticked data tables</div>
        <div className="pg sheets-repeat">
          <select className="inp sheets-analysis" value={repeat} onChange={(e) => setRepeat(e.target.value)}>
            <option value="">Pick an analysis…</option>
            {analyses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <button className="btn sm sheets-repeat-go" onClick={runRepeat} disabled={!repeat}>
            Run it on {tables.length} table{tables.length === 1 ? '' : 's'}
          </button>
        </div>
        <p className="muted small">The columns are matched by their place in the table, as when a saved method is applied.</p>
      </div>
    </Modal>
  );
}
