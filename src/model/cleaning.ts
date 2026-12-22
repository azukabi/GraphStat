// Saved cleaning steps (0.22): a list of steps applied to a copy of a table, which can be saved under a
// name and replayed on new data. Kept in localStorage (gs.cleanRecipes).
import type { DataTable } from './types';
import { newId } from './ids';

export type CleanStep =
  | { kind: 'sentinel'; value: number }
  | { kind: 'range'; min: number | null; max: number | null }
  | { kind: 'outliers'; k: number }
  | { kind: 'transform'; fn: 'log10' | 'ln' | 'log2' | 'sqrt' | 'scale'; factor?: number }
  | { kind: 'round'; decimals: number }
  | { kind: 'dropEmptyRows' };

export interface CleanRecipe {
  name: string;
  steps: CleanStep[];
}

export const STEP_LABELS: Record<CleanStep['kind'], string> = {
  sentinel: 'Blank out a missing-value code (such as -999)',
  range: 'Blank out values outside a range',
  outliers: 'Exclude far-out values (beyond k × IQR from the quartiles)',
  transform: 'Transform the values',
  round: 'Round the values',
  dropEmptyRows: 'Remove rows that are empty in every data set',
};

export function describeStep(s: CleanStep): string {
  switch (s.kind) {
    case 'sentinel':
      return `Blank out ${s.value}`;
    case 'range':
      return `Blank out values ${s.min !== null ? `below ${s.min}` : ''}${s.min !== null && s.max !== null ? ' or ' : ''}${s.max !== null ? `above ${s.max}` : ''}`;
    case 'outliers':
      return `Exclude values beyond ${s.k} × IQR`;
    case 'transform':
      return s.fn === 'scale' ? `Multiply by ${s.factor ?? 1}` : `Transform: ${s.fn === 'ln' ? 'natural log' : s.fn}`;
    case 'round':
      return `Round to ${s.decimals} decimal${s.decimals === 1 ? '' : 's'}`;
    case 'dropEmptyRows':
      return 'Remove empty rows';
  }
}

function quartile(sorted: number[], q: number) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** A copy of the table with the steps applied in order. Excluded cells stay excluded. */
export function applySteps(table: DataTable, steps: CleanStep[]): { table: DataTable; changed: number } {
  const t: DataTable = JSON.parse(JSON.stringify(table));
  t.id = newId();
  t.name = `${table.name} (cleaned)`;
  delete t.link;
  t.dataSets = t.dataSets.map((d) => ({ ...d, id: newId(), formula: undefined }));
  let changed = 0;
  const eachValue = (fn: (v: number) => number | null) => {
    for (const ds of t.dataSets)
      ds.sub = ds.sub.map((col) =>
        col.map((v) => {
          if (v === null || v === undefined) return v;
          const out = fn(v);
          if (out !== v) changed++;
          return out;
        }),
      );
  };
  for (const s of steps) {
    switch (s.kind) {
      case 'sentinel':
        eachValue((v) => (v === s.value ? null : v));
        break;
      case 'range':
        eachValue((v) => ((s.min !== null && v < s.min) || (s.max !== null && v > s.max) ? null : v));
        break;
      case 'transform':
        eachValue((v) => {
          const out = s.fn === 'log10' ? Math.log10(v) : s.fn === 'ln' ? Math.log(v) : s.fn === 'log2' ? Math.log2(v) : s.fn === 'sqrt' ? Math.sqrt(v) : v * (s.factor ?? 1);
          return Number.isFinite(out) ? out : null;
        });
        break;
      case 'round':
        eachValue((v) => {
          const f = 10 ** s.decimals;
          return Math.round(v * f) / f;
        });
        break;
      case 'outliers':
        for (const ds of t.dataSets) {
          const vals: number[] = [];
          ds.sub.forEach((col, k) => col.forEach((v, r) => v !== null && v !== undefined && !ds.excluded.includes(`${k}:${r}`) && vals.push(v)));
          if (vals.length < 4) continue;
          const sorted = [...vals].sort((a, b) => a - b);
          const q1 = quartile(sorted, 0.25);
          const q3 = quartile(sorted, 0.75);
          const iqr = q3 - q1;
          ds.sub.forEach((col, k) =>
            col.forEach((v, r) => {
              const key = `${k}:${r}`;
              if (v !== null && v !== undefined && (v < q1 - s.k * iqr || v > q3 + s.k * iqr) && !ds.excluded.includes(key)) {
                ds.excluded.push(key);
                changed++;
              }
            }),
          );
        }
        break;
      case 'dropEmptyRows': {
        const keep: number[] = [];
        for (let r = 0; r < t.rowCount; r++) {
          const any = t.dataSets.some((d) => d.sub.some((col) => col[r] !== null && col[r] !== undefined) || (d.text?.[r] ?? null) !== null);
          if (any) keep.push(r);
        }
        if (keep.length === t.rowCount) break;
        changed += t.rowCount - keep.length;
        const remap = new Map(keep.map((r, i) => [r, i]));
        for (const d of t.dataSets) {
          d.sub = d.sub.map((col) => keep.map((r) => col[r] ?? null));
          if (d.text) d.text = keep.map((r) => d.text![r] ?? null);
          d.excluded = d.excluded
            .map((key) => {
              const [k, r] = key.split(':').map(Number);
              return remap.has(r) ? `${k}:${remap.get(r)}` : null;
            })
            .filter((x): x is string => !!x);
        }
        t.rowTitles = keep.map((r) => t.rowTitles[r] ?? null);
        if (t.x) t.x = keep.map((r) => t.x![r] ?? null);
        if (t.xErr) t.xErr = keep.map((r) => t.xErr![r] ?? null);
        t.rowCount = keep.length;
        break;
      }
    }
  }
  return { table: t, changed };
}

const KEY = 'gs.cleanRecipes';

export function savedRecipes(): CleanRecipe[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as CleanRecipe[];
    return Array.isArray(v) ? v.filter((r) => r && typeof r.name === 'string' && Array.isArray(r.steps)) : [];
  } catch {
    return [];
  }
}

export function saveRecipe(r: CleanRecipe) {
  const list = [r, ...savedRecipes().filter((x) => x.name !== r.name)].slice(0, 50);
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function deleteRecipe(name: string) {
  localStorage.setItem(KEY, JSON.stringify(savedRecipes().filter((x) => x.name !== name)));
}
