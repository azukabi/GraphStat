// 0.31: a filter saved on one analysis or one graph — "only the rows where …".
// The table itself is untouched, so two analyses of the same data can look at different rows.
import type { DataSet, DataTable, Id } from './types';

export type FilterOp = 'is' | 'isNot' | 'contains' | 'gt' | 'ge' | 'lt' | 'le' | 'between' | 'blank' | 'notBlank';

export interface FilterRule {
  column: Id;
  op: FilterOp;
  /** A word for a text column, a number for a numeric one. */
  value?: string | number | null;
  value2?: number | null;
}

export interface RowFilter {
  rules: FilterRule[];
  /** all = every rule must hold; any = one of them is enough. */
  match: 'all' | 'any';
}

export const OP_LABELS: { id: FilterOp; label: string }[] = [
  { id: 'is', label: 'is' },
  { id: 'isNot', label: 'is not' },
  { id: 'contains', label: 'contains' },
  { id: 'gt', label: 'is more than' },
  { id: 'ge', label: 'is at least' },
  { id: 'lt', label: 'is less than' },
  { id: 'le', label: 'is at most' },
  { id: 'between', label: 'is between' },
  { id: 'blank', label: 'is blank' },
  { id: 'notBlank', label: 'is not blank' },
];

const textAt = (ds: DataSet, r: number): string => {
  const t = ds.text?.[r];
  if (typeof t === 'string' && t !== '') return t;
  const v = ds.sub[0]?.[r];
  return typeof v === 'number' ? String(v) : '';
};

const numAt = (ds: DataSet, r: number): number | null => {
  for (const col of ds.sub) {
    const v = col[r];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
};

const blankAt = (ds: DataSet, r: number): boolean => numAt(ds, r) === null && textAt(ds, r) === '';

export function ruleHolds(t: DataTable, rule: FilterRule, r: number): boolean {
  const ds = t.dataSets.find((d) => d.id === rule.column);
  if (!ds) return true;
  const n = numAt(ds, r);
  const s = textAt(ds, r);
  const want = rule.value;
  const wantNum = typeof want === 'number' ? want : want === null || want === undefined || want === '' ? null : Number(want);
  switch (rule.op) {
    case 'blank':
      return blankAt(ds, r);
    case 'notBlank':
      return !blankAt(ds, r);
    case 'is':
      return typeof want === 'number' || (wantNum !== null && !Number.isNaN(wantNum) && ds.text === undefined) ? n === wantNum : s.toLowerCase() === String(want ?? '').toLowerCase();
    case 'isNot':
      return !ruleHolds(t, { ...rule, op: 'is' }, r);
    case 'contains':
      return s.toLowerCase().includes(String(want ?? '').toLowerCase());
    case 'gt':
      return n !== null && wantNum !== null && n > wantNum;
    case 'ge':
      return n !== null && wantNum !== null && n >= wantNum;
    case 'lt':
      return n !== null && wantNum !== null && n < wantNum;
    case 'le':
      return n !== null && wantNum !== null && n <= wantNum;
    case 'between': {
      if (n === null || wantNum === null || rule.value2 === null || rule.value2 === undefined) return false;
      const lo = Math.min(wantNum, rule.value2);
      const hi = Math.max(wantNum, rule.value2);
      return n >= lo && n <= hi;
    }
    default:
      return true;
  }
}

export function usable(f: RowFilter | undefined): boolean {
  return !!f && f.rules.some((r) => r.column);
}

/** The rows the filter keeps, in order. */
export function keptRows(t: DataTable, f: RowFilter | undefined): number[] {
  const rows = Array.from({ length: t.rowCount }, (_, r) => r);
  if (!usable(f)) return rows;
  const rules = f!.rules.filter((r) => r.column);
  return rows.filter((r) => (f!.match === 'any' ? rules.some((rule) => ruleHolds(t, rule, r)) : rules.every((rule) => ruleHolds(t, rule, r))));
}

function pick(t: DataTable, rows: number[]): DataTable {
  return {
    ...t,
    rowCount: rows.length,
    rowTitles: rows.map((r) => t.rowTitles?.[r] ?? null),
    x: t.x ? rows.map((r) => t.x?.[r] ?? null) : undefined,
    xErr: t.xErr ? rows.map((r) => t.xErr?.[r] ?? null) : undefined,
    dataSets: t.dataSets.map((d) => ({
      ...d,
      sub: d.sub.map((col) => rows.map((r) => col[r] ?? null)),
      text: d.text ? rows.map((r) => d.text?.[r] ?? null) : undefined,
      // Cells left out by hand keep their meaning: the key is the row's new place.
      excluded: (d.excluded ?? []).flatMap((k) => {
        const [sub, row] = k.split(':').map(Number);
        const at = rows.indexOf(row);
        return at < 0 ? [] : [`${sub}:${at}`];
      }),
    })),
  } as DataTable;
}

// The same table and filter give back the same object, so the engine still sees that nothing changed.
const cache = new WeakMap<DataTable, Map<string, DataTable>>();

export function applyFilter(t: DataTable, f: RowFilter | undefined): DataTable {
  if (!usable(f)) return t;
  const key = JSON.stringify(f);
  let per = cache.get(t);
  if (!per) {
    per = new Map();
    cache.set(t, per);
  }
  const had = per.get(key);
  if (had) return had;
  const made = pick(t, keptRows(t, f));
  per.set(key, made);
  return made;
}

export function filterCount(t: DataTable, f: RowFilter | undefined): { kept: number; total: number } {
  return { kept: usable(f) ? keptRows(t, f).length : t.rowCount, total: t.rowCount };
}

const opWord: Record<FilterOp, string> = {
  is: 'is',
  isNot: 'is not',
  contains: 'contains',
  gt: 'is more than',
  ge: 'is at least',
  lt: 'is less than',
  le: 'is at most',
  between: 'is between',
  blank: 'is blank',
  notBlank: 'is not blank',
};

/** The filter in words, for the sheet header and the write-up. */
export function filterSummary(t: DataTable, f: RowFilter | undefined): string {
  if (!usable(f)) return '';
  const join = f!.match === 'any' ? ' or ' : ' and ';
  return f!.rules
    .filter((r) => r.column)
    .map((r) => {
      const title = t.dataSets.find((d) => d.id === r.column)?.title ?? 'a column';
      if (r.op === 'blank' || r.op === 'notBlank') return `${title} ${opWord[r.op]}`;
      if (r.op === 'between') return `${title} is between ${r.value ?? ''} and ${r.value2 ?? ''}`;
      return `${title} ${opWord[r.op]} ${r.value ?? ''}`;
    })
    .join(join);
}

export function emptyFilter(column: Id = ''): RowFilter {
  return { rules: [{ column, op: 'is', value: '' }], match: 'all' };
}
