// Turning an imported grid into a data table (0.25): used by Import Data for one sheet or every
// sheet of a workbook, and by Import Folder for every file in a folder.
import type { DataTable } from '../model/types';
import { makeMultivarTable, makeTable } from '../model/table';
import { cellNumber, gridToColumns, guessPlan, type Grid, type ImportPlan } from './importData';
import { looksLikeDates, parseDate, type DateOrder } from '../model/dates';

/**
 * Every column with content, numbers as numbers and the rest as text (a multiple variables table).
 * A column of dates (0.27) is read as days since 1 January 1970 and marked, so the grid, the
 * axes and the analyses all see the same number.
 */
export function gridToVariables(grid: Grid, plan: ImportPlan): { title: string; values: (number | string | null)[]; dates?: boolean; order?: DateOrder }[] {
  const body = plan.titlesInFirstRow ? grid.slice(1) : grid;
  const head = plan.titlesInFirstRow ? grid[0] ?? [] : [];
  const c0 = plan.rowTitlesInFirstColumn ? 1 : 0;
  const w = Math.max(0, ...grid.map((r) => r.length)) - c0;
  const out: { title: string; values: (number | string | null)[]; dates?: boolean; order?: DateOrder }[] = [];
  for (let c = 0; c < w; c++) {
    const values = body.map((r) => {
      const t = (r[c + c0] ?? '').trim();
      if (t === '') return null;
      const v = cellNumber(t, plan.decimalComma);
      return typeof v === 'number' ? v : t;
    });
    if (!values.some((v) => v !== null)) continue;
    const look = looksLikeDates(values.map((v) => (typeof v === 'string' ? v : null)));
    if (look.dates) {
      out.push({ title: head[c + c0] || `Variable ${c + 1}`, values: values.map((v) => (typeof v === 'string' ? parseDate(v, look.order) : null)), dates: true, order: look.order });
      continue;
    }
    out.push({ title: head[c + c0] || `Variable ${c + 1}`, values });
  }
  return out;
}

export interface GridTable {
  table: DataTable | null;
  /** Cells with text that were left blank (column tables only). */
  skipped: number;
}

/** A column table (numbers only) or a multiple variables table (numbers and text) from one grid. */
export function tableFromGrid(name: string, grid: Grid, asVars: boolean, plan: ImportPlan = guessPlan(grid)): GridTable {
  const body = plan.titlesInFirstRow ? grid.slice(1) : grid;
  if (asVars) {
    const vars = gridToVariables(grid, plan);
    if (!vars.length) return { table: null, skipped: 0 };
    const t = makeMultivarTable(name, vars);
    vars.forEach((v, i) => {
      if (!v.dates || !t.dataSets[i]) return;
      t.dataSets[i].dates = true;
      t.dateOrder = v.order;
    });
    t.rowTitles = Array.from({ length: t.rowCount }, (_, r) => (plan.rowTitlesInFirstColumn ? body[r]?.[0] || null : null));
    return { table: t, skipped: 0 };
  }
  const result = gridToColumns(grid, plan);
  if (!result.columns.length) return { table: null, skipped: 0 };
  const table = makeTable(
    name,
    'raw',
    result.columns.map((values, i) => ({ title: result.titles[i], values: [values] })),
  );
  table.rowTitles = result.rowTitles.slice(0, table.rowCount);
  while (table.rowTitles.length < table.rowCount) table.rowTitles.push(null);
  return { table, skipped: result.skipped };
}

/** True when a grid has text in columns other than the first, past the title row: then a multiple variables table keeps it. */
export function gridHasText(grid: Grid): boolean {
  const plan = guessPlan(grid);
  const body = (plan.titlesInFirstRow ? grid.slice(1) : grid).slice(0, 50);
  const c0 = plan.rowTitlesInFirstColumn ? 1 : 0;
  return body.some((r) => r.slice(c0).some((c) => c.trim() !== '' && typeof cellNumber(c.trim(), plan.decimalComma) !== 'number'));
}

/**
 * A short signature of a table's content: its column titles and every value, in order.
 * Two tables with the same signature hold the same data, whatever they are called.
 */
export function dataSignature(t: DataTable): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let n = 0;
  const feed = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      h1 = Math.imul(h1 ^ s.charCodeAt(i), 0x01000193) >>> 0;
      h2 = Math.imul(h2 + s.charCodeAt(i) + i, 0x85ebca6b) >>> 0;
    }
    h1 = Math.imul(h1 ^ 0x2f, 0x01000193) >>> 0;
    n++;
  };
  feed(t.kind);
  if (t.xTitle) feed(t.xTitle);
  for (const v of t.x ?? []) feed(v === null || v === undefined ? '' : String(v));
  for (const d of t.dataSets) {
    feed(d.title);
    for (const col of d.sub) for (const v of col) feed(v === null || v === undefined ? '' : String(v));
    for (const v of d.text ?? []) feed(v ?? '');
  }
  return `${t.rowCount}-${n}-${h1.toString(36)}${h2.toString(36)}`;
}

/** The table already in the project that holds the same data, if there is one. */
export function duplicateTable(tables: Record<string, DataTable>, t: DataTable): DataTable | undefined {
  const sig = dataSignature(t);
  return Object.values(tables).find((x) => x.id !== t.id && dataSignature(x) === sig);
}
