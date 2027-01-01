// Match axes (0.23): give every graph on a layout page the same Y range (and the same X range
// for XY graphs), so panels can be compared by eye.
import { scaleLinear } from 'd3-scale';
import type { DataTable, Graph, Project } from '../model/types';
import { graphTable } from '../model/table';

/** Graphs with their own kind of axes (or none), left alone. */
const SPECIAL = new Set<Graph['type']>(['bubble', 'scatterMatrix', 'panels', 'heatmap', 'forest', 'superplot', 'venn', 'upset', 'ridgeline', 'radar', 'flow', 'pie', 'donut', 'partsBar']);
const BAR_TYPES = new Set<Graph['type']>(['bar', 'scatterBar', 'groupedBar', 'stackedBar', 'separatedBar', 'waterfall']);

/** The values a graph shows on its Y axis (and X axis for XY tables), from its table. */
export function graphExtent(g: Graph, t: DataTable): { y: number[]; x: number[] } {
  const y: number[] = [];
  const x: number[] = [];
  const ids = new Set(g.dataSetIds);
  for (const ds of t.dataSets) {
    if (!ids.has(ds.id) || ds.text?.some((x) => x)) continue;
    for (const col of ds.sub) for (const v of col) if (v !== null && v !== undefined && Number.isFinite(v)) y.push(v);
  }
  if (t.kind === 'xy' && t.x) for (const v of t.x) if (v !== null && v !== undefined && Number.isFinite(v)) x.push(v);
  if (BAR_TYPES.has(g.type)) y.push(0);
  return { y, x };
}

function niceRange(vals: number[], log: boolean): [number, number] | null {
  const v = log ? vals.filter((a) => a > 0) : vals;
  if (!v.length) return null;
  let lo = Math.min(...v);
  let hi = Math.max(...v);
  if (log) return [10 ** Math.floor(Math.log10(lo)), 10 ** Math.ceil(Math.log10(hi))];
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const pad = (hi - lo) * 0.05;
  const d = scaleLinear()
    .domain([lo < 0 || lo - pad >= 0 ? lo - pad : 0, hi + pad])
    .nice(6)
    .domain();
  return [d[0], d[1]];
}

/** Set one shared range on the graphs given. Returns how many graphs changed. Works on an immer draft. */
export function matchAxes(p: Project, graphIds: string[]): number {
  const gs = graphIds.map((id) => p.graphs[id]).filter((g): g is Graph => !!g);
  const ys: number[] = [];
  const xs: number[] = [];
  const pairs: [Graph, DataTable][] = [];
  for (const g of gs) {
    const t = graphTable(p.tables, g);
    if (!t || t.kind === 'parts' || t.kind === 'survival' || SPECIAL.has(g.type)) continue;
    const e = graphExtent(g, t);
    ys.push(...e.y);
    xs.push(...e.x);
    pairs.push([g, t]);
  }
  if (pairs.length < 2) return 0;
  const yLog = pairs.every(([g]) => g.y.scale !== 'linear');
  const xLog = pairs.every(([g]) => g.x.scale !== 'linear');
  const yr = niceRange(ys, yLog);
  const xr = niceRange(xs, xLog);
  for (const [g, t] of pairs) {
    if (yr) {
      g.y.min = yr[0];
      g.y.max = yr[1];
      g.y.tick = null;
    }
    if (xr && t.kind === 'xy') {
      g.x.min = xr[0];
      g.x.max = xr[1];
      g.x.tick = null;
    }
  }
  return pairs.length;
}
