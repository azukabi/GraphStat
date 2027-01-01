import type { ReactNode } from 'react';
import { scaleLinear, type ScaleLinear } from 'd3-scale';
import { tickLabel } from '../model/format';
import { heatColor } from './heat';
import { ElisaCurveChart, type ElisaCurveSpec } from './ElisaChart';
import { CurvesChart, type CurvesSpec } from './CurvesChart';
import { MatrixHeat, type MatrixHeatSpec } from './MatrixHeat';
import { RoseChart, type RoseSpec } from './RoseChart';
import { NetworkChart, type NetworkSpec } from './NetworkChart';
import { PathChart, type PathSpec } from './PathChart';
import { BarsChart, ControlChart, LikertChart, TreeChart, type BarsSpec, type ControlSpec, type LikertSpec, type TreeSpec } from './TreeChart';

const W = 360;
const H = 300;
const ML = 60;
const MT = 16;
const MB = 48;
const MR = 24;

function Chart({ className, x, y, xTitle, yTitle, children, width = W, height = H }: { className: string; x: ScaleLinear<number, number>; y: ScaleLinear<number, number>; xTitle: string; yTitle: string; children: ReactNode; width?: number; height?: number }) {
  const xt = x.ticks(6);
  const yt = y.ticks(6);
  const xs = xt.length > 1 ? xt[1] - xt[0] : 1;
  const ys = yt.length > 1 ? yt[1] - yt[0] : 1;
  return (
    <svg className={className} xmlns="http://www.w3.org/2000/svg" width={ML + width + MR} height={MT + height + MB} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform={`translate(${ML},${MT})`}>
        <line x1={0} x2={0} y1={0} y2={height} stroke="#222" />
        <line x1={0} x2={width} y1={height} y2={height} stroke="#222" />
        {yt.map((t) => (
          <g key={`y${t}`}>
            <line x1={-5} x2={0} y1={y(t)} y2={y(t)} stroke="#222" />
            <text x={-8} y={y(t) + 4} fontSize={11} textAnchor="end">
              {tickLabel(t, ys, null)}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <g key={`x${t}`}>
            <line x1={x(t)} x2={x(t)} y1={height} y2={height + 5} stroke="#222" />
            <text x={x(t)} y={height + 18} fontSize={11} textAnchor="middle">
              {tickLabel(t, xs, null)}
            </text>
          </g>
        ))}
        <text x={width / 2} y={height + 38} fontSize={12} fontWeight="bold" textAnchor="middle">
          {xTitle}
        </text>
        <text transform={`translate(${-44},${height / 2}) rotate(-90)`} fontSize={12} fontWeight="bold" textAnchor="middle">
          {yTitle}
        </text>
        {children}
      </g>
    </svg>
  );
}

/** ROC curve: sensitivity% against 100% - specificity%, with the line of identity. */
export function RocChart({ curve, area }: { curve: { fpr: number; tpr: number }[]; area?: number }) {
  const x = scaleLinear().domain([0, 100]).range([0, W]);
  const y = scaleLinear().domain([0, 100]).range([H, 0]);
  const d = curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.fpr * 100)},${y(p.tpr * 100)}`).join('');
  return (
    <Chart className="roc-chart" x={x} y={y} xTitle="100% - Specificity%" yTitle="Sensitivity%">
      <line x1={x(0)} y1={y(0)} x2={x(100)} y2={y(100)} stroke="#9aa4b2" strokeDasharray="4 3" />
      <path className="roc-curve" d={d} fill="none" stroke="#0057ff" strokeWidth={2} />
      {area !== undefined && Number.isFinite(area) && (
        <text x={x(96)} y={y(6)} fontSize={12} textAnchor="end">
          Area = {area.toFixed(4)}
        </text>
      )}
    </Chart>
  );
}

/** Bland-Altman plot: difference (or ratio) against the average, with the bias and 95% limits of agreement. */
export function BlandAltmanChart({ points, bias, loaLow, loaHigh, yTitle, prop, loaCI }: { points: { x: number; y: number }[]; bias: number; loaLow: number; loaHigh: number; yTitle: string; prop?: { slope: number; intercept: number; p: number } | null; loaCI?: number[] | null }) {
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const xs = pts.map((p) => p.x);
  const ys = [...pts.map((p) => p.y), loaLow, loaHigh, bias, ...(loaCI ?? [])].filter(Number.isFinite);
  const xlo = Math.min(...xs);
  const xhi = Math.max(...xs);
  const ylo = Math.min(...ys);
  const yhi = Math.max(...ys);
  const padX = (xhi - xlo) * 0.05 || 1;
  const padY = (yhi - ylo) * 0.12 || 1;
  const x = scaleLinear().domain([xlo - padX, xhi + padX]).range([0, W]).nice(6);
  const y = scaleLinear().domain([ylo - padY, yhi + padY]).range([H, 0]).nice(6);
  const lines: [number, string, string][] = [
    [loaHigh, '#ff1e56', `Upper ${loaHigh.toPrecision(4)}`],
    [bias, '#0057ff', `Bias ${bias.toPrecision(4)}`],
    [loaLow, '#ff1e56', `Lower ${loaLow.toPrecision(4)}`],
  ];
  return (
    <Chart className="ba-chart" x={x} y={y} xTitle="Average" yTitle={yTitle} width={W + 70}>
      {lines.map(([v, c, l]) =>
        Number.isFinite(v) ? (
          <g key={l}>
            <line x1={0} x2={W} y1={y(v)} y2={y(v)} stroke={c} strokeDasharray={c === '#0057ff' ? undefined : '5 3'} strokeWidth={1.4} />
            <text x={W + 4} y={y(v) + 4} fontSize={10} fill={c}>
              {l}
            </text>
          </g>
        ) : null,
      )}
      {loaCI && loaCI.length === 4 && [0, 2].map((k) => <rect key={k} className="ba-loa-ci" x={0} width={W} y={y(Math.max(loaCI[k], loaCI[k + 1]))} height={Math.abs(y(loaCI[k]) - y(loaCI[k + 1]))} fill="#ff1e56" fillOpacity={0.08} />)}
      {prop && Number.isFinite(prop.slope) && (
        <g className="ba-prop">
          <line x1={0} x2={W} y1={y(prop.intercept + prop.slope * x.domain()[0])} y2={y(prop.intercept + prop.slope * x.domain()[1])} stroke="#8a2be2" strokeWidth={1.4} strokeDasharray="2 3" />
          <text x={4} y={12} fontSize={10} fill="#8a2be2">
            Trend: slope {prop.slope.toPrecision(3)}, P {prop.p < 0.0001 ? '< 0.0001' : `= ${prop.p.toPrecision(2)}`}
          </text>
        </g>
      )}
      {pts.map((p, i) => (
        <circle key={i} className="ba-point" cx={x(p.x)} cy={y(p.y)} r={3.5} fill="#1b1b3a" />
      ))}
    </Chart>
  );
}

/** Correlation matrix as a heat map: blue for negative r, red for positive, r printed in each cell. */
export function CorrMatrixChart({ names, r }: { names: string[]; r: (number | null)[][] }) {
  const n = names.length;
  const cell = Math.max(34, Math.min(64, 420 / Math.max(1, n)));
  const left = Math.min(150, 12 + Math.max(...names.map((s) => s.length)) * 6.5);
  const top = 16;
  const size = cell * n;
  const color = (v: number | null) => {
    if (v === null || !Number.isFinite(v)) return '#eee';
    const a = Math.min(1, Math.abs(v));
    const [r0, g0, b0] = v >= 0 ? [200, 60, 50] : [45, 100, 190];
    const mix = (c: number) => Math.round(255 + (c - 255) * a);
    return `rgb(${mix(r0)},${mix(g0)},${mix(b0)})`;
  };
  return (
    <svg className="corr-chart" xmlns="http://www.w3.org/2000/svg" width={left + size + 90} height={top + size + left} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform={`translate(${left},${top})`}>
        {r.map((row, i) =>
          row.map((v, j) => (
            <g key={`${i}-${j}`}>
              <rect x={j * cell} y={i * cell} width={cell} height={cell} fill={color(v)} stroke="#fff" />
              <text x={j * cell + cell / 2} y={i * cell + cell / 2 + 4} fontSize={Math.min(12, cell / 3.4)} textAnchor="middle" fill={v !== null && Math.abs(v) > 0.6 ? '#fff' : '#222'}>
                {v === null ? '' : v.toFixed(2)}
              </text>
            </g>
          )),
        )}
        {names.map((s, i) => (
          <text key={`r${i}`} x={-6} y={i * cell + cell / 2 + 4} fontSize={11} textAnchor="end">
            {s}
          </text>
        ))}
        {names.map((s, j) => (
          <text key={`c${j}`} transform={`translate(${j * cell + cell / 2 + 4},${size + 6}) rotate(-90)`} fontSize={11} textAnchor="end">
            {s}
          </text>
        ))}
        <defs>
          <linearGradient id="corrScale" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor={color(-1)} />
            <stop offset="0.5" stopColor="#fff" />
            <stop offset="1" stopColor={color(1)} />
          </linearGradient>
        </defs>
        <rect x={size + 20} y={0} width={14} height={size} fill="url(#corrScale)" stroke="#999" />
        {[1, 0, -1].map((v, k) => (
          <text key={v} x={size + 40} y={(k * size) / 2 + 4} fontSize={11}>
            {v}
          </text>
        ))}
      </g>
    </svg>
  );
}

function Bubble({ spec }: { spec: BubbleSpec }) {
  const pts = spec.points.filter((p) => fin(p.x) && fin(p.y) && (!spec.log || p.y > 0));
  if (!pts.length) return null;
  const tf = (v: number) => (spec.log ? Math.log10(v) : v);
  const ys = [...pts.map((p) => tf(p.y)), ...spec.line.flatMap((l) => [tf(l.lo), tf(l.hi)].filter((v) => Number.isFinite(v)))];
  const { x, y } = linScales([...pts.map((p) => p.x), ...spec.line.map((l) => l.x)], ys);
  const maxW = Math.max(...pts.map((p) => p.weight), 1e-9);
  const band = spec.line.filter((l) => Number.isFinite(tf(l.lo)) && Number.isFinite(tf(l.hi)));
  const up = band.map((l) => `${x(l.x)},${y(tf(l.hi))}`).join(' ');
  const down = [...band].reverse().map((l) => `${x(l.x)},${y(tf(l.lo))}`).join(' ');
  const refY = spec.log ? (spec.ref > 0 ? y(Math.log10(spec.ref)) : null) : y(spec.ref);
  return (
    <Chart className="spec-chart bubble-chart" x={x} y={y} xTitle={spec.xLabel} yTitle={spec.log ? `${spec.yLabel} (log scale)` : spec.yLabel}>
      {band.length > 1 && <polygon points={`${up} ${down}`} fill="#4c6ef5" fillOpacity={0.14} />}
      {refY != null && <line x1={x(x.domain()[0])} x2={x(x.domain()[1])} y1={refY} y2={refY} stroke="#888" strokeDasharray="4 3" />}
      <polyline points={spec.line.map((l) => `${x(l.x)},${y(tf(l.y))}`).join(' ')} fill="none" stroke="#4c6ef5" strokeWidth={1.8} />
      {pts.map((p, i) => (
        <circle key={i} cx={x(p.x)} cy={y(tf(p.y))} r={3 + 9 * Math.sqrt(p.weight / maxW)} fill="#e8590c" fillOpacity={0.45} stroke="#e8590c">
          <title>{`${p.label}: ${p.y.toPrecision(3)} at ${p.x}, weight ${(100 * p.weight).toFixed(1)}%`}</title>
        </circle>
      ))}
    </Chart>
  );
}

function linScales(xs: number[], ys: number[], zeroLines = false, xr?: (number | null)[], yr?: (number | null)[]) {
  const lo = (a: number[]) => Math.min(...a);
  const hi = (a: number[]) => Math.max(...a);
  const pad = (a: number[]) => (hi(a) - lo(a)) * 0.08 || 1;
  let xd = [lo(xs) - pad(xs), hi(xs) + pad(xs)];
  let yd = [lo(ys) - pad(ys), hi(ys) + pad(ys)];
  // Fixed ends (such as 0 to 100 for power in percent) replace the padded ones.
  const fix = (d: number[], r?: (number | null)[]) => [typeof r?.[0] === 'number' ? r[0] : d[0], typeof r?.[1] === 'number' ? r[1] : d[1]];
  xd = fix(xd, xr);
  yd = fix(yd, yr);
  if (zeroLines) {
    xd = [Math.min(xd[0], 0), Math.max(xd[1], 0)];
    yd = [Math.min(yd[0], 0), Math.max(yd[1], 0)];
  }
  return { x: scaleLinear().domain(xd).range([0, W]).nice(6), y: scaleLinear().domain(yd).range([H, 0]).nice(6) };
}

/** Multiple regression: actual Y against the Y the model predicts, with the line of identity. */
export function ActualPredictedChart({ points, yTitle }: { points: { x: number; y: number }[]; yTitle: string }) {
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const all = [...pts.map((p) => p.x), ...pts.map((p) => p.y)];
  const { x, y } = linScales(all, all);
  const [a, b] = x.domain();
  return (
    <Chart className="ap-chart" x={x} y={y} xTitle={`Predicted ${yTitle}`} yTitle={`Actual ${yTitle}`}>
      <line x1={x(a)} y1={y(a)} x2={x(b)} y2={y(b)} stroke="#9aa4b2" strokeDasharray="4 3" />
      {pts.map((p, i) => (
        <circle key={i} cx={x(p.x)} cy={y(p.y)} r={3} fill="#0057ff" fillOpacity={0.7} />
      ))}
    </Chart>
  );
}

/** PCA scree plot: eigenvalue of each component, with the parallel-analysis threshold when it was run. */
export function ScreeChart({ eigenvalues, parallel, selected, xTitle = 'Principal component' }: { eigenvalues: number[]; parallel?: number[] | null; selected: number; xTitle?: string }) {
  const n = eigenvalues.length;
  const x = scaleLinear().domain([0.5, n + 0.5]).range([0, W]);
  const y = scaleLinear().domain([0, Math.max(...eigenvalues, ...(parallel ?? [])) * 1.1]).range([H, 0]).nice(6);
  const line = (v: number[]) => v.map((e, i) => `${i ? 'L' : 'M'}${x(i + 1)},${y(e)}`).join('');
  return (
    <Chart className="scree-chart" x={x} y={y} xTitle={xTitle} yTitle="Eigenvalue">
      <path d={line(eigenvalues)} fill="none" stroke="#0057ff" strokeWidth={2} />
      {eigenvalues.map((e, i) => (
        <circle key={i} cx={x(i + 1)} cy={y(e)} r={4.5} fill={i < selected ? '#0057ff' : '#fff'} stroke="#0057ff" strokeWidth={1.5} />
      ))}
      {parallel && <path d={line(parallel)} fill="none" stroke="#ff1e56" strokeWidth={1.5} strokeDasharray="5 3" />}
      {parallel && (
        <text x={W - 4} y={12} fontSize={11} textAnchor="end" fill="#ff1e56">
          - - parallel analysis threshold
        </text>
      )}
    </Chart>
  );
}

/** PCA biplot: scores of each case on PC1 and PC2, with the loading of each variable as an arrow. */
export function BiplotChart({ scores, loadings, names, proportion }: { scores: number[][]; loadings: number[][]; names: string[]; proportion: number[] }) {
  const sx = scores.map((s) => s[0]);
  const sy = scores.map((s) => s[1] ?? 0);
  const maxS = Math.max(...sx.map(Math.abs), ...sy.map(Math.abs), 1e-9);
  const maxL = Math.max(...loadings.map((l) => Math.hypot(l[0], l[1] ?? 0)), 1e-9);
  const k = (maxS / maxL) * 0.9;
  const { x, y } = linScales([...sx, maxS, -maxS], [...sy, maxS, -maxS], true);
  const pct = (i: number) => (proportion[i] !== undefined ? ` (${(proportion[i] * 100).toFixed(1)}%)` : '');
  return (
    <Chart className="biplot-chart" x={x} y={y} xTitle={`PC1${pct(0)}`} yTitle={`PC2${pct(1)}`}>
      <line x1={x(x.domain()[0])} x2={x(x.domain()[1])} y1={y(0)} y2={y(0)} stroke="#ccc" />
      <line x1={x(0)} x2={x(0)} y1={y(y.domain()[0])} y2={y(y.domain()[1])} stroke="#ccc" />
      {scores.map((s, i) => (
        <circle key={i} cx={x(s[0])} cy={y(s[1] ?? 0)} r={2.8} fill="#0057ff" fillOpacity={0.6} />
      ))}
      <defs>
        <marker id="bpArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0L10,5L0,10Z" fill="#ff1e56" />
        </marker>
      </defs>
      {loadings.map((l, i) => (
        <g key={`l${i}`}>
          <line x1={x(0)} y1={y(0)} x2={x(l[0] * k)} y2={y((l[1] ?? 0) * k)} stroke="#ff1e56" strokeWidth={1.5} markerEnd="url(#bpArrow)" />
          <text x={x(l[0] * k * 1.08)} y={y((l[1] ?? 0) * k * 1.08) + 4} fontSize={11} fill="#ff1e56" textAnchor={l[0] >= 0 ? 'start' : 'end'}>
            {names[i]}
          </text>
        </g>
      ))}
    </Chart>
  );
}

const SERIES = ['#0057ff', '#ff1e56', '#00b37e', '#8a2be2', '#ff8a00', '#00b4d8'];

export type SpecChartData =
  | { kind: 'curves'; yLabel?: string; xLabel?: string; xRange?: (number | null)[]; yRange?: (number | null)[]; curves: { title: string; x: (number | null)[]; y: (number | null)[] }[]; points?: { title: string; x: (number | null)[]; y: (number | null)[] }[] }
  | { kind: 'lines'; lines: { title: string; slope: number | null; intercept: number | null; x: (number | null)[]; y: (number | null)[] }[] }
  | { kind: 'histogram'; centers: number[]; width: number; yLabel?: string; xLabel?: string; sets: { title: string; y: number[] }[]; density?: { title: string; x: number[]; y: number[] }[] }
  | { kind: 'qq'; sets: { title: string; z: number[]; y: number[]; mean: number; sd: number }[] }
  | ForestSpec
  | { kind: 'pRank'; p: (number | null)[]; disc: boolean[] }
  | { kind: 'dendrogram'; icoord: number[][]; dcoord: number[][]; leaves: string[] }
  | ClusterHeatSpec
  | { kind: 'clusterScatter'; x: (number | null)[]; y: (number | null)[]; cluster: number[]; xLabel: string; yLabel: string; names?: string[] }
  | { kind: 'scree'; eigenvalues: number[]; selected: number; xLabel?: string }
  | { kind: 'residuals'; sets: { title: string; x: number[]; r: (number | null)[] }[] }
  | { kind: 'acf'; label: string; band: number | null; bars: { lag: number; value: number | null }[] }
  | { kind: 'ciDiff'; label: string; rows: { label: string; diff: number; lo: number; hi: number }[]; margins?: (number | null)[] }
  | EstimationSpec
  | ElisaCurveSpec
  | CurvesSpec
  | MatrixHeatSpec
  | TreeSpec
  | BarsSpec
  | LikertSpec
  | RoseSpec
  | BubbleSpec
  | NetworkSpec
  | PathSpec
  | ControlSpec;

/** Bubble plot (0.32, meta-regression): each study a circle sized by its weight, with the fitted line and its band. */
export type BubbleSpec = {
  kind: 'bubble';
  xLabel: string;
  yLabel: string;
  log: boolean;
  ref: number;
  points: { label: string; x: number; y: number; weight: number }[];
  line: { x: number; y: number; lo: number; hi: number }[];
};

/** Forest plot. With log false the axis is linear (0.19, meta-analysis); weight sizes the square, pooled rows draw a diamond. */
export type ForestSpec = { kind: 'forest'; label: string; ref: number; log: boolean; rows: { label: string; est: number | null; lo: number | null; hi: number | null; weight?: number | null; pooled?: boolean }[] };

/** Estimation plot: both groups' values on the left axis, the difference with its CI on a right axis whose zero sits at the reference mean. */
export type EstimationSpec = {
  kind: 'estimation';
  names: [string, string];
  values: [number[], number[]];
  means: [number, number];
  ref: 0 | 1;
  diff: number;
  lo: number;
  hi: number;
  diffLabel: string;
  paired?: boolean;
};

const fin = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

function Legend({ names }: { names: string[] }) {
  if (names.length < 2) return null;
  return (
    <g transform={`translate(${W - 4},4)`}>
      {names.map((n, i) => (
        <g key={i} transform={`translate(0,${i * 14})`}>
          <rect x={-10} y={-1} width={9} height={9} fill={SERIES[i % SERIES.length]} />
          <text x={-14} y={8} fontSize={11} textAnchor="end">
            {n}
          </text>
        </g>
      ))}
    </g>
  );
}

/** Charts that come with stage 10 results: curves through data, straight lines, histograms and ranked P values. */
export function SpecChart({ spec, xTitle }: { spec: SpecChartData; xTitle: string }) {
  if (spec.kind === 'curves') {
    const xs = [...spec.curves.flatMap((c) => c.x), ...(spec.points ?? []).flatMap((p) => p.x)].filter(fin);
    const ys = [...spec.curves.flatMap((c) => c.y), ...(spec.points ?? []).flatMap((p) => p.y)].filter(fin);
    if (!xs.length || !ys.length) return null;
    const { x, y } = linScales(xs, ys, false, spec.xRange, spec.yRange);
    return (
      <Chart className="spec-chart" x={x} y={y} xTitle={spec.xLabel ?? xTitle} yTitle={spec.yLabel ?? 'Y'}>
        {(spec.points ?? []).map((p, i) =>
          p.x.map((xv, j) => (fin(xv) && fin(p.y[j]) ? <circle key={`${i}-${j}`} cx={x(xv)} cy={y(p.y[j] as number)} r={3} fill={SERIES[i % SERIES.length]} fillOpacity={0.55} /> : null)),
        )}
        {spec.curves.map((c, i) => (
          <path
            key={i}
            // A gap in the curve (a blank at the start or in the middle) lifts the pen: the next
            // point has to start a new piece, not join to nothing.
            d={(() => {
              let pen = false;
              return c.x
                .map((xv, j) => {
                  if (!fin(xv) || !fin(c.y[j])) {
                    pen = false;
                    return '';
                  }
                  const cmd = pen ? 'L' : 'M';
                  pen = true;
                  return `${cmd}${x(xv)},${y(c.y[j] as number)}`;
                })
                .join('');
            })()}
            fill="none"
            stroke={SERIES[i % SERIES.length]}
            strokeWidth={2}
          />
        ))}
        <Legend names={spec.curves.map((c) => c.title)} />
      </Chart>
    );
  }
  if (spec.kind === 'acf') {
    // One stem for each lag, with the band inside which a value is no more than chance.
    const bars = spec.bars.filter((b) => fin(b.value));
    if (!bars.length) return null;
    const band = fin(spec.band) ? spec.band : 0;
    const top = Math.max(1e-9, ...bars.map((b) => Math.abs(b.value as number)), band);
    const { x, y } = linScales([0.5, bars.length + 0.5], [-top * 1.1, top * 1.1]);
    return (
      <Chart className="spec-chart acf-chart" x={x} y={y} xTitle="Lag" yTitle={spec.label}>
        {band > 0 && (
          <rect x={x(0.5)} y={y(band)} width={x(bars.length + 0.5) - x(0.5)} height={Math.abs(y(-band) - y(band))} fill="#0057ff" fillOpacity={0.08} />
        )}
        <line x1={x(0.5)} x2={x(bars.length + 0.5)} y1={y(0)} y2={y(0)} stroke="#444" />
        {bars.map((b) => (
          <g key={b.lag} className="acf-stem">
            <line x1={x(b.lag)} x2={x(b.lag)} y1={y(0)} y2={y(b.value as number)} stroke={Math.abs(b.value as number) > band ? '#ff1e56' : '#0057ff'} strokeWidth={2} />
            <circle cx={x(b.lag)} cy={y(b.value as number)} r={2.6} fill={Math.abs(b.value as number) > band ? '#ff1e56' : '#0057ff'} />
          </g>
        ))}
      </Chart>
    );
  }
  if (spec.kind === 'lines') {
    const xs = spec.lines.flatMap((l) => l.x).filter(fin);
    const ys = spec.lines.flatMap((l) => l.y).filter(fin);
    if (!xs.length) return null;
    const { x, y } = linScales(xs, ys);
    const [a, b] = x.domain();
    return (
      <Chart className="spec-chart" x={x} y={y} xTitle={xTitle} yTitle="Y">
        {spec.lines.map((l, i) => (
          <g key={i}>
            {l.x.map((xv, j) => (fin(xv) && fin(l.y[j]) ? <circle key={j} cx={x(xv)} cy={y(l.y[j] as number)} r={3} fill={SERIES[i % SERIES.length]} fillOpacity={0.6} /> : null))}
            {fin(l.slope) && fin(l.intercept) && <line x1={x(a)} x2={x(b)} y1={y(l.intercept + l.slope * a)} y2={y(l.intercept + l.slope * b)} stroke={SERIES[i % SERIES.length]} strokeWidth={2} />}
          </g>
        ))}
        <Legend names={spec.lines.map((l) => l.title)} />
      </Chart>
    );
  }
  if (spec.kind === 'histogram') {
    const lo = spec.centers[0] - spec.width / 2;
    const hi = spec.centers[spec.centers.length - 1] + spec.width / 2;
    const top = Math.max(1e-9, ...spec.sets.flatMap((s) => s.y), ...(spec.density ?? []).flatMap((d) => d.y));
    const x = scaleLinear().domain([lo, hi]).range([0, W]);
    const y = scaleLinear().domain([0, top * 1.08]).range([H, 0]).nice(6);
    const k = spec.sets.length;
    const bw = (x(lo + spec.width) - x(lo)) / k;
    return (
      <Chart className="spec-chart hist-chart" x={x} y={y} xTitle={spec.xLabel ?? (k > 1 ? 'Bin center' : xTitle)} yTitle={spec.yLabel ?? 'Count'}>
        {spec.sets.map((s, i) =>
          s.y.map((v, j) => <rect key={`${i}-${j}`} x={x(spec.centers[j] - spec.width / 2) + i * bw} y={y(v)} width={Math.max(0.5, bw - 1)} height={H - y(v)} fill={SERIES[i % SERIES.length]} fillOpacity={0.8} stroke="#fff" />),
        )}
        {(spec.density ?? []).map((d, i) => {
          const k0 = spec.sets.findIndex((s) => s.title === d.title);
          const pts = d.x.map((xv, j) => [Math.min(W, Math.max(0, x(xv))), y(d.y[j])]);
          return <path key={`d${i}`} className="density-curve" d={pts.map(([a, b], j) => `${j ? 'L' : 'M'}${a},${b}`).join('')} fill="none" stroke={k0 >= 0 && spec.sets.length > 1 ? SERIES[k0 % SERIES.length] : '#1b1b1b'} strokeWidth={2} />;
        })}
        <Legend names={spec.sets.map((s) => s.title)} />
      </Chart>
    );
  }
  if (spec.kind === 'elisaCurve') return <ElisaCurveChart spec={spec} />;
  if (spec.kind === 'fitCurves') return <CurvesChart spec={spec} />;
  if (spec.kind === 'matrixHeat') return <MatrixHeat spec={spec} />;
  if (spec.kind === 'tree') return <TreeChart spec={spec} />;
  if (spec.kind === 'bars') return <BarsChart spec={spec} />;
  if (spec.kind === 'likert') return <LikertChart spec={spec} />;
  if (spec.kind === 'rose') return <RoseChart spec={spec} />;
  if (spec.kind === 'network') return <NetworkChart spec={spec} />;
  if (spec.kind === 'path') return <PathChart spec={spec} />;
  if (spec.kind === 'control') return <ControlChart spec={spec} />;
  if (spec.kind === 'scree') return <ScreeChart eigenvalues={spec.eigenvalues} selected={spec.selected} xTitle={spec.xLabel} />;
  if (spec.kind === 'dendrogram') return <Dendrogram spec={spec} />;
  if (spec.kind === 'clusterHeat') return <ClusterHeat spec={spec} />;
  if (spec.kind === 'clusterScatter') {
    const pts = spec.x.map((xv, i) => [xv, spec.y[i], spec.cluster[i]] as const).filter((p): p is readonly [number, number, number] => fin(p[0]) && fin(p[1]));
    if (!pts.length) return null;
    const { x, y } = linScales(pts.map((p) => p[0]), pts.map((p) => p[1]), true);
    const ks = [...new Set(pts.map((p) => p[2]))].sort((a, b) => a - b);
    return (
      <Chart className="spec-chart cluster-scatter" x={x} y={y} xTitle={spec.xLabel} yTitle={spec.yLabel}>
        {pts.map((p, i) => (
          <circle key={i} cx={x(p[0])} cy={y(p[1])} r={3.6} fill={SERIES[(p[2] - 1) % SERIES.length]} fillOpacity={0.75} />
        ))}
        <Legend names={ks.map((k) => spec.names?.[k - 1] ?? `Cluster ${k}`)} />
      </Chart>
    );
  }
  if (spec.kind === 'residuals') {
    const xs = spec.sets.flatMap((s) => s.x).filter(fin);
    const rs = spec.sets.flatMap((s) => s.r).filter(fin);
    if (!xs.length || !rs.length) return null;
    const { x, y } = linScales(xs, rs, true);
    const [a, b] = x.domain();
    return (
      <Chart className="spec-chart residual-chart" x={x} y={y} xTitle={xTitle} yTitle="Residual">
        <line x1={x(a)} x2={x(b)} y1={y(0)} y2={y(0)} stroke="#888" strokeDasharray="4 3" />
        {spec.sets.map((s, i) => s.x.map((xv, j) => (fin(xv) && fin(s.r[j]) ? <circle key={`${i}-${j}`} cx={x(xv)} cy={y(s.r[j] as number)} r={3.2} fill={SERIES[i % SERIES.length]} fillOpacity={0.7} /> : null)))}
        <Legend names={spec.sets.map((s) => s.title)} />
      </Chart>
    );
  }
  if (spec.kind === 'ciDiff') return <CiDiff spec={spec} />;
  if (spec.kind === 'qq') {
    const zs = spec.sets.flatMap((s) => s.z);
    const ys = spec.sets.flatMap((s) => s.y);
    if (!zs.length) return null;
    const { x, y } = linScales(zs, ys);
    const [a, b] = x.domain();
    return (
      <Chart className="spec-chart qq-chart" x={x} y={y} xTitle="Normal quantile (z)" yTitle="Value">
        {spec.sets.map((s, i) => (
          <g key={i}>
            <line x1={x(a)} x2={x(b)} y1={y(s.mean + s.sd * a)} y2={y(s.mean + s.sd * b)} stroke={SERIES[i % SERIES.length]} strokeWidth={1.5} strokeDasharray="5 3" />
            {s.z.map((zv, j) => (
              <circle key={j} cx={x(zv)} cy={y(s.y[j])} r={3.2} fill={SERIES[i % SERIES.length]} fillOpacity={0.75} />
            ))}
          </g>
        ))}
        <Legend names={spec.sets.map((s) => s.title)} />
      </Chart>
    );
  }
  if (spec.kind === 'bubble') return <Bubble spec={spec} />;
  if (spec.kind === 'forest') return <Forest spec={spec} />;
  if (spec.kind === 'estimation') return <Estimation spec={spec} />;
  const p = spec.p.map((v) => (fin(v) ? v : 1));
  const x = scaleLinear().domain([0, p.length + 1]).range([0, W]);
  const y = scaleLinear().domain([0, Math.max(...p, 0.05) * 1.05]).range([H, 0]).nice(6);
  return (
    <Chart className="spec-chart" x={x} y={y} xTitle="Rank" yTitle="P value">
      {p.map((v, i) => (
        <circle key={i} cx={x(i + 1)} cy={y(v)} r={3.5} fill={spec.disc[i] ? '#ff1e56' : '#fff'} stroke={spec.disc[i] ? '#ff1e56' : '#0057ff'} strokeWidth={1.5} />
      ))}
      <text x={W - 4} y={12} fontSize={11} textAnchor="end" fill="#ff1e56">
        ● discovery
      </text>
    </Chart>
  );
}

/** Forest plot: each ratio with its confidence interval on a log axis, and a line at 1 (no effect). */
function Forest({ spec }: { spec: ForestSpec }) {
  const log = spec.log !== false;
  const rows = spec.rows.filter((r) => fin(r.est) && (!log || (r.est as number) > 0));
  if (!rows.length) return null;
  const rowH = 26;
  const lw = Math.min(260, Math.max(...rows.map((r) => r.label.length)) * 6.5 + 14);
  const h = rows.length * rowH + 8;
  const vals = rows.flatMap((r) => [r.est, r.lo, r.hi]).filter((v): v is number => fin(v) && (!log || (v as number) > 0));
  const fmt = (v: number) => (Math.abs(v) >= 1000 || (v !== 0 && Math.abs(v) < 0.001) ? v.toExponential(1) : String(+v.toPrecision(3)));
  let px: (v: number) => number;
  let ticks: number[];
  if (log) {
    const lg = (v: number) => Math.log10(v);
    let lo = Math.floor(lg(Math.min(spec.ref, ...vals)) * 2) / 2;
    let hi = Math.ceil(lg(Math.max(spec.ref, ...vals)) * 2) / 2;
    if (hi - lo < 1) (lo -= 0.5), (hi += 0.5);
    const x = scaleLinear().domain([lo, hi]).range([0, W]);
    ticks = [];
    for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) for (const m of [1, 2, 5]) if (lg(m * 10 ** e) >= lo - 1e-9 && lg(m * 10 ** e) <= hi + 1e-9) ticks.push(m * 10 ** e);
    px = (v: number) => x(lg(Math.min(10 ** hi, Math.max(10 ** lo, v))));
  } else {
    const x = scaleLinear().domain([Math.min(spec.ref, ...vals), Math.max(spec.ref, ...vals)]).range([0, W]).nice(6);
    ticks = x.ticks(6);
    const [a, b] = x.domain();
    px = (v: number) => x(Math.min(b, Math.max(a, v)));
  }
  const wmax = Math.max(0, ...rows.map((r) => (fin(r.weight) ? (r.weight as number) : 0)));
  return (
    <svg className="forest-chart" xmlns="http://www.w3.org/2000/svg" width={lw + W + MR + 110} height={h + MB} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform={`translate(${lw},8)`}>
        <line x1={px(spec.ref)} x2={px(spec.ref)} y1={-4} y2={h} stroke="#888" strokeDasharray="4 3" />
        <line x1={0} x2={W} y1={h} y2={h} stroke="#222" />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={px(t)} x2={px(t)} y1={h} y2={h + 5} stroke="#222" />
            <text x={px(t)} y={h + 17} fontSize={11} textAnchor="middle">
              {fmt(t)}
            </text>
          </g>
        ))}
        <text x={W / 2} y={h + 36} fontSize={12} fontWeight="bold" textAnchor="middle">
          {spec.label}
        </text>
        {rows.map((r, i) => {
          const cy = i * rowH + rowH / 2;
          const l = fin(r.lo) ? px(r.lo as number) : 0;
          const u = fin(r.hi) ? px(r.hi as number) : W;
          const e = px(r.est as number);
          const half = wmax > 0 && fin(r.weight) ? 3 + 6 * Math.sqrt((r.weight as number) / wmax) : 5;
          return (
            <g key={i} className={r.pooled ? 'forest-row forest-pooled' : 'forest-row'}>
              <text x={-8} y={cy + 4} fontSize={11} textAnchor="end" fontWeight={r.pooled ? 'bold' : 'normal'}>
                {r.label}
              </text>
              {r.pooled ? (
                <path d={`M${l},${cy}L${e},${cy - 7}L${u},${cy}L${e},${cy + 7}Z`} fill="#c0392b" />
              ) : (
                <>
                  <line x1={l} x2={u} y1={cy} y2={cy} stroke="#1f4e8c" strokeWidth={1.8} />
                  <rect x={e - half} y={cy - half} width={half * 2} height={half * 2} fill="#1f4e8c" />
                </>
              )}
              <text x={W + 8} y={cy + 4} fontSize={11} fontWeight={r.pooled ? 'bold' : 'normal'}>
                {fmt(r.est as number)} ({fin(r.lo) ? fmt(r.lo as number) : '–'} to {fin(r.hi) ? fmt(r.hi as number) : '–'})
              </text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/** Confidence intervals of differences after ANOVA: one row per comparison, a line at zero. */
function CiDiff({ spec }: { spec: { label: string; rows: { label: string; diff: number; lo: number; hi: number }[]; margins?: (number | null)[] } }) {
  const rowH = 24;
  const lw = Math.min(240, Math.max(...spec.rows.map((r) => r.label.length)) * 6.5 + 12);
  const h = spec.rows.length * rowH + 8;
  const margins = (spec.margins ?? []).filter((m): m is number => typeof m === 'number' && Number.isFinite(m));
  const lo = Math.min(0, ...spec.rows.map((r) => r.lo), ...margins);
  const hi = Math.max(0, ...spec.rows.map((r) => r.hi), ...margins);
  const x = scaleLinear().domain([lo, hi]).range([0, W]).nice(6);
  return (
    <svg className="ci-diff-chart" xmlns="http://www.w3.org/2000/svg" width={lw + W + MR} height={h + MB} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform={`translate(${lw},8)`}>
        <line x1={x(0)} x2={x(0)} y1={-4} y2={h} stroke="#888" strokeDasharray="4 3" />
        {margins.length === 2 && <rect className="equiv-zone" x={x(margins[0])} width={Math.max(0, x(margins[1]) - x(margins[0]))} y={-4} height={h + 4} fill="#2a9d5c" fillOpacity={0.12} />}
        {margins.map((m, i) => (
          <line key={`m${i}`} x1={x(m)} x2={x(m)} y1={-4} y2={h} stroke="#2a9d5c" strokeWidth={1.5} />
        ))}
        <line x1={0} x2={W} y1={h} y2={h} stroke="#222" />
        {x.ticks(6).map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={h} y2={h + 5} stroke="#222" />
            <text x={x(t)} y={h + 17} fontSize={11} textAnchor="middle">
              {t}
            </text>
          </g>
        ))}
        <text x={W / 2} y={h + 36} fontSize={12} fontWeight="bold" textAnchor="middle">
          {spec.label}
        </text>
        {spec.rows.map((r, i) => {
          const cy = i * rowH + rowH / 2;
          const sig = r.lo > 0 || r.hi < 0;
          const c = sig ? '#ff1e56' : '#0057ff';
          return (
            <g key={i}>
              <text x={-8} y={cy + 4} fontSize={11} textAnchor="end">
                {r.label}
              </text>
              <line x1={x(r.lo)} x2={x(r.hi)} y1={cy} y2={cy} stroke={c} strokeWidth={2} />
              <line x1={x(r.lo)} x2={x(r.lo)} y1={cy - 5} y2={cy + 5} stroke={c} strokeWidth={2} />
              <line x1={x(r.hi)} x2={x(r.hi)} y1={cy - 5} y2={cy + 5} stroke={c} strokeWidth={2} />
              <circle cx={x(r.diff)} cy={cy} r={3.5} fill={c} />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/** Hierarchical clustering tree: leaves along the bottom, joins drawn at their distance. */
function Dendrogram({ spec }: { spec: { icoord: number[][]; dcoord: number[][]; leaves: string[] } }) {
  const n = spec.leaves.length;
  const step = Math.max(10, Math.min(28, 640 / Math.max(1, n)));
  const w = n * step;
  const h = 300;
  const top = Math.max(1e-9, ...spec.dcoord.flat());
  const x = (v: number) => ((v - 5) / 10) * step + step / 2;
  const y = (v: number) => h - (v / top) * h;
  const labelH = Math.min(160, Math.max(...spec.leaves.map((l) => l.length)) * 6 + 10);
  return (
    <svg className="dendro-chart" xmlns="http://www.w3.org/2000/svg" width={w + 70} height={h + labelH + 20} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform="translate(56,10)">
        <line x1={-6} x2={-6} y1={0} y2={h} stroke="#222" />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={-10} x2={-6} y1={y(top * f)} y2={y(top * f)} stroke="#222" />
            <text x={-12} y={y(top * f) + 4} fontSize={10} textAnchor="end">
              {Number((top * f).toPrecision(3))}
            </text>
          </g>
        ))}
        <text transform={`translate(-46,${h / 2}) rotate(-90)`} fontSize={11} fontWeight="bold" textAnchor="middle">
          Distance
        </text>
        {spec.icoord.map((xs, i) => (
          <path key={i} d={xs.map((xv, j) => `${j ? 'L' : 'M'}${x(xv)},${y(spec.dcoord[i][j])}`).join('')} fill="none" stroke="#0057ff" strokeWidth={1.4} />
        ))}
        {spec.leaves.map((l, i) => (
          <text key={i} transform={`translate(${i * step + step / 2 + 3},${h + 6}) rotate(60)`} fontSize={Math.min(11, step * 0.8)}>
            {l}
          </text>
        ))}
      </g>
    </svg>
  );
}


export function Estimation({ spec }: { spec: EstimationSpec }) {
  const w = 300;
  const h = H;
  const refMean = spec.means[spec.ref];
  const lo = Number.isFinite(spec.lo) ? spec.lo : spec.diff;
  const hi = Number.isFinite(spec.hi) ? spec.hi : spec.diff;
  const pts = [...spec.values[0], ...spec.values[1], ...spec.means, refMean + lo, refMean + hi, refMean];
  const y = scaleLinear().domain([Math.min(...pts), Math.max(...pts)]).range([h, 0]).nice(6);
  const cx = [w * 0.22, w * 0.55];
  const dx = w * 0.86;
  // Right axis: the difference, with zero at the reference group's mean.
  const yd = (d: number) => y(refMean + d);
  const span = y.domain();
  const rt = scaleLinear().domain([span[0] - refMean, span[1] - refMean]).ticks(6);
  const step = rt.length > 1 ? rt[1] - rt[0] : 1;
  const jitter = (i: number, n: number) => (n > 1 ? ((i % 7) - 3) * 4 : 0);
  const yt = y.ticks(6);
  const ys = yt.length > 1 ? yt[1] - yt[0] : 1;
  return (
    <svg className="spec-chart estimation-chart" xmlns="http://www.w3.org/2000/svg" width={ML + w + 70} height={MT + h + MB} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform={`translate(${ML},${MT})`}>
        <line x1={0} x2={0} y1={0} y2={h} stroke="#222" />
        <line x1={0} x2={w * 0.72} y1={h} y2={h} stroke="#222" />
        {yt.map((t) => (
          <g key={`y${t}`}>
            <line x1={-5} x2={0} y1={y(t)} y2={y(t)} stroke="#222" />
            <text x={-8} y={y(t) + 4} fontSize={11} textAnchor="end">
              {tickLabel(t, ys, null)}
            </text>
          </g>
        ))}
        {spec.paired &&
          spec.values[0].map((v, i) => (i < spec.values[1].length ? <line key={`p${i}`} x1={cx[0]} x2={cx[1]} y1={y(v)} y2={y(spec.values[1][i])} stroke="#999" strokeWidth={1} /> : null))}
        {spec.values.map((vals, g) =>
          vals.map((v, i) => <circle key={`${g}-${i}`} cx={cx[g] + (spec.paired ? 0 : jitter(i, vals.length))} cy={y(v)} r={3.5} fill={SERIES[g]} fillOpacity={0.75} />),
        )}
        {spec.means.map((m, g) => (
          <g key={`m${g}`}>
            <line x1={cx[g] - 18} x2={cx[g] + 18} y1={y(m)} y2={y(m)} stroke="#222" strokeWidth={2} />
            <line x1={cx[g] + 18} x2={dx + 12} y1={y(m)} y2={y(m)} stroke="#888" strokeDasharray="3 3" />
          </g>
        ))}
        {spec.names.map((n, g) => (
          <text key={`n${g}`} x={cx[g]} y={h + 18} fontSize={11} textAnchor="middle">
            {n}
          </text>
        ))}
        <line x1={dx + 24} x2={dx + 24} y1={0} y2={h} stroke="#222" />
        {rt.map((t) => (
          <g key={`r${t}`}>
            <line x1={dx + 24} x2={dx + 29} y1={yd(t)} y2={yd(t)} stroke="#222" />
            <text x={dx + 32} y={yd(t) + 4} fontSize={11}>
              {tickLabel(t, step, null)}
            </text>
          </g>
        ))}
        <line className="est-ci" x1={dx} x2={dx} y1={yd(lo)} y2={yd(hi)} stroke="#222" strokeWidth={2} />
        <circle className="est-diff" cx={dx} cy={yd(spec.diff)} r={5} fill="#222" />
        <text x={dx} y={h + 18} fontSize={11} textAnchor="middle">
          Difference
        </text>
        <text transform={`translate(${dx + 62},${h / 2}) rotate(90)`} fontSize={12} fontWeight="bold" textAnchor="middle">
          {spec.diffLabel}
        </text>
      </g>
    </svg>
  );
}

export type ClusterHeatSpec = {
  kind: 'clusterHeat';
  rows: string[];
  cols: string[];
  z: (number | null)[][];
  rowTree: { icoord: number[][]; dcoord: number[][] };
  colTree: { icoord: number[][]; dcoord: number[][] } | null;
  clusters: number[];
  scale: string;
};

/** A heat map with its rows (and variables) in dendrogram order, the trees drawn beside and above (0.18). */
export function ClusterHeat({ spec }: { spec: ClusterHeatSpec }) {
  const nr = spec.rows.length;
  const nc = spec.cols.length;
  const ch = Math.max(6, Math.min(22, 520 / Math.max(1, nr)));
  const cw = Math.max(14, Math.min(46, 480 / Math.max(1, nc)));
  const treeW = 110;
  const treeH = spec.colTree ? 70 : 0;
  const colLabH = Math.min(120, Math.max(...spec.cols.map((c) => c.length), 1) * 6 + 10);
  const rowLabW = Math.min(170, Math.max(...spec.rows.map((r) => r.length), 1) * 6.4 + 12);
  const vals = spec.z.flat().filter(fin);
  const lim = Math.max(1e-9, ...vals.map(Math.abs));
  const lo = spec.scale === 'standardize' || spec.scale === 'center' ? -lim : Math.min(...vals);
  const hi = spec.scale === 'standardize' || spec.scale === 'center' ? lim : Math.max(...vals);
  const map = lo < 0 ? 'blueRed' : 'viridis';
  const color = (v: number | null) => (fin(v) ? heatColor(map, (v - lo) / (hi - lo || 1)) : '#eee');
  const left = treeW + 6;
  const top = treeH + 6;
  const W2 = left + nc * cw + rowLabW + 60;
  const H2 = top + nr * ch + colLabH + 10;
  const rTop = Math.max(1e-9, ...spec.rowTree.dcoord.flat());
  const cTop = spec.colTree ? Math.max(1e-9, ...spec.colTree.dcoord.flat()) : 1;
  const clusterColor = (k: number) => SERIES[(k - 1) % SERIES.length];
  return (
    <svg className="cluster-heat" xmlns="http://www.w3.org/2000/svg" width={W2} height={H2} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      {/* row tree, root on the left */}
      {spec.rowTree.icoord.map((ys, i) => (
        <path key={`r${i}`} d={ys.map((yv, j) => `${j ? 'L' : 'M'}${treeW - (spec.rowTree.dcoord[i][j] / rTop) * (treeW - 4)},${top + ((yv - 5) / 10) * ch + ch / 2}`).join('')} fill="none" stroke="#0057ff" strokeWidth={1.1} />
      ))}
      {spec.colTree?.icoord.map((xs, i) => (
        <path key={`c${i}`} d={xs.map((xv, j) => `${j ? 'L' : 'M'}${left + ((xv - 5) / 10) * cw + cw / 2},${treeH - (spec.colTree!.dcoord[i][j] / cTop) * (treeH - 4)}`).join('')} fill="none" stroke="#0057ff" strokeWidth={1.1} />
      ))}
      {spec.z.map((r, i) =>
        r.map((v, j) => <rect key={`${i}-${j}`} x={left + j * cw} y={top + i * ch} width={cw} height={ch} fill={color(v)} stroke="#fff" strokeWidth={0.3} />),
      )}
      {spec.rows.map((name, i) => (
        <g key={`l${i}`}>
          <rect x={left + nc * cw + 2} y={top + i * ch} width={5} height={ch} fill={clusterColor(spec.clusters[i])} />
          <text x={left + nc * cw + 11} y={top + i * ch + ch / 2 + 3.5} fontSize={Math.min(11, ch * 0.85)}>
            {name}
          </text>
        </g>
      ))}
      {spec.cols.map((c, j) => (
        <text key={`v${j}`} transform={`translate(${left + j * cw + cw / 2 - 3},${top + nr * ch + 6}) rotate(60)`} fontSize={11}>
          {c}
        </text>
      ))}
      <g transform={`translate(${left + nc * cw + rowLabW + 14},${top})`}>
        {Array.from({ length: 21 }, (_, k) => (
          <rect key={k} x={0} y={(20 - k) * 5} width={10} height={5} fill={heatColor(map, k / 20)} />
        ))}
        <text x={13} y={8} fontSize={10}>{Number(hi.toPrecision(3))}</text>
        <text x={13} y={105} fontSize={10}>{Number(lo.toPrecision(3))}</text>
      </g>
    </svg>
  );
}
