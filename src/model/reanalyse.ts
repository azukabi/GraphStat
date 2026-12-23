// 0.30: run the whole project again on a new data file and see what moved.
//
// A repeat experiment, a corrected batch or next month's export should not mean clicking through
// every analysis again. The new data replaces the table it belongs to, everything recalculates,
// and this compares every number in every result with the one it replaced.
import type { AnalysisResult, DataTable, Project, ResultRow } from './types';
import type { ResultState } from './store';

export interface NumberKey {
  analysisId: string;
  analysis: string;
  tab: string;
  row: string;
  column: string;
}

export interface Changed extends NumberKey {
  before: number | null;
  after: number | null;
  change: number | null;
  percent: number | null;
}

const cellNumber = (c: unknown): number | null => {
  if (typeof c === 'number' && Number.isFinite(c)) return c;
  if (c && typeof c === 'object') {
    const o = c as { v?: unknown; low?: unknown };
    if (typeof o.v === 'number' && Number.isFinite(o.v)) return o.v;
  }
  return null;
};

function rowCells(r: ResultRow): (number | null)[] {
  return (r.cells ?? []).map(cellNumber);
}

/** Every number in a result, keyed by where it sits, so two runs can be lined up. */
export function numbersOf(analysisId: string, name: string, res: AnalysisResult | undefined): Map<string, Changed> {
  const out = new Map<string, Changed>();
  if (!res) return out;
  const seen = new Map<string, number>();
  for (const tab of res.tabs ?? []) {
    for (const r of tab.rows ?? []) {
      const label = r.label ?? '';
      // Two rows can carry the same label; the second one is "label (2)".
      const base = `${tab.title}\u0000${label}`;
      const nth = (seen.get(base) ?? 0) + 1;
      seen.set(base, nth);
      rowCells(r).forEach((v, j) => {
        if (v === null) return;
        const column = tab.columns?.[j + 1] || `Column ${j + 1}`;
        const key = `${analysisId}\u0000${tab.title}\u0000${label}${nth > 1 ? ` (${nth})` : ''}\u0000${j}`;
        out.set(key, { analysisId, analysis: name, tab: tab.title, row: label + (nth > 1 ? ` (${nth})` : ''), column, before: v, after: v, change: 0, percent: 0 });
      });
    }
  }
  return out;
}

/** Every number of every analysis in the project. */
export function snapshot(p: Project, results: Record<string, ResultState>): Map<string, Changed> {
  const out = new Map<string, Changed>();
  for (const a of Object.values(p.analyses)) {
    const res = results[a.id]?.result;
    numbersOf(a.id, a.name, res).forEach((v, k) => out.set(k, v));
  }
  return out;
}

export interface Diff {
  changed: Changed[];
  gone: Changed[];
  added: Changed[];
  same: number;
}

/** What moved between two snapshots. `tol` is the relative size a change must reach to count. */
export function compare(before: Map<string, Changed>, after: Map<string, Changed>, tol = 1e-9): Diff {
  const changed: Changed[] = [];
  const gone: Changed[] = [];
  const added: Changed[] = [];
  let same = 0;
  before.forEach((b, k) => {
    const a = after.get(k);
    if (!a) {
      gone.push({ ...b, after: null, change: null, percent: null });
      return;
    }
    const x = b.before ?? 0;
    const y = a.after ?? 0;
    const diff = y - x;
    const rel = Math.abs(x) > 1e-12 ? Math.abs(diff) / Math.abs(x) : Math.abs(diff);
    if (rel <= tol) {
      same += 1;
      return;
    }
    changed.push({ ...b, before: b.before, after: a.after, change: diff, percent: Math.abs(x) > 1e-12 ? (diff / Math.abs(x)) * 100 : null });
  });
  after.forEach((a, k) => {
    if (!before.has(k)) added.push({ ...a, before: null, change: null, percent: null });
  });
  changed.sort((p, q) => Math.abs(q.percent ?? 0) - Math.abs(p.percent ?? 0));
  return { changed, gone, added, same };
}

/** Does the new data fit this table? Same shape means the analyses carry straight over. */
export function fits(t: DataTable, columns: number, rows: number): { ok: boolean; note: string } {
  const have = t.dataSets.length;
  if (columns < 1 || rows < 1) return { ok: false, note: 'The file holds no data.' };
  if (columns === have) return { ok: true, note: `${columns} columns, ${rows} rows: the same shape as ${t.name}.` };
  if (columns > have) return { ok: true, note: `The file has ${columns} columns and ${t.name} has ${have}; the extra ones are added.` };
  return { ok: true, note: `The file has ${columns} columns and ${t.name} has ${have}; the missing ones are emptied.` };
}

/** The diff as text, for pasting into a note or an email. */
export function diffText(d: Diff, title: string): string {
  const lines = [`What changed in ${title}`, ''];
  lines.push(`${d.changed.length} numbers moved, ${d.same} stayed the same${d.gone.length ? `, ${d.gone.length} are gone` : ''}${d.added.length ? `, ${d.added.length} are new` : ''}.`, '');
  for (const c of d.changed.slice(0, 500)) {
    const pct = c.percent === null ? '' : ` (${c.percent > 0 ? '+' : ''}${c.percent.toFixed(1)}%)`;
    lines.push(`${c.analysis} — ${c.tab} — ${c.row}: ${c.before?.toPrecision(6)} → ${c.after?.toPrecision(6)}${pct}`);
  }
  if (d.changed.length > 500) lines.push(`… and ${d.changed.length - 500} more.`);
  return lines.join('\n');
}

/**
 * The new file's columns put into the table the analyses already point at, so every analysis,
 * graph and page carries over. Columns are matched by place; the ids, titles and formats stay.
 * Excluded cells are dropped, because they belonged to the old values.
 */
export function replaceData(t: DataTable, fresh: DataTable): DataTable {
  const sets: DataTable['dataSets'] = t.dataSets.map((ds, i) => {
    const f = fresh.dataSets[i];
    if (!f) return { ...ds, sub: ds.sub.map(() => Array(fresh.rowCount).fill(null)), text: undefined, excluded: [] };
    return {
      ...ds,
      sub: ds.sub.map((_, s) => (f.sub[s] ? f.sub[s].slice() : Array(fresh.rowCount).fill(null))),
      text: f.text ? f.text.slice() : undefined,
      dates: f.dates ?? ds.dates,
      excluded: [],
    };
  });
  for (let i = t.dataSets.length; i < fresh.dataSets.length; i += 1) sets.push({ ...fresh.dataSets[i] });
  return { ...t, rowCount: fresh.rowCount, rowTitles: fresh.rowTitles?.slice() ?? Array(fresh.rowCount).fill(null), dataSets: sets };
}
