// 0.30: the rose diagram — a histogram wrapped round a circle, with an arrow for the mean direction.

export type RoseSpec = {
  kind: 'rose';
  full: number;
  unit: string;
  series: { name: string; mean: number; length: number; bars: { from: number; to: number; count: number }[] }[];
};

const COLORS = ['#2563eb', '#e11d48', '#059669', '#d97706', '#7c3aed', '#0891b2'];
const R = 96;
const PAD = 40;

/** Zero at the top and angles running clockwise, the way a compass and a clock both read. */
function pt(cx: number, cy: number, r: number, a: number) {
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
}

export function RoseChart({ spec }: { spec: RoseSpec }) {
  const full = spec.full || 360;
  const size = (R + PAD) * 2;
  const perRow = Math.min(spec.series.length, 3);
  const rows = Math.ceil(spec.series.length / perRow);
  const width = perRow * size;
  const height = rows * size + 10;
  const ticks = full === 24 ? [0, 6, 12, 18] : full === 12 ? [0, 3, 6, 9] : [0, full / 4, full / 2, (3 * full) / 4];
  return (
    <svg className="rose-chart" xmlns="http://www.w3.org/2000/svg" width={width} height={height} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      {spec.series.map((s, i) => {
        const cx = (i % perRow) * size + size / 2;
        const cy = Math.floor(i / perRow) * size + size / 2;
        const color = COLORS[i % COLORS.length];
        const max = Math.max(1, ...s.bars.map((b) => b.count));
        return (
          <g key={s.name} className="rose-series">
            {[0.25, 0.5, 0.75, 1].map((f) => (
              <circle key={f} cx={cx} cy={cy} r={R * f} fill="none" stroke="#e6e6e6" />
            ))}
            {ticks.map((t) => {
              const a = (t / full) * 2 * Math.PI;
              const [x, y] = pt(cx, cy, R + 12, a);
              return (
                <text key={t} x={x} y={y + 3} fontSize={10} fill="#5a636c" textAnchor="middle">
                  {Number(t.toFixed(2))}
                </text>
              );
            })}
            {s.bars.map((b, k) => {
              if (!b.count) return null;
              const r = (b.count / max) * R;
              const a0 = (b.from / full) * 2 * Math.PI;
              const a1 = (b.to / full) * 2 * Math.PI;
              const [x0, y0] = pt(cx, cy, r, a0);
              const [x1, y1] = pt(cx, cy, r, a1);
              const big = a1 - a0 > Math.PI ? 1 : 0;
              return (
                <path
                  key={k}
                  className="rose-bar"
                  d={`M${cx},${cy}L${x0},${y0}A${r},${r} 0 ${big} 1 ${x1},${y1}Z`}
                  fill={color}
                  fillOpacity={0.45}
                  stroke={color}
                  strokeWidth={0.8}
                />
              );
            })}
            {(() => {
              const a = (s.mean / full) * 2 * Math.PI;
              const [x, y] = pt(cx, cy, R * Math.max(0.15, s.length), a);
              return <line className="rose-mean" x1={cx} y1={cy} x2={x} y2={y} stroke={color} strokeWidth={2.4} markerEnd="" />;
            })()}
            <circle cx={cx} cy={cy} r={2.5} fill={color} />
            <text x={cx} y={cy + R + PAD - 12} fontSize={11} fill="#333" textAnchor="middle">
              {s.name}
            </text>
            <text x={cx} y={cy - R - PAD + 16} fontSize={10} fill="#5a636c" textAnchor="middle">
              {`mean ${Number(s.mean.toFixed(1))} ${spec.unit}, R = ${s.length.toFixed(2)}`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
