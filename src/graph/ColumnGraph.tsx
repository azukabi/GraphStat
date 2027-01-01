import type { ReactNode } from 'react';
import type { DataSetFormat, DataTable, Graph, SymbolShape } from '../model/types';
import { columnValues, isExcluded, summaryValues } from '../model/table';
import { fromSummary, kde, summarize, type ColumnSummary } from '../stats/describe';
import { formatFor } from './defaults';
import { HorizontalLayout, uprightText } from './horizontal';
import { AxisHandle, Frame, Grid, YAxis, dashArray, frameStyle, makeScale, tickFormatter, tickLen, titleFont, xLabelBand, yAxisMargin } from './axes';
import { ErrorBar, GraphTitle, Legend, PageBg, PatternDefs, barFill, centerOf, errorRange, legendHeight, legendWidth, pointFormat, symbolPaint, symbolPathFor, whiskerRange, type LegendItem } from './parts';

export { centerOf, errorRange } from './parts';

export interface GraphEvents {
  onDataSet?: (id: string, double: boolean) => void;
  onAxis?: (axis: 'x' | 'y' | 'y2' | 'title') => void;
  /** Right-click on a data set. */
  onContext?: (id: string, x: number, y: number, row?: number) => void;
  selected?: string | null;
}

/** A significance bracket between two data sets, already labelled. */
export interface Bracket {
  a: string;
  b: string;
  label: string;
  /** Grouped graphs (0.15): the row (by its label) of each end. */
  rowA?: string;
  rowB?: string;
}

interface Col {
  id: string;
  title: string;
  s: ColumnSummary;
  f: DataSetFormat;
  raw: boolean;
  /** Values by row, for before-after lines. */
  byRow: (number | null)[];
  /** Nested tables: the subject (subcolumn) of each entry of byRow. */
  subj?: number[];
  subjects?: number;
}

export function symbolPath(shape: SymbolShape, x: number, y: number, size: number): string {
  return symbolPathFor(shape, x, y, size);
}

/** Spread points sideways so they do not overlap (a simple beeswarm). */
function swarm(ys: number[], size: number, maxHalf: number): number[] {
  const placed: { x: number; y: number }[] = [];
  const d = size * 1.05;
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  const xs = new Array<number>(ys.length).fill(0);
  for (const { y, i } of order) {
    let best = 0;
    for (let k = 0; k < 200; k++) {
      const cand = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (d / 2);
      if (placed.every((p) => Math.abs(p.y - y) >= d || Math.abs(p.x - cand) >= d)) {
        best = cand;
        break;
      }
    }
    xs[i] = best;
    placed.push({ x: best, y });
  }
  const widest = Math.max(1e-9, ...xs.map(Math.abs));
  const squeeze = widest > maxHalf ? maxHalf / widest : 1;
  return xs.map((x) => x * squeeze);
}

/** Classic layout: points in horizontal rows by bins of the symbol height, centred. */
function classicRows(ys: number[], size: number, maxHalf: number): number[] {
  const bins = new Map<number, number[]>();
  ys.forEach((y, i) => {
    const b = Math.round(y / size);
    bins.set(b, [...(bins.get(b) ?? []), i]);
  });
  const xs = new Array<number>(ys.length).fill(0);
  for (const idx of bins.values()) {
    const step = Math.min(size * 1.05, (2 * maxHalf) / Math.max(1, idx.length - 1));
    idx.forEach((i, k) => (xs[i] = (k - (idx.length - 1) / 2) * step));
  }
  return xs;
}

/** Stacked dot plot (0.18): values binned to the symbol height, each bin a centred row of touching dots. */
function stackedRows(ys: number[], size: number, maxHalf: number): number[] {
  const bins = new Map<number, number[]>();
  ys.forEach((y, i) => {
    const b = Math.round(y / size);
    bins.set(b, [...(bins.get(b) ?? []), i]);
  });
  const widest = Math.max(1, ...[...bins.values()].map((v) => v.length));
  const step = Math.min(size, (2 * maxHalf) / widest);
  const xs = new Array<number>(ys.length).fill(0);
  for (const idx of bins.values()) idx.forEach((i, k) => (xs[i] = (k - (idx.length - 1) / 2) * step));
  return xs;
}

export function textWidth(s: string, size: number): number {
  return s.length * size * 0.56;
}

export function buildColumns(graph: Graph, table: DataTable): Col[] {
  const raw = table.yFormat === 'raw';
  return graph.dataSetIds
    .map((id, i): Col | null => {
      const ds = table.dataSets.find((d) => d.id === id);
      if (!ds) return null;
      let s: ColumnSummary;
      if (raw) s = summarize(columnValues(ds));
      else {
        const sv = summaryValues(table, ds);
        s = sv ? fromSummary(sv.mean, sv.sd ?? NaN, sv.n ?? 1, sv.sem, sv.fixed) : summarize([]);
      }
      const f = graph.formats[id] ?? formatFor(i, graph.colorScheme);
      if (table.kind === 'nested' && raw) {
        // Every subcolumn is one subject; flatten them, remembering which subject each value came from.
        const byRow: (number | null)[] = [];
        const subj: number[] = [];
        const means: number[] = [];
        ds.sub.forEach((col, k) => {
          const vals: number[] = [];
          col.forEach((v, r) => {
            const ok = v !== null && v !== undefined && Number.isFinite(v) && !isExcluded(ds, k, r);
            if (graph.type === 'nestedMeans') return ok && vals.push(v as number);
            byRow.push(ok ? (v as number) : null);
            subj.push(k);
            if (ok) vals.push(v as number);
          });
          if (graph.type === 'nestedMeans' && vals.length) {
            means.push(vals.reduce((a, b) => a + b, 0) / vals.length);
            byRow.push(means[means.length - 1]);
            subj.push(k);
          }
        });
        if (graph.type === 'nestedMeans') s = summarize(means);
        return { id, title: ds.title, s, f, raw, byRow, subj, subjects: ds.sub.length };
      }
      const col = ds.sub[0] ?? [];
      const byRow = col.map((v, r) => (v !== null && v !== undefined && Number.isFinite(v) && !isExcluded(ds, 0, r) ? v : null));
      return { id, title: ds.title, s, f, raw, byRow };
    })
    .filter((c): c is Col => !!c);
}

/** The graph type actually drawn: summary data can only show bars, points or lines at the mean. */
export function effectiveColumnType(g: Graph, raw: boolean): Graph['type'] {
  if (raw) return g.type;
  return g.type === 'meanPoints' || g.type === 'meanLine' || g.type === 'bar' ? g.type : g.type === 'scatter' ? 'meanPoints' : 'bar';
}

/** Above this many points in a column, points are drawn as one shape with a simple jitter. */
const BIG_POINTS = 2000;
const SUBJECT_SHAPES: SymbolShape[] = ['circle', 'square', 'triangle', 'diamond', 'triangleDown', 'cross', 'plus'];
const POINT_TYPES = new Set<Graph['type']>(['scatter', 'scatterBar', 'aligned', 'beforeAfter', 'nestedScatter', 'nestedMeans', 'raincloud', 'stackedDots']);
const ERROR_TYPES = new Set<Graph['type']>(['scatter', 'scatterBar', 'aligned', 'bar', 'meanPoints', 'meanLine', 'nestedScatter', 'nestedMeans', 'stackedDots']);

export function ColumnGraph({ graph, table, events, brackets = [] }: { graph: Graph; table: DataTable; events?: GraphEvents; brackets?: Bracket[] }) {
  const cols = buildColumns(graph, table);
  const g = graph;
  const raw = cols.length > 0 && cols[0].raw;
  const type = effectiveColumnType(g, raw || cols.length === 0);
  // Box plots, violins and floating bars show the points only when "Show symbols" is ticked.
  const overlay = type === 'box' || type === 'violin' || type === 'floating';
  const points = raw && (POINT_TYPES.has(type) || (type === 'box' && g.whiskers === 'minmaxAll') || (overlay && cols.some((c) => c.f.showSymbols)));
  const barsDefault = type === 'bar' || type === 'scatterBar';
  const showBarOf = (f: DataSetFormat) => f.showBars ?? barsDefault;
  const showErrOf = (f: DataSetFormat) => (f.showErrorBars ?? true) && ERROR_TYPES.has(type);
  const showLineOf = (f: DataSetFormat) => f.showLine ?? type === 'meanLine';
  const anyBars = cols.some((c) => showBarOf(c.f));

  // ----- y range -----
  const ext: number[] = [];
  for (const c of cols) {
    const s = c.s;
    if (!s.n) continue;
    if (c.raw && (points || type === 'box' || type === 'violin' || type === 'floating' || type === 'raincloud')) ext.push(s.min, s.max);
    if (g.center !== 'none') ext.push(centerOf(g, s));
    const er = errorRange(g, s);
    if (er && showErrOf(c.f)) ext.push(er[0], er[1]);
  }
  const baseVal = g.baseline === 'value' && g.baselineAt !== undefined ? g.baselineAt : 0;
  if (anyBars) ext.push(baseVal);
  const H = g.plotHeight;
  const Y = makeScale(g.y, ext, [H, 0], anyBars || type === 'meanPoints', anyBars);
  const y = (v: number) => Y.s(v) as number;
  const fmtY = tickFormatter(g.y, Y.ticks, Y.log);
  const [d0, d1] = Y.s.domain() as [number, number];

  // ----- layout -----
  const xfs = g.x.fontSize;
  const ml = yAxisMargin(g.y, Y.ticks.map(fmtY), g);
  const cw = g.columnWidth;
  const W = Math.max(cols.length, 1) * cw;
  const fsx = frameStyle(g);
  const nBand = g.showN && g.x.numbering !== 'none' ? xfs * 1.5 : 0;
  const xBand = xLabelBand(g.x, cols.map((c) => c.title)) + nBand;

  // ----- significance brackets, stacked above the data -----
  const st = g.stars;
  const starFs = st?.fontSize ?? 14;
  const dist = st?.distance ?? 8;
  const colTop = cols.map((c) => {
    const s = c.s;
    if (!s.n) return H;
    const vals = g.center !== 'none' ? [centerOf(g, s)] : [];
    if (c.raw && (points || type === 'box' || type === 'violin' || type === 'floating' || type === 'raincloud')) vals.push(s.max);
    const er = errorRange(g, s);
    if (er && showErrOf(c.f)) vals.push(er[1]);
    const px = Math.min(...vals.filter((v) => !Y.log || v > 0).map((v) => y(v)));
    return Number.isFinite(px) ? Math.max(0, Math.min(H, px)) : H;
  });
  const placed: { x1: number; x2: number; yy: number; label: string; key: string; dx: number; dy: number }[] = [];
  const movedAll = st?.moved ?? {};
  const indexOf = new Map(cols.map((c, i) => [c.id, i]));
  const sorted = brackets
    .map((b) => ({ ...b, i: indexOf.get(b.a), j: indexOf.get(b.b) }))
    .filter((b): b is Bracket & { i: number; j: number } => b.i !== undefined && b.j !== undefined && b.i !== b.j)
    .map((b) => ({ ...b, lo: Math.min(b.i, b.j), hi: Math.max(b.i, b.j) }))
    .sort((p, q) => p.hi - p.lo - (q.hi - q.lo) || p.lo - q.lo);
  const annH = g.annotations && g.annotations.show !== 'none' ? g.annotations.fontSize + 6 : 0;
  const tops = colTop.map((t) => t - annH);
  const levelH = starFs + 8;
  for (const b of sorted) {
    let level = Infinity;
    for (let k = b.lo; k <= b.hi; k++) level = Math.min(level, tops[k]);
    const yy = level - dist - 4;
    const key = `${b.a}|${b.b}`;
    const mv = movedAll[key] ?? { dx: 0, dy: 0 };
    placed.push({ x1: b.lo * cw + cw / 2, x2: b.hi * cw + cw / 2, yy, label: b.label, key, dx: mv.dx, dy: mv.dy });
    for (let k = b.lo; k <= b.hi; k++) tops[k] = yy - levelH + 4;
  }
  // ----- group letters (0.26): a, b, ab above each column, from brackets that start and end on one data set -----
  const letterOf = new Map(brackets.filter((b) => b.a === b.b).map((b) => [b.a, b.label]));
  const letterMarks = cols.map((c, k) => (letterOf.get(c.id) ? { x: k * cw + cw / 2, yy: colTop[k] - annH - dist, label: letterOf.get(c.id)! } : null)).filter((m): m is { x: number; yy: number; label: string } => m !== null);
  // ----- annotations above bars -----
  const ann = g.annotations && g.annotations.show !== 'none' ? g.annotations : null;
  const annTop = ann ? Math.min(...colTop) - ann.fontSize - 6 : 0;
  const highest = Math.min(placed.length ? Math.min(...placed.map((p) => p.yy - starFs - 2)) : 0, letterMarks.length ? Math.min(...letterMarks.map((m) => m.yy - starFs)) : 0, annTop);
  const extraTop = Math.max(0, -highest);

  const legendItems: LegendItem[] = g.showLegend ? cols.filter((c) => c.f.legend !== false).map((c) => ({ id: c.id, title: c.title, f: c.f, symbol: points || type === 'meanPoints' || type === 'meanLine', line: showLineOf(c.f), bar: showBarOf(c.f) || type === 'box' || type === 'violin' || type === 'floating' })) : [];
  const legendW = legendWidth(legendItems, g);

  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 : 16) + extraTop;
  const mb = fsx.offset + xBand + (g.x.title ? g.x.titleSize * 1.8 : 0) + 8;
  const mr = 20 + legendW;
  const width = Math.round(ml + W + mr);
  const legendH = legendHeight(legendItems, g, W);
  const height = Math.round(mt + H + mb + legendH);
  const baseY = Y.log ? H : y(Math.max(d0, Math.min(baseVal, d1)));

  const horiz = g.direction === 'horizontal';
  const ev = events;
  const sel = ev?.selected;
  const clickDs = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    ev?.onDataSet?.(id, e.detail >= 2);
  };
  const ctxDs = (id: string) => (e: React.MouseEvent) => {
    if (!ev?.onContext) return;
    e.preventDefault();
    e.stopPropagation();
    ev.onContext(id, e.clientX, e.clientY);
  };
  const ctxPt = (id: string, row: number) => (e: React.MouseEvent) => {
    if (!ev?.onContext) return;
    e.preventDefault();
    e.stopPropagation();
    ev.onContext(id, e.clientX, e.clientY, row);
  };

  const marks: ReactNode[] = [];
  const centers: { x: number; y: number }[] = [];
  const pointXs: Map<string, number[]> = new Map();
  cols.forEach((c, i) => {
    const cx = i * cw + cw / 2;
    const s = c.s;
    const f = c.f;
    const parts: ReactNode[] = [];
    if (!s.n) return;
    const center = centerOf(g, s);
    const yc = y(center);
    centers.push({ x: cx, y: yc });
    const er = errorRange(g, s);
    const barW0 = cw * ((g.barWidthPct ?? 62) / 100);
    // Points beside bars (0.17): the bar and its error bar move left, the points sit to its right.
    const beside = !!g.pointsBeside && !!points && showBarOf(f) && g.center !== 'none';
    const barW = beside ? barW0 * 0.5 : barW0;
    const bx = beside ? cx - barW0 * 0.27 : cx;
    const ptx = beside ? cx + barW0 * 0.27 : cx;
    const fill = barFill(g, c.id, f);

    if (showBarOf(f) && g.center !== 'none') {
      parts.push(<rect key="bar" x={bx - barW / 2} y={Math.min(yc, baseY)} width={barW} height={Math.abs(baseY - yc)} {...fill} stroke={f.barBorder} strokeWidth={f.barBorderWidth} />);
    }
    if (type === 'floating' && c.raw) {
      parts.push(
        <rect key="float" x={cx - barW / 2} y={y(s.max)} width={barW} height={y(s.min) - y(s.max)} {...fill} stroke={f.barBorder} strokeWidth={f.barBorderWidth} />,
        g.center !== 'none' && <line key="fc" x1={cx - barW / 2} x2={cx + barW / 2} y1={yc} y2={yc} stroke={f.barBorder} strokeWidth={f.lineWidth} />,
      );
    }
    if (type === 'box' && c.raw) {
      const [wl, wh] = whiskerRange(g, s);
      const bw = barW * 0.8;
      const yq1 = y(s.q1);
      const yq3 = y(s.q3);
      parts.push(
        <line key="wl" x1={cx} x2={cx} y1={y(wl)} y2={yq1} stroke={f.errorColor} strokeWidth={f.errorWidth} />,
        <line key="wh" x1={cx} x2={cx} y1={yq3} y2={y(wh)} stroke={f.errorColor} strokeWidth={f.errorWidth} />,
        <line key="wlc" x1={cx - f.errorCap} x2={cx + f.errorCap} y1={y(wl)} y2={y(wl)} stroke={f.errorColor} strokeWidth={f.errorWidth} />,
        <line key="whc" x1={cx - f.errorCap} x2={cx + f.errorCap} y1={y(wh)} y2={y(wh)} stroke={f.errorColor} strokeWidth={f.errorWidth} />,
        <rect key="box" x={cx - bw / 2} y={yq3} width={bw} height={Math.max(0.5, yq1 - yq3)} {...fill} stroke={f.barBorder} strokeWidth={f.barBorderWidth} />,
        <line key="med" x1={cx - bw / 2} x2={cx + bw / 2} y1={y(s.median)} y2={y(s.median)} stroke={f.barBorder} strokeWidth={f.lineWidth} />,
      );
      if (g.whiskers !== 'minmax' && g.whiskers !== 'minmaxAll' && !f.showSymbols) {
        s.values.filter((v) => v < wl || v > wh).forEach((v, k) => parts.push(<path key={`o${k}`} d={symbolPath(f.symbolShape, cx, y(v), f.symbolSize * 0.8)} {...symbolPaint(f)} />));
      }
    }
    if (type === 'violin' && c.raw && s.n >= 2) {
      const N = 60;
      const ext = g.violinExtent === 'extended' ? (s.max - s.min) * 0.15 : 0;
      const pts = Array.from({ length: N }, (_, k) => s.min - ext + ((s.max - s.min + 2 * ext) * k) / (N - 1));
      const dens = kde(s.values, pts);
      const maxD = Math.max(...dens) || 1;
      const half = cw * 0.42;
      const right = pts.map((v, k) => `${cx + (dens[k] / maxD) * half},${y(v)}`);
      const left = pts.map((v, k) => `${cx - (dens[k] / maxD) * half},${y(v)}`).reverse();
      parts.push(
        <path key="vio" d={`M${right.join('L')}L${left.join('L')}Z`} {...fill} stroke={f.barBorder} strokeWidth={f.barBorderWidth} />,
        <line key="vmed" x1={cx - half * 0.5} x2={cx + half * 0.5} y1={y(s.median)} y2={y(s.median)} stroke={f.barBorder} strokeWidth={f.lineWidth} strokeDasharray="6 3" />,
        <line key="vq1" x1={cx - half * 0.35} x2={cx + half * 0.35} y1={y(s.q1)} y2={y(s.q1)} stroke={f.barBorder} strokeWidth={1} strokeDasharray="2 3" />,
        <line key="vq3" x1={cx - half * 0.35} x2={cx + half * 0.35} y1={y(s.q3)} y2={y(s.q3)} stroke={f.barBorder} strokeWidth={1} strokeDasharray="2 3" />,
      );
    }
    if (type === 'raincloud' && c.raw && s.n >= 2) {
      // Raincloud (0.18): a half violin (the cloud) on the left, a slim box in the middle, the points (the rain) on the right.
      const N = 60;
      const pts = Array.from({ length: N }, (_, k) => s.min + ((s.max - s.min) * k) / (N - 1));
      const dens = kde(s.values, pts);
      const maxD = Math.max(...dens) || 1;
      const edge = cx - cw * 0.03;
      const half = cw * 0.4;
      const cloud = pts.map((v, k) => `${edge - (dens[k] / maxD) * half},${y(v)}`);
      parts.push(<path key="cloud" className="rain-cloud" d={`M${edge},${y(s.min)}L${cloud.join('L')}L${edge},${y(s.max)}Z`} {...fill} stroke={f.barBorder} strokeWidth={f.barBorderWidth} />);
      const bx2 = cx + cw * 0.05;
      const bw = Math.max(4, cw * 0.07);
      const [wl, wh] = [s.min, s.max];
      parts.push(
        <line key="rwl" x1={bx2} x2={bx2} y1={y(wl)} y2={y(s.q1)} stroke={f.errorColor} strokeWidth={f.errorWidth} />,
        <line key="rwh" x1={bx2} x2={bx2} y1={y(s.q3)} y2={y(wh)} stroke={f.errorColor} strokeWidth={f.errorWidth} />,
        <rect key="rbox" x={bx2 - bw / 2} y={y(s.q3)} width={bw} height={Math.max(0.5, y(s.q1) - y(s.q3))} fill="#fff" stroke={f.barBorder} strokeWidth={f.barBorderWidth} />,
        <line key="rmed" x1={bx2 - bw / 2} x2={bx2 + bw / 2} y1={y(s.median)} y2={y(s.median)} stroke={f.barBorder} strokeWidth={f.lineWidth} />,
      );
    }
    if (points && (f.showSymbols || type === 'raincloud' || type === 'stackedDots')) {
      // Points in row order, so that each one can carry its own format.
      const rowsOf = c.raw ? c.byRow.map((v, r) => (v === null ? -1 : r)).filter((r) => r >= 0) : [];
      const vals = c.raw ? rowsOf.map((r) => c.byRow[r] as number) : s.values;
      const ys = vals.map((v) => y(v));
      const layout = g.scatterLayout ?? 'standard';
      const half = beside ? barW0 * 0.22 : cw * (layout === 'expanded' ? 0.46 : 0.38);
      // Thousands of points (0.18): a quick even jitter instead of the beeswarm, which grows with the square of n.
      const big = ys.length > BIG_POINTS;
      let dx = type === 'aligned' || type === 'beforeAfter' ? ys.map(() => 0) : big ? ys.map((_, k) => ((((k * 2654435761) >>> 0) % 2001) / 1000 - 1) * half) : layout === 'classic' ? classicRows(ys, f.symbolSize, half) : swarm(ys, f.symbolSize * (layout === 'expanded' ? 1.25 : 1), half);
      if (type === 'raincloud') dx = ys.map((_, k) => cw * 0.13 + ((((k * 2654435761) >>> 0) % 1000) / 1000) * cw * 0.26);
      if (type === 'stackedDots') dx = stackedRows(ys, f.symbolSize, cw * 0.44);
      if (type === 'nestedScatter' && c.subj && c.subjects) {
        // Subjects side by side within the column, each in its own lane.
        const lanes = c.subjects;
        const lane = (2 * half) / lanes;
        const subjOf = rowsOf.map((r) => c.subj![r]);
        dx = ys.map(() => 0);
        for (let k = 0; k < lanes; k++) {
          const idx = subjOf.map((sj, j) => (sj === k ? j : -1)).filter((j) => j >= 0);
          const sw = swarm(idx.map((j) => ys[j]), f.symbolSize, lane * 0.45);
          idx.forEach((j, n) => (dx[j] = -half + lane * (k + 0.5) + sw[n]));
        }
      }
      pointXs.set(c.id, dx.map((d) => ptx + d));
      const paint = symbolPaint(f);
      if (big && type !== 'nestedScatter') {
        // One path for all the points: far faster to draw than one element per point.
        const size = Math.max(2, f.symbolSize * 0.6);
        parts.push(<path key="pts" className="gs-points-many" d={ys.map((py, k) => symbolPath(f.symbolShape, ptx + dx[k], py, size)).join('')} {...paint} fillOpacity={0.5} />);
      } else
      ys.forEach((py, k) => {
        const r = rowsOf[k];
        let pf = r === undefined ? f : pointFormat(g, c.id, r, f);
        // Nested graphs: each subject gets its own symbol, so the subjects can be told apart.
        if ((type === 'nestedScatter' || type === 'nestedMeans') && c.subj && r !== undefined && pf === f) pf = { ...f, symbolShape: SUBJECT_SHAPES[c.subj[r] % SUBJECT_SHAPES.length] };
        parts.push(<path key={`p${k}`} className="gs-point" data-ds={c.id} data-row={r} d={symbolPath(pf.symbolShape, ptx + dx[k], py, pf.symbolSize)} {...(pf === f ? paint : symbolPaint(pf))} fillOpacity={0.9} onContextMenu={ev && r !== undefined ? ctxPt(c.id, r) : undefined} />);
        // A label written on one point that was picked out on the graph (0.28).
        const own = r === undefined ? undefined : g.pointFormats?.[`${c.id}:${r}`]?.label;
        if (own)
          parts.push(
            <text key={`pl${k}`} className="point-label" x={ptx + dx[k] + pf.symbolSize * 0.8} y={py - pf.symbolSize * 0.6} fontSize={11} fill="#222" stroke="#fff" strokeWidth={3} paintOrder="stroke">
              {own}
            </text>,
          );
      });
    }
    if (er && showErrOf(f)) parts.push(<ErrorBar key="err" k="err" x={bx} yc={yc} ylo={y(Math.max(er[0], Y.log ? d0 : -Infinity))} yhi={y(er[1])} f={f} />);
    if (g.center !== 'none' && (type === 'scatter' || type === 'aligned' || type === 'beforeAfter' || type === 'nestedScatter' || type === 'nestedMeans' || type === 'stackedDots')) {
      const half = cw * 0.28;
      parts.push(<line key="ctr" x1={cx - half} x2={cx + half} y1={yc} y2={yc} stroke={f.errorColor} strokeWidth={f.lineWidth} />);
    }
    if (g.center !== 'none' && (type === 'meanPoints' || type === 'meanLine') && f.showSymbols) {
      parts.push(<path key="mean" d={symbolPath(f.symbolShape, cx, yc, f.symbolSize * 1.3)} {...symbolPaint(f)} />);
    }
    if (ann && g.center !== 'none') {
      const txt = ann.show === 'n' ? `n=${s.n}` : ann.decimals === null ? String(+center.toPrecision(4)) : center.toFixed(ann.decimals);
      parts.push(
        <text key="ann" className="annotation" x={cx} y={colTop[i] - 5} {...uprightText(horiz, cx, colTop[i] - 5)} fontSize={ann.fontSize} fill={ann.color}>
          {txt}
        </text>,
      );
    }
    marks.push(
      <g key={c.id} className={ev ? 'gs-ds' : undefined} onClick={ev ? clickDs(c.id) : undefined} onContextMenu={ev ? ctxDs(c.id) : undefined} style={ev ? { cursor: 'pointer' } : undefined}>
        {sel === c.id && <rect x={i * cw + 3} y={-4} width={cw - 6} height={H + 8} fill="#3b82f6" fillOpacity={0.08} stroke="#3b82f6" strokeDasharray="3 3" />}
        {parts}
      </g>,
    );
  });

  // Before-after: one line per row across the columns.
  const beforeAfter: ReactNode[] = [];
  if (type === 'beforeAfter' && raw && cols.length > 1) {
    const rows = Math.max(...cols.map((c) => c.byRow.length));
    for (let r = 0; r < rows; r++) {
      const pts: string[] = [];
      cols.forEach((c, i) => {
        const v = c.byRow[r];
        if (v !== null && v !== undefined && (!Y.log || v > 0)) pts.push(`${i * cw + cw / 2},${y(v)}`);
      });
      if (pts.length > 1) beforeAfter.push(<polyline key={`ba${r}`} points={pts.join(' ')} fill="none" stroke={cols[0].f.lineColor ?? '#8a8f98'} strokeWidth={cols[0].f.lineWidth * 0.6} />);
    }
  }
  // Connecting line between the centres (mean or median) of the columns.
  const meanLine = cols.length > 1 && g.center !== 'none' && cols.some((c) => showLineOf(c.f)) ? (
    <polyline points={centers.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={cols[0].f.lineColor ?? cols[0].f.color} strokeWidth={cols[0].f.lineWidth} strokeDasharray={dashArray(cols[0].f.linePattern, cols[0].f.lineWidth)} />
  ) : null;

  const L = tickLen(g.x);
  const stColor = st?.color ?? fsx.color;
  const stW = st?.lineWidth ?? 1.2;
  const style = st?.style ?? 'bracket';
  const baselineLine = g.baseline !== 'hide' && !Y.log && baseY > 0.5 && baseY < H - 0.5 && anyBars;

  const groupLetters = letterMarks.map((m, k) => (
    <text key={`gl${k}`} className="group-letter" x={m.x} y={m.yy} {...uprightText(horiz, m.x, m.yy)} fontSize={starFs} fontWeight="bold" fill={stColor}>
      {m.label}
    </text>
  ));
  const bracketMarks = placed.map((b, k) => (
    <g key={`br${k}`} className="sig-bracket" data-br={b.key} transform={b.dx || b.dy ? `translate(${b.dx},${b.dy})` : undefined}>
      <path
        d={style === 'line' ? `M${b.x1 + 4},${b.yy}H${b.x2 - 4}` : style === 'lineTicks' ? `M${b.x1 + 4},${b.yy + 3}V${b.yy - 3}M${b.x1 + 4},${b.yy}H${b.x2 - 4}M${b.x2 - 4},${b.yy + 3}V${b.yy - 3}` : `M${b.x1 + 4},${b.yy + 6}V${b.yy}H${b.x2 - 4}V${b.yy + 6}`}
        fill="none"
        stroke={stColor}
        strokeWidth={stW}
      />
      <text x={(b.x1 + b.x2) / 2} y={b.yy - 3} {...uprightText(horiz, (b.x1 + b.x2) / 2, b.yy - 3)} fontSize={starFs} fill={stColor}>
        {b.label}
      </text>
    </g>
  ));

  if (horiz) {
    return (
      <HorizontalLayout
        g={g}
        W={W}
        H={H}
        ext={ext}
        padZero={anyBars || type === 'meanPoints'}
        includeZero={anyBars}
        cats={cols.map((c, i) => ({ label: c.title, pos: i * cw + cw / 2 }))}
        body={
          <>
            {baselineLine && <line className="baseline" x1={0} x2={W} y1={baseY} y2={baseY} stroke={fsx.color} strokeWidth={fsx.width * 0.8} />}
            {beforeAfter}
            {meanLine}
            {marks}
            {bracketMarks}
            {groupLetters}
          </>
        }
        legendItems={legendItems}
        legendW={legendW}
        extraRight={Math.max(0, -highest)}
        events={ev}
        onLegend={ev ? clickDs : undefined}
      />
    );
  }

  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }}>
      <PageBg g={g} width={width} height={height} />
      <PatternDefs g={g} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={ev ? () => ev.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        <Grid g={g} W={W} H={H} y={{ ticks: Y.ticks, minors: Y.minors, p: y }} />
        <Frame g={g} W={W} H={H} />
        <YAxis g={g} axis={g.y} H={H} W={W} sc={Y} fmt={fmtY} ml={ml} onAxis={ev ? () => ev.onAxis?.('y') : undefined} />
        {/* X axis */}
        <g onDoubleClick={() => ev?.onAxis?.('x')} style={ev ? { cursor: 'pointer' } : undefined} className="x-axis">
          <rect x={0} y={H + 2} width={W} height={mb - 4} fill="transparent" />
          {ev && <AxisHandle g={g} x={W} y={H + frameStyle(g).offset} dir="h" length={W} />}
          {fsx.showX && <line x1={0} x2={W} y1={H + fsx.offset} y2={H + fsx.offset} stroke={fsx.color} strokeWidth={fsx.width} />}
          {cols.map((c, i) => {
            const cx = i * cw + cw / 2;
            const ty = H + fsx.offset + L + 6;
            return (
              <g key={`x${c.id}`}>
                {fsx.showX && g.x.tickDirection !== 'none' && <line x1={cx} x2={cx} y1={H + fsx.offset} y2={H + fsx.offset + (g.x.tickDirection === 'in' ? -L : L)} stroke={fsx.color} strokeWidth={fsx.width} />}
                {g.x.numbering !== 'none' &&
                  (g.x.labelAngle === 0 ? (
                    <text x={cx} y={ty + xfs} textAnchor="middle" fontSize={xfs} fontWeight={g.x.numberBold ? 'bold' : 'normal'}>
                      {c.title}
                    </text>
                  ) : (
                    <text transform={`translate(${cx + xfs * 0.3},${ty}) rotate(${-g.x.labelAngle})`} textAnchor="end" fontSize={xfs} fontWeight={g.x.numberBold ? 'bold' : 'normal'}>
                      {c.title}
                    </text>
                  ))}
              </g>
            );
          })}
          {nBand > 0 &&
            cols.map((c, i) => (
              <text key={`n${c.id}`} className="group-n" x={i * cw + cw / 2} y={H + fsx.offset + xBand - xfs * 0.3} textAnchor="middle" fontSize={xfs * 0.85} fill="#444">
                n = {c.s.n}
              </text>
            ))}
          {g.x.title && (
            <text className="gs-edit" data-edit="x" x={W / 2} y={H + fsx.offset + xBand + g.x.titleSize * 1.1} textAnchor="middle" fontSize={g.x.titleSize} {...titleFont(g.x)}>
              {g.x.title}
            </text>
          )}
        </g>
        {baselineLine && <line className="baseline" x1={0} x2={W} y1={baseY} y2={baseY} stroke={fsx.color} strokeWidth={fsx.width * 0.8} />}
        {beforeAfter}
        {meanLine}
        {marks}
        {bracketMarks}
        {groupLetters}
        {legendItems.length > 0 && <Legend g={g} items={legendItems} x={W + 22} W={W} bottomY={H + mb} onItem={ev ? clickDs : undefined} />}
        {cols.length === 0 && (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill="#888">
            No data sets on this graph
          </text>
        )}
      </g>
    </svg>
  );
}
