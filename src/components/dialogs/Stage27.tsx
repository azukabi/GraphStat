// 0.27 dialogs. Dates and durations: read a column as dates, choose how they are written, and
// add a column of the time between two dates.
import { useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import { DATE_FORMATS, formatDate, type DateOrder } from '../../model/dates';
import { datesOf } from '../../model/dataTools';
import { makeDataSet } from '../../model/table';
import { Select } from './Stage24Forms';
import type { Id } from '../../model/types';

const ORDERS: [string, string][] = [
  ['dmy', 'Day first: 03/04/2026 is 3 April'],
  ['mdy', 'Month first: 03/04/2026 is 4 March'],
];

export function DatesDialog({ tableId }: { tableId: Id | null }) {
  const table = useStore((s) => (tableId ? s.project.tables[tableId] : undefined));
  const [order, setOrder] = useState<DateOrder>((table?.dateOrder as DateOrder) ?? 'dmy');
  const [format, setFormat] = useState(table?.dateFormat || 'yyyy-MM-dd');
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(1);
  const [unit, setUnit] = useState<'days' | 'hours' | 'weeks'>('days');
  const [addDuration, setAddDuration] = useState(false);
  const xy0 = table?.kind === 'xy' || table?.kind === 'survival';
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set([...(xy0 && table?.xDates ? ['x'] : []), ...(table?.dataSets ?? []).map((d, i) => (d.dates ? String(i) : '')).filter(Boolean)]),
  );
  if (!table) {
    return (
      <Modal title="Dates and durations" onCancel={closeDialog} onOk={closeDialog} width={560}>
        <p className="muted">Select a data table first.</p>
      </Modal>
    );
  }
  const xy = table.kind === 'xy' || table.kind === 'survival';
  const cols: { key: number | 'x'; title: string; on: boolean }[] = [
    ...(xy ? [{ key: 'x' as const, title: table.xTitle || 'X', on: !!table.xDates }] : []),
    ...table.dataSets.map((d, i) => ({ key: i, title: d.title, on: !!d.dates })),
  ];
  const dateCols = table.dataSets.map((d, i) => ({ i, title: d.title, on: d.dates || picked.has(String(i)) })).filter((d) => d.on);

  const sample = (key: number | 'x') => {
    const vals = datesOf(table, key, order).filter((v): v is number => v !== null);
    return vals.length ? `${formatDate(vals[0], format)}…` : 'nothing that reads as a date';
  };

  const ok = () => {
    if (addDuration && dateCols.length < 2) return showToast('Two date columns are needed to measure the time between them.', 'error');
    let read = 0;
    edit('Dates', (p) => {
      const t = p.tables[tableId!];
      if (!t) return;
      t.dateOrder = order;
      t.dateFormat = format;
      for (const c of cols) {
        const on = picked.has(String(c.key));
        if (c.key === 'x') {
          if (on && !t.xDates) {
            const vals = datesOf(table, 'x', order);
            t.x = vals;
            read += vals.filter((v) => v !== null).length;
          }
          t.xDates = on;
          continue;
        }
        const ds = t.dataSets[c.key];
        if (!ds) continue;
        if (on && !ds.dates) {
          const vals = datesOf(table, c.key, order);
          ds.sub[0] = vals;
          if (ds.text) ds.text = ds.text.map(() => null);
          read += vals.filter((v) => v !== null).length;
        }
        ds.dates = on;
      }
      if (addDuration && dateCols.length >= 2) {
        const per = unit === 'hours' ? 24 : unit === 'weeks' ? 1 / 7 : 1;
        const a = t.dataSets[from];
        const b = t.dataSets[to];
        const vals = Array.from({ length: t.rowCount }, (_, r) => {
          const x = a?.sub[0]?.[r];
          const y = b?.sub[0]?.[r];
          return typeof x === 'number' && typeof y === 'number' ? +((y - x) * per).toFixed(9) : null;
        });
        const ds = makeDataSet(t.dataSets.length, t.yFormat, 0, `${unit === 'hours' ? 'Hours' : unit === 'weeks' ? 'Weeks' : 'Days'} from ${t.dataSets[from]?.title} to ${t.dataSets[to]?.title}`, 1);
        ds.sub[0] = vals;
        t.dataSets.push(ds);
      }
    });
    closeDialog();
    showToast(read ? `Read ${read} date${read === 1 ? '' : 's'}.` : 'Date settings saved.');
  };

  return (
    <Modal title="Dates and durations" onCancel={closeDialog} onOk={ok} okLabel="OK" width={620}>
      <div className="form dates-form">
        <p className="muted">A date is kept as a number of days since 1 January 1970, so every analysis and graph can use it. The grid and the axes write it back as a date.</p>
        <div className="side-head">Columns that hold dates</div>
        {cols.map((c) => (
          <label className="check-row" key={String(c.key)}>
            <input
              type="checkbox"
              className={`date-col date-col-${c.key}`}
              checked={picked.has(String(c.key))}
              onChange={(e) => {
                const next = new Set(picked);
                if (e.target.checked) next.add(String(c.key));
                else next.delete(String(c.key));
                setPicked(next);
              }}
            />{' '}
            {c.title} <span className="muted small">({sample(c.key)})</span>
          </label>
        ))}
        {!cols.length && <p className="muted">This table has no columns yet.</p>}
        <Field label="When the day and the month could be either way round">
          <Select className="date-order" value={order} onChange={(v) => setOrder(v as DateOrder)} options={ORDERS} />
        </Field>
        <Field label="Show dates as">
          <Select className="date-format" value={format} onChange={setFormat} options={DATE_FORMATS.filter(([v]) => v !== 'auto')} />
        </Field>
        <div className="side-head">Time between two dates</div>
        <label className="check-row">
          <input type="checkbox" className="add-duration" checked={addDuration} onChange={(e) => setAddDuration(e.target.checked)} /> Add a column of the time from one date to another
        </label>
        {addDuration && (
          <>
            <Field label="From">
              <Select className="duration-from" value={String(from)} onChange={(v) => setFrom(Number(v))} options={dateCols.map((d) => [String(d.i), d.title])} />
            </Field>
            <Field label="To">
              <Select className="duration-to" value={String(to)} onChange={(v) => setTo(Number(v))} options={dateCols.map((d) => [String(d.i), d.title])} />
            </Field>
            <Field label="Measured in">
              <Select
                className="duration-unit"
                value={unit}
                onChange={(v) => setUnit(v as 'days' | 'hours' | 'weeks')}
                options={[
                  ['days', 'Days'],
                  ['hours', 'Hours'],
                  ['weeks', 'Weeks'],
                ]}
              />
            </Field>
            {dateCols.length < 2 && <p className="err">Tick two columns above first.</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
