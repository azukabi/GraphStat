import type { DataSet, DataTable } from './types';
import { isExcluded } from './table';
import { newId } from './ids';

export type QuickOp = 'log10' | 'ln' | 'log2' | 'sqrt' | 'reciprocal' | 'zscore' | 'rank' | 'normalize';

export const QUICK_OPS: { op: QuickOp; label: string; name: string }[] = [
  { op: 'log10', label: 'Log10 of every value', name: 'log10' },
  { op: 'ln', label: 'Natural log (ln) of every value', name: 'ln' },
  { op: 'log2', label: 'Log2 of every value', name: 'log2' },
  { op: 'sqrt', label: 'Square root of every value', name: 'sqrt' },
  { op: 'reciprocal', label: '1/Y of every value', name: '1/Y' },
  { op: 'zscore', label: 'Z scores (each column: mean 0, SD 1)', name: 'z scores' },
  { op: 'rank', label: 'Ranks (each column, ties get the average rank)', name: 'ranks' },
  { op: 'normalize', label: 'Normalize each column (smallest 0%, largest 100%)', name: 'normalized' },
];

const one = (op: QuickOp, v: number): number | null => {
  switch (op) {
    case 'log10':
      return v > 0 ? Math.log10(v) : null;
    case 'ln':
      return v > 0 ? Math.log(v) : null;
    case 'log2':
      return v > 0 ? Math.log2(v) : null;
    case 'sqrt':
      return v >= 0 ? Math.sqrt(v) : null;
    case 'reciprocal':
      return v !== 0 ? 1 / v : null;
    default:
      return v;
  }
};

/** The included numbers of a data set with their places, for column-wise operations. */
function cellsOf(ds: DataSet): { k: number; r: number; v: number }[] {
  const out: { k: number; r: number; v: number }[] = [];
  ds.sub.forEach((col, k) =>
    col.forEach((v, r) => {
      if (typeof v === 'number' && Number.isFinite(v) && !isExcluded(ds, k, r)) out.push({ k, r, v });
    }),
  );
  return out;
}

function columnWise(op: QuickOp, ds: DataSet): (number | null)[][] {
  const sub = ds.sub.map((c) => c.map((v) => (typeof v === 'number' ? v : null)));
  const cells = cellsOf(ds);
  if (!cells.length) return sub;
  const vals = cells.map((c) => c.v);
  let f: (v: number) => number | null = (v) => v;
  if (op === 'zscore') {
    const m = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, vals.length - 1));
    f = (v) => (sd > 0 ? (v - m) / sd : null);
  } else if (op === 'normalize') {
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    f = (v) => (hi > lo ? (100 * (v - lo)) / (hi - lo) : null);
  } else if (op === 'rank') {
    const sorted = [...vals].sort((a, b) => a - b);
    const rankOf = new Map<number, number>();
    for (let i = 0; i < sorted.length; ) {
      let j = i;
      while (j + 1 < sorted.length && sorted[j + 1] === sorted[i]) j++;
      rankOf.set(sorted[i], (i + j) / 2 + 1);
      i = j + 1;
    }
    f = (v) => rankOf.get(v) ?? null;
  }
  for (const c of cells) sub[c.k][c.r] = f(c.v);
  return sub;
}

/** A copy of a table with every Y value transformed (0.17). Excluded values stay excluded, untouched by column statistics. */
export function quickTransform(table: DataTable, op: QuickOp): { table: DataTable; skipped: number } {
  let skipped = 0;
  const perValue = op !== 'zscore' && op !== 'rank' && op !== 'normalize';
  const dataSets = table.dataSets.map((ds) => {
    if (ds.text?.some((t) => t)) return { ...ds, id: newId(), sub: ds.sub.map((c) => [...c]), text: [...ds.text], excluded: [...ds.excluded] };
    const sub = perValue
      ? ds.sub.map((col) =>
          col.map((v) => {
            if (typeof v !== 'number') return v ?? null;
            const out = one(op, v);
            if (out === null) skipped++;
            return out;
          }),
        )
      : columnWise(op, ds);
    return { ...ds, id: newId(), sub, excluded: [...ds.excluded] };
  });
  const name = QUICK_OPS.find((q) => q.op === op)!.name;
  return { table: { ...table, id: newId(), name: `${table.name} (${name})`, dataSets, link: undefined }, skipped };
}
