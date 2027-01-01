// 0.28: reading what a plate reader or an instrument writes out.
//
// These files are not tidy tables: a few lines of header, then one or more blocks shaped like the
// plate itself (columns 1..12 across, rows A..H down), sometimes one block per wavelength or per
// time point. This finds those blocks wherever they sit in the sheet and turns them into one row
// per well, which every analysis in the app can use.
import type { Grid } from './importData';

export interface Plate {
  /** What the block was called in the file: the line above it, or "Plate 1". */
  name: string;
  /** Row letters, in the order they appear. */
  rows: string[];
  /** Column numbers, in the order they appear. */
  cols: number[];
  /** values[row][col], blank cells null. */
  values: (number | null)[][];
  /** Where the block starts in the sheet, counted from 0. */
  at: number;
}

const LETTERS = 'ABCDEFGHIJKLMNOP';

function asNumber(cell: string | undefined): number | null {
  if (cell === undefined) return null;
  const t = cell.trim().replace(/,/g, '');
  if (!t || /^(na|nan|n\/a|-|\.|\*{1,3}|over|ovrflw|overflow|sat(urated)?)$/i.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

function rowLetter(cell: string | undefined): string | null {
  const t = (cell ?? '').trim().toUpperCase();
  const m = /^([A-P])$/.exec(t) || /^ROW\s*([A-P])$/.exec(t);
  return m ? m[1] : null;
}

/** A line of column numbers 1, 2, 3 … (with or without a blank first cell). */
function headerCols(line: string[] | undefined): number[] | null {
  if (!line) return null;
  const nums: number[] = [];
  for (const cell of line) {
    const t = (cell ?? '').trim();
    if (!t) {
      if (nums.length) break;
      continue;
    }
    const v = Number(t);
    if (!Number.isInteger(v) || v < 1 || v > 24) return null;
    if (nums.length && v !== nums[nums.length - 1] + 1) return null;
    nums.push(v);
  }
  return nums.length >= 3 && nums[0] === 1 ? nums : null;
}

/** The name of a block: the nearest line above it that holds one piece of text. */
function nameAbove(grid: Grid, at: number, fallback: string): string {
  for (let r = at - 1; r >= 0 && r >= at - 3; r--) {
    const cells = (grid[r] ?? []).map((c) => (c ?? '').trim()).filter(Boolean);
    if (cells.length === 1 && cells[0].length <= 60 && !headerCols(grid[r])) return cells[0];
    if (cells.length === 2 && /^(plate|read|wavelength|label|time)/i.test(cells[0])) return `${cells[0]} ${cells[1]}`.trim();
  }
  return fallback;
}

/** Every plate-shaped block in a sheet. */
export function findPlates(grid: Grid): Plate[] {
  const out: Plate[] = [];
  let r = 0;
  while (r < grid.length) {
    const cols = headerCols(grid[r]);
    let startRow = r + 1;
    let colOffset = 0;
    if (cols) {
      // Where the header line starts with a blank cell, the letters sit in that first column.
      const line = grid[r] ?? [];
      colOffset = line.findIndex((c) => (c ?? '').trim() !== '');
    }
    if (!cols) {
      r++;
      continue;
    }
    const rows: string[] = [];
    const values: (number | null)[][] = [];
    let rr = startRow;
    while (rr < grid.length) {
      const line = grid[rr] ?? [];
      const letter = rowLetter(line[Math.max(colOffset - 1, 0)]) ?? rowLetter(line[0]);
      if (!letter) break;
      const first = line.findIndex((c, i) => i > 0 && (c ?? '').trim() !== '');
      const from = colOffset > 0 ? colOffset : Math.max(first, 1);
      const vals = cols.map((_, k) => asNumber(line[from + k]));
      if (vals.every((v) => v === null)) break;
      rows.push(letter);
      values.push(vals);
      rr++;
    }
    if (rows.length >= 2) {
      out.push({ name: nameAbove(grid, r, `Plate ${out.length + 1}`), rows, cols, values, at: r });
      r = rr;
      continue;
    }
    r++;
  }
  // A bare block with no header line: rows that start with A, B, C … and hold numbers.
  if (!out.length) {
    let rr = 0;
    while (rr < grid.length) {
      const letter = rowLetter((grid[rr] ?? [])[0]);
      if (letter === 'A') {
        const rows: string[] = [];
        const values: (number | null)[][] = [];
        let k = rr;
        while (k < grid.length) {
          const l = rowLetter((grid[k] ?? [])[0]);
          if (!l || l !== LETTERS[rows.length]) break;
          const vals = (grid[k] ?? []).slice(1).map(asNumber);
          while (vals.length && vals[vals.length - 1] === null) vals.pop();
          if (!vals.length) break;
          rows.push(l);
          values.push(vals);
          k++;
        }
        const width = Math.max(0, ...values.map((v) => v.length));
        if (rows.length >= 2 && width >= 3) {
          out.push({
            name: nameAbove(grid, rr, 'Plate 1'),
            rows,
            cols: Array.from({ length: width }, (_, i) => i + 1),
            values: values.map((v) => Array.from({ length: width }, (_, i) => v[i] ?? null)),
            at: rr,
          });
          rr = k;
          continue;
        }
      }
      rr++;
    }
  }
  return out;
}

export interface WellRow {
  plate: string;
  well: string;
  row: string;
  col: number;
  value: number | null;
}

/** One row for each well of each plate. */
export function platesToWells(plates: Plate[]): WellRow[] {
  const out: WellRow[] = [];
  for (const p of plates) {
    p.rows.forEach((letter, i) => {
      p.cols.forEach((c, j) => {
        out.push({ plate: p.name, well: `${letter}${c}`, row: letter, col: c, value: p.values[i]?.[j] ?? null });
      });
    });
  }
  return out;
}

/** The columns of a long table made from the wells, ready for makeMultivarTable. */
export function wellColumns(plates: Plate[]): { title: string; values: (number | string | null)[] }[] {
  const wells = platesToWells(plates);
  const many = new Set(wells.map((w) => w.plate)).size > 1;
  const cols: { title: string; values: (number | string | null)[] }[] = [];
  if (many) cols.push({ title: 'Plate', values: wells.map((w) => w.plate) });
  cols.push({ title: 'Well', values: wells.map((w) => w.well) });
  cols.push({ title: 'Row', values: wells.map((w) => w.row) });
  cols.push({ title: 'Column', values: wells.map((w) => w.col) });
  cols.push({ title: 'Reading', values: wells.map((w) => w.value) });
  return cols;
}

export interface KineticRead {
  /** The time of each read, in the file's own units. */
  times: number[];
  /** Well name for each column of readings. */
  wells: string[];
  /** values[time][well]. */
  values: (number | null)[][];
}

const WELL_NAME = /^([A-P])\s*(\d{1,2})$/i;

/** A kinetic read: a time column, then one column for each well. */
export function findKinetic(grid: Grid): KineticRead | null {
  for (let r = 0; r < Math.min(grid.length, 40); r++) {
    const line = (grid[r] ?? []).map((c) => (c ?? '').trim());
    const wellAt: { name: string; at: number }[] = [];
    line.forEach((c, i) => {
      const m = WELL_NAME.exec(c);
      if (m) wellAt.push({ name: `${m[1].toUpperCase()}${Number(m[2])}`, at: i });
    });
    if (wellAt.length < 3) continue;
    const timeAt = line.findIndex((c) => /^(time|t|minutes|min|seconds|sec|hours|h|cycle|read)\b/i.test(c));
    if (timeAt < 0) continue;
    const times: number[] = [];
    const values: (number | null)[][] = [];
    for (let k = r + 1; k < grid.length; k++) {
      const row = grid[k] ?? [];
      const t = asNumber(row[timeAt]) ?? timeFromClock(row[timeAt]);
      if (t === null) break;
      times.push(t);
      values.push(wellAt.map((w) => asNumber(row[w.at])));
    }
    if (times.length >= 2) return { times, wells: wellAt.map((w) => w.name), values };
  }
  return null;
}

/** Instruments often write the time as 0:00:30; turn that into seconds. */
function timeFromClock(cell: string | undefined): number | null {
  const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec((cell ?? '').trim());
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const c = m[3] === undefined ? null : Number(m[3]);
  return c === null ? a * 60 + b : a * 3600 + b * 60 + c;
}

/** The columns of a long table made from a kinetic read. */
export function kineticColumns(k: KineticRead): { title: string; values: (number | string | null)[] }[] {
  const times: number[] = [];
  const wells: string[] = [];
  const vals: (number | null)[] = [];
  k.times.forEach((t, i) => {
    k.wells.forEach((w, j) => {
      times.push(t);
      wells.push(w);
      vals.push(k.values[i]?.[j] ?? null);
    });
  });
  return [
    { title: 'Time', values: times },
    { title: 'Well', values: wells },
    { title: 'Reading', values: vals },
  ];
}

/** What was found in a file, said plainly, for the import dialog. */
export function describePlates(plates: Plate[], kinetic: KineticRead | null): string {
  if (kinetic) return `A reading over time: ${kinetic.wells.length} wells at ${kinetic.times.length} times.`;
  if (!plates.length) return '';
  const p = plates[0];
  const shape = `${p.rows.length} × ${p.cols.length}`;
  return plates.length === 1
    ? `A plate of ${shape} wells.`
    : `${plates.length} plates of ${shape} wells (${plates.map((x) => x.name).slice(0, 3).join(', ')}${plates.length > 3 ? '…' : ''}).`;
}
