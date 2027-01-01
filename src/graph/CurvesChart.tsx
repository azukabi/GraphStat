// Several fitted curves on one chart (0.25): cell viability against dose, enzyme rate against
// substrate, or a time course, each series with its points (mean ± error) and its curve.
import { scaleLinear, scaleLog } from 'd3-scale';
import { tickLabel } from '../model/format';
import { schemeById } from './schemes';

export type CurvesSpec = {
  kind: 'fitCurves';
  logX: boolean;
  /** A log10 value axis, for survival curves. */
  logY?: boolean;
  xLabel: string;
  yLabel: string;
  /** A dashed reference line across the chart, such as 50% viability. */
  refY?: number | null;
  series: { name: string; points: { x: number | null; y: number | null; err?: number | null }[]; curve?: { x: (number | null)[]; y: (number | null)[] } }[];
};

const W = 440;
const H = 300;
const ML = 62;
const MT = 16;
const MB = 50;
const MR = 150;
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function CurvesChart({ spec }: { spec: CurvesSpec }) {
  const colors = schemeById('vivid').colors;
  const okX = (v: number | null | undefined): v is number => fin(v) && (!spec.logX || v > 0);
  const series = spec.series.map((s) => ({
    name: s.name,
    pts: s.points.filter((p) => okX(p.x) && fin(p.y) && (!spec.logY || (p.y as number) > 0)) as { x: number; y: number; err?: number | null }[],
    curve: s.curve ? s.curve.x.map((v, i) => [v, s.curve!.y[i]] as const).filter((p): p is readonly [number, number] => okX(p[0]) && fin(p[1]) && (!spec.logY || p[1] > 0)) : [],
  }));
  const xs = series.flatMap((s) => [...s.pts.map((p) => p.x), ...s.curve.map((p) => p[0])]);
  const ys = series.flatMap((s) => [...s.pts.flatMap((p) => [p.y - (p.err ?? 0), p.y + (p.err ?? 0)]), ...s.curve.map((p) => p[1])]);
  if (!xs.length || !ys.length) return null;
  const posY = ys.filter((v) => v > 0);
  const logY = !!spec.logY && posY.length > 1;
  const ylo = logY ? Math.min(...posY) : Math.min(0, ...ys);
  const yhi = logY ? Math.max(...posY) : Math.max(...ys, fin(spec.refY) ? spec.refY : -Infinity);
  const y = logY ? scaleLog().domain([ylo / 2, yhi * 1.5]).range([H, 0]) : scaleLinear().domain([ylo, yhi + (yhi - ylo) * 0.06]).range([H, 0]).nice(6);
  const xlo = Math.min(...xs);
  const xhi = Math.max(...xs);
  const x = spec.logX ? scaleLog().domain([xlo / 1.5, xhi * 1.5]).range([0, W]) : scaleLinear().domain([Math.min(0, xlo), xhi]).range([0, W]).nice(6);
  const decadesY = logY ? (y.ticks(10) as number[]).filter((t) => Math.abs(Math.log10(t) - Math.round(Math.log10(t))) < 1e-9) : [];
  const yt = logY ? (decadesY.length >= 2 ? decadesY : (y.ticks(8) as number[]).filter((t) => /^[125]/.test(t.toExponential()))) : y.ticks(6);
  const ystep = yt.length > 1 ? yt[1] - yt[0] : 1;
  const decades = spec.logX ? (x.ticks(12) as number[]).filter((t) => Math.abs(Math.log10(t) - Math.round(Math.log10(t))) < 1e-9) : [];
  const xt = spec.logX ? (decades.length >= 2 ? decades : (x.ticks(12) as number[]).filter((t) => /^[125]/.test(t.toExponential()))) : (x.ticks(6) as number[]);
  const xstep = xt.length > 1 ? xt[1] - xt[0] : 1;
  const cx = (v: number) => Math.min(W, Math.max(0, x(v)));
  return (
    <svg className="curves-chart" xmlns="http://www.w3.org/2000/svg" width={ML + W + MR} height={MT + H + MB} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform={`translate(${ML},${MT})`}>
        <line x1={0} x2={0} y1={0} y2={H} stroke="#222" />
        <line x1={0} x2={W} y1={H} y2={H} stroke="#222" />
        {yt.map((t) => (
          <g key={`y${t}`}>
            <line x1={-5} x2={0} y1={y(t)} y2={y(t)} stroke="#222" />
            <text x={-8} y={y(t) + 4} fontSize={11} textAnchor="end">
              {logY ? tickLabel(t, t / 10, null) : tickLabel(t, ystep, null)}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <g key={`x${t}`}>
            <line x1={x(t)} x2={x(t)} y1={H} y2={H + 5} stroke="#222" />
            <text x={x(t)} y={H + 18} fontSize={11} textAnchor="middle">
              {spec.logX ? tickLabel(t, t / 10, null) : tickLabel(t, xstep, null)}
            </text>
          </g>
        ))}
        {fin(spec.refY) && <line className="curves-ref" x1={0} x2={W} y1={y(spec.refY)} y2={y(spec.refY)} stroke="#98a2b3" strokeDasharray="4 4" />}
        {series.map((s, k) => {
          const c = colors[k % colors.length];
          const d = s.curve.map((p, i) => `${i ? 'L' : 'M'}${cx(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
          return (
            <g key={k} className="curves-series">
              {d && <path className="curves-fit" d={d} fill="none" stroke={c} strokeWidth={2} />}
              {s.pts.map((p, i) => (
                <g key={i}>
                  {fin(p.err) && p.err > 0 && <line x1={x(p.x)} x2={x(p.x)} y1={y(p.y - p.err)} y2={y(p.y + p.err)} stroke={c} strokeWidth={1.2} />}
                  <circle cx={x(p.x)} cy={y(p.y)} r={3.6} fill={c} />
                </g>
              ))}
            </g>
          );
        })}
        <text x={W / 2} y={H + 40} fontSize={12} fontWeight="bold" textAnchor="middle">
          {spec.xLabel}
        </text>
        <text transform={`translate(${-46},${H / 2}) rotate(-90)`} fontSize={12} fontWeight="bold" textAnchor="middle">
          {spec.yLabel}
        </text>
        <g transform={`translate(${W + 18},4)`}>
          {series.map((s, k) => (
            <g key={k} transform={`translate(0,${k * 18})`}>
              <line x1={0} x2={18} y1={0} y2={0} stroke={colors[k % colors.length]} strokeWidth={2} />
              <circle cx={9} cy={0} r={3.4} fill={colors[k % colors.length]} />
              <text x={24} y={4} fontSize={11}>
                {s.name.length > 18 ? s.name.slice(0, 17) + '…' : s.name}
              </text>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
