// 0.31: "only the rows where …" — a filter kept on one analysis or one graph.
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, useStore } from '../../model/store';
import { OP_LABELS, emptyFilter, filterCount, filterSummary, type FilterOp, type RowFilter } from '../../model/filters';
import type { DataTable, Id } from '../../model/types';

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
