// 0.33: the picture of a path model — a box for each column, an arrow for each path, the coefficient on it.

export type PathSpec = {
  kind: 'path';
  nodes: { name: string; col: number; row: number }[];
  edges: { from: string; to: string; label: string; strong?: boolean }[];
  note?: string;
};

const BOX_W = 128;
const BOX_H = 40;
const GAP_X = 70;
const GAP_Y = 96;
const PAD = 24;

export function PathChart({ spec }: { spec: PathSpec }) {
  const nodes = spec.nodes ?? [];
  if (!nodes.length) return null;
  const cols = Math.max(...nodes.map((n) => n.col)) + 1;
  const rows = Math.max(...nodes.map((n) => n.row)) + 1;
  const width = PAD * 2 + cols * BOX_W + (cols - 1) * GAP_X;
  const height = PAD * 2 + rows * BOX_H + (rows - 1) * GAP_Y + 22;
  const at = new Map<string, { x: number; y: number }>();
  nodes.forEach((nd) => {
    at.set(nd.name, { x: PAD + nd.col * (BOX_W + GAP_X), y: PAD + nd.row * (BOX_H + GAP_Y) });
  });
  // The arrow leaves the side of one box nearest the other and lands on the matching side.
  const edge = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const ac = { x: a.x + BOX_W / 2, y: a.y + BOX_H / 2 };
    const bc = { x: b.x + BOX_W / 2, y: b.y + BOX_H / 2 };
    const from = { x: ac.x, y: ac.y };
    const to = { x: bc.x, y: bc.y };
    if (Math.abs(bc.x - ac.x) > BOX_W / 2) {
      from.x = bc.x > ac.x ? a.x + BOX_W : a.x;
      to.x = bc.x > ac.x ? b.x : b.x + BOX_W;
      from.y = ac.y;
      to.y = bc.y;
    } else {
      from.y = bc.y > ac.y ? a.y + BOX_H : a.y;
      to.y = bc.y > ac.y ? b.y : b.y + BOX_H;
    }
    return { from, to };
  };
  return (
    <svg className="spec-chart path-chart" xmlns="http://www.w3.org/2000/svg" width={width} height={height} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <defs>
        <marker id="pathArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#475569" />
        </marker>
      </defs>
      {(spec.edges ?? []).map((e, i) => {
        const a = at.get(e.from);
        const b = at.get(e.to);
        if (!a || !b) return null;
        const { from, to } = edge(a, b);
        const mx = (from.x + to.x) / 2;
        const my = (from.y + to.y) / 2;
        return (
          <g key={i} className="path-edge">
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#475569" strokeWidth={e.strong ? 2.4 : 1.2} markerEnd="url(#pathArrow)" />
            <text x={mx} y={my - 5} textAnchor="middle" fontSize={11} fontWeight={e.strong ? 700 : 400} fill="#0f172a" stroke="#fff" strokeWidth={3} paintOrder="stroke">
              {e.label}
            </text>
          </g>
        );
      })}
      {nodes.map((nd) => {
        const p = at.get(nd.name);
        if (!p) return null;
        return (
          <g key={nd.name} className="path-node">
            <rect x={p.x} y={p.y} width={BOX_W} height={BOX_H} rx={7} fill="#eff6ff" stroke="#2563eb" strokeWidth={1.6} />
            <text x={p.x + BOX_W / 2} y={p.y + BOX_H / 2 + 4} textAnchor="middle" fontSize={12} fill="#0f172a">
              {nd.name.length > 18 ? `${nd.name.slice(0, 17)}…` : nd.name}
            </text>
          </g>
        );
      })}
      {spec.note ? (
        <text x={width / 2} y={height - 6} textAnchor="middle" fontSize={11} fill="#64748b">
          {spec.note}
        </text>
      ) : null}
    </svg>
  );
}
