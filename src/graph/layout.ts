// Layout pages (0.13): several graphs, text and pictures on one printed page.
import type { Layout, LayoutItem, Project } from '../model/types';
import { graphTable } from '../model/table';
import { graphSvg } from './export';
import { withConstants } from './liveResults';

/** Page size in px at 96 per inch: US Letter. */
export const PAGE = { w: 816, h: 1056, margin: 48 };

export function pageSize(l: Layout): { w: number; h: number } {
  return l.orientation === 'landscape' ? { w: PAGE.h, h: PAGE.w } : { w: PAGE.w, h: PAGE.h };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** One graph placed in a box: its own SVG, scaled to fit the box without stretching. */
export function placedGraphSvg(p: Project, it: LayoutItem): string {
  const g = it.graphId ? p.graphs[it.graphId] : undefined;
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

function itemSvg(p: Project, l: Layout, it: LayoutItem): string {
  let out = '';
  if (it.kind === 'graph') {
    out += placedGraphSvg(p, it);
    if (it.border) out += `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="none" stroke="#222" stroke-width="1"/>`;
    if (it.label) out += `<text x="${it.x + 4}" y="${it.y + (l.labelSize ?? 18)}" font-family="Arial, Helvetica, sans-serif" font-size="${l.labelSize ?? 18}" font-weight="bold" fill="#000">${esc(it.label)}</text>`;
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
  const body = l.items.map((it) => itemSvg(p, l, it)).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect class="page-bg" x="0" y="0" width="${w}" height="${h}" fill="${l.background ?? '#ffffff'}"></rect>${body}</svg>`;
  return { svg, width: w, height: h };
}

/** Boxes for an rows x cols grid inside the page margins, with a gap between them. */
export function gridBoxes(l: Layout, rows: number, cols: number, gap = 24): { x: number; y: number; w: number; h: number }[] {
  const { w, h } = pageSize(l);
  const m = PAGE.margin;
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
