// Standard curve assays (ELISA and other plate assays), 0.24: the plate layout (which well is a
// blank, a standard or a sample), the readings of one or more plates, and the long table that the
// "elisa" analysis reads.
import { makeMultivarTable } from './table';
import type { DataTable } from './types';
import { PLATE_SIZES, splitGrid, stripPlateHeaders, wellName, type PlateSize } from './plate';
import type { Grid } from '../file/importData';

export type WellKind = 'blank' | 'standard' | 'sample';
export interface WellRole {
  kind: WellKind;
  conc?: number | null;
  name?: string;
  group?: string;
  dilution?: number | null;
}
export interface ElisaLayout {
  size: PlateSize;
  wells: Record<string, WellRole>;
}
export interface Rect {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

export const ELISA_COLUMNS = ['Plate', 'Well', 'Type', 'Sample', 'Group', 'Concentration', 'Dilution', 'Reading'] as const;

export function emptyLayout(size: PlateSize = 96): ElisaLayout {
  return { size, wells: {} };
}

export function normRect(r: Rect): Rect {
  return { r0: Math.min(r.r0, r.r1), r1: Math.max(r.r0, r.r1), c0: Math.min(r.c0, r.c1), c1: Math.max(r.c0, r.c1) };
}

/** Wells of a rectangle as [row, column] pairs, row by row. */
export function rectWells(rect: Rect): [number, number][] {
  const r = normRect(rect);
  const out: [number, number][] = [];
  for (let i = r.r0; i <= r.r1; i++) for (let j = r.c0; j <= r.c1; j++) out.push([i, j]);
  return out;
}

export function clearWells(layout: ElisaLayout, rect: Rect): ElisaLayout {
  const wells = { ...layout.wells };
  for (const [i, j] of rectWells(rect)) delete wells[wellName(i, j)];
  return { ...layout, wells };
}

export function setBlank(layout: ElisaLayout, rect: Rect): ElisaLayout {
  const wells = { ...layout.wells };
  for (const [i, j] of rectWells(rect)) wells[wellName(i, j)] = { kind: 'blank' };
  return { ...layout, wells };
}

/** Numbers typed as a list: commas, semicolons, spaces or new lines between them. */
export function parseList(text: string): number[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Number(s))
    .filter((v) => Number.isFinite(v));
}

/**
 * Standards in a rectangle. With levels 'down', each row of the rectangle is one concentration and
 * the wells across it are replicates; with 'across', each column is one concentration. The first
 * level gets `top`, each next one `top / fold`, unless a list of concentrations is given.
 */
export function setStandards(layout: ElisaLayout, rect: Rect, opts: { top: number; fold: number; levels: 'down' | 'across'; list?: number[]; zeroLast?: boolean }): ElisaLayout {
  const r = normRect(rect);
  const n = opts.levels === 'down' ? r.r1 - r.r0 + 1 : r.c1 - r.c0 + 1;
  const concs = Array.from({ length: n }, (_, k) => {
    if (opts.list && opts.list.length) return opts.list[k] ?? null;
    if (opts.zeroLast && k === n - 1) return 0;
    return +(opts.top / Math.pow(opts.fold || 1, k)).toPrecision(10);
  });
  const wells = { ...layout.wells };
  for (const [i, j] of rectWells(r)) {
    const k = opts.levels === 'down' ? i - r.r0 : j - r.c0;
    wells[wellName(i, j)] = { kind: 'standard', conc: concs[k] };
  }
  return { ...layout, wells };
}

/**
 * Samples in a rectangle: `reps` neighbouring wells (across a row, or down a column) share one
 * sample. Names come from the list when one is given, else prefix + number.
 */
export function setSamples(layout: ElisaLayout, rect: Rect, opts: { prefix: string; start: number; reps: number; along: 'across' | 'down'; group: string; dilution: number | null; names?: string[] }): ElisaLayout {
  const r = normRect(rect);
  const reps = Math.max(1, Math.floor(opts.reps || 1));
  const wells = { ...layout.wells };
  let k = 0;
  const name = (idx: number) => (opts.names && opts.names[idx]?.trim()) || `${opts.prefix}${opts.start + idx}`;
  if (opts.along === 'across') {
    for (let i = r.r0; i <= r.r1; i++)
      for (let j = r.c0; j <= r.c1; j += reps) {
        for (let q = 0; q < reps && j + q <= r.c1; q++) wells[wellName(i, j + q)] = { kind: 'sample', name: name(k), group: opts.group, dilution: opts.dilution };
        k++;
      }
  } else {
    for (let j = r.c0; j <= r.c1; j++)
      for (let i = r.r0; i <= r.r1; i += reps) {
        for (let q = 0; q < reps && i + q <= r.r1; q++) wells[wellName(i + q, j)] = { kind: 'sample', name: name(k), group: opts.group, dilution: opts.dilution };
        k++;
      }
  }
  return { ...layout, wells };
}

/** Counts shown under the plate. */
export function layoutSummary(layout: ElisaLayout) {
  const roles = Object.values(layout.wells);
  const levels = new Set(roles.filter((w) => w.kind === 'standard' && w.conc !== null && w.conc !== undefined).map((w) => w.conc));
  const samples = new Set(roles.filter((w) => w.kind === 'sample').map((w) => w.name));
  const groups = new Set(roles.filter((w) => w.kind === 'sample').map((w) => w.group || w.name));
  return { blanks: roles.filter((w) => w.kind === 'blank').length, standards: roles.filter((w) => w.kind === 'standard').length, levels: levels.size, samples: samples.size, groups: groups.size };
}

/**
 * The readings of a plate from pasted text or a spreadsheet: finds a block with column numbers
 * 1, 2, 3... and row letters A, B, C..., or else uses the grid as it is.
 */
export function findPlateGrid(grid: Grid, size?: PlateSize): string[][] {
  const g = grid.map((r) => r.map((c) => (c ?? '').toString().trim()));
  for (let i = 0; i < g.length; i++) {
    const row = g[i];
    for (let j = 0; j < row.length; j++) {
      if (row[j] !== '1' || row[j + 1] !== '2' || row[j + 2] !== '3') continue;
      // Header found: the row letters sit one column to its left.
      const out: string[][] = [];
      for (let k = i + 1; k < g.length; k++) {
        const letter = (g[k][j - 1] ?? '').toUpperCase();
        if (letter !== 'ABCDEFGHIJKLMNOP'[out.length]) break;
        let n = 0;
        while (/^\d+$/.test(row[j + n] ?? '') && Number(row[j + n]) === n + 1) n++;
        out.push(g[k].slice(j, j + n));
      }
      if (out.length >= 2) return trimToSize(out, size);
    }
  }
  return trimToSize(stripPlateHeaders(g), size);
}

function trimToSize(rows: string[][], size?: PlateSize) {
  if (!size) return rows;
  const [nr, nc] = PLATE_SIZES[size];
  return rows.slice(0, nr).map((r) => r.slice(0, nc));
}

export function parsePlateText(text: string, size?: PlateSize): string[][] {
  return findPlateGrid(splitGrid(text), size);
}

const readNum = (s: string | undefined) => {
  const t = (s ?? '').replace(',', '.').trim();
  if (!t) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

/** The long table the analysis reads: one row per used well of every plate. */
export function buildElisaTable(name: string, plates: { name: string; readings: string[][] }[], layout: ElisaLayout): { table: DataTable; missing: number } {
  const [nr, nc] = PLATE_SIZES[layout.size];
  const cols: Record<(typeof ELISA_COLUMNS)[number], (number | string | null)[]> = { Plate: [], Well: [], Type: [], Sample: [], Group: [], Concentration: [], Dilution: [], Reading: [] };
  let missing = 0;
  plates.forEach((p, pi) => {
    for (let i = 0; i < nr; i++)
      for (let j = 0; j < nc; j++) {
        const w = layout.wells[wellName(i, j)];
        if (!w) continue;
        const v = readNum(p.readings[i]?.[j]);
        if (v === null) {
          missing++;
          continue;
        }
        cols.Plate.push(p.name || String(pi + 1));
        cols.Well.push(wellName(i, j));
        cols.Type.push(w.kind === 'blank' ? 'Blank' : w.kind === 'standard' ? 'Standard' : 'Sample');
        cols.Sample.push(w.kind === 'sample' ? w.name ?? '' : null);
        cols.Group.push(w.kind === 'sample' ? w.group || null : null);
        cols.Concentration.push(w.kind === 'standard' ? w.conc ?? null : null);
        cols.Dilution.push(w.kind === 'sample' ? w.dilution ?? 1 : null);
        cols.Reading.push(v);
      }
  });
  // Text columns keep their words even when a value looks like a number (plate "1", sample "12").
  const asText = (vals: (number | string | null)[]) => vals.map((v) => (v === null ? null : String(v)));
  const table = makeMultivarTable(name, [
    { title: 'Plate', values: asText(cols.Plate) },
    { title: 'Well', values: asText(cols.Well) },
    { title: 'Type', values: cols.Type },
    { title: 'Sample', values: asText(cols.Sample) },
    { title: 'Group', values: asText(cols.Group) },
    { title: 'Concentration', values: cols.Concentration },
    { title: 'Dilution', values: cols.Dilution },
    { title: 'Reading', values: cols.Reading },
  ]);
  return { table, missing };
}

// ---------- saved layouts ----------

const KEY = 'gs.elisaLayouts';

export function savedLayouts(): Record<string, ElisaLayout> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

export function saveLayout(name: string, layout: ElisaLayout) {
  const all = savedLayouts();
  all[name] = layout;
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function deleteLayout(name: string) {
  const all = savedLayouts();
  delete all[name];
  localStorage.setItem(KEY, JSON.stringify(all));
}
