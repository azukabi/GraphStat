// 0.27: one page that looks over the whole project before it goes out — the data, the analyses,
// the graphs and the figure pages — and says what still needs attention.
import type { Analysis, DataTable, Graph, Layout, Project } from './types';
import { analysisChecklist } from './report';
import { checkTable } from './projectTools';
import { checkFigure } from '../graph/figureCheck';
import { columnValues, isExcluded } from './table';
import { contrast, readable } from './a11y';
import { ruleSummary } from './rules';

export interface ProjectIssue {
  level: 'warn' | 'info' | 'ok';
  /** Which part of the project: shown as the group heading. */
  area: 'Data' | 'Analyses' | 'Graphs' | 'Figure pages' | 'Project';
  sheet?: string;
  sheetId?: string;
  text: string;
}

const TINY_FONT = 7;

function valuesOf(t: DataTable) {
  return t.dataSets.flatMap((d) => (t.kind === 'grouped' || t.kind === 'nested' ? d.sub.flatMap((col, k) => col.filter((v, r) => typeof v === 'number' && !isExcluded(d, k, r)) as number[]) : columnValues(d)));
}

function dataIssues(p: Project, out: ProjectIssue[]) {
  const tables = Object.values(p.tables);
  for (const t of tables) {
    for (const c of checkTable(t)) if (c.level !== 'ok') out.push({ level: c.level, area: 'Data', sheet: t.name, sheetId: t.id, text: c.text });
    if (!valuesOf(t).length) out.push({ level: 'warn', area: 'Data', sheet: t.name, sheetId: t.id, text: 'This table holds no values.' });
    for (const line of ruleSummary(t)) out.push({ level: 'warn', area: 'Data', sheet: t.name, sheetId: t.id, text: line });
    const excluded = t.dataSets.reduce((n, d) => n + d.excluded.length, 0);
    if (excluded) out.push({ level: 'info', area: 'Data', sheet: t.name, sheetId: t.id, text: `${excluded} value${excluded === 1 ? ' is' : 's are'} excluded. Say so in the paper, with the reason.` });
    const untitled = t.dataSets.filter((d) => !d.title.trim() || /^(Data|Group|Column)\s*[A-Z0-9]*$/i.test(d.title.trim()));
    if (untitled.length && valuesOf(t).length) out.push({ level: 'warn', area: 'Data', sheet: t.name, sheetId: t.id, text: `${untitled.length} column${untitled.length === 1 ? ' still has' : 's still have'} a default title (${untitled.slice(0, 4).map((d) => d.title || '(blank)').join(', ')}).` });
  }
  if (!tables.length) out.push({ level: 'warn', area: 'Data', text: 'The project has no data table.' });
}

function analysisIssues(p: Project, results: Record<string, { status?: string } | undefined>, out: ProjectIssue[]) {
  const list = Object.values(p.analyses);
  for (const a of list) {
    const table = p.tables[a.tableId];
    const st = results[a.id]?.status;
    if (st === 'error') out.push({ level: 'warn', area: 'Analyses', sheet: a.name, sheetId: a.id, text: 'This analysis could not run. Open it to see why.' });
    for (const c of analysisChecklist(a as Analysis, table)) if (c.level === 'warn') out.push({ level: 'warn', area: 'Analyses', sheet: a.name, sheetId: a.id, text: c.text });
  }
  const used = new Set(list.map((a) => a.tableId));
  for (const t of Object.values(p.tables)) if (!used.has(t.id) && valuesOf(t).length) out.push({ level: 'info', area: 'Analyses', sheet: t.name, sheetId: t.id, text: 'This table has not been analysed.' });
}

function graphIssues(p: Project, out: ProjectIssue[]) {
  for (const g of Object.values(p.graphs) as Graph[]) {
    const small = [g.x.fontSize, g.y.fontSize, g.x.titleSize, g.y.titleSize].filter((v) => typeof v === 'number' && v < TINY_FONT);
    if (small.length) out.push({ level: 'warn', area: 'Graphs', sheet: g.name, sheetId: g.id, text: `Type as small as ${Math.min(...small)} pt. Under ${TINY_FONT} pt is hard to read once the figure is shrunk to a column.` });
    if (!g.y.title?.trim()) out.push({ level: 'warn', area: 'Graphs', sheet: g.name, sheetId: g.id, text: 'The Y axis has no title, so the reader cannot tell what was measured or in what units.' });
    if (!g.x.title?.trim() && (p.tables[g.tableId]?.kind === 'xy' || p.tables[g.tableId]?.kind === 'survival')) out.push({ level: 'warn', area: 'Graphs', sheet: g.name, sheetId: g.id, text: 'The X axis has no title.' });
    if (!g.title?.trim() && g.showTitle !== false) out.push({ level: 'info', area: 'Graphs', sheet: g.name, sheetId: g.id, text: 'The graph has no title.' });
    const sets = g.dataSetIds.length;
    if (sets > 1 && g.showLegend === false) out.push({ level: 'info', area: 'Graphs', sheet: g.name, sheetId: g.id, text: `The legend is off, and ${sets} data sets are drawn. Make sure they are named somewhere.` });
    if (!sets) out.push({ level: 'warn', area: 'Graphs', sheet: g.name, sheetId: g.id, text: 'No data set is plotted on this graph.' });
    // 0.31: can the words on the graph be read, by someone with poor sight or on a projector?
    const page = g.plotBg ?? g.pageBg ?? '#ffffff';
    const ink = g.textColor ?? '#000000';
    const ratio = contrast(ink, page);
    if (ratio !== null && !readable(ink, page, Math.min(g.x.fontSize ?? 12, g.y.fontSize ?? 12)))
      out.push({ level: 'warn', area: 'Graphs', sheet: g.name, sheetId: g.id, text: `The axis numbers are only ${ratio.toFixed(1)} to 1 against the page behind them; 4.5 to 1 is the usual floor for small type. Darken the text or lighten the panel.` });
  }
}

function layoutIssues(p: Project, out: ProjectIssue[]) {
  for (const l of Object.values(p.layouts ?? {}) as Layout[]) {
    for (const issue of checkFigure(l, p.graphs))
      out.push({ level: 'warn', area: 'Figure pages', sheet: l.name, sheetId: l.id, text: `${issue.what}: most graphs use ${issue.common}, but ${issue.odd.map((o) => `${o.graph} uses ${o.value}`).join('; ')}.` });
    if (!l.items?.length) out.push({ level: 'info', area: 'Figure pages', sheet: l.name, sheetId: l.id, text: 'This page is empty.' });
  }
}

function projectIssues(p: Project, out: ProjectIssue[]) {
  if (!p.title?.trim() || p.title.trim() === 'Untitled') out.push({ level: 'info', area: 'Project', text: 'The project has not been saved under a name of its own.' });
  const names = new Map<string, number>();
  for (const id of p.order) {
    const n = (p.tables[id]?.name ?? p.analyses[id]?.name ?? p.graphs[id]?.name ?? p.layouts?.[id]?.name ?? p.infos?.[id]?.name ?? p.scripts?.[id]?.name ?? '').trim();
    if (n) names.set(n, (names.get(n) ?? 0) + 1);
  }
  const twice = [...names.entries()].filter(([, k]) => k > 1).map(([n]) => n);
  if (twice.length) out.push({ level: 'info', area: 'Project', text: `More than one sheet is called ${twice.slice(0, 4).join(', ')}. Different names make a figure caption easier to write.` });
}

/** Everything worth looking at before the project leaves your computer. */
export function checkProject(p: Project, results: Record<string, { status?: string } | undefined> = {}): ProjectIssue[] {
  const out: ProjectIssue[] = [];
  dataIssues(p, out);
  analysisIssues(p, results, out);
  graphIssues(p, out);
  layoutIssues(p, out);
  projectIssues(p, out);
  return out;
}

export function checkSummary(issues: ProjectIssue[]) {
  const warn = issues.filter((i) => i.level === 'warn').length;
  const info = issues.filter((i) => i.level === 'info').length;
  return { warn, info, clean: warn === 0 };
}

/** The same list as plain text, for pasting into a lab book or an email. */
export function checkText(p: Project, issues: ProjectIssue[]): string {
  const lines = [`Project check: ${p.title || 'Untitled'}`, ''];
  const areas: ProjectIssue['area'][] = ['Data', 'Analyses', 'Graphs', 'Figure pages', 'Project'];
  for (const area of areas) {
    const mine = issues.filter((i) => i.area === area);
    if (!mine.length) continue;
    lines.push(`${area}`);
    for (const i of mine) lines.push(`  ${i.level === 'warn' ? '!' : '-'} ${i.sheet ? `${i.sheet}: ` : ''}${i.text}`);
    lines.push('');
  }
  const { warn, info } = checkSummary(issues);
  lines.push(`${warn} to look at, ${info} worth knowing.`);
  return lines.join('\n');
}
