import { scaleSqrt } from 'd3-scale';
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { Frame, Grid, XAxisNumeric, YAxis, frameStyle, makeScale, tickFormatter, xLabelBand, yAxisMargin } from './axes';
import { GraphTitle, PageBg } from './parts';

/** Which variables a bubble plot uses: positions in the table's data sets. */
export interface BubbleSpec {
  x: number;
  y: number;
  size: number | null;
  color: number | null;
  maxSize?: number;
  colorLow?: string;
  colorHigh?: string;
}

export function bubbleSpec(g: Graph, table: DataTable): BubbleSpec {
  const n = table.dataSets.length;
  const b = g.bubble ?? { x: 0, y: 1, size: n > 2 ? 2 : null, color: n > 3 ? 3 : null };
  const fix = (i: number | null) => (i === null || i < 0 || i >= n ? null : i);
  return { ...b, x: fix(b.x) ?? 0, y: fix(b.y) ?? Math.min(1, n - 1), size: fix(b.size), color: fix(b.color) };
}

function mix(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Bubble plot from a multiple variables table: X, Y, bubble area and colour each from a column. */
export function BubbleGraph({ graph, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const g = graph;
  const ev = events;
  const b = bubbleSpec(g, table);
  const col = (i: number | null) => (i === null ? [] : table.dataSets[i]?.sub[0] ?? []);
  const xs = col(b.x);
  const ys = col(b.y);
  const ss = col(b.size);
  const cs = col(b.color);
  const rows: { x: number; y: number; s: number | null; c: number | null; r: number }[] = [];
  for (let r = 0; r < table.rowCount; r++) {
    const x = xs[r];
    const y = ys[r];
    if (typeof x !== 'number' || typeof y !== 'number') continue;
    const s = ss[r];
    const c = cs[r];
    rows.push({ x, y, s: typeof s === 'number' ? s : null, c: typeof c === 'number' ? c : null, r });
  }
  const H = g.plotHeight;
  const W = g.plotWidth ?? 380;
  const X = makeScale(g.x, rows.map((p) => p.x), [0, W], false);
  const Y = makeScale(g.y, rows.map((p) => p.y), [H, 0], false);
  const fx = tickFormatter(g.x, X.ticks, X.log);
  const fy = tickFormatter(g.y, Y.ticks, Y.log);
  const px = (v: number) => X.s(v) as number;
  const py = (v: number) => Y.s(v) as number;
  const sizes = rows.map((p) => p.s).filter((v): v is number => v !== null && v >= 0);
  const maxR = b.maxSize ?? 22;
  const rad = scaleSqrt().domain([0, Math.max(1e-12, ...sizes)]).range([0, maxR]);
  const colors = rows.map((p) => p.c).filter((v): v is number => v !== null);
  const [cLo, cHi] = colors.length ? [Math.min(...colors), Math.max(...colors)] : [0, 1];
  const lowC = b.colorLow ?? '#cfe0f3';
  const highC = b.colorHigh ?? '#1f4e8c';
  const fill = (c: number | null) => (c === null ? g.formats[table.dataSets[b.y]?.id]?.color ?? '#0057ff' : mix(lowC, highC, cHi > cLo ? (c - cLo) / (cHi - cLo) : 0.5));
  const name = (i: number | null) => (i === null ? '' : table.dataSets[i]?.title ?? '');
  const xAxis = { ...g.x, title: g.x.title || name(b.x) };
  const yAxis = { ...g.y, title: g.y.title || name(b.y) };
  const fsx = frameStyle(g);
  const ml = yAxisMargin(yAxis, Y.ticks.map(fy), g);
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 : 16;
  const mb = fsx.offset + xLabelBand(xAxis, X.ticks.map(fx)) + (xAxis.title ? xAxis.titleSize * 1.8 : 0) + 8;
  const keyW = b.size !== null || b.color !== null ? 120 : 16;
  const width = Math.round(ml + W + keyW);
  const height = Math.round(mt + H + mb);
  const sizeKey = sizes.length ? [Math.max(...sizes), Math.max(...sizes) / 4].map((v) => +v.toPrecision(2)) : [];
  // Largest bubbles first so small ones stay visible on top.
  const order = [...rows].sort((a, c) => (c.s ?? 0) - (a.s ?? 0));
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }} className="bubble-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={ev ? () => ev.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        <defs>
          <clipPath id={`clip-${g.id}`}>
            <rect x={-maxR} y={-maxR} width={W + 2 * maxR} height={H + 2 * maxR} />
          </clipPath>
        </defs>
        <Grid g={g} W={W} H={H} x={{ ticks: X.ticks, minors: X.minors, p: px }} y={{ ticks: Y.ticks, minors: Y.minors, p: py }} />
        <Frame g={g} W={W} H={H} />
        <YAxis g={g} axis={yAxis} H={H} W={W} sc={Y} fmt={fy} ml={ml} onAxis={ev ? () => ev.onAxis?.('y') : undefined} />
        <XAxisNumeric g={g} axis={xAxis} H={H} W={W} sc={X} fmt={fx} onAxis={ev ? () => ev.onAxis?.('x') : undefined} />
        <g clipPath={`url(#clip-${g.id})`}>
          {order.map((p) => (
            <circle key={p.r} className="bubble" cx={px(p.x)} cy={py(p.y)} r={b.size === null ? 5 : Math.max(1.5, rad(Math.max(0, p.s ?? 0)))} fill={fill(p.c)} fillOpacity={0.72} stroke="#fff" strokeWidth={0.8} />
          ))}
        </g>
        <g transform={`translate(${W + 18},4)`} fontSize={10}>
          {b.size !== null && (
            <g className="bubble-size-key">
              <text fontWeight="bold">{name(b.size)}</text>
              {sizeKey.map((v, i) => (
                <g key={i} transform={`translate(${maxR},${16 + maxR + i * (2 * maxR + 6)})`}>
                  <circle r={Math.max(1.5, rad(v))} fill="none" stroke="#666" />
                  <text x={maxR + 4} y={4}>
                    {v}
                  </text>
                </g>
              ))}
            </g>
          )}
          {b.color !== null && (
            <g className="bubble-color-key" transform={`translate(0,${b.size !== null ? 30 + 4 * maxR + 12 : 0})`}>
              <text fontWeight="bold">{name(b.color)}</text>
              <defs>
                <linearGradient id={`bg-${g.id}`} x1="0" x2="0" y1="1" y2="0">
                  <stop offset="0" stopColor={lowC} />
                  <stop offset="1" stopColor={highC} />
                </linearGradient>
              </defs>
              <rect x={0} y={8} width={12} height={70} fill={`url(#bg-${g.id})`} />
              <text x={16} y={16}>
                {+cHi.toPrecision(3)}
              </text>
              <text x={16} y={78}>
                {+cLo.toPrecision(3)}
              </text>
            </g>
          )}
        </g>
        {rows.length === 0 && (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill="#888">
            Choose X and Y variables that have values
          </text>
        )}
      </g>
    </svg>
  );
}
