import type { Analysis, DataTable, Graph, Project, StarOptions } from '../model/types';
import type { ResultState } from '../model/store';
import { pValue } from '../model/format';
import type { Bracket } from './ColumnGraph';

export function starText(p: number): string {
  if (p < 0.0001) return '****';
  if (p < 0.001) return '***';
  if (p < 0.01) return '**';
  if (p < 0.05) return '*';
  return 'ns';
}

/** The text over a bracket: asterisks or the P value with its prefix. */
export function bracketLabel(opt: StarOptions, p: number): string {
  if (opt.label !== 'p') return starText(p);
  const pre = opt.prefix === 'none' ? '' : opt.prefix === 'P ' ? 'P ' : opt.prefix ?? 'P=';
  const d = opt.decimals;
  if (p < 0.0001 && (d === null || d === undefined)) return pre === '' ? '<0.0001' : `${pre.replace('=', '').trimEnd()}<0.0001`;
  return pre + (d === null || d === undefined ? pValue(p) : p.toFixed(d));
}

/** Every comparison an analysis made, labelled with the data set titles. */
export function allComparisons(project: Project, results: Record<string, ResultState | undefined>, analysisId: string | null) {
  if (!analysisId) return [];
  const a = project.analyses[analysisId];
  const table = a ? project.tables[a.tableId] : undefined;
  const comps = a ? results[a.id]?.result?.values?.comparisons : undefined;
  if (!a || !table || !comps) return [];
  if (a.type === 'anova2' || a.type === 'multit')
    return (comps as unknown as { family: string; a: string; b: string; p: number }[]).map((c) => ({ key: groupedKey(c), label: `${c.family}: ${c.a} vs. ${c.b}`, p: c.p }));
  const ids = a.dataSetIds.filter((id) => table.dataSets.some((d) => d.id === id));
  const title = (k: number) => table.dataSets.find((d) => d.id === ids[k])?.title ?? '?';
  return comps.map((c) => ({ key: `${c.i}:${c.j}`, label: `${title(c.i)} vs. ${title(c.j)}`, p: c.p }));
}

/** Analyses of this graph's table that can supply significance brackets. */
export function starSources(project: Project, graph: Graph) {
  return Object.values(project.analyses).filter((a) => a.tableId === graph.tableId && (a.type === 'ttest' || a.type === 'ttest.unpaired' || a.type === 'anova1' || a.type === 'anova2' || a.type === 'multit'));
}

/** Brackets for a graph, from the linked analysis's latest results. */
export function graphBrackets(project: Project, results: Record<string, ResultState | undefined>, graph: Graph): Bracket[] {
  const opt = graph.stars;
  if (!opt?.analysisId) return [];
  const a = project.analyses[opt.analysisId];
  if (!a || a.tableId !== graph.tableId) return [];
  const comps = results[a.id]?.result?.values?.comparisons;
  const table = project.tables[a.tableId];
  if (!comps || !table) return [];
  if (a.type === 'anova2' || a.type === 'multit') return groupedBrackets(a, table, comps as unknown as GroupedComp[], opt, results[a.id]?.result?.values?.alphaUsed as number | undefined);
  // The engine numbers the data sets that still exist, in the analysis's order.
  const ids = a.dataSetIds.filter((id) => table.dataSets.some((d) => d.id === id));
  const out: Bracket[] = [];
  const hidden = new Set(opt.hidden ?? []);
  for (const c of comps) {
    if (c.p === null || c.p === undefined) continue;
    const alpha = Number(a.params.alpha ?? 0.05);
    if (opt.show === 'significant' && !(c.p < alpha)) continue;
    if (opt.threshold !== undefined && opt.threshold !== null && c.p > opt.threshold) continue;
    if (hidden.has(`${c.i}:${c.j}`)) continue;
    const da = ids[c.i];
    const db = ids[c.j];
    if (!da || !db) continue;
    out.push({ a: da, b: db, label: bracketLabel(opt, c.p) });
  }
  return out;
}

interface GroupedComp {
  family: string;
  a: string;
  b: string;
  p: number | null;
}

const groupedKey = (c: { family: string; a: string; b: string }) => `${c.family}|${c.a}|${c.b}`;

/** Two-way ANOVA comparisons as brackets on a grouped graph. A family is a row (data sets compared
 * inside it) or a data set (rows compared inside it). */
function groupedBrackets(a: Analysis, table: DataTable, comps: GroupedComp[], opt: StarOptions, alphaUsed?: number): Bracket[] {
  const byTitle = new Map(table.dataSets.map((d) => [d.title, d.id]));
  const alpha = typeof alphaUsed === 'number' ? alphaUsed : Number(a.params.alpha ?? 0.05);
  const hidden = new Set(opt.hidden ?? []);
  const out: Bracket[] = [];
  for (const c of comps) {
    if (c.p === null || c.p === undefined) continue;
    if (opt.show === 'significant' && !(c.p < alpha)) continue;
    if (opt.threshold !== undefined && opt.threshold !== null && c.p > opt.threshold) continue;
    if (hidden.has(groupedKey(c))) continue;
    const ia = byTitle.get(c.a);
    const ib = byTitle.get(c.b);
    const fam = byTitle.get(c.family);
    if (ia && ib) out.push({ a: ia, b: ib, rowA: c.family, rowB: c.family, label: bracketLabel(opt, c.p) });
    else if (fam) out.push({ a: fam, b: fam, rowA: c.a, rowB: c.b, label: bracketLabel(opt, c.p) });
  }
  return out;
}
