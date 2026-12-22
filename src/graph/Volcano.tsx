import { scaleLinear } from 'd3-scale';
import { placeLabels } from './labelPlace';
import { tickLabel } from '../model/format';

export interface VolcanoPoint {
  row: string;
  diff: number;
  p: number;
  disc: boolean;
}

/** Difference against -log10(P), one point per row. Discoveries are filled and labelled. */
export function Volcano({ points, xTitle = 'Difference' }: { points: VolcanoPoint[]; xTitle?: string }) {
  const W = 420;
  const H = 300;
  const ml = 56;
  const mt = 16;
  const mb = 48;
  const mr = 24;
  const pts = points.filter((p) => Number.isFinite(p.diff) && p.p > 0);
  const xmax = Math.max(1e-9, ...pts.map((p) => Math.abs(p.diff)));
  const ymax = Math.max(1, ...pts.map((p) => -Math.log10(p.p)));
  const x = scaleLinear().domain([-xmax, xmax]).range([0, W]).nice(6);
  const y = scaleLinear().domain([0, ymax]).range([H, 0]).nice(6);
  const xt = x.ticks(6);
  const yt = y.ticks(6);
  const xs = xt.length > 1 ? xt[1] - xt[0] : 1;
  const ys = yt.length > 1 ? yt[1] - yt[0] : 1;
  return (
    <svg className="volcano" xmlns="http://www.w3.org/2000/svg" width={ml + W + mr} height={mt + H + mb} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform={`translate(${ml},${mt})`}>
        <line x1={0} x2={0} y1={0} y2={H} stroke="#222" />
        <line x1={0} x2={W} y1={H} y2={H} stroke="#222" />
        <line x1={x(0)} x2={x(0)} y1={0} y2={H} stroke="#c8ccd2" strokeDasharray="4 3" />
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
            <line x1={x(t)} x2={x(t)} y1={H} y2={H + 5} stroke="#222" />
            <text x={x(t)} y={H + 18} fontSize={11} textAnchor="middle">
              {tickLabel(t, xs, null)}
            </text>
          </g>
        ))}
        <text x={W / 2} y={H + 38} fontSize={12} fontWeight="bold" textAnchor="middle">
          {xTitle}
        </text>
        <text transform={`translate(${-42},${H / 2}) rotate(-90)`} fontSize={12} fontWeight="bold" textAnchor="middle">
          -log10(P value)
        </text>
        {pts.map((p, i) => (
          <g key={i}>
            <circle cx={x(p.diff)} cy={y(-Math.log10(p.p))} r={4} fill={p.disc ? (p.diff < 0 ? '#0057ff' : '#ff1e56') : '#fff'} stroke={p.disc ? (p.diff < 0 ? '#0057ff' : '#ff1e56') : '#9aa4b2'} strokeWidth={1.2}>
              <title>{`${p.row}: difference ${p.diff.toPrecision(4)}, P = ${p.p.toPrecision(3)}`}</title>
            </circle>
          </g>
        ))}
        <g className="volcano-labels">
          {placeLabels(
            pts.filter((p) => p.disc).map((p) => ({ x: x(p.diff), y: y(-Math.log10(p.p)), text: String(p.row), r: 4, priority: -Math.log10(p.p) })),
            { width: W, height: H },
            { points: pts.map((p) => ({ x: x(p.diff), y: y(-Math.log10(p.p)), r: 4 })), max: 40 },
          ).map((l, i) => (
            <g key={i}>
              {l.leader && <line x1={l.leader.x1} y1={l.leader.y1} x2={l.leader.x2} y2={l.leader.y2} stroke="#9aa4b2" strokeWidth={0.7} />}
              <text x={l.x} y={l.y} fontSize={10} textAnchor={l.anchor}>
                {l.text}
              </text>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
