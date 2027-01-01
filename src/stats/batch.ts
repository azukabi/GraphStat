import type { AnalysisResult, Project, ResultCell, ResultRow, ResultTab } from '../model/types';
import type { ResultState } from '../model/store';
import { formatResult } from '../model/format';

const isP = (r: ResultRow) => !r.section && (r.fmt === 'p' || (/\bP value\b/i.test(r.label) && !/summary/i.test(r.label)));

/** One analysis run on several tables, side by side: the P values of each, then the main results table of each. */
export function summarizeBatch(project: Project, results: Record<string, ResultState>, ids: string[]): ResultState {
  const list = ids.map((id) => project.analyses[id]).filter(Boolean);
  if (!list.length) return { status: 'error', error: 'The analyses in this summary were deleted.' };
  const states = list.map((a) => results[a.id]);
  if (states.some((s) => !s || s.status === 'running' || s.status === 'stale')) return { status: 'running' };
  const names = list.map((a) => project.tables[a.tableId]?.name ?? '(deleted table)');
  // Tab 1: a row per table, a column per P value row found in any of them.
  const pLabels: string[] = [];
  for (const s of states) for (const r of s?.result?.tabs[0]?.rows ?? []) if (isP(r) && !pLabels.includes(r.label)) pLabels.push(r.label);
  const pRows: ResultRow[] = list.map((_, i) => {
    const s = states[i];
    if (s?.status !== 'ok') return { label: names[i], cells: [s?.error ? `Error: ${s.error}` : 'No result', ...pLabels.slice(1).map(() => null)] };
    const rows = s.result!.tabs[0]?.rows ?? [];
    return { label: names[i], fmt: 'p', cells: pLabels.map((l) => rows.find((r) => r.label === l)?.cells[0] ?? null) };
  });
  const tabs: ResultTab[] = [{ title: 'P values', columns: ['Table', ...pLabels], rows: pRows }];
  // Tab 2: the first results table of each, row labels in the order first met, one column per table.
  const order: string[] = [];
  const sections = new Set<string>();
  const byTable = states.map((s) => {
    const m = new Map<string, ResultRow>();
    for (const r of s?.result?.tabs[0]?.rows ?? []) {
      const key = (r.section ? '§' : '') + r.label;
      if (r.section) sections.add(key);
      if (!m.has(key)) m.set(key, r);
      if (!order.includes(key)) order.push(key);
    }
    return m;
  });
  const all: ResultRow[] = order.map((key) => {
    if (sections.has(key)) return { label: key.slice(1), cells: [], section: true };
    const cells: ResultCell[] = byTable.map((m) => {
      const r = m.get(key);
      if (!r || !r.cells?.length) return null;
      const shown = r.cells.map((c, j) => formatResult(r, c, j) + (j === 0 && r.stars ? ` ${r.stars}` : '')).filter((x) => x !== '');
      // A single number keeps its format; several cells are joined as text.
      return r.cells.length === 1 && typeof r.cells[0] === 'number' && !r.fmt && !r.stars ? r.cells[0] : shown.join('  ');
    });
    return { label: key, cells };
  });
  const title = states.find((s) => s?.result)?.result?.tabs[0]?.title ?? 'Results';
  tabs.push({ title: `${title}, side by side`, columns: ['', ...names], rows: all });
  const result: AnalysisResult = { tabs };
  return { status: 'ok', result };
}
