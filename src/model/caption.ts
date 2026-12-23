// 0.28: a first draft of a figure caption, written from what the graph shows and what the analyses
// of its table found. It is a starting point to edit, not a finished sentence: it says what is
// drawn, how many there were, what the error bars mean, and what the test found.
import type { Analysis, DataTable, Graph, Layout, Project } from './types';
import { analysisName } from './analyses';
import { isExcluded } from './table';

export type ResultMap = Record<string, { result?: { values?: Record<string, unknown> } } | undefined>;

const GRAPH_WORDS: Partial<Record<string, string>> = {
  scatter: 'every value, with the mean',
  scatterBar: 'every value over a bar of the mean',
  aligned: 'every value',
  beforeAfter: 'each subject before and after, joined',
  bar: 'the mean of each group',
  meanPoints: 'the mean of each group',
  meanLine: 'the means joined by a line',
  box: 'a box and whiskers for each group',
  violin: 'the spread of each group as a violin',
  floating: 'the range of each group',
  grouped: 'the groups side by side',
  stacked: 'the groups stacked',
  heat: 'the values as a heat map',
  pie: 'the parts of the whole',
  donut: 'the parts of the whole',
  survival: 'the proportion surviving over time',
  dumbbell: 'the two ends of each row joined',
  lollipop: 'each value on a stalk',
  flow: 'how the groups moved between stages',
  superplot: 'every value, with each experiment in its own colour',
  ridgeline: 'the spread of each group',
  venn: 'what the sets share',
  upset: 'what the sets share',
  slope: 'each row from one column to the next',
  radar: 'each group around the axes',
};

const ERROR_WORDS: Partial<Record<string, string>> = {
  sd: 'Error bars are the standard deviation',
  sem: 'Error bars are the standard error of the mean',
  ci95: 'Error bars are the 95% confidence interval of the mean',
  range: 'Error bars run from the smallest value to the largest',
  none: '',
};

/** How many values each data set on the graph contributes, left out values aside. */
function counts(table: DataTable, graph: Graph): number[] {
  return graph.dataSetIds.map((id) => {
    const ds = table.dataSets.find((d) => d.id === id);
    if (!ds) return 0;
    let n = 0;
    ds.sub.forEach((col, s) => col.forEach((v, r) => {
      if (v !== null && v !== undefined && Number.isFinite(v) && !isExcluded(ds, s, r)) n++;
    }));
    return n;
  });
}

function pValueText(values: Record<string, unknown> | undefined): string | null {
  if (!values) return null;
  const p = values.p ?? values.pValue ?? values.P;
  if (typeof p !== 'number' || !Number.isFinite(p)) return null;
  return p < 0.0001 ? 'P < 0.0001' : `P = ${p < 0.001 ? p.toExponential(2) : p.toPrecision(3)}`;
}

/** One sentence about what an analysis of this table found. */
function analysisSentence(a: Analysis, values: Record<string, unknown> | undefined): string | null {
  const name = analysisName(a.type, { name: '' } as DataTable).replace(/ of $/, '') || a.name;
  const p = pValueText(values);
  const test = (values?.test as string | undefined) ?? name;
  if (!p) return `${test} was used.`;
  return `${test}: ${p}.`;
}

export interface CaptionParts {
  /** What the graph draws. */
  shows: string;
  /** How many values, and in how many groups. */
  n: string;
  /** What the error bars mean, where there are any. */
  error: string;
  /** What the analyses of this table found. */
  stats: string[];
}

export function captionParts(project: Project, results: ResultMap, graph: Graph, table: DataTable): CaptionParts {
  const titles = graph.dataSetIds.map((id) => table.dataSets.find((d) => d.id === id)?.title ?? '').filter(Boolean);
  const ns = counts(table, graph);
  const total = ns.reduce((a, b) => a + b, 0);
  const same = ns.length > 1 && ns.every((v) => v === ns[0]);
  const what = GRAPH_WORDS[graph.type] ?? 'the data';
  const yTitle = graph.y.title?.trim();
  const shows = `${graph.showTitle && graph.title.trim() ? graph.title.trim() : yTitle || 'The measurements'}${titles.length ? ` for ${titles.length === 1 ? titles[0] : `${titles.slice(0, -1).join(', ')} and ${titles[titles.length - 1]}`}` : ''}, drawn as ${what}.`;
  const n = ns.length === 0 || total === 0
    ? ''
    : same
      ? `n = ${ns[0]} in each of the ${ns.length} groups.`
      : ns.length === 1
        ? `n = ${ns[0]}.`
        : `n = ${ns.join(', ')} (${total} values in all).`;
  const error = graph.error && graph.error !== 'none' && ERROR_WORDS[graph.error] ? `${ERROR_WORDS[graph.error]}.` : '';
  const stats: string[] = [];
  for (const a of Object.values(project.analyses)) {
    if (a.tableId !== table.id) continue;
    const s = analysisSentence(a, results[a.id]?.result?.values);
    if (s) stats.push(s);
  }
  return { shows, n, error, stats };
}

/** The caption as one paragraph. */
export function captionFor(project: Project, results: ResultMap, graph: Graph, table: DataTable): string {
  const p = captionParts(project, results, graph, table);
  return [p.shows, p.n, p.error, ...p.stats].filter(Boolean).join(' ');
}

/** A caption for a whole figure page: one sentence for each panel, lettered as the page letters it. */
export function captionForLayout(project: Project, results: ResultMap, layout: Layout): string {
  const panels = layout.items.filter((i) => i.kind === 'graph' && i.graphId);
  const out: string[] = [];
  panels.forEach((item, i) => {
    const g = item.graphId ? project.graphs[item.graphId] : undefined;
    if (!g) return;
    const table = project.tables[g.tableId];
    if (!table) return;
    const letter = item.label ?? String.fromCharCode(65 + i);
    out.push(`(${letter}) ${captionFor(project, results, g, table)}`);
  });
  return out.join(' ');
}
