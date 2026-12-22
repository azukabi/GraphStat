// 0.21 dialogs: plate reader layouts, the which-test guide, the command palette (Ctrl+K)
// and the colour-blind check for graphs.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, openDialog, setActive, sheetName, showToast, useStore } from '../../model/store';
import { addTable, runCommand } from '../../actions';
import { PLATE_SIZES, groupPlate, plateTable, type PlateSize } from '../../model/plate';
import { suggestTests, TABLE_NAMES, type Answers, type Goal } from '../../model/whichTest';
import { ANALYZE_TREE } from '../../model/analyses';

function Pick<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: [T, string][]; className?: string }) {
  return (
    <select className={`inp ${className ?? ''}`} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

// ---------- Plate reader layouts ----------

export function PlateDialog() {
  const [values, setValues] = useState('');
  const [labels, setLabels] = useState('');
  const [size, setSize] = useState<'auto' | `${PlateSize}`>('auto');
  const [blank, setBlank] = useState(true);
  const [name, setName] = useState('Plate');
  const res = useMemo(() => {
    if (!values.trim() || !labels.trim()) return null;
    try {
      return groupPlate(values, labels, { size: size === 'auto' ? undefined : (Number(size) as PlateSize), subtractBlank: blank });
    } catch {
      return null;
    }
  }, [values, labels, size, blank]);
  const ok = () => {
    if (!res || !res.groups.length) return showToast('Paste the plate values and a grid of well labels first.', 'error');
    addTable(plateTable(name || 'Plate', res));
    closeDialog();
  };
  return (
    <Modal title="Plate Reader Layout" onCancel={closeDialog} onOk={ok} okLabel="Create Table" okDisabled={!res?.groups.length} width={720}>
      <div className="form plate-form">
        <p className="muted">
          Paste the readings of a plate (from the reader software or a spreadsheet) and, below, the same grid with a label in each well (for example Control, Drug 1 µM, Blank). Wells with the same label become one data set. Leave unused wells empty.
        </p>
        <div className="row-2">
          <Field label="Plate">
            <Pick className="plate-size" value={size} onChange={setSize} options={[['auto', 'Find from the pasted grid'], ...(Object.keys(PLATE_SIZES) as `${PlateSize}`[]).sort((a, b) => Number(b) - Number(a)).map((k) => [k, `${k} wells (${PLATE_SIZES[Number(k) as PlateSize].join(' × ')})`] as [`${PlateSize}`, string])]} />
          </Field>
          <Field label="Table name">
            <input className="inp" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
        <Field label="Readings">
          <textarea className="inp mono plate-values" rows={6} wrap="off" value={values} onChange={(e) => setValues(e.target.value)} placeholder="Paste the grid of readings; row letters and column numbers are fine" />
        </Field>
        <Field label="Well labels">
          <textarea className="inp mono plate-labels" rows={6} wrap="off" value={labels} onChange={(e) => setLabels(e.target.value)} placeholder="The same grid with a label in each used well" />
        </Field>
        <label className="check-row">
          <input type="checkbox" checked={blank} onChange={(e) => setBlank(e.target.checked)} /> Subtract the mean of wells labelled “Blank”
        </label>
        {res && (
          <div className="plate-summary">
            <b>{res.size}-well plate</b>: {res.groups.length} group{res.groups.length === 1 ? '' : 's'}
            {res.blank !== null && <> · blank mean {res.blank.toPrecision(4)} subtracted</>}
            {res.missing > 0 && <> · {res.missing} labelled well{res.missing === 1 ? '' : 's'} without a number left out</>}
            <ul>
              {res.groups.slice(0, 12).map((g) => (
                <li key={g.label}>
                  {g.label}: {g.values.length} wells ({g.wells.slice(0, 4).join(', ')}
                  {g.wells.length > 4 ? '…' : ''})
                </li>
              ))}
              {res.groups.length > 12 && <li>and {res.groups.length - 12} more</li>}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------- Which test? ----------

export function WhichTestDialog() {
  const [a, setA] = useState<Answers>({ goal: 'compare', groups: 'two', factors: 1, paired: false, normal: 'unsure', shape: 'line', outcome: 'measure', agreeKind: 'methods' });
  const set = (p: Partial<Answers>) => setA((x) => ({ ...x, ...p }));
  const list = suggestTests(a);
  const active = useStore((s) => s.active);
  const project = useStore((s) => s.project);
  const tableId = active && project.tables[active] ? active : active && project.analyses[active] ? project.analyses[active].tableId : active && project.graphs[active] ? project.graphs[active].tableId : null;
  const kind = tableId ? project.tables[tableId]?.kind : undefined;
  const use = (type: string) => {
    closeDialog();
    runCommand(`analyze.pick:${type}`);
  };
  const yesNo = (v: boolean | undefined, f: (b: boolean) => void) => <Pick value={v ? 'yes' : 'no'} onChange={(x) => f(x === 'yes')} options={[['no', 'No'], ['yes', 'Yes']]} />;
  return (
    <Modal title="Which Test?" onCancel={closeDialog} onOk={closeDialog} okLabel="Close" width={680}>
      <div className="form which-form">
        <Field label="What do you want to know?">
          <Pick<Goal>
            className="which-goal"
            value={a.goal}
            onChange={(goal) => set({ goal })}
            options={[
              ['compare', 'Whether groups differ'],
              ['relate', 'How two measurements are related'],
              ['predict', 'Predict an outcome from several variables'],
              ['survival', 'Time until an event (survival)'],
              ['counts', 'Whether proportions or counts differ'],
              ['agree', 'Whether methods or raters agree'],
              ['explore', 'Just describe or explore the data'],
            ]}
          />
        </Field>
        {a.goal === 'compare' && (
          <>
            <Field label="How many groups?">
              <Pick className="which-groups" value={a.groups ?? 'two'} onChange={(groups) => set({ groups })} options={[['one', 'One group, against a known value'], ['two', 'Two groups'], ['more', 'Three or more groups']]} />
            </Field>
            {a.groups !== 'one' && (
              <>
                <Field label="How many grouping factors?">
                  <Pick value={String(a.factors ?? 1) as '1' | '2'} onChange={(v) => set({ factors: Number(v) as 1 | 2 })} options={[['1', 'One (e.g. treatment)'], ['2', 'Two (e.g. treatment and time)']]} />
                </Field>
                <Field label="Same subjects measured in every group?">{yesNo(a.paired, (paired) => set({ paired }))}</Field>
              </>
            )}
            <Field label="Several replicates from each subject (cells within animals)?">{yesNo(a.nested, (nested) => set({ nested }))}</Field>
            <Field label="Want to show evidence for no difference too?">{yesNo(a.bayes, (bayes) => set({ bayes }))}</Field>
          </>
        )}
        {a.goal === 'relate' && (
          <>
            <Field label="Several measurements per subject?">{yesNo(a.repeated, (repeated) => set({ repeated }))}</Field>
            {!a.repeated && (
              <Field label="What are you after?">
                <Pick value={a.shape ?? 'line'} onChange={(shape) => set({ shape })} options={[['line', 'A straight line (slope, prediction)'], ['curve', 'A curve (dose-response, decay, growth)'], ['strength', 'Only how strongly they go together']]} />
              </Field>
            )}
          </>
        )}
        {a.goal === 'counts' && <Field label="The same subjects classified twice (before and after)?">{yesNo(a.paired, (paired) => set({ paired }))}</Field>}
        {a.goal === 'predict' && (
          <Field label="The outcome is">
            <Pick value={a.outcome ?? 'measure'} onChange={(outcome) => set({ outcome })} options={[['measure', 'A measurement'], ['yesno', 'Yes or no'], ['count', 'A count']]} />
          </Field>
        )}
        {a.goal === 'agree' && (
          <Field label="Comparing">
            <Pick value={a.agreeKind ?? 'methods'} onChange={(agreeKind) => set({ agreeKind })} options={[['methods', 'Two measurement methods'], ['raters', 'Two or more raters'], ['items', 'Items of a questionnaire scale']]} />
          </Field>
        )}
        {(a.goal === 'compare' || (a.goal === 'relate' && !a.repeated && a.shape !== 'curve')) && (
          <Field label="Do the values look roughly bell-shaped, without big outliers?">
            <Pick value={a.normal ?? 'unsure'} onChange={(normal) => set({ normal })} options={[['unsure', 'Not sure'], ['yes', 'Yes'], ['no', 'No (skewed, ranks or outliers)']]} />
          </Field>
        )}
        <div className="which-list">
          {list.map((s, i) => (
            <div key={`${s.type}-${i}`} className={`which-item ${i === 0 ? 'first' : ''}`}>
              <div>
                <b>{i === 0 ? 'Suggested: ' : 'Also: '}{s.label}</b>
                <div className="muted small">
                  {s.why} Needs a {TABLE_NAMES[s.table]} table{kind && kind !== s.table ? ` (the selected table is ${TABLE_NAMES[kind]})` : ''}.
                </div>
              </div>
              <button className="btn small" onClick={() => use(s.type)} disabled={!kind}>
                Use
              </button>
            </div>
          ))}
        </div>
        {a.normal === 'unsure' && a.goal === 'compare' && <p className="muted small">Not sure about the shape? Run Test for normality first, or use the rank-based test, which is safe either way.</p>}
        {!kind && <p className="muted small">Create or select a data table, then press Use.</p>}
      </div>
    </Modal>
  );
}

// ---------- Command palette ----------

interface Entry {
  label: string;
  hint: string;
  run: () => void;
}

export function CommandPalette() {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [menu, setMenu] = useState<{ cmd: string; label: string; current: string }[]>([]);
  const project = useStore((s) => s.project);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void window.gs?.shortcutsList?.().then((l) => setMenu(l));
    input.current?.focus();
  }, []);
  const entries = useMemo(() => {
    const out: Entry[] = [];
    for (const m of menu) out.push({ label: m.label, hint: m.current ? m.current.replace('CmdOrCtrl', 'Ctrl') : 'Command', run: () => runCommand(m.cmd) });
    for (const g of ANALYZE_TREE) for (const it of g.items) out.push({ label: it.label, hint: `Analysis · ${g.label}`, run: () => runCommand(`analyze.pick:${it.type}`) });
    for (const id of project.order) out.push({ label: sheetName(project, id), hint: project.tables[id] ? 'Data table' : project.graphs[id] ? 'Graph' : project.analyses[id] ? 'Results' : 'Sheet', run: () => setActive(id) });
    out.push({ label: 'Which test should I use?', hint: 'Guide', run: () => openDialog({ kind: 'whichTest' }) });
    out.push({ label: 'Plate reader layout', hint: 'Data tools', run: () => openDialog({ kind: 'plate' }) });
    out.push({ label: 'Colour-blind check of this graph', hint: 'View', run: () => runCommand('view.cvd:deutan') });
    return out;
  }, [menu, project]);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return entries.slice(0, 40);
    const scored = entries
      .map((e) => {
        const t = `${e.label} ${e.hint}`.toLowerCase();
        if (!words.every((w) => t.includes(w))) return null;
        const l = e.label.toLowerCase();
        return { e, s: (l.startsWith(words[0]) ? 0 : l.includes(words[0]) ? 1 : 2) + l.length / 1000 };
      })
      .filter((x): x is { e: Entry; s: number } => !!x)
      .sort((a, b) => a.s - b.s);
    return scored.slice(0, 40).map((x) => x.e);
  }, [q, entries]);
  const go = (e: Entry | undefined) => {
    if (!e) return;
    closeDialog();
    e.run();
  };
  return (
    <div className="palette-back" onMouseDown={closeDialog}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          className="inp palette-input"
          placeholder="Type a command, analysis or sheet name"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setSel((s) => Math.min(shown.length - 1, s + 1));
            else if (e.key === 'ArrowUp') setSel((s) => Math.max(0, s - 1));
            else if (e.key === 'Enter') go(shown[sel]);
            else if (e.key === 'Escape') closeDialog();
            else return;
            e.preventDefault();
          }}
        />
        <div className="palette-list">
          {shown.map((e, i) => (
            <div key={`${e.label}-${e.hint}-${i}`} className={`palette-item ${i === sel ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => go(e)}>
              <span>{e.label}</span>
              <span className="muted small">{e.hint}</span>
            </div>
          ))}
          {!shown.length && <div className="muted palette-empty">Nothing matches.</div>}
        </div>
      </div>
    </div>
  );
}

// ---------- Colour-blind check ----------

export type CvdMode = 'none' | 'deutan' | 'protan' | 'tritan' | 'gray';

export const CVD_LABELS: Record<Exclude<CvdMode, 'none'>, string> = {
  deutan: 'Deuteranopia (green-blind, most common)',
  protan: 'Protanopia (red-blind)',
  tritan: 'Tritanopia (blue-blind)',
  gray: 'Grayscale (printing in black and white)',
};

// Full-severity simulation matrices for linear RGB (Machado, Oliveira and Fernandes, 2009) and a luminance row for grayscale.
export const CVD_MATRICES: Record<Exclude<CvdMode, 'none'>, number[]> = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  gray: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
};

/** SVG filters applied to the graph page while a check is on. */
export function CvdFilters() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      <defs>
        {(Object.keys(CVD_MATRICES) as (keyof typeof CVD_MATRICES)[]).map((k) => {
          const m = CVD_MATRICES[k];
          return (
            <filter key={k} id={`gs-cvd-${k}`} colorInterpolationFilters="linearRGB">
              <feColorMatrix type="matrix" values={`${m[0]} ${m[1]} ${m[2]} 0 0 ${m[3]} ${m[4]} ${m[5]} 0 0 ${m[6]} ${m[7]} ${m[8]} 0 0 0 0 0 1 0`} />
            </filter>
          );
        })}
      </defs>
    </svg>
  );
}

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function parseColor(s: string): [number, number, number] | null {
  const h = s.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(h);
  if (m) return [0, 1, 2].map((i) => parseInt(m![1][i] + m![1][i], 16) / 255) as [number, number, number];
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(h);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16) / 255) as [number, number, number];
  m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(h);
  if (m) return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
  return null;
}

/** The colour as seen with the given colour vision, in sRGB 0..1. */
export function simulate(rgb: [number, number, number], mode: Exclude<CvdMode, 'none'>): [number, number, number] {
  const m = CVD_MATRICES[mode];
  const l = rgb.map(lin);
  return [0, 1, 2].map((r) => gam(Math.min(1, Math.max(0, m[r * 3] * l[0] + m[r * 3 + 1] * l[1] + m[r * 3 + 2] * l[2])))) as [number, number, number];
}

function lab([r, g, b]: [number, number, number]) {
  const [R, G, B] = [r, g, b].map(lin);
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

export function colorDistance(a: [number, number, number], b: [number, number, number]) {
  const p = lab(a);
  const q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

const hex = (c: [number, number, number]) => `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;

/** Pairs of graph colours that are easy to tell apart normally but close for the given colour vision. */
export function confusingPairs(colors: string[], mode: Exclude<CvdMode, 'none'>, limit = 12): [string, string][] {
  const uniq = [...new Set(colors.map((c) => parseColor(c)).filter((c): c is [number, number, number] => !!c).map(hex))];
  const real = uniq.filter((c) => !['#ffffff', '#000000'].includes(c));
  const out: [string, string][] = [];
  for (let i = 0; i < real.length; i++)
    for (let j = i + 1; j < real.length; j++) {
      const a = parseColor(real[i])!;
      const b = parseColor(real[j])!;
      if (colorDistance(a, b) >= 20 && colorDistance(simulate(a, mode), simulate(b, mode)) < limit) out.push([real[i], real[j]]);
    }
  return out;
}

/** Colours used for data in the graph currently on screen. */
export function graphColors(): string[] {
  const svg = document.querySelector('.graph-page svg');
  if (!svg) return [];
  const out: string[] = [];
  svg.querySelectorAll<SVGElement>('[fill],[stroke]').forEach((el) => {
    for (const a of ['fill', 'stroke']) {
      const v = el.getAttribute(a);
      if (v && v !== 'none' && !v.startsWith('url(')) out.push(v);
    }
  });
  return out;
}

export function CvdBanner() {
  const mode = useStore((s) => s.cvd);
  if (!mode || mode === 'none') return null;
  return (
    <div className="banner cvd-banner">
      Colour check: graphs shown as seen with {CVD_LABELS[mode].replace(/ \(.*\)/, '').toLowerCase()}.
      {(Object.keys(CVD_LABELS) as (keyof typeof CVD_LABELS)[]).map((k) => (
        <button key={k} className={`btn small ${k === mode ? 'primary' : ''}`} onClick={() => runCommand(`view.cvd:${k}`)} title={CVD_LABELS[k]}>
          {CVD_LABELS[k].replace(/ \(.*\)/, '')}
        </button>
      ))}
      <button className="btn small" onClick={() => runCommand('view.cvd:none')}>
        Turn off
      </button>
    </div>
  );
}

export function cvdReport(mode: Exclude<CvdMode, 'none'>): string {
  const pairs = confusingPairs(graphColors(), mode);
  if (!document.querySelector('.graph-page svg')) return `Showing graphs as seen with ${CVD_LABELS[mode].replace(/ \(.*\)/, '').toLowerCase()}.`;
  return pairs.length
    ? `${pairs.length} pair${pairs.length === 1 ? '' : 's'} of colours in this graph look alike with ${CVD_LABELS[mode].replace(/ \(.*\)/, '').toLowerCase()} (${pairs
        .slice(0, 3)
        .map(([a, b]) => `${a} and ${b}`)
        .join('; ')}). Try a colour-blind safe scheme, or different symbols.`
    : `The colours of this graph stay distinct with ${CVD_LABELS[mode].replace(/ \(.*\)/, '').toLowerCase()}.`;
}
