import type { Analysis, DataTable, Graph, Project, StarOptions } from '../model/types';
import type { ResultState } from '../model/store';
import { pValue, sig4 } from '../model/format';
import { columnValues } from '../model/table';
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

/** Effect size of two data sets of a column table: Cohen's d (pooled SD) or the difference between means (0.22). */
export function effectText(table: DataTable, idA: string, idB: string, kind: StarOptions['effect']): string {
  if (!kind || kind === 'none') return '';
  const a = table.dataSets.find((d) => d.id === idA);
  const b = table.dataSets.find((d) => d.id === idB);
  if (!a || !b) return '';
  const x = columnValues(a);
  const y = columnValues(b);
  if (x.length < 2 || y.length < 2) return '';
  const mean = (v: number[]) => v.reduce((s, t) => s + t, 0) / v.length;
  const ss = (v: number[], m: number) => v.reduce((s, t) => s + (t - m) ** 2, 0);
  const mx = mean(x);
  const my = mean(y);
  if (kind === 'diff') return `Δ = ${sig4(my - mx)}`;
  const sp = Math.sqrt((ss(x, mx) + ss(y, my)) / (x.length + y.length - 2));
  return sp > 0 ? `d = ${Math.abs((my - mx) / sp).toFixed(2)}` : '';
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
  if (opt.label === 'letters') {
    // Letters ride on brackets that start and end on the same data set.
    const alpha = Number(a.params.alpha ?? 0.05);
    const means = ids.map((id) => {
      const v = columnValues(table.dataSets.find((d) => d.id === id)!);
      return v.length ? v.reduce((s, t) => s + t, 0) / v.length : 0;
    });
    const sig = comps.filter((c) => c.p !== null && c.p !== undefined && c.p < alpha).map((c) => [c.i, c.j] as [number, number]);
    const letters = compactLetters(ids.length, sig, means);
    return ids.map((id, k) => ({ a: id, b: id, label: letters[k] }));
  }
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
    const eff = table.kind === 'column' ? effectText(table, da, db, opt.effect) : '';
    out.push({ a: da, b: db, label: eff ? `${bracketLabel(opt, c.p)}  ${eff}` : bracketLabel(opt, c.p) });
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

/** Compact letter display (0.26), by insert and absorb: groups that share a letter do not differ
 * significantly. Letters go by mean, highest first, so the top group gets "a". */
export function compactLetters(k: number, sig: [number, number][], means: number[]): string[] {
  let cols: Set<number>[] = [new Set(Array.from({ length: k }, (_, i) => i))];
  for (const [i, j] of sig) {
    const next: Set<number>[] = [];
    for (const c of cols) {
      if (c.has(i) && c.has(j)) {
        const a = new Set(c);
        a.delete(i);
        const b = new Set(c);
        b.delete(j);
        next.push(a, b);
      } else next.push(c);
    }
    // Absorb: drop a column that another column already covers.
    cols = next.filter((c, x) => c.size > 0 && !next.some((d, y) => y !== x && d.size >= c.size && [...c].every((m) => d.has(m)) && (d.size > c.size || y < x)));
  }
  const rank = Array.from({ length: k }, (_, i) => i).sort((p, q) => means[q] - means[p]);
  const pos = new Map(rank.map((g, r) => [g, r]));
  cols.sort((c, d) => Math.min(...[...c].map((g) => pos.get(g)!)) - Math.min(...[...d].map((g) => pos.get(g)!)));
  const out = Array.from({ length: k }, () => '');
  cols.forEach((c, n) => {
    const letter = n < 26 ? String.fromCharCode(97 + n) : `${String.fromCharCode(97 + (n % 26))}${Math.floor(n / 26)}`;
    for (const g of c) out[g] += letter;
  });
  return out;
}
