// Layout pages (0.13): several graphs, text and pictures on one printed page.
import type { Layout, LayoutItem, Project } from '../model/types';
import { graphTable } from '../model/table';
import { formatFor } from './defaults';
import { graphSvg } from './export';
import { withConstants } from './liveResults';

/** Page size in px at 96 per inch: US Letter. */
export const PAGE = { w: 816, h: 1056, margin: 48 };

const MM = 96 / 25.4;

/** Figure widths of one, one and a half and two journal columns, in mm, and a default height. */
export const PAPERS: Record<NonNullable<Layout['paper']>, { label: string; w?: number; h?: number }> = {
  letter: { label: 'US Letter page' },
  a4: { label: 'A4 page' },
  col1: { label: 'Figure, single column (85 mm)', w: 85, h: 85 },
  col15: { label: 'Figure, 1.5 columns (114 mm)', w: 114, h: 100 },
  col2: { label: 'Figure, double column (174 mm)', w: 174, h: 120 },
};

export function isFigure(l: Layout) {
  return !!l.paper && l.paper.startsWith('col');
}

export function pageSize(l: Layout): { w: number; h: number } {
  const paper = l.paper ?? 'letter';
  if (paper.startsWith('col')) {
    const d = PAPERS[paper];
    return { w: Math.round(d.w! * MM), h: Math.round((l.heightMm ?? d.h!) * MM) };
  }
  const base = paper === 'a4' ? { w: Math.round(210 * MM), h: Math.round(297 * MM) } : { w: PAGE.w, h: PAGE.h };
  return l.orientation === 'landscape' ? { w: base.h, h: base.w } : base;
}

/** Margin inside the page: small for a column-width figure, an inch-ish for a printed page. */
export function pageMargin(l: Layout) {
  return isFigure(l) ? 6 : PAGE.margin;
}

/** The text of panel letter i in the layout's style. */
export function panelLetter(l: Layout, i: number) {
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i % 26];
  switch (l.letterStyle ?? 'upper') {
    case 'lower':
      return L.toLowerCase();
    case 'paren':
      return `(${L.toLowerCase()})`;
    case 'upperParen':
      return `(${L})`;
    default:
      return L;
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** One graph placed in a box: its own SVG, scaled to fit the box without stretching. */
export function placedGraphSvg(p: Project, it: LayoutItem, hideLegend = false): string {
  const g0 = it.graphId ? p.graphs[it.graphId] : undefined;
  const g = g0 && hideLegend ? { ...g0, showLegend: false } : g0;
  const t = g ? graphTable(p.tables, g) : null;
  if (!g || !t) return '';
  const { svg, width, height } = graphSvg(g, t);
  const open = svg.indexOf('>');
  const head = svg
    .slice(0, open)
    .replace(/\swidth="[\d.]+"/, '')
    .replace(/\sheight="[\d.]+"/, '')
    .replace(/\sviewBox="[^"]*"/, '')
    .replace(/\s(x|y|preserveAspectRatio)="[^"]*"/g, '');
  return `${head} x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet"${svg.slice(open)}`;
}

/** Panel letters: 18 px on a page, about 9 pt on a column-width figure. */
export function labelSize(l: Layout) {
  return l.labelSize ?? (isFigure(l) ? 12 : 18);
}

function itemSvg(p: Project, l: Layout, it: LayoutItem): string {
  let out = '';
  if (it.kind === 'graph') {
    out += placedGraphSvg(p, it, !!l.sharedLegend);
    if (it.border) out += `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="none" stroke="#222" stroke-width="1"/>`;
    if (it.label) out += `<text x="${it.x + 4}" y="${it.y + labelSize(l)}" font-family="Arial, Helvetica, sans-serif" font-size="${labelSize(l)}" font-weight="bold" fill="#000">${esc(it.label)}</text>`;
  } else if (it.kind === 'text') {
    const size = it.fontSize ?? 14;
    const anchor = it.align ?? 'start';
    const x = anchor === 'middle' ? it.x + it.w / 2 : anchor === 'end' ? it.x + it.w : it.x;
    const lines = withConstants(it.text ?? '').split('\n');
    out += `<text font-family="Arial, Helvetica, sans-serif" font-size="${size}" text-anchor="${anchor}"${it.bold ? ' font-weight="bold"' : ''} fill="#000">`;
    lines.forEach((line, i) => (out += `<tspan x="${x}" y="${it.y + size + i * size * 1.25}">${esc(line) || ' '}</tspan>`));
    out += '</text>';
  } else if (it.kind === 'image' && it.src) {
    out += `<image href="${esc(it.src)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" preserveAspectRatio="xMidYMid meet"/>`;
  }
  return out;
}

/** The whole page as one SVG, for export and printing. */
export function layoutSvg(p: Project, l: Layout): { svg: string; width: number; height: number } {
  const { w, h } = pageSize(l);
  const body = l.items.map((it) => itemSvg(p, l, it)).join('') + sharedLegendSvg(p, l).svg;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect class="page-bg" x="0" y="0" width="${w}" height="${h}" fill="${l.background ?? '#ffffff'}"></rect>${body}</svg>`;
  return { svg, width: w, height: h };
}

/** Boxes for an rows x cols grid inside the page margins, with a gap between them. */
export function gridBoxes(l: Layout, rows: number, cols: number, gap = 24): { x: number; y: number; w: number; h: number }[] {
  const { w, h } = pageSize(l);
  const m = pageMargin(l);
  if (isFigure(l)) gap = Math.min(gap, 8);
  const bw = (w - 2 * m - gap * (cols - 1)) / cols;
  const bh = (h - 2 * m - gap * (rows - 1)) / rows;
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: Math.round(m + c * (bw + gap)), y: Math.round(m + r * (bh + gap)), w: Math.round(bw), h: Math.round(bh) });
  return out;
}

export const GRID_CHOICES: { id: string; rows: number; cols: number; label: string }[] = [
  { id: '1x1', rows: 1, cols: 1, label: 'One graph' },
  { id: '1x2', rows: 1, cols: 2, label: 'Two side by side' },
  { id: '2x1', rows: 2, cols: 1, label: 'Two, one above the other' },
  { id: '2x2', rows: 2, cols: 2, label: 'Four (2 × 2)' },
  { id: '3x2', rows: 3, cols: 2, label: 'Six (3 rows × 2)' },
  { id: '2x3', rows: 2, cols: 3, label: 'Six (2 rows × 3)' },
  { id: '3x3', rows: 3, cols: 3, label: 'Nine (3 × 3)' },
];

// ---------- one legend for the whole page (0.29) ----------

export type SharedEntry = { title: string; color: string; hollow: boolean; line: boolean };

/** Every data set drawn on the page, once each: the first graph that shows a name sets its colour. */
export function sharedEntries(p: Project, l: Layout): SharedEntry[] {
  const seen = new Map<string, SharedEntry>();
  for (const it of l.items) {
    if (it.kind !== 'graph' || !it.graphId) continue;
    const g = p.graphs[it.graphId];
    const t = g ? graphTable(p.tables, g) : null;
    if (!g || !t) continue;
    g.dataSetIds.forEach((id, i) => {
      const f = g.formats[id] ?? formatFor(i, g.colorScheme);
      if (f.legend === false) return;
      const title = (f.legendText || t.dataSets.find((d) => d.id === id)?.title || '').trim();
      if (!title || seen.has(title)) return;
      seen.set(title, { title, color: f.color, hollow: f.symbolFill === 'hollow', line: f.showLine ?? false });
    });
  }
  return [...seen.values()];
}

/** Font size of the shared legend: small enough for a column-width figure. */
export function sharedLegendSize(l: Layout) {
  return l.legendSize ?? (isFigure(l) ? 9 : 13);
}

/** The shared legend as SVG, laid out in rows across the page width. Empty when it is off or has nothing to say. */
export function sharedLegendSvg(p: Project, l: Layout): { svg: string; height: number } {
  if (!l.sharedLegend) return { svg: '', height: 0 };
  const entries = sharedEntries(p, l);
  if (!entries.length) return { svg: '', height: 0 };
  const { w, h } = pageSize(l);
  const m = pageMargin(l);
  const size = sharedLegendSize(l);
  const gap = size * 1.4;
  const widths = entries.map((e) => size * 1.6 + e.title.length * size * 0.56 + gap);
  const rows: { items: SharedEntry[]; width: number }[] = [];
  entries.forEach((e, i) => {
    const row = rows[rows.length - 1];
    if (row && row.width + widths[i] <= w - 2 * m) {
      row.items.push(e);
      row.width += widths[i];
    } else rows.push({ items: [e], width: widths[i] });
  });
  const lineH = size * 1.7;
  const height = Math.round(rows.length * lineH + size * 0.6);
  const top = h - m - height + size;
  let out = `<g class="shared-legend">`;
  rows.forEach((row, r) => {
    let x = (w - row.width + gap) / 2;
    const y = top + r * lineH;
    row.items.forEach((e) => {
      out += `<rect x="${x.toFixed(1)}" y="${(y - size * 0.8).toFixed(1)}" width="${(size * 0.9).toFixed(1)}" height="${(size * 0.9).toFixed(1)}" fill="${e.hollow ? '#ffffff' : e.color}" stroke="${e.color}" stroke-width="1"/>`;
      out += `<text x="${(x + size * 1.3).toFixed(1)}" y="${y.toFixed(1)}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" fill="#000">${esc(e.title)}</text>`;
      x += size * 1.6 + e.title.length * size * 0.56 + gap;
    });
  });
  out += '</g>';
  return { svg: out, height };
}
