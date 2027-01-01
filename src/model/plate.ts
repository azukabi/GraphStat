// Plate reader layouts: paste the values of a 96- or 384-well plate and a matching grid of
// well labels; wells with the same label become one data set of a column table.
import { makeTable } from './table';
import type { DataTable } from './types';

export const PLATE_SIZES = { 96: [8, 12], 384: [16, 24], 48: [6, 8], 24: [4, 6] } as const;
export type PlateSize = keyof typeof PLATE_SIZES;

const ROW_LETTERS = 'ABCDEFGHIJKLMNOP';

/** Split pasted text into a grid of trimmed cells (tabs, or commas/semicolons when there are no tabs). */
export function splitGrid(text: string): string[][] {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() !== '');
  const sep = lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(';')) ? ';' : lines.some((l) => l.includes(',')) ? ',' : /\s+/;
  return lines.map((l) => l.split(sep).map((c) => c.trim()));
}

/** Drop a header row of column numbers (1, 2, 3...) and a first column of row letters (A, B...). */
export function stripPlateHeaders(grid: string[][]): string[][] {
  let g = grid;
  const first = g[0] ?? [];
  const nums = first.filter((c) => c !== '');
  if (nums.length >= 2 && nums.every((c, i) => c === String(i + 1))) g = g.slice(1);
  if (g.length && g.every((r, i) => (r[0] ?? '').toUpperCase() === ROW_LETTERS[i])) g = g.map((r) => r.slice(1));
  return g;
}

/** Guess the plate size from a pasted grid. */
export function guessSize(rows: number, cols: number): PlateSize {
  const sizes = Object.entries(PLATE_SIZES) as unknown as [string, readonly [number, number]][];
  for (const [k, [r, c]] of sizes) if (rows === r && cols === c) return Number(k) as PlateSize;
  return rows > 8 || cols > 12 ? 384 : 96;
}

export interface PlateResult {
  groups: { label: string; wells: string[]; values: number[] }[];
  blank: number | null;
  size: PlateSize;
  missing: number;
}

export function wellName(r: number, c: number) {
  return `${ROW_LETTERS[r]}${c + 1}`;
}

/**
 * Group the wells of a plate by their labels. Wells with no label are left out. When subtractBlank
 * is set, the mean of the wells labelled "Blank" is subtracted from every other well.
 */
export function groupPlate(valuesText: string, labelsText: string, opts: { size?: PlateSize; subtractBlank?: boolean; blankLabel?: string } = {}): PlateResult {
  const vals = stripPlateHeaders(splitGrid(valuesText));
  const labs = stripPlateHeaders(splitGrid(labelsText));
  const size = opts.size ?? guessSize(vals.length, Math.max(0, ...vals.map((r) => r.length)));
  const [nr, nc] = PLATE_SIZES[size];
  const blankLabel = (opts.blankLabel ?? 'Blank').toLowerCase();
  const order: string[] = [];
  const by = new Map<string, { wells: string[]; values: number[] }>();
  const blanks: number[] = [];
  let missing = 0;
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      const label = (labs[r]?.[c] ?? '').trim();
      if (!label) continue;
      const raw = (vals[r]?.[c] ?? '').replace(',', '.');
      const v = raw === '' ? NaN : Number(raw);
      if (!Number.isFinite(v)) {
        missing++;
        continue;
      }
      if (opts.subtractBlank && label.toLowerCase() === blankLabel) {
        blanks.push(v);
        continue;
      }
      if (!by.has(label)) {
        by.set(label, { wells: [], values: [] });
        order.push(label);
      }
      const g = by.get(label)!;
      g.wells.push(wellName(r, c));
      g.values.push(v);
    }
  }
  const blank = opts.subtractBlank && blanks.length ? blanks.reduce((a, b) => a + b, 0) / blanks.length : null;
  const groups = order.map((label) => {
    const g = by.get(label)!;
    return { label, wells: g.wells, values: blank === null ? g.values : g.values.map((v) => +(v - blank).toPrecision(12)) };
  });
  return { groups, blank, size, missing };
}

/** A column table with one data set per label, in the order the labels first appear on the plate. */
export function plateTable(name: string, res: PlateResult): DataTable {
  return makeTable(
    name,
    'raw',
    res.groups.map((g) => ({ title: g.label, values: [g.values] })),
  );
}
