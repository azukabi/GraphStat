// 0.31: the picture of a treatment network — a circle of treatments, a line for every head-to-head comparison.

export type NetworkSpec = {
  kind: 'network';
  nodes: { name: string; n: number }[];
  edges: { a: string; b: string; n: number }[];
};

const R = 118;
const PAD = 86;

export function NetworkChart({ spec }: { spec: NetworkSpec }) {
  const nodes = spec.nodes ?? [];
  const size = (R + PAD) * 2;
  const cx = size / 2;
  const cy = size / 2;
  const at = new Map<string, { x: number; y: number }>();
  nodes.forEach((nd, i) => {
    const a = (i / Math.max(nodes.length, 1)) * 2 * Math.PI - Math.PI / 2;
    at.set(nd.name, { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) });
  });
  const most = Math.max(1, ...spec.edges.map((e) => e.n));
  const biggest = Math.max(1, ...nodes.map((nd) => nd.n));
  return (
    <svg className="network-chart" xmlns="http://www.w3.org/2000/svg" width={size} height={size} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      {spec.edges.map((e, i) => {
        const p = at.get(e.a);
        const q = at.get(e.b);
        if (!p || !q) return null;
        // A third of the way along, not the middle: lines that cross in the centre would stack their numbers.
        const mx = p.x + (q.x - p.x) * 0.33;
        const my = p.y + (q.y - p.y) * 0.33;
        return (
          <g key={i} className="net-edge">
            <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#94a3b8" strokeWidth={1.5 + (5 * e.n) / most} strokeLinecap="round" />
            <text x={mx} y={my - 5} textAnchor="middle" fontSize={10} fill="#64748b">{e.n}</text>
          </g>
        );
      })}
      {nodes.map((nd) => {
        const p = at.get(nd.name);
        if (!p) return null;
        const r = 9 + (11 * nd.n) / biggest;
        const out = Math.hypot(p.x - cx, p.y - cy) > 1;
        const lx = out ? p.x + ((p.x - cx) / R) * (r + 10) : p.x;
        const ly = out ? p.y + ((p.y - cy) / R) * (r + 10) : p.y;
        return (
          <g key={nd.name} className="net-node">
            <circle cx={p.x} cy={p.y} r={r} fill="#2563eb" fillOpacity={0.18} stroke="#2563eb" strokeWidth={1.6} />
            <text x={lx} y={ly} textAnchor={lx > cx + 2 ? 'start' : lx < cx - 2 ? 'end' : 'middle'} dominantBaseline={ly > cy ? 'hanging' : 'auto'} fontSize={12} fill="#111827">{nd.name}</text>
          </g>
        );
      })}
      <text x={cx} y={size - 10} textAnchor="middle" fontSize={11} fill="#64748b">
        A line is a head-to-head comparison; the number on it is how many studies made it.
      </text>
    </svg>
  );
}
