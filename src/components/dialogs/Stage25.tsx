// Lab assistants (0.25): paste a table from Excel, ImageJ or any software, say which column is
// which, and Graph stat makes the table, the analysis and a graph of the groups.
import { useMemo, useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import { checkFigure, makeConsistent } from '../../graph/figureCheck';
import { addAssay } from '../../actions';
import { readImportFile } from '../../file/importData';
import { parsePasted } from '../../model/paste';
import { analysisDef } from '../../model/analyses';
import { findSample } from '../../model/gallery';
import { makeMultivarTable } from '../../model/table';
import type { AnalysisType, DataTable, Graph, Id, Layout } from '../../model/types';
import { ASSAY_ROLES, BlotSettings, ClonogenicSettings, ComboSettings, KineticsSettings, ParticleSettings, ProteinSettings, ScratchSettings, TimecourseSettings, ViabilitySettings, roleColumn, type Role } from './Stage25Forms';
import { Select } from './Stage24Forms';

interface AssaySpec {
  title: string;
  intro: string;
  sample: string;
  graphName: string;
  /** The analysis run on the group graph's table, instead of a t test or ANOVA. */
  follow?: { type: AnalysisType; params: Record<string, unknown> };
  logX?: boolean;
  defaults: Record<string, unknown>;
  /** Roles whose values stay words even when they look like numbers (blot "1", sample "12"). */
  textRoles: string[];
}

export const ASSAYS: Partial<Record<AnalysisType, AssaySpec>> = {
  blot: {
    title: 'Western Blot Assistant',
    intro: 'Paste one row per lane: its group, the target band and the loading control band (for example Area from ImageJ). Add a Blot column when lanes come from more than one blot.',
    sample: 'mvBlot',
    graphName: 'Fold change by group',
    defaults: { control: '', log2: false, compare: 'auto' },
    textRoles: ['sample', 'group', 'blot'],
  },
  protein: {
    title: 'Protein Assay Assistant (Bradford or BCA)',
    intro: 'Paste one row per well: Type (Standard, Blank or Sample), the sample name, the standard concentration, the reading and the dilution.',
    sample: 'mvProtein',
    graphName: '',
    defaults: { model: 'linear', units: 'µg/mL', targetUg: 20, laneVolume: 20, ciLevel: 0.95 },
    textRoles: ['type', 'sample'],
  },
  viability: {
    title: 'Cell Viability Assistant (IC50)',
    intro: 'Paste one row per well: Type (Blank, Control or Sample), the compound, its concentration and the reading. Controls without a compound count for every compound.',
    sample: 'mvViability',
    graphName: 'Dose-response',
    follow: { type: 'nonlin', params: { model: 'logInhibitor4', ciLevel: 0.95, ciMethod: 'profile', fixed: {}, interpolate: false } },
    defaults: { measure: 'viability', constrain: 'none', units: 'µM' },
    textRoles: ['type', 'compound'],
  },
  kinetics: {
    title: 'Enzyme Kinetics Assistant',
    intro: 'Paste one row per rate: the substrate concentration, the rate, and the inhibitor concentration when there is one (0 for none).',
    sample: 'mvKinetics',
    graphName: '',
    defaults: { substrateUnits: 'mM', rateUnits: 'µmol/min', inhibitorUnits: 'µM' },
    textRoles: [],
  },
  timecourse: {
    title: 'Time Course Assistant',
    intro: 'Paste one row per reading: the subject, its group, the time and the reading. The first reading of each subject is its baseline unless you choose otherwise.',
    sample: 'mvTimecourse',
    graphName: 'Area under the curve by group',
    defaults: { change: 'absolute', baseline: 'first', peak: 'max', compare: 'auto', control: '', timeUnits: 'min', valueUnits: '' },
    textRoles: ['subject', 'group'],
  },
  combo: {
    title: 'Drug Combination Assistant (Synergy)',
    intro: 'Paste one row per well: the dose of each drug and the reading. Every dose of one drug alone (the other at 0) and an untreated well (both at 0) are needed.',
    sample: 'mvCombo',
    graphName: '',
    defaults: { measure: 'viability', nameA: '', nameB: '', units: 'µM' },
    textRoles: ['typ'],
  },
  clonogenic: {
    title: 'Colony Formation Assistant (Clonogenic)',
    intro: 'Paste one row per plate: its group, the experiment, the dose, how many cells were seeded and how many colonies were counted.',
    sample: 'mvClono',
    graphName: 'Surviving fraction by group',
    defaults: { model: 'lq', doseUnits: 'Gy' },
    textRoles: ['group', 'rep'],
  },
  scratch: {
    title: 'Wound Healing Assistant (Scratch)',
    intro: 'Paste one row per measurement: the well or image, its group, the time and the wound area or width. Each well needs a reading at time 0.',
    sample: 'mvScratch',
    graphName: 'Closure rate by group',
    defaults: { timeUnits: 'h', compare: 'auto', control: '' },
    textRoles: ['well', 'group'],
  },
  pk: {
    title: 'Pharmacokinetics Assistant (No Model)',
    intro: 'Paste one row per sample: the subject, the time after the dose, the concentration measured, and the dose given. Each subject needs at least three time points.',
    sample: 'mvPk',
    graphName: '',
    defaults: { trapezoid: 'linlog', tailPoints: 3 },
    textRoles: ['subject', 'group'],
  },
  lod: {
    title: 'Detection and Quantification Limits',
    intro: 'Paste the calibration standards: the concentration of each (0 for a blank) and the signal measured. Three or more blanks let the limits be worked out from the blank noise.',
    sample: 'mvCalib',
    graphName: '',
    defaults: { basis: 'residual', kLod: 3.3, kLoq: 10 },
    textRoles: ['type'],
  },
  qc: {
    title: 'Quality Control Chart',
    intro: 'Paste one row per run of the control, in the order they were measured: the run or date, the control level and the reading.',
    sample: 'mvControl',
    graphName: '',
    defaults: { rules: ['1-3s', '1-2s', '2-2s', 'R-4s', '4-1s', '10x'] },
    textRoles: ['label', 'level'],
  },
  f2: {
    title: 'Release Profile Similarity (f2)',
    intro: 'Paste one row per time point: the time, the percentage released by the reference batch and the percentage released by the test batch.',
    sample: 'mvRelease',
    graphName: '',
    defaults: {},
    textRoles: [],
  },
  particles: {
    title: 'Particle Count Assistant (ImageJ)',
    intro: 'Paste the Results of Analyze Particles (one row per particle, with Label and Area) or the Summary (one row per image, with Count), and add a Group column.',
    sample: 'mvParticles',
    graphName: 'Particles by group',
    defaults: { compare: 'auto', control: '', minArea: null, maxArea: null, fieldArea: null, areaUnits: '' },
    textRoles: ['image', 'group'],
  },
};

type Cols = { title: string; values: string[] }[];

/** Columns from pasted text; the first row holds the titles when titles is on. */
export function colsFromText(text: string, titles: boolean): Cols {
  const p = parsePasted(text);
  const rows = p.titles ? [p.titles, ...p.rows] : p.rows;
  if (!rows.length) return [];
  const head = titles ? rows[0] : rows[0].map((_, j) => `Column ${j + 1}`);
  const body = titles ? rows.slice(1) : rows;
  const width = Math.max(head.length, ...body.map((r) => r.length));
  return Array.from({ length: width }, (_, j) => ({ title: (head[j] ?? '').trim() || `Column ${j + 1}`, values: body.map((r) => (r[j] ?? '').trim()) }));
}

function colsFromTable(t: DataTable): Cols {
  return t.dataSets.map((d) => ({
    title: d.title,
    values: Array.from({ length: t.rowCount }, (_, i) => {
      const tx = d.text?.[i];
      if (tx) return tx;
      const v = d.sub[0]?.[i];
      return v === null || v === undefined ? '' : String(v);
    }),
  }));
}

const isNum = (s: string) => s !== '' && Number.isFinite(Number(s.replace(',', '.')));

/**
 * ImageJ's gel analyzer and Measure give one line per band. Reads the Area column when the
 * pasted lines have titles, else the last number on each line.
 */
export function bandValues(text: string): number[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  const split = (l: string) => l.split(/\t|,(?=\s*\S)|\s{2,}/).map((x) => x.trim());
  const head = split(lines[0]);
  const area = head.findIndex((h) => /^(area|intdens|rawintdens|integrated density)$/i.test(h));
  const body = head.some((h) => h && !isNum(h)) ? lines.slice(1) : lines;
  const out: number[] = [];
  for (const l of body) {
    const cells = split(l);
    const pick = area >= 0 ? cells[area] : [...cells].reverse().find(isNum);
    if (pick !== undefined && isNum(pick)) out.push(Number(pick.replace(',', '.')));
  }
  return out;
}

/** "Control x2, Drug x2" or one name per line; a list shorter than the lanes repeats. */
export function laneGroups(text: string, lanes: number): string[] {
  const parts = text.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
  const list: string[] = [];
  for (const p of parts) {
    const m = p.match(/^(.*?)\s*[x×*]\s*(\d+)$/i);
    if (m && m[1]) for (let k = 0; k < Number(m[2]); k++) list.push(m[1].trim());
    else list.push(p);
  }
  if (!list.length) return [];
  return Array.from({ length: lanes }, (_, i) => list[i % list.length]);
}

/** Builds the analysis table: words stay words in the text roles; other columns become numbers where they can. */
export function buildAssayTable(name: string, cols: Cols, textCols: string[]): DataTable {
  const n = Math.max(0, ...cols.map((c) => c.values.length));
  const vars = cols.map((c) => {
    const vals = Array.from({ length: n }, (_, i) => c.values[i] ?? '');
    const asText = textCols.includes(c.title) || vals.some((v) => v !== '' && !isNum(v));
    return { title: c.title, values: vals.map((v) => (v === '' ? null : asText ? v : Number(v.replace(',', '.')))) };
  });
  return makeMultivarTable(name, vars);
}

export function AssayDialog({ type }: { type: AnalysisType }) {
  const spec = ASSAYS[type];
  const roles: Role[] = ASSAY_ROLES[type] ?? [];
  const [cols, setCols] = useState<Cols>([]);
  const [text, setText] = useState('');
  const [titles, setTitles] = useState(true);
  const [params, setParams] = useState<Record<string, unknown>>(() => ({ ...(spec?.defaults ?? {}) }));
  const [name, setName] = useState(() => analysisDef(type)?.label.replace(/ \(.*\)$/, '') ?? 'Assay');
  const [groupGraph, setGroupGraph] = useState(true);
  // ImageJ lanes (blot)
  const [tBands, setTBands] = useState('');
  const [lBands, setLBands] = useState('');
  const [groupsText, setGroupsText] = useState('');
  const [blotName, setBlotName] = useState('1');
  const names = cols.map((c) => c.title);
  const set = (p: Record<string, unknown>) => setParams((x) => ({ ...x, ...p }));

  const groups = useMemo(() => {
    const r = roles.find((x) => x.key === 'group');
    const col = r ? cols.find((c) => c.title === roleColumn(r, params, names)) : undefined;
    return col ? [...new Set(col.values.filter(Boolean))] : [];
  }, [cols, params, names, roles]);

  if (!spec) return null;

  const usePaste = (t: string) => {
    setText(t);
    setCols(colsFromText(t, titles));
  };
  const loadFile = async () => {
    const picked = await window.gs.importPick();
    if (!picked) return;
    try {
      const f = readImportFile(picked.name, picked.bytes);
      const grid = f.sheets[0]?.grid ?? [];
      usePaste(grid.map((r) => r.join('\t')).join('\n'));
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    }
  };
  const loadExample = () => {
    const s = findSample(spec.sample);
    if (!s) return;
    const c = colsFromTable(s.build());
    setCols(c);
    setText([c.map((x) => x.title).join('\t'), ...Array.from({ length: c[0]?.values.length ?? 0 }, (_, i) => c.map((x) => x.values[i]).join('\t'))].join('\n'));
  };
  const addLanes = () => {
    const tv = bandValues(tBands);
    const lv = bandValues(lBands);
    if (!tv.length || !lv.length) return showToast('Paste the target bands and the loading control bands.', 'error');
    if (tv.length !== lv.length) return showToast(`${tv.length} target bands but ${lv.length} loading control bands: each lane needs both.`, 'error');
    const gs = laneGroups(groupsText, tv.length);
    if (!gs.length) return showToast('Type the group of each lane, for example "Control x2, Drug x2".', 'error');
    const base: Cols = cols.length ? cols : ['Sample', 'Group', 'Blot', 'Target', 'Loading control'].map((t) => ({ title: t, values: [] }));
    const byRole = (k: string) => {
      const r = roles.find((x) => x.key === k)!;
      return base.findIndex((c) => c.title === (roleColumn(r, params, base.map((b) => b.title)) || r.def));
    };
    const next = base.map((c) => ({ ...c, values: [...c.values] }));
    const start = next[0]?.values.length ?? 0;
    const put = (k: string, vals: string[]) => {
      let j = byRole(k);
      if (j < 0) {
        next.push({ title: roles.find((x) => x.key === k)!.def, values: Array(start).fill('') });
        j = next.length - 1;
      }
      next[j].values.push(...vals);
    };
    put('sample', tv.map((_, i) => `Blot ${blotName || '1'} lane ${i + 1}`));
    put('group', gs);
    put('blot', tv.map(() => blotName || '1'));
    put('target', tv.map(String));
    put('loading', lv.map(String));
    const len = Math.max(...next.map((c) => c.values.length));
    next.forEach((c) => {
      while (c.values.length < len) c.values.push('');
    });
    setCols(next);
    setTBands('');
    setLBands('');
    setBlotName(String((Number(blotName) || 1) + 1));
    showToast(`Added ${tv.length} lanes.`);
  };

  const ok = () => {
    const missing = roles.filter((r) => !r.optional && !roleColumn(r, params, names));
    if (!cols.length) return showToast('Paste your table first, or load a file or the example.', 'error');
    if (missing.length) return showToast(`Pick the column for: ${missing.map((r) => r.label).join(', ')}.`, 'error');
    const textCols = spec.textRoles.map((k) => roleColumn(roles.find((r) => r.key === k)!, params, names)).filter(Boolean);
    const table = buildAssayTable(name.trim() || 'Assay', cols, textCols);
    const columns = Object.fromEntries(roles.map((r) => [r.key, roleColumn(r, params, names)]));
    addAssay(type, table, { ...params, columns }, { groupGraph: groupGraph && !!spec.graphName, graphName: spec.graphName, follow: spec.follow, logX: spec.logX });
    closeDialog();
  };

  const preview = cols.length ? Math.min(8, cols[0].values.length) : 0;
  return (
    <Modal title={spec.title} onOk={ok} okLabel="Create" onCancel={closeDialog} width={820}>
      <div className="assay-dialog">
        <p className="muted">{spec.intro}</p>
        <div className="assay-tools">
          <button className="btn" onClick={loadFile}>
            Load from a file…
          </button>
          <button className="btn assay-example" onClick={loadExample}>
            Use the example
          </button>
          <label className="check-row">
            <input type="checkbox" checked={titles} onChange={(e) => { setTitles(e.target.checked); if (text) setCols(colsFromText(text, e.target.checked)); }} /> First row holds the column titles
          </label>
        </div>
        <textarea className="inp assay-paste" rows={5} placeholder="Paste here (Ctrl+V) from Excel, ImageJ or any table" value={text} onChange={(e) => usePaste(e.target.value)} />
        {type === 'blot' && (
          <details className="assay-imagej">
            <summary>Or add lanes from ImageJ results</summary>
            <div className="assay-imagej-grid">
              <Field label="Target bands (paste the Results)">
                <textarea className="inp ij-target" rows={4} value={tBands} onChange={(e) => setTBands(e.target.value)} />
              </Field>
              <Field label="Loading control bands">
                <textarea className="inp ij-loading" rows={4} value={lBands} onChange={(e) => setLBands(e.target.value)} />
              </Field>
              <Field label="Group of each lane, in order">
                <textarea className="inp ij-groups" rows={4} placeholder="Control x2, Low dose x2, High dose x2" value={groupsText} onChange={(e) => setGroupsText(e.target.value)} />
              </Field>
            </div>
            <div className="assay-tools">
              <Field label="Blot">
                <input className="inp ij-blot" style={{ width: 60 }} value={blotName} onChange={(e) => setBlotName(e.target.value)} />
              </Field>
              <button className="btn ij-add" onClick={addLanes}>
                Add these lanes
              </button>
              <span className="muted small">Uses the Area column, or the last number on each line. Add each blot in turn.</span>
            </div>
          </details>
        )}
        {preview > 0 && (
          <div className="assay-preview">
            <table>
              <thead>
                <tr>
                  {cols.map((c, j) => (
                    <th key={j}>{c.title}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: preview }, (_, i) => (
                  <tr key={i}>
                    {cols.map((c, j) => (
                      <td key={j}>{c.values[i]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="muted small">{cols[0].values.length} rows</div>
          </div>
        )}
        <div className="assay-cols">
          <div>
            <div className="side-head">Which column is which</div>
            {roles.map((r) => {
              const v = roleColumn(r, params, names);
              return (
                <Field key={r.key} label={r.label}>
                  <Select
                    className={`role-${r.key}`}
                    value={v}
                    onChange={(x) => set({ columns: { ...((params.columns as Record<string, string>) ?? {}), [r.key]: x } })}
                    options={[...(r.optional || !v ? ([['', r.optional ? '(none)' : '(pick a column)']] as [string, string][]) : []), ...names.map((nm) => [nm, nm] as [string, string])]}
                  />
                </Field>
              );
            })}
          </div>
          <div>
            <div className="side-head">Settings</div>
            {type === 'blot' && <BlotSettings params={params} set={set} groups={groups} />}
            {type === 'protein' && <ProteinSettings params={params} set={set} />}
            {type === 'viability' && <ViabilitySettings params={params} set={set} />}
            {type === 'kinetics' && <KineticsSettings params={params} set={set} />}
            {type === 'timecourse' && <TimecourseSettings params={params} set={set} groups={groups} />}
            {type === 'particles' && <ParticleSettings params={params} set={set} groups={groups} />}
            {type === 'combo' && <ComboSettings params={params} set={set} />}
            {type === 'clonogenic' && <ClonogenicSettings params={params} set={set} />}
            {type === 'scratch' && <ScratchSettings params={params} set={set} groups={groups} />}
            <Field label="Table name">
              <input className="inp assay-name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            {spec.graphName && (
              <label className="check-row">
                <input type="checkbox" checked={groupGraph} onChange={(e) => setGroupGraph(e.target.checked)} /> {spec.follow ? 'Also make a graph with the fitted curves' : 'Also make a graph of the groups, with a test'}
              </label>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Figure check (0.25): differences in font, text sizes and colours between the graphs of a page. */
export function FigureCheckDialog({ layoutId }: { layoutId: Id }) {
  const layout = useStore((s) => s.project.layouts?.[layoutId]);
  const graphs = useStore((s) => s.project.graphs);
  const issues = useMemo(() => (layout ? checkFigure(layout, graphs) : []), [layout, graphs]);
  if (!layout) return null;
  const fix = () => {
    edit('Make the figure consistent', (p) => {
      const l = p.layouts?.[layoutId];
      if (l) makeConsistent(l as Layout, p.graphs as Record<string, Graph>);
    });
    showToast('Every graph on the page now uses the same font, sizes and colours.');
  };
  return (
    <Modal title={`Check figure: ${layout.name}`} onOk={closeDialog} okLabel="Close" onCancel={closeDialog} width={620}>
      {issues.length === 0 ? (
        <p className="chk-ok figure-ok">Every graph on this page uses the same font, text sizes, colour scheme and frame.</p>
      ) : (
        <>
          <table className="res-table figure-issues">
            <thead>
              <tr>
                <th>Setting</th>
                <th>Most graphs</th>
                <th>Different</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((is) => (
                <tr key={is.what}>
                  <td>{is.what}</td>
                  <td>{is.common}</td>
                  <td>{is.odd.map((o) => `${o.graph}: ${o.value}`).join('; ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn figure-fix" onClick={fix}>
            Make them all like most graphs
          </button>
        </>
      )}
      <p className="muted small">Panels of one figure read best with one font, the same text sizes and one set of colours.</p>
    </Modal>
  );
}
