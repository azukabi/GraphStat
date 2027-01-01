import type { Project, ResultRow } from '../model/types';
import type { ResultState } from '../model/store';
import { formatResult } from '../model/format';
import type { XlsxSheet } from './xlsxWriter';
import { summarizeBatch } from '../stats/batch';

/** A cell for Excel: plain numbers stay numbers (full precision), anything else is the text the app shows. */
function cellOut(row: ResultRow, c: unknown, j: number): string | number | null {
  if (c === null || c === undefined) return null;
  const fmt = row.fmts?.[j] ?? row.fmt;
  if (typeof c === 'number' && fmt !== 'pct') return c;
  return formatResult(row, c as never, j);
}

/** Every analysis in the project as worksheets: a contents sheet, then one sheet per analysis with all its result tables. */
export function resultsSheets(project: Project, results: Record<string, ResultState>, onlyIds?: string[]): { sheets: XlsxSheet[]; done: number; missing: string[] } {
  const ids = (onlyIds ?? project.order).filter((id) => project.analyses[id]);
  const contents: XlsxSheet = { name: 'Contents', rows: [['Analysis', 'Data table', 'Status']], bold: [0], widths: [50, 30, 40] };
  const sheets: XlsxSheet[] = [contents];
  const missing: string[] = [];
  let done = 0;
  for (const id of ids) {
    const a = project.analyses[id];
    const res = a.type === 'batchSummary' ? summarizeBatch(project, results, (a.params.ids as string[]) ?? []) : results[id];
    const tableName = project.tables[a.tableId]?.name ?? '';
    if (res?.status !== 'ok' || !res.result) {
      contents.rows.push([a.name, tableName, res?.status === 'error' ? `Error: ${res.error ?? ''}` : 'Not calculated yet']);
      missing.push(a.name);
      continue;
    }
    const sh: XlsxSheet = { name: a.name, rows: [[a.name], [`Data table: ${tableName}`]], bold: [0], widths: [44] };
    for (const t of res.result.tabs) {
      if (!t.rows.length) continue;
      sh.rows.push([]);
      sh.bold!.push(sh.rows.length);
      sh.rows.push([t.title, ...t.columns.slice(1)]);
      for (const r of t.rows) {
        if (r.section) sh.bold!.push(sh.rows.length);
        sh.rows.push([r.label, ...(r.cells ?? []).map((c, j) => cellOut(r, c, j)), ...(r.stars ? [r.stars] : [])]);
      }
    }
    const wide = Math.max(1, ...sh.rows.map((r) => r.length));
    sh.widths = [44, ...Array(wide - 1).fill(16)];
    sheets.push(sh);
    contents.rows.push([a.name, tableName, 'Exported']);
    done++;
  }
  return { sheets, done, missing };
}
