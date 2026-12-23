// Figure checks (0.25): panel letters that follow the panels, and a check that every graph on a
// figure page uses the same font, text sizes and colours.
import type { Graph, Layout } from '../model/types';
import { panelLetter } from './layout';

/** Graph boxes in reading order: rows from the top (boxes within 20 px count as one row), then left to right. */
export function readingOrder<T extends { x: number; y: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => (Math.abs(a.y - b.y) > 20 ? a.y - b.y : a.x - b.x));
}

/** Relabels the graphs of layouts with automatic letters. Writes only labels that change. */
export function syncPanelLetters(layouts: Record<string, Layout>) {
  for (const l of Object.values(layouts)) {
    if (!l.autoLetters) continue;
    readingOrder(l.items.filter((x) => x.kind === 'graph')).forEach((x, i) => {
      const want = panelLetter(l, i);
      if (x.label !== want) x.label = want;
    });
  }
}

export interface FigureIssue {
  what: string;
  /** The value most graphs use, and the graphs that differ from it. */
  common: string;
  odd: { graph: string; value: string }[];
}

const FIELDS: { what: string; get: (g: Graph) => string | number | undefined }[] = [
  { what: 'Font', get: (g) => g.font },
  { what: 'Title size', get: (g) => (g.showTitle === false ? undefined : g.titleSize) },
  { what: 'Axis number size', get: (g) => g.y?.fontSize },
  { what: 'Axis title size', get: (g) => g.y?.titleSize },
  { what: 'Colour scheme', get: (g) => g.colorScheme },
  { what: 'Frame', get: (g) => g.frame },
];

/** Differences between the graphs of a figure, field by field. */
export function checkFigure(layout: Layout, graphs: Record<string, Graph>): FigureIssue[] {
  const gs = layout.items.filter((x) => x.kind === 'graph' && x.graphId && graphs[x.graphId]).map((x) => graphs[x.graphId!]);
  if (gs.length < 2) return [];
  const out: FigureIssue[] = [];
  for (const f of FIELDS) {
    const vals = gs.map((g) => f.get(g)).map((v) => (v === undefined ? undefined : String(v)));
    const counts = new Map<string, number>();
    vals.forEach((v) => v !== undefined && counts.set(v, (counts.get(v) ?? 0) + 1));
    if (counts.size < 2) continue;
    const common = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    out.push({ what: f.what, common, odd: gs.map((g, i) => ({ graph: g.name, value: vals[i] ?? '' })).filter((_, i) => vals[i] !== undefined && vals[i] !== common) });
  }
  return out;
}

/** Gives every graph of the figure the most common font, sizes and colour scheme. */
export function makeConsistent(layout: Layout, graphs: Record<string, Graph>) {
  const issues = checkFigure(layout, graphs);
  const ids = layout.items.filter((x) => x.kind === 'graph' && x.graphId && graphs[x.graphId]).map((x) => x.graphId!);
  for (const is of issues) {
    for (const id of ids) {
      const g = graphs[id];
      if (is.what === 'Font') g.font = is.common;
      if (is.what === 'Title size' && g.showTitle !== false) g.titleSize = Number(is.common);
      if (is.what === 'Axis number size') for (const a of [g.x, g.y, g.y2]) if (a) a.fontSize = Number(is.common);
      if (is.what === 'Axis title size') for (const a of [g.x, g.y, g.y2]) if (a) a.titleSize = Number(is.common);
      if (is.what === 'Colour scheme') g.colorScheme = is.common;
      if (is.what === 'Frame') g.frame = is.common as Graph['frame'];
    }
  }
  return issues.length;
}
