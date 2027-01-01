import type { ReactNode } from 'react';
import type { DataTable, Graph } from '../model/types';
import { isExcluded, summaryCell } from '../model/table';
import { placeLabels, type LabelReq } from './labelPlace';
import { tQuantile } from '../stats/describe';
import { defaultAxis, formatFor } from './defaults';
import { symbolPath, type GraphEvents } from './ColumnGraph';
import { Frame, Grid, RightYAxis, XAxisNumeric, YAxis, dashArray, frameStyle, makeScale, tickFormatter, xLabelBand, yAxisMargin } from './axes';
import { ErrorBar, GraphTitle, Legend, PageBg, legendHeight, legendWidth, pointFormat, symbolPaint, type LegendItem } from './parts';
import { loess } from './smooth';

/** A fitted curve for one data set, as points to join. */
export interface FitCurve {
  dataSetId: string;
  x: number[];
  y: number[];
  /** Confidence band of the fitted curve (0.27). */
  lo?: number[];
  hi?: number[];
  /** Prediction band: where a new point would fall (0.27). */
  plo?: number[];
  phi?: number[];
}

interface Pt {
  x: number;
  y: number;
  lo?: number;
  hi?: number;
  row?: number;
  /** Which replicate column the point came from, where every replicate is drawn. */
  sub?: number;
}

/** Points of one data set: every replicate, or the mean with an error range. */
export function xyPoints(graph: Graph, table: DataTable, dsId: string): Pt[] {
  const ds = table.dataSets.find((d) => d.id === dsId);
  if (!ds) return [];
  const xs = table.x ?? [];
  const out: Pt[] = [];
  const rows = Math.max(xs.length, ...ds.sub.map((s) => s.length));
  for (let r = 0; r < rows; r++) {
    const x = xs[r];
    if (x === null || x === undefined || !Number.isFinite(x)) continue;
    if (table.yFormat !== 'raw') {
      const c = isExcluded(ds, 0, r) ? null : summaryCell(table.yFormat, ds.sub[0]?.[r], ds.sub[1]?.[r], ds.sub[2]?.[r]);
      if (!c) {
        out.push({ x, y: NaN, row: r });
        continue;
      }
      const m = c.mean;
      if (c.fixed && graph.error !== 'none') {
        out.push({ x, y: m, lo: c.fixed[0], hi: c.fixed[1], row: r });
        continue;
      }
      const n = c.n ?? 1;
      const half =
        graph.error === 'sd' ? c.sd : graph.error === 'sem' ? c.sem : graph.error === 'ci95' && c.sem !== null && c.n !== null && n > 1 ? tQuantile(0.975, n - 1) * c.sem : null;
      out.push(half === null ? { x, y: m, row: r } : { x, y: m, lo: m - half, hi: m + half, row: r });
      continue;
    }
    const ys: number[] = [];
    const subs: number[] = [];
    ds.sub.forEach((col, s) => {
      const v = col[r];
      if (v !== null && v !== undefined && Number.isFinite(v) && !isExcluded(ds, s, r)) {
        ys.push(v);
        subs.push(s);
      }
    });
    if (!ys.length) {
      out.push({ x, y: NaN, row: r });
      continue;
    }
    if (graph.xyPoints === 'each' || ys.length === 1) {
      ys.forEach((y, k) => out.push({ x, y, row: r, sub: subs[k] }));
      continue;
    }
    const n = ys.length;
    const m = ys.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(ys.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
    let lo: number | undefined;
    let hi: number | undefined;
    if (graph.error === 'sd') [lo, hi] = [m - sd, m + sd];
    else if (graph.error === 'sem') [lo, hi] = [m - sd / Math.sqrt(n), m + sd / Math.sqrt(n)];
    else if (graph.error === 'ci95') {
      const h = (tQuantile(0.975, n - 1) * sd) / Math.sqrt(n);
      [lo, hi] = [m - h, m + h];
    } else if (graph.error === 'range') [lo, hi] = [Math.min(...ys), Math.max(...ys)];
    out.push({ x, y: m, lo, hi, row: r });
  }
  return out;
}

export { makeScale } from './axes';
export const fmtTicks = tickFormatter;

export function XYGraph({ graph, table, events, fits = [] }: { graph: Graph; table: DataTable; events?: GraphEvents; fits?: FitCurve[] }) {
  const g = graph;
  const sets = g.dataSetIds.map((id, i) => ({ id, title: table.dataSets.find((d) => d.id === id)?.title ?? '', f: g.formats[id] ?? formatFor(i, g.colorScheme), pts: xyPoints(g, table, id) })).filter((s) => s.title !== '' || s.pts.length);
  const showFits = g.showFits !== false;
  const curves = showFits ? fits.filter((c) => g.dataSetIds.includes(c.dataSetId)) : [];
  const lineDefault = g.type === 'xyLine' || g.type === 'xyLineOnly' || g.type === 'xyArea';
  const showLineOf = (f: (typeof sets)[number]['f']) => f.showLine ?? lineDefault;
  const showAreaOf = (f: (typeof sets)[number]['f']) => f.showArea ?? g.type === 'xyArea';
  const showSpikesOf = (f: (typeof sets)[number]['f']) => f.showBars ?? g.type === 'xySpikes';
  const baseVal = g.baseline === 'value' && g.baselineAt !== undefined ? g.baselineAt : 0;
  const xErrOf = (row: number | undefined) => {
    const e = row !== undefined ? table.xErr?.[row] : undefined;
    return typeof e === 'number' && Number.isFinite(e) && e > 0 ? e : 0;
  };
  const allX = sets.flatMap((s) => s.pts.filter((p) => Number.isFinite(p.y)).flatMap((p) => (xErrOf(p.row) ? [p.x - xErrOf(p.row), p.x + xErrOf(p.row)] : [p.x])));
  const right = new Set(sets.filter((s) => s.f.rightAxis).map((s) => s.id));
  const yVals = (ss: typeof sets) => ss.flatMap((s) => s.pts.flatMap((p) => [p.y, p.lo ?? p.y, p.hi ?? p.y]));
  const allY = yVals(sets.filter((s) => !right.has(s.id)));
  // Spaghetti (0.19): every replicate is a line of its own, so the axis must hold every value.
  const spaghetti = g.type === 'xySpaghetti';
  const reps = (id: string) => {
    const ds = table.dataSets.find((d) => d.id === id);
    if (!ds) return [] as { x: number; y: number }[][];
    return ds.sub.map((col, k) =>
      col
        .map((v, r) => ({ x: table.x?.[r] ?? NaN, y: typeof v === 'number' && !isExcluded(ds, k, r) ? v : NaN }))
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
        .sort((a, b) => a.x - b.x),
    );
  };
  if (spaghetti) for (const s of sets) for (const line of reps(s.id)) for (const p of line) (right.has(s.id) ? null : allY.push(p.y));
  const allY2 = yVals(sets.filter((s) => right.has(s.id)));
  if (sets.some((s) => !right.has(s.id) && (showAreaOf(s.f) || showSpikesOf(s.f)))) allY.push(baseVal);
  if (sets.some((s) => right.has(s.id) && (showAreaOf(s.f) || showSpikesOf(s.f)))) allY2.push(baseVal);
  for (const c of curves) {
    const xmin = Math.min(...allX);
    const xmax = Math.max(...allX);
    c.x.forEach((x, i) => {
      if (x >= xmin && x <= xmax) (right.has(c.dataSetId) ? allY2 : allY).push(c.y[i]);
    });
  }
  const H = g.plotHeight;
  const W = g.plotWidth ?? 380;
  const X = makeScale(g.x, allX, [0, W], false);
  const Y = makeScale(g.y, allY, [H, 0], true);
  const fx = tickFormatter(g.x, X.ticks, X.log);
  const fy = tickFormatter(g.y, Y.ticks, Y.log);
  const px = (v: number) => X.s(v) as number;
  const py1 = (v: number) => Y.s(v) as number;
  const y2Axis = g.y2 ?? defaultAxis('');
  const Y2 = right.size ? makeScale(y2Axis, allY2, [H, 0], true) : null;
  const fy2 = Y2 ? tickFormatter(y2Axis, Y2.ticks, Y2.log) : fy;
  const py2 = (v: number) => (Y2 ? (Y2.s(v) as number) : py1(v));
  const pyOf = (dsId: string) => (right.has(dsId) ? py2 : py1);
  const py = py1;
  const okX = (v: number) => Number.isFinite(v) && (!X.log || v > 0);
  const okY = (v: number) => Number.isFinite(v) && (!Y.log || v > 0);
  const okY2 = (v: number) => Number.isFinite(v) && (!Y2?.log || v > 0);
  const okYOf = (dsId: string) => (right.has(dsId) ? okY2 : okY);
  const [yd0, yd1] = Y.s.domain() as [number, number];

  const fsx = frameStyle(g);
  const ml = yAxisMargin(g.y, Y.ticks.map(fy), g);
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 : 16) + (g.type === 'xyMarginal' ? 60 : 0);
  const mb = fsx.offset + xLabelBand(g.x, X.ticks.map(fx)) + (g.x.title ? g.x.titleSize * 1.8 : 0) + 8;
  const legendOn = g.showLegend ?? (sets.length > 1 || curves.length > 0);
  const legendItems: LegendItem[] = legendOn
    ? sets.filter((s) => s.f.legend !== false).map((s) => ({ id: s.id, title: s.title, f: s.f, symbol: s.f.showSymbols, line: showLineOf(s.f) || curves.some((c) => c.dataSetId === s.id), bar: false }))
    : [];
  const legendW = legendWidth(legendItems, g);
  // Marginal histograms (0.19): a strip above the plot for X and one at its right for Y.
  const marginal = g.type === 'xyMarginal';
  const MH = marginal ? 54 : 0;
  const mrAxis = (Y2 ? yAxisMargin(y2Axis, Y2.ticks.map(fy2), g) : 0) + MH;
  const mr = 20 + legendW + mrAxis;
  const width = Math.round(ml + W + mr);
  const height = Math.round(mt + H + mb + legendHeight(legendItems, g, W));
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
  // Point labels are placed together after every data set is drawn, so they avoid each other (0.24).
  const labelReqs: LabelReq[] = [];
  const allPts: { x: number; y: number; r: number }[] = [];
  sets.forEach((s) => {
    const f = s.f;
    const parts: ReactNode[] = [];
    const py = pyOf(s.id);
    const okY = okYOf(s.id);
    const [b0, b1] = (right.has(s.id) && Y2 ? Y2 : Y).s.domain() as [number, number];
    const baseY = (right.has(s.id) && Y2 ? Y2 : Y).log ? py(Math.min(b0, b1)) : py(Math.max(Math.min(b0, b1), Math.min(baseVal, Math.max(b0, b1))));
    const pts = s.pts.filter((p) => okX(p.x) && okY(p.y));
    if (spaghetti)
      reps(s.id).forEach((line, k) => {
        const q = line.filter((p) => okX(p.x) && okY(p.y));
        if (q.length > 1) parts.push(<polyline key={`rep${k}`} className="spaghetti" points={q.map((p) => `${px(p.x)},${py(p.y)}`).join(' ')} fill="none" stroke={f.lineColor ?? f.color} strokeOpacity={0.35} strokeWidth={1} />);
      });
    // Line and area: through the mean at each X, broken at missing values unless set to connect.
    if ((showLineOf(f) || showAreaOf(f)) && pts.length > 1) {
      const byX = new Map<number, number[]>();
      for (const p of s.pts) if (okX(p.x)) byX.set(p.x, [...(byX.get(p.x) ?? []), ...(okY(p.y) ? [p.y] : [])]);
      const segs: [number, number][][] = [[]];
      [...byX.entries()]
        .sort((a, b) => a[0] - b[0])
        .forEach(([x, ys]) => {
          if (!ys.length) {
            if (g.missing !== 'connect' && segs[segs.length - 1].length) segs.push([]);
            return;
          }
          segs[segs.length - 1].push([px(x), py(ys.reduce((a, b) => a + b, 0) / ys.length)]);
        });
      // Start at the origin: the first segment begins at (0, 0) when both are on the axes.
      if (f.lineFromOrigin && segs[0].length && okX(0) && okY(0)) segs[0].unshift([px(0), py(0)]);
      // Staircase: across to the next X at the same height, then up or down.
      if (f.lineStyle === 'stair')
        segs.forEach((seg, k) => {
          const out: [number, number][] = [];
          seg.forEach((q, i) => {
            if (i > 0) out.push([q[0], seg[i - 1][1]]);
            out.push(q);
          });
          segs[k] = out;
        });
      segs.forEach((seg, k) => {
        if (seg.length < 2) return;
        if (showAreaOf(f))
          parts.push(<path key={`area${k}`} d={`M${seg[0][0]},${baseY}L${seg.map((q) => q.join(',')).join('L')}L${seg[seg.length - 1][0]},${baseY}Z`} fill={f.areaColor ?? f.color} fillOpacity={f.areaOpacity ?? 0.35} stroke="none" />);
        if (showLineOf(f))
          parts.push(<polyline key={`line${k}`} points={seg.map((q) => q.join(',')).join(' ')} fill="none" stroke={f.lineColor ?? f.color} strokeWidth={spaghetti ? Math.max(2.5, f.lineWidth * 2) : f.lineWidth} strokeDasharray={dashArray(f.linePattern, f.lineWidth)} />);
      });
    }
    if (showSpikesOf(f))
      pts.forEach((p, k) => {
        const w = Math.max(2, f.symbolSize * 0.6);
        parts.push(<rect key={`sp${k}`} x={px(p.x) - w / 2} y={Math.min(py(p.y), baseY)} width={w} height={Math.abs(baseY - py(p.y))} fill={f.barFill} fillOpacity={Math.max(0.6, f.barOpacity)} stroke={f.barBorder} strokeWidth={0.8} />);
      });
    if (f.showErrorBars !== false && f.errorStyle === 'band') {
      // A shaded band (0.18): one edge through the upper ends, back along the lower ends.
      const byX = new Map<number, [number, number]>();
      for (const p of pts) if (p.lo !== undefined && p.hi !== undefined && okY(p.lo) && okY(p.hi) && !byX.has(p.x)) byX.set(p.x, [p.lo, p.hi]);
      const xs = [...byX.keys()].sort((a, b) => a - b);
      if (xs.length > 1) {
        const up = xs.map((x) => `${px(x)},${py(f.errorDirection === 'down' ? pts.find((p) => p.x === x)!.y : byX.get(x)![1])}`);
        const dn = xs.map((x) => `${px(x)},${py(f.errorDirection === 'up' ? pts.find((p) => p.x === x)!.y : byX.get(x)![0])}`).reverse();
        parts.unshift(<path key="band" className="error-band" d={`M${up.join('L')}L${dn.join('L')}Z`} fill={f.errorColor === '#000000' || f.errorColor === '#222222' ? f.color : f.errorColor} fillOpacity={0.22} stroke="none" />);
      }
    } else if (f.showErrorBars !== false)
      pts.forEach((p, k) => {
        if (p.lo !== undefined && p.hi !== undefined && okY(p.lo) && okY(p.hi)) parts.push(<ErrorBar key={`e${k}`} k={`e${k}`} x={px(p.x)} yc={py(p.y)} ylo={py(p.lo)} yhi={py(p.hi)} f={{ ...f, errorCap: f.errorCap / 2 }} />);
      });
    if (f.showErrorBars !== false && table.xErr)
      pts.forEach((p, k) => {
        const e = xErrOf(p.row);
        if (!e || !okX(p.x - e) || !okX(p.x + e) || !okY(p.y)) return;
        const cap = f.errorCap / 2;
        const [x1, x2, yc] = [px(p.x - e), px(p.x + e), py(p.y)];
        parts.push(
          <g key={`xe${k}`} className="err x-err" stroke={f.errorColor} strokeWidth={f.errorWidth}>
            <line x1={x1} x2={x2} y1={yc} y2={yc} />
            {cap > 0 && <line x1={x1} x2={x1} y1={yc - cap} y2={yc + cap} />}
            {cap > 0 && <line x1={x2} x2={x2} y1={yc - cap} y2={yc + cap} />}
          </g>,
        );
      });
    if (f.showSymbols && pts.length > 2000) {
      // Thousands of points (0.18): one path, far faster to draw than one element each.
      parts.push(<path key="pts" className="gs-points-many" d={pts.map((p) => symbolPath(f.symbolShape, px(p.x), py(p.y), Math.max(2, f.symbolSize * 0.6))).join('')} {...symbolPaint(f)} fillOpacity={0.5} />);
    } else if (f.showSymbols) {
      const paint = symbolPaint(f);
      pts.forEach((p, k) => {
        const pf = pointFormat(g, s.id, p.row, f);
        parts.push(<path key={`p${k}`} className="gs-point" data-ds={s.id} data-row={p.row} data-sub={p.sub} d={symbolPath(pf.symbolShape, px(p.x), py(p.y), pf.symbolSize)} {...(pf === f ? paint : symbolPaint(pf))} onContextMenu={ev && p.row !== undefined ? ctxPt(s.id, p.row) : undefined} />);
      });
    }
    pts.forEach((p) => allPts.push({ x: px(p.x), y: py(p.y), r: f.symbolSize / 2 + 1 }));
    pts.forEach((p) => {
      // A label on every point of the set, or one written on a single point that was picked out.
      const own = p.row !== undefined ? g.pointFormats?.[`${s.id}:${p.row}`]?.label : undefined;
      const t = own ?? (f.labelPoints && p.row !== undefined ? table.rowTitles[p.row] : null);
      if (t) labelReqs.push({ x: px(p.x), y: py(p.y), text: String(t), r: f.symbolSize / 2 + 1 });
    });
    // A smoothed trend line (0.27): local linear regression through this set's points, with a band.
    if (g.smooth?.on && pts.length >= 4) {
      const sm = loess(pts.map((p) => p.x), pts.map((p) => p.y), g.smooth.span ?? 0.6, 60, g.smooth.level ?? 0.95).filter((q) => okX(q.x) && okY(q.y));
      if (sm.length > 1) {
        if (g.smooth.band !== false) {
          const inBand = sm.filter((q) => okY(q.lo) && okY(q.hi));
          if (inBand.length > 1)
            parts.push(
              <path
                key="smooth-band"
                className="smooth-band"
                d={`M${inBand.map((q) => `${px(q.x)},${py(q.hi)}`).join('L')}L${[...inBand].reverse().map((q) => `${px(q.x)},${py(q.lo)}`).join('L')}Z`}
                fill={f.color}
                fillOpacity={0.18}
                stroke="none"
              />,
            );
        }
        parts.push(<path key="smooth-line" className="smooth-line" d={`M${sm.map((q) => `${px(q.x)},${py(q.y)}`).join('L')}`} fill="none" stroke={f.lineColor ?? f.color} strokeWidth={Math.max(2, f.lineWidth)} />);
      }
    }
    marks.push(
      <g key={s.id} className="xy-set" onClick={clickDs(s.id)} onContextMenu={ctxDs(s.id)} style={ev ? { cursor: 'pointer' } : undefined} opacity={sel && sel !== s.id ? 0.45 : 1}>
        {parts}
      </g>,
    );
  });

  if (labelReqs.length)
    marks.push(
      <g key="point-labels" className="point-labels">
        {placeLabels(labelReqs, { width: W, height: H }, { points: allPts, max: 200 }).map((l, i) => (
          <g key={i}>
            {l.leader && <line x1={l.leader.x1} y1={l.leader.y1} x2={l.leader.x2} y2={l.leader.y2} stroke="#9aa4b2" strokeWidth={0.7} />}
            <text className="point-label" x={l.x} y={l.y} fontSize={10} fill="#333" textAnchor={l.anchor}>
              {l.text}
            </text>
          </g>
        ))}
      </g>,
    );
  const curveMarks = curves.map((c, k) => {
    const f = g.formats[c.dataSetId] ?? formatFor(k, g.colorScheme);
    const pts: string[] = [];
    const py = pyOf(c.dataSetId);
    const okY = okYOf(c.dataSetId);
    c.x.forEach((x, i) => {
      const y = c.y[i];
      if (okX(x) && okY(y)) pts.push(`${px(x).toFixed(2)},${py(y).toFixed(2)}`);
    });
    // Bands around the fitted curve (0.27): the confidence band of the curve itself, and the wider
    // prediction band where a new point would fall.
    const bands: ReactNode[] = [];
    const want = g.fitBands ?? 'none';
    const area = (lo: number[] | undefined, hi: number[] | undefined, key: string, opacity: number) => {
      if (!lo || !hi) return;
      const up: string[] = [];
      const dn: string[] = [];
      c.x.forEach((x, i) => {
        if (!okX(x) || !okY(hi[i]) || !okY(lo[i])) return;
        up.push(`${px(x).toFixed(2)},${py(hi[i]).toFixed(2)}`);
        dn.unshift(`${px(x).toFixed(2)},${py(lo[i]).toFixed(2)}`);
      });
      if (up.length > 1) bands.push(<path key={key} className={key} d={`M${up.join('L')}L${dn.join('L')}Z`} fill={f.color} fillOpacity={opacity} stroke="none" />);
    };
    if (want === 'prediction' || want === 'both') area(c.plo, c.phi, 'prediction-band', 0.1);
    if (want === 'confidence' || want === 'both') area(c.lo, c.hi, 'confidence-band', 0.2);
    return (
      <g key={`fit${k}`}>
        {bands}
        <polyline className="fit-curve" points={pts.join(' ')} fill="none" stroke={f.lineColor ?? f.color} strokeWidth={Math.max(1.5, f.lineWidth)} strokeDasharray={dashArray(f.linePattern, f.lineWidth)} />
      </g>
    );
  });

  // The gap between two data sets, shaded (0.29): the two lines meet at the x values they share.
  let between: ReactNode = null;
  const fb = g.fillBetween;
  if (fb && fb.a && fb.b && fb.a !== fb.b) {
    const sa = sets.find((s) => s.id === fb.a);
    const sb = sets.find((s) => s.id === fb.b);
    if (sa && sb) {
      const pyA = pyOf(sa.id);
      const pyB = pyOf(sb.id);
      const okA = okYOf(sa.id);
      const okB = okYOf(sb.id);
      const mapB = new Map<number, number>();
      sb.pts.forEach((p) => Number.isFinite(p.y) && !mapB.has(p.x) && mapB.set(p.x, p.y));
      const xs: number[] = [];
      const ya: number[] = [];
      const yb: number[] = [];
      sa.pts.forEach((p) => {
        const other = mapB.get(p.x);
        if (other === undefined || !okX(p.x) || !okA(p.y) || !okB(other)) return;
        xs.push(p.x);
        ya.push(p.y);
        yb.push(other);
      });
      if (xs.length > 1) {
        const order = xs.map((_x, i) => i).sort((i, j) => xs[i] - xs[j]);
        const up = order.map((i) => `${px(xs[i]).toFixed(2)},${pyA(ya[i]).toFixed(2)}`);
        const dn = [...order].reverse().map((i) => `${px(xs[i]).toFixed(2)},${pyB(yb[i]).toFixed(2)}`);
        between = <path className="fill-between" d={`M${up.join('L')}L${dn.join('L')}Z`} fill={fb.color ?? sa.f.color} fillOpacity={fb.opacity ?? 0.25} stroke="none" />;
      }
    }
  }

  // An inset panel (0.30): the same points and curves again over a small range, drawn inside the plot.
  let insetMarks: ReactNode = null;
  const ins = g.inset;
  if (ins?.show && ins.xMax > ins.xMin && ins.yMax > ins.yMin) {
    const iw = Math.max(40, (ins.w / 100) * W);
    const ih = Math.max(40, (ins.h / 100) * H);
    const ix = (ins.x / 100) * W;
    const iy = (ins.y / 100) * H;
    const ipx = (v: number) => ((v - ins.xMin) / (ins.xMax - ins.xMin)) * iw;
    const ipy = (v: number) => ih - ((v - ins.yMin) / (ins.yMax - ins.yMin)) * ih;
    const inRange = (x: number, y: number) => x >= ins.xMin && x <= ins.xMax && y >= ins.yMin && y <= ins.yMax;
    const body = sets.map((s, i) => {
      const pts = s.pts.filter((p) => Number.isFinite(p.y) && inRange(p.x, p.y));
      const line = showLineOf(s.f) ? [...pts].sort((a, b) => a.x - b.x) : [];
      return (
        <g key={`in${i}`} className="inset-set">
          {line.length > 1 && <polyline points={line.map((p) => `${ipx(p.x).toFixed(2)},${ipy(p.y).toFixed(2)}`).join(' ')} fill="none" stroke={s.f.lineColor ?? s.f.color} strokeWidth={Math.max(1, s.f.lineWidth)} />}
          {(s.f.showSymbols ?? true) && pts.map((p, k) => <circle key={k} cx={ipx(p.x)} cy={ipy(p.y)} r={Math.max(1.5, s.f.symbolSize / 3)} fill={s.f.symbolFill === 'hollow' ? '#fff' : s.f.color} stroke={s.f.color} strokeWidth={1} />)}
        </g>
      );
    });
    const insetCurves = curves.map((c, k) => {
      const f = g.formats[c.dataSetId] ?? formatFor(k, g.colorScheme);
      const pts: string[] = [];
      c.x.forEach((x, i) => {
        const y = c.y[i];
        if (inRange(x, y)) pts.push(`${ipx(x).toFixed(2)},${ipy(y).toFixed(2)}`);
      });
      return pts.length > 1 ? <polyline key={`inf${k}`} className="inset-fit" points={pts.join(' ')} fill="none" stroke={f.lineColor ?? f.color} strokeWidth={Math.max(1.2, f.lineWidth)} /> : null;
    });
    // The dashed box marks the part shown, clamped to the plot so it never runs off the page.
    const rl = Math.max(0, Math.min(px(ins.xMin), px(ins.xMax)));
    const rr = Math.min(W, Math.max(px(ins.xMin), px(ins.xMax)));
    const rt = Math.max(0, Math.min(py(ins.yMin), py(ins.yMax)));
    const rb = Math.min(H, Math.max(py(ins.yMin), py(ins.yMax)));
    const onPlot = rr > rl && rb > rt;
    insetMarks = (
      <g className="xy-inset">
        {ins.mark !== false && onPlot && <rect className="inset-region" x={rl} y={rt} width={rr - rl} height={rb - rt} fill="none" stroke="#888" strokeWidth={1} strokeDasharray="4 3" />}
        <g transform={`translate(${ix},${iy})`}>
          <rect className="inset-frame" x={0} y={0} width={iw} height={ih} fill={g.plotBg ?? "#fff"} fillOpacity={1} stroke={ins.frame === false ? 'none' : (g.axisColor ?? '#333')} strokeWidth={g.axisWidth ?? 1} />
          {body}
          {insetCurves}
        </g>
      </g>
    );
  }

  const id = g.identityLine;
  let identity: ReactNode = null;
  if (id?.show) {
    const [xa, xb] = X.s.domain() as [number, number];
    const lo = Math.max(Math.min(xa, xb), Math.min(yd0, yd1));
    const hi = Math.min(Math.max(xa, xb), Math.max(yd0, yd1));
    if (hi > lo) identity = <line className="identity" x1={px(lo)} y1={py(lo)} x2={px(hi)} y2={py(hi)} stroke={id.color} strokeWidth={id.width} strokeDasharray={dashArray(id.pattern, id.width)} />;
  }

  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }}>
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={ev ? () => ev.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        <defs>
          <clipPath id={`clip-${g.id}`}>
            <rect x={-8} y={-8} width={W + 16} height={H + 16} />
          </clipPath>
        </defs>
        <Grid g={g} W={W} H={H} x={{ ticks: X.ticks, minors: X.minors, p: px }} y={{ ticks: Y.ticks, minors: Y.minors, p: py }} />
        <Frame g={g} W={W} H={H} />
        <YAxis g={g} axis={g.y} H={H} W={W} sc={Y} fmt={fy} ml={ml} onAxis={ev ? () => ev.onAxis?.('y') : undefined} />
        <XAxisNumeric g={g} axis={g.x} H={H} W={W} sc={X} fmt={fx} onAxis={ev ? () => ev.onAxis?.('x') : undefined} />
        <g clipPath={`url(#clip-${g.id})`}>
          {between}
          {identity}
          {curveMarks}
          {marks}
        </g>
        {insetMarks}
        {marginal && <Marginals sets={sets} W={W} H={H} X={X.s.domain() as [number, number]} Yd={Y.s.domain() as [number, number]} px={px} py={py} okX={okX} okY={okY} />}
        {Y2 && <RightYAxis g={g} axis={y2Axis} H={H} W={W} sc={Y2} fmt={fy2} mr={mrAxis} onAxis={ev ? () => ev.onAxis?.('y2') : undefined} />}
        {legendItems.length > 0 && <Legend g={g} items={legendItems} x={W + 22 + mrAxis} W={W} bottomY={H + mb} onItem={ev ? clickDs : undefined} />}
        {sets.length === 0 && (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill="#888">
            No data sets on this graph
          </text>
        )}
      </g>
    </svg>
  );
}

/** Histograms of the plotted X values (a strip above the plot) and Y values (a strip at its right), one per data set (0.19). */
function Marginals({ sets, W, H, X, Yd, px, py, okX, okY }: {
  sets: { id: string; f: { color: string }; pts: { x: number; y: number }[] }[];
  W: number;
  H: number;
  X: [number, number];
  Yd: [number, number];
  px: (v: number) => number;
  py: (v: number) => number;
  okX: (v: number) => boolean;
  okY: (v: number) => boolean;
}) {
  const bins = 16;
  const hist = (vals: number[], a: number, b: number) => {
    const lo = Math.min(a, b);
    const w = (Math.max(a, b) - lo) / bins || 1;
    const c = new Array(bins).fill(0);
    for (const v of vals) if (v >= lo && v <= lo + w * bins) c[Math.min(bins - 1, Math.floor((v - lo) / w))]++;
    return { c, lo, w };
  };
  const hx = sets.map((s) => hist(s.pts.filter((p) => okX(p.x)).map((p) => p.x), X[0], X[1]));
  const hy = sets.map((s) => hist(s.pts.filter((p) => okY(p.y)).map((p) => p.y), Yd[0], Yd[1]));
  const mx = Math.max(1, ...hx.flatMap((h) => h.c));
  const my = Math.max(1, ...hy.flatMap((h) => h.c));
  const band = 48;
  return (
    <g className="marginal-hist">
      {hx.map((h, i) =>
        h.c.map((c, k) =>
          c ? <rect key={`x${i}-${k}`} x={px(h.lo + k * h.w)} y={-8 - (c / mx) * band} width={Math.max(0.5, px(h.lo + (k + 1) * h.w) - px(h.lo + k * h.w) - 1)} height={(c / mx) * band} fill={sets[i].f.color} fillOpacity={0.45} /> : null,
        ),
      )}
      {hy.map((h, i) =>
        h.c.map((c, k) => {
          const y1 = py(h.lo + (k + 1) * h.w);
          const y0 = py(h.lo + k * h.w);
          return c ? <rect key={`y${i}-${k}`} x={W + 8} y={Math.min(y0, y1)} width={(c / my) * band} height={Math.max(0.5, Math.abs(y0 - y1) - 1)} fill={sets[i].f.color} fillOpacity={0.45} /> : null;
        }),
      )}
      <line x1={0} x2={W} y1={-8} y2={-8} stroke="#bbb" />
      <line x1={W + 8} x2={W + 8} y1={0} y2={H} stroke="#bbb" />
    </g>
  );
}
