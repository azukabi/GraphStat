// 0.33: write an analysis out as an R script, and colour the cells of a table by their value.
import { useMemo, useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import { rFileName, rScript } from '../../model/rScript';
import { DEFAULT_TINT, SCHEMES, tintLegend, tintSummary, type TintOptions, type TintScheme } from '../../model/cellTint';
import type { Analysis, DataTable } from '../../model/types';

export function RScriptDialog({ analysisId }: { analysisId?: string }) {
  const project = useStore((s) => s.project);
  const analyses = useMemo(() => Object.values(project.analyses) as Analysis[], [project.analyses]);
  const [id, setId] = useState(() => analysisId ?? analyses[0]?.id ?? '');
  const chosen = project.analyses[id] as Analysis | undefined;
  const table = chosen ? (project.tables[chosen.tableId] as DataTable | undefined) : undefined;
  const code = useMemo(() => (chosen && table ? rScript(project, chosen, table) : ''), [project, chosen, table]);

  const copy = async () => {
    await navigator.clipboard.writeText(code);
    showToast('Copied.');
  };
  const save = async () => {
    if (!chosen) return;
    const path = await window.gs.saveDialog(rFileName(chosen));
    if (!path) return;
    await window.gs.writeFile(path, new TextEncoder().encode(code));
    showToast('Saved.');
  };

  return (
    <Modal title="Export as an R Script" width={780} onCancel={closeDialog} okLabel="Done" onOk={closeDialog}>
      <div className="form rscript-form">
        <p className="muted">
          The script carries the numbers with it, so it runs on its own in R with nothing to import. Where R needs a
          package the script says which one. R and Graph stat do not always use the same default settings, so expect
          small differences rather than none.
        </p>
        <Field label="Analysis">
          <select className="inp rs-pick" value={id} onChange={(e) => setId(e.target.value)}>
            {analyses.length === 0 ? <option value="">(no analyses yet)</option> : null}
            {analyses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <textarea className="inp rs-code" readOnly rows={16} value={code} spellCheck={false} />
        <div className="row">
          <button className="btn rs-copy" onClick={() => void copy()} disabled={!code}>
            Copy
          </button>
          <button className="btn rs-save" onClick={() => void save()} disabled={!code}>
            Save as .R…
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function CellTintDialog({ tableId }: { tableId?: string }) {
  const project = useStore((s) => s.project);
  const tables = useMemo(() => Object.values(project.tables) as DataTable[], [project.tables]);
  const [id, setId] = useState(() => tableId ?? tables[0]?.id ?? '');
  const table = project.tables[id] as DataTable | undefined;
  const [opt, setOpt] = useState<TintOptions>(() => (table?.tint ? { ...table.tint } : { ...DEFAULT_TINT }));
  const legend = useMemo(() => (table ? tintLegend(table, opt) : []), [table, opt]);
  const set = (patch: Partial<TintOptions>) => setOpt({ ...opt, ...patch });

  const apply = () => {
    if (!table) return closeDialog();
    edit(opt.on ? `Colour the cells of "${table.name}"` : `Stop colouring "${table.name}"`, (p) => {
      (p.tables[table.id] as DataTable).tint = { ...opt };
    });
    closeDialog();
  };

  return (
    <Modal title="Colour Cells by Value" width={640} onCancel={closeDialog} okLabel="Apply" onOk={apply}>
      <div className="form tint-form">
        <p className="muted">
          Each number gets a colour from its place between the ends of the scale, so a big table shows its shape before
          you read a single figure. Excluded cells and cells that break a rule keep their own marks.
        </p>
        <Field label="Table">
          <select className="inp tint-table" value={id} onChange={(e) => { setId(e.target.value); const t = project.tables[e.target.value] as DataTable | undefined; setOpt(t?.tint ? { ...t.tint } : { ...DEFAULT_TINT }); }}>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <label className="chk">
          <input type="checkbox" className="tint-on" checked={opt.on} onChange={(e) => set({ on: e.target.checked })} /> Colour the cells of this table
        </label>
        <Field label="Colours">
          <select className="inp tint-scheme" value={opt.scheme} onChange={(e) => set({ scheme: e.target.value as TintScheme })}>
            {SCHEMES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="One scale for">
          <select className="inp tint-scope" value={opt.scope} onChange={(e) => set({ scope: e.target.value as 'table' | 'column' })}>
            <option value="table">The whole table</option>
            <option value="column">Each data set on its own</option>
          </select>
        </Field>
        <label className="chk">
          <input type="checkbox" className="tint-trim" checked={Boolean(opt.trim)} onChange={(e) => set({ trim: e.target.checked })} /> Ignore the furthest 5% at each end, so one wild value does not flatten the rest
        </label>
        <Field label="Start the scale at" hint="Leave blank for the smallest number in the table.">
          <input className="inp tint-low" value={opt.low ?? ''} onChange={(e) => set({ low: e.target.value === '' ? null : Number(e.target.value) })} />
        </Field>
        <Field label="End the scale at" hint="Leave blank for the largest number.">
          <input className="inp tint-high" value={opt.high ?? ''} onChange={(e) => set({ high: e.target.value === '' ? null : Number(e.target.value) })} />
        </Field>
        <div className="tint-legend">
          {legend.map((s, i) => (
            <span key={i} className="tint-swatch" style={{ background: s.colour }}>
              {Number(s.value.toPrecision(4))}
            </span>
          ))}
        </div>
        <p className="muted small tint-note">{table ? tintSummary(table, opt) : 'No table yet.'}</p>
      </div>
    </Modal>
  );
}
