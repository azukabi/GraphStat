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

export type ControlSpec = { kind: 'control'; title?: string; labels: string[]; values: (number | null)[]; mean: number; sd: number; flags: boolean[] };

const C_W = 460;
const C_H = 230;
const C_ML = 54;
const C_MB = 44;

/** A Levey-Jennings chart: every reading against the mean and the 1, 2 and 3 SD lines. */
export function ControlChart({ spec }: { spec: ControlSpec }) {
  const vals = spec.values;
  const n = vals.length;
  if (!n || !(spec.sd > 0)) return null;
  const span = Math.max(3.6, ...vals.map((v) => (v === null ? 0 : Math.abs((v - spec.mean) / spec.sd) + 0.4)));
  const y = (v: number) => C_H / 2 - ((v - spec.mean) / spec.sd / span) * (C_H / 2);
  const x = (i: number) => (n === 1 ? C_W / 2 : (i * (C_W - 16)) / (n - 1) + 8);
  const lines: { z: number; label: string; dash?: string; color: string }[] = [
    { z: 3, label: '+3 SD', dash: '4 3', color: '#e23b52' },
    { z: 2, label: '+2 SD', dash: '4 3', color: '#ef8a2b' },
    { z: 1, label: '+1 SD', dash: '2 4', color: '#b7bec6' },
    { z: 0, label: 'Mean', color: '#2f7d5a' },
    { z: -1, label: '−1 SD', dash: '2 4', color: '#b7bec6' },
    { z: -2, label: '−2 SD', dash: '4 3', color: '#ef8a2b' },
    { z: -3, label: '−3 SD', dash: '4 3', color: '#e23b52' },
  ];
  const pts = vals.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter((p): p is string => !!p);
  const step = Math.max(1, Math.ceil(n / 12));
  return (
    <svg className="control-chart" xmlns="http://www.w3.org/2000/svg" width={C_ML + C_W + 46} height={C_H + C_MB + 16} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <g transform={`translate(${C_ML},8)`}>
        {lines.map((l) => (
          <g key={l.z}>
            <line x1={0} x2={C_W} y1={y(spec.mean + l.z * spec.sd)} y2={y(spec.mean + l.z * spec.sd)} stroke={l.color} strokeDasharray={l.dash} strokeWidth={l.z === 0 ? 1.4 : 1} />
            <text x={C_W + 4} y={y(spec.mean + l.z * spec.sd) + 4} fontSize={10} fill={l.color}>
              {l.label}
            </text>
            <text x={-6} y={y(spec.mean + l.z * spec.sd) + 4} fontSize={10} textAnchor="end" fill="#5a636c">
              {(spec.mean + l.z * spec.sd).toPrecision(4)}
            </text>
          </g>
        ))}
        <polyline points={pts.join(' ')} fill="none" stroke="#2f6fd0" strokeWidth={1.4} />
        {vals.map((v, i) =>
          v === null ? null : (
            <circle key={i} className={spec.flags[i] ? 'qc-flag' : 'qc-point'} cx={x(i)} cy={y(v)} r={spec.flags[i] ? 4.5 : 3} fill={spec.flags[i] ? '#e23b52' : '#2f6fd0'} />
          ),
        )}
        {spec.labels.map((t, i) =>
          i % step ? null : (
            <text key={i} x={x(i)} y={C_H + 14} fontSize={9} textAnchor="end" fill="#5a636c" transform={`rotate(-45 ${x(i)} ${C_H + 14})`}>
              {t}
            </text>
          ),
        )}
      </g>
    </svg>
  );
}

export type LikertSpec = { kind: 'likert'; label?: string; levels: string[]; items: { label: string; values: number[] }[] };

const LIKERT_COLORS = ['#d62828', '#f4813f', '#b9b9b9', '#4895ef', '#1b4ed8'];

/** A ramp of the right length: strong disagree on the left, strong agree on the right, grey in the middle. */
function likertRamp(k: number): string[] {
  if (k <= 1) return ['#4895ef'];
  if (k <= 5) return [0, 1, 2, 3, 4].filter((i) => i < 5).slice(0, k).map((i) => LIKERT_COLORS[Math.round((i * 4) / (k - 1))]);
  const out: string[] = [];
  for (let i = 0; i < k; i += 1) {
    const t = i / (k - 1);
    const warm = t < 0.5;
    const u = warm ? 1 - t * 2 : (t - 0.5) * 2;
    const c = warm ? [214, 40, 40] : [27, 78, 216];
    const g = [185, 185, 185];
    out.push(`rgb(${c.map((v, j) => Math.round(g[j] + (v - g[j]) * u)).join(',')})`);
  }
  return out;
}

/** Each question is one bar, centred on the middle of the scale: unfavourable answers run left of
 *  the line, favourable ones right, and a middle level straddles it. */
export function LikertChart({ spec }: { spec: LikertSpec }) {
  const items = spec.items.filter((it) => it.values.some((v) => Number.isFinite(v)));
  if (!items.length) return null;
  const k = spec.levels.length;
  const colors = likertRamp(k);
  const mid = (k - 1) / 2;
  // How far the longest bar reaches either side of the line.
  const offsets = items.map((it) => {
    let left = 0;
    for (let i = 0; i < k; i += 1) {
      const v = it.values[i] ?? 0;
      if (i < mid) left += v;
      else if (i === mid) left += v / 2;
    }
    return left;
  });
  const totals = items.map((it) => it.values.reduce((a, b) => a + (b || 0), 0));
  const leftMax = Math.max(...offsets, 1);
  const rightMax = Math.max(...items.map((_it, i) => totals[i] - offsets[i]), 1);
  const span = Math.max(leftMax, rightMax);
  const half = 230;
  const labelW = 150;
  const rowH = 24;
  const top = 44;
  const height = top + items.length * rowH + 30;
  const zero = labelW + half;
  const px = (pct: number) => (pct / span) * half;
  const ticks = [-100, -75, -50, -25, 0, 25, 50, 75, 100].filter((t) => Math.abs(t) <= span + 1e-9);
  return (
    <svg className="likert-chart" xmlns="http://www.w3.org/2000/svg" width={labelW + half * 2 + 30} height={height} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      {spec.levels.map((lv, i) => (
        <g key={`key-${lv}`}>
          <rect x={labelW + i * 56} y={6} width={10} height={10} fill={colors[i]} />
          <text x={labelW + i * 56 + 14} y={15} fontSize={10} fill="#333">{lv}</text>
        </g>
      ))}
      {ticks.map((t) => (
        <g key={`tick-${t}`}>
          <line x1={zero + px(t)} y1={top - 6} x2={zero + px(t)} y2={top + items.length * rowH} stroke={t === 0 ? '#555' : '#e6e6e6'} strokeWidth={t === 0 ? 1.2 : 1} />
          <text x={zero + px(t)} y={top + items.length * rowH + 14} fontSize={9} fill="#5a636c" textAnchor="middle">{Math.abs(t)}</text>
        </g>
      ))}
      {items.map((it, r) => {
        let x = zero - px(offsets[r]);
        const y = top + r * rowH + 3;
        return (
          <g key={it.label}>
            <text x={labelW - 8} y={y + 12} fontSize={10} fill="#333" textAnchor="end">{it.label}</text>
            {it.values.map((v, i) => {
              const w = px(v || 0);
              const rect = <rect key={`${it.label}-${i}`} x={x} y={y} width={Math.max(0, w)} height={rowH - 8} fill={colors[i]} />;
              x += w;
              return rect;
            })}
          </g>
        );
      })}
      <text x={labelW} y={height - 4} fontSize={10} fill="#5a636c">{spec.label ?? 'Answers (%)'}</text>
    </svg>
  );
}
