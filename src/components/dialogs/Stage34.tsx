// 0.34: group a table by a column and summarise the rest into a new table.
import { useMemo, useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, showToast, useStore } from '../../model/store';
import { addTable, uniqueName } from '../../actions';
import {
  DEFAULT_SUMMARISE, STATS, columnsOf, summarise, summarySummary, summaryName,
  type SummariseOptions,
} from '../../model/summarise';
import type { DataTable } from '../../model/types';

export function SummariseDialog({ tableId }: { tableId?: string }) {
  const project = useStore((s) => s.project);
  const tables = useMemo(() => Object.values(project.tables) as DataTable[], [project.tables]);
  const [id, setId] = useState(() => tableId ?? tables[0]?.id ?? '');
  const table = project.tables[id] as DataTable | undefined;
  const cols = useMemo(() => (table ? columnsOf(table) : []), [table]);
  const [opt, setOpt] = useState<SummariseOptions>(() => ({ ...DEFAULT_SUMMARISE, tableId: id }));
  const set = (patch: Partial<SummariseOptions>) => setOpt({ ...opt, ...patch });
  const note = table ? summarySummary(table, { ...opt, tableId: id }) : 'No table yet.';
  const ready = Boolean(table) && opt.groupBy.length > 0 && opt.values.length > 0 && opt.stats.length > 0;

  const pickTable = (next: string) => {
    setId(next);
    setOpt({ ...DEFAULT_SUMMARISE, tableId: next });
  };
  const toggle = (key: 'groupBy' | 'values' | 'stats', value: string) => {
    const list = opt[key] as string[];
    set({ [key]: list.includes(value) ? list.filter((x) => x !== value) : [...list, value] } as Partial<SummariseOptions>);
  };

  const make = () => {
    if (!table || !ready) return;
    const t = summarise(table, { ...opt, tableId: id });
    t.name = uniqueName(t.name);
    addTable(t);
    showToast(`"${t.name}" made.`);
    closeDialog();
  };

  return (
    <Modal title="Group and Summarise" width={720} onCancel={closeDialog} okLabel="Make the table" onOk={make} okDisabled={!ready}>
      <div className="form summarise-form">
        <p className="muted">
          Pick the column that says which group each row belongs to, then the columns to summarise. Every group becomes
          one row of a new table, so what took a pivot table and three formulas takes one step. The new table is a table
          like any other: graph it, or analyse it again.
        </p>
        <Field label="Summarise this table">
          <select className="inp sm-table" value={id} onChange={(e) => pickTable(e.target.value)}>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="One row per" hint="Pick two to split each group again, such as treatment and then day.">
          <div className="sm-list sm-groupby">
            {cols.map((c) => (
              <label key={c.id} className="chk">
                <input type="checkbox" checked={opt.groupBy.includes(c.id)} onChange={() => toggle('groupBy', c.id)} data-col={c.id} /> {c.title}
              </label>
            ))}
          </div>
        </Field>
        <Field label="Summarise these columns">
          <div className="sm-list sm-values">
            {cols.filter((c) => c.numeric && !opt.groupBy.includes(c.id)).map((c) => (
              <label key={c.id} className="chk">
                <input type="checkbox" checked={opt.values.includes(c.id)} onChange={() => toggle('values', c.id)} data-col={c.id} /> {c.title}
              </label>
            ))}
          </div>
        </Field>
        <Field label="Work out">
          <div className="sm-list sm-stats">
            {STATS.map((s) => (
              <label key={s.id} className="chk">
                <input type="checkbox" checked={opt.stats.includes(s.id)} onChange={() => toggle('stats', s.id)} data-stat={s.id} /> {s.label}
              </label>
            ))}
          </div>
        </Field>
        <Field label="Order the rows by">
          <select className="inp sm-order" value={opt.order} onChange={(e) => set({ order: e.target.value as SummariseOptions['order'] })}>
            <option value="label">The name of the group</option>
            <option value="mean">The mean of the first column, largest first</option>
            <option value="count">How many rows each group has, most first</option>
          </select>
        </Field>
        <label className="chk">
          <input type="checkbox" className="sm-drop" checked={opt.dropBlankGroups} onChange={(e) => set({ dropBlankGroups: e.target.checked })} /> Leave out rows with no group name
        </label>
        <Field label="Call the new table">
          <input
            className="inp sm-name"
            placeholder={table ? summaryName(table, { ...opt, tableId: id }) : ''}
            value={opt.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </Field>
        <p className="muted small sm-note">{note}</p>
      </div>
    </Modal>
  );
}
