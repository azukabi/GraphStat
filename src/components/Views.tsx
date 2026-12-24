import { tagColor } from './dialogs/Stage27b';
import { useMemo, useEffect, useRef, useState } from 'react';
import { reimport } from '../file/links';
import { graphTable } from '../model/table';
import { filterCount, filterSummary, usable } from '../model/filters';
import { labelOf } from '../model/numbering';
import { graphDescription } from '../model/a11y';
import { SCHEMES, allSchemes, recentSchemeIds, userSchemes, type Scheme } from '../graph/schemes';
import { edit, openDialog, selectDrawing, setActive, setPicked, sheetKind, sheetName, useStore, showToast } from '../model/store';
import type { DataTable, Graph, Id, Project, SheetKind } from '../model/types';
import { formatResult } from '../model/format';
import { summarizeBatch } from '../stats/batch';
import { ColumnStats } from './ColumnStats';
import { onPrefs, prefs } from '../model/prefs';
import { interpret } from '../model/interpret';
import { analysisChecklist, methodsParagraph } from '../model/report';
import { AnyGraph } from '../graph/AnyGraph';
import { DrawLayer } from './DrawLayer';
import { Rulers } from './Rulers';
import { Volcano, type VolcanoPoint } from '../graph/Volcano';
import { ActualPredictedChart, BiplotChart, BlandAltmanChart, CorrMatrixChart, RocChart, ScreeChart, SpecChart, type SpecChartData } from '../graph/ResultCharts';
import { graphCurves } from '../graph/fits';
import { graphBrackets } from '../graph/stars';
import { describePoints, excludePoints, labelPoints, pointsInBox, unlabelPoints, type PointRef } from '../graph/pointSelect';
import { Y_FORMAT_LABELS } from '../model/table';
import { DataGrid } from './DataGrid';
import { addTableToGraph, exportResultsXlsx, graphResultTable, runCommand } from '../actions';
import { analysisName } from '../model/analyses';

// ---------------- navigator ----------------
/** Move a sheet to the place of another in the project's order (drag in the navigator, 0.20). */
export function moveSheet(from: Id, before: Id) {
  edit('Reorder sheets', (p) => {
    const i = p.order.indexOf(from);
    const j = p.order.indexOf(before);
    if (i < 0 || j < 0) return;
    p.order.splice(i, 1);
    // Dragged down: land after the target; dragged up: before it. So any position can be reached.
    p.order.splice(p.order.indexOf(before) + (i < j ? 1 : 0), 0, from);
  });
}

function NavItem({ id, project, icon }: { id: Id; project: Project; icon: string }) {
  const active = useStore((s) => s.active);
  const status = useStore((s) => s.results[id]?.status);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dropHere, setDropHere] = useState(false);
  const name = sheetName(project, id);
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent<string>).detail === id && setRenaming(name);
    window.addEventListener('gs-rename', on);
    return () => window.removeEventListener('gs-rename', on);
  }, [id, name]);
  const commit = () => {
    const n = renaming?.trim();
    if (n && n !== name)
      edit('Rename sheet', (p) => {
        if (p.tables[id]) p.tables[id].name = n;
        if (p.analyses[id]) p.analyses[id].name = n;
        if (p.graphs[id]) p.graphs[id].name = n;
        if (p.layouts?.[id]) p.layouts[id].name = n;
        if (p.infos?.[id]) p.infos[id].name = n;
        if (p.scripts?.[id]) p.scripts[id].name = n;
      });
    setRenaming(null);
  };
  return (
    <div
      className={`nav-item ${active === id ? 'on' : ''}${dropHere ? ' drop-before' : ''}`}
      data-sheet={id}
      role="option"
      aria-selected={active === id}
      tabIndex={active === id ? 0 : -1}
      onKeyDown={(e) => {
        // Up and down move between sheets, Enter and Space open one, F2 renames it (0.31).
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const all = [...document.querySelectorAll<HTMLElement>('.navigator .nav-item')];
          const here = all.findIndex((el) => el.dataset.sheet === id);
          const next = all[here + (e.key === 'ArrowDown' ? 1 : -1)];
          if (next?.dataset.sheet) {
            setActive(next.dataset.sheet);
            next.focus();
          }
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setActive(id);
        } else if (e.key === 'F2') {
          e.preventDefault();
          setRenaming(name);
        }
      }}
      onClick={() => setActive(id)}
      onDoubleClick={() => setRenaming(name)}
      title={project.tables[id] ? 'Double-click to rename. Drag onto a graph to add its data sets, or up and down to reorder.' : project.graphs[id] ? 'Double-click to rename. Drag onto a layout to place it, or up and down to reorder.' : 'Double-click to rename. Drag up and down to reorder.'}
      draggable={renaming === null}
      onDragStart={(e) => {
        if (project.tables[id] || project.graphs[id]) e.dataTransfer.setData(project.tables[id] ? 'application/x-gs-table' : 'application/x-gs-graph', id);
        e.dataTransfer.setData(`application/x-gs-sheet-${sheetKind(project, id)}`, id);
        e.dataTransfer.effectAllowed = 'copyMove';
      }}
      onDragOver={(e) => {
        // Reorder sheets within their section (0.20).
        if (!e.dataTransfer.types.includes(`application/x-gs-sheet-${sheetKind(project, id)}`)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDropHere(true);
      }}
      onDragLeave={() => setDropHere(false)}
      onDrop={(e) => {
        const from = e.dataTransfer.getData(`application/x-gs-sheet-${sheetKind(project, id)}`);
        setDropHere(false);
        if (!from || from === id) return;
        e.preventDefault();
        moveSheet(from, id);
      }}
    >
      {project.tags?.[id] && <span className="nav-tag" style={{ background: tagColor(project.tags[id]) }} title="Colour tag" />}
      <span className={`nav-icon ${icon}`} />
      {renaming !== null ? (
        <input autoFocus className="nav-input" value={renaming} onChange={(e) => setRenaming(e.target.value)} onBlur={commit} onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setRenaming(null);
          e.stopPropagation();
        }} />
      ) : (
        <span className="nav-name">{name}</span>
      )}
      {!!project.notes?.[id] && <span className="nav-note" title={project.notes[id].slice(0, 200)} />}
      {status === 'error' && <span className="nav-badge err" title="This analysis could not run">!</span>}
      {status === 'running' && <span className="nav-badge run" title="Calculating" />}
    </div>
  );
}

export function Navigator() {
  const project = useStore((s) => s.project);
  const kinds: { kind: SheetKind; label: string; icon: string }[] = [
    { kind: 'table', label: 'Data tables', icon: 'i-table' },
    { kind: 'analysis', label: 'Results', icon: 'i-results' },
    { kind: 'graph', label: 'Graphs', icon: 'i-graph' },
    { kind: 'layout', label: 'Layouts', icon: 'i-layout' },
    { kind: 'script', label: 'Scripts', icon: 'i-results' },
    { kind: 'info', label: 'Project info', icon: 'i-info' },
  ];
  return (
    <nav className="navigator" role="listbox" aria-label="Project sheets">
      <div className="nav-project">{project.title}</div>
      {kinds.map((k) => {
        const ids = project.order.filter((id) => sheetKind(project, id) === k.kind);
        return (
          <div key={k.kind} className="nav-section">
            <div className="nav-head">
              {k.label}
              <span className="nav-count">{ids.length}</span>
            </div>
            {ids.map((id) => (
              <NavItem key={id} id={id} project={project} icon={k.icon} />
            ))}
            {ids.length === 0 && (
              <div className="nav-empty">
                {k.kind === 'table' ? (
                  <button className="link" onClick={() => openDialog({ kind: 'newTable' })}>
                    + New data table
                  </button>
                ) : k.kind === 'analysis' ? (
                  'Click Analyze to add one'
                ) : k.kind === 'script' ? (
                  <button className="link new-script" onClick={() => runCommand('insert.script')}>
                    + New script
                  </button>
                ) : k.kind === 'info' ? (
                  <button className="link" onClick={() => runCommand('insert.info')}>
                    + New info sheet
                  </button>
                ) : k.kind === 'layout' ? (
                  <button className="link" onClick={() => runCommand('insert.layout')}>
                    + New layout
                  </button>
                ) : (
                  'Made with each table'
                )}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

// ---------------- toolbar ----------------
export interface MenuItem {
  label?: string;
  /** A small heading inside the menu. */
  head?: boolean;
  cmd?: string;
  swatches?: string[];
  sep?: boolean;
}

/** Recently used and the user's own schemes first, then "More color schemes", then the dialogs. */
export function schemeItems(): MenuItem[] {
  const item = (sc: Scheme) => ({ label: sc.name, cmd: `change.scheme:${sc.id}`, swatches: sc.colors });
  const recent = recentSchemeIds()
    .map((id) => allSchemes().find((x) => x.id === id))
    .filter((x): x is Scheme => !!x);
  const mine = userSchemes().filter((x) => !recent.some((r) => r.id === x.id));
  const top = [...recent, ...mine];
  return [
    ...(recent.length ? [{ head: true, label: 'Recently used' }, ...recent.map(item)] : []),
    ...(mine.length ? [{ head: true, label: 'Your color schemes' }, ...mine.map(item)] : []),
    ...(top.length ? [{ head: true, label: 'More color schemes' }] : []),
    ...SCHEMES.filter((x) => !top.some((t) => t.id === x.id)).map(item),
    { sep: true },
    { label: 'Browse Color Schemes…', cmd: 'change.colorScheme' },
    { label: 'Define Color Scheme…', cmd: 'change.defineScheme' },
    { sep: true },
    { label: 'Colour-blind Check…', cmd: 'view.cvd:deutan' },
  ];
}

export const OBJECT_COLORS: MenuItem[] = ['#222222', '#ffffff', '#d62728', '#1f77b4', '#2ca02c', '#ff7f0e', '#9467bd', '#7f7f7f'].map((c) => ({
  label: { '#222222': 'Black', '#ffffff': 'White', '#d62728': 'Red', '#1f77b4': 'Blue', '#2ca02c': 'Green', '#ff7f0e': 'Orange', '#9467bd': 'Purple', '#7f7f7f': 'Gray' }[c],
  cmd: `text.color:${c}`,
  swatches: [c],
}));

export function EngineStatus() {
  const engine = useStore((s) => s.engine);
  if (engine.status === 'ready')
    return (
      <div className="engine ok dot" title="Statistics engine ready" aria-label="Statistics engine ready">
        ●
      </div>
    );
  if (engine.status === 'error')
    return (
      <div className="engine err" title={engine.message}>
        Statistics engine failed to start
      </div>
    );
  return <div className="engine loading">Starting statistics engine…</div>;
}

// ---------------- sheets ----------------
export function TableSheet({ id }: { id: Id }) {
  const table = useStore((s) => s.project.tables[id]);
  if (!table) return null;
  return (
    <div className="sheet">
      <div className="sheet-head">
        <h2>{table.name}</h2>
        <span className="muted">
          {table.kind === 'xy'
            ? `XY table · ${table.yFormat === 'raw' ? `${table.replicates ?? 1} Y value${(table.replicates ?? 1) > 1 ? 's' : ''} per point` : Y_FORMAT_LABELS[table.yFormat]}`
            : table.kind === 'nested'
              ? `Nested table · ${table.replicates ?? 1} subjects per treatment, one subcolumn per subject`
            : table.kind === 'multivar'
              ? 'Multiple variables table · each row is a case, each column a variable'
            : table.kind === 'parts'
              ? 'Parts of a total · each row is a part, each column a whole'
              : table.kind === 'contingency'
              ? 'Contingency table · counts: each row is a group, each column an outcome'
              : table.kind === 'survival'
                ? 'Survival table · X is the time; enter 1 for an event (death) or 0 for censored, one subject per row'
                : table.kind === 'grouped'
              ? `Grouped table · ${table.yFormat === 'raw' ? `${table.replicates ?? 1} replicate${(table.replicates ?? 1) > 1 ? 's' : ''} per cell` : Y_FORMAT_LABELS[table.yFormat]}`
              : `Column table · ${Y_FORMAT_LABELS[table.yFormat]}`}
        </span>
        {(table.kind === 'column' || table.kind === 'xy' || table.kind === 'grouped') && (
          <button className="btn small" onClick={() => runCommand('table.format')} title="Raw replicates or mean with SD, SEM or %CV and N">
            Format Data Table…
          </button>
        )}
        {table.link && (
          <span className="link-bar" title={table.link.path}>
            Linked to {table.link.path.split(/[\\/]/).pop()}
            <button className="btn small link-now" onClick={() => reimport(table.id)}>
              Re-import now
            </button>
            <button
              className="btn small"
              onClick={() =>
                edit('Unlink data file', (p) => {
                  delete p.tables[table.id].link;
                })
              }
            >
              Unlink
            </button>
          </span>
        )}
        <span style={{ flex: 1 }} />
        {table.yFormat === 'raw' && table.kind !== 'contingency' && table.kind !== 'survival' && (
          <button className={`btn small col-stats-btn ${table.showStats ? 'on' : ''}`} onClick={() => runCommand('view.colStats')} title="Show N, mean, SD, SEM, median and range of each column under the table">
            Column statistics
          </button>
        )}
        <span className="muted small">Type or paste values. Double-click a column title to rename it. {navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+'}Shift+E excludes values.</span>
      </div>
      <DataGrid table={table} />
      {table.showStats && <ColumnStats table={table} />}
    </div>
  );
}

export function ResultsSheet({ id }: { id: Id }) {
  const analysis = useStore((s) => s.project.analyses[id]);
  const own = useStore((s) => s.results[id]);
  const allResults = useStore((s) => s.results);
  const project = useStore((s) => s.project);
  const isBatch = analysis?.type === 'batchSummary';
  const res = useMemo(
    () => (isBatch ? summarizeBatch(project, allResults, (analysis!.params.ids as string[]) ?? []) : own),
    [isBatch, project, allResults, analysis, own],
  );
  const engine = useStore((s) => s.engine);
  const table = useStore((s) => (analysis ? s.project.tables[analysis.tableId] : undefined));
  const [tab, setTab] = useState(0);
  const [explain, setExplain] = useState(prefs().explain);
  const [openNote, setOpenNote] = useState(true);
  useEffect(() => onPrefs(() => setExplain(prefs().explain)), []);
  const notes = useMemo(() => (analysis && !isBatch && res?.status === 'ok' ? interpret(analysis, res.result?.values as Record<string, unknown> | undefined) : []), [analysis, res]);
  const checks = useMemo(() => (analysis && !isBatch ? analysisChecklist(analysis, table) : []), [analysis, table, isBatch]);
  const [version, setVersion] = useState('');
  useEffect(() => void window.gs.info().then((i) => setVersion(i.version)), []);
  const [openChecks, setOpenChecks] = useState<boolean | null>(null);
  const [openMethods, setOpenMethods] = useState(false);
  // Long result tables (such as the cleaned data of a 100,000-row table) are shown in pages (0.18).
  const [rowLimit, setRowLimit] = useState(1000);
  useEffect(() => setRowLimit(1000), [id, tab]);
  if (!analysis) return null;
  const warns = checks.filter((c) => c.level === 'warn').length;
  const showChecks = openChecks ?? warns > 0;
  const methods = !isBatch ? methodsParagraph(analysis, table, version || '') : '';
  const tabs = res?.result?.tabs ?? [];
  const ti = Math.min(tab, tabs.length - 1);
  const t = tabs[ti];
  const span = t ? Math.max(t.columns.length, ...t.rows.slice(0, 5000).map((x) => 1 + (x.cells?.length ?? 0))) : 1;
  return (
    <div className="sheet">
      <div className="sheet-head">
        <h2>{analysis.name}</h2>
        <NumberChip id={id} />
        <span className="muted">from {table?.name ?? 'a deleted table'}</span>
        {table && usable(analysis.filter) && (
          <button className="btn sm filter-note" onClick={() => openDialog({ kind: 'rowFilter', analysisId: id })}>
            {filterCount(table, analysis.filter).kept} of {filterCount(table, analysis.filter).total} rows: {filterSummary(table, analysis.filter)}
          </button>
        )}
        <span style={{ flex: 1 }} />
        {isBatch ? (
          <button className="btn" onClick={() => exportResultsXlsx([id, ...((analysis.params.ids as string[]) ?? [])])}>
            Export to Excel…
          </button>
        ) : (
          <button className="btn" onClick={() => openDialog({ kind: 'params', analysisId: id })}>
            Parameters…
          </button>
        )}
        {table && (
          <button className="btn" onClick={() => setActive(table.id)}>
            Go to data
          </button>
        )}
        {res?.status === 'ok' && !!res.result?.values?.table && (
          <button className="btn primary" data-testid="graph-results" title="Make a new data table from these results, with its own graph" onClick={() => graphResultTable(id)}>
            {analysis.type === 'outliers' ? 'New table without the outliers' : 'Graph these results'}
          </button>
        )}
      </div>
      {tabs.length > 1 && (
        <div className="res-tabs">
          {tabs.map((x, i) => (
            <button key={i} className={`tab ${i === ti ? 'on' : ''}`} onClick={() => setTab(i)}>
              {x.title}
            </button>
          ))}
        </div>
      )}
      {explain && notes.length > 0 && (
        <div className={`explain-box ${openNote ? 'open' : ''}`}>
          <button className="explain-head" onClick={() => setOpenNote(!openNote)} title="Switch these notes off in Edit > Preferences">
            {openNote ? '▾' : '▸'} How to read these results
          </button>
          {openNote && (
            <ul>
              {notes.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!isBatch && checks.length > 0 && (
        <div className={`checklist-box ${showChecks ? 'open' : ''}`}>
          <button className="explain-head checklist-head" onClick={() => setOpenChecks(!showChecks)}>
            {showChecks ? '▾' : '▸'} Check this analysis{warns ? ` (${warns} warning${warns === 1 ? '' : 's'})` : ''}
          </button>
          {showChecks && (
            <ul>
              {checks.map((c, i) => (
                <li key={i} className={`chk chk-${c.level}`}>
                  <span className="chk-mark">{c.level === 'ok' ? '✓' : c.level === 'warn' ? '!' : 'i'}</span>
                  {c.text}
                  {c.fix && (
                    <button
                      className="btn small chk-fix"
                      onClick={() => {
                        const f = c.fix!;
                        if (f.cmd) return runCommand(f.cmd);
                        edit(f.label, (p) => {
                          const an = p.analyses[analysis.id];
                          if (!an) return;
                          const before = table ? analysisName(an.type, table, an.params) : '';
                          an.params = { ...an.params, ...f.params };
                          if (table && before && an.name.startsWith(before)) an.name = analysisName(an.type, table, an.params) + an.name.slice(before.length);
                        });
                        showToast(`${f.label.replace(/^Use /, 'Now using ')}.`);
                      }}
                    >
                      {c.fix.label}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {methods && (
        <div className={`methods-box ${openMethods ? 'open' : ''}`}>
          <button className="explain-head methods-head" onClick={() => setOpenMethods(!openMethods)}>
            {openMethods ? '▾' : '▸'} Methods paragraph
          </button>
          {openMethods && (
            <div className="methods-body">
              <p className="methods-text">{methods}</p>
              <button className="btn methods-copy" onClick={() => void navigator.clipboard.writeText(methods).then(() => showToast('Methods paragraph copied.'))}>
                Copy
              </button>
            </div>
          )}
        </div>
      )}
      <div className="results">
        {engine.status === 'loading' && !res && <p className="muted">Starting the statistics engine… results appear in a moment.</p>}
        {res?.status === 'error' && <div className="res-error">{res.error}</div>}
        {t?.chart === 'volcano' && Array.isArray(res?.result?.values?.volcano) && (
          <div className="graph-page">
            <Volcano points={res!.result!.values!.volcano as VolcanoPoint[]} xTitle={String(res?.result?.values?.volcanoTitle ?? 'Difference')} />
          </div>
        )}
        {t?.chart === 'roc' && Array.isArray(res?.result?.values?.curve) && (
          <div className="graph-page">
            <RocChart curve={res!.result!.values!.curve as { fpr: number; tpr: number }[]} area={Number(res?.result?.values?.area)} />
          </div>
        )}
        {t?.chart === 'blandAltman' && Array.isArray(res?.result?.values?.points) && (
          <div className="graph-page">
            <BlandAltmanChart
              points={res!.result!.values!.points as { x: number; y: number }[]}
              bias={Number(res?.result?.values?.bias)}
              loaLow={Number(res?.result?.values?.loaLow)}
              loaHigh={Number(res?.result?.values?.loaHigh)}
              yTitle={String(res?.result?.values?.yTitle ?? 'Difference')}
              prop={(res?.result?.values?.propBias as { slope: number; intercept: number; p: number } | null) ?? null}
              loaCI={(res?.result?.values?.loaCI as number[] | null) ?? null}
            />
          </div>
        )}
        {t?.chart === 'corrMatrix' && Array.isArray(res?.result?.values?.r) && (
          <div className="graph-page">
            <CorrMatrixChart names={res!.result!.values!.names as string[]} r={res!.result!.values!.r as (number | null)[][]} />
          </div>
        )}
        {t?.chart === 'actualPredicted' && Array.isArray(res?.result?.values?.points) && (
          <div className="graph-page">
            <ActualPredictedChart points={res!.result!.values!.points as { x: number; y: number }[]} yTitle={String(res?.result?.values?.yTitle ?? 'Y')} />
          </div>
        )}
        {t?.chart === 'scree' && Array.isArray(res?.result?.values?.eigenvalues) && (
          <div className="graph-page">
            <ScreeChart eigenvalues={res!.result!.values!.eigenvalues as number[]} parallel={res!.result!.values!.parallel as number[] | null} selected={Number(res?.result?.values?.selected ?? 0)} />
          </div>
        )}
        {t?.chart === 'biplot' && Array.isArray(res?.result?.values?.scores) && (
          <div className="graph-page">
            <BiplotChart
              scores={res!.result!.values!.scores as number[][]}
              loadings={res!.result!.values!.loadings as number[][]}
              names={res!.result!.values!.names as string[]}
              proportion={res!.result!.values!.proportion as number[]}
            />
          </div>
        )}
        {t && typeof t.chart === 'object' && (
          <div className="graph-page">
            <SpecChart spec={t.chart as unknown as SpecChartData} xTitle={typeof (t as { xTitle?: unknown }).xTitle === 'string' ? (t as unknown as { xTitle: string }).xTitle : table?.kind === 'xy' ? table.xTitle ?? 'X' : 'Value'} />
          </div>
        )}
        {t && (!t.chart || typeof t.chart === 'object') && !(t.chart && t.rows.length === 0) && (
          <table className={`res-table ${res?.status === 'running' ? 'running' : ''}`}>
            <thead>
              <tr>
                {t.columns.map((c, i) => (
                  <th key={i}>{i === 0 ? t.title : c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.slice(0, rowLimit).map((r, i) =>
                r.section ? (
                  <tr key={i} className="res-section">
                    {r.cells?.length ? (
                      <>
                        <td>{r.label}</td>
                        {r.cells.map((c, j) => (
                          <td key={j}>{formatResult(r, c, j)}</td>
                        ))}
                      </>
                    ) : (
                      <td colSpan={span}>{r.label}</td>
                    )}
                  </tr>
                ) : (
                  <tr key={i}>
                    <td className="res-label" style={{ paddingLeft: 12 + (r.indent ?? 0) * 16 }}>
                      {r.label}
                    </td>
                    {r.cells.map((c, j) => (
                      <td key={j} className={typeof c === 'number' ? 'num' : ''}>
                        {formatResult(r, c, j)}
                        {j === starCell(r) && r.stars && <span className="res-stars"> {r.stars}</span>}
                      </td>
                    ))}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        )}
        {t && t.rows.length > rowLimit && (
          <div className="res-more">
            Showing the first {rowLimit.toLocaleString()} of {t.rows.length.toLocaleString()} rows.{' '}
            <button className="btn" onClick={() => setRowLimit(rowLimit + 5000)}>
              Show {Math.min(5000, t.rows.length - rowLimit).toLocaleString()} more
            </button>{' '}
            Export to Excel for all of them.
          </div>
        )}
        {res?.status === 'ok' && (
          <p className="muted small res-note">Results update by themselves when you change the data. Values use {prefs().digits} significant digits (Preferences changes this).</p>
        )}
      </div>
    </div>
  );
}

/** 0.31: the sheet's figure or table number, when the project is numbered. */
export function NumberChip({ id }: { id: Id }) {
  const project = useStore((s) => s.project);
  const label = labelOf(project, id);
  if (!label) return null;
  return (
    <button className="btn sm num-chip" title="Figure and table numbers follow the order of the sheets" onClick={() => openDialog({ kind: 'numbering' })}>
      {label}
    </button>
  );
}

export function GraphSheet({ id }: { id: Id }) {
  const graph = useStore((s) => s.project.graphs[id]);
  const allTables = useStore((s) => s.project.tables);
  const table = useMemo(() => (graph ? graphTable(allTables, graph) : undefined), [allTables, graph]);
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ ds: string; x: number; y: number; row?: number } | null>(null);
  const [graphSel, setGraphSel] = useState(false);
  const [labelEdit, setLabelEdit] = useState<LabelEditState | null>(null);
  const [dropping, setDropping] = useState(false);
  // Drawing a box around points (0.28): the box while it is dragged, then what fell inside it.
  const [band, setBand] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [pick, setPick] = useState<{ refs: PointRef[]; left: number; top: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const rulers = useStore((s) => s.rulers);
  const tool = useStore((s) => s.tool);
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  if (!graph || !table) return null;
  const brackets = graphBrackets(project, results, graph);
  return (
    <div className="sheet">
      <div className="sheet-head">
        <h2>{graph.name}</h2>
        <NumberChip id={id} />
        <span className="muted">from {table.name}</span>
        {usable(graph.filter) && project.tables[graph.tableId] && (
          <button className="btn sm filter-note" onClick={() => openDialog({ kind: 'rowFilter', graphId: id })}>
            {filterCount(project.tables[graph.tableId], graph.filter).kept} of {filterCount(project.tables[graph.tableId], graph.filter).total} rows: {filterSummary(project.tables[graph.tableId], graph.filter)}
          </button>
        )}
        <span style={{ flex: 1 }} />
        <span className="muted small">{table.kind === 'survival' ? 'Click a curve to select it' : table.kind !== 'column' ? 'Click a data set to select it' : 'Click a column to select it'}, double-click to format it. Click a title, axis label or legend to type over it. Hold Shift and drag a box around points to find their rows.</span>
      </div>
      <div className="graph-canvas" onClick={() => {
        setSelected(null);
        selectDrawing(null);
        setGraphSel(false);
      }} onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ ds: '', x: e.clientX, y: e.clientY });
      }}>
        <div className="graph-page">
          <div
            ref={wrapRef}
            className={`graph-wrap${dropping ? ' drop-target' : ''}`}
            role="img"
            aria-label={graphDescription(graph, table)}
            onMouseDown={(e) => {
              // A significance bracket can be dragged where it reads best (0.30); the move is kept with the graph.
              const br = (e.target as Element).closest('[data-br]') as SVGGElement | null;
              if (br && !e.shiftKey && e.button === 0 && tool === 'select' && graph) {
                e.preventDefault();
                e.stopPropagation();
                const key = br.getAttribute('data-br')!;
                const was = graph.stars?.moved?.[key] ?? { dx: 0, dy: 0 };
                const m = (br as SVGGraphicsElement).getScreenCTM();
                const scale = m ? Math.hypot(m.a, m.b) || 1 : 1;
                const sx = e.clientX;
                const sy = e.clientY;
                let dx = was.dx;
                let dy = was.dy;
                const move = (mv: MouseEvent) => {
                  dx = was.dx + (mv.clientX - sx) / scale;
                  dy = was.dy + (mv.clientY - sy) / scale;
                  br.setAttribute('transform', `translate(${dx},${dy})`);
                };
                const up = () => {
                  window.removeEventListener('mousemove', move);
                  window.removeEventListener('mouseup', up);
                  edit('Move bracket', (p) => {
                    const g = p.graphs[graph.id];
                    if (!g.stars) return;
                    g.stars.moved = { ...(g.stars.moved ?? {}), [key]: { dx: Math.round(dx), dy: Math.round(dy) } };
                  });
                };
                window.addEventListener('mousemove', move);
                window.addEventListener('mouseup', up);
                return;
              }
              // Shift and drag draws a box around points, to find their rows, label them or leave them out.
              if (!e.shiftKey || e.button !== 0) return;
              const wrap = e.currentTarget.getBoundingClientRect();
              e.preventDefault();
              e.stopPropagation();
              setPick(null);
              const x0 = e.clientX - wrap.left;
              const y0 = e.clientY - wrap.top;
              setBand({ x0, y0, x1: x0, y1: y0 });
              const move = (m: MouseEvent) => setBand({ x0, y0, x1: m.clientX - wrap.left, y1: m.clientY - wrap.top });
              const up = (m: MouseEvent) => {
                window.removeEventListener('mousemove', move);
                window.removeEventListener('mouseup', up);
                setBand(null);
                const box = {
                  left: Math.min(e.clientX, m.clientX),
                  right: Math.max(e.clientX, m.clientX),
                  top: Math.min(e.clientY, m.clientY),
                  bottom: Math.max(e.clientY, m.clientY),
                };
                const el = wrapRef.current;
                if (!el) return;
                const refs = pointsInBox(el, box);
                if (!refs.length) {
                  showToast('No points in the box. Hold Shift and drag around the points you mean.');
                  return;
                }
                setPicked({ tableId: table.id, rows: [...new Set(refs.map((r) => r.row))] });
                setPick({ refs, left: box.right - wrap.left + 6, top: box.top - wrap.top });
              };
              window.addEventListener('mousemove', move);
              window.addEventListener('mouseup', up);
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('application/x-gs-table')) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              if (!dropping) setDropping(true);
            }}
            onDragLeave={() => setDropping(false)}
            onDrop={(e) => {
              const tid = e.dataTransfer.getData('application/x-gs-table');
              setDropping(false);
              if (!tid || !graph) return;
              e.preventDefault();
              addTableToGraph(graph.id, tid);
            }}
            onClickCapture={(e) => {
              // Click a graph title, axis label or legend text to type over it (Select tool).
              if ((e.target as Element).closest('[data-dragged]')) {
                e.stopPropagation();
                return;
              }
              const el = (e.target as Element).closest('[data-edit]');
              if (!el || tool !== 'select') return;
              e.stopPropagation();
              e.preventDefault();
              const wrap = e.currentTarget.getBoundingClientRect();
              const r = el.getBoundingClientRect();
              const key = el.getAttribute('data-edit')!;
              // The text is typed over in place, in the label's own font and size, with no box around it.
              const cs = getComputedStyle(el);
              const m = (el as SVGGraphicsElement).getScreenCTM?.();
              const scale = m ? Math.hypot(m.a, m.b) || 1 : 1;
              const fontSize = parseFloat(el.getAttribute('font-size') || cs.fontSize) * scale;
              const vertical = /rotate\(\s*-?90/.test(el.getAttribute('transform') || '') || r.height > r.width * 1.5;
              el.classList.add('gs-editing');
              setLabelEdit({ key, left: r.left - wrap.left, top: r.top - wrap.top, width: r.width, height: r.height, value: labelValue(graph, table, key), fontSize, fontWeight: cs.fontWeight, fontFamily: cs.fontFamily, fontStyle: cs.fontStyle, vertical, el });
            }}
            onClick={(e) => {
              // With the Select tool, a click on the graph outside its data selects the whole graph, to resize it.
              const t = e.target as Element;
              if (tool !== 'select' || t.closest('.gs-ds') || t.closest('.drawing') || t.closest('.graph-resizer')) return;
              e.stopPropagation();
              setSelected(null);
              selectDrawing(null);
              setGraphSel(true);
            }}
          >
          <AnyGraph
            graph={graph}
            table={table}
            brackets={brackets}
            fits={graphCurves(project, results, graph)}
            events={{
              selected,
              onDataSet: (dsId, double) => {
                setSelected(dsId);
                if (double) openDialog({ kind: 'formatGraph', graphId: id, dataSetId: dsId });
              },
              onAxis: (axis) => openDialog({ kind: 'formatAxes', graphId: id, tab: axis === 'title' ? 'titles' : axis }),
              onContext: (dsId, x, y, row) => {
                setSelected(dsId);
                setMenu({ ds: dsId, x, y, row });
              },
            }}
          />
          <DrawLayer graph={graph} />
          {rulers && <Rulers graph={graph} />}
          {graphSel && tool === 'select' && <GraphResizer graph={graph} />}
          {labelEdit && <LabelEditor graphId={id} state={labelEdit} onClose={() => setLabelEdit(null)} />}
          {band && (
            <div
              className="pick-band"
              style={{ left: Math.min(band.x0, band.x1), top: Math.min(band.y0, band.y1), width: Math.abs(band.x1 - band.x0), height: Math.abs(band.y1 - band.y0) }}
            />
          )}
          {pick && (
            <div className="pick-menu" style={{ left: pick.left, top: pick.top }} onClick={(e) => e.stopPropagation()}>
              <div className="pick-head">{describePoints(pick.refs, table.rowTitles)}</div>
              <button
                className="mi pick-show"
                onClick={() => {
                  setPicked({ tableId: table.id, rows: [...new Set(pick.refs.map((r) => r.row))] });
                  setActive(table.id);
                  setPick(null);
                }}
              >
                Show these rows in the table
              </button>
              <button
                className="mi pick-label"
                onClick={() => {
                  labelPoints(id, table.id, pick.refs);
                  setPick(null);
                }}
              >
                Label them on the graph
              </button>
              <button
                className="mi pick-unlabel"
                onClick={() => {
                  unlabelPoints(id, pick.refs);
                  setPick(null);
                }}
              >
                Take the labels off
              </button>
              <button
                className="mi pick-exclude"
                onClick={() => {
                  excludePoints(table.id, pick.refs);
                  showToast('Excluded: the values stay in the table and are left out of the analyses and graphs.');
                  setPick(null);
                }}
              >
                Leave them out of the analyses
              </button>
              <button className="mi pick-cancel" onClick={() => (setPick(null), setPicked(null))}>
                Cancel
              </button>
            </div>
          )}
          </div>
        </div>
      </div>
      {menu && <GraphContextMenu graphId={id} dsId={menu.ds} row={menu.row} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />}
    </div>
  );
}

// ---------------- type over a title, axis label or legend on the graph ----------------
interface LabelEditState {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  value: string;
  fontSize: number;
  fontWeight: string;
  fontFamily: string;
  fontStyle: string;
  vertical: boolean;
  el: Element;
}


function labelValue(g: Graph, table: DataTable, key: string): string {
  if (key === 'title') return g.showTitle ? g.title : '';
  if (key === 'x' || key === 'y') return g[key].title;
  if (key === 'y2') return g.y2?.title ?? '';
  if (key.startsWith('legend:')) {
    const id = key.slice(7);
    return g.formats[id]?.legendText || table.dataSets.find((d) => d.id === id)?.title || '';
  }
  return '';
}

function applyLabel(graphId: Id, key: string, v: string) {
  edit(v ? 'Edit label' : 'Delete label', (p) => {
    const g = p.graphs[graphId];
    if (key === 'title') {
      g.title = v;
      g.showTitle = true;
    } else if (key === 'x' || key === 'y') g[key].title = v;
    else if (key === 'y2' && g.y2) g.y2.title = v;
    else if (key.startsWith('legend:')) {
      const f = g.formats[key.slice(7)];
      if (!f) return;
      if (v) {
        f.legendText = v;
        f.legend = true;
      } else f.legend = false;
    }
  });
}

function LabelEditor({ graphId, state, onClose }: { graphId: Id; state: LabelEditState; onClose: () => void }) {
  const [v, setV] = useState(state.value);
  const done = useRef(false);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    state.el.classList.remove('gs-editing');
    // Clearing the text removes the label.
    if (save && v.trim() !== state.value) applyLabel(graphId, state.key, v.trim());
    onClose();
  };
  const long = state.vertical ? state.height : state.width;
  const w = Math.max(60, long + 60, v.length * state.fontSize * 0.62 + 24);
  const h = state.fontSize * 1.4;
  const cx = state.left + state.width / 2;
  const cy = state.top + state.height / 2;
  return (
    <input
      autoFocus
      className="label-editor"
      aria-label="Label text"
      value={v}
      spellCheck={false}
      style={{
        left: cx - w / 2,
        top: cy - h / 2,
        width: w,
        height: h,
        fontSize: state.fontSize,
        fontWeight: state.fontWeight,
        fontFamily: state.fontFamily,
        fontStyle: state.fontStyle,
        transform: state.vertical ? 'rotate(-90deg)' : undefined,
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
    />
  );
}

// ---------------- resize the whole graph with the Select tool ----------------
const HANDLES: [string, number, number][] = [
  ['nw', 0, 0],
  ['n', 0.5, 0],
  ['ne', 1, 0],
  ['e', 1, 0.5],
  ['se', 1, 1],
  ['s', 0.5, 1],
  ['sw', 0, 1],
  ['w', 0, 0.5],
];

function GraphResizer({ graph }: { graph: Graph }) {
  const [drag, setDrag] = useState<{ h: string; x0: number; y0: number; dx: number; dy: number } | null>(null);
  const dx = drag ? (drag.h.includes('e') ? drag.dx : drag.h.includes('w') ? -drag.dx : 0) : 0;
  const dy = drag ? (drag.h.includes('s') ? drag.dy : drag.h.includes('n') ? -drag.dy : 0) : 0;
  const finish = () => {
    if (!drag || (!dx && !dy)) return setDrag(null);
    setDrag(null);
    edit('Resize graph', (p) => {
      const g = p.graphs[graph.id];
      g.plotHeight = Math.round(Math.max(60, g.plotHeight + dy));
      if (g.plotWidth) g.plotWidth = Math.round(Math.max(60, g.plotWidth + dx));
      else g.columnWidth = Math.round(Math.max(10, g.columnWidth + dx / Math.max(1, g.dataSetIds.length)));
    });
  };
  return (
    <div className="graph-resizer" style={{ right: -dx, bottom: -dy }} onClick={(e) => e.stopPropagation()} title="Drag a handle to resize the graph">
      {HANDLES.map(([h, fx, fy]) => (
        <span
          key={h}
          className={`gr-handle gr-${h}`}
          style={{ left: `calc(${fx * 100}% - 5px)`, top: `calc(${fy * 100}% - 5px)` }}
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
            setDrag({ h, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
          }}
          onPointerMove={(e) => drag && setDrag({ ...drag, dx: e.clientX - drag.x0, dy: e.clientY - drag.y0 })}
          onPointerUp={finish}
        />
      ))}
      {drag && (
        <span className="gr-size">
          {Math.round((graph.plotWidth ?? graph.columnWidth * graph.dataSetIds.length) + dx)} × {Math.round(graph.plotHeight + dy)} px
        </span>
      )}
    </div>
  );
}

// ---------------- right-click menu on a graph ----------------
function GraphContextMenu({ graphId, dsId, row, x, y, onClose }: { graphId: Id; dsId: string; row?: number; x: number; y: number; onClose: () => void }) {
  const graph = useStore((s) => s.project.graphs[graphId]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [onClose]);
  if (!graph) return null;
  const ids = graph.dataSetIds;
  const i = ids.indexOf(dsId);
  const run = (fn: () => void) => () => {
    onClose();
    fn();
  };
  const reorder = (label: string, next: Id[]) => edit(label, (p) => void (p.graphs[graphId].dataSetIds = next));
  const swap = (a: number, b: number) => {
    const next = [...ids];
    [next[a], next[b]] = [next[b], next[a]];
    return next;
  };
  const items: (MenuItem & { fn?: () => void; off?: boolean })[] = dsId
    ? [
        { label: 'Copy Graph', fn: () => runCommand('file.copyGraph') },
        { label: 'Copy Graph as Picture (PNG only)', fn: () => runCommand('file.copyPicture') },
        { sep: true },
        ...(row !== undefined
          ? [
              { label: 'Format This Point…', fn: () => openDialog({ kind: 'formatPoint', graphId, dataSetId: dsId, row }) },
              { label: 'Revert This Point to the Data Set Format', fn: () => edit('Revert point format', (p) => void delete p.graphs[graphId].pointFormats?.[`${dsId}:${row}`]), off: !graph.pointFormats?.[`${dsId}:${row}`] },
              { sep: true },
            ]
          : []),
        { label: 'Format This Data Set…', fn: () => openDialog({ kind: 'formatGraph', graphId, dataSetId: dsId }) },
        { label: 'Format All Data Sets…', fn: () => openDialog({ kind: 'formatGraph', graphId }) },
        { sep: true },
        { label: 'Replace Data Set…', fn: () => openDialog({ kind: 'replaceDataSet', graphId, dataSetId: dsId }) },
        { label: 'Remove Data Set from Graph', fn: () => reorder('Remove data set from graph', ids.filter((d) => d !== dsId)) },
        { label: 'Keep Only This Data Set', fn: () => reorder('Keep only this data set', [dsId]), off: ids.length < 2 },
        { label: 'Reverse Order of Data Sets', fn: () => reorder('Reverse data set order', [...ids].reverse()), off: ids.length < 2 },
        { label: 'Move Left (Earlier)', fn: () => reorder('Move data set', swap(i, i - 1)), off: i <= 0 },
        { label: 'Move Right (Later)', fn: () => reorder('Move data set', swap(i, i + 1)), off: i < 0 || i >= ids.length - 1 },
        { sep: true },
        { label: 'Format Graph…', fn: () => openDialog({ kind: 'formatGraph', graphId }) },
        { label: 'Format Axes…', fn: () => openDialog({ kind: 'formatAxes', graphId }) },
        { label: 'Change Graph Type…', fn: () => openDialog({ kind: 'graphType', graphId }) },
      ]
    : [
        { label: 'Copy Graph', fn: () => runCommand('file.copyGraph') },
        { label: 'Copy Graph as Picture (PNG only)', fn: () => runCommand('file.copyPicture') },
        { sep: true },
        { label: 'Format Graph…', fn: () => openDialog({ kind: 'formatGraph', graphId }) },
        { label: 'Format Axes…', fn: () => openDialog({ kind: 'formatAxes', graphId }) },
        { label: 'Change Graph Type…', fn: () => openDialog({ kind: 'graphType', graphId }) },
        { label: 'Data Set Order and Arrangement…', fn: () => openDialog({ kind: 'formatGraph', graphId, tab: 'sets' }) },
        { sep: true },
        { label: 'Color Scheme…', fn: () => openDialog({ kind: 'colorScheme', graphId }) },
        { label: 'Export Graph…', fn: () => openDialog({ kind: 'export', graphId }) },
      ];
  return (
    <div ref={ref} className="pop menu-pop ctx-menu" role="menu" style={{ left: Math.min(x, window.innerWidth - 260), top: Math.min(y, window.innerHeight - 340) }}>
      {items.map((it, k) =>
        it.sep ? (
          <div key={k} className="menu-sep" />
        ) : (
          <button key={k} role="menuitem" className="mi" disabled={it.off} onClick={run(it.fn!)}>
            {it.label}
          </button>
        ),
      )}
    </div>
  );
}

/** Stars go beside the row's P value: the first cell formatted as a P value, else the first cell. */
function starCell(r: { fmts?: string[] }): number {
  const k = r.fmts?.indexOf('p') ?? -1;
  return k >= 0 ? k : 0;
}
