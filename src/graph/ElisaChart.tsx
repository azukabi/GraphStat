// Standard curve of a plate assay (0.24): the standards, the fitted curve and each sample read off
// it, on a log concentration axis for the logistic and log-log curves.
import { scaleLinear, scaleLog } from 'd3-scale';
import { tickLabel } from '../model/format';

export type ElisaCurveSpec = {
  kind: 'elisaCurve';
  log: boolean;
  xLabel: string;
  yLabel: string;
  curve: { x: (number | null)[]; y: (number | null)[] };
  standards: { x: number | null; y: number | null }[];
  samples: { x: number | null; y: number | null; name: string; flag?: boolean }[];
};

const W = 420;
const H = 300;
const ML = 62;
const MT = 16;
const MB = 50;
const MR = 130;
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function ElisaCurveChart({ spec }: { spec: ElisaCurveSpec }) {
  const cx = spec.curve.x.map((v, i) => [v, spec.curve.y[i]] as const).filter((p): p is readonly [number, number] => fin(p[0]) && fin(p[1]) && (!spec.log || p[0] > 0));
  const std = spec.standards.filter((p) => fin(p.x) && fin(p.y) && (!spec.log || (p.x as number) > 0)) as { x: number; y: number }[];
  const smp = spec.samples.filter((p) => fin(p.x) && fin(p.y) && (!spec.log || (p.x as number) > 0)) as { x: number; y: number; name: string }[];
  const xs = [...cx.map((p) => p[0]), ...std.map((p) => p.x), ...smp.map((p) => p.x)];
  const ys = [...cx.map((p) => p[1]), ...std.map((p) => p.y), ...spec.samples.filter((p) => fin(p.y)).map((p) => p.y as number)];
  if (!xs.length || !ys.length) return null;
  const ylo = Math.min(0, ...ys);
  const yhi = Math.max(...ys);
  const y = scaleLinear().domain([ylo, yhi + (yhi - ylo) * 0.06]).range([H, 0]).nice(6);
  const xlo = Math.min(...xs);
  const xhi = Math.max(...xs);
  const x = spec.log ? scaleLog().domain([xlo / 1.4, xhi * 1.4]).range([0, W]) : scaleLinear().domain([Math.min(0, xlo), xhi]).range([0, W]).nice(6);
  const yt = y.ticks(6);
  const ystep = yt.length > 1 ? yt[1] - yt[0] : 1;
  const decades = (x.ticks(12) as number[]).filter((t) => Math.abs(Math.log10(t) - Math.round(Math.log10(t))) < 1e-9);
  const xt = spec.log ? (decades.length >= 3 ? decades : (x.ticks(12) as number[]).filter((t) => /^[125]/.test(t.toExponential()))) : (x.ticks(6) as number[]);
  const xstep = xt.length > 1 ? xt[1] - xt[0] : 1;
  const d = cx.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const flagged = spec.samples.filter((p) => p.flag && fin(p.y));
  return (
    <svg className="elisa-chart" xmlns="http://www.w3.org/2000/svg" width={ML + W + MR} height={MT + H + MB} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform={`translate(${ML},${MT})`}>
        <line x1={0} x2={0} y1={0} y2={H} stroke="#222" />
        <line x1={0} x2={W} y1={H} y2={H} stroke="#222" />
        {yt.map((t) => (
          <g key={`y${t}`}>
            <line x1={-5} x2={0} y1={y(t)} y2={y(t)} stroke="#222" />
            <text x={-8} y={y(t) + 4} fontSize={11} textAnchor="end">
              {tickLabel(t, ystep, null)}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <g key={`x${t}`}>
            <line x1={x(t)} x2={x(t)} y1={H} y2={H + 5} stroke="#222" />
            <text x={x(t)} y={H + 18} fontSize={11} textAnchor="middle">
              {spec.log ? (t >= 1 ? String(t) : t.toPrecision(1)) : tickLabel(t, xstep, null)}
            </text>
          </g>
        ))}
        <text x={W / 2} y={H + 40} fontSize={12} fontWeight="bold" textAnchor="middle">
          {spec.xLabel}
          {spec.log ? ' (log scale)' : ''}
        </text>
        <text transform={`translate(${-46},${H / 2}) rotate(-90)`} fontSize={12} fontWeight="bold" textAnchor="middle">
          {spec.yLabel}
        </text>
        <path className="elisa-fit" d={d} fill="none" stroke="#1b1b3a" strokeWidth={2} />
        {std.map((p, i) => (
          <circle key={`s${i}`} className="elisa-std" cx={x(p.x)} cy={y(p.y)} r={4} fill="#0057ff" />
        ))}
        {smp.map((p, i) => (
          <g key={`u${i}`} className="elisa-sample">
            <title>{p.name}</title>
            <path d={`M${x(p.x)},${y(p.y) - 5}l5,5l-5,5l-5,-5z`} fill="#ff1e56" fillOpacity={0.85} />
          </g>
        ))}
        {flagged.map((p, i) => (
          <g key={`f${i}`} className="elisa-flag">
            <title>{p.name}: outside the standards</title>
            <line x1={0} x2={W} y1={y(p.y as number)} y2={y(p.y as number)} stroke="#ff8a00" strokeDasharray="3 3" strokeWidth={1} />
          </g>
        ))}
        <g transform={`translate(${W + 14},8)`} fontSize={11}>
          <circle cx={5} cy={0} r={4} fill="#0057ff" />
          <text x={14} y={4}>Standards</text>
          <path d="M5,13l5,5l-5,5l-5,-5z" fill="#ff1e56" />
          <text x={14} y={22}>Samples</text>
          <line x1={0} x2={10} y1={36} y2={36} stroke="#1b1b3a" strokeWidth={2} />
          <text x={14} y={40}>Fitted curve</text>
          {flagged.length > 0 && (
            <>
              <line x1={0} x2={10} y1={54} y2={54} stroke="#ff8a00" strokeDasharray="3 3" />
              <text x={14} y={58}>Out of range</text>
            </>
          )}
        </g>
      </g>
    </svg>
  );
}
