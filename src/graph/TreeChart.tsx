// The picture of a decision tree, and the plain bar chart used for "which columns matter".

export type TreeNodeSpec = { depth: number; n: number; left: number | null; right: number | null; label: string; value: string };
export type TreeSpec = { kind: 'tree'; nodes: TreeNodeSpec[] };
export type BarsSpec = { kind: 'bars'; title?: string; bars: { label: string; value: number | null }[] };

const BOX_W = 132;
const BOX_H = 38;
const GAP_X = 14;
const GAP_Y = 54;

/** Boxes left to right by depth is not readable for a wide tree, so the leaves are spread along x
 *  and every parent sits above the middle of its two children. */
export function TreeChart({ spec }: { spec: TreeSpec }) {
  const nodes = spec.nodes;
  if (!nodes.length) return null;
  const x: number[] = new Array(nodes.length).fill(0);
  let next = 0;
  const place = (i: number): number => {
    const nd = nodes[i];
    if (nd.left === null || nd.right === null) {
      x[i] = next;
      next += 1;
      return x[i];
    }
    const a = place(nd.left);
    const b = place(nd.right);
    x[i] = (a + b) / 2;
    return x[i];
  };
  place(0);
  const leaves = Math.max(next, 1);
  const depth = Math.max(...nodes.map((n) => n.depth));
  const width = leaves * (BOX_W + GAP_X) + GAP_X;
  const height = (depth + 1) * (BOX_H + GAP_Y) + GAP_Y;
  const cx = (i: number) => GAP_X + BOX_W / 2 + x[i] * (BOX_W + GAP_X);
  const cy = (i: number) => GAP_Y / 2 + nodes[i].depth * (BOX_H + GAP_Y);
  return (
    <svg className="tree-chart" xmlns="http://www.w3.org/2000/svg" width={width} height={height} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      {nodes.map((nd, i) =>
        nd.left === null ? null : (
          <g key={`b${i}`}>
            {[nd.left, nd.right as number].map((c, k) => (
              <g key={k}>
                <path d={`M${cx(i)},${cy(i) + BOX_H} L${cx(i)},${cy(i) + BOX_H + GAP_Y / 2} L${cx(c)},${cy(c) - GAP_Y / 2} L${cx(c)},${cy(c)}`} fill="none" stroke="#9aa1a9" strokeWidth={1.5} />
                <text x={(cx(i) + cx(c)) / 2} y={cy(i) + BOX_H + GAP_Y / 2 - 4} fontSize={10} fill="#5a636c" textAnchor="middle">
                  {k === 0 ? 'yes' : 'no'}
                </text>
              </g>
            ))}
          </g>
        ),
      )}
      {nodes.map((nd, i) => {
        const leaf = nd.left === null;
        return (
          <g key={i} className={leaf ? 'tree-leaf' : 'tree-split'}>
            <rect x={cx(i) - BOX_W / 2} y={cy(i)} width={BOX_W} height={BOX_H} rx={5} fill={leaf ? '#e8f2ec' : '#f3f5f7'} stroke={leaf ? '#2f7d5a' : '#b7bec6'} />
            <text x={cx(i)} y={cy(i) + 16} fontSize={11} textAnchor="middle" fill="#1b2027">
              {leaf ? nd.value : clip(nd.label)}
            </text>
            <text x={cx(i)} y={cy(i) + 30} fontSize={10} textAnchor="middle" fill="#5a636c">
              {leaf ? nd.label : `n = ${nd.n}`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function clip(s: string) {
  return s.length > 22 ? `${s.slice(0, 21)}…` : s;
}

const BAR_W = 300;
const BAR_H = 20;
const LABEL_W = 110;

export function BarsChart({ spec }: { spec: BarsSpec }) {
  const bars = spec.bars.filter((b) => b.value !== null && Number.isFinite(b.value));
  if (!bars.length) return null;
  const max = Math.max(...bars.map((b) => b.value as number), 1e-9);
  const height = bars.length * (BAR_H + 8) + 34;
  return (
    <svg className="bars-chart" xmlns="http://www.w3.org/2000/svg" width={LABEL_W + BAR_W + 60} height={height} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      {spec.title && (
        <text x={LABEL_W} y={14} fontSize={11} fill="#5a636c">
          {spec.title}
        </text>
      )}
      {bars.map((b, i) => {
        const w = ((b.value as number) / max) * BAR_W;
        const y = 24 + i * (BAR_H + 8);
        return (
          <g key={i}>
            <text x={LABEL_W - 8} y={y + 14} fontSize={11} textAnchor="end" fill="#1b2027">
              {clip(b.label)}
            </text>
            <rect x={LABEL_W} y={y} width={Math.max(w, 1)} height={BAR_H} fill="#2f6fd0" />
            <text x={LABEL_W + Math.max(w, 1) + 6} y={y + 14} fontSize={10} fill="#5a636c">
              {(b.value as number).toFixed(1)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
