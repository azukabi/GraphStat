// Dialogs added in version 0.13: Format Data Table, Preferences, Find and Replace, templates and methods.
import { useEffect, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, loadProject, showToast, useStore } from '../../model/store';
import type { Id, Project, YFormat } from '../../model/types';
import { Y_FORMAT_LABELS, convertTableFormat, graphTable } from '../../model/table';
import { DEFAULT_PREFS, prefs, setPrefs, type Prefs } from '../../model/prefs';
import { allSchemes } from '../../graph/schemes';
import { applyMethod, methodFromTable, templateProject, type Method } from '../../model/methods';
import { deserialize, serialize } from '../../file/io';
import { forgetResults } from '../../stats/engine';
import { newId } from '../../model/ids';
import { formatFor } from '../../graph/defaults';

/** Format Data Table: how Y values are entered (raw replicates or a summary) and how many replicates. */
export function FormatTableDialog({ tableId }: { tableId: Id }) {
  const table = useStore((s) => s.project.tables[tableId]);
  const [fmt, setFmt] = useState<YFormat>(table?.yFormat ?? 'raw');
  const [reps, setReps] = useState(table?.replicates ?? 1);
  const [xErr, setXErr] = useState(Array.isArray(table?.xErr));
  if (!table) return null;
  const canFormat = table.kind === 'column' || table.kind === 'xy' || table.kind === 'grouped';
  const ok = () => {
    if (canFormat && (fmt !== table.yFormat || (fmt === 'raw' && table.kind !== 'column' && reps !== (table.replicates ?? 1)))) {
      edit('Format data table', (p) => {
        p.tables[tableId] = convertTableFormat(p.tables[tableId] as typeof table, fmt, reps);
      });
    }
    if (table.kind === 'xy' && xErr !== Array.isArray(table.xErr))
      edit(xErr ? 'Add X error column' : 'Remove X error column', (p) => {
        const t = p.tables[tableId];
        if (xErr) t.xErr = [];
        else delete t.xErr;
      });
    closeDialog();
  };
  const lossy = table.yFormat !== 'raw' && fmt === 'raw';
  const toSummary = table.yFormat === 'raw' && fmt !== 'raw';
  return (
    <Modal title="Format Data Table" onOk={ok} onCancel={closeDialog} width={520}>
      {!canFormat ? (
        <p>This kind of table has one fixed layout. Column, XY and grouped tables can switch between raw values and summary data.</p>
      ) : (
        <div className="form format-table">
          {table.kind === 'xy' && (
            <>
              <div className="side-head">X values</div>
              <label className="radio-row">
                <input type="radio" name="xfmt" checked={!xErr} onChange={() => setXErr(false)} /> Numbers
              </label>
              <label className="radio-row">
                <input type="radio" name="xfmt" className="x-err-radio" checked={xErr} onChange={() => setXErr(true)} /> Numbers with error values to plot horizontal error bars
              </label>
              {!xErr && Array.isArray(table.xErr) && table.xErr.some((v) => v !== null) && <p className="warn-text">The X error values are removed (Undo brings them back).</p>}
            </>
          )}
          <div className="side-head">{table.kind === 'xy' ? 'Y values' : 'Subcolumns'}</div>
          <label className="radio-row">
            <input type="radio" name="tfmt" checked={fmt === 'raw'} onChange={() => setFmt('raw')} />{' '}
            {table.kind === 'column' ? Y_FORMAT_LABELS.raw : table.kind === 'xy' ? 'Enter Y values: one per point, or replicates side by side' : 'Enter replicate values side by side'}
          </label>
          {fmt === 'raw' && table.kind !== 'column' && (
            <label className="radio-row indent">
              Replicates:&nbsp;
              <select className="inp" value={reps} onChange={(e) => setReps(Number(e.target.value))} style={{ width: 80 }}>
                {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="radio-row">
            <input type="radio" name="tfmt" checked={fmt !== 'raw'} onChange={() => setFmt(fmt === 'raw' ? 'meanSDN' : fmt)} /> Enter and plot error values already calculated elsewhere
          </label>
          {fmt !== 'raw' && (
            <label className="radio-row indent">
              Enter:&nbsp;
              <select className="inp table-fmt" value={fmt} onChange={(e) => setFmt(e.target.value as YFormat)}>
                {(Object.keys(Y_FORMAT_LABELS) as YFormat[])
                  .filter((f) => f !== 'raw')
                  .map((f) => (
                    <option key={f} value={f}>
                      {Y_FORMAT_LABELS[f].replace(/^Enter /, '').replace(/^./, (c) => c.toUpperCase())}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {toSummary && <p className="muted">{table.kind === 'column' ? "Each column's values become its mean, SD and N" : "Each cell's replicates become their mean, SD and N"}, converted to the format chosen. Undo brings the values back.</p>}
          {lossy && <p className="warn-text">Going back to raw values keeps only each mean, as the first replicate. The error values and N are dropped (Undo brings them back).</p>}
          {!toSummary && !lossy && fmt !== 'raw' && fmt !== table.yFormat && <p className="muted">Values are converted where the numbers allow it, for example SD to SEM with N.</p>}
        </div>
      )}
    </Modal>
  );
}

/** Replace one data set on a graph with another, keeping its look (right-click a point or bar). */
export function ReplaceDataSetDialog({ graphId, dataSetId }: { graphId: Id; dataSetId: Id }) {
  const project = useStore((s) => s.project);
  const graph = project.graphs[graphId];
  const table = graph ? graphTable(project.tables, graph) : null;
  const options = table ? table.dataSets.filter((d) => !graph.dataSetIds.includes(d.id)) : [];
  const [pick, setPick] = useState(options[0]?.id ?? '');
  if (!graph || !table) return null;
  const old = table.dataSets.find((d) => d.id === dataSetId);
  const ok = () => {
    if (pick)
      edit('Replace data set', (p) => {
        const g = p.graphs[graphId];
        const i = g.dataSetIds.indexOf(dataSetId);
        if (i < 0) return;
        g.dataSetIds[i] = pick;
        g.formats[pick] = { ...(g.formats[dataSetId] ?? formatFor(i, g.colorScheme)) };
        if (g.formats[pick].legendText !== undefined) delete g.formats[pick].legendText;
      });
    closeDialog();
  };
  return (
    <Modal title="Replace Data Set" onOk={ok} okDisabled={!pick} onCancel={closeDialog} width={440}>
      {options.length === 0 ? (
        <p>Every data set of {table.name} is already on this graph. Add a data set column to the table, or drag another table onto the graph first.</p>
      ) : (
        <div className="form">
          <p>
            Replace <b>{old?.title ?? 'this data set'}</b> with:
          </p>
          <select className="inp replace-ds" size={Math.min(8, Math.max(3, options.length))} value={pick} onChange={(e) => setPick(e.target.value)} style={{ width: '100%' }}>
            {options.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
          <p className="muted">The new data set keeps the symbols, colors and position of the one it replaces.</p>
        </div>
      )}
    </Modal>
  );
}

const FONTS = ['Arial', 'Helvetica', 'Calibri', 'Verdana', 'Tahoma', 'Times New Roman', 'Georgia', 'Garamond', 'Courier New'];

/** Preferences: defaults for new graphs, how numbers show in results, and autosave. */
export function PreferencesDialog() {
  const [p, setP] = useState<Prefs>(prefs());
  const set = (x: Partial<Prefs>) => setP((o) => ({ ...o, ...x }));
  const ok = () => {
    setPrefs(p);
    // Results sheets read the number format when they draw; nudge them.
    useStore.setState((s) => ({ results: { ...s.results } }));
    closeDialog();
  };
  return (
    <Modal
      title="Preferences"
      onOk={ok}
      onCancel={closeDialog}
      width={520}
      extraButtons={
        <button className="btn" onClick={() => setP({ ...DEFAULT_PREFS })}>
          Restore Defaults
        </button>
      }
    >
      <div className="form prefs">
        <div className="side-head">New graphs</div>
        <label className="radio-row">
          Font&nbsp;
          <select className="inp sm pref-font" value={p.font} onChange={(e) => set({ font: e.target.value })}>
            {FONTS.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label className="radio-row">
          Size&nbsp;
          <select className="inp sm pref-size" value={p.graphScale} onChange={(e) => set({ graphScale: Number(e.target.value) })}>
            <option value={0.75}>Small (75%)</option>
            <option value={1}>Standard</option>
            <option value={1.25}>Large (125%)</option>
            <option value={1.5}>Extra large (150%)</option>
          </select>
        </label>
        <label className="radio-row">
          Color scheme&nbsp;
          <select className="inp sm pref-scheme" value={p.colorScheme} onChange={(e) => set({ colorScheme: e.target.value })}>
            <option value="">Built-in default</option>
            {allSchemes().map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name}
              </option>
            ))}
          </select>
        </label>
        <label className="radio-row">
          <input type="checkbox" checked={p.showTitle} onChange={(e) => set({ showTitle: e.target.checked })} /> Show the graph title
        </label>
        <div className="side-head">Appearance</div>
        <label className="radio-row">
          Theme&nbsp;
          <select className="inp sm pref-theme" value={p.theme} onChange={(e) => set({ theme: e.target.value as 'light' | 'dark' | 'system' })}>
            <option value="light">Light</option>
            <option value="dark">Dark (graphs stay white)</option>
            <option value="system">Same as the computer</option>
          </select>
        </label>
        <div className="side-head">Results</div>
        <label className="radio-row">
          <input type="checkbox" className="pref-explain" checked={p.explain} onChange={(e) => set({ explain: e.target.checked })} /> Show "How to read these results" notes
        </label>
        <label className="radio-row">
          Significant digits&nbsp;
          <select className="inp sm pref-digits" value={p.digits} onChange={(e) => set({ digits: Number(e.target.value) })}>
            {[3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="radio-row">
          P values&nbsp;
          <select className="inp sm" value={p.pDecimals} onChange={(e) => set({ pDecimals: Number(e.target.value) as 3 | 4 })}>
            <option value={4}>4 decimals (P&lt;0.0001)</option>
            <option value={3}>3 decimals (P&lt;0.001)</option>
          </select>
        </label>
        <div className="side-head">Files</div>
        <label className="radio-row">
          Autosave every&nbsp;
          <select className="inp sm pref-autosave" value={p.autosaveSec} onChange={(e) => set({ autosaveSec: Number(e.target.value) })}>
            <option value={0}>Off</option>
            {[15, 30, 60, 120, 300].map((n) => (
              <option key={n} value={n}>
                {n < 60 ? `${n} seconds` : `${n / 60} minute${n > 60 ? 's' : ''}`}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">Autosave keeps a recovery copy of unsaved work; your project file changes only when you save. Templates and saved methods are kept in the Graph stat settings folder.</p>
      </div>
    </Modal>
  );
}

/** Save the whole project, with or without its data, as a template for new projects. */
export function SaveTemplateDialog() {
  const project = useStore((s) => s.project);
  const [name, setName] = useState(project.title && project.title !== 'Untitled' ? project.title : 'My template');
  const [keep, setKeep] = useState(false);
  const ok = async () => {
    try {
      const saved = await window.gs.libraryWrite('template', name, serialize(templateProject(project, keep)));
      showToast(`Template "${saved}" saved. File > New Project from Template opens it.`);
      closeDialog();
    } catch (e) {
      showToast(`Could not save the template: ${(e as Error).message}`, 'error');
    }
  };
  return (
    <Modal title="Save Project as Template" onOk={() => void ok()} okDisabled={!name.trim() || project.order.length === 0} onCancel={closeDialog} width={460}>
      <div className="form">
        <label className="radio-row">
          Name&nbsp;
          <input className="inp tpl-name" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
        </label>
        <label className="radio-row">
          <input type="radio" checked={!keep} onChange={() => setKeep(false)} /> Empty the data tables (keep titles, analyses, graphs and layouts)
        </label>
        <label className="radio-row">
          <input type="radio" checked={keep} onChange={() => setKeep(true)} /> Keep the data as well
        </label>
      </div>
    </Modal>
  );
}

/** Save what was done to one data table (its analyses and graphs) as a method for other tables. */
export function SaveMethodDialog({ tableId }: { tableId: Id }) {
  const project = useStore((s) => s.project);
  const t = project.tables[tableId];
  const [name, setName] = useState(t ? `${t.name} method` : 'Method');
  if (!t) return null;
  const m = methodFromTable(project, tableId, name);
  const ok = async () => {
    try {
      const saved = await window.gs.libraryWrite('method', name, new TextEncoder().encode(JSON.stringify({ ...m, name })));
      showToast(`Method "${saved}" saved. Apply it to another table with Apply a Saved Method.`);
      closeDialog();
    } catch (e) {
      showToast(`Could not save the method: ${(e as Error).message}`, 'error');
    }
  };
  const none = m.analyses.length + m.graphs.length === 0;
  return (
    <Modal title="Save Analysis Method" onOk={() => void ok()} okDisabled={!name.trim() || none} onCancel={closeDialog} width={480}>
      <div className="form">
        <label className="radio-row">
          Name&nbsp;
          <input className="inp method-name" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
        </label>
        {none ? (
          <p>{t.name} has no analyses or graphs yet, so there is nothing to save.</p>
        ) : (
          <>
            <p>The method keeps what was done to {t.name}:</p>
            <ul className="method-list">
              {m.analyses.map((a, i) => (
                <li key={`a${i}`}>{a.name}</li>
              ))}
              {m.graphs.map((g, i) => (
                <li key={`g${i}`}>Graph: {g.graph.name}</li>
              ))}
            </ul>
            <p className="muted">Data sets are matched by position (first, second…) when the method is applied to another table.</p>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Pick a template (new project) or a method (apply to the table), or delete one. */
export function LibraryDialog({ kind, tableId }: { kind: 'template' | 'method'; tableId?: Id }) {
  const [items, setItems] = useState<{ name: string; mtime: number }[] | null>(null);
  const [pick, setPick] = useState('');
  const load = () =>
    void window.gs.libraryList(kind).then((l) => {
      setItems(l);
      setPick((p) => (l.some((x) => x.name === p) ? p : l[0]?.name ?? ''));
    });
  useEffect(load, [kind]);
  const table = useStore((s) => (tableId ? s.project.tables[tableId] : undefined));
  const allTables = useStore((s) => s.project.tables);
  // 0.22: apply one saved method to several tables of the same kind at once.
  const [others, setOthers] = useState<Set<string>>(new Set());
  const sameKind = table ? Object.values(allTables).filter((t) => t.id !== table.id && t.kind === table.kind) : [];
  const ok = async () => {
    if (!pick) return;
    try {
      const bytes = await window.gs.libraryRead(kind, pick);
      if (kind === 'template') {
        const p: Project = deserialize(bytes);
        p.id = newId();
        p.title = 'Untitled';
        forgetResults();
        loadProject(p, null);
        useStore.setState({ dirty: true });
        showToast(`New project from the template "${pick}". Type or paste your data into its tables.`);
      } else {
        const m = JSON.parse(new TextDecoder().decode(bytes)) as Method;
        if (m.kind !== 'graph-stat-method') throw new Error('not a Graph stat method');
        if (!tableId || !table) return;
        if (m.tableKind !== table.kind) {
          showToast(`This method was made for a ${m.tableKind} table, and ${table.name} is a ${table.kind} table.`, 'error');
          return;
        }
        const targets = [tableId, ...sameKind.filter((t) => others.has(t.id)).map((t) => t.id)];
        let na = 0;
        let ng = 0;
        for (const id of targets) {
          const r = applyMethod(m, id);
          na += r.analyses;
          ng += r.graphs;
        }
        showToast(`Applied "${pick}"${targets.length > 1 ? ` to ${targets.length} tables` : ''}: ${na} analys${na === 1 ? 'is' : 'es'} and ${ng} graph${ng === 1 ? '' : 's'}.`);
      }
      closeDialog();
    } catch (e) {
      showToast(`Could not open "${pick}": ${(e as Error).message}`, 'error');
    }
  };
  const title = kind === 'template' ? 'New Project from Template' : `Apply a Saved Method${table ? ` to ${table.name}` : ''}`;
  return (
    <Modal
      title={title}
      onOk={() => void ok()}
      okDisabled={!pick}
      onCancel={closeDialog}
      width={460}
      extraButtons={
        <button className="btn" disabled={!pick} onClick={() => void window.gs.libraryDelete(kind, pick).then(load)}>
          Delete
        </button>
      }
    >
      {items === null ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p>{kind === 'template' ? 'No templates yet. Open a project and choose Save Project as Template.' : 'No saved methods yet. Open a table with analyses and graphs and choose Save Analysis Method.'}</p>
      ) : (
        <select className="inp library-list" size={Math.min(10, Math.max(4, items.length))} value={pick} onChange={(e) => setPick(e.target.value)} onDoubleClick={() => void ok()} style={{ width: '100%' }}>
          {items.map((x) => (
            <option key={x.name} value={x.name}>
              {x.name} — {new Date(x.mtime).toLocaleDateString()}
            </option>
          ))}
        </select>
      )}
      {kind === 'method' && sameKind.length > 0 && (
        <div className="method-others">
          <div className="side-head">Also apply to</div>
          {sameKind.map((t) => (
            <label key={t.id} className="check-row">
              <input
                type="checkbox"
                className="method-other"
                checked={others.has(t.id)}
                onChange={(e) =>
                  setOthers((s) => {
                    const n = new Set(s);
                    if (e.target.checked) n.add(t.id);
                    else n.delete(t.id);
                    return n;
                  })
                }
              />{' '}
              {t.name}
            </label>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** Find and replace values, column titles and row titles in one data table or all of them. */
export function FindReplaceDialog({ tableId }: { tableId: Id | null }) {
  const project = useStore((s) => s.project);
  const [find, setFind] = useState('');
  const [repl, setRepl] = useState('');
  const [all, setAll] = useState(!tableId);
  const [titles, setTitles] = useState(true);
  const tables = Object.values(project.tables).filter((t) => all || t.id === tableId);
  const q = find.trim();
  const qNum = q !== '' && Number.isFinite(Number(q)) ? Number(q) : null;
  const textHit = (v: string | null | undefined) => !!v && q !== '' && v.trim().toLowerCase() === q.toLowerCase();
  let count = 0;
  for (const t of tables) {
    for (const ds of t.dataSets) {
      if (titles && textHit(ds.title)) count++;
      ds.sub.forEach((col) => col.forEach((v) => qNum !== null && v === qNum && count++));
      ds.text?.forEach((v) => textHit(v) && count++);
    }
    if (titles) t.rowTitles.forEach((v) => textHit(v) && count++);
    if (qNum !== null) t.x?.forEach((v) => v === qNum && count++);
  }
  const replaceAll = () => {
    const r = repl.trim();
    const rNum = r === '' ? null : Number.isFinite(Number(r)) ? Number(r) : undefined;
    edit('Replace', (p) => {
      for (const t0 of tables) {
        const t = p.tables[t0.id];
        for (const ds of t.dataSets) {
          if (titles && textHit(ds.title)) ds.title = r || ds.title;
          if (qNum !== null && rNum !== undefined) ds.sub = ds.sub.map((col) => col.map((v) => (v === qNum ? rNum : v)));
          if (qNum !== null && rNum === undefined && t.kind === 'multivar') {
            // A number replaced by text: multiple variables tables hold text in a cell of its own.
            const text = ds.text ?? Array<string | null>(t.rowCount).fill(null);
            ds.sub[0] = ds.sub[0].map((v, row) => (v === qNum ? ((text[row] = r), null) : v));
            ds.text = text;
          }
          if (ds.text)
            ds.text = ds.text.map((v, row) => {
              if (!textHit(v)) return v;
              if (typeof rNum === 'number') {
                ds.sub[0][row] = rNum;
                return null;
              }
              return r || null;
            });
        }
        if (titles) t.rowTitles = t.rowTitles.map((v) => (textHit(v) ? r || null : v));
        if (qNum !== null && rNum !== undefined && t.x) t.x = t.x.map((v) => (v === qNum ? rNum : v));
      }
    });
    showToast(`Replaced ${count} cell${count === 1 ? '' : 's'}.`);
    closeDialog();
  };
  return (
    <Modal title="Find and Replace" onOk={replaceAll} okLabel="Replace All" okDisabled={!count} onCancel={closeDialog} width={460}>
      <div className="form">
        <label className="radio-row">
          Find&nbsp;
          <input autoFocus className="inp find-text" value={find} onChange={(e) => setFind(e.target.value)} style={{ flex: 1 }} />
        </label>
        <label className="radio-row">
          Replace with&nbsp;
          <input className="inp replace-text" value={repl} onChange={(e) => setRepl(e.target.value)} style={{ flex: 1 }} placeholder="(empty = clear the cell)" />
        </label>
        <label className="radio-row">
          <input type="checkbox" checked={titles} onChange={(e) => setTitles(e.target.checked)} /> Also column titles and row titles
        </label>
        {tableId && (
          <label className="radio-row">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Search every data table, not only {project.tables[tableId]?.name}
          </label>
        )}
        <p className="find-count muted">{q === '' ? 'Type a number or text. Whole cells match: 5 finds 5 and 5.0, not 15.' : `${count} match${count === 1 ? '' : 'es'}.`}</p>
      </div>
    </Modal>
  );
}
