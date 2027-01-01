// 0.30: one panel per level of a grouping column — the same graph repeated for each group,
// side by side on one page, so the panels can be read against each other.
import type { DataTable, Id } from './types';
import { newId } from './ids';

/** The levels of a text column, in the order they first appear. */
export function textLevels(t: DataTable, dsId: Id): string[] {
  const ds = t.dataSets.find((d) => d.id === dsId);
  if (!ds) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const n = t.rowCount;
  for (let r = 0; r < n; r += 1) {
    const v = ds.text?.[r] ?? (ds.sub[0]?.[r] !== null && ds.sub[0]?.[r] !== undefined ? String(ds.sub[0][r]) : '');
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

/** Which columns could group the panels: a text column with 2 to 12 levels, and not every row its own. */
export function groupingColumns(t: DataTable): { id: Id; title: string; levels: number }[] {
  return t.dataSets
    .map((ds) => ({ id: ds.id, title: ds.title, levels: textLevels(t, ds.id).length }))
    .filter((c) => c.levels >= 2 && c.levels <= 12 && c.levels < Math.max(3, t.rowCount));
}

/** A copy of the table holding only the rows of one level, with the grouping column left out. */
export function tableForLevel(t: DataTable, dsId: Id, level: string, name: string): DataTable {
  const ds = t.dataSets.find((d) => d.id === dsId);
  const rows: number[] = [];
  for (let r = 0; r < t.rowCount; r += 1) {
    const v = ds?.text?.[r] ?? (ds?.sub[0]?.[r] !== null && ds?.sub[0]?.[r] !== undefined ? String(ds.sub[0][r]) : '');
    if (v === level) rows.push(r);
  }
  const dataSets = t.dataSets
    .filter((d) => d.id !== dsId)
    .map((d) => ({
      ...d,
      id: newId(),
      sub: d.sub.map((col) => rows.map((r) => col[r] ?? null)),
      text: d.text ? rows.map((r) => d.text?.[r] ?? null) : undefined,
      excluded: [],
    }));
  return {
    ...t,
    id: newId(),
    name,
    rowCount: rows.length,
    rowTitles: rows.map((r) => t.rowTitles?.[r] ?? null),
    x: t.x ? rows.map((r) => t.x?.[r] ?? null) : undefined,
    dataSets,
  } as DataTable;
}

/** Where each panel sits on the page, in px (96 to the inch), left to right then down. */
export function gridPlacement(n: number, perRow: number, pageW: number, pageH: number, gap = 18, margin = 48): { x: number; y: number; w: number; h: number }[] {
  const cols = Math.max(1, Math.min(perRow, n));
  const rows = Math.ceil(n / cols);
  const w = (pageW - margin * 2 - gap * (cols - 1)) / cols;
  const h = Math.min((pageH - margin * 2 - gap * (rows - 1)) / rows, w * 0.85);
  return Array.from({ length: n }, (_, i) => ({
    x: Math.round(margin + (i % cols) * (w + gap)),
    y: Math.round(margin + Math.floor(i / cols) * (h + gap)),
    w: Math.round(w),
    h: Math.round(h),
  }));
}

/** The widest range over every panel, so each one can be drawn on the same axis. */
export function sharedRange(tables: DataTable[], exclude: Set<string> = new Set()): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const t of tables)
    for (const ds of t.dataSets) {
      if (exclude.has(ds.title)) continue;
      for (const col of ds.sub)
        for (const v of col) {
          if (typeof v !== 'number' || !Number.isFinite(v)) continue;
          if (v < min) min = v;
          if (v > max) max = v;
        }
    }
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return null;
  const pad = (max - min) * 0.05;
  return { min: min - pad, max: max + pad };
}
