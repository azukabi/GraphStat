// 0.31: two graphs for three columns at once.
//  - The ternary plot: three parts that add up to a whole, each point inside a triangle.
//  - The 3D scatter: three measurements, turned and tilted. It is for looking at the data while
//    you explore; a figure for a paper is safer as a scatterplot matrix or two plain scatters,
//    because perspective makes points nearer the viewer look larger.
import { useState } from 'react';
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { GraphTitle, PageBg } from './parts';
import { schemeById } from './schemes';

export interface ThreeSpec {
  a: number;
  b: number;
  c: number;
  /** A text column that colours the points, or -1 for none. */
  group: number;
  rotate: number;
  tilt: number;
  size: number;
  showGrid: boolean;
}

const isText = (t: DataTable, i: number) => !!t.dataSets[i]?.text?.some((x) => x);
const numAt = (t: DataTable, col: number, row: number): number | null => {
  const v = t.dataSets[col]?.sub[0]?.[row];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

export function threeSpec(g: Graph, table: DataTable): ThreeSpec {
  const nums = table.dataSets.map((_, i) => i).filter((i) => !isText(table, i));
  const texts = table.dataSets.map((_, i) => i).filter((i) => isText(table, i));
  const s = g.three;
  const n = table.dataSets.length;
  const ok = (i: number | undefined, d: number) => (typeof i === 'number' && i >= -1 && i < n ? i : d);
  return {
    a: ok(s?.a, nums[0] ?? 0),
    b: ok(s?.b, nums[1] ?? 1),
    c: ok(s?.c, nums[2] ?? 2),
    group: ok(s?.group, texts[0] ?? -1),
    rotate: s?.rotate ?? 35,
    tilt: s?.tilt ?? 25,
    size: s?.size ?? 6,
    showGrid: s?.showGrid ?? true,
  };
}

function Empty({ text }: { text: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={380} height={120}>
      <rect width={380} height={120} fill="#fff" />
      <text x={190} y={64} textAnchor="middle" fontSize={13} fill="#888">
        {text}
      </text>
    </svg>
  );
}

interface Row {
  a: number;
  b: number;
  c: number;
  group: string;
  row: number;
}

function rowsOf(table: DataTable, s: ThreeSpec): Row[] {
  const out: Row[] = [];
  for (let r = 0; r < table.rowCount; r += 1) {
    const a = numAt(table, s.a, r);
    const b = numAt(table, s.b, r);
    const c = numAt(table, s.c, r);
    if (a === null || b === null || c === null) continue;
    const g = s.group >= 0 ? table.dataSets[s.group]?.text?.[r] ?? '' : '';
    out.push({ a, b, c, group: g ?? '', row: r });
  }
  return out;
}

function groupColors(rows: Row[], g: Graph): { names: string[]; color: (name: string) => string } {
  const names = [...new Set(rows.map((r) => r.group))].filter((x) => x !== '');
  const palette = schemeById(g.colorScheme).colors;
  const color = (name: string) => {
    const i = names.indexOf(name);
    return i < 0 ? palette[0] : palette[i % palette.length];
  };
  return { names, color };
}

/** Three parts of a whole: each point sits where its three shares put it inside the triangle. */
export function TernaryGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const s = threeSpec(g, table);
  const rows = rowsOf(table, s).filter((r) => r.a + r.b + r.c > 0);
  if (rows.length < 1) return <Empty text="A ternary plot needs three columns of numbers that add up to a whole" />;
  const side = Math.max(240, (g.plotWidth ?? 420) as number);
  const h = (side * Math.sqrt(3)) / 2;
  // Room under the title for the name of the top corner.
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 20) + g.y.titleSize + 8;
  const pad = 44;
  const width = side + pad * 2 + 120;
  const height = mt + h + pad * 1.4;
  const { names, color } = groupColors(rows, g);
  // a at the top, b bottom right, c bottom left.
  const at = (a: number, b: number, c: number) => {
    const t = a + b + c;
    const A = a / t;
    const B = b / t;
    const x = pad + (B + A / 2) * side;
    const y = mt + h - A * h;
    return { x, y };
  };
  const titles = [s.a, s.b, s.c].map((i) => table.dataSets[i]?.title ?? '');
  const grid = s.showGrid
    ? [0.2, 0.4, 0.6, 0.8].flatMap((f, k) => {
        const lines = [
          [at(f, 1 - f, 0), at(f, 0, 1 - f)],
          [at(0, f, 1 - f), at(1 - f, f, 0)],
          [at(1 - f, 0, f), at(0, 1 - f, f)],
        ];
        return lines.map(([p, q], j) => <line key={`g${k}-${j}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={g.gridColor ?? '#dde2e9'} strokeWidth={0.8} />);
      })
    : [];
  const corners = [at(1, 0, 0), at(0, 1, 0), at(0, 0, 1)];

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="ternary-graph"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fontFamily={`${g.font}, Helvetica, sans-serif`}
      fill={g.textColor ?? undefined}
    >
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={pad + side / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      {grid}
      <polygon points={corners.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={g.axisColor ?? '#333'} strokeWidth={g.axisWidth ?? 1.2} />
      <text x={corners[0].x} y={corners[0].y - 10} textAnchor="middle" fontSize={g.y.titleSize}>
        {titles[0]}
      </text>
      <text x={corners[1].x + 6} y={corners[1].y + 18} textAnchor="middle" fontSize={g.y.titleSize}>
        {titles[1]}
      </text>
      <text x={corners[2].x - 6} y={corners[2].y + 18} textAnchor="middle" fontSize={g.y.titleSize}>
        {titles[2]}
      </text>
      {rows.map((r, i) => {
        const p = at(r.a, r.b, r.c);
        return <circle key={i} className="tern-point" cx={p.x} cy={p.y} r={s.size / 2} fill={color(r.group)} fillOpacity={0.85} stroke="#ffffff" strokeWidth={0.6} />;
      })}
      {names.map((n, i) => (
        <g key={n} transform={`translate(${pad + side + 24},${mt + 14 + i * 18})`}>
          <circle cx={0} cy={-4} r={4} fill={color(n)} />
          <text x={12} y={0} fontSize={12}>
            {n}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** Turn a point by the azimuth and tilt, and flatten it onto the page. */
export function project(x: number, y: number, z: number, rotate: number, tilt: number): { px: number; py: number; depth: number } {
  const ar = (rotate * Math.PI) / 180;
  const tr = (tilt * Math.PI) / 180;
  const x1 = x * Math.cos(ar) - y * Math.sin(ar);
  const y1 = x * Math.sin(ar) + y * Math.cos(ar);
  return { px: x1, py: -(y1 * Math.sin(tr)) + z * Math.cos(tr), depth: y1 * Math.cos(tr) + z * Math.sin(tr) };
}

/** Three measurements at once, turned and tilted. Drag it to look from another side. */
export function Scatter3D({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const s = threeSpec(g, table);
  const [spin, setSpin] = useState<{ rotate: number; tilt: number } | null>(null);
  const rotate = spin?.rotate ?? s.rotate;
  const tilt = spin?.tilt ?? s.tilt;
  const rows = rowsOf(table, s);
  if (rows.length < 2) return <Empty text="A 3D scatter needs three columns of numbers" />;
  const W = Math.max(260, (g.plotWidth ?? 420) as number);
  const H = Math.round(W * 0.8);
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 20;
  const width = W + 150;
  const height = mt + H + 40;
  const { names, color } = groupColors(rows, g);
  const span = (vals: number[]) => {
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return { lo, k: hi - lo || 1 };
  };
  const sa = span(rows.map((r) => r.a));
  const sb = span(rows.map((r) => r.b));
  const sc = span(rows.map((r) => r.c));
  const unit = (v: number, sp: { lo: number; k: number }) => (v - sp.lo) / sp.k - 0.5;
  const pts = rows.map((r) => {
    const p = project(unit(r.a, sa), unit(r.b, sb), unit(r.c, sc), rotate, tilt);
    return { ...p, row: r };
  });
  // The box's corners, so the drawing keeps the same scale whichever way it is turned.
  const box: { x: number; y: number; z: number }[] = [];
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) box.push({ x, y, z });
  const boxP = box.map((b) => project(b.x, b.y, b.z, rotate, tilt));
  const all = [...pts, ...boxP];
  const xs = all.map((p) => p.px);
  const ys = all.map((p) => p.py);
  const k = Math.min(W / (Math.max(...xs) - Math.min(...xs) || 1), H / (Math.max(...ys) - Math.min(...ys) || 1)) * 0.86;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const sx = (p: { px: number }) => (p.px - cx) * k + W / 2 + 20;
  const sy = (p: { py: number }) => (p.py - cy) * k + mt + H / 2;
  const edges: [number, number][] = [
    [0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7],
  ];
  const depthMin = Math.min(...pts.map((p) => p.depth));
  const depthMax = Math.max(...pts.map((p) => p.depth));
  const sorted = [...pts].sort((p, q) => p.depth - q.depth);
  const titles = [s.a, s.b, s.c].map((i) => table.dataSets[i]?.title ?? '');

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const r0 = rotate;
    const t0 = tilt;
    const move = (ev: PointerEvent) => setSpin({ rotate: r0 + (ev.clientX - x0) * 0.6, tilt: Math.max(-85, Math.min(85, t0 + (ev.clientY - y0) * 0.4)) });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="scatter3d"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fontFamily={`${g.font}, Helvetica, sans-serif`}
      fill={g.textColor ?? undefined}
      onPointerDown={events ? onDown : undefined}
      style={events ? { cursor: 'grab' } : undefined}
    >
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={W / 2 + 20} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g className="box">
        {edges.map(([i, j], n) => (
          <line key={n} x1={sx(boxP[i])} y1={sy(boxP[i])} x2={sx(boxP[j])} y2={sy(boxP[j])} stroke={g.gridColor ?? '#c9d1db'} strokeWidth={0.9} />
        ))}
      </g>
      {sorted.map((p, i) => {
        // Nearer points are drawn a little larger and more solid, which is what makes the depth read.
        const t = depthMax === depthMin ? 0.5 : (p.depth - depthMin) / (depthMax - depthMin);
        return (
          <circle
            key={i}
            className="pt3d"
            cx={sx(p)}
            cy={sy(p)}
            r={(s.size / 2) * (0.7 + 0.6 * t)}
            fill={color(p.row.group)}
            fillOpacity={0.55 + 0.4 * t}
            stroke="#ffffff"
            strokeWidth={0.5}
          />
        );
      })}
      <text x={20} y={mt + H + 26} fontSize={11} className="three-axes">
        {titles[0]} × {titles[1]} × {titles[2]} — drag to turn it
      </text>
      {names.map((n, i) => (
        <g key={n} transform={`translate(${W + 46},${mt + 14 + i * 18})`}>
          <circle cx={0} cy={-4} r={4} fill={color(n)} />
          <text x={12} y={0} fontSize={12}>
            {n}
          </text>
        </g>
      ))}
    </svg>
  );
}
