// 0.34: group a table by one or two columns and summarise the rest into a new table.
import type { DataSet, DataTable } from './types';
import { makeMultivarTable } from './table';

export type StatId = 'n' | 'mean' | 'sd' | 'sem' | 'ci' | 'median' | 'min' | 'max' | 'range' | 'sum' | 'cv' | 'geomean' | 'blanks';

export const STATS: { id: StatId; label: string }[] = [
  { id: 'n', label: 'How many (n)' },
  { id: 'mean', label: 'Mean' },
  { id: 'sd', label: 'SD' },
  { id: 'sem', label: 'SEM' },
  { id: 'ci', label: '95% confidence interval, half width' },
  { id: 'median', label: 'Median' },
  { id: 'min', label: 'Smallest' },
  { id: 'max', label: 'Largest' },
  { id: 'range', label: 'Range (largest − smallest)' },
  { id: 'sum', label: 'Sum' },
  { id: 'cv', label: '%CV' },
  { id: 'geomean', label: 'Geometric mean' },
  { id: 'blanks', label: 'Blank cells' },
];

export const SHORT: Record<StatId, string> = {
  n: 'n', mean: 'Mean', sd: 'SD', sem: 'SEM', ci: '95% CI', median: 'Median', min: 'Smallest', max: 'Largest',
  range: 'Range', sum: 'Sum', cv: '%CV', geomean: 'Geometric mean', blanks: 'Blanks',
};

export type SummariseOptions = {
  tableId: string;
  groupBy: string[];
  values: string[];
  stats: StatId[];
  order: 'label' | 'mean' | 'count';
  dropBlankGroups: boolean;
  name: string;
};

export const DEFAULT_SUMMARISE: Omit<SummariseOptions, 'tableId'> = {
  groupBy: [],
  values: [],
  stats: ['n', 'mean', 'sd'],
  order: 'label',
  dropBlankGroups: true,
  name: '',
};

/** Every column of a table, flattened: a data set with one replicate is one column. */
export function columnsOf(table: DataTable): { id: string; title: string; numeric: boolean }[] {
  const out: { id: string; title: string; numeric: boolean }[] = [];
  if (table.kind === 'xy' || table.kind === 'survival') out.push({ id: 'x', title: table.xTitle || 'X', numeric: true });
  (table.dataSets as DataSet[]).forEach((ds, i) => {
    const hasText = Boolean(ds.text && ds.text.some((v) => v !== null && v !== ''));
    const hasNumbers = ds.sub.some((col) => col.some((v) => typeof v === 'number'));
    ds.sub.forEach((_, si) => {
      out.push({
        id: ds.sub.length > 1 ? `${ds.id}:${si}` : ds.id,
        title: ds.sub.length > 1 ? `${ds.title || `Data set ${i + 1}`} (${si + 1})` : ds.title || `Data set ${i + 1}`,
        numeric: hasNumbers || !hasText,
      });
    });
  });
  return out;
}

function cellsOf(table: DataTable, id: string): { num: (number | null)[]; text: (string | null)[] } {
  if (id === 'x') {
    const x = (table.x ?? []).map((v) => (typeof v === 'number' ? v : null));
    return { num: x, text: x.map((v) => (v === null ? null : String(v))) };
  }
  const [dsId, subStr] = id.split(':');
  const ds = (table.dataSets as DataSet[]).find((d) => d.id === dsId);
  if (!ds) return { num: [], text: [] };
  const si = subStr === undefined ? 0 : Number(subStr);
  const num = (ds.sub[si] ?? []).map((v) => (typeof v === 'number' ? v : null));
  const text = ds.text && ds.sub.length === 1 ? ds.text.map((v) => (v === null || v === '' ? null : String(v))) : num.map((v) => (v === null ? null : String(v)));
  return { num, text };
}

function quantileSorted(v: number[], q: number): number {
  if (!v.length) return NaN;
  const pos = (v.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}

/** Student's t for 95%, two tailed, good to about four figures. */
function t95(df: number): number {
  if (df < 1) return NaN;
  const table: Record<number, number> = { 1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228, 12: 2.179, 15: 2.131, 20: 2.086, 25: 2.06, 30: 2.042, 40: 2.021, 60: 2.0, 120: 1.98 };
  const keys = Object.keys(table).map(Number).sort((a, b) => a - b);
  if (df >= 120) return 1.96 + (1.98 - 1.96) * (120 / df);
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (df === keys[i]) return table[keys[i]];
    if (df > keys[i] && df < keys[i + 1]) {
      const f = (df - keys[i]) / (keys[i + 1] - keys[i]);
      return table[keys[i]] + (table[keys[i + 1]] - table[keys[i]]) * f;
    }
  }
  return table[keys[keys.length - 1]];
}

export function statOf(stat: StatId, values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  const n = v.length;
  if (stat === 'n') return n;
  if (stat === 'blanks') return values.length - n;
  if (!n) return null;
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1)) : null;
  switch (stat) {
    case 'mean':
      return mean;
    case 'sum':
      return v.reduce((a, b) => a + b, 0);
    case 'sd':
      return sd;
    case 'sem':
      return sd === null ? null : sd / Math.sqrt(n);
    case 'ci':
      return sd === null ? null : t95(n - 1) * (sd / Math.sqrt(n));
    case 'cv':
      return sd === null || mean === 0 ? null : (100 * sd) / Math.abs(mean);
    case 'geomean': {
      if (v.some((x) => x <= 0)) return null;
      return Math.exp(v.reduce((a, b) => a + Math.log(b), 0) / n);
    }
    case 'min':
      return Math.min(...v);
    case 'max':
      return Math.max(...v);
    case 'range':
      return Math.max(...v) - Math.min(...v);
    case 'median':
      return quantileSorted([...v].sort((a, b) => a - b), 0.5);
    default:
      return null;
  }
}

export type SummaryRow = { keys: string[]; rows: number[] };

/** The groups themselves, in the chosen order. */
export function groupsOf(table: DataTable, opt: SummariseOptions): SummaryRow[] {
  const keyCols = opt.groupBy.map((id) => cellsOf(table, id).text);
  const nRows = Math.max(0, ...keyCols.map((c) => c.length), ...opt.values.map((id) => cellsOf(table, id).num.length));
  const seen = new Map<string, SummaryRow>();
  for (let r = 0; r < nRows; r += 1) {
    const keys = keyCols.map((c) => c[r] ?? '');
    if (opt.dropBlankGroups && keys.some((k) => k === '')) continue;
    const key = keys.join('\u0000');
    const at = seen.get(key);
    if (at) at.rows.push(r);
    else seen.set(key, { keys, rows: [r] });
  }
  const out = [...seen.values()];
  const first = opt.values[0] ? cellsOf(table, opt.values[0]).num : [];
  const meanOf = (g: SummaryRow) => statOf('mean', g.rows.map((r) => first[r] ?? null)) ?? -Infinity;
  if (opt.order === 'count') out.sort((a, b) => b.rows.length - a.rows.length);
  else if (opt.order === 'mean') out.sort((a, b) => meanOf(b) - meanOf(a));
  else
    out.sort((a, b) =>
      a.keys.join('\u0000').localeCompare(b.keys.join('\u0000'), undefined, { numeric: true, sensitivity: 'base' }),
    );
  return out;
}

export function summaryName(table: DataTable, opt: SummariseOptions): string {
  const by = opt.groupBy.map((id) => columnsOf(table).find((c) => c.id === id)?.title ?? '').filter(Boolean);
  return opt.name.trim() || (by.length ? `${table.name} by ${by.join(' and ')}` : `${table.name} summarised`);
}

export function summarySummary(table: DataTable, opt: SummariseOptions): string {
  if (!opt.groupBy.length) return 'Choose at least one column to group by.';
  if (!opt.values.length) return 'Choose at least one column to summarise.';
  const g = groupsOf(table, opt);
  const cols = opt.groupBy.length + opt.values.length * opt.stats.length;
  return `${g.length} ${g.length === 1 ? 'group' : 'groups'}, ${cols} columns, from ${g.reduce((a, b) => a + b.rows.length, 0)} rows.`;
}

/** Build the new table. */
export function summarise(table: DataTable, opt: SummariseOptions): DataTable {
  const all = columnsOf(table);
  const titleOf = (id: string) => all.find((c) => c.id === id)?.title ?? id;
  const groups = groupsOf(table, opt);
  const variables: { title: string; values: (number | string | null)[] }[] = [];
  opt.groupBy.forEach((id, i) => variables.push({ title: titleOf(id), values: groups.map((g) => g.keys[i]) }));
  const only = opt.values.length === 1;
  opt.values.forEach((vid) => {
    const col = cellsOf(table, vid).num;
    opt.stats.forEach((st) => {
      const short = SHORT[st];
      variables.push({
        title: only ? short : `${titleOf(vid)}: ${short}`,
        values: groups.map((g) => {
          const x = statOf(st, g.rows.map((r) => col[r] ?? null));
          return x === null || !Number.isFinite(x) ? null : Number(x.toPrecision(10));
        }),
      });
    });
  });
  return makeMultivarTable(summaryName(table, opt), variables);
}
