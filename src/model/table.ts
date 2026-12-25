import type { DataSet, DataTable, Graph, Id, YFormat } from './types';
import { letterName, newId } from './ids';
import { applyFilter } from './filters';

const SUB_TITLES: Record<Exclude<YFormat, 'raw'>, string[]> = {
  meanSDN: ['Mean', 'SD', 'N'],
  meanSEMN: ['Mean', 'SEM', 'N'],
  meanCVN: ['Mean', '%CV', 'N'],
  meanSD: ['Mean', 'SD'],
  meanSEM: ['Mean', 'SEM'],
  meanCV: ['Mean', '%CV'],
  meanErr: ['Mean', '+Error', '-Error'],
  meanLimits: ['Mean', 'Upper', 'Lower'],
};

export function subCount(fmt: YFormat, replicates = 1): number {
  return fmt === 'raw' ? Math.max(1, replicates) : SUB_TITLES[fmt].length;
}

/** Does this summary format carry the sample size? Tests on summary data need it. */
export function formatHasN(fmt: YFormat): boolean {
  return fmt === 'meanSDN' || fmt === 'meanSEMN' || fmt === 'meanCVN';
}

export interface SummaryCell {
  mean: number;
  /** null when the format gives no SD (mean with SEM but no N, or plus/minus error values). */
  sd: number | null;
  sem: number | null;
  n: number | null;
  /** Error bar ends typed in directly (mean with +/- errors, or upper and lower limits). */
  fixed?: [number, number];
}

/** One summary-data cell read from its subcolumns: mean, then the error value(s), then N. */
export function summaryCell(fmt: YFormat, mean: number | null | undefined, a: number | null | undefined, b: number | null | undefined): SummaryCell | null {
  if (mean == null || !Number.isFinite(mean)) return null;
  const has = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
  switch (fmt) {
    case 'meanErr':
      return { mean, sd: null, sem: null, n: null, fixed: has(a) || has(b) ? [mean - (has(b) ? b : has(a) ? a : 0), mean + (has(a) ? a : has(b) ? b : 0)] : undefined };
    case 'meanLimits':
      return { mean, sd: null, sem: null, n: null, fixed: has(a) || has(b) ? [has(b) ? b : mean, has(a) ? a : mean] : undefined };
    default: {
      const n = formatHasN(fmt) ? (has(b) && b >= 1 ? b : null) : null;
      let sd: number | null = null;
      let sem: number | null = null;
      if (has(a)) {
        if (fmt === 'meanSDN' || fmt === 'meanSD') sd = a;
        else if (fmt === 'meanCVN' || fmt === 'meanCV') sd = (Math.abs(mean) * a) / 100;
        else {
          sem = a;
          if (n !== null) sd = a * Math.sqrt(n);
        }
      }
      if (sem === null && sd !== null && n !== null) sem = sd / Math.sqrt(n);
      return { mean, sd, sem, n };
    }
  }
}

export function subTitles(fmt: YFormat, replicates = 1, prefix = 'Y'): string[] {
  if (fmt !== 'raw') return SUB_TITLES[fmt];
  if (replicates > 1) return Array.from({ length: replicates }, (_, i) => `${prefix}${i + 1}`);
  return [''];
}

/** Sub-columns per data set for this table. */
export function tableSubCount(t: DataTable): number {
  return subCount(t.yFormat, t.kind !== 'column' ? t.replicates ?? 1 : 1);
}

export function makeXYTable(name: string, fmt: YFormat, replicates: number, x: (number | null)[], columns: { title: string; values: (number | null)[][] }[] | null, xTitle = 'X', nSets = 3): DataTable {
  const subs = subCount(fmt, replicates);
  const rows = Math.max(x.length, ...(columns ?? []).map((c) => Math.max(0, ...c.values.map((v) => v.length))));
  const dataSets = columns
    ? columns.map((c, i) => {
        const ds = makeDataSet(i, fmt, rows, c.title, subs);
        c.values.forEach((vals, s) => vals.forEach((v, r) => (ds.sub[s][r] = v)));
        return ds;
      })
    : Array.from({ length: nSets }, (_, i) => makeDataSet(i, fmt, 0, `Data set ${letterName(i)}`, subs));
  return {
    id: newId(),
    name,
    kind: 'xy',
    yFormat: fmt,
    replicates: fmt === 'raw' ? replicates : 1,
    x: [...x, ...Array(Math.max(0, rows - x.length)).fill(null)],
    xTitle,
    rowCount: rows,
    rowTitles: Array(rows).fill(null),
    dataSets,
  };
}

export function makeGroupedTable(name: string, fmt: YFormat, replicates: number, rowTitles: (string | null)[], columns: { title: string; values: (number | null)[][] }[] | null, nSets = 2): DataTable {
  const subs = subCount(fmt, replicates);
  const rows = Math.max(rowTitles.length, ...(columns ?? []).map((c) => Math.max(0, ...c.values.map((v) => v.length))));
  const dataSets = columns
    ? columns.map((c, i) => {
        const ds = makeDataSet(i, fmt, rows, c.title, subs);
        c.values.forEach((vals, s) => vals.forEach((v, r) => (ds.sub[s][r] = v)));
        return ds;
      })
    : Array.from({ length: nSets }, (_, i) => makeDataSet(i, fmt, 0, `Data set ${letterName(i)}`, subs));
  return {
    id: newId(),
    name,
    kind: 'grouped',
    yFormat: fmt,
    replicates: fmt === 'raw' ? replicates : 1,
    rowCount: rows,
    rowTitles: [...rowTitles, ...Array(Math.max(0, rows - rowTitles.length)).fill(null)],
    dataSets,
  };
}

/** Contingency table: rows are groups, each data set is one outcome, cells are counts. */
export function makeContingencyTable(name: string, rowTitles: (string | null)[], columns: { title: string; counts: (number | null)[] }[] | null, nSets = 2): DataTable {
  const t = makeGroupedTable(name, 'raw', 1, rowTitles, columns ? columns.map((c) => ({ title: c.title, values: [c.counts] })) : null, nSets);
  if (!columns) t.dataSets.forEach((d, i) => (d.title = `Outcome ${i + 1}`));
  return { ...t, kind: 'contingency' };
}

/** Parts of whole: each row is a part (category), each data set a separate whole. */
export function makePartsTable(name: string, rowTitles: (string | null)[], columns: { title: string; values: (number | null)[] }[] | null, nSets = 1): DataTable {
  const t = makeGroupedTable(name, 'raw', 1, rowTitles, columns ? columns.map((c) => ({ title: c.title, values: [c.values] })) : null, nSets);
  if (!columns) t.dataSets.forEach((d, i) => (d.title = `Whole ${i + 1}`));
  return { ...t, kind: 'parts' };
}

/** Nested table: each data set is a treatment, its subcolumns are the subjects (for example rooms,
 * plates or animals) and each row a replicate within a subject. */
export function makeNestedTable(name: string, groups: { title: string; subjects: number[][] }[] | null, subjects = 3, nSets = 2): DataTable {
  const reps = groups ? Math.max(1, ...groups.map((g) => g.subjects.length)) : subjects;
  const rows = groups ? Math.max(0, ...groups.flatMap((g) => g.subjects.map((s) => s.length))) : 0;
  const dataSets = groups
    ? groups.map((g, i) => {
        const ds = makeDataSet(i, 'raw', rows, g.title, reps);
        g.subjects.forEach((vals, j) => vals.forEach((v, r) => (ds.sub[j][r] = v)));
        return ds;
      })
    : Array.from({ length: nSets }, (_, i) => makeDataSet(i, 'raw', 0, `Treatment ${String.fromCharCode(65 + i)}`, reps));
  return { id: newId(), name, kind: 'nested', yFormat: 'raw', replicates: reps, rowCount: rows, rowTitles: Array(rows).fill(null), dataSets };
}

/** Multiple variables table: each data set (column) is a variable and each row a case. */
export function makeMultivarTable(name: string, variables: { title: string; values: (number | string | null)[] }[] | null, nVars = 4): DataTable {
  const t = makeTable(name, 'raw', variables ? variables.map((v) => ({ title: v.title, values: [v.values.map((x) => (typeof x === 'number' ? x : null))] })) : null, nVars);
  if (!variables) t.dataSets.forEach((d, i) => (d.title = `Variable ${i + 1}`));
  variables?.forEach((v, i) => {
    if (v.values.some((x) => typeof x === 'string')) t.dataSets[i].text = v.values.map((x) => (typeof x === 'string' ? x : null));
  });
  return { ...t, kind: 'multivar' };
}

/** Survival table: X is the time, each data set (group) holds 1 for an event and 0 for censored. */
export function makeSurvivalTable(name: string, groups: { title: string; subjects: [number, 0 | 1][] }[] | null, xTitle = 'Days', nSets = 2): DataTable {
  if (!groups) {
    const t = makeXYTable(name, 'raw', 1, [], null, xTitle, nSets);
    t.dataSets.forEach((d, i) => (d.title = `Group ${i + 1}`));
    return { ...t, kind: 'survival' };
  }
  const x: number[] = [];
  const cols = groups.map(() => [] as (number | null)[]);
  groups.forEach((g, gi) =>
    g.subjects.forEach(([t, e]) => {
      x.push(t);
      cols.forEach((c, ci) => c.push(ci === gi ? e : null));
    }),
  );
  const t = makeXYTable(name, 'raw', 1, x, groups.map((g, i) => ({ title: g.title, values: [cols[i]] })), xTitle);
  return { ...t, kind: 'survival' };
}

export const Y_FORMAT_LABELS: Record<YFormat, string> = {
  raw: 'Enter replicate values, stacked into columns',
  meanSDN: 'Enter mean, SD and N',
  meanSEMN: 'Enter mean, SEM and N',
  meanCVN: 'Enter mean, %CV and N',
  meanSD: 'Enter mean and SD',
  meanSEM: 'Enter mean and SEM',
  meanCV: 'Enter mean and %CV',
  meanErr: 'Enter mean with +/- error values',
  meanLimits: 'Enter mean with upper and lower limits',
};

export function makeDataSet(index: number, fmt: YFormat, rows = 0, title?: string, subs?: number): DataSet {
  return {
    id: newId(),
    title: title ?? `Group ${letterName(index)}`,
    sub: Array.from({ length: subs ?? subCount(fmt) }, () => Array<number | null>(rows).fill(null)),
    excluded: [],
  };
}

export function makeTable(name: string, fmt: YFormat, columns: { title: string; values: (number | null)[][] }[] | null, nSets = 3): DataTable {
  const rows = columns ? Math.max(0, ...columns.map((c) => Math.max(...c.values.map((v) => v.length)))) : 0;
  const dataSets = columns
    ? columns.map((c, i) => {
        const ds = makeDataSet(i, fmt, rows, c.title);
        c.values.forEach((vals, s) => vals.forEach((v, r) => (ds.sub[s][r] = v)));
        return ds;
      })
    : Array.from({ length: nSets }, (_, i) => makeDataSet(i, fmt, 0));
  return {
    id: newId(),
    name,
    kind: 'column',
    yFormat: fmt,
    rowCount: rows,
    rowTitles: Array(rows).fill(null),
    dataSets,
  };
}

// A set per excluded list, built once: the lists are replaced (never changed in place) on every edit,
// so a list object always has the same contents. This keeps large tables fast (0.18).
const exclSets = new WeakMap<string[], { n: number; set: Set<string> }>();
export function isExcluded(ds: DataSet, sub: number, row: number): boolean {
  const ex = ds.excluded;
  if (!ex || !ex.length) return false;
  if (ex.length < 8) return ex.includes(`${sub}:${row}`);
  let c = exclSets.get(ex);
  // A list being built with push (an import, an edit in progress) changes length: rebuild then.
  if (!c || c.n !== ex.length) exclSets.set(ex, (c = { n: ex.length, set: new Set(ex) }));
  return c.set.has(`${sub}:${row}`);
}

/** Values of a raw-data column with blanks and excluded cells removed. */
export function columnValues(ds: DataSet): number[] {
  const out: number[] = [];
  // Column tables have one subcolumn; nested tables pool every subject's values.
  ds.sub.forEach((col, k) => {
    for (let r = 0; r < col.length; r++) {
      const v = col[r];
      if (v !== null && v !== undefined && Number.isFinite(v) && !isExcluded(ds, k, r)) out.push(v);
    }
  });
  return out;
}

/** Mean, SD and N from the first non-blank row of a summary-data column. */
export function summaryValues(table: DataTable, ds: DataSet): SummaryCell | null {
  const [m, e, n] = ds.sub;
  const len = Math.max(m?.length ?? 0, 0);
  let first: SummaryCell | null = null;
  for (let r = 0; r < len; r++) {
    if (isExcluded(ds, 0, r)) continue;
    const c = summaryCell(table.yFormat, m[r], e?.[r], n?.[r]);
    if (!c) continue;
    // Prefer a complete row (mean, SD and N); otherwise the first row with a mean.
    if (c.sd !== null && c.n !== null) return c;
    first ??= c;
  }
  return first;
}

/** Data handed to the statistics engine for one analysis. */
/** One entry per table row (null for blank or excluded cells), for paired and repeated-measures tests. */
export function alignedValues(ds: DataSet, rows: number, sub = 0): (number | null)[] {
  const col = ds.sub[sub] || [];
  const out: (number | null)[] = [];
  for (let r = 0; r < rows; r++) {
    const v = col[r];
    out.push(v !== null && v !== undefined && Number.isFinite(v) && !isExcluded(ds, sub, r) ? v : null);
  }
  return out;
}

/** Mean, SD and N on each row of a summary-data data set (null where incomplete). */
export function summaryRows(table: DataTable, ds: DataSet, rows: number) {
  const [m, e, n] = ds.sub;
  const out: ({ mean: number; sd: number | null; n: number; sem: number | null; fixed?: [number, number] } | null)[] = [];
  for (let r = 0; r < rows; r++) {
    const c = isExcluded(ds, 0, r) ? null : summaryCell(table.yFormat, m?.[r], e?.[r], n?.[r]);
    out.push(c ? { ...c, n: c.n ?? 1 } : null);
  }
  return out;
}

function groupedInput(table: DataTable, dataSetIds: string[]) {
  const rows = trimRowCount(table);
  const columns = dataSetIds
    .map((id) => table.dataSets.find((d) => d.id === id))
    .filter((d): d is DataSet => !!d)
    .map((ds) =>
      table.yFormat === 'raw'
        ? { id: ds.id, title: ds.title, reps: ds.sub.map((_, s) => alignedValues(ds, rows, s)) }
        : { id: ds.id, title: ds.title, summaryRows: summaryRows(table, ds, rows) },
    );
  return { kind: 'grouped', tableName: table.name, format: table.yFormat, rowTitles: table.rowTitles.slice(0, rows), columns };
}

function xyInput(table: DataTable, dataSetIds: string[]) {
  const rows = trimRowCount(table);
  const columns = dataSetIds
    .map((id) => table.dataSets.find((d) => d.id === id))
    .filter((d): d is DataSet => !!d)
    .map((ds) =>
      table.yFormat === 'raw'
        ? { id: ds.id, title: ds.title, reps: ds.sub.map((_, s) => alignedValues(ds, rows, s)) }
        : { id: ds.id, title: ds.title, summaryRows: summaryRows(table, ds, rows) },
    );
  const x = (table.x ?? []).slice(0, rows);
  while (x.length < rows) x.push(null);
  return { kind: 'xy', tableName: table.name, format: table.yFormat, x, xTitle: table.xTitle ?? 'X', rowTitles: table.rowTitles.slice(0, rows), columns };
}

export function analysisInput(table: DataTable, dataSetIds: string[]) {
  if (table.kind === 'xy') return xyInput(table, dataSetIds);
  if (table.kind === 'grouped') return groupedInput(table, dataSetIds);
  if (table.kind === 'contingency') return { ...groupedInput(table, dataSetIds), kind: 'contingency' };
  if (table.kind === 'survival') return { ...xyInput(table, dataSetIds), kind: 'survival' };
  if (table.kind === 'parts') return { ...groupedInput(table, dataSetIds), kind: 'parts' };
  if (table.kind === 'nested') return nestedInput(table, dataSetIds);
  const rows = trimRowCount(table);
  const columns = dataSetIds
    .map((id) => table.dataSets.find((d) => d.id === id))
    .filter((d): d is DataSet => !!d)
    .map((ds) => {
      if (table.yFormat === 'raw') return { id: ds.id, title: ds.title, values: columnValues(ds), aligned: alignedValues(ds, rows), ...(ds.text ? { text: ds.text.slice(0, rows) } : {}) };
      const s = summaryValues(table, ds);
      return { id: ds.id, title: ds.title, summary: s, values: [] as number[] };
    });
  return { tableName: table.name, tableKind: table.kind, format: table.yFormat, columns, rowTitles: table.rowTitles.slice(0, rows) };
}

/** Nested tables: each column with its subjects, plus all values pooled for column analyses. */
function nestedInput(table: DataTable, dataSetIds: string[]) {
  const rows = trimRowCount(table);
  const reps = table.replicates ?? 1;
  const columns = dataSetIds
    .map((id) => table.dataSets.find((d) => d.id === id))
    .filter((d): d is DataSet => !!d)
    .map((ds) => {
      const subjects = Array.from({ length: reps }, (_, j) => alignedValues(ds, rows, j).filter((v): v is number => v !== null));
      return { id: ds.id, title: ds.title, values: subjects.flat(), subjects };
    });
  return { tableName: table.name, format: 'raw', kind: 'nested', columns, rowTitles: table.rowTitles.slice(0, rows) };
}

/** Trailing blank rows are not part of the table. */
export function trimRowCount(table: DataTable): number {
  let last = -1;
  for (const ds of table.dataSets) {
    for (const col of ds.text ? [...ds.sub, ds.text] : ds.sub) {
      for (let r = col.length - 1; r > last; r--) {
        if (col[r] !== null && col[r] !== undefined) {
          last = r;
          break;
        }
      }
    }
  }
  const xs = table.x ?? [];
  for (let r = xs.length - 1; r > last; r--) {
    if (xs[r] !== null && xs[r] !== undefined) {
      last = r;
      break;
    }
  }
  for (let r = table.rowTitles.length - 1; r > last; r--) {
    if (table.rowTitles[r]) {
      last = r;
      break;
    }
  }
  return last + 1;
}

export function parseNumber(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t.replace(/\s/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

export function formatCell(v: number | null | undefined): string {
  if (v === null || v === undefined) return '';
  return String(v);
}

// ---------- sample data (written for GraphStat) ----------
export const SAMPLES: { id: string; label: string; description: string; build: () => DataTable }[] = [
  {
    id: 'empty',
    label: 'Empty table',
    description: 'Start with blank columns.',
    build: () => makeTable('Data 1', 'raw', null),
  },
  {
    id: 'twoGroups',
    label: 'Two groups: enzyme activity',
    description: 'Enzyme activity (U/mg) in control and knock-down cells. Try a t test.',
    build: () =>
      makeTable('Enzyme activity', 'raw', [
        { title: 'Control', values: [[41.2, 38.5, 44.9, 40.3, 36.8, 42.7, 39.4, 43.1]] },
        { title: 'Knock-down', values: [[33.6, 29.8, 36.2, 31.4, 27.9, 34.8, 30.5]] },
      ]),
  },
  {
    id: 'threeGroups',
    label: 'Three groups: plant height',
    description: 'Seedling height (cm) after 21 days with three fertilizers.',
    build: () =>
      makeTable('Seedling height', 'raw', [
        { title: 'No fertilizer', values: [[12.1, 13.4, 11.8, 12.9, 14.0, 12.5, 13.1, 11.6, 12.8, 13.7]] },
        { title: 'Fertilizer 1', values: [[14.2, 15.8, 13.9, 16.1, 15.0, 14.7, 16.4, 15.3, 14.4, 15.9]] },
        { title: 'Fertilizer 2', values: [[16.9, 18.2, 17.4, 19.1, 16.5, 18.8, 17.7, 18.0, 19.4, 17.1]] },
      ]),
  },
  {
    id: 'fourGroups',
    label: 'Four treatments: wound closure (one-way ANOVA)',
    description: 'Invented % wound closure after 24 h with four treatments, eight wells each. Try One-way ANOVA with Tukey comparisons.',
    build: () => {
      const t = makeTable('Wound closure', 'raw', [
        { title: 'Untreated', values: [[47.6, 47.9, 36.2, 40.9, 30.6, 55.1, 46, 45.3]] },
        { title: 'Growth factor', values: [[57, 67.6, 60.7, 57.2, 62.4, 61.2, 80.9, 66]] },
        { title: 'Inhibitor', values: [[31.6, 18.9, 26.2, 30.6, 39.5, 34.8, 32, 32.5]] },
        { title: 'Both', values: [[63.4, 51.7, 46.7, 42.1, 44.7, 42.6, 49.1, 53.7]] },
      ]);
      return t;
    },
  },
  {
    id: 'doseControl',
    label: 'Control and three doses: tumour volume (compare with control)',
    description: 'Invented tumour volumes (mm³) in a control group and three doses. Try One-way ANOVA comparing each dose with the control (Dunnett).',
    build: () => {
      const t = makeTable('Tumour volume', 'raw', [
        { title: 'Control', values: [[818, 732, 935, 895, 824, 852, 781]] },
        { title: 'Low dose', values: [[832, 630, 652, 751, 749, 790, 894]] },
        { title: 'Mid dose', values: [[680, 585, 600, 619, 707, 548, 609]] },
        { title: 'High dose', values: [[474, 448, 364, 399, 479, 474, 372]] },
      ]);
      return t;
    },
  },
  {
    id: 'unequalSpread',
    label: "Unequal spread: enzyme release by four strains (Welch's ANOVA)",
    description: "Invented enzyme release (U/L) by four bacterial strains whose spread differs a lot. Try Welch's ANOVA with Games-Howell comparisons.",
    build: () => {
      const t = makeTable('Enzyme release', 'raw', [
        { title: 'Strain W', values: [[11.1, 14.7, 13.5, 15, 14.9, 14.9, 14.1, 12.5, 14.5, 13.9]] },
        { title: 'Strain X', values: [[17.8, 14.5, 13.1, 17.2, 20.9, 15.8, 17.5, 16, 15.7, 17.4]] },
        { title: 'Strain Y', values: [[17.7, 34.2, 17.1, 40.8, 32.8, 24.7, 30.1, 22.2, 31.7, 16.8]] },
        { title: 'Strain Z', values: [[36.1, 13.7, 20.3, -0.2, 16.3, 17.9, 11.4, 5.7, 17.6, 25.3]] },
      ]);
      return t;
    },
  },
  {
    id: 'rmThree',
    label: 'Same animals at three times: grip strength (repeated measures)',
    description: 'Invented grip strength (g) of the same eight mice before, 1 week and 4 weeks after an injury. Each row is one mouse. Try Repeated measures one-way ANOVA.',
    build: () => {
      const t = makeTable('Grip strength', 'raw', [
        { title: 'Before', values: [[142.1, 118, 108.8, 129.1, 131.5, 107.5, 121.9, 125.7]] },
        { title: 'Week 1', values: [[117.5, 91.6, 85.5, 95.1, 94.5, 79.9, 88.7, 101.2]] },
        { title: 'Week 4', values: [[139.6, 110.7, 99.6, 122.9, 121.2, 96.9, 100.6, 117]] },
      ]);
      t.rowTitles = ["Mouse 1", "Mouse 2", "Mouse 3", "Mouse 4", "Mouse 5", "Mouse 6", "Mouse 7", "Mouse 8"];
      return t;
    },
  },
  {
    id: 'ddClinics',
    label: 'Waiting time at twelve clinics, before and after',
    description: 'Invented waiting times (minutes) at twelve clinics before and after a change to booking. Each row is one clinic. Opens as a dumbbell plot.',
    build: () => {
      const t = makeTable('Waiting time', 'raw', [
        { title: 'Before', values: [[50.1, 43.8, 47.6, 25.2, 44.7, 57.3, 37.2, 26.0, 56.5, 46.3, 29.1, 46.2]] },
        { title: 'After', values: [[31.2, 38.2, 31.1, 11.3, 38.9, 52.2, 19.0, 18.2, 47.0, 33.1, 19.6, 44.2]] },
      ]);
      t.rowTitles = ["Clinic A", "Clinic B", "Clinic C", "Clinic D", "Clinic E", "Clinic F", "Clinic G", "Clinic H", "Clinic I", "Clinic J", "Clinic K", "Clinic L"];
      return t;
    },
  },
  {
    id: 'skewedCounts',
    label: 'Skewed counts: colonies per plate (Kruskal-Wallis)',
    description: 'Invented colony counts per plate under three conditions, with a few very high plates. Try the Kruskal-Wallis test with Dunn comparisons.',
    build: () => {
      const t = makeTable('Colonies per plate', 'raw', [
        { title: 'Medium A', values: [[6, 3, 1, 24, 6, 2, 4, 1, 2]] },
        { title: 'Medium B', values: [[11, 5, 12, 10, 7, 10, 7, 10, 7]] },
        { title: 'Medium C', values: [[14, 17, 18, 10, 14, 19, 76, 16, 17]] },
      ]);
      return t;
    },
  },
  {
    id: 'panelScores',
    label: 'Scored by the same panel: taste of four recipes (Friedman)',
    description: 'Invented 1 to 10 scores given by the same ten tasters to four recipes. Each row is one taster. Try the Friedman test.',
    build: () => {
      const t = makeTable('Taste scores', 'raw', [
        { title: 'Recipe 1', values: [[7, 4, 5, 5, 5, 5, 4, 2, 5, 7]] },
        { title: 'Recipe 2', values: [[9, 5, 6, 6, 5, 4, 7, 5, 6, 7]] },
        { title: 'Recipe 3', values: [[5, 2, 4, 4, 6, 5, 5, 3, 4, 5]] },
        { title: 'Recipe 4', values: [[8, 6, 10, 6, 8, 6, 8, 4, 7, 8]] },
      ]);
      t.rowTitles = ["Taster 1", "Taster 2", "Taster 3", "Taster 4", "Taster 5", "Taster 6", "Taster 7", "Taster 8", "Taster 9", "Taster 10"];
      return t;
    },
  },

  {
    id: 'reaction',
    label: 'Frequency distribution: reaction times',
    description: 'Reaction time (ms) of 60 volunteers. Try Frequency distribution to draw a histogram.',
    build: () =>
      makeTable('Reaction times', 'raw', [
        {
          title: 'Reaction time (ms)',
          values: [[312, 287, 345, 298, 276, 333, 359, 301, 289, 318, 342, 265, 295, 307, 328, 281, 352, 299, 314, 336, 271, 303, 324, 290, 347, 308, 283, 319, 296, 338, 362, 277, 305, 322, 291, 344, 310, 286, 327, 300, 375, 268, 316, 293, 331, 306, 284, 349, 297, 321, 309, 340, 279, 313, 302, 326, 288, 355, 294, 317]],
        },
      ]),
  },
  {
    id: 'pstack',
    label: 'P values from 16 separate tests',
    description: 'One P value per gene from 16 separate comparisons. Try Analyze a stack of P values.',
    build: () =>
      makeTable('P values from 16 tests', 'raw', [
        { title: 'P value', values: [[0.0003, 0.0011, 0.0024, 0.0068, 0.0102, 0.0215, 0.0331, 0.0409, 0.0612, 0.0855, 0.1273, 0.2104, 0.3392, 0.4718, 0.6631, 0.8915]] },
      ]),
  },
  {
    id: 'summary',
    label: 'Summary data: mean, SD and N',
    description: 'Published means with SD and sample size. Try a t test from summary data.',
    build: () => {
      const t = makeTable('Blood pressure', 'meanSDN', [
        { title: 'Placebo', values: [[142.3], [11.8], [24]] },
        { title: 'Drug', values: [[131.6], [12.4], [26]] },
      ]);
      return t;
    },
  },
];

// ---------- XY sample data (written for GraphStat) ----------
const N = null;
export const XY_SAMPLES: { id: string; label: string; description: string; build: () => DataTable }[] = [
  {
    id: 'xySeries',
    label: 'Eight years of monthly readings',
    description: 'Invented monthly readings with a slow rise, a yearly shape and a step up partway through. Try Memory in a series, Trend and season, Where a series changed, and the forecast.',
    build: () => makeXYTable('Monthly readings', 'raw', 1, [2019.0, 2019.0833, 2019.1667, 2019.25, 2019.3333, 2019.4167, 2019.5, 2019.5833, 2019.6667, 2019.75, 2019.8333, 2019.9167, 2020.0, 2020.0833, 2020.1667, 2020.25, 2020.3333, 2020.4167, 2020.5, 2020.5833, 2020.6667, 2020.75, 2020.8333, 2020.9167, 2021.0, 2021.0833, 2021.1667, 2021.25, 2021.3333, 2021.4167, 2021.5, 2021.5833, 2021.6667, 2021.75, 2021.8333, 2021.9167, 2022.0, 2022.0833, 2022.1667, 2022.25, 2022.3333, 2022.4167, 2022.5, 2022.5833, 2022.6667, 2022.75, 2022.8333, 2022.9167, 2023.0, 2023.0833, 2023.1667, 2023.25, 2023.3333, 2023.4167, 2023.5, 2023.5833, 2023.6667, 2023.75, 2023.8333, 2023.9167, 2024.0, 2024.0833, 2024.1667, 2024.25, 2024.3333, 2024.4167, 2024.5, 2024.5833, 2024.6667, 2024.75, 2024.8333, 2024.9167, 2025.0, 2025.0833, 2025.1667, 2025.25, 2025.3333, 2025.4167, 2025.5, 2025.5833, 2025.6667, 2025.75, 2025.8333, 2025.9167, 2026.0, 2026.0833, 2026.1667, 2026.25, 2026.3333, 2026.4167, 2026.5, 2026.5833, 2026.6667, 2026.75, 2026.8333, 2026.9167], [{ title: 'Reading', values: [[121.9, 126.72, 124.34, 130.03, 130.84, 127.69, 120.44, 116.99, 116.38, 112.34, 116.25, 116.72, 125.42, 127.43, 134.29, 138.78, 138.11, 134.75, 124.26, 125.31, 119.89, 117.4, 122.52, 127.47, 135.82, 135.11, 142.48, 132.89, 139.52, 137.48, 131.99, 131.82, 125.97, 128.2, 129.96, 128.85, 135.76, 140.92, 144.39, 144.52, 143.83, 143.99, 136.68, 133.52, 133.95, 133.0, 132.91, 133.67, 136.7, 146.83, 150.17, 154.24, 153.44, 147.23, 143.8, 140.19, 137.59, 137.79, 141.58, 143.09, 153.78, 157.28, 159.91, 161.63, 161.02, 159.93, 158.03, 149.62, 146.42, 148.71, 155.57, 150.66, 155.7, 162.55, 166.18, 167.1, 168.79, 162.68, 156.57, 157.65, 152.53, 154.2, 155.04, 159.42, 162.14, 166.29, 169.91, 174.84, 168.44, 170.88, 166.34, 164.98, 155.5, 158.56, 161.51, 161.62]] }], 'Year'),
  },
  {
    id: 'xyShare',
    label: 'Three products month by month',
    description: 'Invented sales of three products over a year. Opens as a stacked area graph, so the top line is the total.',
    build: () =>
      makeXYTable('Monthly sales', 'raw', 1, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [
        { title: 'Standard', values: [[12, 13, 15, 16, 18, 19, 21, 22, 24, 25, 27, 28]] },
        { title: 'Premium', values: [[8, 9, 9, 11, 12, 14, 15, 15, 17, 18, 18, 20]] },
        { title: 'Legacy', values: [[20, 19, 18, 18, 17, 16, 15, 14, 13, 12, 11, 10]] },
      ], 'Month'),
  },
  {
    id: 'xyLine',
    label: 'Standard curve: protein assay',
    description: 'Absorbance of protein standards, plus two unknown samples to interpolate. Try linear regression.',
    build: () => {
      const t = makeXYTable('Protein standard curve', 'raw', 1, [0, 2, 4, 6, 8, 10, 12, 14, N, N], [{ title: 'Absorbance', values: [[0.05, 0.118, 0.175, 0.237, 0.294, 0.362, 0.435, 0.492, 0.21, 0.333]] }], 'Protein (µg)');
      t.rowTitles[8] = 'Sample 1';
      t.rowTitles[9] = 'Sample 2';
      return t;
    },
  },
  {
    id: 'xyDates',
    label: 'Weekly readings by date',
    description: 'Invented optical density of two cultures, read once a week for six months. The X column holds dates. Try linear regression, or a date axis.',
    build: () => {
      const t = makeXYTable('Weekly readings', 'raw', 1, [20460, 20467, 20474, 20481, 20488, 20495, 20502, 20509, 20516, 20523, 20530, 20537, 20544, 20551, 20558, 20565, 20572, 20579, 20586, 20593, 20600, 20607, 20614, 20621, 20628, 20635], [{ title: 'Culture A', values: [[2.23, 2.28, 2.38, 2.3, 2.36, 2.47, 2.33, 2.84, 2.88, 3.02, 3.04, 3.29, 3.39, 3.02, 3.27, 3.53, 3.77, 3.68, 4.24, 4.21, 4.19, 4.36, 4.53, 4.81, 4.8, 4.76]] }, { title: 'Culture B', values: [[2.24, 1.96, 2.18, 2.47, 2.09, 2.16, 2.4, 2.1, 2.59, 2.37, 2.62, 2.47, 2.94, 2.86, 2.84, 3.15, 3.12, 3.12, 2.96, 3.23, 2.97, 3.21, 3.45, 3.21, 3.55, 3.59]] }], 'Date');
      t.xDates = true;
      t.dateFormat = 'd MMM yyyy';
      t.dateOrder = 'dmy';
      return t;
    },
  },
  {
    id: 'xyDose',
    label: 'Dose-response, in triplicate',
    description: 'Response to an agonist alone and with an antagonist. X is log(molar concentration). Try nonlinear regression.',
    build: () =>
      makeXYTable(
        'Dose-response',
        'raw',
        3,
        [-9, -8.5, -8, -7.5, -7, -6.5, -6, -5.5, -5, -4.5, -4],
        [
          {
            title: 'Agonist',
            values: [
              [7.7, 7.7, 17.0, 35.5, 55.4, 87.1, 96.2, 100.1, 92.6, 92.8, 96.4],
              [1.7, 7.9, 15.2, 36.8, 59.5, 84.9, 95.8, 95.4, 106.3, 102.0, 104.7],
              [1.0, 3.7, 14.0, 34.3, 64.6, 84.7, 92.4, 94.3, 97.3, 104.7, 96.7],
            ],
          },
          {
            title: '+ Antagonist',
            values: [
              [3.2, 4.3, -2.1, 7.8, 22.9, 30.3, 63.3, 82.7, 88.2, 96.5, 95.3],
              [-3.7, 5.9, 6.5, 11.4, 23.4, 39.8, 65.1, 77.9, 94.0, 92.1, 93.7],
              [-2.9, -1.3, 1.7, 12.7, 9.5, 32.5, 65.6, 88.9, 93.8, 86.9, 85.5],
            ],
          },
        ],
        'log[Agonist], M',
      ),
  },
  {
    id: 'xyBumpy',
    label: 'Enzyme activity against pH, in triplicate',
    description: 'Invented activity of two enzymes measured across a range of pH, in triplicate. The response rises, peaks and falls again, so no named dose-response equation fits it. Try a flexible curve.',
    build: () =>
      makeXYTable(
        'Activity against pH',
        'raw',
        3,
        [4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5],
        [
          { title: 'Enzyme A', values: [[11.5, 7.3, 26.1, 45.8, 69.2, 90.3, 95.9, 85.2, 63.3, 40.7, 19.2, 11.3], [5.5, 11.3, 24.1, 43.3, 66.6, 91.8, 96.9, 86.4, 63.0, 32.8, 15.9, 3.6], [7.3, 10.5, 25.2, 43.5, 67.7, 90.1, 97.1, 86.9, 56.7, 38.1, 15.4, 5.6]] },
          { title: 'Enzyme B', values: [[1.5, 4.8, 14.1, 25.8, 37.6, 48.6, 61.3, 63.7, 59.4, 45.8, 26.2, 16.3], [1.2, 8.8, 12.4, 25.9, 37.4, 46.7, 60.2, 64.3, 58.1, 40.6, 32.3, 16.8], [-3.8, 4.4, 6.9, 19.4, 40.8, 57.5, 63.2, 63.9, 62.5, 46.0, 28.1, 11.3]] },
        ],
        'pH',
      ),
  },
  {
    id: 'xySchild',
    label: 'Antagonist: agonist curves at three antagonist doses',
    description: 'Agonist response without antagonist and with 10 nM, 100 nM and 1 µM of a competitive antagonist, in duplicate. X is log(molar concentration). Try Schild analysis.',
    build: () =>
      makeXYTable(
        'Antagonist shift',
        'raw',
        2,
        [-10, -9.5, -9, -8.5, -8, -7.5, -7, -6.5, -6, -5.5, -5, -4.5, -4],
        [
          { title: 'No antagonist', values: [[0.6, 1.3, 1.7, 5.9, 18.8, 30.6, 66.3, 89.2, 94.7, 97.0, 100.8, 102.9, 105.4], [6.3, 8.3, 3.9, 5.3, 10.9, 31.7, 63.0, 86.5, 92.3, 100.8, 99.4, 98.3, 98.1]] },
          { title: '10 nM', values: [[9.1, 4.5, 2.1, 2.7, 12.2, 14.3, 38.8, 68.8, 80.9, 99.2, 98.3, 96.9, 98.5], [5.4, 5.0, 5.4, 3.2, 10.8, 19.5, 40.4, 67.7, 91.5, 101.1, 100.6, 101.9, 101.4]] },
          { title: '100 nM', values: [[5.4, 6.2, -0.2, 3.3, 5.7, 0.3, 5.7, 24.4, 42.0, 72.2, 91.6, 96.0, 97.0], [2.7, 2.9, 2.6, 4.6, 8.5, 6.4, 13.4, 22.3, 46.8, 74.9, 89.9, 98.2, 99.9]] },
          { title: '1 µM', values: [[1.2, 5.9, 5.4, 4.9, 2.6, -2.5, 8.1, 5.5, 4.1, 22.8, 44.1, 76.0, 90.8], [6.8, 4.6, 4.7, 4.4, 7.1, 0.9, 7.4, 7.4, 8.2, 21.1, 44.7, 74.5, 93.4]] },
        ],
        'log[Agonist], M',
      ),
  },
  {
    id: 'xyDecay',
    label: 'Drug clearance over time, in duplicate',
    description: 'Plasma concentration after one dose. Try nonlinear regression with one phase decay.',
    build: () =>
      makeXYTable(
        'Plasma concentration',
        'raw',
        2,
        [0, 1, 2, 4, 6, 8, 12, 16, 24],
        [
          {
            title: 'Concentration (ng/mL)',
            values: [
              [48.8, 38.6, 31.7, 24.5, 17.9, 13.1, 8.5, 6.5, 5.3],
              [49.3, 40.8, 34.0, 22.1, 18.0, 13.4, 8.6, 6.3, 5.3],
            ],
          },
        ],
        'Hours',
      ),
  },
  {
    id: 'xyResponse',
    label: 'Response over time, in triplicate',
    description: 'Two treatments measured at six times. Try Area under curve, or Fit spline/LOWESS.',
    build: () =>
      makeXYTable(
        'Response over time',
        'raw',
        3,
        [0, 4, 8, 16, 32, 48],
        [
          { title: 'Vehicle', values: [[12, 30, 51, 63, 70, 74], [15, 28, 47, 66, 75, 71], [11, 33, 49, 61, null, 78]] },
          { title: 'Drug', values: [[13, 22, 31, 40, 47, 50], [10, 20, 34, 38, 44, 55], [12, 24, 30, null, 49, 52]] },
        ],
        'Minutes',
      ),
  },
  {
    id: 'xyThree',
    label: 'Three compounds on one receptor',
    description: 'Invented dose-response curves of three compounds in duplicate. X is log(molar concentration). Try nonlinear regression, then compare the EC50s pair by pair.',
    build: () =>
      makeXYTable(
        'Three compounds',
        'raw',
        2,
        [-9, -8.5, -8, -7.5, -7, -6.5, -6, -5.5, -5, -4.5, -4],
        [
          { title: 'Compound A', values: [[4.0, 8.1, 16.6, 32.3, 65.7, 86.7, 97.5, 99.4, 102.4, 97.6, 104.2], [7.9, 6.0, 16.8, 35.7, 59.7, 87.5, 94.2, 98.1, 98.2, 98.9, 100.1]] },
          { title: 'Compound B', values: [[4.4, 0.7, 5.0, 6.3, 18.2, 45.1, 76.5, 92.6, 95.9, 97.5, 97.8], [4.5, 6.7, 5.7, 11.2, 22.0, 49.6, 69.6, 86.0, 96.8, 100.8, 98.8]] },
          { title: 'Compound C', values: [[5.9, 4.2, 11.0, 30.3, 63.0, 86.2, 93.3, 99.0, 98.0, 99.9, 97.3], [4.8, 5.3, 13.9, 30.5, 59.0, 84.8, 94.2, 98.6, 98.6, 101.4, 98.0]] },
        ],
        'log [compound] (M)',
      ),
  },
  {
    id: 'xyLogistic',
    label: 'Logistic: pass or fail by hours practised',
    description: 'Hours of practice (X) and whether each learner passed (1) or failed (0). Try Simple logistic regression.',
    build: () =>
      makeXYTable(
        'Pass by practice',
        'raw',
        1,
        [0.5, 1, 1.2, 1.5, 1.8, 2, 2.2, 2.5, 2.7, 3, 3.1, 3.4, 3.6, 3.8, 4, 4.3, 4.5, 4.8, 5, 5.4, 5.7, 6, 6.5, 7],
        [{ title: 'Passed?', values: [[0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1]] }],
        'Hours practised',
      ),
  },
];

export const GROUPED_SAMPLES: { id: string; label: string; description: string; build: () => DataTable }[] = [
  {
    id: 'grDiet',
    label: 'Two-way ANOVA: diet and mouse strain',
    description: 'Body weight (g) of three strains on three diets, four mice per group. Try two-way ANOVA.',
    build: () =>
      makeGroupedTable('Weight by diet and strain', 'raw', 4, ['Standard diet', 'High fat', 'High fat + exercise'], [
        { title: 'Strain A', values: [[22.0, 31.2, 25.3], [22.7, 29.0, 24.6], [21.4, 30.9, 19.5], [20.0, 32.5, 23.8]] },
        { title: 'Strain B', values: [[23.0, 35.0, 28.9], [21.8, 37.0, 29.2], [24.1, 33.8, 25.6], [26.9, 35.2, 27.9]] },
        { title: 'Strain C', values: [[21.9, 21.9, 20.8], [21.6, 25.5, 21.2], [24.1, 23.2, 25.3], [23.8, 26.6, 21.2]] },
      ]),
  },
  {
    id: 'gr3way',
    label: 'Three-way ANOVA: diet, sex and exercise',
    description: 'Endurance score of mice: two diets x two sexes (four data sets) x two exercise levels (rows), three per group. Try Three-way ANOVA.',
    build: () =>
      makeGroupedTable('Endurance by diet, sex and exercise', 'raw', 3, ['Sedentary', 'Exercised'], [
        { title: 'Low fat, male', values: [[31.5, 38.2], [27.9, 41.0], [33.1, 36.7]] },
        { title: 'Low fat, female', values: [[26.4, 30.8], [24.0, 33.5], [28.7, 29.9]] },
        { title: 'High fat, male', values: [[22.6, 30.1], [25.3, 27.4], [20.9, 32.8]] },
        { title: 'High fat, female', values: [[19.8, 21.6], [17.2, 24.9], [21.5, 23.0]] },
      ]),
  },
  {
    id: 'grRM',
    label: 'Repeated measures: blood pressure over time',
    description: 'Four patients per group, each measured on four days. Each subcolumn is one patient. Try two-way ANOVA with matching stacked down the rows.',
    build: () =>
      makeGroupedTable('Systolic pressure over time', 'raw', 4, ['Day 0', 'Day 7', 'Day 14', 'Day 28'], [
        { title: 'Placebo', values: [[142, 139, 140, 142], [137, 142, 145, 139], [147, 146, 153, 151], [131, 133, 131, 134]] },
        { title: 'Drug', values: [[141, 137, 127, 126], [137, 127, 124, 122], [150, 138, 134, 135], [123, 118, 116, 112]] },
      ]),
  },
  {
    id: 'grGenes',
    label: 'Multiple t tests: gene expression',
    description: 'Expression (log2) of twelve genes in control and treated cells, in triplicate. Try multiple t tests.',
    build: () =>
      makeGroupedTable('Gene expression', 'raw', 3, ['GAPDH', 'ACTB', 'IL6', 'TNF', 'CXCL8', 'CCL2', 'SOD2', 'HMOX1', 'NQO1', 'MKI67', 'CDKN1A', 'BAX'], [
        {
          title: 'Control',
          values: [
            [11.2, 11.12, 11.37, 4.62, 7.19, 5.7, 10.77, 5.64, 6.36, 10.58, 7.96, 9.92],
            [11.86, 11.18, 11.5, 5.11, 7.58, 6.07, 10.5, 5.78, 7.41, 10.18, 8.01, 9.3],
            [11.22, 11.6, 11.34, 5.27, 7.34, 6.15, 10.01, 6.09, 6.8, 9.98, 7.9, 9.12],
          ],
        },
        {
          title: 'Treated',
          values: [
            [11.24, 10.8, 13.51, 6.3, 7.78, 6.03, 10.94, 9.79, 7.44, 9.61, 9.55, 9.28],
            [11.18, 11.03, 13.63, 6.7, 7.65, 5.69, 10.87, 9.75, 6.98, 9.52, 8.97, 8.92],
            [11.45, 11.42, 13.18, 7.8, 7.96, 5.76, 10.51, 9.76, 6.94, 9.35, 9.01, 9.99],
          ],
        },
      ]),
  },
];

// Counts and survival times made up for GraphStat.
export const CONTINGENCY_SAMPLES: { id: string; label: string; description: string; build: () => DataTable }[] = [
  {
    id: 'ctVaccine',
    label: 'Prospective study: vaccine and infection',
    description: 'People given a vaccine or a placebo, and whether they caught the infection. Try chi-square with relative risk.',
    build: () =>
      makeContingencyTable('Vaccine trial', ['Placebo', 'Vaccine'], [
        { title: 'Infected', counts: [74, 31] },
        { title: 'Not infected', counts: [1426, 1469] },
      ]),
  },
  {
    id: 'ctCase',
    label: 'Case-control study: exposure',
    description: 'Cases and controls by past exposure to a solvent at work. Try Fisher\'s exact test with the odds ratio.',
    build: () =>
      makeContingencyTable('Solvent exposure', ['Exposed', 'Not exposed'], [
        { title: 'Cases', counts: [42, 58] },
        { title: 'Controls', counts: [21, 79] },
      ]),
  },
  {
    id: 'ctNonInf',
    label: 'A new treatment against the usual one',
    description: 'Invented results of two treatments, with roughly the same cure rate. Try Non-inferiority or equivalence (proportions).',
    build: () =>
      makeContingencyTable('New against usual', ['New treatment', 'Usual treatment'], [
        { title: 'Cured', counts: [172, 168] },
        { title: 'Not cured', counts: [28, 32] },
      ]),
  },
  {
    id: 'ctPaired',
    label: 'Paired: the same 80 students before and after a course',
    description: 'Whether each student passed a skills check before the course (rows) and after it (columns). Try McNemar\'s test.',
    build: () =>
      makeContingencyTable('Before and after', ['Passed before', 'Failed before'], [
        { title: 'Passed after', counts: [31, 17] },
        { title: 'Failed after', counts: [4, 28] },
      ]),
  },
  {
    id: 'ctDiag',
    label: 'Diagnostic test: sensitivity and specificity',
    description: 'A rapid test compared with the reference method. Rows are the test result, columns the true state.',
    build: () =>
      makeContingencyTable('Rapid test accuracy', ['Test positive', 'Test negative'], [
        { title: 'Disease', counts: [91, 9] },
        { title: 'No disease', counts: [12, 288] },
      ]),
  },
  {
    id: 'ctTrend',
    label: 'Trend: response by dose',
    description: 'Responders at four increasing doses. Try the chi-square test for trend.',
    build: () =>
      makeContingencyTable('Response by dose', ['Low', 'Medium', 'High', 'Highest'], [
        { title: 'Response', counts: [12, 19, 27, 33] },
        { title: 'No response', counts: [38, 31, 23, 17] },
      ]),
  },
];

export const SURVIVAL_SAMPLES: { id: string; label: string; description: string; build: () => DataTable }[] = [
  {
    id: 'svTwo',
    label: 'Two groups: standard and new treatment',
    description: 'Days to relapse, or to the last visit (censored). The survival analysis runs by itself.',
    build: () =>
      makeSurvivalTable('Time to relapse', [
        {
          title: 'Standard',
          subjects: [[12, 1], [19, 1], [25, 1], [31, 0], [38, 1], [44, 1], [52, 1], [60, 0], [67, 1], [75, 1], [88, 0], [96, 1], [110, 0], [120, 0]],
        },
        {
          title: 'New treatment',
          subjects: [[21, 1], [34, 0], [47, 1], [58, 1], [71, 0], [83, 1], [99, 1], [112, 0], [120, 0], [120, 0], [120, 0], [120, 0], [105, 1], [64, 0]],
        },
      ]),
  },
  {
    id: 'svThree',
    label: 'Three groups: dose levels',
    description: 'Weeks of survival in three dose groups. Look at the logrank test for trend.',
    build: () =>
      makeSurvivalTable(
        'Survival by dose',
        [
          { title: 'Low dose', subjects: [[3, 1], [5, 1], [6, 1], [8, 1], [9, 0], [11, 1], [12, 1], [14, 1], [16, 0], [18, 1]] },
          { title: 'Mid dose', subjects: [[4, 1], [7, 1], [9, 1], [12, 0], [13, 1], [15, 1], [18, 1], [20, 0], [22, 1], [24, 0]] },
          { title: 'High dose', subjects: [[6, 1], [10, 0], [14, 1], [17, 1], [21, 0], [24, 1], [26, 0], [28, 1], [30, 0], [30, 0]] },
        ],
        'Weeks',
      ),
  },
];

// Made up for GraphStat.
export const PARTS_SAMPLES: { id: string; label: string; description: string; build: () => DataTable }[] = [
  {
    id: 'pwDice',
    label: 'Dice: 120 rolls',
    description: 'How often each face came up in 120 rolls. Try Compare observed distribution with expected (equal expected counts).',
    build: () => makePartsTable('Dice rolls', ['One', 'Two', 'Three', 'Four', 'Five', 'Six'], [{ title: 'Times rolled', values: [17, 22, 18, 25, 15, 23] }]),
  },
  {
    id: 'pwBudget',
    label: 'Lab budget by category',
    description: 'Spending in one year, in thousands. Draw a pie chart or compute the fraction of total.',
    build: () => makePartsTable('Lab budget', ['Salaries', 'Consumables', 'Equipment', 'Travel', 'Other'], [{ title: 'Spending', values: [412, 186, 95, 28, 19] }]),
  },
  {
    id: 'pwBlood',
    label: 'Blood types in two clinics',
    description: 'Number of donors with each blood type at two clinics. Each column is one pie.',
    build: () =>
      makePartsTable('Blood types', ['O', 'A', 'B', 'AB'], [
        { title: 'North clinic', values: [212, 168, 47, 19] },
        { title: 'South clinic', values: [188, 171, 66, 25] },
      ]),
  },
  {
    id: 'pwWeek',
    label: 'How a working week is spent',
    description: 'Invented hours in a 45-hour week, by the kind of work. Try a waffle chart or a treemap.',
    build: () =>
      makePartsTable('A working week', ['At the bench', 'Analysis', 'Writing', 'Meetings', 'Teaching', 'Admin'], [
        { title: 'Hours', values: [16, 9, 7, 6, 4, 3] },
      ]),
  },
];

export const ROC_SAMPLE = {
  id: 'rocMarker',
  label: 'ROC curve: a blood marker',
  description: 'A marker measured in 30 healthy people and 30 patients. Try ROC curve, controls first.',
  build: () =>
    makeTable('Marker in controls and patients', 'raw', [
      { title: 'Controls', values: [[3.1, 4.2, 2.8, 5.0, 3.6, 4.4, 2.5, 3.9, 4.8, 3.3, 5.6, 2.9, 4.1, 3.7, 6.2, 3.0, 4.6, 3.4, 5.2, 2.7, 4.0, 3.8, 5.9, 3.2, 4.3, 2.6, 4.9, 3.5, 6.8, 4.5]] },
      { title: 'Patients', values: [[6.4, 5.1, 7.8, 8.6, 4.7, 7.1, 9.3, 5.8, 6.9, 10.2, 4.3, 7.5, 8.1, 6.1, 5.5, 9.0, 7.3, 3.9, 8.8, 6.6, 7.0, 11.4, 5.3, 6.8, 8.4, 4.9, 7.7, 9.8, 6.2, 5.6]] },
    ]),
};

export const BLAND_ALTMAN_SAMPLE = {
  id: 'baMethods',
  label: 'Method comparison: two thermometers',
  description: 'Body temperature (°C) of 20 people measured with two devices. Try Bland-Altman.',
  build: () =>
    makeTable('Two thermometers', 'raw', [
      { title: 'Device A', values: [[36.6, 37.1, 36.9, 38.2, 36.4, 37.5, 39.0, 36.8, 37.3, 36.7, 38.6, 37.0, 36.5, 37.8, 36.9, 38.9, 37.2, 36.6, 37.6, 38.0]] },
      { title: 'Device B', values: [[36.8, 37.0, 37.2, 38.0, 36.7, 37.4, 38.6, 37.1, 37.2, 36.9, 38.3, 37.3, 36.6, 37.9, 37.2, 38.5, 37.5, 36.8, 37.4, 38.1]] },
    ]),
};

SAMPLES.push(ROC_SAMPLE, BLAND_ALTMAN_SAMPLE);

export const NESTED_SAMPLES: { id: string; label: string; description: string; build: () => DataTable }[] = [
  {
    id: 'nestT',
    label: 'Nested t test: cell size in three cultures',
    description: 'Cell diameter (µm) in three cultures given a control medium and three given a growth factor. The cultures, not the cells, are the experimental units.',
    build: () =>
      makeNestedTable('Cell size by culture', [
        { title: 'Control', subjects: [[12.9, 11.8, 15.9, 13.4, 14.2, 16.9], [11.9, 15.0, 12.1, 12.6], [12.5, 13.1, 12.6, 13.2, 13.1]] },
        { title: 'Growth factor', subjects: [[17.1, 17.4, 17.0, 17.9, 17.6], [16.8, 21.6, 16.4, 18.3, 17.3, 18.2], [14.7, 16.8, 12.2, 15.9, 17.3]] },
      ]),
  },
  {
    id: 'nestAnova',
    label: 'Nested ANOVA: fish growth in tanks',
    description: 'Weight gain (g) of five fish in each of three tanks for three diets. Try Nested one-way ANOVA.',
    build: () =>
      makeNestedTable('Fish growth by tank', [
        { title: 'Diet A', subjects: [[44.5, 39.3, 41.0, 46.2, 44.3], [47.5, 43.9, 45.2, 38.7, 40.6], [42.6, 43.6, 43.8, 43.7, 41.1]] },
        { title: 'Diet B', subjects: [[52.8, 45.7, 45.5, 45.4, 48.1], [43.1, 45.9, 44.6, 47.2, 44.6], [43.9, 47.2, 43.3, 45.4, 41.3]] },
        { title: 'Diet C', subjects: [[51.0, 49.3, 53.7, 51.3, 52.0], [46.9, 51.8, 49.9, 50.9, 50.8], [47.3, 49.0, 47.6, 49.9, 50.8]] },
      ]),
  },
];

/** Samples that open with another graph type than the default one. */
export const SAMPLE_GRAPH: Record<string, Graph['type']> = { mvSuperplot: 'superplot', ddClinics: 'dumbbell', mvStages: 'flow', mvSurface: 'contour', xyShare: 'stackedArea', mvSoil: 'ternary', pwWeek: 'waffle', pwBudget: 'treemap', ctTrend: 'mosaic' };

export const MULTIVAR_SAMPLES: { id: string; label: string; description: string; build: () => DataTable }[] = [
  {
    id: 'mvCox',
    label: 'Survival: months, status and risk factors',
    description: 'Months of follow-up, Died or Censored, age, sex and treatment for 40 patients. Try Cox proportional hazards regression.',
    build: () =>
      makeMultivarTable('Survival and risk factors', [
        { title: "Months", values: [68, 32, 41, 9, 68, 35, 52, 5, 36, 47, 65, 21, 22, 76, 11, 14, 68, 21, 40, 8, 12, 55, 67, 5, 30, 27, 25, 36, 24, 14, 2, 51, 15, 30, 6, 42, 2, 46, 5, 10] },
        { title: "Status", values: ["Died", "Died", "Censored", "Died", "Died", "Censored", "Censored", "Died", "Censored", "Censored", "Censored", "Died", "Censored", "Censored", "Censored", "Died", "Censored", "Censored", "Censored", "Died", "Censored", "Censored", "Censored", "Died", "Died", "Censored", "Censored", "Censored", "Censored", "Died", "Died", "Censored", "Died", "Censored", "Died", "Censored", "Died", "Died", "Died", "Died"] },
        { title: "Age", values: [77, 65, 67, 75, 63, 71, 73, 49, 42, 52, 51, 74, 76, 40, 59, 72, 45, 71, 44, 58, 72, 52, 53, 51, 68, 50, 79, 57, 59, 60, 63, 62, 60, 79, 72, 71, 68, 64, 53, 79] },
        { title: "Sex", values: ["Female", "Female", "Male", "Female", "Male", "Male", "Female", "Female", "Female", "Female", "Female", "Male", "Male", "Female", "Male", "Male", "Male", "Male", "Female", "Male", "Female", "Female", "Female", "Female", "Male", "Female", "Female", "Female", "Male", "Male", "Male", "Female", "Male", "Female", "Female", "Female", "Male", "Male", "Male", "Female"] },
        { title: "Treatment", values: ["New", "Standard", "New", "New", "Standard", "New", "New", "New", "New", "New", "Standard", "New", "Standard", "Standard", "Standard", "New", "New", "New", "New", "New", "New", "Standard", "New", "New", "Standard", "Standard", "New", "Standard", "New", "Standard", "Standard", "Standard", "Standard", "New", "Standard", "Standard", "New", "New", "Standard", "New"] },
      ]),
  },
  {
    id: 'mvLogistic',
    label: 'Pass or fail: hours studied and course type',
    description: 'Exam result (Pass or Fail), hours studied and course type for 40 students. Try Multiple logistic regression.',
    build: () =>
      makeMultivarTable('Exam results', [
        { title: "Result", values: ["Pass", "Pass", "Fail", "Pass", "Fail", "Pass", "Fail", "Fail", "Fail", "Pass", "Fail", "Pass", "Pass", "Pass", "Fail", "Pass", "Fail", "Fail", "Pass", "Fail", "Fail", "Pass", "Pass", "Fail", "Pass", "Pass", "Fail", "Pass", "Fail", "Pass", "Pass", "Pass", "Fail", "Fail", "Fail", "Pass", "Pass", "Pass", "Pass", "Fail"] },
        { title: "Hours studied", values: [7.4, 5.8, 4.3, 8.8, 4.1, 9.2, 0.7, 4.3, 5.2, 9.5, 2.5, 8.1, 6.8, 7.2, 6.3, 9.7, 3.3, 4.0, 2.0, 0.5, 2.1, 9.2, 8.4, 1.1, 6.0, 4.8, 5.9, 6.6, 3.1, 9.6, 4.7, 6.3, 6.4, 1.8, 0.6, 4.1, 7.6, 8.2, 7.3, 1.1] },
        { title: "Course", values: ["Classroom", "Classroom", "Classroom", "Classroom", "Classroom", "Classroom", "Classroom", "Classroom", "Classroom", "Classroom", "Online", "Online", "Online", "Online", "Online", "Online", "Online", "Online", "Classroom", "Online", "Classroom", "Online", "Classroom", "Classroom", "Online", "Online", "Online", "Classroom", "Online", "Online", "Online", "Classroom", "Online", "Online", "Online", "Online", "Classroom", "Classroom", "Classroom", "Classroom"] },
      ]),
  },
  {
    id: 'mvFactorial',
    label: 'Crop yield: fertilizer and irrigation',
    description: 'Yield of 24 plots with three fertilizers and two irrigation levels, in long format. Try Multifactor ANOVA.',
    build: () =>
      makeMultivarTable('Crop yield', [
        { title: "Fertilizer", values: ["None", "None", "None", "None", "None", "None", "None", "None", "Compost", "Compost", "Compost", "Compost", "Compost", "Compost", "Compost", "Compost", "Mineral", "Mineral", "Mineral", "Mineral", "Mineral", "Mineral", "Mineral", "Mineral"] },
        { title: "Irrigation", values: ["Dry", "Dry", "Dry", "Dry", "Watered", "Watered", "Watered", "Watered", "Dry", "Dry", "Dry", "Dry", "Watered", "Watered", "Watered", "Watered", "Dry", "Dry", "Dry", "Dry", "Watered", "Watered", "Watered", "Watered"] },
        { title: "Yield (kg)", values: [29.9, 30.0, 27.8, 29.3, 37.1, 35.9, 36.1, 35.6, 35.7, 34.0, 30.7, 33.0, 37.0, 35.1, 39.2, 42.0, 37.1, 35.2, 35.6, 38.7, 45.2, 45.1, 44.9, 45.1] },
      ]),
  },
  {
    id: 'mvFlowers',
    label: 'Flower measurements for clustering',
    description: 'Four measurements on 30 flowers of three unnamed kinds. Try hierarchical or k-means clustering.',
    build: () =>
      makeMultivarTable('Flower measurements', [
        { title: "Sepal length", values: [5.2, 5.1, 5.0, 5.4, 4.3, 4.7, 5.1, 4.9, 5.2, 4.9, 6.1, 6.4, 5.7, 5.9, 5.9, 6.1, 6.0, 6.5, 6.1, 5.8, 6.8, 6.4, 6.5, 6.6, 6.7, 7.2, 6.8, 6.9, 6.5, 6.5] },
        { title: "Sepal width", values: [3.5, 3.2, 3.4, 3.3, 3.5, 3.3, 3.4, 2.9, 3.6, 3.3, 2.8, 2.9, 2.8, 2.7, 2.6, 3.2, 2.8, 2.7, 2.5, 3.1, 3.5, 3.0, 2.8, 3.1, 3.1, 3.1, 2.5, 3.0, 3.2, 2.7] },
        { title: "Petal length", values: [1.6, 1.8, 1.2, 1.7, 1.5, 1.5, 1.9, 1.9, 1.5, 1.5, 4.2, 4.3, 4.5, 4.3, 4.5, 4.2, 4.1, 4.2, 4.0, 4.7, 5.6, 6.0, 5.5, 5.7, 5.6, 5.6, 5.2, 5.2, 6.2, 5.6] },
        { title: "Petal width", values: [0.1, 0.2, 0.7, 0.4, 0.3, 0.6, 0.2, 0.5, 0.4, 0.7, 1.1, 1.2, 1.2, 0.9, 1.1, 1.1, 1.4, 1.0, 1.6, 1.4, 2.0, 2.3, 2.2, 2.0, 2.2, 1.7, 2.3, 2.0, 2.2, 2.1] },
      ]),
  },
  {
    id: 'mvRaters',
    label: 'Raters: three judges score 15 essays',
    description: 'Each row is an essay, each column one judge’s score from 1 to 5, and two columns of pass/fail calls. Try intraclass correlation, Cronbach’s alpha, Fleiss’ kappa or Cohen’s kappa.',
    build: () =>
      makeMultivarTable('Essay ratings', [
        { title: 'Judge A', values: [4, 3, 5, 2, 4, 3, 1, 5, 4, 2, 3, 4, 5, 2, 3] },
        { title: 'Judge B', values: [4, 3, 4, 2, 5, 3, 2, 5, 4, 1, 3, 3, 5, 2, 4] },
        { title: 'Judge C', values: [5, 2, 5, 3, 4, 3, 1, 4, 4, 2, 2, 4, 5, 3, 3] },
        { title: 'Call A', values: ['Pass', 'Pass', 'Pass', 'Fail', 'Pass', 'Pass', 'Fail', 'Pass', 'Pass', 'Fail', 'Pass', 'Pass', 'Pass', 'Fail', 'Pass'] },
        { title: 'Call B', values: ['Pass', 'Fail', 'Pass', 'Fail', 'Pass', 'Pass', 'Fail', 'Pass', 'Pass', 'Fail', 'Fail', 'Pass', 'Pass', 'Fail', 'Pass'] },
      ]),
  },
  {
    id: 'mvCounts',
    label: 'Counts: infections per ward, with patient-days',
    description: 'Infections counted on 16 hospital wards, with the patient-days of follow-up, the cleaning protocol and staff per bed. Try Poisson regression with patient-days as the exposure.',
    build: () =>
      makeMultivarTable('Ward infections', [
        { title: 'Infections', values: [12, 8, 15, 4, 9, 3, 18, 6, 11, 2, 7, 5, 14, 4, 10, 3] },
        { title: 'Patient-days', values: [2100, 1900, 2500, 1800, 2000, 1500, 2700, 1700, 2300, 1400, 1800, 2100, 2600, 1600, 2200, 1300] },
        { title: 'Protocol', values: ['Old', 'New', 'Old', 'New', 'Old', 'New', 'Old', 'New', 'Old', 'New', 'Old', 'New', 'Old', 'New', 'Old', 'New'] },
        { title: 'Staff per bed', values: [1.1, 1.4, 0.9, 1.6, 1.2, 1.5, 0.8, 1.3, 1.0, 1.7, 1.2, 1.4, 0.9, 1.5, 1.1, 1.6] },
      ]),
  },
  {
    id: 'mvMeta',
    label: 'Meta-analysis: nine trials with odds ratios',
    description: 'Invented trials, each with an odds ratio and its 95% confidence limits. Try Meta-analysis with "Confidence limits" and "Ratios".',
    build: () =>
      makeMultivarTable('Trials', [
        { title: 'Trial', values: ["Trial A", "Trial B", "Trial C", "Trial D", "Trial E", "Trial F", "Trial G", "Trial H", "Trial J"] },
        { title: 'Odds ratio', values: [0.59, 0.79, 0.65, 0.72, 0.54, 0.78, 0.57, 0.42, 0.45] },
        { title: 'Lower 95%', values: [0.35, 0.35, 0.31, 0.38, 0.25, 0.5, 0.34, 0.21, 0.19] },
        { title: 'Upper 95%', values: [0.98, 1.78, 1.35, 1.37, 1.18, 1.2, 0.95, 0.85, 1.06] },
      ]),
  },
  {
    id: 'mvDoseTrials',
    label: 'Meta-regression: fourteen trials at different doses',
    description: 'Invented trials, each with an effect, its standard error, the dose used, the setting and the year. Try Meta-regression and subgroups.',
    build: () =>
      makeMultivarTable('Dose trials', [
        { title: 'Trial', values: ["Trial A", "Trial B", "Trial C", "Trial D", "Trial E", "Trial F", "Trial G", "Trial H", "Trial I", "Trial J", "Trial K", "Trial L", "Trial M", "Trial N"] },
        { title: 'Effect', values: [0.23, 0.38, 0.87, 0.01, 0.38, 0.56, 0.4, 0.21, 0.64, 0.58, 1.15, 0.68, 1.13, 0.85] },
        { title: 'SE', values: [0.12, 0.1, 0.26, 0.29, 0.22, 0.11, 0.13, 0.34, 0.14, 0.34, 0.33, 0.29, 0.25, 0.28] },
        { title: 'Dose (mg)', values: [5, 10, 10, 15, 20, 20, 25, 30, 30, 40, 40, 50, 60, 60] },
        { title: 'Setting', values: ["Community", "Hospital", "Hospital", "Community", "Hospital", "Hospital", "Community", "Hospital", "Hospital", "Community", "Hospital", "Hospital", "Community", "Hospital"] },
        { title: 'Year', values: [2014, 2014, 2015, 2015, 2016, 2016, 2017, 2017, 2018, 2018, 2019, 2019, 2020, 2020] },
      ]),
  },
  {
    id: 'mvVillages',
    label: 'Survey: four regions, sixteen villages',
    description: 'An invented household survey: blood pressure for 128 people, sampled village by village inside four regions, with a weight for each region. Try Survey with strata and clusters.',
    build: () =>
      makeMultivarTable('Household survey', [
        { title: 'Value', values: [116.1, 138.7, 108.9, 124.8, 119.1, 117.7, 127.6, 107.4, 118.3, 131.3, 119.7, 125.3, 106.0, 110.4, 125.9, 114.7, 122.8, 102.2, 109.3, 117.0, 106.9, 112.7, 117.4, 113.0, 122.9, 132.0, 133.7, 119.9, 116.9, 128.9, 126.2, 124.4, 122.0, 123.6, 105.0, 124.6, 116.9, 112.3, 106.4, 115.1, 125.1, 119.3, 119.3, 132.6, 128.0, 129.7, 132.1, 132.7, 130.2, 128.9, 124.0, 132.4, 132.5, 125.4, 130.4, 130.5, 142.7, 155.0, 149.2, 145.7, 149.2, 148.8, 146.1, 144.6, 121.4, 126.1, 123.3, 130.9, 133.8, 123.7, 122.0, 133.4, 133.1, 129.0, 132.6, 140.7, 137.9, 124.0, 125.7, 128.8, 129.4, 109.6, 133.5, 116.4, 131.8, 115.7, 123.0, 130.5, 140.4, 149.8, 128.6, 125.4, 124.0, 121.6, 130.3, 121.0, 112.2, 128.0, 118.6, 107.7, 110.6, 122.4, 118.2, 113.8, 143.6, 138.8, 141.5, 143.7, 150.5, 134.0, 140.6, 139.5, 115.2, 108.7, 120.7, 118.5, 121.9, 121.7, 108.6, 119.8, 144.6, 138.2, 133.9, 139.7, 147.4, 139.7, 126.2, 141.5] },
        { title: 'Weight', values: [40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 40, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 35, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30] },
        { title: 'Stratum', values: ["North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "North", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "South", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "East", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West", "West"] },
        { title: 'Cluster', values: ["North 1", "North 1", "North 1", "North 1", "North 1", "North 1", "North 1", "North 1", "North 2", "North 2", "North 2", "North 2", "North 2", "North 2", "North 2", "North 2", "North 3", "North 3", "North 3", "North 3", "North 3", "North 3", "North 3", "North 3", "North 4", "North 4", "North 4", "North 4", "North 4", "North 4", "North 4", "North 4", "South 1", "South 1", "South 1", "South 1", "South 1", "South 1", "South 1", "South 1", "South 2", "South 2", "South 2", "South 2", "South 2", "South 2", "South 2", "South 2", "South 3", "South 3", "South 3", "South 3", "South 3", "South 3", "South 3", "South 3", "South 4", "South 4", "South 4", "South 4", "South 4", "South 4", "South 4", "South 4", "East 1", "East 1", "East 1", "East 1", "East 1", "East 1", "East 1", "East 1", "East 2", "East 2", "East 2", "East 2", "East 2", "East 2", "East 2", "East 2", "East 3", "East 3", "East 3", "East 3", "East 3", "East 3", "East 3", "East 3", "East 4", "East 4", "East 4", "East 4", "East 4", "East 4", "East 4", "East 4", "West 1", "West 1", "West 1", "West 1", "West 1", "West 1", "West 1", "West 1", "West 2", "West 2", "West 2", "West 2", "West 2", "West 2", "West 2", "West 2", "West 3", "West 3", "West 3", "West 3", "West 3", "West 3", "West 3", "West 3", "West 4", "West 4", "West 4", "West 4", "West 4", "West 4", "West 4", "West 4"] },
        { title: 'Group', values: ["Country", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Country", "Town", "Town", "Town", "Town", "Town", "Town", "Town", "Town"] },
      ]),
  },
  {
    id: 'mvFlareUps',
    label: 'Repeated events: flare-ups over a year',
    description: 'Invented flare-up dates for 30 patients in two care groups, each with a last row at month 12 for the end of follow-up. Try Events that happen more than once.',
    build: () =>
      makeMultivarTable('Flare-ups', [
        { title: 'Subject', values: ["Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 1", "Patient 2", "Patient 2", "Patient 2", "Patient 2", "Patient 2", "Patient 2", "Patient 2", "Patient 2", "Patient 2", "Patient 2", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 3", "Patient 4", "Patient 4", "Patient 4", "Patient 4", "Patient 4", "Patient 4", "Patient 4", "Patient 5", "Patient 5", "Patient 5", "Patient 5", "Patient 5", "Patient 5", "Patient 5", "Patient 5", "Patient 5", "Patient 6", "Patient 6", "Patient 6", "Patient 6", "Patient 6", "Patient 6", "Patient 6", "Patient 7", "Patient 7", "Patient 7", "Patient 7", "Patient 7", "Patient 7", "Patient 7", "Patient 7", "Patient 7", "Patient 7", "Patient 7", "Patient 7", "Patient 8", "Patient 8", "Patient 8", "Patient 8", "Patient 8", "Patient 8", "Patient 8", "Patient 9", "Patient 9", "Patient 9", "Patient 9", "Patient 9", "Patient 9", "Patient 9", "Patient 9", "Patient 9", "Patient 9", "Patient 9", "Patient 9", "Patient 10", "Patient 10", "Patient 10", "Patient 10", "Patient 10", "Patient 10", "Patient 10", "Patient 10", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 11", "Patient 12", "Patient 12", "Patient 12", "Patient 12", "Patient 12", "Patient 13", "Patient 13", "Patient 13", "Patient 13", "Patient 13", "Patient 13", "Patient 13", "Patient 13", "Patient 13", "Patient 13", "Patient 13", "Patient 14", "Patient 14", "Patient 14", "Patient 14", "Patient 14", "Patient 14", "Patient 14", "Patient 14", "Patient 14", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 15", "Patient 16", "Patient 16", "Patient 16", "Patient 16", "Patient 16", "Patient 16", "Patient 17", "Patient 17", "Patient 17", "Patient 17", "Patient 17", "Patient 17", "Patient 17", "Patient 17", "Patient 17", "Patient 18", "Patient 18", "Patient 18", "Patient 18", "Patient 18", "Patient 19", "Patient 19", "Patient 19", "Patient 19", "Patient 19", "Patient 19", "Patient 19", "Patient 19", "Patient 19", "Patient 19", "Patient 20", "Patient 20", "Patient 20", "Patient 20", "Patient 21", "Patient 21", "Patient 21", "Patient 21", "Patient 21", "Patient 21", "Patient 21", "Patient 21", "Patient 22", "Patient 22", "Patient 22", "Patient 22", "Patient 22", "Patient 22", "Patient 22", "Patient 22", "Patient 23", "Patient 23", "Patient 23", "Patient 23", "Patient 23", "Patient 23", "Patient 23", "Patient 23", "Patient 24", "Patient 24", "Patient 24", "Patient 24", "Patient 24", "Patient 25", "Patient 25", "Patient 25", "Patient 25", "Patient 25", "Patient 25", "Patient 25", "Patient 25", "Patient 25", "Patient 25", "Patient 25", "Patient 25", "Patient 26", "Patient 26", "Patient 26", "Patient 26", "Patient 26", "Patient 26", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 27", "Patient 28", "Patient 28", "Patient 28", "Patient 28", "Patient 28", "Patient 29", "Patient 29", "Patient 29", "Patient 29", "Patient 29", "Patient 29", "Patient 29", "Patient 29", "Patient 29", "Patient 29", "Patient 30", "Patient 30", "Patient 30", "Patient 30", "Patient 30", "Patient 30", "Patient 30", "Patient 30"] },
        { title: 'Time', values: [1.4, 1.6, 3.8, 4.1, 4.9, 5.0, 5.1, 5.1, 8.2, 8.7, 9.9, 11.1, 12.0, 1.3, 4.0, 5.3, 5.6, 6.1, 6.1, 7.3, 9.1, 10.2, 12.0, 1.6, 2.0, 2.2, 3.5, 3.7, 4.3, 6.0, 6.3, 6.3, 6.5, 6.6, 7.3, 8.5, 10.2, 11.7, 12.0, 12.0, 0.4, 4.0, 4.2, 7.5, 10.3, 10.8, 12.0, 0.3, 2.1, 2.1, 4.2, 4.2, 7.9, 8.6, 12.0, 12.0, 1.3, 3.2, 7.2, 8.4, 9.7, 11.3, 12.0, 0.4, 1.1, 3.4, 6.8, 7.3, 8.1, 8.8, 9.6, 10.0, 10.3, 11.6, 12.0, 2.5, 3.6, 4.2, 8.5, 9.4, 9.6, 12.0, 1.7, 2.7, 5.2, 7.1, 7.5, 9.0, 9.9, 10.8, 11.5, 11.8, 11.9, 12.0, 0.3, 1.9, 7.4, 7.8, 7.9, 7.9, 8.0, 12.0, 0.5, 1.3, 1.3, 1.6, 2.9, 3.2, 3.4, 4.9, 5.0, 6.2, 7.1, 8.9, 9.1, 9.4, 9.6, 9.7, 9.7, 10.9, 11.5, 12.0, 1.0, 2.7, 3.3, 7.6, 12.0, 0.1, 2.0, 6.3, 6.5, 7.4, 9.1, 9.7, 10.2, 10.3, 11.0, 12.0, 1.6, 4.1, 6.9, 6.9, 7.9, 8.8, 9.9, 12.0, 12.0, 1.1, 1.7, 2.7, 4.9, 5.2, 5.6, 5.7, 6.5, 6.8, 7.3, 10.3, 10.5, 12.0, 3.9, 8.1, 8.5, 10.2, 11.3, 12.0, 0.1, 5.9, 7.8, 9.5, 9.8, 10.5, 11.2, 11.7, 12.0, 5.1, 10.2, 10.4, 12.0, 12.0, 0.3, 1.5, 1.8, 2.1, 4.1, 4.3, 7.4, 8.6, 9.7, 12.0, 1.8, 6.5, 6.7, 12.0, 0.1, 0.6, 4.9, 5.4, 7.7, 8.6, 11.2, 12.0, 0.0, 2.9, 4.2, 5.5, 6.8, 9.4, 10.8, 12.0, 1.7, 4.8, 5.9, 6.4, 8.6, 8.8, 9.5, 12.0, 3.2, 4.3, 6.0, 8.4, 12.0, 1.7, 2.6, 4.5, 4.7, 4.7, 5.4, 6.5, 6.6, 6.8, 7.6, 10.4, 12.0, 1.6, 3.2, 4.1, 4.3, 5.6, 12.0, 0.2, 0.4, 1.4, 1.5, 2.4, 2.8, 3.8, 3.9, 5.3, 5.7, 6.3, 6.4, 6.4, 8.7, 9.8, 11.9, 12.0, 2.2, 6.7, 10.6, 10.9, 12.0, 0.4, 1.3, 2.5, 5.0, 7.7, 8.1, 8.9, 9.5, 10.8, 12.0, 1.8, 5.9, 6.1, 7.0, 7.3, 8.9, 9.0, 12.0] },
        { title: 'Event', values: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0] },
        { title: 'Group', values: ["Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler", "Inhaler"] },
      ]),
  },
  {
    id: 'mvIllness',
    label: 'Several states: well, ill, died',
    description: 'Invented moves between three states for 40 people over 18 months; a blank To column ends the follow-up. Try Several states.',
    build: () =>
      makeMultivarTable('States', [
        { title: 'Subject', values: ["Case 1", "Case 2", "Case 2", "Case 2", "Case 2", "Case 3", "Case 3", "Case 3", "Case 4", "Case 5", "Case 5", "Case 5", "Case 5", "Case 6", "Case 6", "Case 6", "Case 7", "Case 8", "Case 8", "Case 8", "Case 9", "Case 9", "Case 9", "Case 9", "Case 9", "Case 9", "Case 9", "Case 9", "Case 9", "Case 10", "Case 10", "Case 11", "Case 11", "Case 11", "Case 11", "Case 12", "Case 12", "Case 13", "Case 13", "Case 14", "Case 14", "Case 14", "Case 15", "Case 16", "Case 17", "Case 18", "Case 19", "Case 19", "Case 19", "Case 19", "Case 19", "Case 20", "Case 20", "Case 20", "Case 21", "Case 21", "Case 21", "Case 21", "Case 22", "Case 22", "Case 22", "Case 22", "Case 23", "Case 23", "Case 23", "Case 23", "Case 24", "Case 24", "Case 24", "Case 24", "Case 24", "Case 24", "Case 25", "Case 25", "Case 25", "Case 25", "Case 25", "Case 25", "Case 25", "Case 26", "Case 26", "Case 26", "Case 26", "Case 26", "Case 26", "Case 26", "Case 26", "Case 27", "Case 28", "Case 29", "Case 29", "Case 29", "Case 29", "Case 30", "Case 30", "Case 30", "Case 30", "Case 31", "Case 31", "Case 31", "Case 31", "Case 31", "Case 31", "Case 32", "Case 32", "Case 32", "Case 32", "Case 33", "Case 33", "Case 33", "Case 33", "Case 34", "Case 34", "Case 35", "Case 35", "Case 35", "Case 35", "Case 36", "Case 36", "Case 36", "Case 36", "Case 36", "Case 37", "Case 37", "Case 37", "Case 37", "Case 37", "Case 38", "Case 38", "Case 39", "Case 40", "Case 40", "Case 40", "Case 40", "Case 40", "Case 40", "Case 40", "Case 40", "Case 40", "Case 40", "Case 40", "Case 40", "Case 40"] },
        { title: 'Time', values: [2.1, 1.8, 2.5, 4.8, 7.3, 5.1, 6.3, 12.0, 1.2, 0.9, 1.1, 4.9, 5.6, 0.2, 1.7, 5.2, 3.1, 0.0, 1.5, 3.3, 4.0, 4.0, 4.2, 5.0, 6.1, 9.7, 16.2, 16.9, 18.0, 0.2, 2.3, 1.3, 1.6, 12.0, 12.1, 0.5, 1.9, 3.3, 4.0, 3.8, 9.9, 9.9, 1.2, 1.0, 0.4, 1.8, 6.9, 7.0, 8.9, 9.3, 18.0, 1.3, 3.3, 5.0, 3.2, 3.3, 10.4, 11.2, 0.8, 1.4, 2.8, 4.6, 0.6, 1.5, 2.0, 2.7, 0.6, 6.2, 6.6, 7.0, 13.3, 14.7, 0.2, 1.1, 8.8, 9.3, 11.4, 13.4, 18.0, 4.4, 7.1, 7.3, 8.4, 12.0, 12.5, 17.6, 18.0, 0.7, 5.2, 4.0, 5.3, 7.5, 8.6, 6.2, 10.1, 15.6, 18.0, 5.9, 6.7, 6.9, 7.3, 8.9, 12.3, 2.2, 3.2, 3.8, 5.6, 5.7, 6.5, 6.6, 7.1, 1.2, 3.1, 7.1, 10.5, 11.0, 18.0, 4.9, 8.1, 8.9, 9.2, 13.8, 2.0, 4.1, 12.5, 14.8, 16.1, 1.0, 2.3, 0.6, 1.2, 2.8, 3.2, 3.6, 3.7, 6.2, 8.3, 8.5, 8.6, 10.5, 15.0, 15.7, 18.0] },
        { title: 'From', values: ["Well", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Well", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Well", "Well", "Ill", "Well", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Well", "Well", "Well", "Well", "Well", "Ill", "Well", "Ill", "Well", "Well", "Ill", "Well", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Well", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Well", "Ill", "Well", "Ill", "Well", "Well", "Ill", "Well", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well"] },
        { title: 'To', values: ["Died", "Ill", "Well", "Ill", "Died", "Ill", "Well", "Died", "Died", "Ill", "Well", "Ill", "Died", "Ill", "Well", "Died", "Died", "Ill", "Well", "Died", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "", "Ill", "Died", "Ill", "Well", "Ill", "Died", "Ill", "Died", "Ill", "Died", "Ill", "Well", "Died", "Died", "Died", "Died", "Died", "Ill", "Well", "Ill", "Well", "", "Ill", "Well", "Died", "Ill", "Well", "Ill", "Died", "Ill", "Well", "Ill", "Died", "Ill", "Well", "Ill", "Died", "Ill", "Well", "Ill", "Well", "Ill", "Died", "Ill", "Well", "Ill", "Well", "Ill", "Well", "", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "", "Died", "Died", "Ill", "Well", "Ill", "Died", "Ill", "Well", "Ill", "", "Ill", "Well", "Ill", "Well", "Ill", "Died", "Ill", "Well", "Ill", "Died", "Ill", "Well", "Ill", "Died", "Ill", "Died", "Ill", "Well", "Ill", "", "Ill", "Well", "Ill", "Well", "Died", "Ill", "Well", "Ill", "Well", "Died", "Ill", "Died", "Died", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", "Ill", "Well", ""] },
      ]),
  },
  {
    id: 'mvChoices',
    label: 'Three choices: keep, switch or stop',
    description: 'Invented follow-up visits for 120 patients: the choice made, a symptom score and age. Try Multinomial logistic regression.',
    build: () =>
      makeMultivarTable('Choices', [
        { title: 'Choice', values: ["Switch drug", "Stop treatment", "Stop treatment", "Switch drug", "Stop treatment", "Stop treatment", "Switch drug", "Stop treatment", "Switch drug", "Switch drug", "Switch drug", "Switch drug", "Keep the drug", "Keep the drug", "Switch drug", "Stop treatment", "Keep the drug", "Stop treatment", "Stop treatment", "Stop treatment", "Switch drug", "Stop treatment", "Stop treatment", "Switch drug", "Stop treatment", "Stop treatment", "Switch drug", "Keep the drug", "Switch drug", "Stop treatment", "Switch drug", "Keep the drug", "Switch drug", "Keep the drug", "Switch drug", "Switch drug", "Keep the drug", "Switch drug", "Keep the drug", "Switch drug", "Switch drug", "Keep the drug", "Switch drug", "Keep the drug", "Switch drug", "Stop treatment", "Switch drug", "Stop treatment", "Switch drug", "Keep the drug", "Switch drug", "Stop treatment", "Stop treatment", "Switch drug", "Stop treatment", "Keep the drug", "Stop treatment", "Stop treatment", "Switch drug", "Stop treatment", "Stop treatment", "Stop treatment", "Stop treatment", "Keep the drug", "Switch drug", "Stop treatment", "Keep the drug", "Keep the drug", "Switch drug", "Switch drug", "Switch drug", "Keep the drug", "Switch drug", "Switch drug", "Keep the drug", "Stop treatment", "Stop treatment", "Switch drug", "Stop treatment", "Keep the drug", "Switch drug", "Stop treatment", "Stop treatment", "Stop treatment", "Stop treatment", "Switch drug", "Keep the drug", "Switch drug", "Stop treatment", "Keep the drug", "Stop treatment", "Stop treatment", "Stop treatment", "Switch drug", "Switch drug", "Switch drug", "Stop treatment", "Switch drug", "Switch drug", "Switch drug", "Stop treatment", "Keep the drug", "Keep the drug", "Keep the drug", "Switch drug", "Stop treatment", "Keep the drug", "Switch drug", "Stop treatment", "Stop treatment", "Switch drug", "Switch drug", "Stop treatment", "Switch drug", "Stop treatment", "Stop treatment", "Stop treatment", "Switch drug", "Switch drug", "Keep the drug"] },
        { title: 'Symptom score', values: [0.84, -2.98, -0.31, 1.45, -1.24, 0.05, 1.5, -1.17, 0.81, 1.9, 0.45, 1.63, -0.14, -0.42, 0.47, -1.44, 1.11, 0.04, -1.29, 1.13, 0.68, -0.33, -0.63, 0.38, -1.58, -1.16, 1.29, 0.36, 1.27, 0.24, 1.74, -0.99, 1.28, 1.04, 1.27, 1.73, -0.23, 0.17, 2.16, 1.44, 1.15, -1.27, 2.09, 0.66, 1.08, -1.59, 0.47, -2.2, 0.93, 0.16, 0.38, -0.86, 0.45, -0.02, -1.6, 0.41, -0.1, -1.38, 1.13, -1.28, -0.67, -1.82, -1.64, 0.54, 2.52, -0.52, -0.16, -0.21, 1.16, 2.56, 0.5, -0.04, 1.16, 0.85, -0.11, 0.22, -0.76, 0.24, -1.3, 1.61, 1.6, -2.07, -2.05, -0.83, -0.09, 1.16, -0.36, 1.11, -1.63, -0.29, -0.17, -1.12, -1.0, 0.65, 0.31, 0.98, -2.14, 1.61, 1.92, 2.23, -0.06, -0.7, 0.61, 0.16, 1.0, -2.47, -0.37, 0.23, -1.09, -1.11, 1.89, 0.56, -1.05, 1.8, -0.42, -0.97, -0.88, -0.67, 0.56, -0.07] },
        { title: 'Age', values: [31, 24, 60, 31, 25, 32, 38, 50, 30, 34, 30, 35, 34, 43, 49, 24, 32, 25, 44, 49, 53, 43, 32, 51, 63, 45, 63, 52, 51, 58, 57, 59, 36, 31, 27, 56, 35, 48, 49, 55, 32, 63, 56, 38, 46, 52, 59, 42, 41, 38, 49, 68, 31, 62, 62, 49, 59, 27, 24, 34, 48, 53, 30, 47, 52, 25, 50, 27, 27, 56, 64, 32, 52, 67, 27, 33, 41, 23, 45, 40, 62, 41, 27, 67, 30, 59, 68, 37, 45, 35, 23, 41, 26, 49, 43, 46, 49, 58, 67, 32, 44, 65, 23, 54, 27, 59, 49, 64, 33, 53, 61, 23, 28, 46, 42, 55, 53, 30, 55, 56] },
      ]),
  },
  {
    id: 'mvMatched',
    label: 'Matched case-control: 80 pairs',
    description: 'Invented pairs, each a case matched to a control: whether they were exposed, and cups of coffee a day. Try Matched case-control.',
    build: () =>
      makeMultivarTable('Matched pairs', [
        { title: 'Set', values: ["Pair 1", "Pair 1", "Pair 2", "Pair 2", "Pair 3", "Pair 3", "Pair 4", "Pair 4", "Pair 5", "Pair 5", "Pair 6", "Pair 6", "Pair 7", "Pair 7", "Pair 8", "Pair 8", "Pair 9", "Pair 9", "Pair 10", "Pair 10", "Pair 11", "Pair 11", "Pair 12", "Pair 12", "Pair 13", "Pair 13", "Pair 14", "Pair 14", "Pair 15", "Pair 15", "Pair 16", "Pair 16", "Pair 17", "Pair 17", "Pair 18", "Pair 18", "Pair 19", "Pair 19", "Pair 20", "Pair 20", "Pair 21", "Pair 21", "Pair 22", "Pair 22", "Pair 23", "Pair 23", "Pair 24", "Pair 24", "Pair 25", "Pair 25", "Pair 26", "Pair 26", "Pair 27", "Pair 27", "Pair 28", "Pair 28", "Pair 29", "Pair 29", "Pair 30", "Pair 30", "Pair 31", "Pair 31", "Pair 32", "Pair 32", "Pair 33", "Pair 33", "Pair 34", "Pair 34", "Pair 35", "Pair 35", "Pair 36", "Pair 36", "Pair 37", "Pair 37", "Pair 38", "Pair 38", "Pair 39", "Pair 39", "Pair 40", "Pair 40", "Pair 41", "Pair 41", "Pair 42", "Pair 42", "Pair 43", "Pair 43", "Pair 44", "Pair 44", "Pair 45", "Pair 45", "Pair 46", "Pair 46", "Pair 47", "Pair 47", "Pair 48", "Pair 48", "Pair 49", "Pair 49", "Pair 50", "Pair 50", "Pair 51", "Pair 51", "Pair 52", "Pair 52", "Pair 53", "Pair 53", "Pair 54", "Pair 54", "Pair 55", "Pair 55", "Pair 56", "Pair 56", "Pair 57", "Pair 57", "Pair 58", "Pair 58", "Pair 59", "Pair 59", "Pair 60", "Pair 60", "Pair 61", "Pair 61", "Pair 62", "Pair 62", "Pair 63", "Pair 63", "Pair 64", "Pair 64", "Pair 65", "Pair 65", "Pair 66", "Pair 66", "Pair 67", "Pair 67", "Pair 68", "Pair 68", "Pair 69", "Pair 69", "Pair 70", "Pair 70", "Pair 71", "Pair 71", "Pair 72", "Pair 72", "Pair 73", "Pair 73", "Pair 74", "Pair 74", "Pair 75", "Pair 75", "Pair 76", "Pair 76", "Pair 77", "Pair 77", "Pair 78", "Pair 78", "Pair 79", "Pair 79", "Pair 80", "Pair 80"] },
        { title: 'Case', values: ["Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control", "Case", "Control"] },
        { title: 'Exposed', values: [0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0] },
        { title: 'Coffee', values: [2.9, 0.2, 4.1, 3.7, 3.4, 2.4, 2.3, 2.7, 2.6, 3.3, 2.3, 3.1, 4.6, 2.1, 1.8, 1.1, 5.4, 1.5, 2.3, 0.7, 3.4, 3.1, 1.6, 2.7, 2.5, 3.3, 1.0, 3.3, 3.1, 3.7, 2.9, 1.8, 5.7, 2.8, -1.6, 1.4, -0.1, 3.7, 2.5, 2.8, 2.7, 2.4, 5.0, 3.7, 4.0, 3.4, 2.5, 1.8, 2.4, 3.4, 2.1, 1.1, 3.0, 2.7, 2.4, 3.0, 2.5, 5.3, 3.5, 3.5, 5.1, 4.4, 4.6, 2.4, 3.8, 4.8, 3.2, 2.9, 4.4, 3.5, 3.4, 3.1, 6.1, 1.5, 2.5, 2.5, 2.5, 4.2, 0.7, 3.8, 3.5, 3.1, 3.0, 1.3, 1.1, 2.0, 3.1, 4.1, 4.0, 4.7, 2.4, 3.7, 3.3, 3.3, 4.0, 2.6, 2.6, 5.0, 2.7, 4.7, 2.4, 4.8, 0.9, 2.4, 2.0, 5.1, 1.8, 1.2, 2.8, 1.8, 1.9, 0.7, 4.5, 4.2, 4.2, 2.9, 4.4, 1.9, 4.0, 3.9, 2.5, 2.6, 2.2, 1.9, 3.3, 4.8, 4.2, 3.3, 4.4, 2.8, 3.0, 2.7, 0.6, 1.8, 2.0, 2.8, 3.5, 2.0, 4.0, 2.9, 1.6, 1.3, 4.8, 3.2, 2.9, 2.1, 4.7, 4.0, 4.0, 3.3, 4.7, 4.0, 2.6, 2.3, 5.6, 3.0, 4.2, 4.5, 2.4, 1.8] },
      ]),
  },
  {
    id: 'mvWells',
    label: 'Dose-response in ten wells',
    description: 'Invented dose-response readings for ten wells, five of a parent line and five resistant. Try One dose-response curve per subject, fitted together.',
    build: () =>
      makeMultivarTable('Wells', [
        { title: 'Subject', values: ["Well 1", "Well 1", "Well 1", "Well 1", "Well 1", "Well 1", "Well 1", "Well 1", "Well 1", "Well 2", "Well 2", "Well 2", "Well 2", "Well 2", "Well 2", "Well 2", "Well 2", "Well 2", "Well 3", "Well 3", "Well 3", "Well 3", "Well 3", "Well 3", "Well 3", "Well 3", "Well 3", "Well 4", "Well 4", "Well 4", "Well 4", "Well 4", "Well 4", "Well 4", "Well 4", "Well 4", "Well 5", "Well 5", "Well 5", "Well 5", "Well 5", "Well 5", "Well 5", "Well 5", "Well 5", "Well 6", "Well 6", "Well 6", "Well 6", "Well 6", "Well 6", "Well 6", "Well 6", "Well 6", "Well 7", "Well 7", "Well 7", "Well 7", "Well 7", "Well 7", "Well 7", "Well 7", "Well 7", "Well 8", "Well 8", "Well 8", "Well 8", "Well 8", "Well 8", "Well 8", "Well 8", "Well 8", "Well 9", "Well 9", "Well 9", "Well 9", "Well 9", "Well 9", "Well 9", "Well 9", "Well 9", "Well 10", "Well 10", "Well 10", "Well 10", "Well 10", "Well 10", "Well 10", "Well 10", "Well 10"] },
        { title: 'Dose', values: [1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05, 1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05, 1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05, 1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05, 1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05, 1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05, 1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05, 1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05, 1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05, 1e-09, 3e-09, 1e-08, 3e-08, 1e-07, 3e-07, 1e-06, 3e-06, 1e-05] },
        { title: 'Response', values: [-1.4, 5.8, 6.3, 15.3, 34.9, 56.6, 79.1, 97.5, 104.1, 3.2, 4.8, 10.6, 6.1, 9.0, 26.1, 48.0, 76.2, 98.6, 2.5, -1.3, -0.2, 17.0, 33.7, 60.1, 85.8, 101.5, 100.7, 7.2, 7.6, -0.2, -1.1, 0.7, 25.9, 40.1, 87.0, 88.8, 3.4, -5.7, 5.8, -0.2, 28.9, 58.4, 86.7, 92.4, 107.9, 3.3, 6.0, 0.2, 3.4, 8.8, 24.9, 46.5, 69.4, 83.0, -3.6, 5.1, -5.7, 6.1, 23.6, 53.5, 77.8, 83.2, 89.7, -2.1, 5.5, 2.9, -2.7, 5.5, 14.1, 25.2, 57.4, 74.1, -2.9, -3.6, 6.6, 4.9, 13.4, 48.1, 75.6, 93.5, 89.9, 5.4, -2.0, -9.0, 1.2, 11.7, 15.5, 49.0, 74.2, 94.3] },
        { title: 'Group', values: ["Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Parent", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant", "Resistant"] },
      ]),
  },
  {
    id: 'mvHealthy',
    label: 'Reference sample: 160 healthy adults',
    description: 'An invented laboratory result for 160 healthy adults, with their sex. Try Reference interval.',
    build: () =>
      makeMultivarTable('Healthy adults', [
        { title: 'Value', values: [122.3, 140.0, 112.2, 149.0, 142.8, 155.6, 117.0, 142.0, 124.7, 137.9, 130.8, 131.7, 113.6, 134.3, 117.4, 150.5, 127.3, 151.3, 133.3, 137.1, 114.9, 135.8, 137.8, 149.1, 126.1, 148.3, 125.9, 128.5, 148.0, 146.3, 117.7, 121.7, 138.4, 144.3, 135.2, 160.7, 156.2, 142.3, 141.8, 144.5, 112.7, 156.5, 131.1, 142.8, 131.2, 137.3, 149.7, 174.5, 143.8, 140.2, 112.2, 151.3, 120.3, 141.6, 137.8, 138.8, 128.8, 139.2, 121.6, 151.5, 127.1, 157.9, 126.8, 148.4, 130.9, 127.2, 140.3, 146.3, 148.8, 161.2, 120.6, 149.0, 128.8, 157.2, 127.1, 146.2, 126.6, 144.7, 131.0, 142.4, 134.5, 139.1, 126.6, 131.8, 124.9, 153.8, 121.4, 142.7, 119.9, 147.2, 142.1, 150.5, 129.9, 154.0, 129.0, 152.3, 122.8, 135.4, 160.3, 143.9, 138.5, 141.5, 133.8, 122.4, 119.3, 140.3, 143.4, 148.1, 116.4, 142.2, 134.1, 131.7, 135.0, 171.0, 139.6, 142.4, 121.7, 146.4, 126.6, 171.0, 124.0, 146.0, 124.2, 127.5, 121.2, 142.0, 135.7, 159.4, 108.1, 132.6, 136.9, 132.7, 114.2, 145.3, 128.2, 136.9, 118.4, 142.8, 126.1, 139.8, 132.8, 137.6, 130.1, 147.9, 136.1, 158.4, 126.7, 147.5, 117.1, 146.5, 113.3, 145.7, 116.3, 130.3, 120.9, 144.3, 107.3, 143.8, 134.3, 142.0] },
        { title: 'Group', values: ["Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men", "Women", "Men"] },
      ]),
  },
  {
    id: 'mvRota',
    label: 'Two sets of wards, before and after a new rota',
    description: 'An invented measure for 16 wards over 8 months. Half changed their rota in month 5. Try Difference in differences.',
    build: () =>
      makeMultivarTable('Wards before and after', [
        { title: 'Outcome', values: [41.9, 43.4, 45.2, 40.2, 48.2, 43.9, 44.0, 43.4, 49.5, 51.1, 50.8, 49.8, 55.8, 57.5, 54.0, 56.2, 43.7, 46.7, 44.7, 47.4, 46.6, 47.7, 43.8, 45.6, 50.9, 50.7, 53.4, 53.3, 57.5, 56.6, 62.7, 60.3, 34.8, 35.1, 35.6, 33.3, 37.8, 33.3, 38.0, 36.4, 51.7, 54.5, 55.2, 53.1, 59.7, 59.2, 61.5, 62.4, 41.4, 39.8, 40.3, 37.6, 39.7, 41.2, 43.3, 46.8, 44.2, 45.2, 41.7, 45.3, 49.2, 50.3, 56.4, 56.4, 49.5, 49.8, 46.9, 46.7, 50.6, 49.3, 49.0, 50.9, 42.4, 40.7, 42.8, 40.4, 51.8, 52.8, 47.4, 51.2, 41.3, 41.6, 44.5, 43.5, 40.8, 43.3, 43.4, 42.1, 43.6, 47.0, 44.0, 45.8, 45.8, 47.4, 52.2, 52.2, 45.3, 47.6, 43.2, 47.2, 48.5, 49.6, 49.0, 52.8, 30.9, 35.1, 33.7, 37.9, 42.3, 41.9, 37.8, 40.7, 42.6, 45.0, 45.5, 43.4, 43.2, 48.1, 46.5, 46.9, 52.0, 42.4, 52.2, 51.6, 54.6, 58.3, 55.9, 60.0] },
        { title: 'Group', values: ["Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "Usual rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota", "New rota"] },
        { title: 'Time', values: [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0] },
        { title: 'Unit', values: ["Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16"] },
      ]),
  },
  {
    id: 'mvInterrupt',
    label: 'One service, thirty months, one change',
    description: 'An invented monthly figure for one service. Something changed at month 16. Try Interrupted time series.',
    build: () =>
      makeMultivarTable('Monthly figure', [
        { title: 'Time', values: [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0, 11.0, 12.0, 13.0, 14.0, 15.0, 16.0, 17.0, 18.0, 19.0, 20.0, 21.0, 22.0, 23.0, 24.0, 25.0, 26.0, 27.0, 28.0, 29.0, 30.0] },
        { title: 'Outcome', values: [105.2, 103.8, 101.4, 105.1, 102.9, 104.7, 109.0, 109.2, 108.5, 117.8, 111.3, 114.3, 115.6, 109.1, 127.2, 99.2, 106.9, 99.9, 109.9, 107.9, 114.9, 124.2, 125.6, 128.2, 130.9, 126.1, 131.3, 140.3, 146.3, 146.2] },
      ]),
  },
  {
    id: 'mvDecide',
    label: 'Two risk scores for 300 patients, with what happened',
    description: 'An invented pair of predicted chances for 300 patients and whether the event happened. Try Is the test worth using?',
    build: () =>
      makeMultivarTable('Risk scores', [
        { title: 'Actual', values: ["Yes", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No"] },
        { title: 'Predicted', values: [0.492, 0.478, 0.129, 0.342, 0.091, 0.121, 0.131, 0.141, 0.152, 0.416, 0.119, 0.352, 0.241, 0.015, 0.172, 0.574, 0.216, 0.406, 0.091, 0.331, 0.072, 0.164, 0.098, 0.094, 0.398, 0.316, 0.411, 0.278, 0.375, 0.477, 0.421, 0.116, 0.157, 0.258, 0.231, 0.276, 0.306, 0.102, 0.247, 0.227, 0.227, 0.173, 0.002, 0.259, 0.274, 0.662, 0.078, 0.002, 0.119, 0.023, 0.141, 0.363, 0.188, 0.146, 0.437, 0.234, 0.478, 0.32, 0.661, 0.079, 0.218, 0.184, 0.183, 0.365, 0.163, 0.577, 0.358, 0.226, 0.241, 0.099, 0.011, 0.147, 0.254, 0.279, 0.065, 0.163, 0.594, 0.358, 0.301, 0.097, 0.357, 0.233, 0.324, 0.073, 0.176, 0.062, 0.172, 0.308, 0.117, 0.097, 0.325, 0.242, 0.285, 0.133, 0.179, 0.225, 0.003, 0.021, 0.043, 0.214, 0.303, 0.138, 0.084, 0.469, 0.143, 0.093, 0.394, 0.405, 0.002, 0.537, 0.345, 0.228, 0.187, 0.207, 0.493, 0.473, 0.636, 0.308, 0.221, 0.272, 0.047, 0.553, 0.16, 0.252, 0.274, 0.327, 0.021, 0.245, 0.018, 0.134, 0.002, 0.145, 0.167, 0.152, 0.02, 0.122, 0.1, 0.008, 0.061, 0.124, 0.045, 0.085, 0.221, 0.459, 0.41, 0.337, 0.049, 0.241, 0.239, 0.112, 0.124, 0.25, 0.458, 0.256, 0.202, 0.216, 0.249, 0.177, 0.273, 0.235, 0.224, 0.119, 0.005, 0.005, 0.312, 0.132, 0.199, 0.067, 0.445, 0.097, 0.521, 0.029, 0.002, 0.454, 0.228, 0.298, 0.129, 0.152, 0.228, 0.11, 0.227, 0.405, 0.299, 0.121, 0.133, 0.265, 0.183, 0.077, 0.212, 0.186, 0.31, 0.293, 0.255, 0.234, 0.041, 0.191, 0.27, 0.055, 0.046, 0.24, 0.37, 0.033, 0.057, 0.117, 0.512, 0.47, 0.099, 0.092, 0.002, 0.115, 0.055, 0.179, 0.086, 0.175, 0.158, 0.002, 0.654, 0.201, 0.293, 0.002, 0.081, 0.348, 0.215, 0.002, 0.423, 0.237, 0.293, 0.07, 0.094, 0.183, 0.231, 0.423, 0.366, 0.53, 0.098, 0.128, 0.246, 0.369, 0.455, 0.185, 0.118, 0.047, 0.095, 0.078, 0.205, 0.065, 0.108, 0.123, 0.145, 0.425, 0.075, 0.269, 0.204, 0.156, 0.235, 0.094, 0.681, 0.228, 0.066, 0.135, 0.578, 0.191, 0.26, 0.031, 0.124, 0.109, 0.209, 0.047, 0.446, 0.328, 0.207, 0.449, 0.012, 0.108, 0.161, 0.229, 0.358, 0.2, 0.074, 0.1, 0.002, 0.366, 0.028, 0.209, 0.703, 0.093, 0.255, 0.177, 0.144, 0.002, 0.227, 0.09, 0.221, 0.43, 0.101, 0.213, 0.207, 0.002, 0.393, 0.209] },
        { title: 'Predicted 2', values: [0.217, 0.333, 0.112, 0.217, 0.245, 0.03, 0.158, 0.179, 0.122, 0.218, 0.2, 0.153, 0.11, 0.05, 0.29, 0.259, 0.381, 0.314, 0.138, 0.277, 0.196, 0.177, 0.17, 0.206, 0.183, 0.224, 0.226, 0.223, 0.103, 0.207, 0.253, 0.065, 0.059, 0.175, 0.235, 0.198, 0.266, 0.244, 0.124, 0.128, 0.152, 0.179, 0.152, 0.195, 0.125, 0.135, 0.034, 0.191, 0.2, 0.136, 0.048, 0.145, 0.197, 0.128, 0.277, 0.095, 0.134, 0.035, 0.192, 0.083, 0.117, 0.125, 0.035, 0.171, 0.227, 0.175, 0.089, 0.138, 0.208, 0.169, 0.143, 0.161, 0.224, 0.116, 0.191, 0.176, 0.159, 0.319, 0.173, 0.076, 0.216, 0.134, 0.234, 0.204, 0.16, 0.089, 0.227, 0.258, 0.181, 0.164, 0.073, 0.21, 0.173, 0.148, 0.293, 0.165, 0.118, 0.154, 0.163, 0.292, 0.104, 0.109, 0.137, 0.235, 0.102, 0.025, 0.079, 0.174, 0.234, 0.248, 0.194, 0.128, 0.264, 0.179, 0.181, 0.181, 0.307, 0.116, 0.045, 0.18, 0.116, 0.019, 0.145, 0.187, 0.265, 0.232, 0.2, 0.3, 0.084, 0.082, 0.131, 0.011, 0.141, 0.1, 0.124, 0.136, 0.082, 0.079, 0.336, 0.04, 0.178, 0.167, 0.064, 0.269, 0.187, 0.325, 0.17, 0.123, 0.143, 0.076, 0.136, 0.223, 0.183, 0.121, 0.243, 0.144, 0.328, 0.125, 0.103, 0.26, 0.173, 0.151, 0.134, 0.002, 0.298, 0.156, 0.178, 0.221, 0.123, 0.109, 0.263, 0.15, 0.255, 0.212, 0.239, 0.252, 0.093, 0.064, 0.161, 0.124, 0.154, 0.199, 0.272, 0.239, 0.065, 0.14, 0.322, 0.09, 0.065, 0.171, 0.155, 0.249, 0.227, 0.128, 0.167, 0.203, 0.218, 0.209, 0.147, 0.215, 0.134, 0.131, 0.121, 0.112, 0.165, 0.205, 0.128, 0.174, 0.206, 0.05, 0.055, 0.073, 0.167, 0.186, 0.089, 0.151, 0.164, 0.14, 0.111, 0.068, 0.161, 0.193, 0.169, 0.206, 0.157, 0.191, 0.153, 0.17, 0.102, 0.187, 0.117, 0.163, 0.257, 0.285, 0.105, 0.17, 0.372, 0.194, 0.058, 0.16, 0.084, 0.158, 0.204, 0.185, 0.183, 0.203, 0.101, 0.089, 0.129, 0.194, 0.192, 0.148, 0.122, 0.155, 0.197, 0.18, 0.083, 0.157, 0.19, 0.257, 0.221, 0.019, 0.119, 0.132, 0.233, 0.226, 0.165, 0.117, 0.127, 0.307, 0.194, 0.07, 0.179, 0.207, 0.257, 0.161, 0.105, 0.127, 0.176, 0.108, 0.079, 0.191, 0.019, 0.187, 0.287, 0.078, 0.114, 0.287, 0.095, 0.164, 0.202, 0.103, 0.208, 0.086, 0.178, 0.173, 0.191, 0.143, 0.181, 0.101] },
      ]),
  },
  {
    id: 'mvPaths',
    label: 'Dose, uptake, signal and growth in 180 samples',
    description: 'An invented chain: dose feeds uptake, uptake feeds a signal, and both feed growth. Try Path model.',
    build: () =>
      makeMultivarTable('Dose to growth', [
        { title: 'Dose', values: [11.7, 19.2, 27.3, 58.3, 13.9, 52.2, 14.0, 23.6, 42.3, 38.9, 57.5, 27.6, 56.7, 56.0, 44.4, 6.1, 48.9, 54.5, 33.8, 15.8, 14.9, 51.5, 9.8, 35.0, 16.2, 21.6, 58.7, 20.2, 42.6, 47.2, 20.9, 13.1, 47.5, 29.9, 20.8, 16.6, 59.1, 40.5, 33.8, 11.3, 55.2, 23.3, 48.5, 54.8, 16.3, 58.8, 54.2, 36.1, 44.8, 20.3, 44.8, 28.7, 22.9, 43.3, 26.1, 43.7, 51.8, 19.9, 16.4, 22.6, 28.3, 45.1, 29.1, 43.1, 59.7, 17.9, 46.7, 31.2, 28.0, 38.1, 11.5, 22.3, 20.1, 38.6, 17.4, 7.6, 7.2, 47.6, 42.6, 51.7, 42.2, 7.9, 43.6, 35.1, 57.9, 17.6, 9.3, 50.8, 28.2, 30.8, 44.4, 15.1, 29.8, 49.1, 37.7, 54.7, 52.6, 20.0, 48.8, 40.0, 11.7, 19.5, 46.5, 51.5, 13.5, 43.7, 22.9, 15.1, 10.4, 10.4, 30.5, 11.4, 38.3, 50.4, 28.2, 39.1, 51.0, 50.3, 22.2, 36.1, 31.1, 11.6, 16.0, 9.6, 17.2, 57.7, 54.9, 50.3, 51.6, 55.6, 15.3, 36.9, 25.7, 15.6, 12.5, 52.8, 40.1, 44.0, 54.0, 15.4, 59.6, 32.0, 23.9, 56.6, 19.3, 52.3, 13.9, 38.0, 39.1, 23.3, 38.6, 56.7, 25.5, 11.6, 30.2, 10.6, 41.2, 45.7, 6.9, 50.7, 42.7, 29.5, 5.3, 14.8, 30.0, 49.7, 7.5, 43.3, 5.9, 34.3, 20.6, 47.9, 13.5, 51.8, 46.7, 58.7, 35.1, 17.1, 45.9, 34.5] },
        { title: 'Uptake', values: [10.9, 18.0, 23.3, 34.4, 14.0, 30.5, 15.7, 16.6, 16.7, 21.7, 17.8, 14.1, 33.3, 28.3, 23.3, 6.6, 21.7, 24.3, 14.2, 4.4, 17.3, 32.6, 8.8, 23.3, 8.7, 16.9, 23.0, 18.7, 23.1, 19.4, 17.5, 19.1, 24.6, 18.2, 15.3, 14.3, 33.6, 27.3, 11.3, 16.7, 26.4, 22.8, 26.8, 31.0, 11.6, 23.2, 27.9, 24.4, 26.6, 18.2, 24.5, 20.9, 12.6, 22.5, 10.8, 23.0, 24.8, 15.1, 17.8, 16.1, 6.2, 29.2, 18.7, 26.1, 25.7, 17.5, 30.4, 12.4, 22.7, 17.5, 8.9, 15.7, 23.3, 14.2, 11.5, 10.8, 13.1, 24.1, 24.6, 21.9, 25.8, 14.9, 18.8, 17.1, 29.8, 15.4, 13.3, 20.8, 16.2, 16.7, 28.9, 12.8, 16.3, 21.5, 21.1, 31.9, 20.1, 15.4, 27.1, 30.0, 14.8, 20.2, 24.4, 20.4, 6.9, 20.3, 16.5, 12.1, 9.7, 18.9, 9.0, 7.7, 31.0, 26.8, 15.1, 17.1, 29.0, 28.4, 19.0, 15.3, 19.4, 11.1, 15.3, 4.8, 16.4, 34.3, 21.6, 29.1, 32.8, 31.0, 13.1, 21.4, 14.8, 14.3, 8.1, 26.7, 18.6, 17.5, 32.9, 5.9, 36.1, 10.4, 20.1, 28.6, 8.2, 24.2, 8.7, 17.4, 25.2, 11.4, 13.7, 32.3, 18.5, 12.1, 17.4, 14.5, 23.9, 23.5, 8.0, 30.1, 28.8, 20.2, 22.0, 14.1, 19.3, 31.6, 11.8, 24.2, 8.6, 22.0, 8.4, 21.8, 8.3, 17.3, 28.8, 27.2, 16.7, 15.5, 19.0, 23.7] },
        { title: 'Signal', values: [15.1, 10.3, 21.3, 25.8, 15.9, 23.5, 10.6, 9.5, 12.5, 16.4, 20.8, 15.5, 25.4, 26.7, 13.4, 4.9, 15.2, 20.5, 9.0, 6.5, 18.2, 26.8, 14.5, 16.6, 7.1, 15.2, 17.3, 14.8, 18.4, 19.2, 19.0, 18.9, 22.8, 15.0, 15.6, 11.6, 22.1, 15.9, 11.1, 15.0, 23.4, 17.3, 22.8, 21.7, 16.7, 20.7, 21.0, 21.0, 20.2, 15.9, 24.2, 14.3, 11.7, 18.1, 12.2, 24.7, 23.2, 17.5, 6.7, 15.7, 11.1, 23.6, 16.0, 18.4, 23.7, 13.9, 22.6, 11.5, 17.0, 17.7, 12.6, 13.9, 17.5, 14.0, 14.4, 9.3, 10.8, 20.2, 18.4, 20.1, 25.1, 12.5, 21.6, 18.5, 23.8, 15.6, 16.3, 16.1, 16.9, 19.0, 19.5, 16.3, 17.0, 16.4, 19.1, 19.7, 14.8, 9.2, 22.1, 20.7, 10.5, 14.2, 19.6, 17.4, 7.8, 18.2, 11.5, 10.1, 13.8, 15.5, 6.1, 14.2, 19.5, 26.2, 14.5, 18.9, 16.9, 19.6, 13.5, 13.1, 13.9, 9.1, 12.8, 6.1, 13.3, 26.1, 13.8, 21.4, 21.0, 23.1, 14.0, 13.4, 12.6, 15.4, 12.8, 19.7, 19.3, 17.3, 24.3, 7.4, 26.8, 14.3, 14.0, 23.8, 6.8, 16.5, 11.7, 15.2, 17.1, 13.0, 16.4, 24.2, 19.8, 9.3, 13.3, 15.1, 16.1, 21.4, 4.3, 19.6, 20.9, 15.2, 19.9, 9.7, 16.0, 23.7, 10.6, 22.7, 7.7, 16.1, 7.5, 21.3, 10.6, 17.8, 22.3, 18.6, 16.8, 14.3, 21.5, 19.7] },
        { title: 'Growth', values: [15.6, 17.3, 27.3, 25.3, 15.2, 27.0, 20.9, 17.9, 16.7, 27.1, 21.2, 21.2, 31.4, 27.3, 22.9, 16.9, 18.6, 26.2, 20.5, 16.8, 19.0, 28.9, 15.4, 20.4, 12.6, 20.9, 23.7, 22.4, 16.9, 20.2, 21.4, 24.9, 22.9, 15.7, 17.7, 17.3, 29.1, 25.7, 19.4, 18.6, 30.9, 19.8, 25.3, 27.6, 17.2, 23.8, 26.8, 21.4, 23.8, 19.5, 30.6, 22.5, 15.9, 24.6, 14.9, 25.9, 21.1, 21.6, 16.5, 16.3, 17.3, 28.0, 21.5, 24.1, 22.7, 21.1, 20.7, 16.6, 26.6, 17.9, 12.2, 16.7, 22.5, 19.2, 20.3, 15.8, 14.1, 26.2, 21.8, 25.2, 28.9, 18.8, 26.2, 18.3, 25.7, 19.6, 15.6, 25.4, 23.3, 22.3, 26.1, 18.4, 17.8, 20.8, 21.9, 26.5, 21.4, 18.1, 22.0, 23.2, 17.6, 22.3, 19.8, 23.3, 16.6, 22.2, 18.7, 15.7, 16.9, 18.7, 11.9, 20.1, 25.6, 25.3, 22.6, 21.0, 25.8, 20.8, 18.1, 22.0, 23.8, 20.6, 21.8, 18.0, 17.1, 25.1, 16.0, 25.9, 25.8, 30.6, 17.6, 24.9, 14.7, 23.2, 16.4, 28.1, 24.6, 19.4, 29.8, 13.1, 31.5, 20.0, 21.2, 26.2, 14.5, 23.4, 10.5, 23.1, 22.8, 18.4, 17.9, 28.3, 20.5, 20.3, 16.2, 21.7, 20.5, 25.1, 13.1, 22.9, 19.9, 22.6, 17.1, 15.9, 24.1, 30.2, 17.2, 20.6, 14.5, 21.8, 13.4, 27.2, 16.5, 22.8, 25.4, 21.4, 18.4, 16.4, 26.2, 23.2] },
      ]),
  },
  {
    id: 'mvCommunity',
    label: 'Gut community of 14 mice, before and after',
    description: 'An invented count of eight kinds of bacteria in 14 samples, before and after a treatment. Try Communities and diversity.',
    build: () =>
      makeMultivarTable('Gut community', [
        { title: 'Sample', values: ["Mouse 1", "Mouse 2", "Mouse 3", "Mouse 4", "Mouse 5", "Mouse 6", "Mouse 7", "Mouse 8", "Mouse 9", "Mouse 10", "Mouse 11", "Mouse 12", "Mouse 13", "Mouse 14"] },
        { title: 'Site', values: ["After", "Before", "After", "Before", "After", "Before", "After", "Before", "After", "Before", "After", "Before", "After", "Before"] },
        { title: "Bacteroides", values: [244, 397, 147, 301, 218, 486, 162, 360, 176, 473, 205, 479, 169, 318] },
        { title: "Prevotella", values: [118, 211, 122, 265, 203, 351, 120, 240, 171, 180, 71, 178, 114, 226] },
        { title: "Faecalibacterium", values: [515, 176, 291, 162, 270, 241, 362, 124, 305, 154, 322, 148, 433, 185] },
        { title: "Lactobacillus", values: [48, 85, 71, 92, 57, 81, 78, 65, 56, 97, 42, 88, 78, 77] },
        { title: "Streptococcus", values: [69, 99, 48, 57, 49, 79, 48, 53, 31, 72, 39, 52, 51, 40] },
        { title: "Akkermansia", values: [172, 63, 143, 39, 119, 52, 198, 58, 180, 38, 107, 42, 165, 31] },
        { title: "Roseburia", values: [114, 38, 129, 38, 117, 78, 81, 43, 84, 35, 81, 49, 152, 19] },
        { title: "Bifidobacterium", values: [75, 17, 45, 16, 35, 25, 63, 24, 28, 11, 59, 15, 50, 13] },
      ]),
  },
  {
    id: 'mvCells',
    label: '225 cells measured two ways',
    description: 'An invented size and brightness for 225 cells, with no label saying which kind each is. Try Hidden subgroups in numbers.',
    build: () =>
      makeMultivarTable('Cells measured', [
        { title: 'Size', values: [16.6, 21.5, 14.0, 11.6, 12.5, 20.9, 11.2, 11.3, 21.3, 16.7, 22.1, 22.6, 22.0, 11.5, 13.7, 13.7, 19.1, 13.0, 16.4, 11.3, 12.4, 13.8, 15.2, 16.1, 12.0, 13.8, 10.4, 26.7, 12.1, 11.7, 23.8, 9.2, 12.7, 19.7, 28.9, 14.4, 11.3, 25.9, 11.7, 17.2, 15.9, 24.0, 13.7, 23.6, 13.9, 12.0, 10.8, 14.9, 26.9, 13.7, 10.9, 28.3, 19.6, 17.2, 22.6, 11.1, 26.2, 14.4, 14.1, 11.2, 24.4, 9.3, 19.7, 20.7, 21.6, 26.6, 12.7, 21.1, 24.0, 13.8, 12.0, 13.3, 25.1, 10.1, 15.7, 22.4, 13.6, 13.1, 22.5, 12.7, 9.4, 18.5, 13.4, 12.9, 18.0, 11.7, 26.5, 18.8, 22.2, 13.0, 22.3, 13.0, 22.6, 12.4, 12.5, 25.1, 12.5, 12.1, 13.4, 12.9, 9.5, 20.3, 26.8, 12.8, 16.6, 12.8, 12.9, 19.5, 15.8, 21.5, 13.0, 13.8, 10.0, 13.5, 15.5, 11.6, 17.9, 12.0, 21.8, 19.1, 24.1, 11.4, 11.4, 9.7, 18.7, 21.5, 8.5, 12.2, 16.1, 8.2, 10.3, 25.5, 19.5, 9.3, 12.6, 12.1, 27.8, 9.0, 10.2, 22.8, 10.9, 23.2, 11.8, 12.1, 20.7, 10.3, 20.9, 21.0, 14.4, 13.9, 13.5, 11.6, 21.2, 16.0, 10.3, 27.7, 21.8, 13.9, 25.8, 19.2, 15.9, 14.2, 11.1, 11.7, 23.7, 28.1, 10.0, 12.6, 26.3, 25.4, 24.8, 11.9, 8.7, 20.1, 21.5, 11.1, 14.2, 21.9, 21.7, 26.5, 13.7, 18.1, 12.6, 18.4, 13.1, 18.6, 19.4, 22.1, 11.0, 13.8, 14.7, 23.6, 10.6, 11.7, 13.2, 21.0, 19.2, 20.8, 25.3, 19.6, 22.9, 26.8, 22.9, 21.5, 11.3, 13.8, 12.6, 17.1, 13.1, 22.8, 14.0, 14.8, 11.8, 9.8, 11.1, 25.7, 10.6, 14.0, 13.1, 11.0, 13.4, 14.4, 23.1, 9.8, 24.2] },
        { title: 'Brightness', values: [331.0, 695.0, 369.0, 407.0, 227.0, 771.0, 410.0, 423.0, 620.0, 700.0, 692.0, 753.0, 843.0, 416.0, 363.0, 378.0, 697.0, 329.0, 814.0, 406.0, 433.0, 411.0, 348.0, 412.0, 385.0, 402.0, 413.0, 780.0, 442.0, 347.0, 880.0, 348.0, 307.0, 723.0, 749.0, 416.0, 385.0, 837.0, 381.0, 801.0, 374.0, 676.0, 418.0, 716.0, 426.0, 358.0, 398.0, 386.0, 833.0, 338.0, 405.0, 715.0, 576.0, 349.0, 674.0, 506.0, 614.0, 389.0, 408.0, 433.0, 830.0, 469.0, 761.0, 757.0, 725.0, 802.0, 347.0, 669.0, 802.0, 371.0, 424.0, 347.0, 598.0, 451.0, 381.0, 840.0, 445.0, 411.0, 766.0, 392.0, 414.0, 638.0, 390.0, 440.0, 886.0, 454.0, 719.0, 676.0, 481.0, 418.0, 720.0, 458.0, 607.0, 384.0, 350.0, 754.0, 341.0, 427.0, 398.0, 455.0, 354.0, 784.0, 660.0, 374.0, 674.0, 349.0, 435.0, 827.0, 929.0, 835.0, 380.0, 428.0, 394.0, 352.0, 329.0, 377.0, 780.0, 350.0, 761.0, 624.0, 631.0, 452.0, 424.0, 238.0, 712.0, 823.0, 439.0, 227.0, 313.0, 372.0, 328.0, 677.0, 669.0, 369.0, 396.0, 458.0, 579.0, 400.0, 418.0, 746.0, 484.0, 1057.0, 441.0, 390.0, 713.0, 369.0, 663.0, 683.0, 418.0, 423.0, 397.0, 298.0, 805.0, 467.0, 436.0, 779.0, 834.0, 384.0, 809.0, 846.0, 296.0, 365.0, 325.0, 302.0, 820.0, 745.0, 405.0, 391.0, 799.0, 680.0, 852.0, 456.0, 383.0, 782.0, 853.0, 340.0, 470.0, 628.0, 700.0, 670.0, 374.0, 775.0, 433.0, 724.0, 421.0, 698.0, 744.0, 770.0, 322.0, 379.0, 412.0, 628.0, 283.0, 321.0, 381.0, 661.0, 379.0, 472.0, 698.0, 670.0, 740.0, 865.0, 570.0, 810.0, 320.0, 428.0, 355.0, 641.0, 326.0, 659.0, 278.0, 396.0, 372.0, 293.0, 389.0, 649.0, 439.0, 334.0, 488.0, 415.0, 402.0, 367.0, 822.0, 302.0, 521.0] },
      ]),
  },
  {
    id: 'mvAnswers',
    label: '260 people, six yes/no questions',
    description: 'Invented answers from 260 people. Try Hidden subgroups in answers.',
    build: () =>
      makeMultivarTable('Survey answers', [
        { title: "Question 1", values: ["No", "No", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "Yes"] },
        { title: "Question 2", values: ["No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes"] },
        { title: "Question 3", values: ["Yes", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "No", "No"] },
        { title: "Question 4", values: ["Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No"] },
        { title: "Question 5", values: ["No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "No"] },
        { title: "Question 6", values: ["Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes"] },
      ]),
  },
  {
    id: 'mvSpectra',
    label: '48 samples, a 30-point spectrum each',
    description: 'An invented absorbance spectrum for 48 samples with the amount measured separately. Try Many correlated predictors.',
    build: () =>
      makeMultivarTable('Spectra and yield', [
        { title: "400 nm", values: [2.0324, 1.5615, 1.9819, 2.2704, 1.8928, 1.9954, 2.2411, 1.8013, 2.1425, 2.2541, 2.0552, 2.2195, 1.8767, 1.8512, 2.1265, 1.7513, 2.1953, 2.0037, 1.7499, 2.1908, 2.1545, 1.8941, 1.8958, 2.0915, 1.7356, 1.8289, 2.2239, 2.0148, 2.2813, 2.0543, 2.2579, 1.8681, 2.1325, 2.1779, 2.2728, 2.4003, 1.8935, 2.0097, 2.3663, 2.2726, 2.23, 1.8457, 2.494, 2.0619, 2.1478, 1.7471, 1.9796, 1.6967] },
        { title: "410 nm", values: [2.3108, 1.2227, 1.8884, 2.3503, 1.68, 2.0495, 2.3657, 1.6844, 2.2233, 2.3993, 2.1664, 2.429, 1.8583, 1.817, 2.1902, 1.639, 2.1993, 1.9494, 1.581, 2.2965, 2.2039, 1.9913, 1.8814, 2.1122, 1.5832, 1.6066, 2.3117, 2.1287, 2.3798, 2.1151, 2.5459, 1.653, 2.4088, 2.295, 2.3749, 2.4433, 1.905, 2.0348, 2.6811, 2.3152, 2.37, 1.7337, 2.5349, 2.208, 2.2347, 1.5819, 2.1825, 1.3812] },
        { title: "420 nm", values: [2.4511, 0.7317, 1.9234, 2.6834, 1.4106, 1.9629, 2.6464, 1.4822, 2.3777, 2.782, 2.1283, 2.6502, 2.0437, 1.8913, 2.1561, 1.4157, 2.5576, 2.0914, 1.4666, 2.544, 2.1526, 1.8585, 1.7209, 2.1658, 1.3525, 1.5338, 2.6158, 2.0925, 2.5473, 2.0496, 2.7637, 1.5587, 2.4981, 2.4658, 2.6015, 2.6491, 1.8386, 2.1115, 2.8513, 2.5407, 2.5404, 1.51, 2.8268, 2.1918, 2.4275, 1.3201, 2.2225, 1.1033] },
        { title: "430 nm", values: [2.6245, 0.1992, 1.722, 2.8073, 1.2358, 2.1326, 2.9378, 1.3393, 2.5068, 3.1603, 2.2875, 2.9807, 1.9172, 1.6847, 2.3224, 1.1606, 2.7186, 2.0515, 1.2316, 2.7563, 2.4172, 1.7786, 1.5638, 2.2081, 0.9654, 1.2106, 2.7323, 2.2904, 2.752, 2.1011, 3.0368, 1.3723, 2.7837, 2.6542, 2.7348, 3.0319, 1.8283, 2.1266, 3.3165, 2.9715, 2.7186, 1.2096, 3.312, 2.382, 2.6464, 1.0818, 2.299, 0.718] },
        { title: "440 nm", values: [2.6895, -0.4747, 1.7875, 3.2122, 0.9589, 2.1487, 3.1459, 1.0996, 2.6711, 3.5707, 2.3766, 3.3113, 1.8992, 1.7234, 2.4139, 0.7797, 2.8924, 2.0211, 1.1085, 3.0306, 2.5907, 1.7394, 1.476, 2.2699, 0.7767, 0.9714, 3.0725, 2.3089, 3.0908, 2.2573, 3.4204, 1.2613, 3.0841, 2.9456, 3.0478, 3.4281, 1.8075, 2.0826, 3.7542, 3.1254, 3.0124, 0.9224, 3.7355, 2.5278, 2.9908, 0.7316, 2.3652, 0.2978] },
        { title: "450 nm", values: [2.84, -1.1081, 1.6917, 3.5424, 0.7456, 2.0208, 3.5317, 0.8019, 2.8936, 3.8899, 2.4144, 3.6991, 1.8623, 1.6139, 2.5095, 0.4644, 3.0824, 2.0303, 0.5927, 3.251, 2.7558, 1.6634, 1.363, 2.2964, 0.41, 0.7585, 3.3483, 2.4461, 3.294, 2.2856, 3.8601, 0.9206, 3.3882, 3.1333, 3.3685, 3.799, 1.783, 2.0387, 4.2772, 3.4902, 3.1537, 0.7318, 4.0298, 2.6898, 3.0648, 0.3634, 2.4878, -0.2751] },
        { title: "460 nm", values: [3.0661, -1.6339, 1.7481, 3.7493, 0.4413, 2.1043, 3.8468, 0.6091, 2.997, 4.3156, 2.5908, 4.0176, 1.8481, 1.4967, 2.5219, 0.2613, 3.379, 2.0583, 0.3575, 3.3958, 2.8729, 1.6862, 1.2291, 2.4765, 0.0652, 0.5114, 3.4987, 2.3535, 3.6211, 2.2687, 4.0672, 0.8178, 3.5904, 3.2956, 3.5441, 4.0439, 1.7394, 2.1337, 4.576, 3.6775, 3.4236, 0.5606, 4.5727, 2.8325, 3.2943, 0.1463, 2.558, -0.6528] },
        { title: "470 nm", values: [3.1562, -1.9738, 1.624, 3.8919, 0.3612, 2.1711, 4.0577, 0.4254, 3.0538, 4.5341, 2.4849, 4.1403, 1.9036, 1.3744, 2.682, 0.1194, 3.5519, 2.098, 0.2487, 3.4755, 2.9662, 1.5891, 1.1097, 2.5167, 0.0177, 0.4454, 3.804, 2.4813, 3.7663, 2.2706, 4.4076, 0.6594, 3.755, 3.3774, 3.6688, 4.3516, 1.7527, 2.2981, 4.9982, 3.9574, 3.6366, 0.3142, 4.7845, 2.8761, 3.5172, -0.2087, 2.7207, -1.0479] },
        { title: "480 nm", values: [3.2443, -2.2529, 1.5566, 3.9636, 0.2481, 2.0581, 4.1631, 0.356, 3.171, 4.687, 2.73, 4.2666, 1.7695, 1.4891, 2.6052, -0.0098, 3.6234, 1.996, 0.1587, 3.5571, 2.8818, 1.5669, 1.108, 2.5147, -0.2459, 0.4115, 3.8123, 2.5355, 3.7513, 2.2574, 4.3289, 0.6279, 3.8099, 3.3689, 3.7685, 4.3861, 1.7298, 2.179, 5.0511, 4.0475, 3.6132, 0.1947, 4.9332, 2.9045, 3.4559, -0.2103, 2.6824, -1.0642] },
        { title: "490 nm", values: [3.0449, -2.0429, 1.6114, 3.9481, 0.2965, 2.0857, 4.0322, 0.4385, 3.0984, 4.577, 2.6977, 4.1353, 1.8423, 1.4192, 2.5271, 0.0703, 3.6078, 2.017, 0.1708, 3.4326, 2.9264, 1.637, 1.1502, 2.5228, -0.1181, 0.427, 3.7947, 2.4593, 3.7264, 2.2883, 4.3503, 0.6258, 3.8492, 3.3819, 3.7256, 4.3963, 1.7358, 2.2629, 4.9307, 3.9, 3.4694, 0.3055, 4.8141, 2.7634, 3.4068, -0.0977, 2.6147, -0.9711] },
        { title: "500 nm", values: [3.063, -1.5991, 1.6083, 3.8244, 0.5537, 2.1232, 3.7908, 0.5744, 2.9053, 4.2567, 2.5893, 3.9705, 1.8011, 1.4422, 2.6001, 0.2709, 3.5516, 2.0251, 0.3628, 3.3582, 2.896, 1.7503, 1.2503, 2.4804, 0.1168, 0.6106, 3.5829, 2.5407, 3.5508, 2.3518, 4.053, 1.0217, 3.5861, 3.1671, 3.3688, 4.0602, 1.69, 2.26, 4.5791, 3.885, 3.331, 0.3922, 4.6186, 2.7195, 3.2135, 0.0456, 2.5512, -0.625] },
        { title: "510 nm", values: [2.9693, -1.1339, 1.7407, 3.4141, 0.7677, 2.1178, 3.417, 0.8235, 2.8084, 3.7954, 2.5085, 3.5307, 1.7687, 1.4006, 2.359, 0.5391, 3.4243, 1.9846, 0.6955, 3.1399, 2.8952, 1.8404, 1.4293, 2.3391, 0.4951, 0.9129, 3.3445, 2.4067, 3.248, 2.2447, 3.7189, 1.024, 3.4591, 2.907, 3.1799, 3.7996, 1.7526, 2.2429, 4.2162, 3.5762, 3.0435, 0.5767, 4.1511, 2.5549, 3.0136, 0.4341, 2.5587, -0.2737] },
        { title: "520 nm", values: [2.7723, -0.4897, 1.7813, 2.9683, 0.9515, 2.0568, 3.0195, 1.0943, 2.5961, 3.3791, 2.4851, 3.1013, 1.7458, 1.3142, 2.1725, 0.9048, 3.1252, 2.0002, 0.9099, 2.9294, 2.689, 2.0217, 1.6118, 2.2945, 0.8367, 1.1869, 3.1312, 2.3177, 2.9534, 2.2975, 3.2407, 1.3898, 3.2662, 2.5301, 2.7767, 3.223, 1.8321, 2.2375, 3.8124, 3.4435, 2.6571, 0.9348, 3.6481, 2.4621, 2.7486, 0.7753, 2.4295, 0.3732] },
        { title: "530 nm", values: [2.6635, 0.2769, 1.9374, 2.6639, 1.3504, 2.0258, 2.5555, 1.4555, 2.487, 2.8507, 2.4587, 2.6368, 1.7607, 1.3664, 2.0387, 1.2136, 3.3212, 1.9079, 1.2124, 2.6101, 2.7149, 2.3395, 1.712, 2.2401, 1.2629, 1.5873, 2.76, 2.2828, 2.6696, 2.2084, 2.8771, 1.8111, 3.1514, 2.1853, 2.2653, 2.8773, 1.7577, 2.3323, 3.2715, 3.0715, 2.3426, 1.1376, 3.2594, 2.2244, 2.3871, 1.1181, 2.4067, 0.9046] },
        { title: "540 nm", values: [2.7502, 0.7721, 2.0441, 2.245, 1.6191, 2.0472, 2.1489, 1.5559, 2.2931, 2.3529, 2.6364, 2.2518, 1.6933, 1.2693, 1.5805, 1.5547, 3.338, 1.9064, 1.4042, 2.4586, 2.7159, 2.6906, 1.8358, 2.2181, 1.7644, 1.854, 2.5242, 2.2711, 2.2044, 2.117, 2.3035, 2.084, 3.0673, 1.787, 1.849, 2.5517, 1.8451, 2.4131, 2.7556, 2.9837, 1.9912, 1.4464, 2.7518, 1.9826, 2.2007, 1.5718, 2.3054, 1.4486] },
        { title: "550 nm", values: [2.6747, 1.3562, 2.0257, 2.0818, 1.8773, 2.0041, 1.592, 1.8415, 2.0752, 1.9113, 2.5602, 1.8668, 1.7122, 0.9994, 1.3579, 1.8789, 3.4004, 1.7468, 1.6931, 2.2503, 2.7908, 2.9705, 2.0728, 2.0658, 2.0749, 1.974, 2.2742, 2.2, 2.0207, 2.2251, 1.8684, 2.461, 3.0913, 1.3678, 1.4558, 2.1604, 1.8856, 2.6263, 2.3846, 2.9681, 1.5345, 1.3809, 2.4043, 1.6871, 1.7707, 1.8057, 2.3088, 1.8391] },
        { title: "560 nm", values: [2.6351, 1.6446, 2.246, 1.7654, 2.1184, 2.0591, 1.3022, 2.0834, 2.0148, 1.5549, 2.7511, 1.4673, 1.6719, 0.8557, 1.0129, 2.0169, 3.6694, 1.643, 1.6627, 2.0469, 2.8377, 3.3738, 2.1523, 2.0462, 2.4674, 2.294, 2.1609, 2.1951, 1.7863, 2.1885, 1.5275, 2.7443, 3.1157, 0.9521, 0.9051, 1.8401, 1.8866, 2.7165, 2.0833, 2.958, 1.2642, 1.5935, 2.2535, 1.4435, 1.5597, 2.0851, 2.1447, 2.2079] },
        { title: "570 nm", values: [2.8556, 1.8426, 2.1059, 1.5311, 2.1356, 1.9843, 1.0506, 2.154, 2.0591, 1.1166, 2.793, 1.2036, 1.5205, 0.6271, 0.8141, 2.2514, 4.0065, 1.6088, 1.7885, 1.953, 2.9972, 3.8304, 2.3771, 1.9735, 2.7749, 2.4761, 2.0306, 2.1859, 1.5791, 2.2014, 1.1569, 3.1243, 3.2741, 0.5476, 0.6009, 1.561, 1.9112, 3.0013, 2.0041, 3.0297, 0.7857, 1.6763, 2.0046, 1.1968, 1.329, 2.3136, 2.295, 2.5159] },
        { title: "580 nm", values: [2.8386, 1.9851, 2.2479, 1.2109, 2.3639, 1.9699, 0.6429, 2.2884, 1.946, 0.8174, 3.0091, 0.8255, 1.3797, 0.3126, 0.6705, 2.3944, 4.202, 1.4277, 1.7631, 1.8565, 3.0746, 4.2367, 2.4252, 1.9514, 2.9252, 2.622, 1.9643, 2.243, 1.3598, 2.2632, 0.8636, 3.3914, 3.5115, 0.2718, 0.275, 1.3904, 1.9058, 3.0873, 1.7532, 3.0967, 0.593, 1.6644, 1.9816, 1.0347, 1.1549, 2.4568, 2.2561, 2.7788] },
        { title: "590 nm", values: [2.8987, 2.0775, 2.4081, 1.0986, 2.3956, 1.9424, 0.3767, 2.3753, 1.9204, 0.687, 3.1526, 0.7663, 1.265, 0.1821, 0.406, 2.4984, 4.6299, 1.4534, 1.7595, 1.8128, 3.1268, 4.5615, 2.5143, 2.0335, 3.0678, 2.8722, 1.9842, 2.2362, 1.2581, 2.2185, 0.7226, 3.6053, 3.7199, -0.0021, -0.0243, 1.2693, 1.9858, 3.1778, 1.6699, 3.1505, 0.4246, 1.6786, 1.8933, 0.8195, 0.9431, 2.5698, 2.3617, 2.8451] },
        { title: "600 nm", values: [2.9643, 2.1232, 2.4415, 1.0335, 2.5091, 2.075, 0.2744, 2.4153, 1.8792, 0.571, 3.1895, 0.6374, 1.2323, 0.0391, 0.286, 2.5265, 4.6959, 1.4832, 1.755, 1.7633, 3.1895, 4.6897, 2.4156, 1.8423, 3.2014, 2.9007, 1.8683, 2.2431, 1.1896, 2.4178, 0.6148, 3.6839, 3.7242, -0.2627, -0.1963, 1.0606, 1.8764, 3.1686, 1.6557, 3.2547, 0.2848, 1.7406, 1.8394, 0.7736, 0.883, 2.6575, 2.3832, 3.0813] },
        { title: "610 nm", values: [2.9945, 2.1359, 2.5135, 1.052, 2.4396, 1.9593, 0.2444, 2.4472, 1.89, 0.4978, 3.2954, 0.4878, 1.3111, 0.0134, 0.1655, 2.587, 4.7782, 1.5033, 1.75, 1.7268, 3.3173, 4.851, 2.5371, 2.0076, 3.2925, 2.872, 1.8845, 2.31, 1.2616, 2.2368, 0.5197, 3.7357, 3.7349, -0.3055, -0.3558, 1.1359, 1.8137, 3.2729, 1.5243, 3.2557, 0.2589, 1.6052, 1.8711, 0.7306, 0.8816, 2.6764, 2.3697, 3.0447] },
        { title: "620 nm", values: [3.0282, 2.0907, 2.3914, 1.0712, 2.4891, 1.9167, 0.3424, 2.3926, 1.9439, 0.4387, 3.2041, 0.6927, 1.3207, 0.0391, 0.2018, 2.6014, 4.6564, 1.38, 1.7896, 1.747, 3.1902, 4.6583, 2.5658, 1.9226, 3.2968, 2.989, 1.8623, 2.2286, 1.15, 2.2539, 0.6266, 3.6993, 3.7577, -0.2515, -0.2719, 1.1543, 1.8308, 3.2111, 1.6148, 3.1697, 0.242, 1.6262, 1.8592, 0.791, 0.9595, 2.7448, 2.3334, 2.9518] },
        { title: "630 nm", values: [2.9237, 2.1287, 2.3699, 1.1178, 2.5247, 2.0125, 0.3112, 2.3779, 1.9117, 0.6181, 3.1513, 0.7442, 1.4019, 0.1654, 0.3259, 2.582, 4.5197, 1.4771, 1.802, 1.818, 3.2494, 4.5266, 2.424, 1.9373, 3.1684, 2.9228, 2.0108, 2.1723, 1.2842, 2.2414, 0.6809, 3.4641, 3.597, -0.0869, -0.0574, 1.1399, 1.8522, 3.1614, 1.6941, 3.1411, 0.3502, 1.6495, 1.851, 1.0742, 1.0187, 2.6359, 2.3107, 2.9882] },
        { title: "640 nm", values: [2.8299, 2.1549, 2.3739, 1.2987, 2.3921, 1.957, 0.5843, 2.3007, 1.8865, 0.7592, 2.9798, 0.8998, 1.3652, 0.387, 0.665, 2.3735, 4.297, 1.5674, 1.7955, 1.7668, 3.074, 4.2367, 2.4296, 1.9657, 2.9572, 2.736, 1.8994, 2.1866, 1.3881, 2.3086, 0.9123, 3.3863, 3.3236, 0.1524, 0.3278, 1.3103, 1.9217, 2.9843, 1.7623, 3.0335, 0.4597, 1.7984, 1.8801, 1.0974, 1.1044, 2.6399, 2.2776, 2.9555] },
        { title: "650 nm", values: [2.6593, 2.0609, 2.2468, 1.3101, 2.3712, 2.0201, 0.8867, 2.2774, 1.9222, 0.9819, 2.7754, 1.1057, 1.5055, 0.6291, 0.7974, 2.4113, 3.9232, 1.5267, 1.8346, 1.7984, 2.8801, 3.9856, 2.4244, 1.9762, 2.8682, 2.6584, 1.8986, 2.138, 1.4385, 2.199, 1.0684, 3.2623, 3.2436, 0.4249, 0.4935, 1.3456, 1.9753, 2.8237, 1.7667, 2.8628, 0.7651, 1.7646, 1.8993, 1.1283, 1.2427, 2.4584, 2.2343, 2.6889] },
        { title: "660 nm", values: [2.5789, 2.0327, 2.2499, 1.5543, 2.1297, 1.9846, 1.0809, 2.1959, 2.0111, 1.1931, 2.6508, 1.2107, 1.6697, 0.9995, 1.0725, 2.2929, 3.4743, 1.7384, 1.9228, 1.8676, 2.6716, 3.5484, 2.322, 2.0098, 2.7696, 2.4746, 1.9399, 2.0899, 1.6523, 2.0966, 1.111, 2.8816, 2.934, 0.6949, 0.8159, 1.4861, 1.9674, 2.7744, 1.7548, 2.5217, 0.9894, 1.8344, 1.9159, 1.415, 1.488, 2.4323, 2.1149, 2.5224] },
        { title: "670 nm", values: [2.3748, 2.0316, 2.1373, 1.6467, 2.1403, 1.996, 1.2433, 2.0977, 1.9772, 1.3267, 2.5227, 1.3599, 1.7175, 1.2037, 1.1731, 2.3079, 3.0201, 1.8012, 1.867, 2.0034, 2.522, 3.0807, 2.1661, 2.0303, 2.5982, 2.38, 1.8728, 2.134, 1.651, 2.1634, 1.421, 2.7612, 2.7549, 1.1359, 1.0889, 1.665, 1.9125, 2.5129, 1.8682, 2.4983, 1.3231, 1.7944, 1.8623, 1.464, 1.5384, 2.2528, 2.1626, 2.3025] },
        { title: "680 nm", values: [2.3181, 2.1383, 2.0995, 1.6736, 2.0895, 1.9964, 1.5501, 2.1219, 1.9546, 1.5242, 2.4032, 1.6756, 1.7304, 1.3738, 1.4989, 2.1184, 2.7971, 1.886, 2.0019, 1.9604, 2.4249, 2.859, 2.1998, 2.0393, 2.3417, 2.1969, 2.0395, 2.0731, 1.7155, 2.0712, 1.5827, 2.5134, 2.4799, 1.2961, 1.3733, 1.6072, 1.9958, 2.3826, 1.8813, 2.361, 1.5085, 1.8465, 1.8024, 1.5782, 1.6792, 2.1312, 2.1071, 2.2275] },
        { title: "690 nm", values: [2.1481, 2.108, 2.1291, 1.7875, 2.084, 2.0135, 1.6507, 2.0911, 2.0501, 1.6448, 2.2207, 1.6787, 1.8069, 1.5861, 1.5593, 2.0965, 2.5191, 1.9336, 2.0031, 1.9495, 2.2789, 2.5521, 2.1414, 1.9107, 2.2713, 2.1702, 1.9258, 2.0552, 1.8102, 2.0523, 1.6316, 2.345, 2.2724, 1.5304, 1.4882, 1.7794, 2.0691, 2.2333, 1.9209, 2.2623, 1.6496, 1.9241, 1.8709, 1.7516, 1.778, 2.1354, 2.0443, 2.2332] },
        { title: 'Amount', values: [14.89, 6.2, 12.59, 18.95, 10.04, 14.48, 19.67, 11.02, 16.11, 20.47, 14.14, 20.2, 14.18, 14.68, 17.49, 9.49, 13.55, 15.05, 10.45, 17.2, 14.5, 10.3, 12.03, 14.79, 8.62, 10.08, 17.88, 14.81, 17.94, 14.03, 19.97, 10.07, 15.38, 18.94, 19.81, 19.74, 13.61, 12.98, 20.48, 16.68, 19.25, 10.8, 19.45, 16.88, 17.99, 9.12, 14.48, 6.85] },
      ]),
  },
  {
    id: 'mvFill',
    label: '25 batches of four fills each',
    description: 'An invented fill weight for 100 containers in 25 batches, with limits of 97 and 104. Try Where future results will fall.',
    build: () =>
      makeMultivarTable('Fill weight', [
        { title: 'Value', values: [100.17, 100.22, 99.6, 99.3, 100.69, 101.37, 100.62, 100.45, 100.55, 101.76, 99.83, 101.87, 100.49, 99.21, 100.64, 103.27, 100.14, 101.01, 101.67, 101.72, 99.09, 99.23, 100.32, 98.18, 100.33, 100.82, 102.85, 99.94, 99.85, 101.24, 99.86, 100.89, 101.44, 99.77, 98.94, 100.64, 101.72, 100.47, 100.33, 100.1, 101.02, 100.75, 100.34, 101.2, 99.9, 102.02, 101.27, 101.55, 101.78, 99.88, 100.9, 99.37, 99.46, 102.2, 101.04, 97.75, 100.29, 100.15, 102.21, 103.19, 100.51, 99.94, 102.63, 101.5, 101.94, 99.98, 100.26, 98.72, 100.1, 100.15, 99.31, 99.58, 100.06, 100.57, 100.72, 100.78, 100.97, 102.4, 101.48, 99.75, 100.67, 99.99, 101.68, 98.27, 101.17, 99.21, 99.08, 103.11, 100.92, 99.54, 101.52, 100.05, 100.99, 101.69, 100.39, 98.77, 98.89, 101.72, 100.04, 99.43] },
        { title: 'Subgroup', values: ["Batch 1", "Batch 1", "Batch 1", "Batch 1", "Batch 2", "Batch 2", "Batch 2", "Batch 2", "Batch 3", "Batch 3", "Batch 3", "Batch 3", "Batch 4", "Batch 4", "Batch 4", "Batch 4", "Batch 5", "Batch 5", "Batch 5", "Batch 5", "Batch 6", "Batch 6", "Batch 6", "Batch 6", "Batch 7", "Batch 7", "Batch 7", "Batch 7", "Batch 8", "Batch 8", "Batch 8", "Batch 8", "Batch 9", "Batch 9", "Batch 9", "Batch 9", "Batch 10", "Batch 10", "Batch 10", "Batch 10", "Batch 11", "Batch 11", "Batch 11", "Batch 11", "Batch 12", "Batch 12", "Batch 12", "Batch 12", "Batch 13", "Batch 13", "Batch 13", "Batch 13", "Batch 14", "Batch 14", "Batch 14", "Batch 14", "Batch 15", "Batch 15", "Batch 15", "Batch 15", "Batch 16", "Batch 16", "Batch 16", "Batch 16", "Batch 17", "Batch 17", "Batch 17", "Batch 17", "Batch 18", "Batch 18", "Batch 18", "Batch 18", "Batch 19", "Batch 19", "Batch 19", "Batch 19", "Batch 20", "Batch 20", "Batch 20", "Batch 20", "Batch 21", "Batch 21", "Batch 21", "Batch 21", "Batch 22", "Batch 22", "Batch 22", "Batch 22", "Batch 23", "Batch 23", "Batch 23", "Batch 23", "Batch 24", "Batch 24", "Batch 24", "Batch 24", "Batch 25", "Batch 25", "Batch 25", "Batch 25"] },
      ]),
  },
  {
    id: 'mvDoseTrend',
    label: 'Six doses, seven animals each',
    description: 'An invented measurement at six doses including a control, rising with the dose. Try Dose trend and the lowest effective dose.',
    build: () =>
      makeMultivarTable('Dose trend', [
        { title: 'Dose', values: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 30.0, 30.0, 30.0, 30.0, 30.0, 30.0, 30.0] },
        { title: 'Response', values: [22.83, 23.14, 22.31, 24.71, 23.37, 25.48, 25.53, 23.39, 26.6, 22.49, 21.79, 22.68, 23.3, 25.21, 28.02, 24.02, 25.78, 25.86, 26.08, 25.55, 26.38, 27.33, 27.36, 26.96, 29.35, 25.55, 26.78, 25.33, 31.7, 33.02, 34.39, 31.6, 35.28, 31.94, 34.34, 44.03, 40.64, 43.32, 40.87, 40.19, 40.62, 41.38] },
      ]),
  },
  {
    id: 'mvEscalate',
    label: 'Five doses with assumed chances of harm',
    description: 'An invented first-in-human ladder: five doses and the chance of harm you want to assume at each. Try Dose escalation.',
    build: () =>
      makeMultivarTable('Dose escalation plan', [
        { title: 'Dose', values: ['10 mg', '20 mg', '40 mg', '80 mg', '160 mg'] },
        { title: 'Chance of harm', values: [0.02, 0.06, 0.15, 0.28, 0.45] },
      ]),
  },
  {
    id: 'mvWalk',
    label: 'Walking distance, dose and time',
    description: 'Invented six-minute walk distances for 120 people, with their dose, how long they have been treated and their clinic. Try the prediction calculator.',
    build: () =>
      makeMultivarTable('Walking distance', [
        { title: "Walk distance (m)", values: [355.7, 317.2, 352.9, 350.8, 302.3, 339.4, 374.0, 378.2, 263.8, 335.8, 262.9, 400.3, 374.8, 358.9, 335.3, 287.9, 346.1, 267.9, 371.7, 375.1, 366.1, 357.8, 421.5, 385.4, 390.0, 306.6, 353.4, 257.4, 275.8, 317.8, 384.3, 378.4, 302.6, 303.5, 326.0, 298.8, 297.4, 337.5, 290.4, 377.4, 304.4, 372.3, 369.1, 291.6, 356.6, 341.0, 319.1, 283.1, 327.6, 293.5, 320.2, 268.4, 312.7, 364.6, 365.8, 351.3, 369.9, 311.6, 302.2, 289.3, 330.6, 359.4, 339.8, 366.1, 338.1, 349.4, 370.5, 311.6, 296.6, 311.5, 282.8, 325.2, 354.0, 304.4, 269.8, 288.5, 297.3, 385.0, 305.9, 338.3, 384.6, 342.1, 392.2, 290.7, 256.5, 274.6, 348.7, 363.9, 284.3, 313.1, 312.0, 367.2, 306.2, 341.3, 274.6, 350.1, 261.1, 263.9, 292.8, 389.7, 375.4, 322.7, 254.2, 403.7, 368.9, 374.1, 311.5, 295.9, 286.2, 366.8, 315.3, 267.9, 310.2, 341.3, 307.9, 374.4, 390.7, 358.7, 319.5, 365.9] },
        { title: "Dose (mg)", values: [15.9, 9.9, 17.5, 14.6, 3.7, 19.6, 15.7, 16.1, 4.3, 10.1, 8.7, 18.7, 13.6, 16.8, 10.0, 6.1, 12.0, 3.1, 16.9, 13.4, 15.6, 8.4, 19.5, 18.1, 16.0, 5.5, 10.4, 2.8, 4.8, 14.3, 15.4, 19.4, 7.9, 8.7, 10.5, 5.4, 4.3, 10.6, 6.1, 14.1, 9.9, 17.0, 14.6, 7.6, 17.0, 16.5, 9.0, 7.2, 14.3, 4.5, 5.6, 2.1, 16.2, 14.0, 14.7, 16.1, 10.3, 12.2, 4.5, 4.1, 14.0, 10.5, 12.2, 15.8, 13.4, 12.0, 12.1, 7.5, 2.6, 9.9, 5.9, 9.4, 17.4, 6.2, 3.0, 7.1, 7.3, 13.9, 12.0, 16.1, 14.0, 9.3, 16.7, 5.0, 2.4, 3.6, 15.0, 10.3, 4.9, 11.0, 4.7, 14.5, 10.0, 8.9, 7.4, 13.3, 8.5, 3.6, 4.1, 19.3, 18.4, 14.6, 6.8, 19.4, 16.0, 14.9, 10.1, 6.9, 3.7, 18.2, 10.2, 5.6, 7.5, 12.4, 5.2, 17.4, 15.7, 15.0, 9.8, 13.3] },
        { title: "Weeks on treatment", values: [7.0, 8.0, 2.0, 6.0, 1.0, 6.0, 5.0, 3.0, 2.0, 7.0, 3.0, 11.0, 7.0, 5.0, 8.0, 1.0, 12.0, 6.0, 10.0, 2.0, 6.0, 6.0, 11.0, 7.0, 6.0, 4.0, 5.0, 7.0, 6.0, 1.0, 10.0, 11.0, 3.0, 7.0, 2.0, 8.0, 4.0, 8.0, 9.0, 9.0, 2.0, 11.0, 4.0, 1.0, 7.0, 5.0, 10.0, 10.0, 4.0, 11.0, 4.0, 7.0, 4.0, 11.0, 3.0, 1.0, 6.0, 12.0, 11.0, 9.0, 11.0, 11.0, 7.0, 4.0, 9.0, 8.0, 5.0, 2.0, 9.0, 4.0, 11.0, 4.0, 2.0, 10.0, 3.0, 3.0, 8.0, 11.0, 3.0, 4.0, 10.0, 12.0, 7.0, 3.0, 1.0, 4.0, 2.0, 8.0, 2.0, 7.0, 9.0, 7.0, 3.0, 10.0, 9.0, 9.0, 2.0, 2.0, 11.0, 5.0, 4.0, 6.0, 8.0, 12.0, 4.0, 11.0, 1.0, 7.0, 8.0, 2.0, 3.0, 6.0, 12.0, 8.0, 11.0, 10.0, 6.0, 10.0, 1.0, 2.0] },
        { title: "Site", values: ["Bramley", "Westvale", "Bramley", "Westvale", "Oakfield", "Bramley", "Oakfield", "Oakfield", "Westvale", "Oakfield", "Westvale", "Westvale", "Westvale", "Oakfield", "Bramley", "Oakfield", "Bramley", "Oakfield", "Westvale", "Oakfield", "Bramley", "Oakfield", "Westvale", "Westvale", "Bramley", "Oakfield", "Oakfield", "Bramley", "Bramley", "Bramley", "Westvale", "Westvale", "Westvale", "Westvale", "Westvale", "Bramley", "Westvale", "Bramley", "Oakfield", "Oakfield", "Oakfield", "Bramley", "Bramley", "Westvale", "Bramley", "Bramley", "Westvale", "Bramley", "Westvale", "Westvale", "Oakfield", "Bramley", "Bramley", "Bramley", "Oakfield", "Bramley", "Oakfield", "Bramley", "Oakfield", "Bramley", "Westvale", "Bramley", "Bramley", "Bramley", "Westvale", "Bramley", "Oakfield", "Oakfield", "Oakfield", "Westvale", "Westvale", "Oakfield", "Westvale", "Bramley", "Westvale", "Oakfield", "Westvale", "Westvale", "Westvale", "Westvale", "Oakfield", "Bramley", "Oakfield", "Bramley", "Westvale", "Bramley", "Bramley", "Bramley", "Oakfield", "Oakfield", "Westvale", "Oakfield", "Bramley", "Bramley", "Bramley", "Oakfield", "Westvale", "Oakfield", "Westvale", "Bramley", "Bramley", "Westvale", "Bramley", "Bramley", "Oakfield", "Westvale", "Westvale", "Bramley", "Westvale", "Westvale", "Westvale", "Westvale", "Bramley", "Westvale", "Bramley", "Westvale", "Oakfield", "Westvale", "Oakfield", "Oakfield"] },
      ]),
  },
  {
    id: 'mvSoilParts',
    label: 'Soil make-up on two slopes',
    description: 'Invented soil composition for 36 plots: sand, silt, clay and organic matter, which add to 100%. Try Parts of a whole.',
    build: () =>
      makeMultivarTable('Soil composition', [
        { title: "Sample", values: ["Plot 1", "Plot 2", "Plot 3", "Plot 4", "Plot 5", "Plot 6", "Plot 7", "Plot 8", "Plot 9", "Plot 10", "Plot 11", "Plot 12", "Plot 13", "Plot 14", "Plot 15", "Plot 16", "Plot 17", "Plot 18", "Plot 19", "Plot 20", "Plot 21", "Plot 22", "Plot 23", "Plot 24", "Plot 25", "Plot 26", "Plot 27", "Plot 28", "Plot 29", "Plot 30", "Plot 31", "Plot 32", "Plot 33", "Plot 34", "Plot 35", "Plot 36"] },
        { title: "Group", values: ["Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank", "Hillside", "Riverbank"] },
        { title: "Sand", values: [54.35, 30.44, 66.51, 28.98, 54.68, 39.45, 64.18, 30.94, 60.35, 31.23, 53.28, 34.31, 58.07, 37.16, 61.47, 33.96, 48.08, 38.32, 55.1, 35.33, 52.0, 37.58, 59.16, 35.04, 52.34, 36.85, 53.75, 35.59, 58.66, 34.83, 51.05, 35.51, 68.17, 33.05, 50.92, 35.11] },
        { title: "Silt", values: [25.57, 37.5, 19.05, 34.91, 25.05, 31.82, 19.01, 34.88, 18.86, 41.0, 26.36, 40.34, 21.88, 26.59, 21.84, 33.38, 26.38, 30.65, 26.78, 32.36, 26.83, 26.0, 22.81, 36.93, 20.78, 31.61, 24.76, 35.81, 24.49, 29.59, 26.76, 37.37, 17.29, 36.08, 25.37, 39.99] },
        { title: "Clay", values: [13.98, 24.39, 10.56, 28.64, 15.43, 20.66, 13.1, 26.32, 14.82, 20.14, 13.72, 18.29, 13.69, 28.23, 12.99, 22.68, 17.38, 23.83, 13.42, 23.5, 15.25, 25.61, 12.94, 18.4, 22.52, 24.08, 15.73, 20.32, 12.81, 23.93, 17.99, 20.02, 9.95, 22.52, 19.43, 16.71] },
        { title: "Organic matter", values: [6.1, 7.67, 3.89, 7.47, 4.84, 8.08, 3.71, 7.86, 5.97, 7.63, 6.63, 7.06, 6.36, 8.02, 3.7, 9.98, 8.16, 7.2, 4.7, 8.81, 5.92, 10.81, 5.09, 9.63, 4.36, 7.46, 5.76, 8.28, 4.04, 11.64, 4.21, 7.1, 4.59, 8.35, 4.27, 8.19] },
      ]),
  },
  {
    id: 'mvTestStudies',
    label: 'Sixteen studies of one rapid test',
    description: 'Invented counts from 16 studies of the same rapid test, at slightly different thresholds. Try Pooling studies of a diagnostic test.',
    build: () =>
      makeMultivarTable('Test accuracy studies', [
        { title: "Study", values: ["Study 1", "Study 2", "Study 3", "Study 4", "Study 5", "Study 6", "Study 7", "Study 8", "Study 9", "Study 10", "Study 11", "Study 12", "Study 13", "Study 14", "Study 15", "Study 16"] },
        { title: "TP", values: [102, 77, 32, 147, 114, 89, 121, 64, 60, 39, 123, 107, 65, 31, 98, 123] },
        { title: "FP", values: [11, 35, 1, 31, 11, 4, 20, 6, 0, 14, 30, 45, 43, 3, 15, 29] },
        { title: "FN", values: [26, 7, 14, 10, 11, 35, 14, 28, 27, 6, 18, 4, 11, 35, 18, 11] },
        { title: "TN", values: [188, 145, 65, 123, 52, 84, 91, 97, 87, 151, 183, 124, 106, 115, 187, 85] },
      ]),
  },
  {
    id: 'mvSchools',
    label: 'A handwashing programme in 26 schools',
    description: 'Invented days absent for pupils in 26 schools, the programme given to whole schools. Try Trial that randomised clusters.',
    build: () =>
      makeMultivarTable('Cluster trial', [
        { title: "Outcome", values: [5.53, 14.22, 17.23, 16.76, 7.36, 11.55, 10.3, 9.99, 12.65, 7.61, 6.06, 8.61, 7.53, 14.8, 11.31, 15.12, 13.59, 9.69, 6.56, 9.19, 15.29, 14.28, 10.82, 13.98, 5.03, 17.84, 11.84, 6.28, 2.45, 14.16, 11.09, 12.95, 17.34, 20.95, 10.31, 15.47, 11.15, 4.34, 15.75, 11.37, 10.5, 11.43, 8.4, 18.49, 16.43, 11.09, 20.69, 14.17, 16.98, 20.87, 15.92, 17.42, 16.07, 14.67, 20.75, 16.79, 23.21, 16.68, 19.55, 18.24, 11.46, 21.81, 18.78, 25.06, 24.46, 14.29, 11.81, 17.31, 11.18, 13.12, 10.98, 12.55, 12.65, 11.67, 14.0, 10.4, 10.99, 7.61, 10.35, 16.02, 9.01, 11.78, 8.42, 13.51, 16.89, 14.76, 13.07, 16.63, 10.69, 10.15, 25.0, 13.41, 16.69, 12.48, 14.91, 5.18, 9.36, 12.04, 18.55, 15.0, 8.25, 12.74, 15.01, 8.75, 15.37, 23.75, 17.11, 8.14, 12.24, 10.01, 21.64, 9.03, 12.07, 9.11, 5.01, 7.95, 10.55, 13.5, 17.18, 2.96, 6.95, 13.94, 7.01, 5.27, 11.79, 10.63, 8.62, 6.88, 11.68, 14.34, 10.82, 13.31, 14.76, 15.59, 18.77, 12.03, 14.63, 8.34, 14.24, 6.89, 13.92, 8.04, 8.06, 9.8, 13.38, 4.62, 13.2, 11.43, 6.66, 16.23, 7.74, 11.62, 1.69, 3.1, 8.78, 11.47, 15.01, 14.49, 15.06, 16.64, 11.83, 6.47, 11.37, 10.11, 8.73, 8.76, 10.9, 8.76, 13.95, 11.06, 11.83, 10.37, 17.38, 8.46, 10.49, 7.85, 10.84, 6.99, 19.01, 9.23, 15.1, 9.64, 12.82, 13.91, 16.59, 8.59, 0.98, 23.33, 12.77, 9.08, 10.85, 6.47, 6.26, 16.52, 15.15, 8.19, 10.6, 9.35, 7.17, 16.46, 9.22, 18.0, 9.0, 10.84, 6.32, 6.39, 14.3, 4.13, 12.06, 16.63, 11.32, 13.05, 20.56, 11.76, 13.06, 16.17, 11.55, 18.48, 17.0, 22.43, 12.57, 15.81, 14.46, 18.93, 13.89, 11.71, 14.64, 15.03, 12.66, 0.0, 5.55, 13.81, 14.92, 13.49, 10.79, 3.72, 5.28, 9.76, 13.64, 11.59, 7.44, 7.84, 9.45, 4.92, 2.43, 9.85, 9.46, 6.19, 6.56, 3.26, 18.04, 18.4, 15.54, 17.94, 16.46, 13.15, 16.1, 15.35, 20.82, 10.82, 16.8, 13.57, 17.24, 13.31, 14.31, 8.12, 14.78, 12.67, 17.44, 12.43, 10.92, 16.52, 14.55, 11.06, 18.99, 15.37, 7.85, 12.64, 12.86, 10.53, 13.41, 13.35, 22.19, 11.98, 8.96, 15.91, 8.28, 11.97, 19.63, 19.39, 17.96, 19.31, 12.64, 12.93, 10.43, 19.26, 14.55, 21.04, 14.05, 16.63, 13.89, 12.28, 3.9, 12.97, 12.53, 11.62, 11.84, 19.49, 13.97, 5.36, 8.79, 11.36, 14.99, 13.68, 10.48, 5.78, 7.06, 14.02, 9.1, 11.5, 9.7, 11.21, 9.04, 12.68, 10.6, 10.66, 9.82, 9.53, 17.86, 14.05, 4.74, 7.28, 13.42, 19.87, 16.77, 10.5, 13.87, 12.54, 16.18, 9.46, 15.63, 9.45, 15.99, 16.28, 13.57, 17.77, 17.4, 14.91, 16.96, 11.27, 14.69, 19.02, 9.02, 11.37, 20.17, 8.77, 11.53, 17.14, 10.88, 18.03, 9.29, 3.44, 16.41, 9.91, 14.62, 7.91, 10.19, 15.78, 11.82, 19.17, 5.22, 8.37, 13.52, 5.89, 9.19, 9.82, 7.52, 9.22, 14.27, 11.61, 12.73, 9.62, 15.9, 16.33, 14.49, 10.01, 6.25, 12.59, 14.24, 12.76, 16.04, 14.14, 9.88, 16.65, 16.92, 13.55, 11.49, 5.49, 9.27, 5.43, 10.58, 10.88, 10.03, 6.84, 14.89, 1.68, 8.19, 5.22, 10.96, 18.88, 11.22, 9.85, 6.82, 5.76, 10.39, 8.59, 10.73, 5.93, 8.38, 17.99, 8.69, 18.53, 11.19, 13.36, 14.16, 17.87, 10.84, 12.19, 11.68, 12.65, 11.72, 15.09, 6.21, 9.67, 14.96, 11.51, 22.23, 16.14, 15.38, 10.6, 14.36, 9.12, 9.6, 11.98, 12.1, 13.77, 18.89, 19.05, 12.61, 15.69, 19.5, 13.23, 10.99, 14.82, 15.58, 6.32, 21.15, 6.79, 9.37, 8.07, 9.71, 19.29, 10.27, 15.76, 18.48, 11.34, 16.41, 12.5, 17.41, 16.5, 18.07, 13.32, 6.62, 12.77, 10.28, 13.86, 16.41, 4.61, 12.8, 15.9, 5.82, 12.41, 9.41, 2.91, 15.53, 8.9, 0.0, 12.51, 6.06, 10.43, 14.03, 10.93, 9.03, 11.52, 8.8, 16.77, 8.78, 9.82, 11.01, 5.22, 3.68, 10.97, 22.35, 10.82, 19.91, 20.34, 14.81, 12.49, 7.69, 20.5, 11.41, 14.72, 11.14, 13.4, 10.1, 10.97, 8.64, 15.79, 12.76, 14.52, 2.88, 17.2, 2.38, 10.43, 9.17, 6.52, 15.57, 9.29, 13.89, 8.79, 6.83, 10.55, 6.29, 9.77, 11.89, 1.93] },
        { title: "Group", values: ["Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Usual practice", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme", "Handwashing programme"] },
        { title: "Cluster", values: ["School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 1", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 2", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 3", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 4", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 5", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 6", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 7", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 8", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 9", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 10", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 11", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 12", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 13", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 14", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 15", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 16", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 17", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 18", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 19", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 20", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 21", "School 22", "School 22", "School 22", "School 22", "School 22", "School 22", "School 22", "School 22", "School 22", "School 22", "School 22", "School 22", "School 22", "School 22", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 23", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 24", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 25", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26", "School 26"] },
      ]),
  },
  {
    id: 'mvTraining',
    label: 'Training hours and wages, with distance as the instrument',
    description: 'Invented records for 420 workers: hours of training, the wage after it, and how far they lived from the centre. Try Instrumental variables.',
    build: () =>
      makeMultivarTable('Training and wages', [
        { title: "Outcome", values: [13.75, 13.63, 19.0, 10.36, 15.01, 20.74, 15.77, 19.03, 7.6, 10.89, 14.7, 20.39, 14.66, 13.4, 10.3, 11.6, 14.15, 13.59, 13.56, 13.81, 10.58, 13.51, 15.07, 6.65, 13.01, 12.19, 15.11, 14.03, 12.55, 15.76, 15.82, 11.21, 9.49, 15.04, 16.92, 14.16, 11.11, 17.74, 17.39, 9.25, 14.76, 14.12, 15.03, 13.43, 13.0, 12.14, 12.42, 14.23, 11.57, 16.24, 15.62, 16.37, 15.48, 16.95, 18.79, 12.85, 15.01, 11.53, 16.17, 14.54, 7.92, 15.51, 15.88, 26.49, 9.84, 18.6, 18.63, 11.62, 17.18, 13.93, 13.9, 15.83, 14.62, 13.43, 14.9, 13.87, 18.01, 17.34, 16.79, 13.89, 16.81, 14.5, 13.87, 15.57, 16.44, 19.56, 12.14, 12.45, 9.23, 11.46, 11.92, 12.85, 9.03, 16.16, 14.77, 16.92, 8.53, 12.65, 15.36, 16.84, 16.54, 20.36, 12.07, 10.38, 11.65, 8.15, 12.54, 10.91, 5.77, 9.98, 16.31, 19.38, 13.09, 11.84, 15.96, 16.57, 12.89, 16.34, 15.63, 13.49, 17.96, 13.96, 16.79, 12.08, 14.1, 13.89, 12.87, 13.92, 10.43, 12.56, 12.84, 15.24, 18.15, 10.85, 12.85, 16.46, 20.17, 13.5, 14.08, 15.35, 16.44, 16.2, 12.52, 16.4, 15.0, 15.86, 13.15, 15.09, 16.55, 14.18, 16.96, 11.88, 12.29, 11.83, 18.35, 12.26, 16.89, 17.42, 11.88, 15.09, 14.62, 18.02, 12.98, 16.56, 10.31, 12.58, 16.77, 19.59, 10.59, 10.44, 8.76, 9.31, 11.31, 15.5, 10.61, 10.75, 20.08, 15.14, 14.6, 16.34, 17.84, 16.83, 14.41, 14.08, 13.11, 15.26, 12.72, 15.23, 13.01, 12.27, 12.51, 12.22, 12.99, 16.13, 16.99, 16.09, 12.29, 16.13, 14.73, 11.93, 11.26, 14.93, 13.16, 18.07, 12.36, 14.67, 12.71, 14.48, 11.24, 7.01, 15.5, 15.45, 15.05, 16.05, 12.81, 15.5, 15.78, 17.16, 10.19, 15.48, 18.08, 15.13, 14.86, 11.23, 15.78, 10.98, 8.03, 17.23, 15.74, 17.54, 14.51, 16.25, 17.93, 14.24, 15.05, 14.87, 14.77, 12.6, 12.32, 12.32, 12.86, 17.54, 16.34, 14.11, 14.9, 17.02, 13.27, 20.03, 14.16, 13.33, 15.84, 19.19, 14.23, 14.54, 14.84, 15.31, 16.56, 12.33, 14.8, 12.35, 19.42, 17.62, 10.13, 9.69, 15.1, 11.48, 15.85, 16.3, 14.42, 12.51, 21.81, 17.12, 11.49, 15.42, 17.13, 11.38, 14.03, 17.06, 17.64, 18.84, 13.44, 11.59, 17.32, 12.54, 15.13, 7.96, 16.88, 11.7, 13.33, 15.54, 12.41, 15.24, 15.25, 14.21, 13.35, 12.88, 11.48, 9.15, 15.84, 16.4, 9.58, 14.44, 12.38, 22.22, 12.5, 18.56, 16.98, 15.12, 16.12, 8.79, 15.25, 10.43, 13.07, 18.56, 14.79, 9.84, 12.58, 14.22, 19.78, 15.84, 17.63, 13.18, 14.85, 13.16, 14.67, 12.38, 16.93, 7.95, 18.5, 13.68, 10.01, 15.5, 9.28, 8.25, 19.07, 13.42, 12.47, 15.39, 14.64, 10.98, 12.3, 16.22, 13.76, 18.09, 16.06, 18.43, 15.88, 15.0, 16.15, 10.53, 16.76, 17.52, 13.79, 13.87, 17.98, 19.53, 18.26, 11.7, 15.58, 16.94, 13.07, 10.85, 13.32, 13.99, 15.77, 9.94, 9.29, 16.38, 14.52, 9.87, 16.37, 11.9, 10.47, 14.02, 15.99, 15.32, 13.1, 19.42, 16.04, 16.78, 18.03, 13.94, 14.03, 11.89, 12.71, 13.52, 16.05, 17.14, 16.13, 13.51, 11.23, 18.66, 16.96, 17.51, 17.86, 16.52, 14.91, 14.18, 16.72, 11.67, 14.73, 15.15, 14.25, 10.38, 16.49, 16.95, 15.63, 13.44, 16.89, 9.85, 17.39, 13.08, 11.05, 13.94, 17.72, 19.24, 18.4, 7.84, 13.83, 12.74] },
        { title: "Treatment", values: [24.3, 14.7, 42.0, 28.8, 36.5, 44.4, 34.1, 44.7, 16.8, 10.2, 18.5, 31.9, 30.6, 29.6, 23.3, 8.7, 29.9, 25.5, 29.5, 24.8, 20.3, 12.1, 29.0, 9.4, 7.6, 34.7, 26.6, 25.9, 27.9, 22.8, 30.3, 34.5, 11.1, 53.3, 32.2, 26.9, 7.4, 31.7, 31.2, 6.1, 42.9, 35.7, 27.9, 23.8, 19.7, 23.2, 38.1, 16.3, 24.2, 26.9, 22.1, 37.0, 20.0, 32.5, 39.9, 35.6, 29.9, 13.7, 43.7, 29.9, 12.7, 37.1, 30.5, 49.0, 26.8, 37.4, 42.9, 13.4, 40.3, 18.4, 29.9, 32.4, 24.6, 31.6, 30.3, 16.8, 41.3, 28.2, 25.2, 30.9, 44.7, 30.7, 30.5, 22.2, 31.1, 52.5, 27.8, 15.6, 0.4, 22.1, 22.8, 32.3, 10.9, 42.8, 17.3, 44.5, 25.2, 27.3, 35.9, 43.0, 41.2, 40.0, 30.6, 5.8, 11.8, 23.5, 31.6, 12.5, 0.0, 20.2, 38.6, 39.1, 19.0, 21.6, 34.3, 50.7, 16.1, 37.8, 27.9, 24.6, 32.1, 14.8, 36.7, 30.5, 27.0, 26.7, 21.0, 19.9, 14.9, 29.7, 7.1, 19.3, 38.2, 14.8, 22.6, 40.7, 51.4, 21.6, 27.0, 26.8, 35.7, 34.2, 17.7, 26.5, 27.3, 41.1, 15.3, 32.8, 12.8, 16.9, 30.2, 28.3, 24.1, 18.4, 46.7, 24.0, 32.9, 30.4, 7.6, 21.3, 18.3, 36.6, 16.9, 41.6, 8.0, 35.1, 24.2, 48.2, 25.0, 11.4, 6.6, 10.0, 14.7, 35.7, 17.8, 18.4, 50.7, 24.7, 26.9, 38.0, 35.9, 46.5, 29.3, 30.8, 32.8, 41.4, 27.4, 40.1, 36.8, 23.2, 21.3, 27.3, 16.7, 31.4, 29.9, 25.1, 10.5, 41.0, 30.3, 20.5, 8.9, 16.5, 9.3, 42.5, 37.3, 34.7, 29.2, 11.6, 30.4, 11.3, 32.5, 30.9, 31.4, 31.8, 30.0, 30.1, 28.4, 42.9, 8.1, 22.2, 42.5, 15.5, 26.9, 11.7, 27.8, 13.3, 18.2, 47.7, 33.7, 35.8, 32.4, 36.0, 43.6, 25.1, 34.2, 31.9, 27.3, 18.2, 20.8, 25.8, 23.4, 31.9, 21.3, 25.9, 30.4, 36.8, 21.6, 45.5, 39.7, 36.8, 41.7, 34.7, 29.7, 16.0, 26.8, 41.4, 39.3, 33.3, 30.0, 11.2, 44.3, 30.0, 11.2, 27.8, 28.7, 29.0, 23.0, 38.8, 32.6, 18.8, 40.5, 37.6, 11.6, 34.5, 41.2, 25.6, 13.2, 39.7, 28.8, 45.0, 33.7, 24.5, 38.6, 22.2, 29.0, 9.6, 45.6, 11.3, 28.3, 24.4, 35.0, 20.4, 29.1, 39.8, 18.0, 30.7, 15.3, 23.5, 18.4, 32.0, 3.0, 22.2, 31.3, 50.2, 9.5, 40.1, 29.1, 29.9, 39.7, 18.0, 37.9, 1.9, 12.8, 42.4, 30.8, 13.2, 16.3, 37.9, 50.8, 26.0, 29.3, 27.0, 39.0, 6.6, 35.1, 17.2, 21.9, 4.5, 42.6, 8.7, 16.7, 30.4, 32.9, 4.4, 30.7, 39.7, 19.6, 21.8, 34.7, 17.9, 18.3, 23.3, 23.4, 28.6, 46.4, 41.2, 46.1, 31.3, 31.6, 18.0, 36.7, 41.6, 24.7, 30.0, 40.5, 51.7, 57.9, 19.0, 31.3, 34.3, 17.4, 29.1, 12.5, 28.3, 27.0, 23.1, 13.6, 28.5, 21.7, 11.1, 39.1, 35.2, 5.0, 31.1, 32.5, 23.0, 45.0, 43.1, 26.0, 34.6, 35.3, 24.6, 25.3, 23.2, 27.2, 17.0, 27.1, 45.4, 37.6, 14.3, 10.9, 28.8, 21.1, 28.1, 40.8, 40.9, 25.6, 27.7, 46.4, 2.8, 22.9, 26.8, 15.6, 14.1, 27.3, 41.1, 30.4, 24.0, 36.6, 18.3, 36.8, 4.4, 29.4, 17.9, 45.0, 43.9, 46.0, 0.0, 33.6, 10.4] },
        { title: "Instrument", values: [18.2, 35.3, 36.8, 3.6, 13.2, 2.2, 8.8, 13.8, 1.6, 24.1, 18.5, 29.2, 12.8, 13.8, 3.0, 35.3, 18.9, 7.2, 19.2, 37.9, 8.4, 34.6, 5.2, 32.7, 34.1, 12.0, 18.7, 31.8, 14.5, 34.5, 28.7, 5.5, 33.8, 1.7, 6.4, 21.7, 32.7, 21.1, 26.8, 30.9, 9.4, 11.0, 22.1, 10.6, 19.1, 24.5, 5.7, 21.6, 23.3, 34.0, 32.9, 21.4, 25.8, 33.5, 36.5, 3.2, 12.0, 33.2, 3.0, 15.7, 38.1, 9.1, 4.1, 26.7, 22.6, 10.4, 6.2, 34.3, 1.3, 30.5, 8.6, 7.5, 20.0, 2.0, 30.2, 39.5, 11.6, 29.9, 20.2, 23.4, 5.5, 20.0, 9.7, 29.9, 36.4, 13.2, 20.9, 33.7, 38.5, 22.5, 38.3, 24.5, 7.9, 26.9, 19.1, 8.9, 6.5, 22.8, 7.7, 5.2, 18.8, 19.9, 13.3, 34.1, 24.4, 13.7, 10.6, 16.7, 35.9, 30.0, 32.9, 3.6, 6.1, 33.7, 27.3, 6.3, 25.7, 6.2, 13.0, 31.6, 8.3, 33.3, 29.9, 16.1, 36.5, 24.7, 12.3, 30.5, 8.2, 11.8, 39.5, 38.1, 15.0, 11.9, 22.9, 13.9, 8.4, 39.4, 10.5, 31.2, 12.3, 36.1, 24.9, 4.5, 22.5, 6.8, 16.9, 11.6, 31.0, 21.3, 20.0, 17.4, 16.5, 27.9, 16.3, 33.8, 39.5, 22.9, 25.3, 17.1, 22.8, 28.3, 32.7, 1.6, 28.2, 8.0, 14.3, 19.7, 9.4, 21.9, 34.8, 37.0, 15.8, 29.6, 34.6, 38.1, 8.0, 35.1, 6.5, 19.7, 20.7, 3.7, 10.4, 16.0, 9.4, 1.1, 28.3, 15.1, 15.8, 15.7, 26.2, 24.8, 31.7, 18.6, 19.0, 26.3, 28.0, 11.6, 30.3, 12.3, 28.2, 24.0, 31.8, 3.4, 18.7, 11.4, 13.7, 22.6, 20.7, 6.2, 23.1, 14.0, 32.6, 5.1, 10.0, 15.0, 17.7, 17.7, 19.8, 38.7, 2.0, 39.4, 16.6, 21.6, 26.6, 36.3, 1.9, 8.8, 8.3, 31.9, 18.7, 13.3, 6.8, 18.2, 22.3, 12.0, 14.9, 39.7, 24.9, 13.6, 13.1, 31.5, 12.1, 13.4, 29.9, 11.1, 21.2, 21.7, 6.6, 27.0, 38.9, 32.2, 14.5, 5.3, 33.1, 11.0, 16.0, 3.0, 30.0, 23.0, 20.3, 17.9, 27.4, 5.7, 4.3, 6.4, 28.3, 2.6, 30.7, 29.9, 9.2, 19.6, 29.9, 22.5, 8.3, 15.6, 32.9, 17.6, 32.3, 17.2, 15.2, 27.2, 19.0, 34.5, 2.7, 37.7, 6.1, 36.2, 15.4, 14.2, 9.4, 32.5, 32.5, 21.8, 26.4, 3.9, 25.9, 32.3, 38.6, 24.5, 35.1, 16.7, 1.4, 17.7, 28.2, 21.0, 22.1, 4.9, 6.1, 26.5, 25.0, 37.9, 39.0, 24.8, 20.0, 32.0, 33.6, 5.0, 1.0, 20.8, 11.3, 13.4, 9.9, 28.4, 20.3, 11.1, 28.4, 29.1, 3.5, 30.1, 32.7, 18.7, 12.3, 32.4, 26.9, 3.8, 11.6, 36.0, 19.7, 23.6, 30.1, 29.1, 20.8, 36.7, 13.0, 4.8, 6.5, 10.7, 4.0, 27.4, 24.5, 10.9, 36.2, 29.6, 2.9, 11.9, 10.2, 17.0, 29.2, 13.0, 35.9, 1.7, 35.7, 28.8, 35.1, 30.7, 39.4, 12.8, 13.0, 35.9, 15.2, 3.1, 30.8, 28.3, 9.1, 37.6, 9.7, 8.6, 19.0, 33.8, 24.0, 23.0, 17.2, 19.5, 18.7, 33.1, 21.1, 18.9, 4.7, 17.2, 4.3, 34.7, 16.4, 35.5, 31.7, 5.1, 23.2, 15.2, 13.2, 37.7, 23.7, 23.6, 19.6, 29.1, 21.4, 19.8, 26.5, 27.1, 13.3, 7.5, 14.5, 32.4, 11.2, 22.3, 2.7, 20.7, 6.7, 31.0, 23.8, 27.5] },
      ]),
  },
  {
    id: 'mvBursary',
    label: 'A bursary given below a cutoff score',
    description: 'Invented records for 520 students: the means-test score and the weeks they studied. The bursary went to everyone under 55. Try Jump at a cutoff.',
    build: () =>
      makeMultivarTable('Bursary cutoff', [
        { title: "Outcome", values: [32.28, 29.79, 25.55, 25.0, 29.65, 36.37, 32.75, 29.61, 35.44, 31.95, 30.13, 35.45, 24.76, 31.73, 37.49, 26.63, 32.93, 31.77, 27.57, 30.56, 28.32, 31.43, 28.42, 32.97, 30.18, 34.01, 28.73, 31.2, 21.96, 31.07, 31.54, 30.43, 29.96, 28.08, 32.57, 30.75, 29.16, 27.45, 29.78, 35.51, 31.37, 31.25, 32.64, 34.72, 32.2, 33.19, 30.62, 24.61, 29.91, 29.91, 33.21, 27.06, 34.81, 27.47, 34.06, 28.53, 24.83, 31.85, 30.18, 31.66, 27.99, 31.85, 31.68, 31.92, 31.64, 30.39, 27.31, 29.31, 31.05, 29.61, 31.82, 27.98, 24.56, 33.68, 26.0, 33.06, 36.95, 26.94, 31.45, 31.16, 36.01, 30.39, 27.82, 35.76, 31.11, 25.65, 31.01, 27.86, 35.8, 27.37, 33.53, 30.74, 36.9, 36.16, 34.15, 32.0, 31.94, 28.37, 32.88, 27.99, 33.93, 31.55, 31.01, 29.57, 35.52, 35.93, 35.01, 31.67, 32.37, 32.41, 33.85, 39.29, 30.13, 25.34, 29.83, 32.42, 34.81, 29.57, 32.7, 33.86, 27.19, 36.37, 25.82, 27.48, 26.06, 34.05, 29.0, 35.86, 34.01, 25.2, 34.45, 32.36, 31.39, 26.35, 27.16, 31.74, 28.66, 31.17, 33.23, 25.16, 32.69, 31.92, 32.18, 35.06, 28.75, 28.42, 31.98, 20.67, 35.73, 31.44, 28.61, 35.88, 37.26, 36.32, 32.87, 29.31, 24.64, 29.36, 33.69, 32.33, 32.12, 29.74, 37.1, 31.1, 29.98, 24.37, 31.82, 22.64, 29.82, 34.16, 27.56, 32.25, 28.25, 33.4, 32.82, 30.01, 36.46, 34.91, 37.73, 27.12, 35.06, 35.46, 34.17, 30.52, 28.19, 31.35, 31.17, 31.45, 35.49, 29.84, 34.95, 26.65, 33.45, 31.52, 28.33, 34.16, 28.33, 36.26, 32.12, 34.8, 34.38, 32.51, 33.7, 30.88, 29.36, 33.48, 26.99, 34.92, 26.06, 26.76, 33.07, 32.11, 31.0, 34.35, 40.6, 27.64, 32.01, 32.11, 32.29, 32.36, 29.68, 27.11, 32.76, 28.39, 29.84, 27.98, 35.96, 29.98, 23.27, 31.98, 31.38, 28.61, 38.42, 32.35, 31.37, 30.71, 30.14, 36.26, 39.86, 33.14, 32.62, 31.63, 34.07, 27.6, 34.86, 29.01, 32.55, 31.58, 35.22, 29.64, 37.94, 29.18, 25.17, 31.27, 24.87, 32.48, 32.38, 31.13, 37.36, 28.29, 32.64, 28.19, 29.66, 28.62, 32.2, 29.67, 27.63, 33.93, 27.41, 32.44, 35.54, 29.14, 27.05, 32.07, 30.18, 24.94, 31.08, 37.42, 27.35, 37.99, 24.45, 30.45, 33.79, 30.99, 36.69, 31.57, 28.78, 28.88, 33.93, 29.62, 35.57, 30.81, 27.7, 29.34, 31.73, 28.78, 29.35, 34.22, 35.41, 27.12, 27.54, 34.22, 36.95, 29.5, 37.2, 28.28, 29.88, 34.13, 27.94, 28.54, 34.55, 30.81, 31.62, 30.59, 31.23, 33.76, 36.08, 38.35, 30.25, 39.07, 30.27, 30.16, 28.08, 38.72, 28.51, 32.22, 31.28, 29.75, 29.61, 31.93, 35.34, 31.62, 28.07, 24.49, 33.83, 32.77, 25.58, 27.86, 31.24, 36.17, 34.27, 25.2, 32.56, 32.48, 30.97, 28.54, 28.47, 28.03, 29.94, 33.68, 32.94, 33.71, 31.97, 31.91, 31.57, 33.9, 26.51, 35.19, 30.08, 30.68, 34.09, 23.89, 31.41, 28.34, 32.78, 30.48, 31.46, 33.68, 30.78, 28.08, 28.56, 28.71, 31.97, 34.36, 26.02, 27.21, 35.44, 23.54, 25.79, 31.47, 33.85, 30.59, 31.31, 33.36, 34.87, 24.03, 35.34, 34.89, 33.31, 33.84, 32.45, 31.44, 34.35, 30.58, 34.34, 28.98, 26.09, 23.86, 26.56, 34.29, 31.03, 36.13, 29.06, 28.08, 30.22, 32.09, 32.16, 29.09, 30.94, 27.84, 31.53, 29.97, 27.3, 29.09, 34.8, 33.7, 32.29, 29.05, 28.79, 30.18, 26.4, 28.47, 29.1, 44.1, 25.41, 29.0, 28.75, 30.53, 33.2, 36.59, 34.27, 29.0, 32.74, 29.48, 32.4, 25.95, 31.11, 34.68, 30.38, 34.44, 25.34, 33.01, 25.46, 30.29, 30.11, 28.56, 29.57, 35.63, 30.25, 30.96, 28.96, 28.72, 34.4, 28.36, 32.16, 34.42, 32.37, 37.12, 28.82, 36.55, 33.62, 27.59, 33.76, 31.31, 29.1, 38.24, 25.92, 34.8, 30.14, 32.17, 28.94, 29.67, 23.52, 33.23, 26.04, 35.12, 34.93, 29.37, 25.9, 36.36, 32.52, 26.06, 27.02, 30.54, 26.2, 34.23, 27.45, 27.32, 30.05, 27.04, 23.6, 35.83, 32.45, 32.87, 25.84, 34.52, 27.58, 32.5, 33.9, 30.29, 30.64, 27.29, 29.35, 33.89, 33.16, 33.72, 37.69, 26.14, 20.65, 30.97, 32.2, 33.12, 21.89, 29.12, 27.46, 36.31, 33.56, 30.51, 25.99, 31.9] },
        { title: "Running", values: [30.7, 66.9, 60.7, 66.1, 56.8, 35.3, 53.0, 53.1, 49.3, 29.8, 42.1, 34.1, 56.6, 87.7, 46.7, 30.1, 78.9, 70.9, 54.7, 70.7, 24.9, 37.5, 33.0, 85.7, 42.3, 51.0, 28.5, 65.5, 20.4, 60.4, 65.6, 25.1, 64.0, 68.0, 69.6, 56.6, 89.7, 25.6, 65.2, 25.9, 32.9, 72.7, 60.3, 49.2, 43.8, 52.2, 75.7, 33.5, 72.5, 44.0, 88.6, 45.4, 30.3, 37.7, 46.6, 87.8, 31.9, 26.3, 70.7, 24.4, 49.0, 84.3, 50.4, 66.3, 46.0, 38.0, 71.5, 66.0, 34.5, 41.6, 39.2, 76.4, 60.7, 61.0, 71.6, 49.4, 53.5, 62.2, 66.9, 50.9, 53.6, 41.2, 33.7, 44.3, 68.4, 69.7, 80.7, 66.2, 29.4, 40.3, 55.3, 51.0, 49.2, 82.3, 52.4, 37.2, 81.8, 27.5, 40.7, 61.9, 83.2, 85.3, 20.7, 36.9, 71.4, 47.6, 32.5, 43.9, 35.7, 22.8, 48.8, 52.5, 68.9, 31.0, 44.4, 54.1, 50.8, 23.8, 24.4, 80.5, 32.9, 53.5, 28.3, 22.3, 24.4, 86.6, 59.6, 37.5, 28.2, 24.2, 39.8, 38.8, 27.1, 58.5, 77.2, 51.0, 77.9, 79.5, 33.2, 59.8, 30.2, 27.1, 64.9, 85.3, 57.3, 82.8, 88.1, 66.2, 39.4, 26.4, 34.0, 84.8, 47.9, 85.5, 47.4, 72.5, 20.2, 44.3, 82.8, 24.6, 44.9, 28.9, 71.1, 79.7, 23.4, 65.2, 73.3, 29.9, 30.7, 31.9, 70.9, 39.2, 68.6, 25.1, 71.8, 67.8, 50.0, 51.0, 83.0, 33.1, 49.5, 53.2, 31.4, 41.0, 31.6, 24.5, 81.1, 44.7, 45.6, 64.8, 33.3, 55.6, 74.5, 38.4, 31.7, 38.5, 88.1, 83.3, 69.0, 49.2, 42.0, 48.4, 30.3, 69.7, 25.8, 48.9, 76.6, 60.9, 79.7, 26.1, 71.9, 37.2, 60.8, 68.3, 83.9, 47.6, 56.7, 33.9, 66.4, 49.6, 70.7, 68.9, 32.2, 20.0, 72.1, 68.4, 48.5, 32.9, 59.6, 87.8, 81.3, 43.5, 51.0, 48.4, 70.1, 70.5, 44.6, 82.5, 48.9, 45.5, 28.3, 47.0, 35.8, 25.7, 70.6, 42.5, 48.3, 61.1, 48.9, 56.5, 72.7, 48.0, 65.9, 57.5, 83.9, 51.5, 45.5, 35.6, 81.7, 69.6, 44.6, 69.9, 30.8, 63.1, 27.6, 29.5, 63.4, 89.3, 61.4, 27.8, 42.4, 66.6, 56.5, 23.6, 23.4, 86.6, 85.4, 49.9, 35.8, 85.6, 55.4, 51.6, 25.0, 48.6, 42.8, 31.8, 78.8, 85.8, 51.7, 85.5, 40.2, 21.0, 29.1, 34.9, 36.0, 26.6, 55.5, 76.2, 53.2, 69.7, 21.9, 32.5, 53.7, 64.2, 41.0, 78.5, 31.9, 79.4, 26.0, 23.2, 32.8, 89.1, 86.7, 63.7, 33.4, 41.9, 51.8, 37.0, 87.8, 74.9, 59.7, 38.5, 76.8, 53.6, 68.1, 35.6, 45.7, 45.3, 85.0, 54.8, 84.3, 39.7, 24.1, 65.9, 46.1, 66.0, 37.3, 73.4, 38.2, 31.3, 60.3, 70.1, 70.5, 36.3, 25.0, 65.9, 22.2, 21.2, 38.6, 77.1, 83.1, 88.1, 44.8, 30.3, 79.9, 21.3, 21.9, 46.7, 27.8, 26.6, 39.8, 60.8, 72.4, 78.7, 62.5, 25.6, 37.1, 87.5, 73.9, 44.3, 87.4, 41.0, 87.9, 47.2, 57.2, 64.5, 81.0, 30.8, 58.7, 80.2, 73.1, 48.1, 49.2, 52.9, 48.8, 74.3, 42.8, 51.9, 21.6, 54.2, 87.4, 84.7, 29.6, 71.1, 43.7, 59.0, 59.6, 58.0, 84.8, 49.9, 31.3, 48.3, 36.0, 64.4, 74.8, 52.8, 62.3, 37.4, 22.1, 76.8, 79.9, 72.3, 30.1, 86.4, 44.8, 77.3, 75.1, 72.2, 59.3, 21.0, 57.9, 46.3, 62.4, 36.8, 37.6, 51.4, 34.6, 21.0, 68.1, 82.7, 51.3, 31.8, 77.7, 79.8, 69.7, 24.8, 62.0, 82.3, 36.9, 89.5, 64.1, 73.6, 60.9, 79.0, 78.4, 36.3, 46.3, 35.9, 77.0, 80.6, 46.7, 56.8, 65.4, 56.7, 83.9, 83.6, 83.2, 88.9, 85.5, 38.9, 32.0, 68.5, 61.3, 35.4, 46.9, 39.9, 60.5, 44.2, 41.5, 20.2, 40.1, 26.9, 63.4, 33.2, 67.9, 40.5, 47.8, 69.0, 88.7, 51.8, 51.8, 67.0, 64.4, 87.3, 83.5, 29.9, 59.5, 81.5, 70.1, 57.1, 57.6, 88.9, 75.3, 64.3, 57.9, 31.4, 46.8, 85.4, 72.1, 61.0, 70.2, 24.8, 21.9, 53.6, 67.2, 44.7, 81.0, 62.0, 56.8, 55.4, 29.4, 47.9, 56.6, 32.0, 28.2, 62.9, 68.4, 25.5, 31.1, 32.5] },
      ]),
  },
  {
    id: 'mvHealing',
    label: 'Time to healing, two dressings',
    description: 'Invented times to healing for 240 wounds, some still unhealed when last seen. The shape bends, so try Flexible survival curve.',
    build: () =>
      makeMultivarTable('Wound healing', [
        { title: "Time", values: [4.94, 23.78, 1.09, 9.72, 0.57, 21.17, 0.72, 37.62, 16.3, 15.75, 27.96, 8.73, 2.19, 10.3, 26.57, 5.01, 9.03, 17.76, 19.09, 1.61, 24.75, 0.84, 10.75, 7.81, 22.52, 25.96, 2.68, 19.78, 3.07, 30.41, 1.15, 26.08, 8.03, 37.05, 0.83, 1.27, 17.93, 7.21, 1.35, 34.14, 11.84, 10.12, 14.57, 27.34, 1.95, 11.9, 0.33, 35.09, 8.19, 2.72, 26.16, 5.64, 6.54, 10.74, 24.32, 29.24, 18.04, 1.3, 20.7, 36.28, 5.12, 15.75, 24.16, 33.6, 6.18, 4.89, 2.85, 5.19, 21.3, 6.67, 18.75, 5.83, 28.7, 14.24, 24.38, 30.44, 0.64, 27.3, 2.68, 39.45, 4.75, 26.37, 4.87, 4.17, 21.32, 6.7, 25.08, 29.31, 25.73, 23.98, 0.11, 30.08, 0.1, 2.27, 19.32, 19.69, 17.01, 18.98, 21.36, 23.56, 26.68, 14.54, 26.3, 21.39, 1.99, 28.96, 25.16, 5.47, 44.78, 23.54, 22.82, 31.62, 6.04, 7.19, 5.0, 2.97, 3.15, 32.87, 13.78, 32.75, 24.04, 6.98, 26.56, 29.22, 6.01, 5.29, 8.86, 38.41, 23.13, 33.83, 0.19, 4.65, 8.49, 5.66, 2.44, 0.01, 22.57, 39.15, 23.54, 9.41, 0.38, 16.68, 0.95, 35.52, 24.3, 14.58, 7.61, 19.6, 4.44, 2.94, 18.87, 34.05, 0.59, 36.92, 0.82, 6.0, 1.5, 7.04, 19.63, 0.27, 23.54, 19.37, 19.38, 33.72, 20.54, 26.27, 17.32, 18.04, 8.22, 34.43, 0.18, 1.48, 22.71, 5.6, 1.28, 10.64, 0.13, 29.0, 2.61, 32.0, 4.88, 19.31, 21.2, 8.5, 0.22, 0.67, 3.14, 9.38, 17.82, 34.78, 19.72, 0.52, 22.56, 1.63, 3.69, 3.55, 0.24, 27.51, 24.25, 7.41, 0.21, 13.09, 25.88, 2.93, 22.88, 7.42, 0.47, 6.43, 0.21, 33.11, 22.2, 33.58, 16.59, 13.52, 0.62, 26.89, 25.68, 30.52, 2.92, 0.53, 1.21, 15.88, 3.74, 28.66, 14.89, 37.8, 13.92, 6.63, 8.27, 30.25, 9.67, 0.02, 4.11, 35.31, 0.92, 15.46, 21.45, 5.71, 25.81, 3.71] },
        { title: "Event", values: [0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 0, 1, 1, 1, 0, 0, 1, 0, 1, 0] },
        { title: "Group", values: ["Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing", "Standard dressing", "New dressing"] },
      ]),
  },
  {
    id: 'mvWards',
    label: 'Time to recovery across 18 wards',
    description: 'Invented recovery times for two operations in 18 wards. Try Survival in clusters.',
    build: () =>
      makeMultivarTable('Recovery by ward', [
        { title: "Time", values: [25.84, 8.12, 8.17, 14.33, 6.28, 18.03, 7.59, 61.04, 5.86, 2.92, 15.73, 22.11, 7.03, 27.82, 14.44, 4.39, 7.51, 31.82, 5.5, 3.31, 23.2, 20.57, 9.93, 12.19, 8.87, 4.05, 5.14, 13.36, 31.53, 4.29, 2.6, 5.7, 3.91, 23.23, 18.54, 6.38, 18.74, 8.48, 2.88, 20.9, 4.23, 5.47, 7.34, 9.13, 4.83, 20.91, 8.93, 6.48, 0.54, 4.74, 11.15, 26.16, 4.48, 27.55, 16.74, 27.42, 10.91, 42.7, 17.04, 64.85, 20.21, 60.93, 25.57, 30.58, 18.2, 27.48, 10.69, 0.36, 11.06, 1.87, 3.69, 2.41, 11.33, 4.96, 0.1, 5.03, 5.44, 4.72, 2.44, 3.63, 17.78, 0.15, 11.91, 17.61, 0.35, 16.9, 1.4, 3.54, 18.4, 8.86, 1.13, 4.69, 2.16, 5.82, 0.32, 14.46, 11.99, 2.77, 1.38, 15.61, 5.29, 13.02, 12.15, 18.26, 13.6, 11.46, 5.43, 14.69, 8.44, 25.87, 4.38, 6.66, 10.17, 4.85, 12.03, 13.62, 12.57, 16.36, 22.71, 7.57, 1.76, 5.24, 0.55, 6.47, 5.14, 5.89, 2.3, 9.92, 4.19, 7.59, 2.16, 18.96, 7.86, 7.55, 5.79, 4.2, 1.14, 13.87, 4.31, 8.82, 11.04, 2.5, 9.14, 20.71, 23.61, 23.09, 0.75, 7.03, 14.22, 3.69, 1.87, 8.25, 6.79, 27.69, 7.16, 45.53, 28.06, 11.15, 23.99, 17.5, 30.58, 32.72, 12.09, 46.36, 36.16, 10.16, 18.58, 15.88, 16.07, 22.23, 2.76, 11.35, 38.11, 8.05, 11.73, 35.36, 12.99, 30.25, 11.32, 4.9, 13.37, 11.99, 11.41, 7.14, 7.07, 15.5, 5.08, 26.14, 9.56, 51.2, 1.82, 11.99, 1.4, 11.52, 16.22, 0.89, 27.57, 10.72, 36.25, 20.33, 23.8, 48.64, 3.8, 21.08, 18.98, 76.32, 16.23, 64.92, 2.59, 20.32, 33.09, 11.74, 12.16, 15.73, 12.8, 23.21, 6.34, 9.59, 16.21, 24.49, 29.88, 14.65, 9.78, 18.77, 2.22, 32.37, 8.28, 13.75, 42.99, 59.32, 3.12, 6.27, 25.61, 0.36, 13.99, 12.8, 19.59, 23.41, 1.01, 4.02, 8.14, 8.74, 10.68, 31.17, 36.22, 7.64, 19.48, 27.65, 5.62, 16.11, 5.29, 13.59, 9.31, 8.87, 24.34, 35.3, 1.78, 18.44, 3.39, 66.85, 8.3, 3.69, 7.91, 2.45, 0.02, 18.79, 4.76, 11.63, 25.39, 11.89, 5.41, 11.05, 3.23, 4.52, 1.34, 5.62, 13.26, 12.82, 8.81, 11.29, 11.77, 30.7, 10.92, 4.01, 3.67, 5.49, 5.89, 3.84] },
        { title: "Event", values: [1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1] },
        { title: "Group", values: ["Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole", "Open", "Keyhole"] },
        { title: "Cluster", values: ["Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 1", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 2", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 3", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 4", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 5", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 6", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 7", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 8", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 9", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 10", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 11", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 12", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 13", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 14", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 15", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 16", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 17", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18", "Ward 18"] },
      ]),
  },
  {
    id: 'mvFactors',
    label: 'Training, confidence and quality of care',
    description: 'Invented scores from 180 staff: three measures each of training, confidence and quality of care. Try Factors you cannot measure.',
    build: () =>
      makeMultivarTable('Staff survey', [
        { title: "Hours taught", values: [42.15, 52.42, 55.74, 58.49, 33.15, 52.81, 60.42, 35.78, 27.97, 36.85, 44.26, 64.04, 67.47, 44.85, 33.92, 61.73, 60.26, 51.08, 47.08, 41.27, 48.51, 48.87, 41.17, 65.38, 63.49, 52.73, 37.73, 52.54, 69.76, 51.03, 39.37, 52.84, 40.31, 52.66, 48.89, 64.83, 37.24, 55.4, 36.4, 43.79, 48.06, 58.7, 46.23, 69.76, 36.69, 52.63, 55.22, 44.5, 58.38, 53.13, 53.73, 35.41, 48.0, 43.27, 37.27, 40.63, 39.72, 60.38, 36.66, 53.8, 55.93, 56.05, 60.51, 51.37, 60.33, 51.15, 60.99, 63.4, 40.61, 48.2, 44.32, 41.26, 56.12, 50.78, 51.04, 56.0, 52.46, 56.81, 30.14, 39.48, 42.74, 58.49, 48.85, 39.85, 53.73, 29.52, 50.71, 53.0, 66.35, 47.67, 54.88, 34.48, 60.76, 50.42, 64.71, 38.35, 49.8, 45.18, 34.21, 45.1, 45.74, 43.62, 32.41, 58.54, 47.05, 42.04, 47.84, 53.44, 51.57, 51.8, 51.17, 58.03, 43.93, 58.78, 43.52, 61.62, 55.31, 60.1, 63.32, 33.88, 51.26, 71.7, 45.32, 33.91, 59.15, 56.04, 35.49, 35.51, 59.09, 41.86, 52.59, 45.09, 59.72, 36.38, 45.77, 44.44, 62.88, 61.88, 42.14, 55.01, 50.3, 64.19, 35.76, 45.04, 54.96, 35.29, 62.14, 62.36, 39.09, 48.35, 63.08, 47.02, 47.07, 53.15, 43.42, 41.75, 50.15, 48.89, 48.33, 41.27, 44.74, 60.24, 63.83, 67.37, 45.86, 53.02, 53.87, 37.44, 45.7, 48.95, 29.36, 46.57, 43.68, 36.2, 51.34, 54.85, 57.51, 39.06, 49.75, 38.31] },
        { title: "Courses done", values: [30.77, 60.77, 48.39, 60.16, 45.5, 56.4, 54.34, 47.39, 47.58, 22.55, 53.59, 67.67, 58.54, 44.94, 46.71, 70.27, 45.39, 54.61, 41.52, 60.85, 53.93, 63.71, 49.94, 50.21, 46.44, 52.22, 50.8, 45.98, 65.18, 47.85, 45.32, 50.43, 54.41, 55.85, 80.31, 54.86, 34.89, 51.54, 31.2, 40.31, 60.31, 64.36, 47.49, 50.17, 41.7, 44.82, 53.06, 51.96, 44.51, 46.18, 39.86, 40.97, 50.63, 42.12, 42.18, 40.84, 26.41, 50.61, 47.31, 40.76, 61.66, 55.03, 38.55, 54.92, 57.51, 55.56, 69.8, 58.04, 47.08, 41.43, 46.69, 50.44, 55.42, 49.84, 51.77, 65.4, 40.35, 51.47, 45.58, 38.5, 40.67, 45.56, 41.15, 40.96, 53.43, 31.23, 45.22, 62.24, 67.9, 47.04, 45.99, 33.86, 62.47, 48.55, 52.2, 44.46, 60.34, 47.12, 38.99, 42.76, 41.46, 38.64, 37.68, 57.73, 56.87, 52.85, 52.1, 44.18, 55.1, 61.22, 50.27, 55.57, 48.36, 40.39, 44.03, 56.27, 46.16, 61.51, 52.11, 38.95, 40.31, 70.4, 49.69, 36.94, 57.78, 68.91, 39.88, 46.77, 44.17, 53.22, 45.9, 41.95, 57.29, 39.57, 53.63, 43.5, 53.14, 53.46, 45.28, 64.92, 54.83, 51.07, 31.93, 47.71, 52.2, 34.76, 48.92, 47.02, 48.12, 63.12, 53.35, 35.24, 38.21, 56.31, 59.28, 46.94, 54.67, 63.67, 59.26, 41.13, 39.53, 49.42, 49.06, 47.97, 52.25, 40.66, 64.36, 22.93, 65.41, 37.99, 42.33, 43.5, 41.46, 36.25, 51.58, 44.19, 60.89, 38.21, 54.08, 31.17] },
        { title: "Supervised shifts", values: [40.87, 37.45, 50.1, 53.21, 45.69, 47.5, 56.02, 40.16, 43.38, 38.13, 45.09, 67.62, 55.08, 49.42, 44.0, 64.96, 63.72, 42.45, 48.53, 54.08, 53.95, 53.55, 47.52, 45.7, 50.43, 47.4, 46.11, 51.02, 53.06, 54.8, 52.47, 49.06, 40.6, 40.82, 60.34, 58.7, 47.04, 64.91, 41.52, 42.56, 41.89, 60.41, 53.7, 63.71, 33.56, 58.17, 53.15, 41.69, 61.83, 47.8, 37.1, 32.44, 44.36, 58.45, 49.51, 35.25, 45.53, 57.88, 57.44, 36.15, 56.38, 51.85, 39.85, 51.26, 59.19, 57.37, 57.46, 50.31, 59.08, 46.33, 51.89, 45.62, 51.98, 47.3, 60.34, 59.45, 46.2, 51.23, 42.69, 47.43, 41.66, 44.59, 49.16, 41.08, 35.28, 27.72, 51.12, 49.75, 61.52, 44.02, 57.63, 39.27, 36.95, 42.97, 36.9, 37.29, 46.36, 50.02, 44.34, 46.87, 39.14, 38.22, 38.01, 56.51, 45.33, 57.81, 48.04, 44.96, 50.82, 51.38, 52.78, 65.54, 42.64, 61.48, 47.0, 53.81, 49.98, 74.31, 60.88, 45.65, 39.93, 72.74, 43.09, 31.33, 49.89, 51.7, 30.83, 42.68, 58.04, 51.58, 51.41, 52.01, 64.85, 50.89, 52.83, 57.3, 56.92, 56.56, 38.36, 52.23, 61.54, 52.58, 28.32, 47.31, 52.25, 40.32, 58.03, 43.54, 42.03, 44.62, 51.26, 46.42, 47.09, 37.94, 42.24, 50.02, 50.89, 52.43, 69.48, 37.7, 44.99, 64.35, 48.58, 53.69, 50.4, 45.99, 48.36, 41.77, 56.06, 55.27, 45.12, 47.48, 42.26, 37.63, 51.85, 43.12, 66.06, 46.22, 45.93, 35.5] },
        { title: "Feels ready", values: [40.27, 53.51, 58.86, 46.92, 43.28, 69.34, 49.86, 47.49, 50.47, 52.22, 48.2, 46.88, 66.37, 26.97, 54.2, 77.19, 55.25, 44.28, 54.42, 41.94, 52.03, 55.48, 49.27, 56.69, 58.5, 51.49, 39.69, 47.29, 45.15, 56.37, 47.49, 53.37, 41.77, 52.1, 54.44, 51.87, 44.15, 46.56, 40.82, 53.91, 28.34, 67.84, 50.43, 59.93, 40.57, 53.65, 62.84, 40.46, 42.08, 44.22, 38.32, 49.31, 46.69, 59.6, 47.35, 41.52, 37.14, 53.19, 51.24, 46.04, 58.96, 65.93, 47.36, 49.11, 55.62, 58.29, 78.35, 48.0, 52.21, 56.82, 55.12, 32.15, 58.58, 45.53, 55.36, 64.81, 42.82, 47.62, 47.79, 63.02, 36.83, 57.25, 43.1, 43.8, 55.79, 30.33, 43.07, 53.73, 59.64, 39.07, 52.44, 47.85, 58.29, 38.33, 46.66, 30.26, 37.73, 43.04, 43.22, 43.6, 49.94, 31.3, 40.57, 54.99, 45.02, 33.24, 64.49, 49.39, 58.2, 52.79, 52.5, 46.47, 54.37, 66.96, 41.38, 39.33, 53.03, 52.36, 57.12, 27.48, 41.83, 52.99, 47.29, 37.91, 52.31, 42.77, 51.92, 43.25, 53.38, 31.63, 42.71, 57.78, 56.03, 34.42, 45.79, 44.89, 52.46, 58.47, 51.12, 64.46, 55.43, 63.38, 38.19, 41.75, 44.6, 54.7, 45.51, 39.58, 32.54, 47.31, 42.87, 53.8, 57.62, 56.37, 64.02, 58.81, 46.34, 53.71, 51.43, 45.23, 42.31, 61.73, 62.57, 52.9, 41.65, 46.59, 56.73, 60.73, 42.05, 52.31, 49.6, 48.73, 73.31, 36.06, 48.42, 46.27, 52.2, 38.52, 58.12, 53.96] },
        { title: "Asks for help less", values: [33.44, 51.16, 55.96, 49.25, 54.85, 66.44, 57.83, 46.89, 40.25, 57.2, 53.75, 57.04, 56.02, 32.21, 56.54, 94.28, 68.19, 39.69, 46.6, 41.37, 56.0, 54.15, 51.55, 51.42, 47.26, 57.28, 41.81, 52.37, 54.25, 53.61, 41.96, 34.67, 45.98, 73.44, 69.53, 49.77, 40.7, 58.79, 33.43, 52.58, 29.84, 50.17, 50.3, 60.33, 43.15, 48.83, 51.71, 53.49, 43.08, 52.64, 42.47, 32.67, 35.02, 79.49, 50.16, 34.42, 31.32, 52.64, 48.09, 61.24, 63.4, 49.46, 43.43, 47.31, 45.62, 58.01, 75.49, 59.99, 60.8, 57.03, 59.9, 38.03, 48.97, 46.53, 64.65, 60.75, 47.38, 36.5, 52.28, 67.88, 45.45, 54.26, 32.22, 38.07, 62.27, 37.86, 36.0, 64.69, 60.91, 32.88, 48.83, 49.54, 66.72, 43.76, 56.76, 31.11, 39.7, 45.05, 38.38, 36.86, 41.03, 35.72, 49.27, 59.07, 55.41, 38.84, 62.67, 49.2, 58.57, 59.46, 54.24, 57.13, 40.66, 69.58, 31.28, 41.01, 41.77, 66.24, 46.19, 34.8, 39.9, 50.92, 39.63, 40.15, 35.23, 43.02, 51.96, 39.65, 57.15, 39.61, 50.77, 42.98, 62.88, 41.27, 35.97, 39.91, 50.83, 49.49, 49.16, 43.1, 54.42, 68.58, 36.89, 33.21, 50.78, 54.35, 50.06, 48.44, 41.14, 51.36, 58.57, 49.66, 57.44, 48.47, 59.01, 52.47, 60.61, 47.26, 45.37, 48.04, 48.01, 67.63, 78.85, 50.15, 46.02, 46.5, 49.38, 38.39, 50.13, 54.51, 46.06, 59.06, 62.61, 49.61, 49.72, 41.57, 58.17, 47.33, 62.96, 44.98] },
        { title: "Handles surprises", values: [46.38, 53.26, 63.25, 43.98, 48.07, 52.58, 56.09, 48.98, 52.8, 63.58, 43.3, 56.36, 50.97, 42.47, 48.71, 74.25, 48.62, 45.66, 50.79, 48.0, 40.07, 53.07, 60.83, 36.15, 49.98, 55.55, 45.05, 40.8, 48.85, 60.11, 35.18, 48.26, 58.84, 59.21, 60.26, 62.85, 44.61, 52.56, 40.1, 56.24, 29.13, 58.18, 47.51, 55.86, 38.95, 65.33, 60.03, 57.8, 37.77, 47.55, 47.42, 50.77, 46.3, 62.97, 50.58, 32.29, 35.71, 56.84, 43.65, 38.86, 49.03, 53.22, 39.41, 50.65, 37.37, 47.16, 76.7, 48.1, 66.44, 50.9, 71.9, 49.33, 44.26, 50.17, 51.97, 56.5, 46.51, 51.37, 46.41, 66.54, 45.65, 67.54, 40.1, 41.73, 50.45, 55.63, 45.55, 60.45, 64.39, 45.36, 57.64, 32.35, 52.69, 49.26, 49.15, 28.99, 32.35, 51.17, 47.14, 39.15, 35.86, 40.07, 38.88, 54.97, 54.52, 35.21, 54.48, 58.51, 48.69, 68.47, 41.95, 51.87, 56.43, 63.6, 26.35, 47.19, 47.32, 64.14, 53.07, 44.82, 37.39, 56.15, 55.3, 50.99, 45.49, 47.05, 43.83, 58.31, 54.91, 38.82, 40.85, 47.29, 64.22, 54.29, 47.79, 47.77, 57.4, 60.12, 52.93, 54.39, 53.94, 58.95, 36.24, 42.84, 47.33, 56.24, 51.27, 52.23, 42.84, 38.14, 56.85, 51.45, 52.96, 58.27, 56.78, 50.87, 55.44, 52.67, 48.62, 42.17, 41.54, 56.93, 65.6, 52.81, 44.25, 42.23, 55.53, 51.37, 49.48, 44.29, 52.3, 59.88, 50.12, 53.78, 50.12, 47.05, 45.15, 54.84, 54.45, 53.22] },
        { title: "Checklist followed", values: [54.44, 53.93, 61.7, 47.33, 40.08, 70.06, 53.37, 29.56, 57.01, 42.24, 49.08, 58.64, 64.2, 46.09, 43.92, 71.58, 58.81, 49.18, 45.72, 55.44, 48.5, 59.35, 55.13, 57.11, 55.69, 53.73, 58.87, 38.31, 40.69, 39.89, 58.66, 54.82, 47.34, 55.72, 65.29, 45.89, 35.12, 42.85, 48.12, 53.13, 39.47, 60.03, 44.81, 44.2, 43.51, 60.02, 63.88, 44.82, 43.52, 57.53, 60.7, 52.91, 30.15, 56.5, 52.03, 52.61, 31.02, 58.29, 46.34, 50.17, 40.72, 50.86, 47.59, 43.5, 42.73, 43.2, 65.89, 53.38, 59.88, 55.58, 61.1, 32.3, 38.3, 47.09, 60.93, 54.56, 39.95, 57.22, 65.64, 49.82, 57.05, 52.82, 43.86, 50.47, 51.65, 51.88, 54.98, 66.61, 48.97, 57.07, 50.23, 28.69, 48.72, 37.35, 47.36, 62.0, 37.23, 58.91, 47.02, 54.11, 55.1, 34.89, 32.76, 56.94, 53.27, 42.08, 32.93, 59.39, 72.59, 53.87, 32.2, 50.06, 47.67, 52.6, 50.18, 57.63, 48.9, 52.1, 48.25, 58.39, 40.11, 54.88, 22.57, 53.02, 57.14, 41.19, 45.01, 48.92, 58.41, 44.68, 45.23, 48.53, 37.4, 23.6, 59.06, 57.99, 83.58, 56.38, 51.9, 46.51, 46.96, 55.06, 58.64, 52.98, 33.39, 45.97, 52.66, 41.05, 43.92, 42.91, 48.71, 44.27, 52.36, 55.28, 57.61, 50.28, 36.51, 50.7, 53.95, 40.08, 27.15, 59.88, 67.83, 48.3, 30.48, 45.43, 59.84, 28.09, 53.26, 57.52, 47.79, 43.03, 44.33, 38.58, 45.09, 48.74, 49.4, 33.29, 52.69, 50.54] },
        { title: "Errors avoided", values: [47.39, 54.76, 56.07, 35.71, 34.69, 53.52, 48.77, 34.22, 53.86, 40.01, 47.49, 49.49, 51.43, 38.15, 41.37, 73.78, 65.1, 48.63, 36.74, 61.54, 35.86, 55.07, 54.96, 59.02, 51.17, 49.36, 50.65, 29.26, 44.77, 54.99, 58.44, 52.13, 57.6, 63.93, 75.5, 44.72, 30.28, 35.53, 44.24, 45.57, 46.03, 65.84, 42.08, 49.11, 24.13, 51.78, 58.33, 49.26, 44.28, 45.92, 53.76, 45.09, 34.45, 42.01, 59.2, 42.37, 42.14, 57.9, 42.38, 52.24, 40.57, 35.79, 53.37, 52.56, 51.09, 38.04, 61.47, 49.27, 48.93, 54.68, 47.48, 40.54, 35.06, 38.6, 63.64, 62.55, 29.15, 52.13, 62.84, 65.1, 50.08, 54.4, 26.72, 55.5, 47.59, 41.2, 60.57, 60.54, 56.69, 48.78, 36.94, 24.67, 55.04, 48.15, 26.81, 55.42, 47.93, 67.95, 45.63, 48.85, 45.16, 35.42, 34.88, 58.23, 52.6, 46.59, 43.67, 57.34, 57.02, 61.15, 39.94, 53.45, 50.87, 45.19, 47.76, 44.19, 46.48, 51.12, 45.97, 51.19, 39.84, 53.78, 26.89, 46.25, 60.45, 44.26, 45.79, 59.02, 53.72, 45.08, 42.71, 37.46, 52.09, 37.24, 52.58, 49.02, 64.29, 54.71, 49.98, 42.69, 46.09, 58.63, 54.78, 47.51, 32.84, 60.98, 51.93, 50.23, 41.65, 41.71, 60.83, 62.99, 48.7, 46.71, 53.75, 55.74, 32.86, 48.48, 60.93, 31.27, 49.93, 57.2, 72.35, 55.18, 47.05, 48.49, 50.76, 23.54, 59.76, 47.18, 47.9, 36.98, 57.13, 37.28, 40.61, 49.38, 63.34, 29.34, 55.36, 48.77] },
        { title: "Patients satisfied", values: [51.43, 53.61, 57.53, 39.81, 54.45, 64.34, 51.29, 30.12, 56.08, 49.51, 31.85, 57.62, 60.3, 55.73, 55.7, 61.15, 64.9, 49.86, 50.46, 45.22, 42.04, 55.11, 31.43, 58.36, 52.8, 58.24, 50.87, 36.14, 39.36, 47.47, 55.65, 46.43, 49.77, 51.32, 62.27, 59.8, 51.14, 46.58, 51.41, 40.01, 35.42, 59.28, 37.19, 48.17, 39.6, 52.43, 63.18, 52.08, 49.43, 57.29, 52.84, 38.54, 39.44, 46.65, 53.34, 41.53, 29.42, 59.31, 49.85, 63.46, 54.28, 40.4, 38.31, 49.65, 51.22, 55.55, 69.18, 54.78, 45.94, 54.18, 42.71, 35.6, 40.67, 35.97, 69.7, 66.29, 42.08, 49.45, 62.61, 58.09, 47.94, 54.99, 41.09, 46.88, 35.89, 44.64, 62.24, 77.26, 48.11, 55.4, 56.2, 31.97, 41.04, 48.03, 48.31, 48.34, 63.48, 52.97, 38.92, 56.81, 43.34, 47.26, 29.67, 56.36, 49.22, 45.71, 45.0, 52.82, 59.25, 64.47, 39.54, 43.13, 52.23, 61.18, 44.83, 57.87, 51.19, 53.64, 44.38, 54.86, 31.52, 52.42, 35.08, 44.53, 54.16, 33.86, 46.42, 52.37, 48.67, 38.07, 35.16, 50.84, 39.14, 49.65, 40.94, 47.71, 67.99, 49.34, 49.2, 31.81, 44.13, 54.62, 64.99, 43.01, 43.66, 64.21, 55.62, 48.42, 63.29, 37.94, 67.64, 54.09, 57.58, 55.79, 64.13, 46.99, 34.67, 49.61, 58.56, 32.35, 53.69, 64.8, 71.2, 51.39, 44.64, 40.33, 69.54, 37.92, 40.47, 47.8, 53.25, 44.44, 70.25, 35.7, 50.49, 41.25, 57.87, 43.93, 48.41, 45.16] },
      ]),
  },
  {
    id: 'mvPlateRead',
    label: 'A 96-well plate as it was read',
    description: 'An invented reading for every well of a 96-well plate, with the treatment in each. Try Is it the treatment, or where the well sits?',
    build: () =>
      makeMultivarTable('Plate reading', [
        { title: 'Row', values: ["A", "A", "A", "A", "A", "A", "A", "A", "A", "A", "A", "A", "B", "B", "B", "B", "B", "B", "B", "B", "B", "B", "B", "B", "C", "C", "C", "C", "C", "C", "C", "C", "C", "C", "C", "C", "D", "D", "D", "D", "D", "D", "D", "D", "D", "D", "D", "D", "E", "E", "E", "E", "E", "E", "E", "E", "E", "E", "E", "E", "F", "F", "F", "F", "F", "F", "F", "F", "F", "F", "F", "F", "G", "G", "G", "G", "G", "G", "G", "G", "G", "G", "G", "G", "H", "H", "H", "H", "H", "H", "H", "H", "H", "H", "H", "H"] },
        { title: 'Column', values: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"] },
        { title: 'Value', values: [1.116, 1.155, 1.075, 1.123, 1.185, 1.16, 1.168, 1.183, 1.178, 1.191, 1.26, 1.275, 1.114, 0.995, 0.906, 0.983, 1.007, 1.063, 1.015, 0.997, 1.046, 1.031, 1.064, 1.288, 1.121, 0.932, 0.966, 0.975, 0.947, 0.946, 1.05, 1.041, 1.041, 1.055, 1.109, 1.264, 1.099, 0.979, 0.977, 1.021, 1.035, 0.973, 0.963, 0.945, 1.065, 0.938, 1.109, 1.165, 1.113, 0.949, 1.02, 0.985, 0.911, 1.009, 0.908, 0.993, 0.98, 1.008, 0.986, 1.301, 1.11, 0.884, 0.887, 0.984, 1.017, 0.968, 0.988, 0.995, 1.048, 1.067, 1.096, 1.272, 1.123, 0.87, 1.017, 0.923, 1.009, 0.91, 0.98, 0.995, 1.021, 1.025, 0.999, 1.232, 1.186, 1.095, 1.123, 1.127, 1.206, 1.193, 1.147, 1.213, 1.249, 1.222, 1.312, 1.247] },
        { title: 'Treatment', values: ["Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C", "Vehicle", "Compound A", "Compound B", "Compound C"] },
      ]),
  },
  {
    id: 'mvCompeting',
    label: 'Competing risks: relapse or death, two treatments',
    description: 'Months to relapse (code 1) or death without relapse (code 2) for 120 invented patients; 0 = still in follow-up. Try Competing risks.',
    build: () =>
      makeMultivarTable('Relapse', [
        { title: 'Months', values: [7.4, 21.5, 5.2, 22.5, 1.2, 15.0, 18.2, 3.3, 3.6, 8.5, 1.8, 4.7, 9.2, 26.9, 21.6, 11.4, 23.5, 0.5, 12.8, 13.7, 4.8, 1.4, 8.3, 1.4, 4.8, 4.4, 13.6, 8.4, 0.7, 5.2, 12.5, 1.8, 5.4, 7.8, 4.9, 23.8, 8.6, 11.5, 14.5, 16.0, 1.6, 8.9, 15.7, 5.5, 4.7, 15.2, 3.9, 4.5, 5.8, 13.9, 10.1, 14.6, 5.1, 13.6, 1.8, 3.5, 5.2, 8.6, 14.6, 15.9, 0.8, 0.3, 16.4, 26.4, 6.0, 14.7, 9.8, 15.2, 0.4, 28.1, 19.7, 22.9, 7.7, 6.1, 6.3, 20.5, 2.6, 1.2, 17.4, 6.6, 3.9, 28.4, 7.1, 6.8, 28.6, 10.4, 6.6, 5.5, 5.8, 0.9, 5.9, 10.8, 2.6, 21.0, 20.2, 4.7, 6.6, 5.8, 6.0, 2.3, 9.1, 1.4, 15.0, 13.1, 3.3, 27.3, 11.7, 6.6, 6.3, 3.9, 16.5, 6.7, 0.4, 7.4, 12.8, 10.9, 26.0, 20.9, 10.7, 5.1] },
        { title: 'Event', values: [0.0, 2.0, 0.0, 0.0, 2.0, 1.0, 0.0, 1.0, 2.0, 0.0, 1.0, 2.0, 1.0, 2.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 2.0, 1.0, 2.0, 2.0, 1.0, 0.0, 2.0, 2.0, 1.0, 0.0, 1.0, 2.0, 0.0, 1.0, 1.0, 0.0, 1.0, 2.0, 0.0, 1.0, 1.0, 0.0, 0.0, 2.0, 1.0, 1.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0, 2.0, 1.0, 2.0, 1.0, 1.0, 1.0, 2.0, 1.0, 2.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 1.0, 2.0, 0.0, 0.0, 1.0, 1.0, 0.0, 2.0, 2.0, 1.0, 2.0, 1.0, 2.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 2.0, 2.0, 2.0, 1.0, 2.0, 0.0, 2.0, 2.0, 2.0, 0.0, 1.0, 2.0, 1.0, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0, 2.0, 2.0, 2.0, 2.0, 0.0, 0.0, 0.0, 0.0, 2.0, 2.0] },
        { title: 'Treatment', values: ["Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New", "New"] },
      ]),
  },
  {
    id: 'mvRepeated',
    label: 'Repeated measures: 12 patients over 5 weeks',
    description: 'A symptom score each week for 12 invented patients on drug or placebo, one row per visit. Try a linear mixed model with a random slope for Week, or GEE.',
    build: () =>
      makeMultivarTable('Weekly scores', [
        { title: 'Patient', values: ['P01', 'P01', 'P01', 'P01', 'P01', 'P02', 'P02', 'P02', 'P02', 'P02', 'P03', 'P03', 'P03', 'P03', 'P03', 'P04', 'P04', 'P04', 'P04', 'P04', 'P05', 'P05', 'P05', 'P05', 'P05', 'P06', 'P06', 'P06', 'P06', 'P06', 'P07', 'P07', 'P07', 'P07', 'P07', 'P08', 'P08', 'P08', 'P08', 'P08', 'P09', 'P09', 'P09', 'P09', 'P09', 'P10', 'P10', 'P10', 'P10', 'P10', 'P11', 'P11', 'P11', 'P11', 'P11', 'P12', 'P12', 'P12', 'P12', 'P12'] },
        { title: 'Week', values: [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4] },
        { title: 'Treatment', values: ['Placebo', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Drug', 'Drug', 'Drug', 'Drug', 'Drug', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Drug', 'Drug', 'Drug', 'Drug', 'Drug', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Drug', 'Drug', 'Drug', 'Drug', 'Drug', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Drug', 'Drug', 'Drug', 'Drug', 'Drug', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Drug', 'Drug', 'Drug', 'Drug', 'Drug', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Placebo', 'Drug', 'Drug', 'Drug', 'Drug', 'Drug'] },
        { title: 'Score', values: [44.1, 41.9, 46.3, 49.9, 51.6, 36.2, 35.3, 44.6, 45.9, 48.4, 43.5, 46.1, 47.7, 47.6, 48.1, 40.2, 47.1, 49.9, 53.1, 56.1, 41.2, 47.1, 48.4, 51.8, 56.6, 39.9, 44.3, 48.0, 50.6, 53.9, 41.5, 44.7, 49.8, 53.2, 52.8, 41.9, 44.5, 45.4, 53.3, 55.4, 37.7, 40.4, 39.5, 48.0, 48.9, 38.7, 41.2, 44.2, 48.0, 48.0, 37.1, 37.5, 39.7, 41.3, 41.7, 40.3, 44.2, 48.0, 49.9, 52.7] },
      ]),
  },
  {
    id: 'mvSubgroups',
    label: 'Subgroups: hazard ratios with 95% CI',
    description: 'Invented hazard ratios of a trial in subgroups. Try the Forest plot graph.',
    build: () =>
      makeMultivarTable('Subgroups', [
        { title: 'Subgroup', values: ['All patients', 'Age < 65', 'Age 65 or more', 'Women', 'Men', 'Diabetes', 'No diabetes'] },
        { title: 'Hazard ratio', values: [0.78, 0.71, 0.86, 0.74, 0.81, 0.92, 0.72] },
        { title: 'Lower 95%', values: [0.66, 0.56, 0.68, 0.57, 0.65, 0.66, 0.58] },
        { title: 'Upper 95%', values: [0.92, 0.9, 1.09, 0.96, 1.01, 1.28, 0.89] },
      ]),
  },
  {
    id: 'mvDiagnostic',
    label: 'Two diagnostic tests on the same 50 patients',
    description: 'Disease (1) or not (0), with the results of two blood tests. Try Compare two ROC curves.',
    build: () =>
      makeMultivarTable('Diagnostic tests', [
        { title: 'Disease', values: [0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0] },
        { title: 'Test A', values: [10.7, 18.5, 22.9, 23.9, 24.9, 27.3, 26.0, 23.5, 25.0, 27.5, 13.5, 20.9, 25.9, 23.4, 21.8, 35.8, 23.8, 33.7, 23.7, 27.7, 12.9, 21.5, 24.8, 24.2, 16.2, 20.3, 32.1, 27.8, 24.0, 34.0, 11.1, 28.8, 13.9, 20.1, 23.7, 28.9, 25.9, 32.9, 15.7, 20.4, 13.5, 29.9, 27.9, 28.8, 23.0, 24.8, 16.3, 22.2, 26.0, 10.8] },
        { title: 'Test B', values: [24.8, 16.4, 26.1, 18.6, 22.3, 25.3, 35.6, 12.8, 26.6, 27.8, 20.8, 16.0, 23.9, 25.1, 18.0, 39.2, 18.1, 25.0, 30.3, 29.7, 27.7, 33.7, 16.0, 33.0, 20.7, 27.3, 35.3, 26.8, 25.2, 32.9, 9.6, 28.7, 11.6, 28.2, 15.4, 28.9, 32.7, 27.1, 17.6, 23.9, 12.2, 26.0, 25.7, 30.0, 31.0, 13.4, 6.2, 12.3, 21.2, 12.5] },
      ]),
  },

  {
    id: 'mvPlants',
    label: 'Plant growth: five measured variables',
    description: 'Height and leaf area of 30 plants with the water, light and nitrogen each received. Try multiple linear regression (height as the outcome), a correlation matrix or PCA.',
    build: () =>
      makeMultivarTable('Plant growth', [
        { title: 'Height (cm)', values: [31.9, 34.0, 29.6, 43.1, 32.8, 39.7, 41.5, 29.0, 35.3, 40.2, 43.8, 32.2, 25.3, 40.8, 41.7, 20.0, 46.2, 35.0, 31.3, 40.8, 37.4, 40.1, 35.3, 48.8, 39.4, 22.8, 38.8, 33.9, 29.5, 34.0] },
        { title: 'Leaf area (cm²)', values: [53, 52, 45, 67, 45, 70, 43, 48, 48, 53, 60, 45, 40, 47, 49, 31, 70, 50, 37, 62, 46, 60, 53, 72, 62, 36, 69, 57, 49, 50] },
        { title: 'Water (mL/week)', values: [134, 112, 251, 176, 281, 280, 251, 230, 213, 179, 284, 299, 107, 238, 184, 132, 270, 274, 117, 128, 208, 209, 145, 276, 201, 102, 261, 286, 121, 100] },
        { title: 'Light (h/day)', values: [4.6, 11.9, 6.1, 11.8, 4.1, 8.9, 8.7, 5.3, 5.5, 10.3, 7.8, 4.0, 5.9, 8.5, 11.2, 4.4, 10.9, 5.3, 10.5, 10.3, 6.9, 9.3, 10.8, 9.7, 9.2, 6.2, 10.9, 8.0, 5.3, 8.3] },
        { title: 'Nitrogen (mg)', values: [37, 11, 16, 59, 16, 15, 54, 39, 59, 47, 42, 30, 13, 52, 46, 13, 18, 38, 16, 58, 34, 13, 27, 53, 54, 14, 13, 15, 55, 43] },
      ]),
  },
  {
    id: 'mvQpcr',
    label: 'qPCR: target and two reference genes',
    description: 'Ct values of one target gene and two reference genes in 12 samples from three groups. Try qPCR relative expression (ΔΔCt) with Control as the control group.',
    build: () =>
      makeMultivarTable('qPCR Ct values', [
        { title: 'Group', values: ['Control', 'Control', 'Control', 'Control', 'Drug low', 'Drug low', 'Drug low', 'Drug low', 'Drug high', 'Drug high', 'Drug high', 'Drug high'] },
        { title: 'Target Ct', values: [23.55, 24.18, 23.73, 24.4, 23.04, 23.61, 22.93, 23.05, 21.8, 22.34, 21.57, 22.0] },
        { title: 'Ref A Ct', values: [18.09, 18.42, 17.8, 18.21, 17.58, 18.24, 17.74, 18.05, 17.96, 18.4, 18.12, 18.25] },
        { title: 'Ref B Ct', values: [21.49, 21.51, 20.68, 21.43, 20.36, 21.78, 21.1, 20.99, 21.24, 21.34, 21.05, 21.46] },
      ]),
  },
  {
    id: 'mvVisits',
    label: 'Repeated visits: heart rate and blood pressure',
    description: 'Eight people measured on four visits each. Try repeated-measures correlation: does blood pressure rise with heart rate within a person?',
    build: () =>
      makeMultivarTable('Repeated visits', [
        { title: 'Person', values: ['P1', 'P1', 'P1', 'P1', 'P2', 'P2', 'P2', 'P2', 'P3', 'P3', 'P3', 'P3', 'P4', 'P4', 'P4', 'P4', 'P5', 'P5', 'P5', 'P5', 'P6', 'P6', 'P6', 'P6', 'P7', 'P7', 'P7', 'P7', 'P8', 'P8', 'P8', 'P8'] },
        { title: 'Heart rate (bpm)', values: [74.1, 73.9, 71.8, 69.0, 59.4, 58.0, 64.8, 63.8, 64.6, 61.2, 61.4, 66.8, 69.4, 67.5, 72.1, 69.0, 73.2, 75.0, 79.3, 77.0, 77.9, 69.2, 74.5, 79.5, 57.6, 51.1, 58.1, 54.3, 62.2, 60.5, 62.5, 58.1] },
        { title: 'Systolic BP (mmHg)', values: [112.6, 116.4, 114.1, 108.8, 118.8, 121.4, 121.1, 118.9, 116.0, 115.9, 114.2, 123.0, 119.0, 115.7, 122.3, 120.2, 132.2, 132.8, 141.1, 136.4, 131.6, 126.8, 127.1, 134.6, 120.5, 111.2, 122.1, 107.8, 129.9, 122.1, 125.8, 122.0] },
      ]),
  },
  {
    id: 'mvLeaves',
    label: 'Leaves from three soil types',
    description: 'Leaf length, width and chlorophyll of 15 plants from each of three soil types. Try MANOVA or discriminant analysis.',
    build: () =>
      makeMultivarTable('Leaf measurements', [
        { title: 'Soil', values: ["Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Sandy", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Loam", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay"] },
        { title: 'Length (cm)', values: [5.3, 7.3, 5.8, 6.9, 7.2, 6.6, 5.6, 6.8, 6.5, 8.7, 7.1, 6.4, 7.0, 7.1, 5.8, 7.9, 7.0, 8.3, 6.9, 8.5, 7.6, 7.8, 6.2, 7.9, 7.8, 7.4, 6.8, 9.7, 5.8, 8.3, 5.4, 7.5, 8.4, 8.5, 6.6, 5.5, 4.9, 8.9, 7.0, 7.6, 8.5, 5.4, 6.1, 7.3, 8.0] },
        { title: 'Width (cm)', values: [1.7, 2.7, 2.6, 2.7, 2.6, 1.9, 1.8, 3.2, 1.8, 3.4, 1.5, 2.8, 2.4, 2.6, 2.1, 2.3, 1.9, 2.7, 2.3, 3.0, 2.8, 3.9, 2.2, 2.8, 2.7, 4.6, 2.4, 3.7, 2.1, 3.5, 3.8, 4.1, 3.6, 4.9, 3.5, 2.5, 3.2, 4.3, 2.7, 3.9, 3.7, 3.1, 2.0, 4.0, 4.3] },
        { title: 'Chlorophyll (SPAD)', values: [32.0, 29.6, 28.8, 29.9, 33.2, 27.4, 30.6, 31.5, 34.6, 27.6, 31.6, 36.1, 32.1, 31.4, 31.9, 35.2, 36.4, 44.7, 39.6, 33.9, 31.6, 36.0, 38.7, 38.1, 40.5, 43.8, 39.4, 39.0, 40.0, 38.0, 31.0, 31.2, 33.3, 37.2, 32.3, 35.0, 27.6, 34.2, 30.3, 34.6, 34.7, 38.9, 30.9, 39.9, 33.9] },
      ]),
  },
  {
    id: 'mvOrdinal',
    label: 'Ordered outcome: pain relief by dose',
    description: 'Pain relief (None, Some, Good, Complete) of 60 patients at four doses, with age. Try ordinal logistic regression.',
    build: () =>
      makeMultivarTable('Pain relief', [
        { title: 'Relief', values: ["None", "None", "None", "Some", "Complete", "None", "Some", "Some", "Good", "None", "Some", "None", "None", "Good", "None", "Complete", "None", "Complete", "Good", "Some", "Some", "None", "Some", "None", "None", "None", "Complete", "None", "Some", "None", "Some", "None", "None", "Some", "Some", "Some", "Some", "Complete", "None", "Complete", "Good", "Good", "Some", "Good", "Complete", "Good", "Complete", "Complete", "Some", "Complete", "Some", "Good", "Complete", "Complete", "Complete", "Good", "Good", "Good", "Good", "None"] },
        { title: 'Dose (mg)', values: [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 10.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 20.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0, 40.0] },
        { title: 'Age', values: [47.0, 63.0, 46.0, 58.0, 48.0, 42.0, 41.0, 44.0, 32.0, 32.0, 56.0, 28.0, 50.0, 44.0, 35.0, 52.0, 42.0, 26.0, 43.0, 45.0, 51.0, 57.0, 65.0, 64.0, 61.0, 64.0, 35.0, 37.0, 26.0, 46.0, 40.0, 40.0, 31.0, 56.0, 69.0, 42.0, 43.0, 30.0, 28.0, 36.0, 41.0, 27.0, 58.0, 47.0, 53.0, 45.0, 26.0, 28.0, 60.0, 36.0, 53.0, 69.0, 53.0, 38.0, 36.0, 55.0, 60.0, 28.0, 29.0, 36.0] },
      ]),
  },
  {
    id: 'mvZeros',
    label: 'Counts with many zeros: birds seen per garden',
    description: 'Birds seen in an hour in 80 gardens, with shrub cover and whether there is a feeder. Many gardens saw none. Try zero-inflated count regression.',
    build: () =>
      makeMultivarTable('Garden birds', [
        { title: 'Birds seen', values: [0.0, 0.0, 0.0, 4.0, 0.0, 4.0, 2.0, 5.0, 4.0, 0.0, 4.0, 4.0, 0.0, 13.0, 0.0, 0.0, 0.0, 0.0, 6.0, 3.0, 0.0, 2.0, 0.0, 5.0, 0.0, 1.0, 11.0, 0.0, 9.0, 0.0, 0.0, 1.0, 1.0, 3.0, 5.0, 8.0, 0.0, 0.0, 0.0, 5.0, 0.0, 3.0, 4.0, 0.0, 0.0, 5.0, 0.0, 3.0, 0.0, 8.0, 3.0, 0.0, 6.0, 0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 0.0, 7.0, 5.0, 0.0, 12.0, 3.0, 0.0, 0.0, 0.0, 10.0, 1.0, 4.0, 5.0, 5.0, 1.0, 4.0, 1.0, 10.0, 3.0, 3.0, 4.0] },
        { title: 'Shrub cover (%)', values: [87.0, 67.0, 73.0, 12.0, 90.0, 9.0, 29.0, 60.0, 34.0, 31.0, 14.0, 2.0, 74.0, 80.0, 25.0, 49.0, 36.0, 46.0, 75.0, 23.0, 5.0, 4.0, 67.0, 78.0, 77.0, 4.0, 81.0, 2.0, 96.0, 33.0, 20.0, 8.0, 16.0, 56.0, 64.0, 57.0, 24.0, 36.0, 87.0, 39.0, 12.0, 2.0, 30.0, 3.0, 4.0, 89.0, 33.0, 33.0, 97.0, 93.0, 24.0, 76.0, 66.0, 31.0, 42.0, 15.0, 74.0, 67.0, 89.0, 52.0, 82.0, 59.0, 50.0, 81.0, 60.0, 65.0, 31.0, 14.0, 97.0, 38.0, 49.0, 77.0, 17.0, 36.0, 35.0, 72.0, 91.0, 34.0, 30.0, 66.0] },
        { title: 'Feeder', values: ["No", "No", "No", "No", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "Yes", "Yes", "Yes", "No", "No", "No", "No", "Yes"] },
      ]),
  },
  {
    id: 'mvMediation',
    label: 'Mediation: practice, confidence and exam score',
    description: 'Hours of practice, self-rated confidence (0 to 10) and exam score of 50 students. Try mediation analysis with X = practice, mediator = confidence.',
    build: () =>
      makeMultivarTable('Practice and exams', [
        { title: 'Practice (h)', values: [7.1, 17.3, 1.0, 14.8, 11.1, 14.8, 1.7, 6.3, 8.0, 11.9, 17.6, 8.4, 4.7, 4.6, 0.6, 3.1, 1.9, 9.8, 17.3, 14.3, 13.5, 9.7, 0.4, 6.3, 15.0, 3.3, 19.9, 0.7, 18.7, 17.3, 14.8, 3.3, 11.4, 0.4, 4.7, 10.5, 14.6, 7.0, 5.4, 19.0, 16.2, 11.6, 15.2, 9.8, 7.0, 16.4, 14.3, 3.6, 18.2, 16.1] },
        { title: 'Confidence', values: [4.5, 6.6, 1.8, 6.2, 4.6, 6.5, 1.9, 3.7, 5.4, 6.0, 8.2, 4.8, 1.8, 2.3, 1.1, 3.0, 3.4, 7.3, 5.1, 6.0, 5.6, 4.9, 1.1, 3.1, 6.1, 1.6, 6.1, 2.9, 8.1, 5.4, 4.0, 2.9, 4.7, 1.9, 3.8, 4.5, 5.4, 4.4, 2.3, 6.9, 5.5, 5.3, 5.1, 4.0, 4.0, 7.7, 5.9, 3.7, 5.3, 3.4] },
        { title: 'Exam score', values: [62.0, 73.0, 41.0, 64.0, 63.0, 74.0, 49.0, 49.0, 58.0, 74.0, 87.0, 58.0, 43.0, 59.0, 43.0, 49.0, 52.0, 61.0, 73.0, 65.0, 75.0, 61.0, 44.0, 55.0, 66.0, 53.0, 70.0, 47.0, 72.0, 59.0, 61.0, 50.0, 59.0, 55.0, 56.0, 67.0, 62.0, 60.0, 56.0, 74.0, 61.0, 66.0, 72.0, 61.0, 50.0, 69.0, 64.0, 52.0, 68.0, 52.0] },
      ]),
  },
  {
    id: 'mvSurvey',
    label: 'Survey: six items rated 1 to 5',
    description: '120 people rate six statements from 1 (disagree) to 5 (agree). Try factor analysis.',
    build: () =>
      makeMultivarTable('Survey items', [
        { title: 'Enjoy the work', values: [2.0, 1.0, 4.0, 1.0, 2.0, 2.0, 2.0, 3.0, 1.0, 4.0, 1.0, 3.0, 1.0, 3.0, 4.0, 4.0, 4.0, 4.0, 5.0, 5.0, 4.0, 1.0, 3.0, 5.0, 4.0, 3.0, 3.0, 1.0, 2.0, 2.0, 3.0, 3.0, 5.0, 2.0, 2.0, 2.0, 4.0, 1.0, 3.0, 2.0, 2.0, 3.0, 4.0, 3.0, 5.0, 5.0, 5.0, 3.0, 4.0, 2.0, 2.0, 1.0, 3.0, 3.0, 3.0, 1.0, 4.0, 2.0, 3.0, 5.0, 2.0, 3.0, 5.0, 4.0, 1.0, 5.0, 3.0, 2.0, 3.0, 3.0, 1.0, 2.0, 2.0, 4.0, 3.0, 1.0, 3.0, 4.0, 4.0, 5.0, 2.0, 3.0, 3.0, 3.0, 2.0, 2.0, 1.0, 3.0, 3.0, 4.0, 3.0, 1.0, 3.0, 1.0, 4.0, 3.0, 1.0, 3.0, 4.0, 2.0, 2.0, 3.0, 1.0, 2.0, 3.0, 3.0, 4.0, 1.0, 4.0, 3.0, 4.0, 1.0, 4.0, 3.0, 2.0, 3.0, 5.0, 4.0, 3.0, 2.0] },
        { title: 'Feel energetic', values: [2.0, 1.0, 4.0, 2.0, 2.0, 4.0, 1.0, 3.0, 2.0, 3.0, 2.0, 3.0, 2.0, 4.0, 4.0, 3.0, 5.0, 5.0, 4.0, 4.0, 4.0, 2.0, 2.0, 5.0, 4.0, 3.0, 2.0, 2.0, 1.0, 2.0, 3.0, 5.0, 4.0, 2.0, 2.0, 3.0, 3.0, 3.0, 2.0, 3.0, 1.0, 3.0, 5.0, 3.0, 4.0, 3.0, 5.0, 2.0, 4.0, 2.0, 3.0, 2.0, 3.0, 3.0, 2.0, 1.0, 3.0, 3.0, 5.0, 4.0, 3.0, 5.0, 5.0, 4.0, 2.0, 4.0, 3.0, 1.0, 3.0, 3.0, 1.0, 2.0, 2.0, 2.0, 2.0, 4.0, 2.0, 3.0, 3.0, 3.0, 3.0, 2.0, 2.0, 3.0, 2.0, 5.0, 2.0, 4.0, 4.0, 5.0, 1.0, 3.0, 3.0, 1.0, 3.0, 3.0, 2.0, 3.0, 5.0, 3.0, 3.0, 2.0, 1.0, 3.0, 3.0, 2.0, 3.0, 1.0, 3.0, 3.0, 3.0, 2.0, 4.0, 3.0, 2.0, 2.0, 4.0, 3.0, 4.0, 3.0] },
        { title: 'Look forward to work', values: [2.0, 2.0, 3.0, 1.0, 3.0, 2.0, 2.0, 3.0, 3.0, 3.0, 1.0, 3.0, 3.0, 4.0, 4.0, 4.0, 5.0, 3.0, 4.0, 4.0, 4.0, 1.0, 3.0, 4.0, 3.0, 2.0, 2.0, 3.0, 1.0, 4.0, 3.0, 4.0, 5.0, 2.0, 2.0, 2.0, 3.0, 3.0, 3.0, 1.0, 1.0, 3.0, 3.0, 4.0, 4.0, 4.0, 5.0, 1.0, 5.0, 2.0, 1.0, 2.0, 3.0, 2.0, 3.0, 1.0, 4.0, 3.0, 4.0, 5.0, 3.0, 3.0, 4.0, 3.0, 1.0, 4.0, 3.0, 4.0, 3.0, 1.0, 1.0, 2.0, 2.0, 3.0, 3.0, 3.0, 2.0, 2.0, 4.0, 4.0, 3.0, 2.0, 2.0, 1.0, 2.0, 3.0, 1.0, 4.0, 4.0, 4.0, 2.0, 1.0, 2.0, 1.0, 4.0, 4.0, 3.0, 4.0, 5.0, 3.0, 3.0, 3.0, 1.0, 3.0, 5.0, 3.0, 5.0, 1.0, 3.0, 3.0, 4.0, 2.0, 4.0, 2.0, 2.0, 2.0, 4.0, 4.0, 3.0, 3.0] },
        { title: 'Sleep well', values: [4.0, 3.0, 3.0, 3.0, 2.0, 2.0, 3.0, 2.0, 3.0, 3.0, 3.0, 3.0, 4.0, 3.0, 3.0, 3.0, 4.0, 3.0, 4.0, 4.0, 3.0, 1.0, 5.0, 3.0, 2.0, 4.0, 2.0, 2.0, 4.0, 4.0, 3.0, 3.0, 3.0, 3.0, 5.0, 4.0, 3.0, 3.0, 4.0, 3.0, 4.0, 1.0, 1.0, 1.0, 3.0, 5.0, 3.0, 2.0, 2.0, 4.0, 3.0, 3.0, 4.0, 1.0, 3.0, 5.0, 2.0, 3.0, 2.0, 4.0, 1.0, 2.0, 2.0, 2.0, 3.0, 3.0, 2.0, 3.0, 3.0, 3.0, 3.0, 3.0, 2.0, 3.0, 3.0, 1.0, 1.0, 2.0, 4.0, 3.0, 4.0, 2.0, 3.0, 2.0, 4.0, 2.0, 3.0, 3.0, 1.0, 4.0, 4.0, 3.0, 3.0, 3.0, 3.0, 3.0, 4.0, 5.0, 3.0, 2.0, 2.0, 2.0, 2.0, 2.0, 4.0, 2.0, 3.0, 4.0, 2.0, 2.0, 5.0, 2.0, 2.0, 2.0, 5.0, 3.0, 4.0, 3.0, 2.0, 3.0] },
        { title: 'Feel rested', values: [2.0, 2.0, 3.0, 1.0, 3.0, 1.0, 1.0, 3.0, 2.0, 2.0, 3.0, 3.0, 5.0, 3.0, 2.0, 3.0, 3.0, 3.0, 4.0, 4.0, 2.0, 3.0, 5.0, 3.0, 3.0, 4.0, 3.0, 2.0, 3.0, 4.0, 4.0, 4.0, 3.0, 3.0, 5.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 2.0, 2.0, 1.0, 2.0, 4.0, 1.0, 3.0, 4.0, 4.0, 1.0, 2.0, 3.0, 2.0, 2.0, 5.0, 3.0, 4.0, 2.0, 2.0, 3.0, 1.0, 2.0, 3.0, 5.0, 3.0, 2.0, 2.0, 4.0, 4.0, 5.0, 2.0, 4.0, 2.0, 3.0, 3.0, 1.0, 1.0, 3.0, 2.0, 3.0, 4.0, 2.0, 1.0, 4.0, 3.0, 4.0, 3.0, 1.0, 4.0, 3.0, 4.0, 3.0, 2.0, 3.0, 3.0, 3.0, 5.0, 2.0, 2.0, 3.0, 2.0, 3.0, 4.0, 3.0, 3.0, 4.0, 2.0, 3.0, 2.0, 5.0, 3.0, 3.0, 2.0, 5.0, 2.0, 4.0, 2.0, 3.0, 4.0] },
        { title: 'Wake up refreshed', values: [3.0, 2.0, 2.0, 3.0, 4.0, 1.0, 1.0, 1.0, 2.0, 2.0, 4.0, 4.0, 3.0, 2.0, 3.0, 4.0, 4.0, 3.0, 4.0, 3.0, 3.0, 2.0, 5.0, 1.0, 2.0, 4.0, 2.0, 2.0, 3.0, 4.0, 5.0, 3.0, 3.0, 4.0, 4.0, 3.0, 3.0, 4.0, 3.0, 3.0, 4.0, 1.0, 2.0, 2.0, 3.0, 3.0, 2.0, 3.0, 3.0, 3.0, 2.0, 3.0, 2.0, 1.0, 1.0, 3.0, 2.0, 3.0, 1.0, 3.0, 1.0, 2.0, 2.0, 3.0, 3.0, 5.0, 2.0, 2.0, 4.0, 3.0, 5.0, 2.0, 2.0, 3.0, 3.0, 2.0, 1.0, 1.0, 3.0, 4.0, 3.0, 4.0, 2.0, 2.0, 5.0, 3.0, 4.0, 3.0, 1.0, 3.0, 3.0, 4.0, 3.0, 3.0, 2.0, 3.0, 5.0, 5.0, 2.0, 1.0, 4.0, 2.0, 4.0, 3.0, 3.0, 2.0, 3.0, 3.0, 3.0, 2.0, 5.0, 3.0, 3.0, 2.0, 5.0, 3.0, 2.0, 4.0, 3.0, 2.0] },
      ]),
  },
  {
    id: 'mvElisa',
    label: 'ELISA plate: standards and samples in three groups',
    description: 'An invented 96-well ELISA: seven standards (15.6 to 1000 pg/mL) and blanks in duplicate, and 18 samples diluted 1 in 2 from three groups. Try Standard curve assay (ELISA).',
    build: () =>
      makeMultivarTable('ELISA plate', [
        { title: "Plate", values: ["1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1", "1"] },
        { title: "Well", values: ["A1", "A2", "B1", "B2", "C1", "C2", "D1", "D2", "E1", "E2", "F1", "F2", "G1", "G2", "H1", "H2", "A3", "A4", "A5", "A6", "A7", "A8", "B3", "B4", "B5", "B6", "B7", "B8", "C3", "C4", "C5", "C6", "C7", "C8", "D3", "D4", "D5", "D6", "D7", "D8", "E3", "E4", "E5", "E6", "E7", "E8", "F3", "F4", "F5", "F6", "F7", "F8"] },
        { title: "Type", values: ["Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Blank", "Blank", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample"] },
        { title: "Sample", values: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, "S1", "S1", "S2", "S2", "S3", "S3", "S4", "S4", "S5", "S5", "S6", "S6", "S7", "S7", "S8", "S8", "S9", "S9", "S10", "S10", "S11", "S11", "S12", "S12", "S13", "S13", "S14", "S14", "S15", "S15", "S16", "S16", "S17", "S17", "S18", "S18"] },
        { title: "Group", values: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, "Control", "Control", "Control", "Control", "Control", "Control", "Control", "Control", "Control", "Control", "Control", "Control", "Low dose", "Low dose", "Low dose", "Low dose", "Low dose", "Low dose", "Low dose", "Low dose", "Low dose", "Low dose", "Low dose", "Low dose", "High dose", "High dose", "High dose", "High dose", "High dose", "High dose", "High dose", "High dose", "High dose", "High dose", "High dose", "High dose"] },
        { title: "Concentration", values: [1000.0, 1000.0, 500.0, 500.0, 250.0, 250.0, 125.0, 125.0, 62.5, 62.5, 31.25, 31.25, 15.625, 15.625, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null] },
        { title: "Dilution", values: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2] },
        { title: "Reading", values: [2.748, 2.727, 2.272, 2.364, 1.853, 1.681, 1.166, 1.232, 0.724, 0.753, 0.421, 0.417, 0.263, 0.249, 0.047, 0.053, 0.484, 0.473, 0.639, 0.611, 0.448, 0.456, 0.448, 0.461, 0.497, 0.498, 0.523, 0.523, 0.695, 0.699, 0.831, 0.846, 0.732, 0.691, 0.996, 0.947, 0.657, 0.682, 0.647, 0.72, 1.39, 1.448, 0.955, 0.973, 1.144, 1.161, 0.964, 0.988, 1.217, 1.198, 1.256, 1.241] },
      ]),
  },
  {
    id: 'mvBlot',
    label: 'Western blot: band intensities on two blots',
    description: 'Invented band intensities of a target protein and its loading control, 12 lanes on two blots in three groups. Try Western blot band ratios.',
    build: () =>
      makeMultivarTable('Western blot', [
        { title: "Sample", values: ["Lane 1", "Lane 2", "Lane 3", "Lane 4", "Lane 5", "Lane 6", "Lane 7", "Lane 8", "Lane 9", "Lane 10", "Lane 11", "Lane 12"] },
        { title: "Group", values: ["Control", "Control", "Low dose", "Low dose", "High dose", "High dose", "Control", "Control", "Low dose", "Low dose", "High dose", "High dose"] },
        { title: "Blot", values: ["1", "1", "1", "1", "1", "1", "2", "2", "2", "2", "2", "2"] },
        { title: "Target", values: [6394, 6426, 11741, 11799, 24225, 22868, 5148, 4639, 9518, 8813, 13567, 15297] },
        { title: "Loading control", values: [19472, 20447, 21095, 22473, 20348, 20469, 15458, 15292, 14591, 13152, 16028, 15107] },
      ]),
  },
  {
    id: 'mvProtein',
    label: 'Protein assay (BCA): standards and six lysates',
    description: 'An invented BCA assay: nine standards from 0 to 2000 µg/mL and six lysates in duplicate. Try Protein assay (Bradford or BCA) to get the volume to load.',
    build: () =>
      makeMultivarTable('Protein assay', [
        { title: "Type", values: ["Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Blank", "Blank", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample"] },
        { title: "Sample", values: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, "Liver 1", "Liver 1", "Liver 2", "Liver 2", "Kidney 1", "Kidney 1", "Kidney 2", "Kidney 2", "Cells A", "Cells A", "Cells B", "Cells B"] },
        { title: "Concentration", values: [0, 0, 25, 25, 125, 125, 250, 250, 500, 500, 750, 750, 1000, 1000, 1500, 1500, 2000, 2000, null, null, null, null, null, null, null, null, null, null, null, null, null, null] },
        { title: "Reading", values: [0.102, 0.101, 0.113, 0.132, 0.245, 0.253, 0.382, 0.389, 0.666, 0.662, 0.913, 0.913, 1.158, 1.165, 1.612, 1.623, 2.024, 2.023, 0.1, 0.097, 1.444, 1.447, 1.67, 1.653, 1.128, 1.119, 1.248, 1.253, 1.058, 1.07, 1.298, 1.307] },
        { title: "Dilution", values: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1] },
      ]),
  },
  {
    id: 'mvViability',
    label: 'Cell viability: three compounds, nine doses',
    description: 'An invented cell viability assay: blanks, untreated controls and three compounds at nine doses in triplicate. Try Cell viability and IC50.',
    build: () =>
      makeMultivarTable('Cell viability', [
        { title: "Type", values: ["Blank", "Blank", "Blank", "Control", "Control", "Control", "Control", "Control", "Control", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample", "Sample"] },
        { title: "Compound", values: [null, null, null, null, null, null, null, null, null, "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 1", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 2", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3", "Compound 3"] },
        { title: "Concentration", values: [null, null, null, null, null, null, null, null, null, 0.01, 0.01, 0.01, 0.03, 0.03, 0.03, 0.1, 0.1, 0.1, 0.3, 0.3, 0.3, 1, 1, 1, 3, 3, 3, 10, 10, 10, 30, 30, 30, 100, 100, 100, 0.01, 0.01, 0.01, 0.03, 0.03, 0.03, 0.1, 0.1, 0.1, 0.3, 0.3, 0.3, 1, 1, 1, 3, 3, 3, 10, 10, 10, 30, 30, 30, 100, 100, 100, 0.01, 0.01, 0.01, 0.03, 0.03, 0.03, 0.1, 0.1, 0.1, 0.3, 0.3, 0.3, 1, 1, 1, 3, 3, 3, 10, 10, 10, 30, 30, 30, 100, 100, 100] },
        { title: "Reading", values: [0.053, 0.057, 0.06, 1.299, 1.325, 1.298, 1.308, 1.346, 1.338, 1.315, 1.371, 1.279, 1.189, 1.271, 1.223, 1.105, 1.109, 1.111, 0.815, 0.802, 0.813, 0.36, 0.422, 0.423, 0.173, 0.166, 0.231, 0.068, 0.191, 0.071, 0.053, 0.099, 0.089, 0.078, 0.085, 0.034, 1.277, 1.315, 1.314, 1.289, 1.233, 1.296, 1.227, 1.305, 1.284, 1.196, 1.146, 1.18, 0.977, 1.024, 1.02, 0.747, 0.692, 0.672, 0.374, 0.35, 0.418, 0.176, 0.237, 0.232, 0.142, 0.093, 0.136, 1.302, 1.316, 1.347, 1.386, 1.273, 1.341, 1.232, 1.287, 1.31, 1.263, 1.349, 1.335, 1.263, 1.312, 1.393, 1.2, 1.3, 1.264, 1.004, 0.969, 0.964, 0.537, 0.507, 0.474, 0.113, 0.122, 0.24] },
      ]),
  },
  {
    id: 'mvKinetics',
    label: 'Enzyme kinetics with an inhibitor',
    description: 'Invented reaction rates at eight substrate concentrations without inhibitor and at two inhibitor concentrations. Try Enzyme kinetics.',
    build: () =>
      makeMultivarTable('Enzyme kinetics', [
        { title: "Substrate", values: [0.25, 0.5, 1, 2, 4, 8, 16, 32, 0.25, 0.5, 1, 2, 4, 8, 16, 32, 0.25, 0.5, 1, 2, 4, 8, 16, 32] },
        { title: "Inhibitor", values: [0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 2, 2, 2, 2, 6, 6, 6, 6, 6, 6, 6, 6] },
        { title: "Rate", values: [3.06, 5.76, 9.83, 16.46, 21.87, 30.64, 36.25, 37.61, 1.79, 3.31, 6.13, 11.5, 17.71, 23.77, 31.59, 34.54, 0.94, 1.85, 3.59, 6.26, 11.12, 17.32, 23.79, 29.56] },
      ]),
  },
  {
    id: 'mvTimecourse',
    label: 'Time course: breathing rate after an exposure',
    description: 'Invented breathing rates of 15 mice in three groups, from before an exposure (time 0) to 60 minutes after. Try Time course (change from baseline, AUC, peak).',
    build: () =>
      makeMultivarTable('Breathing rate', [
        { title: "Subject", values: ["Mouse 1", "Mouse 1", "Mouse 1", "Mouse 1", "Mouse 1", "Mouse 1", "Mouse 1", "Mouse 1", "Mouse 2", "Mouse 2", "Mouse 2", "Mouse 2", "Mouse 2", "Mouse 2", "Mouse 2", "Mouse 2", "Mouse 3", "Mouse 3", "Mouse 3", "Mouse 3", "Mouse 3", "Mouse 3", "Mouse 3", "Mouse 3", "Mouse 4", "Mouse 4", "Mouse 4", "Mouse 4", "Mouse 4", "Mouse 4", "Mouse 4", "Mouse 4", "Mouse 5", "Mouse 5", "Mouse 5", "Mouse 5", "Mouse 5", "Mouse 5", "Mouse 5", "Mouse 5", "Mouse 6", "Mouse 6", "Mouse 6", "Mouse 6", "Mouse 6", "Mouse 6", "Mouse 6", "Mouse 6", "Mouse 7", "Mouse 7", "Mouse 7", "Mouse 7", "Mouse 7", "Mouse 7", "Mouse 7", "Mouse 7", "Mouse 8", "Mouse 8", "Mouse 8", "Mouse 8", "Mouse 8", "Mouse 8", "Mouse 8", "Mouse 8", "Mouse 9", "Mouse 9", "Mouse 9", "Mouse 9", "Mouse 9", "Mouse 9", "Mouse 9", "Mouse 9", "Mouse 10", "Mouse 10", "Mouse 10", "Mouse 10", "Mouse 10", "Mouse 10", "Mouse 10", "Mouse 10", "Mouse 11", "Mouse 11", "Mouse 11", "Mouse 11", "Mouse 11", "Mouse 11", "Mouse 11", "Mouse 11", "Mouse 12", "Mouse 12", "Mouse 12", "Mouse 12", "Mouse 12", "Mouse 12", "Mouse 12", "Mouse 12", "Mouse 13", "Mouse 13", "Mouse 13", "Mouse 13", "Mouse 13", "Mouse 13", "Mouse 13", "Mouse 13", "Mouse 14", "Mouse 14", "Mouse 14", "Mouse 14", "Mouse 14", "Mouse 14", "Mouse 14", "Mouse 14", "Mouse 15", "Mouse 15", "Mouse 15", "Mouse 15", "Mouse 15", "Mouse 15", "Mouse 15", "Mouse 15"] },
        { title: "Group", values: ["Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Air", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "Low exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure", "High exposure"] },
        { title: "Time", values: [0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60, 0, 5, 10, 15, 20, 30, 45, 60] },
        { title: "Value", values: [167.4, 187.2, 170.9, 188.1, 178.5, 175.7, 176.7, 170.1, 167.5, 161.1, 153.4, 151.8, 151.4, 150.6, 150.8, 155.9, 188.9, 184.9, 178.4, 182.1, 175.9, 173.5, 175.7, 183.0, 161.7, 177.8, 168.3, 183.4, 171.8, 169.8, 168.6, 168.1, 185.9, 189.9, 178.4, 192.8, 189.4, 184.4, 181.6, 185.0, 163.0, 188.0, 201.4, 201.1, 195.7, 184.2, 168.2, 167.1, 179.6, 204.7, 216.6, 207.8, 203.4, 204.8, 179.2, 168.9, 176.3, 204.6, 223.3, 221.0, 207.7, 189.6, 188.0, 166.9, 182.9, 227.4, 229.8, 228.7, 232.0, 201.6, 181.8, 169.0, 186.9, 205.1, 216.6, 218.5, 215.6, 208.5, 192.3, 193.9, 164.5, 208.6, 214.1, 207.8, 215.7, 200.2, 186.3, 181.0, 173.2, 227.6, 248.8, 252.1, 238.6, 204.0, 182.0, 182.7, 177.3, 224.2, 223.4, 221.8, 224.2, 210.9, 189.0, 176.2, 178.6, 242.1, 258.2, 250.6, 250.4, 216.7, 197.1, 189.5, 160.6, 223.4, 225.9, 232.3, 220.4, 209.8, 180.8, 170.1] },
      ]),
  },
  {
    id: 'mvParticles',
    label: 'ImageJ particles: one row per particle in eight images',
    description: 'Invented Analyze Particles results (one row per particle) from four untreated and four treated images. Try Particle counts per image.',
    build: () =>
      makeMultivarTable('Particles', [
        { title: "Label", values: ["ctrl_01.tif:1", "ctrl_01.tif:2", "ctrl_01.tif:3", "ctrl_01.tif:4", "ctrl_01.tif:5", "ctrl_01.tif:6", "ctrl_01.tif:7", "ctrl_01.tif:8", "ctrl_01.tif:9", "ctrl_01.tif:10", "ctrl_01.tif:11", "ctrl_01.tif:12", "ctrl_01.tif:13", "ctrl_01.tif:14", "ctrl_01.tif:15", "ctrl_01.tif:16", "ctrl_01.tif:17", "ctrl_01.tif:18", "ctrl_01.tif:19", "ctrl_01.tif:20", "ctrl_01.tif:21", "ctrl_01.tif:22", "ctrl_01.tif:23", "ctrl_01.tif:24", "ctrl_01.tif:25", "ctrl_01.tif:26", "ctrl_01.tif:27", "ctrl_01.tif:28", "ctrl_01.tif:29", "ctrl_01.tif:30", "ctrl_01.tif:31", "ctrl_01.tif:32", "ctrl_01.tif:33", "ctrl_01.tif:34", "ctrl_01.tif:35", "ctrl_01.tif:36", "ctrl_01.tif:37", "ctrl_01.tif:38", "ctrl_01.tif:39", "ctrl_01.tif:40", "ctrl_02.tif:1", "ctrl_02.tif:2", "ctrl_02.tif:3", "ctrl_02.tif:4", "ctrl_02.tif:5", "ctrl_02.tif:6", "ctrl_02.tif:7", "ctrl_02.tif:8", "ctrl_02.tif:9", "ctrl_02.tif:10", "ctrl_02.tif:11", "ctrl_02.tif:12", "ctrl_02.tif:13", "ctrl_02.tif:14", "ctrl_02.tif:15", "ctrl_02.tif:16", "ctrl_02.tif:17", "ctrl_02.tif:18", "ctrl_02.tif:19", "ctrl_02.tif:20", "ctrl_02.tif:21", "ctrl_02.tif:22", "ctrl_02.tif:23", "ctrl_02.tif:24", "ctrl_02.tif:25", "ctrl_02.tif:26", "ctrl_02.tif:27", "ctrl_02.tif:28", "ctrl_02.tif:29", "ctrl_02.tif:30", "ctrl_02.tif:31", "ctrl_02.tif:32", "ctrl_02.tif:33", "ctrl_02.tif:34", "ctrl_02.tif:35", "ctrl_02.tif:36", "ctrl_02.tif:37", "ctrl_02.tif:38", "ctrl_02.tif:39", "ctrl_02.tif:40", "ctrl_02.tif:41", "ctrl_02.tif:42", "ctrl_02.tif:43", "ctrl_02.tif:44", "ctrl_02.tif:45", "ctrl_02.tif:46", "ctrl_02.tif:47", "ctrl_03.tif:1", "ctrl_03.tif:2", "ctrl_03.tif:3", "ctrl_03.tif:4", "ctrl_03.tif:5", "ctrl_03.tif:6", "ctrl_03.tif:7", "ctrl_03.tif:8", "ctrl_03.tif:9", "ctrl_03.tif:10", "ctrl_03.tif:11", "ctrl_03.tif:12", "ctrl_03.tif:13", "ctrl_03.tif:14", "ctrl_03.tif:15", "ctrl_03.tif:16", "ctrl_03.tif:17", "ctrl_03.tif:18", "ctrl_03.tif:19", "ctrl_03.tif:20", "ctrl_03.tif:21", "ctrl_03.tif:22", "ctrl_03.tif:23", "ctrl_03.tif:24", "ctrl_03.tif:25", "ctrl_03.tif:26", "ctrl_03.tif:27", "ctrl_03.tif:28", "ctrl_03.tif:29", "ctrl_03.tif:30", "ctrl_03.tif:31", "ctrl_03.tif:32", "ctrl_03.tif:33", "ctrl_03.tif:34", "ctrl_03.tif:35", "ctrl_03.tif:36", "ctrl_03.tif:37", "ctrl_03.tif:38", "ctrl_03.tif:39", "ctrl_03.tif:40", "ctrl_04.tif:1", "ctrl_04.tif:2", "ctrl_04.tif:3", "ctrl_04.tif:4", "ctrl_04.tif:5", "ctrl_04.tif:6", "ctrl_04.tif:7", "ctrl_04.tif:8", "ctrl_04.tif:9", "ctrl_04.tif:10", "ctrl_04.tif:11", "ctrl_04.tif:12", "ctrl_04.tif:13", "ctrl_04.tif:14", "ctrl_04.tif:15", "ctrl_04.tif:16", "ctrl_04.tif:17", "ctrl_04.tif:18", "ctrl_04.tif:19", "ctrl_04.tif:20", "ctrl_04.tif:21", "ctrl_04.tif:22", "ctrl_04.tif:23", "ctrl_04.tif:24", "ctrl_04.tif:25", "ctrl_04.tif:26", "ctrl_04.tif:27", "ctrl_04.tif:28", "ctrl_04.tif:29", "ctrl_04.tif:30", "trt_01.tif:1", "trt_01.tif:2", "trt_01.tif:3", "trt_01.tif:4", "trt_01.tif:5", "trt_01.tif:6", "trt_01.tif:7", "trt_01.tif:8", "trt_01.tif:9", "trt_01.tif:10", "trt_01.tif:11", "trt_01.tif:12", "trt_01.tif:13", "trt_01.tif:14", "trt_01.tif:15", "trt_01.tif:16", "trt_01.tif:17", "trt_01.tif:18", "trt_01.tif:19", "trt_01.tif:20", "trt_01.tif:21", "trt_01.tif:22", "trt_01.tif:23", "trt_01.tif:24", "trt_01.tif:25", "trt_01.tif:26", "trt_01.tif:27", "trt_01.tif:28", "trt_01.tif:29", "trt_01.tif:30", "trt_01.tif:31", "trt_01.tif:32", "trt_01.tif:33", "trt_01.tif:34", "trt_02.tif:1", "trt_02.tif:2", "trt_02.tif:3", "trt_02.tif:4", "trt_02.tif:5", "trt_02.tif:6", "trt_02.tif:7", "trt_02.tif:8", "trt_02.tif:9", "trt_02.tif:10", "trt_02.tif:11", "trt_02.tif:12", "trt_02.tif:13", "trt_02.tif:14", "trt_02.tif:15", "trt_02.tif:16", "trt_02.tif:17", "trt_02.tif:18", "trt_02.tif:19", "trt_02.tif:20", "trt_02.tif:21", "trt_02.tif:22", "trt_02.tif:23", "trt_02.tif:24", "trt_03.tif:1", "trt_03.tif:2", "trt_03.tif:3", "trt_03.tif:4", "trt_03.tif:5", "trt_03.tif:6", "trt_03.tif:7", "trt_03.tif:8", "trt_03.tif:9", "trt_03.tif:10", "trt_03.tif:11", "trt_03.tif:12", "trt_03.tif:13", "trt_03.tif:14", "trt_03.tif:15", "trt_03.tif:16", "trt_03.tif:17", "trt_03.tif:18", "trt_03.tif:19", "trt_03.tif:20", "trt_03.tif:21", "trt_03.tif:22", "trt_03.tif:23", "trt_03.tif:24", "trt_03.tif:25", "trt_03.tif:26", "trt_03.tif:27", "trt_04.tif:1", "trt_04.tif:2", "trt_04.tif:3", "trt_04.tif:4", "trt_04.tif:5", "trt_04.tif:6", "trt_04.tif:7", "trt_04.tif:8", "trt_04.tif:9", "trt_04.tif:10", "trt_04.tif:11", "trt_04.tif:12", "trt_04.tif:13", "trt_04.tif:14", "trt_04.tif:15", "trt_04.tif:16", "trt_04.tif:17", "trt_04.tif:18", "trt_04.tif:19", "trt_04.tif:20", "trt_04.tif:21", "trt_04.tif:22", "trt_04.tif:23", "trt_04.tif:24", "trt_04.tif:25", "trt_04.tif:26"] },
        { title: "Group", values: ["Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated", "Treated"] },
        { title: "Area", values: [10.78, 13.49, 10.19, 13.91, 16.22, 21.76, 19.08, 16.66, 23.74, 27.16, 22.56, 16.52, 27.42, 19.88, 20.26, 31.85, 16.13, 9.96, 26.94, 16.71, 11.92, 20.09, 13.85, 24.46, 14.38, 19.68, 11.43, 16.77, 27.48, 16.23, 13.12, 16.4, 21.84, 19.89, 15.37, 23.33, 37.02, 15.54, 27.84, 21.65, 35.46, 21.77, 13.04, 23.48, 31.48, 15.44, 23.56, 15.82, 20.78, 17.6, 19.07, 26.49, 26.69, 19.81, 12.47, 10.31, 14.22, 12.44, 20.08, 11.57, 29.85, 24.85, 22.67, 14.51, 18.9, 12.01, 18.48, 32.32, 15.54, 22.18, 18.5, 13.59, 21.71, 19.32, 13.99, 9.45, 23.69, 8.88, 24.41, 9.06, 26.54, 11.17, 9.72, 12.55, 26.41, 29.54, 13.82, 20.87, 14.03, 26.57, 14.48, 10.24, 14.57, 13.49, 20.61, 20.09, 28.16, 32.31, 11.52, 24.62, 16.48, 12.42, 20.65, 13.48, 11.42, 16.72, 22.62, 15.53, 17.35, 15.31, 25.62, 23.3, 26.06, 19.43, 24.56, 11.48, 35.72, 15.05, 15.99, 10.6, 16.38, 19.61, 8.82, 22.68, 18.77, 12.06, 20.81, 17.22, 22.16, 20.02, 22.62, 10.75, 21.64, 12.16, 22.64, 16.12, 12.07, 27.47, 14.64, 38.51, 13.16, 14.43, 15.31, 15.43, 17.67, 14.55, 24.81, 31.74, 13.73, 37.66, 21.12, 19.96, 31.48, 14.05, 16.6, 13.37, 25.19, 32.61, 26.3, 24.32, 43.65, 33.38, 49.61, 21.45, 26.04, 35.58, 17.38, 24.98, 34.12, 24.28, 29.93, 41.19, 28.75, 30.04, 18.94, 11.7, 24.75, 53.42, 27.43, 42.33, 12.79, 19.8, 53.81, 19.52, 22.8, 32.69, 40.78, 23.34, 26.79, 22.84, 18.83, 20.94, 34.92, 14.23, 20.81, 18.18, 27.29, 29.13, 17.64, 19.71, 22.99, 20.27, 32.58, 24.14, 27.12, 17.88, 28.63, 34.88, 49.66, 23.66, 19.25, 21.69, 14.08, 24.85, 18.86, 33.72, 17.72, 23.2, 18.22, 34.68, 16.24, 46.5, 25.49, 16.17, 23.4, 10.87, 23.28, 26.41, 22.5, 21.6, 44.28, 17.19, 19.9, 29.75, 18.54, 27.14, 23.76, 24.1, 18.69, 15.66, 17.73, 33.09, 50.63, 24.87, 19.56, 27.05, 16.21, 37.71, 32.14, 24.88, 21.33, 31.02, 15.14, 21.25, 9.7, 19.02, 25.2, 40.82, 24.32, 21.8, 23.09, 33.45, 30.07, 26.65, 35.18, 33.81, 41.86, 40.87] },
      ]),
  },
  {
    id: 'mvYield',
    label: 'Plant yield: fertilizer, soil and rainfall',
    description: 'Invented yields of pots with three fertilizers in two soils and unequal group sizes, with the rainfall each pot got. Try Adjusted means and contrasts.',
    build: () =>
      makeMultivarTable('Plant yield', [
        { title: "Fertilizer", values: ["None", "None", "None", "None", "None", "None", "None", "None", "None", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Nitrate", "Compost", "Compost", "Compost", "Compost", "Compost", "Compost", "Compost", "Compost", "Compost", "Compost", "Compost"] },
        { title: "Soil", values: ["Clay", "Clay", "Clay", "Clay", "Clay", "Sand", "Sand", "Sand", "Sand", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Clay", "Sand", "Sand", "Sand", "Sand", "Sand", "Sand", "Clay", "Clay", "Clay", "Clay", "Clay", "Sand", "Sand", "Sand", "Sand", "Sand", "Sand"] },
        { title: "Rainfall (mm)", values: [47.9, 64.5, 55.0, 54.5, 65.2, 60.9, 65.7, 38.0, 75.6, 43.9, 61.5, 57.6, 67.8, 37.4, 60.3, 59.7, 61.9, 62.1, 71.9, 54.5, 59.6, 67.0, 77.2, 66.0, 68.3, 66.7, 72.7, 57.9, 44.9, 42.4, 53.6, 49.8, 75.6] },
        { title: "Yield (g)", values: [27.7, 31.3, 34.1, 30.4, 32.5, 28.3, 32.4, 20.6, 29.4, 32.8, 33.5, 31.3, 35.7, 27.7, 35.8, 36.6, 31.7, 33.1, 37.3, 31.7, 31.2, 31.2, 35.5, 35.3, 36.6, 36.9, 40.3, 32.1, 26.6, 23.6, 28.5, 29.4, 38.8] },

      ]),
  },
  {
    id: 'mvSuperplot',
    label: 'Cell speed in four experiments (SuperPlot)',
    description: 'Invented speeds of single cells, vehicle against drug, measured in four separate experiments. Shown as a SuperPlot: the test uses the four experiment means.',
    build: () =>
      makeMultivarTable('Cell speed', [
        { title: "Condition", values: ["Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Vehicle", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug", "Drug"] },
        { title: "Experiment", values: ["Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4", "Exp 4"] },
        { title: "Speed (µm/min)", values: [8.54, 8.84, 7.88, 9.61, 9.41, 11.27, 8.53, 8.72, 12.96, 8.86, 12.01, 10.8, 8.76, 10.52, 7.35, 9.31, 11.79, 6.85, 9.79, 9.38, 5.45, 7.8, 8.14, 8.59, 8.36, 4.45, 8.87, 7.99, 9.93, 6.77, 8.31, 8.91, 8.08, 5.88, 5.95, 5.54, 7.06, 5.9, 8.41, 12.89, 13.24, 12.1, 11.22, 11.87, 12.92, 9.83, 13.06, 11.53, 8.96, 9.82, 9.28, 11.53, 9.6, 11.15, 9.14, 9.66, 10.98, 10.74, 10.22, 10.0, 8.13, 7.68, 13.48, 10.47, 12.1, 10.66, 8.42, 10.54, 9.72, 10.04, 10.01, 6.63, 10.03, 9.59, 7.21, 6.04, 7.67, 11.83, 11.44, 6.03, 11.22, 6.23, 7.15, 6.02, 6.62, 8.23, 8.84, 10.43, 4.82, 5.88, 8.41, 6.23, 6.98, 8.85, 8.58, 7.26, 9.45, 7.15, 9.73, 9.54, 8.89, 8.14, 8.66, 7.19, 10.39, 10.1, 8.53, 7.75, 11.72, 7.35, 4.99, 6.72, 6.69, 4.24, 4.72, 1.95, 8.01, 5.8, 8.07, 6.21, 6.97, 5.48, 5.44, 5.72, 5.98, 3.47, 7.31, 8.13, 7.82, 6.1, 9.5, 8.67, 10.04, 11.06, 12.86, 9.09, 10.3, 8.3, 11.29, 8.96, 7.45, 10.9, 11.16, 9.87, 9.37, 9.74, 12.85, 11.66, 8.71, 9.91, 14.3, 4.87, 5.96, 7.05, 7.32, 7.18, 6.62, 6.49, 9.41, 9.11, 10.02, 10.92, 8.63, 11.06, 8.25, 8.13, 5.51, 6.96, 8.95, 9.94] },
      ]),
  },
  {
    id: 'mvCombo',
    label: "Two drugs crossed: cell viability (synergy)",
    description: "Invented viability readings of a 5 x 5 block of two drugs, in duplicate, with untreated wells. Try Drug combination synergy.",
    build: () =>
      makeMultivarTable("Drug combination", [
        { title: "Drug A (\u00b5M)", values: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3] },
        { title: "Drug B (\u00b5M)", values: [0, 0, 0.3, 0.3, 1, 1, 3, 3, 10, 10, 0, 0, 0.3, 0.3, 1, 1, 3, 3, 10, 10, 0, 0, 0.3, 0.3, 1, 1, 3, 3, 10, 10, 0, 0, 0.3, 0.3, 1, 1, 3, 3, 10, 10, 0, 0, 0.3, 0.3, 1, 1, 3, 3, 10, 10] },
        { title: "Reading", values: [103.7, 101.5, 84.8, 90.5, 69.7, 71.0, 46.0, 45.6, 20.0, 18.6, 92.7, 91.2, 72.2, 73.7, 52.7, 56.5, 30.2, 34.2, 7.9, 9.5, 74.6, 76.8, 56.1, 56.4, 30.5, 30.2, 6.5, 9.3, 0.0, 0.0, 46.9, 49.0, 32.2, 33.0, 10.3, 4.3, 0.0, 0.0, 0.0, 0.0, 22.4, 22.0, 11.6, 11.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0] },
      ]),
  },
  {
    id: 'mvClono',
    label: "Colony formation after radiation, with and without a sensitiser",
    description: "Invented colony counts from three experiments, five doses each, for cells with and without a sensitiser. Try Colony formation (clonogenic assay).",
    build: () =>
      makeMultivarTable("Colony formation", [
        { title: "Group", values: ["Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation alone", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser", "Radiation + sensitiser"] },
        { title: "Experiment", values: ["Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 1", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 2", "Exp 3", "Exp 3", "Exp 3", "Exp 3", "Exp 3"] },
        { title: "Dose (Gy)", values: [0, 2, 4, 6, 8, 0, 2, 4, 6, 8, 0, 2, 4, 6, 8, 0, 2, 4, 6, 8, 0, 2, 4, 6, 8, 0, 2, 4, 6, 8] },
        { title: "Seeded", values: [200, 250, 650, 1950, 7500, 200, 350, 800, 2500, 9650, 200, 300, 750, 2350, 9000, 200, 450, 2400, 20000, 20000, 200, 450, 2300, 20000, 20000, 200, 400, 2250, 20000, 20000] },
        { title: "Colonies", values: [80, 52, 56, 58, 58, 64, 63, 61, 62, 61, 75, 53, 57, 58, 58, 85, 51, 61, 51, 3, 85, 67, 48, 57, 4, 91, 63, 68, 65, 2] },
      ]),
  },
  {
    id: 'mvScratch',
    label: "Scratch assay: wound closure over 24 hours",
    description: "Invented wound areas (\u00b5m\u00b2) of five wells per treatment, measured five times over 24 hours. Try Wound healing (scratch assay).",
    build: () =>
      makeMultivarTable("Wound closure", [
        { title: "Well", values: ["Unt-1", "Unt-1", "Unt-1", "Unt-1", "Unt-1", "Unt-2", "Unt-2", "Unt-2", "Unt-2", "Unt-2", "Unt-3", "Unt-3", "Unt-3", "Unt-3", "Unt-3", "Unt-4", "Unt-4", "Unt-4", "Unt-4", "Unt-4", "Unt-5", "Unt-5", "Unt-5", "Unt-5", "Unt-5", "Gro-1", "Gro-1", "Gro-1", "Gro-1", "Gro-1", "Gro-2", "Gro-2", "Gro-2", "Gro-2", "Gro-2", "Gro-3", "Gro-3", "Gro-3", "Gro-3", "Gro-3", "Gro-4", "Gro-4", "Gro-4", "Gro-4", "Gro-4", "Gro-5", "Gro-5", "Gro-5", "Gro-5", "Gro-5", "Inh-1", "Inh-1", "Inh-1", "Inh-1", "Inh-1", "Inh-2", "Inh-2", "Inh-2", "Inh-2", "Inh-2", "Inh-3", "Inh-3", "Inh-3", "Inh-3", "Inh-3", "Inh-4", "Inh-4", "Inh-4", "Inh-4", "Inh-4", "Inh-5", "Inh-5", "Inh-5", "Inh-5", "Inh-5"] },
        { title: "Group", values: ["Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Untreated", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Growth factor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor", "Inhibitor"] },
        { title: "Time (h)", values: [0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24, 0, 4, 8, 12, 24] },
        { title: "Area", values: [975.3, 874.5, 750.2, 675.7, 337.3, 1119.6, 989.1, 910.4, 779.0, 419.1, 1087.5, 974.2, 850.4, 738.5, 400.9, 958.2, 852.6, 739.0, 666.2, 359.8, 862.1, 776.3, 699.0, 598.8, 354.4, 1010.9, 841.7, 685.4, 444.3, 40.4, 1145.4, 964.4, 742.2, 498.9, 45.8, 887.3, 734.3, 596.1, 458.9, 35.5, 1036.2, 854.5, 648.1, 481.0, 41.4, 1050.8, 866.5, 670.0, 463.7, 42.0, 943.1, 889.6, 849.4, 802.3, 633.7, 1029.9, 977.7, 919.2, 881.5, 704.1, 1120.0, 1066.7, 1012.1, 928.3, 774.5, 1128.5, 1068.5, 1007.8, 961.5, 749.3, 1115.5, 1052.6, 990.0, 938.7, 784.5] },
      ]),
  },

  {
    id: 'mvMissed',
    label: "Blood pressure at four visits, with visits missed",
    description: "Invented systolic pressures (mmHg) of 20 patients at four visits; six readings are missing. Try Repeated visits with missing readings (MMRM).",
    build: () =>
      makeMultivarTable("Visits", [
        { title: "Subject", values: ["P01", "P01", "P01", "P01", "P02", "P02", "P02", "P02", "P03", "P03", "P03", "P04", "P04", "P04", "P04", "P05", "P05", "P05", "P05", "P06", "P06", "P06", "P06", "P07", "P07", "P07", "P07", "P08", "P08", "P08", "P09", "P09", "P09", "P09", "P10", "P10", "P10", "P10", "P11", "P11", "P11", "P11", "P12", "P12", "P13", "P13", "P13", "P13", "P14", "P14", "P14", "P14", "P15", "P15", "P15", "P15", "P16", "P16", "P16", "P17", "P17", "P17", "P17", "P18", "P18", "P18", "P18", "P19", "P19", "P19", "P20", "P20", "P20", "P20"] },
        { title: "Group", values: ["Placebo", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Drug", "Drug", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Drug", "Drug", "Placebo", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Drug", "Drug", "Placebo", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Drug", "Placebo", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Drug", "Drug", "Placebo", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Placebo", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Drug", "Drug", "Placebo", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Drug", "Placebo", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Drug", "Drug", "Placebo", "Placebo", "Placebo", "Drug", "Drug", "Drug", "Drug"] },
        { title: "Time", values: [0, 4, 8, 12, 0, 4, 8, 12, 0, 4, 8, 0, 4, 8, 12, 0, 4, 8, 12, 0, 4, 8, 12, 0, 4, 8, 12, 0, 4, 12, 0, 4, 8, 12, 0, 4, 8, 12, 0, 4, 8, 12, 0, 4, 0, 4, 8, 12, 0, 4, 8, 12, 0, 4, 8, 12, 0, 8, 12, 0, 4, 8, 12, 0, 4, 8, 12, 0, 4, 8, 0, 4, 8, 12] },
        { title: "Value", values: [147.6, 145.5, 143.4, 144.9, 142.3, 137.7, 125.3, 120.9, 150.7, 149.8, 146.2, 150.3, 134.1, 131.2, 122.2, 132.3, 137.9, 134.3, 139.7, 148.3, 131.1, 132.1, 129.8, 141.8, 145.5, 143.8, 144.3, 151.5, 145.3, 138.5, 142.6, 143.4, 143.2, 138.7, 153.2, 134.0, 136.5, 129.9, 149.7, 145.3, 138.5, 142.9, 150.8, 144.9, 148.4, 151.1, 143.7, 146.8, 145.7, 132.1, 128.2, 125.5, 155.9, 147.3, 149.1, 154.2, 134.4, 120.7, 121.4, 149.5, 149.3, 149.8, 156.0, 144.4, 137.7, 130.0, 125.7, 139.8, 138.3, 143.9, 151.8, 145.3, 135.7, 136.6] },
      ]),
  },
  {
    id: 'mvBench',
    label: "Liver enzyme by dose, six doses",
    description: "Invented enzyme activity (U/L) in eight animals at each of six doses, the first of them the control. Try Benchmark dose and no-effect dose.",
    build: () =>
      makeMultivarTable("Dose study", [
        { title: "Dose", values: [0, 0, 0, 0, 0, 0, 0, 0, 5, 5, 5, 5, 5, 5, 5, 5, 15, 15, 15, 15, 15, 15, 15, 15, 50, 50, 50, 50, 50, 50, 50, 50, 150, 150, 150, 150, 150, 150, 150, 150, 400, 400, 400, 400, 400, 400, 400, 400] },
        { title: "Response", values: [42.19, 45.25, 41.39, 42.4, 40.3, 40.33, 38.87, 41.95, 43.12, 41.03, 43.83, 41.92, 41.54, 42.43, 42.38, 43.44, 39.72, 37.34, 41.18, 40.02, 40.96, 43.66, 39.24, 42.22, 38.01, 37.24, 38.29, 35.77, 35.41, 38.16, 37.65, 38.72, 27.34, 29.6, 26.55, 25.3, 23.74, 25.24, 28.31, 24.66, 14.78, 18.87, 16.85, 18.37, 13.91, 11.56, 17.93, 13.23] },
      ]),
  },
  {
    id: 'mvPlates',
    label: "Reporter readings on three plates",
    description: "Invented readings of three groups measured on three plates, each plate reading a little high or low. Try Batch (plate or day) correction.",
    build: () =>
      makeMultivarTable("Plates", [
        { title: "Group", values: ["Untreated", "Untreated", "Untreated", "Untreated", "Low", "Low", "Low", "Low", "High", "High", "High", "High", "Untreated", "Untreated", "Untreated", "Untreated", "Low", "Low", "Low", "Low", "High", "High", "High", "High", "Untreated", "Untreated", "Untreated", "Untreated", "Low", "Low", "Low", "Low", "High", "High", "High", "High"] },
        { title: "Batch", values: ["Plate 1", "Plate 1", "Plate 1", "Plate 1", "Plate 1", "Plate 1", "Plate 1", "Plate 1", "Plate 1", "Plate 1", "Plate 1", "Plate 1", "Plate 2", "Plate 2", "Plate 2", "Plate 2", "Plate 2", "Plate 2", "Plate 2", "Plate 2", "Plate 2", "Plate 2", "Plate 2", "Plate 2", "Plate 3", "Plate 3", "Plate 3", "Plate 3", "Plate 3", "Plate 3", "Plate 3", "Plate 3", "Plate 3", "Plate 3", "Plate 3", "Plate 3"] },
        { title: "Value", values: [1.005, 1.013, 0.943, 1.093, 1.273, 1.213, 1.178, 1.191, 1.484, 1.536, 1.544, 1.499, 1.471, 1.334, 1.393, 1.285, 1.63, 1.645, 1.637, 1.775, 2.026, 1.913, 2.13, 1.915, 0.737, 0.735, 0.637, 0.774, 0.891, 0.904, 0.829, 0.948, 1.188, 1.133, 1.326, 1.214] },
      ]),
  },

  {
    id: 'mvPk',
    label: 'Plasma concentration after a dose, six subjects',
    description: 'Invented plasma concentrations over 24 hours for six people at two dose levels. Try the Pharmacokinetics assistant.',
    build: () =>
      makeMultivarTable('Pharmacokinetics', [
        { title: "Subject", values: ["S01", "S01", "S01", "S01", "S01", "S01", "S01", "S01", "S01", "S01", "S02", "S02", "S02", "S02", "S02", "S02", "S02", "S02", "S02", "S02", "S03", "S03", "S03", "S03", "S03", "S03", "S03", "S03", "S03", "S03", "S04", "S04", "S04", "S04", "S04", "S04", "S04", "S04", "S04", "S04", "S05", "S05", "S05", "S05", "S05", "S05", "S05", "S05", "S05", "S05", "S06", "S06", "S06", "S06", "S06", "S06", "S06", "S06", "S06", "S06"] },
        { title: "Group", values: ["100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "100 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg", "200 mg"] },
        { title: "Time (h)", values: [0, 0.25, 0.5, 1, 2, 4, 6, 8, 12, 24, 0, 0.25, 0.5, 1, 2, 4, 6, 8, 12, 24, 0, 0.25, 0.5, 1, 2, 4, 6, 8, 12, 24, 0, 0.25, 0.5, 1, 2, 4, 6, 8, 12, 24, 0, 0.25, 0.5, 1, 2, 4, 6, 8, 12, 24, 0, 0.25, 0.5, 1, 2, 4, 6, 8, 12, 24] },
        { title: "Concentration (ng/mL)", values: [0.0, 1.285, 1.968, 2.619, 3.011, 2.096, 1.785, 1.517, 1.095, 0.272, 0.0, 0.717, 1.295, 2.098, 2.198, 2.24, 2.032, 1.544, 1.125, 0.386, 0.0, 1.157, 1.748, 2.493, 3.218, 2.748, 2.181, 1.626, 1.142, 0.303, 0.0, 2.161, 3.96, 5.899, 6.696, 5.414, 4.237, 3.692, 2.136, 0.471, 0.0, 2.187, 3.417, 5.075, 5.467, 4.202, 3.439, 2.688, 2.002, 0.361, 0.0, 1.737, 2.879, 4.173, 4.823, 4.164, 3.44, 2.645, 1.745, 0.424] },
        { title: "Dose (mg)", values: [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200, 200] },
      ]),
  },
  {
    id: 'mvCalib',
    label: 'Calibration curve with blanks',
    description: 'Invented standards and four blanks from an assay. Try Detection and quantification limits.',
    build: () =>
      makeMultivarTable('Calibration', [
        { title: "Type", values: ["Blank", "Blank", "Blank", "Blank", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard", "Standard"] },
        { title: "Concentration (ng/mL)", values: [0, 0, 0, 0, 0.5, 1, 2, 5, 10, 20, 50] },
        { title: "Signal", values: [0.0037, 0.0022, 0.0119, 0.0036, 0.026, 0.0432, 0.0878, 0.2193, 0.4244, 0.8274, 2.0739] },
      ]),
  },
  {
    id: 'mvControl',
    label: 'Daily quality control at two levels',
    description: 'Invented daily readings of two control materials over forty days, with one wild reading and a small drift. Try the Quality control chart.',
    build: () =>
      makeMultivarTable('Quality control', [
        { title: "Run", values: ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6", "Day 7", "Day 8", "Day 9", "Day 10", "Day 11", "Day 12", "Day 13", "Day 14", "Day 15", "Day 16", "Day 17", "Day 18", "Day 19", "Day 20", "Day 21", "Day 22", "Day 23", "Day 24", "Day 25", "Day 26", "Day 27", "Day 28", "Day 29", "Day 30", "Day 31", "Day 32", "Day 33", "Day 34", "Day 35", "Day 36", "Day 37", "Day 38", "Day 39", "Day 40", "Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6", "Day 7", "Day 8", "Day 9", "Day 10", "Day 11", "Day 12", "Day 13", "Day 14", "Day 15", "Day 16", "Day 17", "Day 18", "Day 19", "Day 20", "Day 21", "Day 22", "Day 23", "Day 24", "Day 25", "Day 26", "Day 27", "Day 28", "Day 29", "Day 30", "Day 31", "Day 32", "Day 33", "Day 34", "Day 35", "Day 36", "Day 37", "Day 38", "Day 39", "Day 40"] },
        { title: "Level", values: ["Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 1", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2", "Level 2"] },
        { title: "Value", values: [4.983, 4.993, 5.083, 4.828, 5.136, 4.917, 5.113, 4.907, 5.002, 5.098, 5.023, 5.125, 5.246, 4.973, 4.932, 4.915, 4.885, 4.995, 5.52, 4.781, 4.962, 5.165, 5.044, 4.904, 4.94, 5.092, 5.038, 4.982, 5.12, 5.047, 4.984, 5.019, 5.143, 5.229, 5.017, 5.102, 5.088, 4.934, 5.054, 4.97, 14.833, 14.732, 14.891, 14.882, 14.264, 14.791, 14.943, 15.103, 14.802, 14.598, 14.873, 15.235, 14.872, 14.238, 14.959, 14.809, 14.8, 14.658, 14.808, 14.828, 14.322, 15.059, 14.698, 14.752, 14.666, 15.264, 15.133, 15.28, 14.693, 14.341, 14.699, 15.165, 15.21, 14.512, 15.213, 14.323, 14.76, 14.83, 15.284, 14.174] },
      ]),
  },
  {
    id: 'mvTransplant',
    label: 'Waiting list, with a transplant part way through',
    description: 'Invented follow-up of 120 people on a waiting list, written as periods: each row is a stretch of time in one state. Try the Cox model with a covariate that changes.',
    build: () =>
      makeMultivarTable('Waiting list', [
        { title: "Start (months)", values: [0, 3.7, 0, 1.1, 0, 0, 0, 1.0, 0, 0, 0, 0, 0, 0, 1.5, 0, 0.1, 0, 8.4, 0, 12.3, 0, 0, 0, 0, 0, 0, 0, 2.9, 0, 3.0, 0, 1.1, 0, 0, 0, 0, 3.4, 0, 0, 0, 7.6, 0, 1.4, 0, 15.4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2.0, 0, 3.2, 0, 0, 3.8, 0, 2.4, 0, 0, 0, 0, 0, 0, 0, 0, 0.4, 0, 0, 9.3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7.0, 0, 0, 0, 0, 0, 0, 1.6, 0, 1.8, 0, 9.4, 0, 0, 3.4, 0, 0, 8.9, 0, 0, 0, 0.1, 0, 12.1, 0, 0, 0, 3.8, 0, 0, 0, 0.4, 0, 0, 0, 0, 0, 0, 0, 2.5, 0, 0, 0, 0, 0, 3.6, 0, 0, 0, 7.0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7.0, 0, 0, 0, 0, 0, 4.9, 0, 0, 0.8, 0, 0.5] },
        { title: "Stop (months)", values: [3.7, 10.6, 1.1, 14.2, 0.4, 5.8, 1.0, 19.7, 4.7, 1.4, 3.6, 1.3, 4.4, 1.5, 6.8, 0.1, 19.3, 8.4, 18.6, 12.3, 31.2, 7.6, 4.4, 0.6, 0.7, 0.6, 12.1, 2.9, 23.2, 3.0, 8.8, 1.1, 25.9, 3.8, 8.4, 2.9, 3.4, 21.7, 6.5, 14.5, 7.6, 44.5, 1.4, 2.1, 15.4, 17.6, 11.7, 6.8, 11.5, 0.2, 12.5, 3.4, 3.3, 6.5, 2.0, 4.0, 3.2, 9.1, 18.9, 3.8, 7.0, 2.4, 35.0, 4.1, 1.2, 5.2, 26.2, 8.3, 1.6, 5.7, 0.4, 1.3, 4.8, 9.3, 13.3, 0.6, 32.6, 0.1, 0.0, 0.1, 1.9, 6.1, 0.2, 7.4, 3.3, 7.0, 10.3, 5.2, 19.2, 10.7, 12.2, 20.3, 1.6, 14.3, 1.8, 13.6, 9.4, 16.6, 0.6, 3.4, 44.5, 20.9, 8.9, 11.4, 9.3, 3.2, 0.1, 4.0, 12.1, 45.0, 2.5, 4.0, 3.8, 7.1, 8.0, 1.7, 0.4, 12.0, 3.5, 9.3, 30.6, 1.6, 9.9, 4.4, 2.5, 10.2, 14.8, 2.3, 34.0, 7.1, 3.6, 6.2, 12.8, 3.9, 7.0, 19.5, 6.9, 3.2, 0.6, 6.2, 3.3, 1.6, 4.6, 6.4, 7.0, 32.7, 10.6, 0.3, 12.4, 2.4, 4.9, 13.4, 18.9, 0.8, 5.7, 0.5, 9.1] },
        { title: "Event", values: [0, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 1, 0, 1, 0, 1] },
        { title: "State", values: ["Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Waiting", "Waiting", "Waiting", "Transplanted", "Waiting", "Waiting", "Transplanted", "Waiting", "Transplanted"] },
        { title: "Subject", values: ["S001", "S001", "S002", "S002", "S003", "S004", "S005", "S005", "S006", "S007", "S008", "S009", "S010", "S011", "S011", "S012", "S012", "S013", "S013", "S014", "S014", "S015", "S016", "S017", "S018", "S019", "S020", "S021", "S021", "S022", "S022", "S023", "S023", "S024", "S025", "S026", "S027", "S027", "S028", "S029", "S030", "S030", "S031", "S031", "S032", "S032", "S033", "S034", "S035", "S036", "S037", "S038", "S039", "S040", "S041", "S041", "S042", "S042", "S043", "S044", "S044", "S045", "S045", "S046", "S047", "S048", "S049", "S050", "S051", "S052", "S053", "S053", "S054", "S055", "S055", "S056", "S057", "S058", "S059", "S060", "S061", "S062", "S063", "S064", "S065", "S066", "S066", "S067", "S068", "S069", "S070", "S071", "S072", "S072", "S073", "S073", "S074", "S074", "S075", "S076", "S076", "S077", "S078", "S078", "S079", "S080", "S081", "S081", "S082", "S082", "S083", "S084", "S085", "S085", "S086", "S087", "S088", "S088", "S089", "S090", "S091", "S092", "S093", "S094", "S095", "S095", "S096", "S097", "S098", "S099", "S100", "S100", "S101", "S102", "S103", "S103", "S104", "S105", "S106", "S107", "S108", "S109", "S110", "S111", "S112", "S112", "S113", "S114", "S115", "S116", "S117", "S117", "S118", "S119", "S119", "S120", "S120"] },
        { title: "Age (years)", values: [56, 56, 55, 55, 47, 56, 57, 57, 49, 59, 52, 64, 41, 54, 54, 44, 44, 49, 49, 49, 49, 60, 55, 43, 71, 62, 44, 43, 43, 61, 61, 50, 50, 79, 52, 58, 39, 39, 33, 55, 38, 38, 43, 43, 51, 51, 43, 32, 50, 47, 39, 47, 67, 53, 54, 54, 66, 66, 46, 47, 47, 69, 69, 31, 50, 59, 63, 41, 50, 84, 32, 32, 38, 52, 52, 36, 38, 47, 46, 51, 47, 48, 53, 39, 39, 57, 57, 56, 56, 61, 54, 65, 43, 43, 52, 52, 52, 52, 44, 52, 52, 57, 52, 52, 72, 67, 54, 54, 56, 56, 65, 46, 44, 44, 59, 63, 48, 48, 57, 50, 46, 50, 55, 63, 67, 67, 69, 47, 57, 37, 60, 60, 66, 56, 48, 48, 36, 52, 73, 22, 47, 71, 45, 54, 42, 42, 51, 53, 43, 44, 48, 48, 34, 47, 47, 49, 49] },
      ]),
  },
  {
    id: 'mvLandmark',
    label: 'Response during follow-up, and survival after it',
    description: 'Invented follow-up of 160 people, some of whom responded at some point. Responding does nothing to survival here, which a landmark analysis shows and a plain split does not. Try the Landmark survival analysis.',
    build: () =>
      makeMultivarTable('Response and survival', [
        { title: "Time (months)", values: [24.3, 12.1, 8.2, 10.4, 3.6, 29.8, 10.7, 3.7, 6.1, 5.1, 4.1, 0.9, 9.9, 12.3, 0.8, 6.4, 0.9, 20.9, 3.2, 10.3, 14.1, 3.5, 4.2, 15.8, 6.4, 15.7, 0.7, 4.8, 10.9, 13.2, 6.7, 9.2, 8.9, 12.1, 2.8, 1.4, 8.4, 4.8, 7.3, 4.4, 1.7, 29.7, 40.0, 9.1, 5.3, 13.9, 19.4, 0.0, 8.3, 7.0, 5.2, 24.9, 25.0, 37.3, 20.4, 12.2, 9.7, 13.2, 19.4, 16.2, 15.6, 14.9, 6.0, 8.5, 33.5, 4.1, 18.0, 14.9, 12.5, 6.7, 1.9, 26.7, 8.8, 0.3, 11.9, 8.2, 8.3, 11.5, 4.6, 11.7, 5.3, 7.3, 15.5, 18.0, 10.5, 5.4, 0.6, 0.7, 2.4, 21.0, 3.8, 1.3, 10.3, 20.6, 5.5, 6.0, 1.5, 5.1, 21.0, 2.0, 6.5, 32.2, 6.2, 5.4, 30.6, 12.6, 11.2, 5.4, 1.2, 0.8, 3.6, 21.4, 1.8, 0.7, 5.7, 5.7, 15.9, 17.1, 2.9, 2.5, 5.0, 10.0, 2.8, 16.9, 7.7, 7.1, 5.6, 19.2, 10.2, 26.5, 7.2, 0.3, 19.6, 25.8, 2.1, 2.7, 6.8, 1.2, 13.2, 3.1, 20.4, 7.3, 0.6, 0.2, 5.7, 1.7, 3.2, 6.0, 10.2, 9.3, 7.4, 5.7, 2.6, 5.1, 1.3, 10.2, 3.4, 12.4, 13.7, 8.7] },
        { title: "Event", values: [0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1] },
        { title: "Status at the end", values: ["Responded", "Responded", "No response", "No response", "No response", "Responded", "Responded", "No response", "Responded", "No response", "No response", "No response", "Responded", "No response", "No response", "No response", "No response", "Responded", "Responded", "No response", "No response", "No response", "No response", "Responded", "No response", "Responded", "No response", "No response", "No response", "No response", "Responded", "No response", "Responded", "Responded", "No response", "No response", "No response", "No response", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "No response", "No response", "No response", "No response", "No response", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "No response", "Responded", "Responded", "Responded", "Responded", "No response", "Responded", "Responded", "No response", "Responded", "Responded", "Responded", "No response", "No response", "Responded", "No response", "No response", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "Responded", "No response", "No response", "Responded", "Responded", "No response", "No response", "Responded", "Responded", "Responded", "Responded", "No response", "No response", "Responded", "No response", "Responded", "Responded", "No response", "No response", "Responded", "Responded", "Responded", "No response", "Responded", "No response", "No response", "Responded", "No response", "No response", "No response", "Responded", "Responded", "Responded", "No response", "No response", "No response", "Responded", "No response", "Responded", "No response", "No response", "No response", "No response", "Responded", "Responded", "Responded", "No response", "No response", "Responded", "No response", "No response", "No response", "No response", "Responded", "No response", "Responded", "Responded", "No response", "No response", "No response", "No response", "No response", "Responded", "Responded", "No response", "Responded", "No response", "No response", "No response", "No response", "Responded", "No response", "Responded", "Responded", "Responded"] },
        { title: "Time of response (months)", values: [1.3, 2.5, null, null, null, 3.7, 8.1, null, 1.5, null, null, null, 7.5, null, null, null, null, 3.9, 3.2, null, null, null, null, 6.0, null, 0.6, null, null, null, null, 5.7, null, 0.6, 0.4, null, null, null, null, 0.7, 1.5, 0.4, 8.1, 4.4, 0.6, 0.3, 7.3, null, null, null, null, null, 12.2, 3.5, 9.8, 3.1, 5.0, 3.4, null, 4.9, 1.3, 4.1, 0.6, null, 3.7, 1.6, null, 3.6, 8.9, 3.2, null, null, 11.5, null, null, 6.5, 0.4, 1.3, 2.6, 0.0, 4.2, 3.7, 2.8, 5.3, 2.9, 2.4, 1.3, null, null, 1.5, 0.4, null, null, 0.3, 3.5, 1.1, 1.9, null, null, 0.3, null, 5.6, 21.4, null, null, 4.8, 0.8, 2.0, null, 0.2, null, null, 1.0, null, null, null, 0.2, 2.4, 4.8, null, null, null, 0.4, null, 8.5, null, null, null, null, 1.9, 3.0, 6.1, null, null, 5.5, null, null, null, null, 2.5, null, 4.4, 1.0, null, null, null, null, null, 1.1, 1.0, null, 3.0, null, null, null, null, 1.4, null, 4.4, 1.8, 0.6] },
      ]),
  },
  {
    id: 'mvMarker',
    label: 'A marker measured at the start, and what followed',
    description: 'Invented follow-up of 200 people with one marker measured at entry. Try the Time-dependent ROC to see how well it tells apart those who had the event by a given time.',
    build: () =>
      makeMultivarTable('Marker and survival', [
        { title: "Time (months)", values: [26.0, 2.4, 13.9, 14.0, 15.1, 11.6, 10.3, 15.5, 15.0, 12.3, 2.0, 36.7, 2.3, 8.9, 14.6, 5.1, 1.6, 6.6, 13.1, 22.3, 16.9, 5.6, 5.7, 2.4, 6.8, 7.9, 8.8, 14.0, 1.3, 15.7, 16.9, 7.0, 16.8, 4.2, 36.4, 8.0, 4.3, 22.7, 36.1, 2.0, 36.0, 0.8, 14.1, 6.3, 40.0, 20.1, 9.5, 16.9, 0.5, 3.7, 1.4, 10.9, 8.9, 6.0, 14.4, 4.4, 25.5, 14.0, 4.9, 22.5, 9.9, 10.1, 31.4, 9.2, 18.0, 0.8, 7.3, 10.5, 12.2, 0.2, 10.2, 13.7, 17.4, 5.1, 3.9, 10.3, 15.3, 7.6, 11.8, 10.2, 14.6, 2.7, 18.3, 1.1, 3.7, 4.8, 35.9, 32.7, 26.3, 6.5, 0.6, 18.7, 14.2, 17.0, 5.5, 33.5, 4.6, 1.9, 1.0, 4.1, 10.8, 7.1, 2.9, 27.1, 1.2, 36.9, 9.6, 8.0, 5.4, 4.4, 16.4, 1.2, 3.6, 3.4, 13.7, 9.3, 5.4, 8.5, 38.8, 7.0, 2.6, 12.1, 1.5, 12.2, 8.8, 25.4, 0.0, 4.4, 3.6, 9.7, 3.6, 32.7, 4.4, 12.2, 32.3, 1.5, 3.5, 6.2, 9.0, 7.9, 0.5, 3.4, 12.0, 31.1, 16.3, 10.5, 17.6, 32.1, 10.2, 24.0, 13.6, 0.3, 21.4, 36.0, 6.1, 0.3, 3.1, 9.5, 3.1, 5.1, 32.8, 25.0, 4.4, 32.5, 0.5, 1.3, 13.6, 27.2, 9.9, 11.1, 2.6, 5.6, 6.9, 4.1, 25.8, 2.9, 11.2, 8.8, 23.5, 4.9, 9.8, 28.3, 36.8, 5.9, 5.1, 4.1, 15.5, 0.4, 3.1, 22.0, 13.2, 4.2, 12.4, 32.0, 1.8, 24.0, 6.4, 2.2, 7.0, 12.4] },
        { title: "Event", values: [1, 1, 0, 0, 0, 1, 1, 0, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0] },
        { title: "Marker (ng/mL)", values: [2.49, 3.75, 2.63, 2.16, 3.59, 2.83, 2.34, 1.38, 2.84, 3.64, 2.44, 3.15, 3.76, 3.3, 1.67, 2.58, 3.12, 4.51, 3.98, 2.83, 3.13, 3.73, 2.24, 3.39, 4.58, 2.71, 2.93, 2.58, 4.56, 2.88, 2.91, 1.01, 3.62, 4.01, 2.62, 4.1, 3.04, 3.84, 1.62, 3.28, 2.21, 2.78, 4.38, 3.28, 2.74, 3.14, 2.99, 3.98, 4.38, 2.85, 2.59, 4.61, 3.46, 3.38, 2.63, 2.95, 2.71, 2.7, 2.36, 2.66, 4.21, 3.66, 3.0, 2.2, 2.19, 2.74, 1.04, 3.85, 2.81, 2.49, 4.45, 2.19, 3.44, 4.06, 2.58, 3.71, 1.69, 5.52, 2.56, 2.75, 2.38, 4.29, 2.89, 2.83, 4.56, 3.88, 2.76, 1.72, 2.15, 4.84, 2.7, 2.39, 3.42, 1.79, 4.79, 2.2, 3.58, 3.0, 2.89, 3.91, 2.39, 3.04, 3.75, 3.71, 3.28, 2.37, 3.92, 3.55, 4.13, 4.06, 2.31, 4.69, 3.81, 3.38, 3.39, 2.74, 3.49, 3.07, 3.09, 3.85, 3.94, 3.07, 5.34, 2.23, 1.8, 3.93, 3.13, 4.25, 3.2, 2.97, 4.67, 3.16, 2.17, 3.87, 2.17, 5.47, 2.45, 2.52, 3.42, 3.13, 3.27, 3.54, 2.82, 2.33, 4.61, 3.55, 1.93, 3.03, 2.09, 3.11, 1.56, 3.23, 2.83, 2.37, 4.42, 3.88, 2.95, 2.85, 2.94, 3.84, 2.79, 3.35, 3.68, 4.3, 2.95, 4.52, 2.87, 2.87, 3.21, 2.79, 4.01, 3.37, 4.16, 4.0, 2.52, 2.27, 3.59, 2.42, 1.74, 4.03, 2.94, 3.37, 3.26, 3.27, 3.34, 3.54, 3.51, 5.61, 2.71, 3.35, 2.2, 2.99, 3.02, 2.84, 3.88, 2.76, 3.55, 3.78, 4.03, 2.41] },
      ]),
  },
  {
    id: 'mvSurface',
    label: 'Yield over a grid of temperature and pH',
    description: 'Invented yields from a factorial run: nine temperatures by nine pH values, with a best point in the middle. Opens as a contour plot; switch to the surface plot in Change Graph Type.',
    build: () =>
      makeMultivarTable('Response surface', [
        { title: 'Temperature (C)', values: [50, 50, 50, 50, 50, 50, 50, 50, 50, 55, 55, 55, 55, 55, 55, 55, 55, 55, 60, 60, 60, 60, 60, 60, 60, 60, 60, 65, 65, 65, 65, 65, 65, 65, 65, 65, 70, 70, 70, 70, 70, 70, 70, 70, 70, 75, 75, 75, 75, 75, 75, 75, 75, 75, 80, 80, 80, 80, 80, 80, 80, 80, 80, 85, 85, 85, 85, 85, 85, 85, 85, 85, 90, 90, 90, 90, 90, 90, 90, 90, 90] },
        { title: 'pH', values: [5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0] },
        { title: 'Yield (%)', values: [42.68, 56.69, 67.29, 74.75, 77.1, 76.08, 71.82, 63.96, 51.56, 45.66, 60.11, 71.19, 78.56, 80.65, 78.99, 75.27, 66.86, 55.34, 47.2, 62.04, 73.24, 80.85, 84.04, 82.17, 77.26, 68.61, 58.25, 48.83, 63.98, 74.78, 81.27, 85.02, 84.18, 80.29, 71.32, 60.48, 49.75, 64.92, 76.08, 82.56, 84.43, 85.15, 80.78, 73.73, 62.46, 49.77, 64.46, 74.33, 81.92, 84.76, 85.46, 81.68, 73.31, 61.2, 49.14, 63.8, 74.07, 81.04, 84.97, 84.34, 80.76, 72.43, 61.52, 46.39, 60.65, 72.5, 79.47, 83.64, 84.43, 78.59, 71.36, 59.04, 43.93, 58.95, 70.36, 76.55, 80.93, 80.82, 76.73, 69.68, 58.65] },
      ]),
  },
  {
    id: 'mvBioeq',
    label: 'Two formulations in a crossover',
    description: 'Invented AUC values from 24 subjects who took a test and a reference formulation, one in each period, in one order or the other. Try Bioequivalence.',
    build: () =>
      makeMultivarTable('Crossover study', [
        { title: 'Subject', values: ['S01', 'S01', 'S02', 'S02', 'S03', 'S03', 'S04', 'S04', 'S05', 'S05', 'S06', 'S06', 'S07', 'S07', 'S08', 'S08', 'S09', 'S09', 'S10', 'S10', 'S11', 'S11', 'S12', 'S12', 'S13', 'S13', 'S14', 'S14', 'S15', 'S15', 'S16', 'S16', 'S17', 'S17', 'S18', 'S18', 'S19', 'S19', 'S20', 'S20', 'S21', 'S21', 'S22', 'S22', 'S23', 'S23', 'S24', 'S24'] },
        { title: 'Period', values: [1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2] },
        { title: 'Treatment', values: ['Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference', 'Reference', 'Test', 'Test', 'Reference'] },
        { title: 'AUC (ng.h/mL)', values: [1732.6, 934.4, 1147.9, 939.0, 819.6, 963.4, 1055.5, 1263.1, 2451.3, 1554.5, 698.1, 602.0, 708.4, 456.5, 1278.1, 1029.9, 1802.9, 1486.2, 1781.4, 1615.8, 1716.4, 1333.7, 749.4, 773.1, 1105.3, 763.9, 1606.5, 1982.3, 869.0, 1087.3, 958.6, 888.6, 882.0, 895.0, 1776.3, 1381.0, 1349.5, 2130.9, 830.6, 971.9, 1036.0, 951.7, 1079.0, 947.9, 1209.3, 977.9, 1022.2, 716.2] },
      ]),
  },
  {
    id: 'mvValidation',
    label: 'A method measured against known amounts',
    description: 'Invented readings of five known amounts, measured three times on each of three days. Try Method validation: linearity, recovery and precision.',
    build: () =>
      makeMultivarTable('Method validation', [
        { title: 'Nominal (ug/mL)', values: [10, 10, 10, 10, 10, 10, 10, 10, 10, 25, 25, 25, 25, 25, 25, 25, 25, 25, 50, 50, 50, 50, 50, 50, 50, 50, 50, 100, 100, 100, 100, 100, 100, 100, 100, 100, 200, 200, 200, 200, 200, 200, 200, 200, 200] },
        { title: 'Run', values: ['Day 1', 'Day 1', 'Day 1', 'Day 2', 'Day 2', 'Day 2', 'Day 3', 'Day 3', 'Day 3', 'Day 1', 'Day 1', 'Day 1', 'Day 2', 'Day 2', 'Day 2', 'Day 3', 'Day 3', 'Day 3', 'Day 1', 'Day 1', 'Day 1', 'Day 2', 'Day 2', 'Day 2', 'Day 3', 'Day 3', 'Day 3', 'Day 1', 'Day 1', 'Day 1', 'Day 2', 'Day 2', 'Day 2', 'Day 3', 'Day 3', 'Day 3', 'Day 1', 'Day 1', 'Day 1', 'Day 2', 'Day 2', 'Day 2', 'Day 3', 'Day 3', 'Day 3'] },
        { title: 'Measured', values: [10.334, 10.321, 10.256, 9.984, 10.007, 10.103, 10.132, 10.098, 10.305, 25.681, 25.231, 24.993, 25.63, 25.544, 25.569, 25.164, 24.682, 25.634, 49.371, 49.833, 49.625, 50.847, 50.169, 50.359, 49.791, 50.342, 48.695, 101.385, 98.109, 101.056, 100.595, 100.631, 99.502, 100.828, 98.677, 99.631, 201.92, 200.74, 201.294, 200.054, 192.408, 199.504, 194.27, 204.581, 198.846] },
      ]),
  },
  {
    id: 'mvGage',
    label: 'Ten vials, three operators, three goes each',
    description: 'Invented readings of ten vials measured three times by each of three operators. Try Gage R&R to see how much of the spread is the measuring.',
    build: () =>
      makeMultivarTable('Gage study', [
        { title: 'Part', values: ['Vial 01', 'Vial 01', 'Vial 01', 'Vial 01', 'Vial 01', 'Vial 01', 'Vial 01', 'Vial 01', 'Vial 01', 'Vial 02', 'Vial 02', 'Vial 02', 'Vial 02', 'Vial 02', 'Vial 02', 'Vial 02', 'Vial 02', 'Vial 02', 'Vial 03', 'Vial 03', 'Vial 03', 'Vial 03', 'Vial 03', 'Vial 03', 'Vial 03', 'Vial 03', 'Vial 03', 'Vial 04', 'Vial 04', 'Vial 04', 'Vial 04', 'Vial 04', 'Vial 04', 'Vial 04', 'Vial 04', 'Vial 04', 'Vial 05', 'Vial 05', 'Vial 05', 'Vial 05', 'Vial 05', 'Vial 05', 'Vial 05', 'Vial 05', 'Vial 05', 'Vial 06', 'Vial 06', 'Vial 06', 'Vial 06', 'Vial 06', 'Vial 06', 'Vial 06', 'Vial 06', 'Vial 06', 'Vial 07', 'Vial 07', 'Vial 07', 'Vial 07', 'Vial 07', 'Vial 07', 'Vial 07', 'Vial 07', 'Vial 07', 'Vial 08', 'Vial 08', 'Vial 08', 'Vial 08', 'Vial 08', 'Vial 08', 'Vial 08', 'Vial 08', 'Vial 08', 'Vial 09', 'Vial 09', 'Vial 09', 'Vial 09', 'Vial 09', 'Vial 09', 'Vial 09', 'Vial 09', 'Vial 09', 'Vial 10', 'Vial 10', 'Vial 10', 'Vial 10', 'Vial 10', 'Vial 10', 'Vial 10', 'Vial 10', 'Vial 10'] },
        { title: 'Operator', values: ['Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem', 'Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem', 'Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem', 'Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem', 'Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem', 'Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem', 'Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem', 'Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem', 'Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem', 'Anna', 'Anna', 'Anna', 'Ben', 'Ben', 'Ben', 'Cem', 'Cem', 'Cem'] },
        { title: 'Measured', values: [25.176, 25.604, 26.149, 25.493, 25.584, 25.752, 25.068, 25.466, 25.565, 23.774, 23.923, 23.796, 23.241, 23.355, 23.419, 23.561, 23.564, 23.745, 25.002, 25.451, 25.693, 25.304, 25.468, 25.069, 25.181, 24.772, 25.402, 28.599, 28.798, 28.645, 28.15, 28.227, 27.893, 28.471, 28.235, 28.305, 26.724, 26.626, 26.983, 25.949, 26.449, 25.914, 26.383, 26.505, 26.18, 26.537, 26.5, 26.259, 26.32, 26.245, 26.202, 26.356, 25.938, 26.87, 23.28, 23.24, 23.085, 22.409, 22.831, 22.683, 22.652, 22.595, 22.658, 24.332, 24.51, 23.833, 24.355, 23.86, 23.959, 24.083, 23.75, 24.163, 26.673, 26.62, 26.766, 26.466, 26.557, 26.412, 26.358, 26.71, 26.64, 27.053, 27.105, 27.509, 27.035, 26.99, 27.47, 27.099, 27.039, 27.27] },
      ]),
  },
  {
    id: 'mvWide',
    label: 'Twelve conditions, one yield',
    description: 'Invented records of 90 plots: yield and twelve growing conditions, only a few of which really matter. Try choosing predictors with a penalty.',
    build: () =>
      makeMultivarTable('Yield and conditions', [
        { title: 'Yield (t/ha)', values: [8.913, 8.655, 7.529, 9.84, 9.33, 8.102, 9.24, 9.982, 9.343, 8.521, 8.437, 10.251, 7.848, 9.229, 8.572, 8.955, 10.981, 8.972, 10.764, 8.042, 11.17, 8.612, 8.798, 8.847, 9.063, 9.218, 10.029, 9.065, 9.036, 9.062, 7.519, 10.108, 7.725, 9.415, 7.836, 10.393, 8.406, 7.56, 8.786, 11.18, 9.016, 9.364, 8.572, 7.255, 10.728, 7.637, 11.488, 9.699, 8.792, 8.488, 10.232, 7.274, 8.466, 7.593, 8.542, 8.316, 7.799, 9.915, 9.222, 8.865, 10.437, 9.124, 8.847, 7.433, 9.76, 8.192, 10.483, 9.393, 9.854, 9.335, 8.605, 8.733, 8.808, 8.798, 9.328, 10.341, 9.427, 7.829, 9.814, 10.012, 9.633, 9.131, 9.235, 9.145, 10.74, 7.484, 8.533, 9.505, 7.589, 8.849] },
        { title: "Nitrogen (kg/ha)", values: [102.74, 92.03, 57.92, 149.91, 144.63, 80.98, 142.55, 117.59, 169.52, 108.33, 122.11, 154.98, 59.09, 129.89, 125.94, 108.35, 143.84, 115.54, 146.22, 121.69, 175.75, 101.68, 84.37, 155.6, 147.17, 123.06, 124.89, 103.21, 152.13, 92.02, 103.1, 114.05, 92.34, 159.54, 90.61, 159.7, 111.18, 59.01, 63.29, 112.05, 136.42, 169.25, 93.41, 79.3, 173.62, 120.61, 144.19, 152.79, 155.64, 101.2, 163.91, 111.81, 95.73, 53.64, 107.94, 112.66, 118.29, 134.03, 133.89, 115.53, 146.63, 139.94, 124.41, 60.29, 137.46, 98.27, 152.99, 143.85, 145.2, 128.36, 107.62, 100.49, 117.46, 164.86, 117.06, 143.38, 95.02, 88.24, 144.59, 165.91, 131.29, 75.21, 154.31, 112.08, 175.36, 77.93, 105.09, 131.59, 73.57, 115.9] },
        { title: "Phosphorus (kg/ha)", values: [64.04, 40.49, 74.81, 49.84, 32.82, 54.26, 47.51, 37.29, 63.3, 46.78, 33.27, 38.59, 47.45, 34.46, 60.46, 43.84, 70.68, 65.45, 52.09, 54.04, 65.55, 59.31, 26.04, 44.04, 34.29, 53.03, 53.89, 52.08, 36.38, 48.83, 46.6, 33.22, 51.6, 58.5, 47.19, 57.93, 36.06, 47.08, 41.52, 46.97, 52.81, 40.94, 48.77, 25.5, 54.41, 39.26, 55.31, 47.76, 52.83, 44.37, 23.82, 52.08, 35.61, 36.65, 59.13, 51.58, 51.11, 49.05, 57.37, 47.99, 54.46, 52.11, 42.8, 52.56, 29.43, 50.82, 38.97, 43.14, 71.4, 36.31, 65.44, 42.29, 61.86, 26.54, 47.79, 43.16, 16.67, 40.8, 38.21, 43.24, 38.09, 59.95, 45.67, 50.43, 50.28, 42.31, 53.23, 50.3, 24.82, 61.25] },
        { title: "Potassium (kg/ha)", values: [110.36, 81.66, 90.13, 95.89, 61.08, 83.67, 90.26, 78.04, 73.09, 83.16, 102.01, 108.49, 90.44, 107.23, 108.67, 59.41, 102.87, 102.11, 76.79, 70.68, 88.92, 149.34, 89.71, 91.95, 88.46, 93.4, 79.96, 91.52, 85.15, 134.44, 64.48, 87.43, 97.9, 91.61, 118.82, 112.94, 98.15, 78.24, 28.77, 79.96, 81.55, 79.55, 53.52, 77.14, 95.05, 92.04, 70.42, 108.63, 76.2, 109.42, 72.8, 67.42, 93.49, 79.97, 51.84, 101.96, 129.97, 90.53, 107.21, 65.11, 96.73, 145.56, 95.96, 106.64, 63.91, 80.94, 80.91, 65.99, 92.7, 110.51, 86.3, 97.08, 117.07, 96.53, 78.1, 101.19, 95.48, 76.56, 104.16, 88.64, 109.79, 93.96, 89.27, 78.64, 83.02, 108.15, 83.82, 110.05, 105.71, 110.21] },
        { title: "Soil pH", values: [6.03, 6.07, 6.41, 6.97, 7.27, 5.83, 4.29, 6.7, 6.26, 6.21, 6.59, 6.04, 6.83, 6.99, 6.59, 6.5, 6.12, 6.03, 6.25, 6.01, 6.15, 7.05, 6.66, 5.99, 5.94, 6.51, 7.7, 6.56, 5.98, 6.41, 6.45, 6.82, 6.37, 6.19, 5.86, 6.42, 5.8, 7.24, 7.09, 6.16, 6.94, 7.38, 6.51, 6.6, 6.6, 6.54, 6.18, 7.04, 6.15, 5.67, 6.28, 6.3, 6.18, 6.23, 6.43, 6.85, 6.4, 7.07, 7.01, 6.49, 6.37, 6.15, 5.55, 6.45, 7.08, 5.07, 6.17, 6.23, 7.09, 6.46, 6.69, 7.29, 6.26, 6.32, 5.83, 6.24, 6.78, 6.77, 6.92, 5.91, 6.89, 7.02, 6.71, 7.0, 7.77, 6.4, 6.81, 5.65, 6.47, 7.08] },
        { title: "Organic matter (%)", values: [3.03, 3.75, 1.44, 3.02, 3.2, 4.12, 2.86, 5.09, 1.18, 3.15, 3.19, 3.53, 4.29, 3.84, 2.76, 4.17, 2.52, 3.35, 3.54, 2.56, 4.08, 2.98, 3.31, 1.63, 2.82, 2.09, 2.58, 3.51, 2.69, 4.7, 2.1, 3.3, 2.97, 2.89, 1.59, 2.58, 3.6, 2.74, 4.6, 3.56, 3.21, 2.23, 3.41, 2.86, 2.85, 3.57, 3.0, 4.48, 2.65, 2.28, 4.5, 0.79, 4.33, 3.33, 3.87, 3.21, 3.08, 3.35, 3.96, 2.67, 3.52, 2.98, 4.24, 2.26, 3.49, 2.6, 3.64, 2.09, 3.35, 2.85, 3.43, 4.2, 2.36, 1.86, 2.98, 2.56, 3.39, 3.42, 2.92, 3.11, 3.55, 2.6, 1.76, 3.01, 3.19, 3.82, 2.79, 3.67, 2.32, 2.9] },
        { title: "Clay (%)", values: [10.96, 28.06, 31.17, 24.0, 32.02, 20.83, 12.55, 24.33, 29.8, 20.46, 22.83, 27.49, 23.98, 35.4, 33.77, 32.98, 31.43, 31.04, 21.47, 21.52, 18.38, 32.05, 30.58, 24.54, 20.44, 29.84, 30.96, 18.98, 22.76, 41.06, 28.97, 17.22, 40.4, 24.03, 34.79, 33.67, 27.53, 20.51, 37.04, 21.27, 21.7, 37.13, 20.73, 28.16, 23.36, 18.82, 33.01, 27.88, 29.34, 33.18, 22.05, 34.29, 16.9, 34.45, 31.9, 31.58, 32.84, 25.39, 26.18, 27.1, 37.25, 29.13, 28.73, 33.08, 23.2, 25.14, 27.33, 28.65, 34.78, 16.44, 30.99, 26.49, 30.47, 18.22, 19.72, 10.69, 28.9, 35.04, 33.72, 30.51, 31.37, 30.48, 32.38, 36.44, 26.68, 29.76, 25.25, 32.59, 29.94, 18.46] },
        { title: "Sand (%)", values: [28.64, 39.65, 37.85, 50.46, 41.0, 42.55, 36.96, 36.63, 23.96, 34.71, 27.17, 55.55, 47.23, 16.64, 43.93, 48.38, 53.29, 35.12, 39.76, 45.34, 45.27, 44.27, 26.66, 47.27, 35.22, 34.72, 43.47, 37.43, 47.35, 36.32, 47.03, 38.25, 34.24, 48.71, 39.99, 40.91, 34.92, 52.31, 38.26, 52.94, 41.74, 37.52, 48.25, 44.3, 42.06, 52.03, 49.66, 36.29, 39.37, 35.77, 40.49, 50.42, 30.25, 28.96, 39.71, 59.84, 49.19, 44.06, 33.14, 42.23, 29.46, 39.44, 40.36, 43.71, 43.72, 36.94, 64.34, 26.65, 44.37, 50.58, 50.97, 29.27, 47.19, 54.49, 43.44, 26.67, 55.63, 44.19, 41.83, 42.75, 63.96, 35.49, 56.86, 44.43, 35.88, 59.25, 41.29, 22.11, 33.76, 50.16] },
        { title: "Rainfall (mm)", values: [663.56, 470.63, 579.31, 692.43, 519.98, 516.8, 608.73, 582.75, 551.34, 617.5, 470.4, 534.04, 447.38, 470.98, 533.41, 333.07, 729.45, 718.26, 670.18, 314.14, 511.14, 512.02, 582.0, 457.56, 526.29, 701.12, 638.45, 589.43, 708.57, 647.39, 431.85, 689.97, 502.99, 557.5, 534.65, 651.76, 483.73, 464.74, 637.13, 783.13, 592.33, 449.86, 479.82, 437.2, 583.09, 481.79, 583.11, 368.05, 687.2, 438.51, 493.51, 686.62, 575.49, 583.62, 536.07, 430.76, 484.25, 618.46, 483.92, 496.91, 546.28, 540.21, 456.6, 616.72, 537.88, 445.28, 554.26, 642.17, 472.63, 565.05, 474.21, 632.39, 577.44, 499.49, 702.64, 622.41, 670.22, 600.54, 570.71, 572.99, 577.43, 609.76, 689.39, 432.05, 561.62, 433.37, 444.79, 621.23, 506.01, 465.14] },
        { title: "Mean temperature (C)", values: [17.2, 19.24, 16.0, 16.92, 19.98, 19.38, 16.11, 16.54, 16.59, 17.47, 15.51, 16.98, 15.32, 17.07, 15.11, 17.66, 18.59, 16.06, 15.7, 19.18, 17.37, 17.23, 16.03, 17.04, 20.01, 18.71, 16.2, 17.38, 16.17, 14.41, 22.77, 20.15, 16.74, 16.01, 19.9, 17.86, 16.83, 16.06, 18.41, 18.89, 17.42, 14.37, 14.8, 17.52, 18.76, 15.98, 19.56, 13.69, 17.31, 18.08, 13.63, 14.05, 15.9, 18.04, 16.27, 19.23, 19.79, 15.17, 19.95, 18.2, 15.86, 17.04, 17.98, 15.68, 20.04, 17.9, 15.65, 19.58, 19.19, 19.02, 14.31, 19.04, 18.51, 14.42, 17.97, 15.34, 15.96, 15.26, 14.54, 16.11, 18.7, 19.39, 19.53, 17.78, 14.98, 14.79, 19.74, 18.24, 20.68, 14.24] },
        { title: "Sunshine (h/day)", values: [4.2, 6.7, 5.47, 6.49, 5.48, 4.68, 5.87, 5.93, 6.69, 5.82, 6.56, 3.84, 6.73, 6.96, 5.95, 5.06, 5.33, 5.67, 7.16, 6.5, 5.06, 4.84, 4.84, 7.08, 5.9, 4.87, 6.9, 7.19, 7.79, 4.89, 6.1, 6.45, 6.13, 6.72, 6.29, 6.26, 6.68, 3.71, 6.24, 4.99, 6.5, 7.23, 5.21, 9.28, 7.52, 7.19, 5.53, 6.92, 6.47, 5.4, 5.08, 7.19, 6.47, 6.14, 5.04, 6.86, 5.99, 7.47, 7.01, 6.35, 8.01, 6.55, 5.58, 3.71, 6.64, 6.69, 4.96, 6.58, 6.8, 6.84, 6.76, 7.22, 6.21, 4.02, 5.09, 6.04, 5.73, 8.06, 6.8, 6.84, 4.83, 4.32, 7.0, 6.88, 5.65, 5.96, 5.83, 6.3, 4.16, 7.28] },
        { title: "Plant spacing (cm)", values: [28.36, 17.64, 20.2, 22.24, 18.19, 22.88, 18.24, 16.97, 21.25, 19.64, 26.82, 20.62, 15.45, 24.78, 21.1, 17.63, 18.79, 23.74, 19.23, 23.74, 17.9, 22.14, 23.26, 20.82, 19.5, 28.3, 29.05, 20.41, 18.45, 23.95, 26.27, 21.7, 26.76, 16.06, 16.03, 21.97, 14.42, 22.6, 23.23, 28.37, 23.96, 23.14, 20.89, 11.68, 23.87, 21.01, 22.67, 20.81, 26.15, 22.08, 19.46, 35.89, 23.89, 25.49, 21.26, 27.13, 19.0, 28.76, 21.44, 28.59, 16.22, 20.56, 23.35, 22.35, 23.83, 19.4, 22.59, 17.42, 23.25, 20.2, 16.32, 15.96, 15.07, 23.15, 24.17, 16.03, 22.39, 20.86, 23.92, 26.65, 26.28, 23.96, 20.86, 22.14, 19.72, 27.83, 23.67, 29.08, 16.89, 21.37] },
        { title: "Seed weight (mg)", values: [36.45, 32.42, 35.08, 34.55, 32.22, 45.96, 35.34, 39.19, 41.33, 48.58, 37.39, 43.63, 38.54, 32.28, 39.91, 38.3, 37.33, 38.74, 38.43, 45.16, 39.12, 30.84, 35.33, 46.39, 35.31, 39.41, 26.35, 35.89, 43.45, 47.36, 32.43, 43.3, 37.09, 31.93, 43.2, 38.01, 36.08, 33.0, 29.84, 35.37, 37.74, 41.74, 36.69, 39.97, 30.07, 40.77, 37.18, 33.67, 38.86, 32.96, 46.99, 34.02, 38.79, 38.32, 48.6, 32.86, 40.83, 41.58, 34.91, 38.78, 36.37, 44.95, 45.67, 26.71, 39.37, 29.6, 45.48, 27.0, 39.88, 38.52, 37.32, 33.8, 40.15, 34.61, 46.07, 36.55, 34.74, 26.98, 31.46, 31.61, 30.95, 48.76, 36.02, 27.86, 50.56, 32.68, 45.24, 45.45, 39.39, 34.06] },
      ]),
  },
  {
    id: 'mvDxTest',
    label: 'A rapid test against the laboratory answer',
    description: 'Invented results for 320 patients: a rapid test, a second rapid test on the same patients, and what the laboratory found. Try how good a diagnostic test is.',
    build: () =>
      makeMultivarTable('Rapid test', [
        { title: 'Disease', values: ["No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes"] },
        { title: 'Test', values: ["Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Positive", "Positive", "Negative", "Positive", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Positive", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Positive", "Positive", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Positive", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Positive", "Positive"] },
        { title: 'Second test', values: ["Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Positive", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive"] },
      ]),
  },
  {
    id: 'mvGrowth',
    label: 'Three cultures followed for twelve hours',
    description: 'Invented optical density readings every half hour for three cultures, two wells each. Try growth curves for the lag, the fastest rate and where it levels off.',
    build: () =>
      makeMultivarTable('Growth curves', [
        { title: 'Culture', values: ["Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Wild type", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Knockout", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued", "Rescued"] },
        { title: 'Time (h)', values: [0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0, 11.5, 12.0, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0, 11.5, 12.0, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0, 11.5, 12.0, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0, 11.5, 12.0, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0, 11.5, 12.0, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5, 7.0, 7.5, 8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0, 11.5, 12.0] },
        { title: 'Reading', values: [0.0498, 0.0743, 0.0899, 0.1251, 0.1874, 0.267, 0.3878, 0.5569, 0.6916, 0.812, 0.9483, 1.0489, 1.1048, 1.0969, 1.1635, 1.1556, 1.1442, 1.1507, 1.1843, 1.1751, 1.1542, 1.1865, 1.1822, 1.182, 1.1897, 0.0591, 0.0443, 0.0938, 0.1323, 0.1935, 0.2855, 0.3927, 0.5349, 0.6743, 0.8041, 0.951, 1.0312, 1.0931, 1.1378, 1.1786, 1.1414, 1.155, 1.1962, 1.1614, 1.1864, 1.1634, 1.1748, 1.1889, 1.1598, 1.1709, 0.0191, 0.0763, 0.0469, 0.0713, 0.0573, 0.0805, 0.0817, 0.1267, 0.1607, 0.2405, 0.28, 0.3673, 0.4356, 0.5172, 0.5937, 0.6483, 0.7535, 0.7897, 0.8309, 0.874, 0.8747, 0.8933, 0.8931, 0.9512, 0.9464, 0.0579, 0.0381, 0.0235, 0.0244, 0.0871, 0.1055, 0.0968, 0.1236, 0.1637, 0.2339, 0.273, 0.3358, 0.4301, 0.527, 0.5818, 0.6447, 0.7364, 0.7711, 0.8034, 0.8791, 0.8942, 0.9028, 0.9009, 0.9248, 0.9214, 0.0232, 0.0588, 0.0451, 0.0784, 0.1552, 0.2006, 0.281, 0.4033, 0.5102, 0.6992, 0.7892, 0.8879, 0.9836, 1.0531, 1.0564, 1.08, 1.068, 1.0976, 1.0918, 1.1168, 1.1192, 1.1361, 1.1157, 1.1296, 1.0986, 0.0362, 0.059, 0.0806, 0.1011, 0.1493, 0.2025, 0.2839, 0.41, 0.5286, 0.6426, 0.7784, 0.883, 0.9571, 0.9915, 1.0414, 1.0908, 1.1091, 1.097, 1.1193, 1.1319, 1.1236, 1.1234, 1.1277, 1.1265, 1.1161] },
      ]),
  },
  {
    id: 'mvBearings',
    label: 'Which way the animals went',
    description: 'Invented release bearings for 140 animals, before and after dusk. Try angles, bearings and times of day for the mean direction and a rose diagram.',
    build: () =>
      makeMultivarTable('Release bearings', [
        { title: 'Group', values: ["Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "Before dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk", "After dusk"] },
        { title: 'Angle (degrees)', values: [175.19, 192.42, 247.17, 207.51, 209.82, 180.65, 179.21, 180.25, 197.46, 201.12, 190.1, 180.56, 216.81, 169.51, 189.76, 169.27, 207.81, 212.88, 241.57, 244.93, 196.3, 200.68, 145.86, 248.26, 149.42, 205.11, 213.63, 213.66, 199.07, 174.98, 198.57, 169.72, 215.27, 197.58, 229.7, 200.06, 242.85, 177.46, 194.07, 166.22, 149.34, 201.81, 212.83, 168.28, 199.94, 168.19, 197.69, 200.41, 199.58, 245.58, 227.9, 191.77, 226.85, 189.17, 112.42, 201.47, 190.54, 203.29, 208.56, 235.88, 239.12, 267.53, 193.97, 211.96, 232.25, 259.13, 170.76, 211.83, 155.43, 211.86, 263.08, 6.71, 291.73, 263.32, 256.94, 255.33, 238.72, 220.35, 234.41, 256.34, 271.02, 219.58, 265.19, 267.52, 229.6, 331.2, 279.83, 258.76, 225.47, 233.68, 249.13, 184.89, 212.28, 265.55, 256.09, 268.34, 336.25, 228.5, 294.84, 237.93, 197.55, 257.8, 248.37, 282.19, 202.75, 249.38, 298.51, 278.79, 308.65, 245.03, 285.14, 253.42, 247.33, 236.0, 235.92, 253.41, 268.8, 278.2, 288.22, 255.71, 312.94, 271.47, 295.85, 265.93, 288.64, 298.78, 254.81, 326.63, 261.21, 297.13, 227.19, 252.09, 277.66, 308.26, 303.06, 238.1, 0.86, 278.25, 255.55, 223.19] },
      ]),
  },
  {
    id: 'mvRates',
    label: 'Notifications in two districts',
    description: 'Invented monthly case notifications for two districts by age band, with the population behind each one. Try rates for standardised rates and a scan for months that ran high.',
    build: () =>
      makeMultivarTable('Notifications', [
        { title: 'Group', values: ["Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Riverside", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest", "Hillcrest"] },
        { title: 'Stratum', values: ["Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "Under 20", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "20 to 59", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over", "60 and over"] },
        { title: 'Period', values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
        { title: 'Cases', values: [0, 1, 2, 0, 0, 2, 2, 0, 0, 1, 0, 1, 2, 4, 5, 3, 2, 4, 1, 4, 1, 1, 1, 1, 5, 0, 1, 2, 1, 2, 1, 1, 3, 2, 2, 1, 0, 0, 0, 0, 1, 2, 1, 1, 0, 1, 0, 1, 2, 2, 2, 0, 3, 3, 7, 2, 1, 1, 2, 1, 5, 5, 3, 0, 6, 10, 15, 11, 3, 7, 6, 6] },
        { title: 'Person-time', values: [750.0, 750.0, 750.0, 750.0, 750.0, 750.0, 750.0, 750.0, 750.0, 750.0, 750.0, 750.0, 1750.0, 1750.0, 1750.0, 1750.0, 1750.0, 1750.0, 1750.0, 1750.0, 1750.0, 1750.0, 1750.0, 1750.0, 500.0, 500.0, 500.0, 500.0, 500.0, 500.0, 500.0, 500.0, 500.0, 500.0, 500.0, 500.0, 333.3, 333.3, 333.3, 333.3, 333.3, 333.3, 333.3, 333.3, 333.3, 333.3, 333.3, 333.3, 1000.0, 1000.0, 1000.0, 1000.0, 1000.0, 1000.0, 1000.0, 1000.0, 1000.0, 1000.0, 1000.0, 1000.0, 1166.7, 1166.7, 1166.7, 1166.7, 1166.7, 1166.7, 1166.7, 1166.7, 1166.7, 1166.7, 1166.7, 1166.7] },
        { title: 'Standard population', values: [20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 20000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 55000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000, 25000] },
      ]),
  },
  {
    id: 'mvSurveyWeights',
    label: 'A health survey with sampling weights',
    description: 'An invented household survey of blood pressure in three districts, where one district was deliberately over-sampled. Each row carries the number of people it stands for. Try weighted analyses to see how much the weights move the answer.',
    build: () =>
      makeMultivarTable('Health survey', [
        { title: 'Group', values: ["Northgate", "Central", "Harbour", "Northgate", "Harbour", "Northgate", "Northgate", "Central", "Northgate", "Northgate", "Central", "Central", "Harbour", "Central", "Northgate", "Harbour", "Northgate", "Central", "Central", "Northgate", "Central", "Central", "Northgate", "Northgate", "Northgate", "Central", "Central", "Harbour", "Northgate", "Northgate", "Harbour", "Central", "Northgate", "Central", "Northgate", "Northgate", "Northgate", "Central", "Northgate", "Northgate", "Harbour", "Harbour", "Harbour", "Harbour", "Northgate", "Northgate", "Central", "Central", "Harbour", "Northgate", "Central", "Northgate", "Central", "Central", "Northgate", "Northgate", "Central", "Harbour", "Northgate", "Harbour", "Central", "Northgate", "Central", "Central", "Central", "Central", "Central", "Central", "Central", "Central", "Northgate", "Northgate", "Central", "Central", "Northgate", "Central", "Northgate", "Harbour", "Harbour", "Central", "Harbour", "Central", "Harbour", "Central", "Central", "Harbour", "Harbour", "Northgate", "Harbour", "Harbour", "Harbour", "Harbour", "Northgate", "Central", "Harbour", "Harbour", "Central", "Central", "Central", "Northgate"] },
        { title: 'Value', values: [125.1, 132.4, 112.8, 154.9, 132.1, 118.9, 153.8, 99.8, 134.8, 133.4, 126.6, 131.7, 126.3, 138.8, 123.8, 122.5, 107.5, 118.8, 103.2, 128.7, 94.7, 129.9, 121.5, 121.7, 155.2, 144.8, 97.9, 124.7, 122.1, 137.7, 116.6, 140.0, 131.0, 115.1, 149.1, 116.5, 137.0, 111.5, 132.1, 122.8, 141.9, 99.6, 129.7, 125.0, 125.3, 129.6, 114.7, 123.6, 117.9, 140.4, 116.5, 133.0, 111.5, 122.9, 127.2, 142.3, 139.2, 140.9, 120.4, 129.3, 130.4, 119.9, 111.3, 105.1, 122.0, 106.6, 124.2, 123.1, 127.9, 146.4, 122.5, 117.2, 128.1, 101.9, 144.9, 107.9, 131.6, 141.0, 128.5, 129.3, 124.5, 112.5, 127.2, 139.7, 114.2, 109.9, 147.1, 153.1, 101.7, 147.6, 127.3, 132.7, 134.5, 121.7, 136.1, 149.1, 126.8, 87.4, 125.2, 141.6] },
        { title: 'Weight', values: [25.1, 7.2, 14.5, 21.4, 15.9, 25.7, 18.3, 7.8, 19.1, 20.4, 8.4, 7.4, 13.2, 6.2, 17.8, 13.3, 19.0, 7.2, 8.0, 19.5, 10.2, 8.5, 17.5, 27.7, 25.6, 8.1, 7.6, 13.0, 20.2, 26.0, 18.2, 9.9, 20.3, 9.3, 22.5, 25.5, 26.7, 9.5, 26.2, 19.4, 16.3, 14.8, 10.9, 14.1, 27.8, 23.4, 6.1, 9.2, 14.6, 18.5, 6.3, 20.9, 8.9, 8.8, 22.9, 24.4, 7.0, 18.1, 18.0, 17.0, 10.4, 26.2, 7.1, 8.1, 7.1, 9.7, 8.4, 9.4, 7.5, 6.1, 22.0, 27.3, 7.8, 7.1, 21.8, 8.8, 18.0, 13.6, 14.5, 6.1, 14.7, 9.1, 10.8, 7.5, 8.6, 14.2, 14.9, 19.3, 13.0, 13.1, 13.9, 16.3, 19.4, 6.9, 18.1, 16.9, 9.5, 8.3, 9.6, 25.7] },
        { title: 'X', values: [26.4, 22.2, 22.4, 21.2, 29.9, 31.1, 27.3, 22.6, 31.6, 23.8, 24.2, 21.2, 21.6, 21.5, 27.8, 27.4, 32.9, 29.9, 23.4, 30.9, 24.0, 30.1, 29.2, 35.5, 22.1, 29.7, 33.0, 21.7, 29.4, 34.1, 22.5, 27.8, 34.0, 25.9, 30.2, 37.3, 35.8, 27.4, 21.3, 32.3, 25.8, 20.6, 20.9, 24.1, 29.7, 29.0, 23.4, 27.9, 24.4, 32.2, 21.6, 30.7, 24.3, 25.8, 32.1, 20.4, 23.6, 21.9, 28.1, 30.7, 23.6, 27.2, 26.7, 25.3, 17.0, 25.0, 30.1, 24.2, 23.2, 24.3, 25.1, 28.2, 20.0, 29.4, 26.3, 25.7, 28.4, 15.1, 28.1, 16.7, 28.7, 31.6, 17.5, 25.4, 14.9, 24.9, 26.2, 21.3, 29.0, 25.3, 20.6, 21.0, 21.0, 26.6, 25.2, 30.1, 20.8, 21.5, 24.9, 29.6] },
      ]),
  },
  {
    id: 'mvExam',
    label: 'A quiz marked right or wrong',
    description: 'Invented marking of an eight-question quiz taken by 140 candidates: 1 for a right answer, 0 for a wrong one. Try item response theory to place the questions and the candidates on one scale.',
    build: () =>
      makeMultivarTable('Quiz marks', [
        { title: 'Q1', values: [0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1] },
        { title: 'Q2', values: [0, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1] },
        { title: 'Q3', values: [0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1] },
        { title: 'Q4', values: [0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 0, 0] },
        { title: 'Q5', values: [1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1] },
        { title: 'Q6', values: [0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0] },
        { title: 'Q7', values: [0, 1, 1, 1, 1, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1] },
        { title: 'Q8', values: [0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
      ]),
  },
  {
    id: 'mvNetwork',
    label: 'Four painkillers compared across trials',
    description: 'Invented published comparisons of four painkillers after dental surgery: each row is one comparison a trial made, as the change in pain score of the second treatment against the first. Try several treatments at once for a league table and a ranking.',
    build: () =>
      makeMultivarTable('Painkiller trials', [
        { title: 'Study', values: ["Trial 1", "Trial 2", "Trial 3", "Trial 4", "Trial 5", "Trial 6", "Trial 7", "Trial 8", "Trial 9", "Trial 10", "Trial 11", "Trial 12", "Trial 12", "Trial 13"] },
        { title: 'Treatment 1', values: ["Placebo", "Placebo", "Placebo", "Placebo", "Placebo", "Placebo", "Ibuprofen", "Ibuprofen", "Paracetamol", "Paracetamol", "Ibuprofen", "Placebo", "Placebo", "Placebo"] },
        { title: 'Treatment 2', values: ["Ibuprofen", "Ibuprofen", "Ibuprofen", "Paracetamol", "Paracetamol", "Combination", "Combination", "Combination", "Ibuprofen", "Codeine", "Codeine", "Ibuprofen", "Paracetamol", "Combination"] },
        { title: 'Effect', values: [-0.97, -0.89, -0.98, -0.5, -0.63, -2.05, -1.01, -0.7, -0.13, -0.57, -0.27, -0.8, -0.58, -1.57] },
        { title: 'SE', values: [0.12, 0.27, 0.15, 0.29, 0.15, 0.15, 0.24, 0.34, 0.14, 0.21, 0.16, 0.33, 0.17, 0.24] },
      ]),
  },
  {
    id: 'mvSoil',
    label: 'Soil made of sand, silt and clay',
    description: 'Invented particle shares for 66 soil samples from three fields, each adding up to 100%. Try a ternary plot, or a 3D scatter to turn it.',
    build: () =>
      makeMultivarTable('Soil texture', [
        { title: 'Field', values: ["Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "Upper field", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "River bend", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard", "Old orchard"] },
        { title: 'Sand (%)', values: [56.2, 64.4, 68.6, 66.7, 62.7, 63.2, 54.8, 61.7, 47.7, 62.5, 67.6, 67.8, 63.0, 68.7, 58.6, 58.7, 70.3, 60.7, 70.0, 55.3, 61.0, 57.9, 32.5, 27.1, 33.3, 37.2, 41.5, 34.9, 29.3, 45.8, 33.3, 39.9, 40.1, 35.2, 44.4, 32.9, 31.5, 26.7, 35.6, 39.1, 41.2, 31.9, 32.9, 23.8, 27.7, 27.5, 26.1, 37.8, 26.1, 26.1, 20.3, 31.4, 26.2, 20.6, 35.0, 24.8, 27.7, 27.5, 25.0, 22.9, 37.8, 35.0, 33.5, 27.8, 37.4, 21.9] },
        { title: 'Silt (%)', values: [26.2, 21.4, 17.6, 18.8, 24.4, 14.1, 27.0, 31.5, 26.7, 24.8, 24.0, 13.6, 24.2, 15.5, 28.1, 21.0, 21.7, 24.6, 20.9, 29.8, 23.1, 25.6, 44.5, 47.5, 36.8, 36.8, 38.3, 46.7, 40.3, 43.5, 37.7, 41.7, 42.1, 38.9, 47.3, 44.4, 44.5, 53.2, 45.3, 42.8, 36.9, 52.1, 45.2, 55.1, 28.8, 28.6, 38.7, 31.0, 34.5, 31.5, 33.8, 31.9, 29.8, 30.1, 29.3, 28.5, 32.2, 24.7, 32.9, 29.6, 28.3, 24.0, 25.2, 37.4, 26.5, 34.5] },
        { title: 'Clay (%)', values: [17.6, 14.2, 13.7, 14.5, 13.0, 22.6, 18.2, 6.8, 25.6, 12.7, 8.4, 18.6, 12.8, 15.8, 13.3, 20.4, 8.0, 14.6, 9.2, 14.9, 15.9, 16.5, 22.9, 25.4, 29.8, 26.0, 20.2, 18.3, 30.4, 10.7, 29.0, 18.4, 17.9, 25.9, 8.3, 22.8, 24.0, 20.1, 19.2, 18.1, 21.9, 15.9, 21.9, 21.2, 43.5, 43.9, 35.2, 31.2, 39.4, 42.4, 45.9, 36.7, 44.0, 49.3, 35.7, 46.6, 40.1, 47.9, 42.1, 47.4, 33.8, 41.0, 41.3, 34.8, 36.1, 43.5] },
      ]),
  },
  {
    id: 'mvStability',
    label: 'Three batches tested over three years',
    description: 'Invented stability readings of three batches at eight time points, drifting slowly down. Try Stability and shelf life with a limit of 95.',
    build: () =>
      makeMultivarTable('Stability', [
        { title: "Batch", values: ["Batch A", "Batch A", "Batch A", "Batch A", "Batch A", "Batch A", "Batch A", "Batch A", "Batch B", "Batch B", "Batch B", "Batch B", "Batch B", "Batch B", "Batch B", "Batch B", "Batch C", "Batch C", "Batch C", "Batch C", "Batch C", "Batch C", "Batch C", "Batch C"] },
        { title: "Time (months)", values: [0, 3, 6, 9, 12, 18, 24, 36, 0, 3, 6, 9, 12, 18, 24, 36, 0, 3, 6, 9, 12, 18, 24, 36] },
        { title: "Value (% of label)", values: [100.91, 100.63, 100.01, 98.91, 98.32, 97.83, 97.14, 95.17, 100.64, 99.77, 99.18, 98.22, 97.55, 97.22, 95.67, 93.68, 99.99, 99.77, 99.0, 98.66, 98.65, 96.93, 96.21, 94.4] },
      ]),
  },
  {
    id: 'mvProgramme',
    label: 'A programme that was not randomised',
    description: 'Invented records of 300 people: who joined a new programme, their age, severity and smoking, and the score six months later. The people who joined were older and more severe, so the plain comparison understates the programme. Try Groups that were not randomised.',
    build: () =>
      makeMultivarTable('Programme records', [
        { title: "Group", values: ["New programme", "Usual care", "Usual care", "New programme", "New programme", "New programme", "New programme", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "New programme", "New programme", "New programme", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "New programme", "New programme", "New programme", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "New programme", "New programme", "Usual care", "New programme", "New programme", "Usual care", "New programme", "Usual care", "New programme", "New programme", "New programme", "Usual care", "New programme", "Usual care", "New programme", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "Usual care", "New programme", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "New programme", "New programme", "New programme", "New programme", "New programme", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "Usual care", "Usual care", "New programme", "New programme", "New programme", "New programme", "Usual care", "Usual care", "New programme", "New programme", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "New programme", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "New programme", "New programme", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "New programme", "New programme", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "New programme", "New programme", "New programme", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "New programme", "New programme", "Usual care", "New programme", "New programme", "New programme", "Usual care", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "New programme", "New programme", "New programme", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "New programme", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "New programme", "New programme", "New programme", "New programme", "New programme", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "New programme", "New programme", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "Usual care", "New programme", "New programme", "New programme", "New programme", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "New programme", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "Usual care", "Usual care", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "Usual care", "Usual care", "New programme", "New programme", "New programme", "New programme", "New programme", "New programme", "New programme", "New programme", "New programme", "New programme", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "New programme", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "Usual care", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "New programme", "New programme", "Usual care", "Usual care", "Usual care", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "Usual care", "New programme", "New programme", "Usual care", "New programme", "New programme", "New programme", "New programme", "New programme", "Usual care", "Usual care", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "New programme", "Usual care", "Usual care", "Usual care", "Usual care", "New programme", "New programme", "New programme", "New programme", "New programme", "Usual care", "Usual care", "New programme", "Usual care", "Usual care", "New programme", "New programme", "New programme"] },
        { title: "Score at six months", values: [15.4, 15.5, 12.9, 17.4, 6.5, 22.1, 15.5, 16.6, 22.7, 19.5, 16.9, 9.1, 19.9, 28.3, 12.6, 20.0, 13.0, 21.3, 11.1, 20.7, 11.1, 3.7, 22.9, 23.0, 22.1, 9.2, 10.3, 13.7, 18.3, 11.7, 17.3, 12.8, 15.9, 20.7, 25.1, 14.4, 18.8, 15.7, 9.8, 25.0, 21.4, 21.1, 19.0, 11.1, 24.3, 6.7, 8.0, 22.6, 9.1, 0.2, 5.6, 13.6, 7.9, 10.5, 9.4, 10.0, 17.3, 16.9, 15.8, 23.9, 7.4, 17.4, 11.7, 22.1, 4.3, 11.8, 14.2, 6.5, 24.5, 17.2, 15.4, 24.1, 13.9, 8.6, 4.3, 17.7, 16.8, 12.8, 7.2, 18.0, 19.2, 24.8, 23.4, 12.7, 3.8, 23.1, 24.4, 12.1, 11.8, 9.2, 8.2, 32.3, 17.4, 3.2, 19.9, 8.5, 16.1, 7.3, 25.3, 13.4, 22.8, 27.2, 11.6, 11.9, 9.0, 5.1, 12.3, 4.5, -3.5, 10.3, 18.8, 18.2, 9.1, 19.0, 7.9, 23.5, 13.7, 14.5, 4.2, 15.2, 13.0, 9.3, 1.2, 5.3, 16.2, 15.1, 9.8, 11.7, 13.3, 12.0, 21.0, 12.1, 18.4, 15.8, 14.4, 18.2, 12.1, 6.5, 18.2, 20.4, -1.5, 29.1, 10.2, 8.9, 33.1, 7.6, 10.6, 14.7, 7.9, 12.9, 16.7, 9.3, 25.9, 21.7, 9.3, 20.6, 18.2, 20.2, 10.0, 13.1, 8.9, 9.1, 23.4, 20.8, 4.9, 16.5, 16.1, 18.5, 11.6, 11.2, 12.5, 14.6, 13.8, 9.9, 0.2, 13.3, 9.1, 13.8, 11.1, 8.4, 16.6, 12.5, 4.1, 26.4, 18.8, 12.0, 16.2, 5.2, 31.7, 13.4, 23.1, 18.0, 7.4, 9.8, 10.8, 24.0, 9.8, 23.7, 7.7, 15.5, 5.6, 8.8, 17.1, 11.1, 14.7, 8.5, 26.1, 8.2, 1.5, 9.2, 5.8, -1.3, 5.7, 14.6, 12.7, 14.8, 8.0, 10.6, 16.2, 19.7, 4.7, 19.4, 10.4, 4.1, 18.4, 13.9, 6.8, 15.9, 5.2, 15.6, 11.0, 15.2, 24.2, 12.6, 20.4, 30.6, 14.5, 10.7, 19.3, 5.6, 11.7, 10.3, 27.7, 10.0, 9.5, 1.5, 12.8, 20.9, 11.7, 21.2, 4.8, 19.9, 13.7, 17.7, 24.1, 15.6, 10.2, 9.5, 16.8, 8.5, 5.9, 8.4, 13.9, 12.9, 10.0, 18.6, 16.5, 18.6, 0.3, 10.1, 7.4, 10.8, 28.9, 21.2, 11.2, 16.5, 17.7, 8.6, 16.1, 4.4, 10.3, 15.7, 14.7, 10.7, 14.5, 1.8, 13.1, 21.6, 9.2, 24.3, 16.2, 19.9, 10.1, 14.0, 18.3, 20.9, 14.1, 5.6, 17.6, 7.1] },
        { title: "Age (years)", values: [49, 61, 37, 73, 65, 55, 55, 61, 55, 56, 66, 64, 57, 57, 60, 51, 54, 64, 57, 43, 53, 65, 55, 56, 65, 78, 50, 73, 44, 60, 45, 73, 67, 71, 48, 66, 52, 53, 64, 68, 60, 51, 49, 74, 65, 66, 82, 49, 86, 88, 76, 67, 51, 69, 53, 58, 55, 61, 72, 52, 47, 47, 47, 42, 48, 72, 51, 61, 45, 60, 39, 50, 83, 52, 70, 63, 56, 51, 72, 56, 75, 50, 59, 63, 62, 44, 51, 56, 49, 65, 64, 36, 38, 44, 59, 80, 54, 61, 46, 46, 36, 58, 68, 54, 73, 60, 58, 64, 63, 71, 49, 33, 59, 51, 58, 76, 46, 66, 68, 63, 70, 53, 51, 69, 66, 73, 60, 76, 55, 46, 36, 46, 67, 42, 53, 81, 67, 78, 47, 31, 75, 42, 59, 60, 48, 75, 75, 64, 58, 60, 46, 55, 57, 49, 67, 42, 53, 33, 63, 66, 65, 88, 68, 48, 87, 48, 67, 66, 48, 73, 62, 64, 51, 72, 49, 38, 74, 53, 58, 79, 71, 65, 70, 50, 66, 70, 66, 56, 28, 64, 59, 54, 67, 61, 60, 42, 42, 62, 59, 60, 60, 63, 58, 60, 61, 68, 52, 67, 65, 59, 53, 62, 68, 46, 59, 59, 51, 51, 41, 46, 41, 51, 52, 52, 62, 56, 50, 50, 46, 56, 56, 76, 75, 74, 81, 45, 65, 66, 63, 81, 86, 69, 65, 46, 46, 66, 57, 43, 57, 62, 68, 57, 55, 58, 60, 45, 67, 82, 67, 42, 59, 39, 38, 65, 59, 50, 35, 44, 60, 58, 66, 75, 54, 63, 56, 53, 55, 69, 47, 71, 74, 58, 61, 42, 84, 69, 60, 59, 63, 51, 61, 48, 63, 51, 68, 57, 61, 88, 67, 61] },
        { title: "Severity", values: [6.1, 4.1, 8.0, 8.9, 6.1, 9.0, 5.8, 2.8, 4.8, 4.1, 5.5, 7.1, 4.3, 5.9, 6.4, 4.7, 4.4, 6.2, 7.6, 4.9, 4.6, 5.7, 6.5, 5.0, 5.4, 5.6, 4.0, 5.7, 5.0, 8.9, 5.1, 6.8, 6.7, 4.0, 3.8, 5.2, 7.2, 5.0, 4.8, 1.0, 5.3, 6.6, 6.8, 6.8, 5.4, 5.6, 7.5, 5.8, 1.9, 7.8, 4.1, 8.5, 9.0, 7.4, 7.6, 9.3, 4.0, 6.5, 6.4, 4.3, 9.6, 5.0, 4.7, 6.5, 7.9, 4.9, 4.9, 6.9, 3.4, 4.6, 4.5, 5.2, 5.7, 9.3, 7.6, 6.0, 5.6, 7.6, 6.8, 7.6, 8.5, 4.2, 1.9, 6.0, 6.1, 6.5, 4.9, 5.6, 7.0, 7.1, 8.4, 2.1, 3.0, 8.6, 7.1, 7.4, 5.5, 5.1, 6.4, 4.3, 3.2, 4.0, 6.2, 7.1, 9.0, 6.7, 6.9, 9.0, 4.6, 4.3, 5.0, 5.8, 9.6, 5.4, 8.4, 5.1, 6.9, 7.2, 7.0, 7.4, 4.8, 8.6, 7.8, 4.7, 6.9, 4.1, 6.2, 3.9, 7.3, 10.0, 8.6, 7.3, 4.4, 6.7, 8.1, 5.8, 6.2, 3.0, 4.5, 2.7, 9.4, 6.9, 7.3, 5.6, 3.4, 6.3, 4.9, 4.3, 6.1, 6.2, 5.7, 4.6, 4.2, 6.0, 8.2, 3.1, 4.8, 5.7, 5.7, 4.9, 9.5, 6.7, 4.2, 2.6, 5.7, 8.7, 6.3, 1.8, 3.5, 6.2, 7.9, 6.3, 6.3, 7.9, 8.3, 4.8, 6.8, 4.3, 4.1, 7.1, 3.4, 6.3, 6.6, 7.6, 3.9, 6.7, 5.8, 8.7, 4.7, 4.0, 6.9, 4.5, 3.7, 7.6, 6.8, 1.0, 4.3, 4.0, 7.2, 8.7, 9.7, 7.3, 4.0, 4.0, 4.3, 6.9, 8.3, 2.5, 7.1, 7.7, 6.6, 10.0, 7.0, 6.1, 7.1, 5.0, 4.0, 6.8, 8.1, 5.6, 7.7, 5.3, 8.9, 6.4, 7.0, 7.4, 3.6, 5.7, 9.3, 6.1, 8.5, 7.6, 2.7, 7.3, 4.0, 6.5, 5.3, 6.0, 5.9, 6.4, 5.2, 3.6, 4.2, 7.6, 9.1, 6.4, 7.5, 7.8, 3.5, 2.6, 5.9, 2.6, 5.5, 3.3, 4.9, 4.6, 6.9, 4.8, 3.9, 6.1, 10.0, 6.9, 2.5, 6.2, 10.0, 6.3, 8.3, 8.0, 8.1, 7.9, 6.5, 5.7, 5.5, 6.2, 6.8, 3.7, 5.5, 5.9, 6.2, 5.4, 7.5, 5.8, 5.3, 3.8, 4.6, 6.4, 6.2, 2.3, 7.7, 4.7, 4.4, 8.0, 8.1, 4.7, 5.4, 3.8, 7.5, 7.6, 5.2, 8.5] },
        { title: "Smoker", values: ["Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "No", "Yes", "No", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No"] },
      ]),
  },
  {
    id: 'mvRelease',
    label: 'Release profiles of two batches',
    description: 'Invented percentage released over an hour by a reference batch and a test batch. Try Release profile similarity (f2).',
    build: () =>
      makeMultivarTable('Release profiles', [
        { title: "Time (min)", values: [5, 10, 15, 20, 30, 45, 60] },
        { title: "Reference", values: [22.4, 41.8, 58.3, 69.9, 84.2, 93.1, 97.4] },
        { title: "Test", values: [19.8, 38.2, 55.1, 67.4, 82.0, 91.8, 96.7] },
      ]),
  },
  {
    id: 'mvStages',
    label: 'How ninety people moved between grades',
    description: 'Invented grades of ninety people at entry, six months and a year. Try the Flow graph to see who moved where.',
    build: () =>
      makeMultivarTable('Grades over a year', [
        { title: "Person", values: ["P01", "P02", "P03", "P04", "P05", "P06", "P07", "P08", "P09", "P10", "P11", "P12", "P13", "P14", "P15", "P16", "P17", "P18", "P19", "P20", "P21", "P22", "P23", "P24", "P25", "P26", "P27", "P28", "P29", "P30", "P31", "P32", "P33", "P34", "P35", "P36", "P37", "P38", "P39", "P40", "P41", "P42", "P43", "P44", "P45", "P46", "P47", "P48", "P49", "P50", "P51", "P52", "P53", "P54", "P55", "P56", "P57", "P58", "P59", "P60", "P61", "P62", "P63", "P64", "P65", "P66", "P67", "P68", "P69", "P70", "P71", "P72", "P73", "P74", "P75", "P76", "P77", "P78", "P79", "P80", "P81", "P82", "P83", "P84", "P85", "P86", "P87", "P88", "P89", "P90"] },
        { title: "At entry", values: ["Severe", "Severe", "Severe", "Mild", "Mild", "Severe", "Moderate", "Mild", "Severe", "Severe", "Mild", "Severe", "Mild", "Moderate", "Severe", "Moderate", "Moderate", "Mild", "Severe", "Moderate", "Mild", "Severe", "Severe", "Moderate", "Moderate", "Severe", "Mild", "Moderate", "Severe", "Mild", "Mild", "Moderate", "Moderate", "Moderate", "Moderate", "Mild", "Moderate", "Moderate", "Mild", "Severe", "Moderate", "Moderate", "Moderate", "Moderate", "Mild", "Moderate", "Moderate", "Moderate", "Moderate", "Severe", "Severe", "Severe", "Moderate", "Mild", "Moderate", "Moderate", "Mild", "Moderate", "Moderate", "Mild", "Moderate", "Moderate", "Severe", "Mild", "Severe", "Severe", "Moderate", "Mild", "Severe", "Mild", "Moderate", "Moderate", "Moderate", "Moderate", "Moderate", "Mild", "Moderate", "Severe", "Severe", "Mild", "Moderate", "Moderate", "Moderate", "Severe", "Severe", "Moderate", "Moderate", "Severe", "Moderate", "Severe"] },
        { title: "Six months", values: ["Severe", "Severe", "Severe", "Mild", "Mild", "Moderate", "Moderate", "Mild", "Severe", "Severe", "Mild", "Severe", "Mild", "Mild", "Severe", "Mild", "Moderate", "Moderate", "Severe", "Moderate", "Mild", "Severe", "Severe", "Moderate", "Moderate", "Moderate", "Mild", "Mild", "Severe", "Moderate", "Mild", "Mild", "Moderate", "Mild", "Moderate", "Mild", "Severe", "Mild", "Mild", "Severe", "Mild", "Severe", "Mild", "Moderate", "Mild", "Mild", "Mild", "Moderate", "Severe", "Severe", "Moderate", "Severe", "Mild", "Mild", "Mild", "Mild", "Mild", "Severe", "Moderate", "Mild", "Mild", "Severe", "Moderate", "Mild", "Moderate", "Severe", "Severe", "Mild", "Severe", "Mild", "Moderate", "Mild", "Moderate", "Mild", "Severe", "Moderate", "Moderate", "Moderate", "Moderate", "Mild", "Moderate", "Mild", "Mild", "Severe", "Severe", "Mild", "Moderate", "Severe", "Moderate", "Moderate"] },
        { title: "One year", values: ["Severe", "Severe", "Moderate", "Mild", "Mild", "Mild", "Mild", "Mild", "Severe", "Severe", "Mild", "Severe", "Mild", "Mild", "Severe", "Mild", "Moderate", "Moderate", "Severe", "Severe", "Mild", "Moderate", "Moderate", "Moderate", "Mild", "Moderate", "Mild", "Moderate", "Moderate", "Moderate", "Mild", "Mild", "Moderate", "Mild", "Mild", "Mild", "Moderate", "Mild", "Mild", "Moderate", "Mild", "Severe", "Mild", "Mild", "Mild", "Mild", "Mild", "Mild", "Moderate", "Severe", "Moderate", "Severe", "Mild", "Mild", "Mild", "Mild", "Mild", "Moderate", "Moderate", "Mild", "Mild", "Moderate", "Moderate", "Mild", "Moderate", "Severe", "Moderate", "Mild", "Moderate", "Mild", "Mild", "Mild", "Moderate", "Mild", "Moderate", "Severe", "Mild", "Mild", "Mild", "Mild", "Moderate", "Moderate", "Mild", "Moderate", "Severe", "Mild", "Moderate", "Severe", "Severe", "Mild"] },
      ]),
  },
  {
    id: 'mvPredict',
    label: 'Who improved, and what went with it',
    description: 'Invented records of 150 people: who improved, their age, dose, baseline score and clinic. Three rows have no outcome yet. Try the Decision tree or the Random forest.',
    build: () =>
      makeMultivarTable("Improvement", [
        { title: "Outcome", values: ["Improved", "Improved", "No change", "Improved", "No change", "Improved", "No change", "No change", "Improved", "Improved", "No change", "Improved", "No change", "No change", "Improved", "Improved", "Improved", "Improved", "No change", "Improved", "No change", "Improved", "No change", "Improved", "No change", "No change", "No change", "Improved", "Improved", "Improved", "Improved", "Improved", "Improved", "No change", "Improved", "Improved", "Improved", "No change", "Improved", "No change", "Improved", "No change", "No change", "Improved", "No change", "No change", "Improved", "Improved", "No change", "No change", "Improved", "Improved", "Improved", "No change", "No change", "No change", "No change", "Improved", "No change", "Improved", "No change", "No change", "No change", "Improved", "Improved", "Improved", "No change", "No change", "Improved", "No change", "No change", "Improved", "No change", "Improved", "No change", "Improved", "No change", "Improved", "Improved", "No change", "No change", "Improved", "Improved", "Improved", "Improved", "Improved", "Improved", "Improved", "No change", "No change", "Improved", "Improved", "No change", "No change", "Improved", "Improved", "No change", "Improved", "No change", "No change", "No change", "Improved", "No change", "No change", "No change", "Improved", "Improved", "No change", "No change", "No change", "No change", "Improved", "No change", "No change", "Improved", "No change", "No change", "No change", "No change", "No change", "No change", "No change", "No change", "Improved", "Improved", "No change", "No change", "Improved", "Improved", "Improved", "No change", "No change", "No change", "No change", "Improved", "No change", "No change", "No change", "Improved", "No change", "Improved", "No change", "Improved", "No change", "Improved", "Improved", "Improved", "", "", ""] },
        { title: "Age (years)", values: [65, 47, 70, 61, 27, 77, 65, 66, 29, 47, 43, 74, 58, 68, 47, 35, 53, 26, 68, 57, 64, 42, 76, 72, 66, 33, 48, 24, 31, 60, 64, 76, 40, 43, 48, 33, 29, 49, 35, 60, 46, 69, 61, 39, 69, 67, 44, 38, 60, 30, 33, 22, 66, 59, 61, 66, 48, 54, 30, 28, 59, 48, 54, 65, 58, 53, 53, 39, 24, 46, 34, 45, 70, 35, 25, 38, 38, 59, 53, 66, 59, 45, 68, 31, 23, 27, 62, 48, 31, 50, 31, 61, 47, 43, 39, 57, 42, 27, 29, 76, 73, 61, 37, 76, 66, 62, 47, 37, 27, 73, 48, 33, 39, 54, 32, 70, 64, 62, 46, 57, 55, 58, 27, 45, 24, 50, 40, 30, 28, 55, 32, 74, 55, 41, 55, 23, 76, 49, 66, 27, 49, 49, 75, 54, 49, 37, 41, 51, 47, 23] },
        { title: "Dose (mg)", values: [9.9, 10.8, 1.7, 6.6, 1.3, 8.1, 3.4, 7.9, 8.7, 9.2, 1.3, 11.0, 2.8, 0.4, 6.7, 4.5, 10.0, 9.7, 3.8, 11.4, 3.5, 6.2, 3.1, 11.2, 2.0, 0.5, 5.2, 11.9, 10.7, 9.0, 10.7, 10.7, 6.2, 3.8, 9.3, 7.9, 4.5, 1.1, 9.0, 3.1, 11.2, 2.9, 1.5, 10.0, 1.8, 2.2, 7.2, 10.5, 2.4, 3.7, 9.3, 11.7, 6.0, 1.7, 0.2, 2.8, 1.6, 8.1, 1.5, 6.1, 8.3, 7.0, 2.4, 9.6, 8.6, 8.9, 1.6, 1.5, 11.1, 4.8, 3.6, 5.9, 8.0, 11.5, 3.4, 11.1, 0.3, 6.7, 7.6, 1.3, 1.7, 5.0, 11.6, 7.2, 11.2, 9.7, 5.6, 9.4, 0.2, 1.3, 10.0, 9.6, 2.8, 6.4, 7.3, 10.4, 7.2, 5.0, 4.5, 5.1, 7.8, 10.4, 5.4, 3.0, 2.8, 9.0, 9.8, 1.3, 0.8, 7.1, 1.8, 9.9, 3.7, 1.7, 11.1, 2.0, 3.4, 1.8, 1.4, 0.3, 0.7, 2.1, 0.6, 7.1, 8.2, 4.7, 3.8, 6.1, 10.5, 10.2, 0.5, 2.2, 2.8, 3.0, 6.9, 5.0, 0.6, 4.5, 6.3, 1.2, 10.0, 0.6, 11.1, 1.2, 10.1, 10.8, 11.8, 9.6, 9.4, 7.7] },
        { title: "Baseline score", values: [45.4, 47.1, 45.7, 49.4, 61.2, 24.9, 45.9, 49.6, 50.7, 44.7, 32.2, 51.0, 63.5, 34.2, 55.8, 45.0, 47.4, 38.5, 45.0, 59.7, 53.2, 63.6, 58.6, 52.0, 63.7, 52.0, 55.5, 45.3, 48.6, 41.7, 56.9, 37.4, 55.0, 46.3, 58.5, 54.8, 64.4, 54.6, 33.9, 47.4, 37.5, 43.3, 61.6, 53.7, 41.7, 38.9, 48.3, 37.1, 42.0, 50.8, 58.4, 53.5, 27.4, 50.7, 48.6, 51.7, 62.5, 29.4, 42.7, 53.3, 33.8, 61.3, 51.3, 55.6, 42.9, 55.3, 57.6, 50.1, 50.1, 50.4, 40.2, 46.7, 46.6, 51.5, 57.0, 38.5, 46.9, 61.3, 41.3, 40.6, 49.8, 55.6, 48.1, 60.0, 55.7, 55.6, 53.0, 68.9, 46.2, 30.0, 62.4, 43.9, 49.0, 59.8, 33.6, 36.7, 33.6, 40.9, 52.0, 52.7, 50.5, 35.3, 27.2, 48.5, 43.8, 52.1, 54.3, 49.2, 54.8, 50.1, 52.8, 41.7, 46.4, 49.8, 55.4, 44.5, 52.7, 45.6, 46.9, 55.5, 30.1, 36.3, 34.7, 27.0, 41.9, 54.7, 45.4, 49.8, 57.8, 59.9, 47.4, 60.2, 48.8, 40.5, 42.7, 34.7, 40.0, 44.8, 55.2, 63.5, 35.6, 51.5, 38.6, 52.3, 46.8, 31.5, 56.4, 42.6, 43.2, 38.4] },
        { title: "Clinic", values: ["Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C", "Clinic A", "Clinic B", "Clinic C"] },
      ]),
  },
  {
    id: 'mvYieldRuns',
    label: 'Reaction yield over 120 runs',
    description: 'Invented runs of a reaction: yield with the temperature, time, catalyst and stirring of each run. Try the Random forest to see which setting matters most.',
    build: () =>
      makeMultivarTable("Runs", [
        { title: "Yield (%)", values: [39.7, 50.8, 50.0, 38.1, 35.8, 49.2, 27.1, 51.6, 52.9, 42.3, 37.8, 35.9, 36.1, 34.4, 38.3, 46.3, 50.4, 51.0, 43.1, 50.8, 32.4, 39.5, 47.4, 30.7, 28.5, 36.7, 40.0, 49.9, 42.2, 44.8, 40.2, 37.9, 35.8, 41.5, 46.3, 38.5, 35.5, 33.0, 49.0, 30.6, 34.2, 51.8, 38.8, 47.9, 50.4, 42.1, 31.9, 45.5, 44.5, 51.3, 39.4, 43.7, 33.5, 37.4, 38.4, 38.6, 47.9, 45.5, 56.6, 44.0, 45.1, 43.1, 45.9, 43.5, 42.6, 36.7, 34.4, 30.0, 43.1, 36.5, 47.4, 36.2, 49.7, 49.2, 30.2, 51.5, 48.2, 50.0, 39.5, 35.8, 38.1, 47.3, 43.6, 35.7, 55.4, 35.0, 41.0, 40.2, 35.9, 32.7, 32.4, 53.4, 38.8, 42.9, 40.9, 43.8, 35.9, 36.5, 31.9, 31.0, 49.0, 42.9, 43.5, 46.3, 45.5, 37.9, 43.8, 50.7, 36.1, 39.4, 45.6, 51.2, 28.1, 50.1, 25.0, 38.8, 53.0, 32.0, 37.8, 51.8] },
        { title: "Temperature (°C)", values: [91, 105, 99, 71, 75, 104, 60, 101, 100, 83, 75, 74, 73, 82, 85, 88, 110, 100, 91, 109, 71, 68, 91, 62, 62, 86, 83, 106, 91, 86, 85, 72, 61, 70, 95, 70, 78, 60, 102, 68, 73, 104, 85, 102, 92, 97, 65, 87, 85, 104, 78, 90, 63, 79, 76, 68, 101, 79, 109, 89, 90, 92, 94, 68, 82, 72, 80, 65, 108, 71, 94, 75, 104, 93, 67, 102, 107, 105, 88, 67, 70, 106, 88, 69, 104, 92, 88, 79, 81, 72, 62, 104, 83, 87, 76, 98, 61, 79, 62, 66, 108, 93, 81, 86, 104, 77, 90, 94, 78, 86, 98, 105, 68, 107, 60, 98, 101, 67, 81, 101] },
        { title: "Time (h)", values: [1.1, 5.4, 6.6, 4.6, 6.1, 2.6, 2.4, 3.5, 2.3, 3.4, 7.6, 5.0, 3.4, 2.9, 7.7, 4.1, 7.9, 4.6, 4.6, 7.3, 6.2, 5.1, 4.0, 7.1, 3.9, 7.5, 1.5, 4.0, 4.6, 7.7, 2.8, 6.6, 5.7, 6.0, 5.4, 7.8, 3.3, 3.8, 2.4, 1.4, 2.5, 7.4, 6.9, 1.8, 5.2, 4.4, 5.2, 5.6, 3.1, 7.7, 4.3, 5.4, 5.4, 2.3, 1.4, 3.9, 6.3, 6.7, 6.1, 1.8, 7.4, 6.6, 7.1, 4.7, 7.4, 1.3, 1.2, 1.1, 2.8, 2.7, 2.3, 5.0, 1.3, 5.1, 2.2, 5.7, 1.1, 3.2, 7.6, 4.8, 6.7, 5.6, 5.3, 2.3, 5.0, 1.3, 6.6, 7.7, 7.0, 1.4, 3.4, 3.2, 1.8, 5.4, 6.6, 3.2, 7.0, 6.6, 1.9, 6.4, 7.2, 2.4, 5.0, 5.5, 5.3, 1.7, 5.6, 5.4, 6.8, 6.6, 3.3, 6.1, 7.1, 7.3, 2.1, 1.2, 5.6, 2.5, 4.9, 7.6] },
        { title: "Catalyst (%)", values: [0.88, 0.65, 1.02, 1.38, 0.38, 0.89, 0.44, 1.39, 1.69, 0.88, 0.87, 1.17, 0.59, 0.65, 0.79, 1.02, 0.35, 1.55, 1.24, 0.74, 0.34, 1.57, 0.44, 0.44, 0.44, 0.35, 1.83, 0.68, 0.75, 1.7, 1.32, 0.54, 0.98, 1.79, 0.88, 1.48, 0.37, 1.51, 1.6, 1.69, 1.41, 0.87, 0.32, 1.13, 1.56, 0.54, 0.68, 1.17, 1.55, 1.81, 0.43, 0.53, 1.64, 1.36, 1.5, 1.99, 1.89, 1.72, 1.6, 0.91, 1.35, 0.53, 1.57, 1.56, 1.5, 1.0, 0.88, 0.96, 0.26, 1.72, 1.18, 0.9, 1.19, 1.5, 0.89, 1.7, 1.86, 0.9, 0.45, 1.57, 1.99, 0.47, 1.48, 1.69, 1.86, 0.42, 0.37, 1.98, 0.41, 0.52, 1.23, 1.0, 1.55, 0.54, 1.85, 0.59, 1.58, 0.32, 1.05, 0.26, 0.76, 0.76, 1.5, 1.02, 0.3, 1.99, 1.8, 1.85, 0.64, 0.91, 0.61, 0.42, 0.26, 1.11, 0.42, 0.52, 1.75, 1.07, 0.53, 1.41] },
        { title: "Stirring", values: ["Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium", "Medium", "Slow", "Fast", "Fast", "Medium", "Slow", "Slow", "Fast", "Medium"] },
      ]),
  },
  {
    id: 'mvFollowup',
    label: 'Enrolment and last visit dates',
    description: 'Invented enrolment and last visit dates of 24 people in two groups. Try Dates and Durations to add the days between them.',
    build: () => {
      const t = makeMultivarTable("Follow-up", [
        { title: "Person", values: ["P01", "P02", "P03", "P04", "P05", "P06", "P07", "P08", "P09", "P10", "P11", "P12", "P13", "P14", "P15", "P16", "P17", "P18", "P19", "P20", "P21", "P22", "P23", "P24"] },
        { title: "Enrolled", values: ["21/09/2025", "12/09/2025", "12/11/2025", "06/11/2025", "26/09/2025", "25/11/2025", "07/10/2025", "15/11/2025", "22/10/2025", "19/09/2025", "03/12/2025", "18/12/2025", "21/09/2025", "24/10/2025", "12/09/2025", "20/09/2025", "01/11/2025", "10/10/2025", "09/09/2025", "14/12/2025", "02/11/2025", "03/12/2025", "22/09/2025", "24/09/2025"] },
        { title: "Last visit", values: ["22/03/2026", "12/05/2026", "26/12/2025", "23/03/2026", "23/05/2026", "25/06/2026", "06/12/2025", "23/04/2026", "07/07/2026", "23/01/2026", "11/06/2026", "01/04/2026", "08/02/2026", "14/12/2025", "05/03/2026", "10/04/2026", "11/03/2026", "18/12/2025", "04/03/2026", "09/07/2026", "13/04/2026", "25/05/2026", "09/04/2026", "23/12/2025"] },
        { title: "Group", values: ["New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care", "New programme", "Standard care"] },
      ]);
      t.dateOrder = 'dmy';
      t.dateFormat = 'dd/MM/yyyy';
      return t;
    },
  },

  {
    id: 'mvCochran',
    label: "Three screening tests on 40 people",
    description: "Invented positive or negative results of three tests done on the same 40 people. Try Cochran's Q.",
    build: () =>
      makeMultivarTable("Screening tests", [
        { title: "Swab test", values: ["Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Positive", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Positive", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative"] },
        { title: "Saliva test", values: ["Negative", "Positive", "Positive", "Positive", "Negative", "Negative", "Negative", "Positive", "Positive", "Positive", "Positive", "Negative", "Negative", "Positive", "Negative", "Positive", "Positive", "Positive", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Negative", "Negative", "Negative", "Positive", "Positive"] },
        { title: "Blood test", values: ["Negative", "Positive", "Positive", "Positive", "Negative", "Negative", "Negative", "Positive", "Negative", "Positive", "Positive", "Negative", "Negative", "Positive", "Positive", "Positive", "Negative", "Positive", "Positive", "Negative", "Negative", "Negative", "Positive", "Positive", "Negative", "Positive", "Positive", "Positive", "Positive", "Positive", "Positive", "Negative", "Positive", "Negative", "Positive", "Positive", "Negative", "Negative", "Positive", "Positive"] },
      ]),
  },
  {
    id: 'mvStrata',
    label: "Smoking and cough in four towns",
    description: "Invented counts of smokers and non-smokers with and without a cough in four towns, one row per cell with a count column. Try Mantel-Haenszel with People as the count.",
    build: () =>
      makeMultivarTable("Smoking and cough", [
        { title: "Town", values: ["North", "North", "North", "North", "South", "South", "South", "South", "East", "East", "East", "East", "West", "West", "West", "West"] },
        { title: "Smoker", values: ["Yes", "Yes", "No", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "No"] },
        { title: "Cough", values: ["Yes", "No", "Yes", "No", "Yes", "No", "Yes", "No", "Yes", "No", "Yes", "No", "Yes", "No", "Yes", "No"] },
        { title: "People", values: [13.0, 34.0, 19.0, 92.0, 29.0, 35.0, 16.0, 48.0, 7.0, 24.0, 16.0, 108.0, 35.0, 27.0, 25.0, 68.0] },
      ]),
  },
  {
    id: 'mvDiary',
    label: "Headache diary: 30 people over 8 days",
    description: "Invented daily records: dose taken and whether a headache followed, eight days per person. Try mixed-effects logistic regression with Person as the subject.",
    build: () =>
      makeMultivarTable("Headache diary", [
        { title: "Person", values: ["P01", "P01", "P01", "P01", "P01", "P01", "P01", "P01", "P02", "P02", "P02", "P02", "P02", "P02", "P02", "P02", "P03", "P03", "P03", "P03", "P03", "P03", "P03", "P03", "P04", "P04", "P04", "P04", "P04", "P04", "P04", "P04", "P05", "P05", "P05", "P05", "P05", "P05", "P05", "P05", "P06", "P06", "P06", "P06", "P06", "P06", "P06", "P06", "P07", "P07", "P07", "P07", "P07", "P07", "P07", "P07", "P08", "P08", "P08", "P08", "P08", "P08", "P08", "P08", "P09", "P09", "P09", "P09", "P09", "P09", "P09", "P09", "P10", "P10", "P10", "P10", "P10", "P10", "P10", "P10", "P11", "P11", "P11", "P11", "P11", "P11", "P11", "P11", "P12", "P12", "P12", "P12", "P12", "P12", "P12", "P12", "P13", "P13", "P13", "P13", "P13", "P13", "P13", "P13", "P14", "P14", "P14", "P14", "P14", "P14", "P14", "P14", "P15", "P15", "P15", "P15", "P15", "P15", "P15", "P15", "P16", "P16", "P16", "P16", "P16", "P16", "P16", "P16", "P17", "P17", "P17", "P17", "P17", "P17", "P17", "P17", "P18", "P18", "P18", "P18", "P18", "P18", "P18", "P18", "P19", "P19", "P19", "P19", "P19", "P19", "P19", "P19", "P20", "P20", "P20", "P20", "P20", "P20", "P20", "P20", "P21", "P21", "P21", "P21", "P21", "P21", "P21", "P21", "P22", "P22", "P22", "P22", "P22", "P22", "P22", "P22", "P23", "P23", "P23", "P23", "P23", "P23", "P23", "P23", "P24", "P24", "P24", "P24", "P24", "P24", "P24", "P24", "P25", "P25", "P25", "P25", "P25", "P25", "P25", "P25", "P26", "P26", "P26", "P26", "P26", "P26", "P26", "P26", "P27", "P27", "P27", "P27", "P27", "P27", "P27", "P27", "P28", "P28", "P28", "P28", "P28", "P28", "P28", "P28", "P29", "P29", "P29", "P29", "P29", "P29", "P29", "P29", "P30", "P30", "P30", "P30", "P30", "P30", "P30", "P30"] },
        { title: "Day", values: [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0] },
        { title: "Dose (mg)", values: [50.0, 100.0, 50.0, 0.0, 0.0, 50.0, 100.0, 0.0, 50.0, 50.0, 50.0, 50.0, 50.0, 100.0, 100.0, 0.0, 50.0, 100.0, 100.0, 50.0, 50.0, 0.0, 100.0, 0.0, 0.0, 100.0, 50.0, 50.0, 100.0, 50.0, 100.0, 100.0, 50.0, 0.0, 50.0, 50.0, 50.0, 100.0, 0.0, 0.0, 100.0, 50.0, 0.0, 100.0, 0.0, 0.0, 0.0, 50.0, 50.0, 100.0, 100.0, 50.0, 100.0, 100.0, 50.0, 0.0, 100.0, 100.0, 100.0, 100.0, 50.0, 50.0, 100.0, 0.0, 50.0, 100.0, 50.0, 50.0, 100.0, 0.0, 50.0, 100.0, 50.0, 100.0, 0.0, 50.0, 50.0, 0.0, 100.0, 50.0, 0.0, 100.0, 50.0, 100.0, 100.0, 0.0, 0.0, 50.0, 100.0, 50.0, 50.0, 50.0, 100.0, 50.0, 100.0, 50.0, 50.0, 100.0, 0.0, 0.0, 100.0, 50.0, 100.0, 0.0, 50.0, 50.0, 0.0, 50.0, 50.0, 100.0, 50.0, 0.0, 0.0, 0.0, 0.0, 100.0, 100.0, 50.0, 100.0, 100.0, 100.0, 0.0, 0.0, 50.0, 50.0, 50.0, 100.0, 100.0, 0.0, 0.0, 100.0, 0.0, 0.0, 100.0, 0.0, 0.0, 0.0, 50.0, 0.0, 100.0, 0.0, 0.0, 100.0, 100.0, 100.0, 0.0, 100.0, 50.0, 50.0, 100.0, 50.0, 0.0, 0.0, 100.0, 100.0, 0.0, 0.0, 50.0, 50.0, 100.0, 50.0, 100.0, 0.0, 50.0, 50.0, 100.0, 50.0, 100.0, 100.0, 100.0, 100.0, 0.0, 50.0, 0.0, 50.0, 0.0, 0.0, 100.0, 50.0, 0.0, 50.0, 50.0, 50.0, 100.0, 0.0, 100.0, 100.0, 100.0, 0.0, 100.0, 50.0, 50.0, 0.0, 50.0, 0.0, 100.0, 50.0, 50.0, 50.0, 100.0, 50.0, 0.0, 0.0, 100.0, 0.0, 100.0, 100.0, 0.0, 100.0, 0.0, 50.0, 0.0, 100.0, 100.0, 0.0, 0.0, 0.0, 50.0, 0.0, 50.0, 100.0, 0.0, 100.0, 100.0, 0.0, 50.0, 100.0, 50.0, 100.0, 100.0, 100.0, 0.0, 100.0, 100.0, 100.0, 100.0, 50.0, 0.0, 100.0, 100.0] },
        { title: "Headache", values: ["Yes", "No", "No", "No", "Yes", "Yes", "Yes", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "No", "No", "Yes", "No", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "No", "No", "Yes", "No", "Yes", "No", "No", "Yes", "Yes", "No", "No", "No", "No", "Yes", "Yes", "Yes", "No", "Yes", "Yes", "No", "No", "Yes", "Yes", "No", "Yes", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "No", "Yes", "No", "No", "No", "Yes", "Yes", "Yes", "Yes"] },
      ]),
  },
  {
    id: 'mvChildren',
    label: "Height, weight and age of 60 children",
    description: "Invented measurements of children aged 4 to 12. Try partial correlation of height and weight, controlling for age.",
    build: () =>
      makeMultivarTable("Children", [
        { title: "Age (years)", values: [7.1, 4.4, 8.0, 11.5, 9.4, 6.3, 6.8, 9.7, 6.8, 4.2, 7.3, 4.9, 5.5, 8.7, 11.6, 10.7, 9.7, 6.7, 5.2, 4.7, 11.4, 6.6, 7.1, 5.4, 7.4, 11.3, 4.6, 6.8, 11.9, 8.9, 10.9, 8.2, 5.5, 5.9, 7.9, 10.8, 7.0, 8.2, 11.7, 6.1, 11.6, 8.4, 11.3, 10.8, 5.4, 4.8, 8.3, 10.0, 5.2, 8.9, 11.0, 8.6, 5.6, 9.3, 9.9, 10.0, 9.6, 4.9, 10.5, 10.2] },
        { title: "Height (cm)", values: [118.4, 101.4, 121.4, 145.8, 147.2, 116.5, 119.6, 141.6, 123.0, 103.6, 123.3, 109.3, 110.0, 138.2, 147.3, 142.4, 137.1, 118.2, 111.4, 108.7, 147.3, 122.0, 118.5, 119.2, 121.8, 147.2, 102.8, 114.3, 163.2, 140.0, 159.9, 129.3, 110.0, 113.7, 124.9, 155.5, 128.7, 131.0, 149.7, 113.3, 157.5, 131.2, 156.4, 149.0, 107.2, 111.3, 135.4, 146.4, 113.1, 126.9, 139.4, 129.0, 119.8, 134.5, 142.4, 140.0, 134.2, 112.9, 144.3, 144.3] },
        { title: "Weight (kg)", values: [32.1, 24.6, 30.9, 41.0, 37.9, 28.4, 28.0, 39.8, 29.0, 22.9, 30.5, 23.9, 25.9, 37.3, 44.9, 37.2, 37.6, 28.5, 26.9, 24.3, 39.8, 30.4, 27.4, 31.0, 31.6, 39.6, 23.0, 27.4, 40.9, 34.2, 40.3, 32.1, 30.5, 30.4, 31.2, 42.2, 32.8, 30.1, 39.9, 27.5, 43.0, 32.3, 36.3, 39.0, 23.5, 25.6, 33.9, 35.0, 27.0, 35.0, 38.2, 30.2, 25.3, 36.2, 38.8, 35.1, 40.0, 24.7, 36.7, 37.3] },
      ]),
  },
  {
    id: 'mvFish',
    label: "Fish growth: five possible predictors",
    description: "Invented growth of fish in 48 tanks with temperature, food, crowding, light and pH. Try Compare regression models.",
    build: () =>
      makeMultivarTable("Fish growth", [
        { title: "Growth (g)", values: [25.6, 28.5, 23.7, 29.9, 25.3, 27.9, 27.5, 32.0, 28.1, 25.1, 27.3, 20.0, 31.1, 19.1, 26.3, 29.4, 27.2, 26.1, 27.2, 21.7, 27.9, 27.6, 20.6, 27.7, 29.5, 25.4, 26.6, 26.9, 33.2, 22.8, 35.1, 27.8, 24.8, 24.1, 22.5, 25.6, 24.7, 25.9, 30.4, 26.2, 37.6, 27.9, 28.1, 23.4, 29.2, 32.9, 25.1, 30.9] },
        { title: "Temperature (°C)", values: [18.6, 15.3, 14.3, 21.8, 20.3, 19.9, 21.2, 19.8, 19.5, 17.0, 21.4, 18.1, 18.3, 14.8, 16.5, 18.9, 14.6, 15.7, 14.5, 16.2, 17.4, 21.4, 14.4, 22.3, 17.4, 16.9, 21.1, 23.0, 23.5, 17.0, 20.0, 17.6, 14.1, 15.3, 16.6, 21.4, 18.8, 14.0, 22.1, 16.3, 20.9, 17.7, 23.0, 14.3, 16.3, 21.3, 16.7, 23.0] },
        { title: "Food (% body weight)", values: [2.4, 2.78, 2.89, 3.45, 1.85, 1.65, 3.53, 3.0, 2.32, 1.99, 2.41, 1.22, 3.6, 1.55, 3.52, 3.89, 3.77, 3.57, 3.15, 1.18, 3.94, 1.41, 2.35, 2.18, 3.01, 3.4, 1.94, 1.32, 3.18, 1.82, 3.94, 1.48, 2.66, 2.05, 2.66, 3.1, 1.52, 2.96, 1.58, 1.55, 3.8, 2.79, 1.33, 2.28, 3.26, 2.93, 2.89, 2.27] },
        { title: "Fish per tank", values: [17.0, 10.0, 13.0, 28.0, 23.0, 6.0, 25.0, 12.0, 19.0, 28.0, 15.0, 24.0, 25.0, 19.0, 21.0, 28.0, 23.0, 25.0, 11.0, 25.0, 27.0, 9.0, 29.0, 13.0, 6.0, 21.0, 19.0, 23.0, 21.0, 16.0, 21.0, 5.0, 13.0, 22.0, 29.0, 10.0, 11.0, 18.0, 14.0, 11.0, 13.0, 29.0, 15.0, 22.0, 14.0, 17.0, 20.0, 20.0] },
        { title: "Light (h/day)", values: [15.2, 11.3, 10.7, 12.6, 9.6, 12.2, 14.0, 9.6, 14.6, 12.8, 14.3, 14.2, 12.3, 10.7, 12.4, 8.8, 8.3, 13.9, 8.1, 14.7, 14.2, 13.2, 10.7, 8.3, 12.4, 12.8, 14.2, 10.7, 10.0, 11.3, 13.5, 15.2, 14.9, 12.3, 15.3, 14.5, 9.8, 12.5, 8.9, 8.7, 12.8, 12.5, 12.3, 15.1, 11.2, 8.6, 9.8, 9.8] },
        { title: "pH", values: [7.55, 7.18, 6.98, 7.89, 7.97, 7.88, 7.09, 7.56, 7.3, 7.04, 7.96, 7.6, 6.67, 7.62, 7.75, 7.74, 6.5, 6.73, 7.4, 7.22, 7.53, 7.25, 7.46, 6.79, 7.97, 7.72, 6.84, 7.52, 6.9, 7.62, 7.3, 7.06, 6.68, 7.45, 7.59, 6.79, 6.74, 6.98, 6.61, 6.53, 7.69, 6.8, 7.67, 7.89, 7.58, 7.18, 6.94, 6.54] },
      ]),
  },
  {
    id: 'mvSets',
    label: 'Sets: proteins found in three tissues',
    description: 'Invented protein codes detected in three tissues, one list per column. Try the Venn diagram or UpSet plot (Sets tab of Change Graph Type).',
    build: () =>
      makeMultivarTable('Proteins by tissue', [
        { title: 'Liver', values: ["PRT-001", "PRT-004", "PRT-005", "PRT-007", "PRT-009", "PRT-012", "PRT-013", "PRT-014", "PRT-015", "PRT-016", "PRT-017", "PRT-019", "PRT-020", "PRT-021", "PRT-023", "PRT-024", "PRT-026", "PRT-027", "PRT-029", "PRT-030", "PRT-032", "PRT-035", "PRT-036", "PRT-037", "PRT-039", "PRT-040", "PRT-042", "PRT-046", "PRT-047", "PRT-049", "PRT-051", "PRT-052", "PRT-054", "PRT-056", "PRT-058", "PRT-060", "PRT-061", "PRT-062", "PRT-063", "PRT-064", "PRT-067", "PRT-068", "PRT-069", "PRT-070", "PRT-071", "PRT-079", "PRT-081", "PRT-083", "PRT-085", "PRT-087", "PRT-090", "PRT-092", "PRT-094", "PRT-100", "PRT-105", "PRT-106", "PRT-109", "PRT-111", "PRT-115", "PRT-119"] },
        { title: 'Kidney', values: ["PRT-003", "PRT-004", "PRT-005", "PRT-008", "PRT-010", "PRT-015", "PRT-020", "PRT-021", "PRT-022", "PRT-027", "PRT-029", "PRT-031", "PRT-032", "PRT-036", "PRT-037", "PRT-039", "PRT-047", "PRT-049", "PRT-056", "PRT-057", "PRT-058", "PRT-061", "PRT-063", "PRT-064", "PRT-065", "PRT-069", "PRT-071", "PRT-072", "PRT-073", "PRT-074", "PRT-076", "PRT-078", "PRT-080", "PRT-081", "PRT-083", "PRT-084", "PRT-085", "PRT-086", "PRT-088", "PRT-092", "PRT-094", "PRT-095", "PRT-097", "PRT-100", "PRT-104", "PRT-105", "PRT-112", "PRT-113", "PRT-116", "PRT-120"] },
        { title: 'Heart', values: ["PRT-002", "PRT-003", "PRT-007", "PRT-008", "PRT-009", "PRT-014", "PRT-015", "PRT-017", "PRT-018", "PRT-028", "PRT-039", "PRT-040", "PRT-041", "PRT-043", "PRT-046", "PRT-048", "PRT-050", "PRT-055", "PRT-060", "PRT-062", "PRT-063", "PRT-064", "PRT-065", "PRT-070", "PRT-075", "PRT-077", "PRT-081", "PRT-082", "PRT-083", "PRT-093", "PRT-094", "PRT-096", "PRT-098", "PRT-101", "PRT-103", "PRT-106", "PRT-108", "PRT-110", "PRT-117", "PRT-120"] },
      ]),
  },
];


/** Which tables can share one graph: column-like with column-like, XY with XY, survival with survival. */
export function canShareGraph(base: DataTable, other: DataTable): boolean {
  if (base.id === other.id) return false;
  if (base.kind === 'column' || base.kind === 'xy' || base.kind === 'survival') return other.kind === base.kind;
  return false;
}

/**
 * The table a graph draws: its own table, plus the data sets of any other tables dragged onto it.
 * Column tables put the extra data sets side by side; XY and survival tables stack the extra rows
 * under the graph's own rows, so each data set keeps its own X values.
 */
export function graphTable(tables: Record<Id, DataTable>, graph: Graph): DataTable | undefined {
  const raw = tables[graph.tableId];
  if (!raw) return undefined;
  const base = applyFilter(raw, graph.filter);
  const extras = (graph.extraTables ?? []).map((id) => tables[id]).filter((t): t is DataTable => !!t && canShareGraph(base, t));
  if (!extras.length) return base;
  const named = (t: DataTable, d: DataSet): DataSet => ({ ...d, title: `${t.name}: ${d.title}` });
  if (base.kind === 'column') {
    const rows = Math.max(base.rowCount, ...extras.map((t) => t.rowCount));
    return { ...base, rowCount: rows, rowTitles: [...base.rowTitles, ...Array(Math.max(0, rows - base.rowTitles.length)).fill(null)], dataSets: [...base.dataSets, ...extras.flatMap((t) => t.dataSets.map((d) => named(t, d)))] };
  }
  const all = [base, ...extras];
  const starts: number[] = [];
  let total = 0;
  for (const t of all) {
    starts.push(total);
    total += t.rowCount;
  }
  const pad = (d: DataSet, at: number, n: number): DataSet => ({
    ...d,
    sub: d.sub.map((c) => [...Array(at).fill(null), ...c.slice(0, n), ...Array(Math.max(0, n - c.length)).fill(null), ...Array(total - at - n).fill(null)]),
    excluded: d.excluded.map((k) => {
      const [sc, r] = k.split(':');
      return `${sc}:${+r + at}`;
    }),
  });
  return {
    ...base,
    rowCount: total,
    replicates: Math.max(base.replicates ?? 1, ...extras.map((t) => t.replicates ?? 1)),
    x: all.flatMap((t) => Array.from({ length: t.rowCount }, (_, r) => t.x?.[r] ?? null)),
    rowTitles: all.flatMap((t) => Array.from({ length: t.rowCount }, (_, r) => t.rowTitles[r] ?? null)),
    dataSets: all.flatMap((t, i) => t.dataSets.map((d) => pad(i === 0 ? d : named(t, d), starts[i], t.rowCount))),
  };
}

/** The cell of a data set at one row as mean, SD and N (raw replicates are summarized). */
function cellAsSummary(table: DataTable, ds: DataSet, r: number): SummaryCell | null {
  if (table.yFormat !== 'raw') return isExcluded(ds, 0, r) ? null : summaryCell(table.yFormat, ds.sub[0]?.[r], ds.sub[1]?.[r], ds.sub[2]?.[r]);
  const vals: number[] = [];
  ds.sub.forEach((col, k) => {
    const v = col[r];
    if (v != null && Number.isFinite(v) && !isExcluded(ds, k, r)) vals.push(v);
  });
  if (!vals.length) return null;
  const n = vals.length;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null;
  return { mean, sd, sem: sd !== null ? sd / Math.sqrt(n) : null, n };
}

function columnAsSummary(ds: DataSet): SummaryCell | null {
  const vals = columnValues(ds);
  if (!vals.length) return null;
  const n = vals.length;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null;
  return { mean, sd, sem: sd !== null ? sd / Math.sqrt(n) : null, n };
}

/** The subcolumn values a summary cell is entered as in the given format. */
function summaryToSubs(fmt: Exclude<YFormat, 'raw'>, c: SummaryCell): (number | null)[] {
  const cv = c.sd !== null && c.mean !== 0 ? (100 * c.sd) / Math.abs(c.mean) : null;
  const lo = c.fixed ? c.fixed[0] : c.sd !== null ? c.mean - c.sd : null;
  const hi = c.fixed ? c.fixed[1] : c.sd !== null ? c.mean + c.sd : null;
  switch (fmt) {
    case 'meanSDN': return [c.mean, c.sd, c.n];
    case 'meanSEMN': return [c.mean, c.sem, c.n];
    case 'meanCVN': return [c.mean, cv, c.n];
    case 'meanSD': return [c.mean, c.sd];
    case 'meanSEM': return [c.mean, c.sem];
    case 'meanCV': return [c.mean, cv];
    case 'meanErr': return [c.mean, hi !== null ? hi - c.mean : null, lo !== null ? c.mean - lo : null];
    case 'meanLimits': return [c.mean, hi, lo];
  }
}

/** A copy of a column, XY or grouped table with its Y values entered another way (Format Data Table).
 * Raw replicates become mean, SD and N; summary formats convert into each other where the numbers allow;
 * going back to raw keeps the means as the only replicate. */
export function convertTableFormat(table: DataTable, fmt: YFormat, replicates = 1): DataTable {
  const reps = fmt === 'raw' ? Math.max(1, replicates) : 1;
  const subs = subCount(fmt, table.kind === 'column' ? 1 : reps);
  const rows = table.rowCount;
  const dataSets = table.dataSets.map((ds) => {
    const sub = Array.from({ length: subs }, () => Array<number | null>(rows).fill(null));
    if (fmt === 'raw' && table.yFormat === 'raw') {
      ds.sub.forEach((col, k) => k < subs && col.forEach((v, r) => (sub[k][r] = v)));
      return { ...ds, sub, excluded: ds.excluded.filter((key) => Number(key.split(':')[0]) < subs) };
    }
    // Column tables stack replicates down the column, so the whole column is one group (row 1).
    const wholeColumn = table.kind === 'column' && table.yFormat === 'raw';
    for (let r = 0; r < (wholeColumn ? 1 : rows); r++) {
      const c = wholeColumn ? columnAsSummary(ds) : cellAsSummary(table, ds, r);
      if (!c) continue;
      const vals = fmt === 'raw' ? [c.mean] : summaryToSubs(fmt, c);
      vals.forEach((v, k) => (sub[k][r] = v != null && Number.isFinite(v) ? v : null));
    }
    return { ...ds, sub, excluded: [] };
  });
  const rowCount = table.kind === 'column' && table.yFormat === 'raw' && fmt !== 'raw' ? Math.min(rows, 1) : rows;
  return {
    ...table,
    yFormat: fmt,
    replicates: table.kind === 'column' ? table.replicates : reps,
    rowCount,
    rowTitles: table.rowTitles.slice(0, rowCount),
    dataSets: dataSets.map((d) => ({ ...d, sub: d.sub.map((c) => c.slice(0, rowCount)) })),
  };
}
