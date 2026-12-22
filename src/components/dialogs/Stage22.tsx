// 0.22 dialogs: paste with preview, saved cleaning steps and project versions.
import { useEffect, useMemo, useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, showToast, useStore } from '../../model/store';
import { addTable } from '../../actions';
import { makeTable } from '../../model/table';
import { buildPaste, detectPaste, splitText, type PasteOptions } from '../../model/smartPaste';
import { STEP_LABELS, applySteps, deleteRecipe, describeStep, saveRecipe, savedRecipes, type CleanStep } from '../../model/cleaning';
import { deleteVersion, diffVersion, restoreVersion, saveVersion, versionSummary } from '../../model/versions';
import type { Id, ProjectVersion } from '../../model/types';

// ---------- Paste with preview ----------

export function PasteDialog() {
  const [text, setText] = useState('');
  const [opts, setOpts] = useState<PasteOptions | null>(null);
  const [name, setName] = useState('Pasted data');
  useEffect(() => {
    void navigator.clipboard
      ?.readText?.()
      .then((t) => {
        if (t && t.trim()) {
          setText(t);
          setOpts(detectPaste(t).opts);
        }
      })
      .catch(() => {});
  }, []);
  const grid = useMemo(() => (opts ? splitText(text, opts.sep) : []), [text, opts]);
  const res = useMemo(() => (opts && grid.length ? buildPaste(grid, opts) : null), [grid, opts]);
  const set = (p: Partial<PasteOptions>) => setOpts((o) => (o ? { ...o, ...p } : o));
  const ncol = Math.max(0, ...grid.map((r) => r.length));
  const colNames = Array.from({ length: ncol }, (_, c) => (opts?.header ? grid[0]?.[c] : '') || `Column ${c + 1}`);
  const ok = () => {
    if (!res || !res.columns.length) return showToast('Paste some numbers first.', 'error');
    addTable(makeTable(name || 'Pasted data', 'raw', res.titles.map((t, i) => ({ title: t, values: [res.columns[i]] }))));
    closeDialog();
  };
  const rows = res ? Math.min(8, Math.max(0, ...res.columns.map((c) => c.length))) : 0;
  return (
    <Modal title="Paste with Preview" onCancel={closeDialog} onOk={ok} okLabel="Create Table" okDisabled={!res?.columns.length} width={760}>
      <div className="form paste-form">
        <p className="muted">Paste text copied from a spreadsheet, a web page or an instrument. Graph stat guesses the layout; check the preview, change anything that is wrong, and a new column table is made.</p>
        <textarea
          className="inp mono paste-text"
          rows={6}
          wrap="off"
          value={text}
          placeholder="Paste here (Ctrl+V)"
          onChange={(e) => {
            setText(e.target.value);
            setOpts(e.target.value.trim() ? detectPaste(e.target.value).opts : null);
          }}
        />
        {opts && (
          <div className="paste-opts">
            <Field label="Columns separated by">
              <select className="inp sm paste-sep" value={opts.sep} onChange={(e) => set({ sep: e.target.value as PasteOptions['sep'] })}>
                <option value="tab">Tabs</option>
                <option value="comma">Commas</option>
                <option value="semicolon">Semicolons</option>
                <option value="space">Spaces</option>
              </select>
            </Field>
            <label className="check-row">
              <input type="checkbox" className="paste-comma" checked={opts.decimalComma} onChange={(e) => set({ decimalComma: e.target.checked })} /> Decimal commas (1,5 = one and a half)
            </label>
            <label className="check-row">
              <input type="checkbox" checked={opts.header} onChange={(e) => set({ header: e.target.checked })} /> First row holds titles
            </label>
            <Field label="Layout">
              <select className="inp sm paste-layout" value={opts.layout} onChange={(e) => set({ layout: e.target.value as PasteOptions['layout'] })}>
                <option value="wide">Each column is a group</option>
                <option value="long">One column of group names, one of values</option>
              </select>
            </Field>
            {opts.layout === 'long' && (
              <>
                <Field label="Group names in">
                  <select className="inp sm" value={opts.labelCol} onChange={(e) => set({ labelCol: Number(e.target.value) })}>
                    {colNames.map((n, i) => (
                      <option key={i} value={i}>
                        {n}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Values in">
                  <select className="inp sm" value={opts.valueCol} onChange={(e) => set({ valueCol: Number(e.target.value) })}>
                    {colNames.map((n, i) => (
                      <option key={i} value={i}>
                        {n}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            <Field label="Table name">
              <input className="inp sm" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
        )}
        {res && res.columns.length > 0 && (
          <div className="paste-preview">
            <div className="side-head">
              Preview: {res.columns.length} data set{res.columns.length === 1 ? '' : 's'}, up to {Math.max(...res.columns.map((c) => c.length))} values
              {res.skipped > 0 && <span className="warn-text"> · {res.skipped} cell{res.skipped === 1 ? '' : 's'} that are not numbers left out</span>}
            </div>
            <table className="res-table">
              <thead>
                <tr>
                  {res.titles.slice(0, 10).map((t, i) => (
                    <th key={i}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: rows }, (_, r) => (
                  <tr key={r}>
                    {res.columns.slice(0, 10).map((c, i) => (
                      <td key={i}>{c[r] ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------- Cleaning steps ----------

const NEW_STEP: Record<CleanStep['kind'], CleanStep> = {
  sentinel: { kind: 'sentinel', value: -999 },
  range: { kind: 'range', min: 0, max: null },
  outliers: { kind: 'outliers', k: 3 },
  transform: { kind: 'transform', fn: 'log10' },
  round: { kind: 'round', decimals: 2 },
  dropEmptyRows: { kind: 'dropEmptyRows' },
};

function numOrNull(s: string) {
  if (s.trim() === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function CleaningDialog({ tableId }: { tableId: Id | null }) {
  const table = useStore((s) => (tableId ? s.project.tables[tableId] : undefined));
  const [steps, setSteps] = useState<CleanStep[]>([]);
  const [recipes, setRecipes] = useState(savedRecipes);
  const [recipeName, setRecipeName] = useState('');
  const preview = useMemo(() => (table && steps.length ? applySteps(table, steps) : null), [table, steps]);
  if (!table) {
    return (
      <Modal title="Cleaning Steps" onCancel={closeDialog} onOk={closeDialog}>
        <p>Select a data table first.</p>
      </Modal>
    );
  }
  const setStep = (i: number, s: CleanStep) => setSteps((l) => l.map((x, k) => (k === i ? s : x)));
  const ok = () => {
    if (!preview) return showToast('Add at least one step.', 'error');
    addTable(preview.table);
    closeDialog();
    showToast(`Made "${preview.table.name}": ${preview.changed} change${preview.changed === 1 ? '' : 's'}. The original table is unchanged.`);
  };
  return (
    <Modal title={`Cleaning Steps for ${table.name}`} onCancel={closeDialog} onOk={ok} okLabel="Make Cleaned Copy" okDisabled={!steps.length} width={680}>
      <div className="form clean-form">
        <p className="muted">Steps run in order on a copy of the table. Save them under a name to run the same cleaning on the next batch of data.</p>
        {recipes.length > 0 && (
          <Field label="Saved steps">
            <div className="clean-recipes">
              {recipes.map((r) => (
                <span key={r.name} className="clean-recipe">
                  <button className="btn small" onClick={() => setSteps(r.steps)}>
                    {r.name}
                  </button>
                  <button
                    className="btn small"
                    title={`Delete ${r.name}`}
                    onClick={() => {
                      deleteRecipe(r.name);
                      setRecipes(savedRecipes());
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </Field>
        )}
        <ol className="clean-steps">
          {steps.map((s, i) => (
            <li key={i} className="clean-step">
              <span>{STEP_LABELS[s.kind]}</span>
              {s.kind === 'sentinel' && <input className="inp sm" style={{ width: 80 }} defaultValue={s.value} onChange={(e) => numOrNull(e.target.value) !== null && setStep(i, { ...s, value: numOrNull(e.target.value)! })} />}
              {s.kind === 'range' && (
                <>
                  below <input className="inp sm" style={{ width: 70 }} defaultValue={s.min ?? ''} onChange={(e) => setStep(i, { ...s, min: numOrNull(e.target.value) })} /> or above{' '}
                  <input className="inp sm" style={{ width: 70 }} defaultValue={s.max ?? ''} onChange={(e) => setStep(i, { ...s, max: numOrNull(e.target.value) })} />
                </>
              )}
              {s.kind === 'outliers' && (
                <select className="inp sm" value={s.k} onChange={(e) => setStep(i, { ...s, k: Number(e.target.value) })}>
                  {[1.5, 2, 3].map((k) => (
                    <option key={k} value={k}>
                      k = {k}
                    </option>
                  ))}
                </select>
              )}
              {s.kind === 'transform' && (
                <>
                  <select className="inp sm" value={s.fn} onChange={(e) => setStep(i, { ...s, fn: e.target.value as typeof s.fn })}>
                    <option value="log10">Log10</option>
                    <option value="ln">Natural log</option>
                    <option value="log2">Log2</option>
                    <option value="sqrt">Square root</option>
                    <option value="scale">Multiply by</option>
                  </select>
                  {s.fn === 'scale' && <input className="inp sm" style={{ width: 70 }} defaultValue={s.factor ?? 1} onChange={(e) => numOrNull(e.target.value) !== null && setStep(i, { ...s, factor: numOrNull(e.target.value)! })} />}
                </>
              )}
              {s.kind === 'round' && (
                <select className="inp sm" value={s.decimals} onChange={(e) => setStep(i, { ...s, decimals: Number(e.target.value) })}>
                  {[0, 1, 2, 3, 4].map((d) => (
                    <option key={d} value={d}>
                      {d} decimals
                    </option>
                  ))}
                </select>
              )}
              <button className="btn small" onClick={() => setSteps((l) => l.filter((_, k) => k !== i))}>
                Remove
              </button>
            </li>
          ))}
        </ol>
        <select className="inp clean-add" value="" onChange={(e) => e.target.value && setSteps((l) => [...l, NEW_STEP[e.target.value as CleanStep['kind']]])}>
          <option value="">Add a step…</option>
          {(Object.keys(STEP_LABELS) as CleanStep['kind'][]).map((k) => (
            <option key={k} value={k}>
              {STEP_LABELS[k]}
            </option>
          ))}
        </select>
        {preview && (
          <p className="muted clean-preview">
            {steps.map(describeStep).join(' → ')}: {preview.changed} change{preview.changed === 1 ? '' : 's'}.
          </p>
        )}
        {steps.length > 0 && (
          <div className="row-inline">
            <input className="inp sm clean-name" placeholder="Name these steps" value={recipeName} onChange={(e) => setRecipeName(e.target.value)} />
            <button
              className="btn small clean-save"
              disabled={!recipeName.trim()}
              onClick={() => {
                saveRecipe({ name: recipeName.trim(), steps });
                setRecipes(savedRecipes());
                showToast(`Saved the steps as "${recipeName.trim()}".`);
              }}
            >
              Save Steps
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------- Project versions ----------

const NO_VERSIONS: ProjectVersion[] = [];

export function VersionsDialog() {
  const versions = useStore((s) => s.project.versions ?? NO_VERSIONS);
  const project = useStore((s) => s.project);
  const [name, setName] = useState('');
  const [diff, setDiff] = useState<{ name: string; lines: string[] } | null>(null);
  return (
    <Modal title="Project Versions" onCancel={closeDialog} onOk={closeDialog} okLabel="Close" width={600}>
      <div className="form versions-form">
        <p className="muted">A version is a snapshot of the whole project: tables, analyses, graphs and layouts. Versions are saved inside the .gstat file. Restoring keeps the current state as a version too, so nothing is lost.</p>
        <div className="row-inline">
          <input className="inp version-name" placeholder="Name, e.g. Before removing outliers" value={name} onChange={(e) => setName(e.target.value)} />
          <button
            className="btn version-save"
            onClick={() => {
              const v = saveVersion(name);
              setName('');
              showToast(`Saved the version "${v.name}".`);
            }}
          >
            Save Version
          </button>
        </div>
        {versions.length === 0 ? (
          <p className="muted">No versions yet.</p>
        ) : (
          <ul className="version-list">
            {[...versions].reverse().map((v) => (
              <li key={v.id} className="version-item">
                <div>
                  <b>{v.name}</b>
                  <div className="muted small">
                    {new Date(v.at).toLocaleString()} · {versionSummary(v)}
                  </div>
                </div>
                <span>
                  <button className="btn small version-diff" onClick={() => setDiff({ name: v.name, lines: diffVersion(v, project) })}>
                    Compare with Now
                  </button>
                  <button
                    className="btn small version-restore"
                    onClick={() => {
                      restoreVersion(v.id);
                      showToast(`Restored "${v.name}". Undo (Ctrl+Z) goes back.`);
                    }}
                  >
                    Restore
                  </button>
                  <button className="btn small" onClick={() => deleteVersion(v.id)}>
                    Delete
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {diff && (
          <div className="version-diff-box">
            <div className="side-head">Changes since “{diff.name}”</div>
            <ul>
              {diff.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}
