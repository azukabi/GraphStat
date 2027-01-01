// Data tools dialog (0.19): formula column, recode or bin, reshape wide <-> long, merge two tables.
import { useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import type { DataSet, Id } from '../../model/types';
import { FORMULA_HELP, binColumn, compileFormula, longToWide, mergeTables, newFormulaSet, wideToLong, type BinSpec } from '../../model/dataTools';
import { newId } from '../../model/ids';
import { addTable } from '../../actions';

export type DataTool = 'formula' | 'bin' | 'reshape' | 'merge';

const TITLES: Record<DataTool, string> = {
  formula: 'Add a Formula Column',
  bin: 'Recode or Bin a Column',
  reshape: 'Reshape: Wide and Long',
  merge: 'Merge Two Tables',
};

function Pick({ value, onChange, options, className }: { value: string; onChange: (v: string) => void; options: [string, string][]; className?: string }) {
  return (
    <select className={`inp ${className ?? ''}`} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

export function DataToolsDialog({ tool, tableId }: { tool: DataTool; tableId: Id | null }) {
  const project = useStore((s) => s.project);
  const table = tableId ? project.tables[tableId] : undefined;
  const [error, setError] = useState<string | null>(null);
  const tables = Object.values(project.tables);
  if (!table) {
    return (
      <Modal title={TITLES[tool]} onCancel={closeDialog} onOk={closeDialog}>
        <p>Select a data table first.</p>
      </Modal>
    );
  }
  const opts = (sets: DataSet[]) => sets.map((d) => [d.id, d.title] as [string, string]);
  const run = (f: () => void) => () => {
    try {
      f();
      closeDialog();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (tool === 'formula') return <FormulaTool tableId={table.id} />;
  if (tool === 'bin') return <BinTool tableId={table.id} />;
  if (tool === 'reshape') return <ReshapeTool tableId={table.id} />;

  // merge
  return <MergeTool tableId={table.id} tables={tables.filter((t) => t.kind === 'multivar' && t.id !== table.id)} opts={opts} run={run} error={error} />;
}

function FormulaTool({ tableId }: { tableId: Id }) {
  const table = useStore((s) => s.project.tables[tableId]);
  const [title, setTitle] = useState('New variable');
  const [formula, setFormula] = useState(table.dataSets.length >= 2 ? `[${table.dataSets[0].title}] / [${table.dataSets[1].title}]` : '');
  let preview: string;
  let err: string | null = null;
  try {
    const f = compileFormula(formula, table, title);
    preview = Array.from({ length: Math.min(5, table.rowCount) }, (_, r) => {
      const v = f(r);
      return v === null ? '(blank)' : typeof v === 'number' ? String(+v.toPrecision(6)) : v;
    }).join(', ');
  } catch (e) {
    err = (e as Error).message;
    preview = '';
  }
  const ok = () => {
    const name = title.trim() || 'New variable';
    if (table.dataSets.some((d) => d.title.toLowerCase() === name.toLowerCase())) return showToast(`There is already a column named ${name}.`, 'error');
    const ds = newFormulaSet(table, name, formula);
    edit('Formula column', (p) => {
      const t = p.tables[tableId];
      ds.sub[0].length = t.rowCount;
      t.dataSets.push(ds);
    });
    closeDialog();
  };
  return (
    <Modal title={TITLES.formula} onCancel={closeDialog} onOk={ok} okDisabled={!!err} width={620}>
      <div className="form formula-form">
        <p className="muted">The new column is computed from the other columns of {table.name}, row by row, and follows them when they change.</p>
        <Field label="Column title">
          <input className="inp formula-title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Formula">
          <input className="inp formula-text" value={formula} onChange={(e) => setFormula(e.target.value)} spellCheck={false} />
        </Field>
        <p className="small muted">{FORMULA_HELP}</p>
        <p className="small">
          Columns:{' '}
          {table.dataSets.map((d) => (
            <button key={d.id} type="button" className="btn small formula-col" onClick={() => setFormula((f) => `${f}${f && !/[\s(+\-*/^,]$/.test(f) ? ' ' : ''}[${d.title}]`)}>
              {d.title}
            </button>
          ))}
        </p>
        {err ? <p className="err formula-error">{err}</p> : <p className="small formula-preview">First rows: {preview || '(no rows yet)'}</p>}
      </div>
    </Modal>
  );
}

function BinTool({ tableId }: { tableId: Id }) {
  const table = useStore((s) => s.project.tables[tableId]);
  const [src, setSrc] = useState(table.dataSets[0]?.id ?? '');
  const [mode, setMode] = useState<BinSpec['mode']>('equal');
  const [n, setN] = useState(3);
  const [cuts, setCuts] = useState('');
  const [labels, setLabels] = useState('');
  const [pairs, setPairs] = useState('');
  const [other, setOther] = useState('');
  const [title, setTitle] = useState('');
  const ds = table.dataSets.find((d) => d.id === src);
  const spec = (): BinSpec => {
    if (mode === 'cuts') return { mode, cuts: cuts.split(/[,;\s]+/).filter(Boolean).map(Number), labels: labels.trim() ? labels.split(',').map((s) => s.trim()) : undefined };
    if (mode === 'map')
      return {
        mode,
        pairs: pairs
          .split('\n')
          .map((l) => l.split(/=|→|->/))
          .filter((x) => x.length === 2)
          .map(([a, b]) => ({ from: a.trim(), to: b.trim() })),
        other,
      };
    return { mode, n };
  };
  let preview = '';
  let err: string | null = null;
  try {
    if (ds) {
      const out = binColumn(table, ds, spec());
      const counts = new Map<string, number>();
      out.forEach((v) => v !== null && counts.set(v, (counts.get(v) ?? 0) + 1));
      preview = [...counts].map(([k, c]) => `${k}: ${c}`).join('   ');
    }
  } catch (e) {
    err = (e as Error).message;
  }
  const ok = () => {
    if (!ds) return;
    const out = binColumn(table, ds, spec());
    const name = title.trim() || `${ds.title} (${mode === 'map' ? 'recoded' : 'groups'})`;
    edit('Recode or bin', (p) => {
      const t = p.tables[tableId];
      t.dataSets.push({ id: newId(), title: name, sub: [Array(t.rowCount).fill(null)], text: out.slice(0, t.rowCount), excluded: [] });
    });
    closeDialog();
  };
  return (
    <Modal title={TITLES.bin} onCancel={closeDialog} onOk={ok} okDisabled={!!err || !ds} width={600}>
      <div className="form bin-form">
        <p className="muted">Adds a text column of categories, which analyses such as ANOVA and the regressions use as a grouping variable.</p>
        <Field label="Column">
          <Pick value={src} onChange={setSrc} options={table.dataSets.map((d) => [d.id, d.title])} />
        </Field>
        <Field label="How">
          <Pick
            className="bin-mode"
            value={mode}
            onChange={(v) => setMode(v as BinSpec['mode'])}
            options={[
              ['equal', 'Bins of equal width'],
              ['quantile', 'Bins with equal numbers of values (quantiles)'],
              ['cuts', 'Bins at cut points I give'],
              ['map', 'Recode values one by one'],
            ]}
          />
        </Field>
        {(mode === 'equal' || mode === 'quantile') && (
          <Field label="Number of bins">
            <input className="inp bin-n" type="number" min={2} max={50} value={n} onChange={(e) => setN(Math.max(2, Math.min(50, Number(e.target.value) || 2)))} />
          </Field>
        )}
        {mode === 'cuts' && (
          <>
            <Field label="Cut points (each starts a new bin)">
              <input className="inp bin-cuts" value={cuts} placeholder="for example 18.5, 25, 30" onChange={(e) => setCuts(e.target.value)} />
            </Field>
            <Field label="Bin labels (optional, one more than the cut points)">
              <input className="inp bin-labels" value={labels} placeholder="Under, Normal, Over, Obese" onChange={(e) => setLabels(e.target.value)} />
            </Field>
          </>
        )}
        {mode === 'map' && (
          <>
            <Field label="One rule per line: old = new">
              <textarea className="inp bin-map" rows={5} value={pairs} placeholder={'1 = Male\n2 = Female'} onChange={(e) => setPairs(e.target.value)} />
            </Field>
            <Field label="Any other value becomes (blank keeps it)">
              <input className="inp" value={other} onChange={(e) => setOther(e.target.value)} />
            </Field>
          </>
        )}
        <Field label="New column title">
          <input className="inp" value={title} placeholder={ds ? `${ds.title} (${mode === 'map' ? 'recoded' : 'groups'})` : ''} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {err ? <p className="err">{err}</p> : <p className="small bin-preview">{preview}</p>}
      </div>
    </Modal>
  );
}

function ReshapeTool({ tableId }: { tableId: Id }) {
  const table = useStore((s) => s.project.tables[tableId]);
  const longOk = table.kind === 'multivar';
  const [dir, setDir] = useState<'toLong' | 'toWide'>(longOk ? 'toWide' : 'toLong');
  const sets = table.dataSets;
  const textCol = sets.find((d) => d.text?.some((t) => t));
  const numCol = sets.find((d) => d !== textCol && d.sub[0]?.some((v) => typeof v === 'number'));
  const [group, setGroup] = useState(textCol?.id ?? sets[0]?.id ?? '');
  const [value, setValue] = useState(numCol?.id ?? sets[1]?.id ?? '');
  const [id, setId] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const ok = () => {
    try {
      const out = dir === 'toLong' ? wideToLong(table) : longToWide(table, group, value, id || undefined);
      addTable(out);
      showToast(`Made ${out.name}.`);
      closeDialog();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Modal title={TITLES.reshape} onCancel={closeDialog} onOk={ok} width={580}>
      <div className="form reshape-form">
        <Field label="Make">
          <Pick
            className="reshape-dir"
            value={dir}
            onChange={(v) => setDir(v as 'toLong' | 'toWide')}
            options={[
              ['toLong', 'A long table: one row per value, with Group and Value columns'],
              ...(longOk ? ([['toWide', 'A wide (column) table: one column per group']] as [string, string][]) : []),
            ]}
          />
        </Field>
        {dir === 'toWide' && (
          <>
            <Field label="Groups come from">
              <Pick className="reshape-group" value={group} onChange={setGroup} options={sets.map((d) => [d.id, d.title])} />
            </Field>
            <Field label="Values come from">
              <Pick className="reshape-value" value={value} onChange={setValue} options={sets.map((d) => [d.id, d.title])} />
            </Field>
            <Field label="Match rows by (subject or ID)">
              <Pick value={id} onChange={setId} options={[['', 'Order within each group'], ...sets.map((d) => [d.id, d.title] as [string, string])]} />
            </Field>
          </>
        )}
        <p className="muted">A new table is made; {table.name} stays as it is.</p>
        {err && <p className="err">{err}</p>}
      </div>
    </Modal>
  );
}

function MergeTool({
  tableId,
  tables,
  opts,
  error,
}: {
  tableId: Id;
  tables: ReturnType<typeof useStore.getState>['project']['tables'][string][];
  opts: (sets: DataSet[]) => [string, string][];
  run: (f: () => void) => () => void;
  error: string | null;
}) {
  const table = useStore((s) => s.project.tables[tableId]);
  const [other, setOther] = useState(tables[0]?.id ?? '');
  const b = tables.find((t) => t.id === other);
  const [keyA, setKeyA] = useState('');
  const [keyB, setKeyB] = useState('');
  const [err, setErr] = useState<string | null>(error);
  const ok = () => {
    if (!b) return;
    try {
      const { table: out, unmatched } = mergeTables(table, b, keyA || undefined, keyB || undefined);
      addTable(out);
      showToast(unmatched ? `Made ${out.name}. ${unmatched} row${unmatched === 1 ? '' : 's'} of ${table.name} found no match and have blanks.` : `Made ${out.name}.`);
      closeDialog();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  if (table.kind !== 'multivar' || !tables.length)
    return (
      <Modal title={TITLES.merge} onCancel={closeDialog} onOk={closeDialog}>
        <p>Merging joins two multiple variables tables. {table.kind !== 'multivar' ? 'Select a multiple variables table first.' : 'Make or import a second multiple variables table first.'}</p>
      </Modal>
    );
  return (
    <Modal title={TITLES.merge} onCancel={closeDialog} onOk={ok} okDisabled={!b || (!!keyA && !keyB)} width={580}>
      <div className="form merge-form">
        <p className="muted">Every row of {table.name} is kept, with the columns of the other table from its matching row. A new table is made.</p>
        <Field label="Merge with">
          <Pick className="merge-other" value={other} onChange={(v) => (setOther(v), setKeyB(''))} options={tables.map((t) => [t.id, t.name])} />
        </Field>
        <Field label={`Key column in ${table.name}`}>
          <Pick className="merge-key-a" value={keyA} onChange={setKeyA} options={[['', 'None: match rows by order'], ...opts(table.dataSets)]} />
        </Field>
        {keyA && b && (
          <Field label={`Key column in ${b.name}`}>
            <Pick className="merge-key-b" value={keyB} onChange={setKeyB} options={[['', 'Choose…'], ...opts(b.dataSets)]} />
          </Field>
        )}
        {err && <p className="err">{err}</p>}
      </div>
    </Modal>
  );
}
