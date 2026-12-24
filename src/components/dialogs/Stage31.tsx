// 0.31: "only the rows where …" — a filter kept on one analysis or one graph.
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, useStore } from '../../model/store';
import { OP_LABELS, emptyFilter, filterCount, filterSummary, type FilterOp, type RowFilter } from '../../model/filters';
import type { DataTable, Id } from '../../model/types';
import { GRAPH_STYLES, applyGraphStyle, printWarning } from '../../graph/lookPresets';
import { AnyGraph } from '../../graph/AnyGraph';
import { graphTable } from '../../model/table';
import { danglingRefs, numberProject, numberingText, resolveRefs, settingsOf, type NumberingSettings } from '../../model/numbering';

const NO_VALUE: FilterOp[] = ['blank', 'notBlank'];

export function FilterDialog({ analysisId, graphId }: { analysisId?: Id; graphId?: Id }) {
  const project = useStore((s) => s.project);
  const target = analysisId ? project.analyses[analysisId] : graphId ? project.graphs[graphId] : undefined;
  const table = target ? (project.tables[target.tableId] as DataTable | undefined) : undefined;
  const [filter, setFilter] = useState<RowFilter>(() => target?.filter ?? emptyFilter(table?.dataSets[0]?.id ?? ''));
  const count = useMemo(() => (table ? filterCount(table, filter) : { kept: 0, total: 0 }), [table, filter]);
  if (!target || !table) return null;

  const setRule = (i: number, patch: Partial<RowFilter['rules'][number]>) =>
    setFilter((f) => ({ ...f, rules: f.rules.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));

  const save = (next: RowFilter | undefined) => {
    edit(next ? 'Filter rows' : 'Clear the filter', (p) => {
      const t = analysisId ? p.analyses[analysisId] : p.graphs[graphId!];
      if (t) t.filter = next;
    });
    closeDialog();
  };

  return (
    <Modal
      title="Only These Rows"
      width={640}
      onCancel={closeDialog}
      okLabel="Use this filter"
      onOk={() => save(filter.rules.some((r) => r.column) ? filter : undefined)}
      extraButtons={
        target.filter ? (
          <button className="btn rf-clear" onClick={() => save(undefined)}>
            Use every row
          </button>
        ) : undefined
      }
    >
      <div className="row-filter">
        <p className="hint">
          The rows that do not match are left out of this {analysisId ? 'analysis' : 'graph'} only. The data table keeps every row, and another analysis of the same table can
          look at a different set.
        </p>
        <div className="rf-match">
          <label className="check">
            <input type="radio" checked={filter.match === 'all'} onChange={() => setFilter((f) => ({ ...f, match: 'all' }))} /> Every rule must hold
          </label>
          <label className="check">
            <input type="radio" checked={filter.match === 'any'} onChange={() => setFilter((f) => ({ ...f, match: 'any' }))} /> Any one rule is enough
          </label>
        </div>
        {filter.rules.map((r, i) => (
          <div className="rf-rule" key={i}>
            <select className="inp sm rf-col" value={r.column} onChange={(e) => setRule(i, { column: e.target.value })}>
              <option value="">(pick a column)</option>
              {table.dataSets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
            <select className="inp sm rf-op" value={r.op} onChange={(e) => setRule(i, { op: e.target.value as FilterOp })}>
              {OP_LABELS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            {!NO_VALUE.includes(r.op) && (
              <input className="inp sm rf-value" value={String(r.value ?? '')} onChange={(e) => setRule(i, { value: e.target.value })} placeholder="value" />
            )}
            {r.op === 'between' && (
              <input
                className="inp sm rf-value2"
                value={String(r.value2 ?? '')}
                onChange={(e) => setRule(i, { value2: e.target.value === '' ? null : Number(e.target.value) })}
                placeholder="and"
              />
            )}
            {filter.rules.length > 1 && (
              <button className="btn sm rf-remove" onClick={() => setFilter((f) => ({ ...f, rules: f.rules.filter((_, k) => k !== i) }))}>
                Remove
              </button>
            )}
          </div>
        ))}
        <button className="btn sm rf-add" onClick={() => setFilter((f) => ({ ...f, rules: [...f.rules, { column: table.dataSets[0]?.id ?? '', op: 'is', value: '' }] }))}>
          Add a rule
        </button>
        <p className="hint rf-count">
          <b>{count.kept}</b> of {count.total} rows kept{filterSummary(table, filter) ? `: ${filterSummary(table, filter)}.` : '.'}
        </p>
      </div>
    </Modal>
  );
}

// 0.31: the look of a graph, as a set of ready-made styles. Slides want something else than paper.
export function GraphStyleDialog({ graphId }: { graphId: Id }) {
  const project = useStore((s) => s.project);
  const graph = project.graphs[graphId];
  const [pick, setPick] = useState(graph?.styleId ?? 'paper');
  const table = graph ? graphTable(project.tables, graph) : undefined;
  const preview = useMemo(() => {
    if (!graph) return null;
    const g = JSON.parse(JSON.stringify(graph)) as typeof graph;
    applyGraphStyle(g, pick);
    g.plotHeight = 150;
    g.columnWidth = 54;
    if (g.plotWidth) g.plotWidth = 240;
    return g;
  }, [graph, pick]);
  if (!graph || !table || !preview) return null;
  const warn = printWarning(preview);

  return (
    <Modal
      title="The Look of This Graph"
      width={760}
      onCancel={closeDialog}
      okLabel="Use this look"
      onOk={() => {
        edit('Change the look', (p) => applyGraphStyle(p.graphs[graphId], pick));
        closeDialog();
      }}
    >
      <div className="graph-style">
        <div className="gst-list">
          {GRAPH_STYLES.map((s) => (
            <label key={s.id} className={`gst-item${pick === s.id ? ' on' : ''}`}>
              <input type="radio" name="gst" checked={pick === s.id} onChange={() => setPick(s.id)} />
              <span className="gst-label">
                {s.label}
                {s.slides && <span className="gst-tag">slides</span>}
              </span>
              <span className="gst-note">{s.note}</span>
            </label>
          ))}
        </div>
        <div className="gst-preview">
          <AnyGraph graph={preview} table={table} />
        </div>
        {warn && <p className="hint gst-warn">{warn}</p>}
      </div>
    </Modal>
  );
}

// ---- 0.31: figure and table numbers that follow the project ----

export function NumberingDialog() {
  const project = useStore((s) => s.project);
  const [s, setS] = useState<NumberingSettings>(() => settingsOf(project));
  const items = useMemo(() => numberProject(project, { ...s, on: true }), [project, s]);
  const [test, setTest] = useState('As [fig:' + (items.find((i) => i.kind === 'figure')?.name ?? 'a graph') + '] shows…');
  const set = (patch: Partial<NumberingSettings>) => setS((old) => ({ ...old, ...patch }));

  const save = () => {
    edit('Figure and table numbers', (p) => {
      p.numbering = { ...s };
    });
    closeDialog();
  };

  return (
    <Modal
      title="Figure and Table Numbers"
      width={720}
      onCancel={closeDialog}
      okLabel="Use these numbers"
      onOk={save}
      extraButtons={
        <button className="btn num-copy" onClick={() => navigator.clipboard?.writeText(numberingText(items))}>
          Copy the list
        </button>
      }
    >
      <div className="numbering">
        <p className="hint">
          The numbers come from the order of the sheets in the Navigator, so moving a graph renumbers everything after
          it. Write a reference in a note or a caption as <code>[fig:Wound closure]</code> or{' '}
          <code>[table:One-way ANOVA]</code> and it will always show the right number, here and in an exported report.
        </p>
        <label className="check num-on">
          <input type="checkbox" checked={s.on} onChange={(e) => set({ on: e.target.checked })} /> Number the figures and tables of this project
        </label>
        <div className="num-opts">
          <label>
            A figure is
            <select className="inp sm num-figures" value={s.figures} onChange={(e) => set({ figures: e.target.value as NumberingSettings['figures'] })}>
              <option value="both">a graph or a figure page</option>
              <option value="graphs">a graph only</option>
              <option value="layouts">a figure page only</option>
            </select>
          </label>
          <label>
            A table is
            <select className="inp sm num-tables" value={s.tables} onChange={(e) => set({ tables: e.target.value as NumberingSettings['tables'] })}>
              <option value="results">a results sheet</option>
              <option value="data">a data table</option>
              <option value="both">either</option>
            </select>
          </label>
          <label>
            Call them
            <input className="inp sm num-figword" value={s.figureWord} onChange={(e) => set({ figureWord: e.target.value })} />
            and
            <input className="inp sm num-tabword" value={s.tableWord} onChange={(e) => set({ tableWord: e.target.value })} />
          </label>
          <label>
            Start at
            <input className="inp sm num-figstart" type="number" value={s.figureStart} onChange={(e) => set({ figureStart: Number(e.target.value) || 1 })} />
            and
            <input className="inp sm num-tabstart" type="number" value={s.tableStart} onChange={(e) => set({ tableStart: Number(e.target.value) || 1 })} />
          </label>
        </div>
        <div className="side-head">What they will be called</div>
        <div className="num-list">
          {items.length ? (
            items.map((i) => (
              <div key={i.id} className={`num-item num-${i.kind}`}>
                <b>{i.label}</b>
                <span>{i.name}</span>
              </div>
            ))
          ) : (
            <p className="muted">Nothing in this project counts as a figure or a table yet.</p>
          )}
        </div>
        <div className="side-head">Try a reference</div>
        <input className="inp num-test" value={test} onChange={(e) => setTest(e.target.value)} />
        <p className="num-out">{resolveRefs(test, items)}</p>
        {danglingRefs(test, items).length ? (
          <p className="warn num-dangling">Nothing is called {danglingRefs(test, items).join(', ')} in this project.</p>
        ) : null}
      </div>
    </Modal>
  );
}
