// 0.28 graphs: the contour plot and the surface plot, both from three columns (two positions and
// a value), and the stacked area graph for XY tables.
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { makeScale, tickFormatter } from './axes';
import { GraphTitle, PageBg } from './parts';
import { heatColor } from './heat';
import { contourSegments, fieldFrom, levelsFor, stackSeries, surfaceQuads, type Field } from './surface';
import { xyPoints } from './XYGraph';
import { schemeById } from './schemes';

export interface SurfaceSpec {
  x: number;
  y: number;
  value: number;
  /** Colour map, as on heat maps. */
  map: string;
  /** How many contour levels to aim for. */
  levels: number;
  /** Fill between the lines, not only draw them. */
  filled: boolean;
  /** Write the value on the lines. */
  labels: boolean;
  /** Surface: the angle it is turned through, and how far it is tilted. */
  rotate: number;
  tilt: number;
  /** Surface: how much the height is stretched. */
  height: number;
  /** Surface: draw the edges of the facets. */
  mesh: boolean;
}

const isText = (t: DataTable, i: number) => !!t.dataSets[i]?.text?.some((x) => x);

/** Which columns and settings the plot uses: by default the first three number columns. */
export function surfaceSpec(g: Graph, table: DataTable): SurfaceSpec {
  const nums = table.dataSets.map((_, i) => i).filter((i) => !isText(table, i));
  const s = g.surface;
  const n = table.dataSets.length;
  const ok = (i: number | undefined, d: number) => (typeof i === 'number' && i >= 0 && i < n ? i : d);
  return {
    x: ok(s?.x, nums[0] ?? 0),
    y: ok(s?.y, nums[1] ?? 1),
    value: ok(s?.value, nums[2] ?? 2),
    map: s?.map ?? 'blueRed',
    levels: s?.levels ?? 8,
    filled: s?.filled ?? true,
    labels: s?.labels ?? true,
    rotate: s?.rotate ?? 35,
    tilt: s?.tilt ?? 55,
    height: s?.height ?? 1,
    mesh: s?.mesh ?? true,
  };
}

/** The axis title to show: what the user typed, else the column the plot is drawn from. */
function axisTitle(a: { title: string; autoTitle?: string }, fallback: string): string {
  const typed = a.title && a.title !== a.autoTitle;
  return typed ? a.title : fallback;
}

function Empty({ text }: { text: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={360} height={120}>
      <rect width={360} height={120} fill="#fff" />
      <text x={180} y={64} textAnchor="middle" fontSize={13} fill="#888">
        {text}
      </text>
    </svg>
  );
}

function numbersOf(table: DataTable, col: number): (number | null)[] {
  const d = table.dataSets[col];
  if (!d) return [];
  return (d.sub[0] ?? []).map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
}

function fieldOf(table: DataTable, s: SurfaceSpec): Field | null {
  const xs = numbersOf(table, s.x);
  const ys = numbersOf(table, s.y);
  const zs = numbersOf(table, s.value);
  const n = Math.max(xs.length, ys.length, zs.length);
  const pts = [];
  for (let r = 0; r < n; r++) {
    const x = xs[r];
    const y = ys[r];
    const z = zs[r];
    if (x === null || x === undefined || y === null || y === undefined || z === null || z === undefined) continue;
    pts.push({ x, y, z });
  }
  return fieldFrom(pts, 40);
}

function Legend({ s, lo, hi, x, y, h, font }: { s: SurfaceSpec; lo: number; hi: number; x: number; y: number; h: number; font: number }) {
  const steps = 32;
  return (
    <g transform={`translate(${x},${y})`} className="surface-legend">
      {Array.from({ length: steps }, (_, k) => (
        <rect key={k} x={0} y={(h * k) / steps} width={12} height={h / steps + 0.5} fill={heatColor(s.map, 1 - k / (steps - 1))} />
      ))}
      <rect x={0} y={0} width={12} height={h} fill="none" stroke="#999" />
      <text x={16} y={8} fontSize={font}>
        {Number(hi.toPrecision(4))}
      </text>
      <text x={16} y={h} fontSize={font}>
        {Number(lo.toPrecision(4))}
      </text>
    </g>
  );
}

/** A map of the value over the plane: coloured bands with the lines of equal value on top. */
export function ContourGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const s = surfaceSpec(g, table);
  const f = fieldOf(table, s);
  if (!f) return <Empty text="A contour plot needs three columns of numbers: two positions and a value" />;
  const W = Math.max(220, (g.plotWidth ?? 380) as number);
  const H = Math.max(180, Math.round(W * 0.78));
  const ml = 64;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 18;
  const mb = 46 + (g.x.title ? g.x.titleSize * 1.8 : 0);
  const width = ml + W + 90;
  const height = mt + H + mb;
  const X = makeScale(g.x, [f.xs[0], f.xs[f.xs.length - 1]], [0, W], false);
  const Y = makeScale(g.y, [f.ys[0], f.ys[f.ys.length - 1]], [H, 0], false);
  const fx = tickFormatter(g.x, X.ticks, X.log);
  const fy = tickFormatter(g.y, Y.ticks, Y.log);
  const levels = levelsFor(f.lo, f.hi, s.levels);
  const t = (v: number) => (v - f.lo) / (f.hi - f.lo || 1);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="contour-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {s.filled &&
          f.ys.slice(0, -1).map((yv, i) =>
            f.xs.slice(0, -1).map((xv, j) => {
              const v = f.z[i][j];
              if (v === null || v === undefined) return null;
              const x1 = X.s(xv);
              const x2 = X.s(f.xs[j + 1]);
              const y1 = Y.s(yv);
              const y2 = Y.s(f.ys[i + 1]);
              return <rect key={`${i}-${j}`} x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1) + 0.6} height={Math.abs(y2 - y1) + 0.6} fill={heatColor(s.map, t(v))} />;
            }),
          )}
        {levels.map((lv, k) => (
          <g key={k} className="contour-line">
            {contourSegments(f, lv).map((sg, i) => (
              <line key={i} x1={X.s(sg.x1)} y1={Y.s(sg.y1)} x2={X.s(sg.x2)} y2={Y.s(sg.y2)} stroke={s.filled ? '#ffffff' : heatColor(s.map, t(lv))} strokeWidth={s.filled ? 1 : 1.6} />
            ))}
            {s.labels &&
              (() => {
                const segs = contourSegments(f, lv);
                const mid = segs[Math.floor(segs.length / 2)];
                if (!mid) return null;
                return (
                  <text x={X.s(mid.x1)} y={Y.s(mid.y1) - 3} fontSize={Math.max(8, g.y.fontSize - 2)} textAnchor="middle" fill={s.filled ? '#ffffff' : '#333'} className="contour-label">
                    {Number(lv.toPrecision(4))}
                  </text>
                );
              })()}
          </g>
        ))}
        <rect x={0} y={0} width={W} height={H} fill="none" stroke={g.axisColor ?? '#000'} strokeWidth={g.axisWidth ?? 1} />
        {X.ticks.map((tk, k) => (
          <g key={k}>
            <line x1={X.s(tk)} x2={X.s(tk)} y1={H} y2={H + 5} stroke={g.axisColor ?? '#000'} />
            <text x={X.s(tk)} y={H + 18} textAnchor="middle" fontSize={g.x.fontSize}>
              {fx(tk)}
            </text>
          </g>
        ))}
        {Y.ticks.map((tk, k) => (
          <g key={k}>
            <line x1={-5} x2={0} y1={Y.s(tk)} y2={Y.s(tk)} stroke={g.axisColor ?? '#000'} />
            <text x={-8} y={Y.s(tk) + 4} textAnchor="end" fontSize={g.y.fontSize}>
              {fy(tk)}
            </text>
          </g>
        ))}
        <text x={W / 2} y={H + 18 + g.x.titleSize * 1.5} textAnchor="middle" fontSize={g.x.titleSize} className="axis-title" onClick={() => events?.onAxis?.('x')}>
          {axisTitle(g.x, table.dataSets[s.x]?.title ?? '')}
        </text>
        <text transform={`translate(${-ml + 14},${H / 2}) rotate(-90)`} textAnchor="middle" fontSize={g.y.titleSize} className="axis-title" onClick={() => events?.onAxis?.('y')}>
          {axisTitle(g.y, table.dataSets[s.y]?.title ?? '')}
        </text>
        <Legend s={s} lo={f.lo} hi={f.hi} x={W + 16} y={0} h={Math.min(H, 150)} font={Math.max(8, g.y.fontSize - 1)} />
      </g>
    </svg>
  );
}

/** The same field as a shaded surface, turned and tilted. */
export function SurfacePlot({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const s = surfaceSpec(g, table);
  const f = fieldOf(table, s);
  if (!f) return <Empty text="A surface plot needs three columns of numbers: two positions and a value" />;
  const W = Math.max(240, (g.plotWidth ?? 420) as number);
  const H = Math.round(W * 0.72);
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 16;
  const width = W + 90;
  const height = mt + H + 36;
  const quads = surfaceQuads(f, s.rotate, s.tilt, s.height);
  const xsAll = quads.flatMap((q) => q.pts.map((p) => p.px));
  const ysAll = quads.flatMap((q) => q.pts.map((p) => p.py));
  const x0 = Math.min(...xsAll);
  const x1 = Math.max(...xsAll);
  const y0 = Math.min(...ysAll);
  const y1 = Math.max(...ysAll);
  const sc = Math.min(W / (x1 - x0 || 1), H / (y1 - y0 || 1)) * 0.94;
  const px = (v: number) => (v - (x0 + x1) / 2) * sc + W / 2;
  const py = (v: number) => (v - (y0 + y1) / 2) * sc + H / 2;
  const t = (v: number) => (v - f.lo) / (f.hi - f.lo || 1);
  const mix = (hex: string, shade: number) => {
    const n = parseInt(hex.slice(1), 16);
    const k = 0.55 + 0.45 * shade;
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(255 - (255 - v) * k));
    return `rgb(${c[0]},${c[1]},${c[2]})`;
  };
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="surface-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(0,${mt})`}>
        {quads.map((q, k) => (
          <polygon
            key={k}
            className="surface-facet"
            points={q.pts.map((p) => `${px(p.px).toFixed(2)},${py(p.py).toFixed(2)}`).join(' ')}
            fill={mix(heatColor(s.map, t(q.z)), q.shade)}
            stroke={s.mesh ? 'rgba(0,0,0,0.18)' : 'none'}
            strokeWidth={0.5}
          />
        ))}
        <text x={W / 2} y={H + 24} textAnchor="middle" fontSize={g.x.titleSize} className="axis-title" onClick={() => events?.onAxis?.('x')}>
          {axisTitle(g.x, `${table.dataSets[s.x]?.title ?? 'X'} and ${table.dataSets[s.y]?.title ?? 'Y'}`)}
        </text>
        <Legend s={s} lo={f.lo} hi={f.hi} x={W + 16} y={10} h={Math.min(H, 150)} font={Math.max(8, g.y.fontSize - 1)} />
      </g>
    </svg>
  );
}

/** Several data sets piled on each other, so the top line is the total. */
export function StackedArea({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const ids = g.dataSetIds.filter((id) => table.dataSets.some((d) => d.id === id));
  if (!ids.length) return <Empty text="A stacked area graph needs at least one data set" />;
  const xs = (table.x ?? []).map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
  const rows = xs.map((x, r) => ({ x, r })).filter((p): p is { x: number; r: number } => p.x !== null);
  if (rows.length < 2) return <Empty text="A stacked area graph needs at least two X values" />;
  rows.sort((a, b) => a.x - b.x);
  const series = ids.map((id) => {
    const byRow = new Map<number, number>();
    for (const p of xyPoints(g, table, id)) if (Number.isFinite(p.y) && p.row !== undefined) byRow.set(p.row, p.y);
    return rows.map((p) => byRow.get(p.r) ?? null);
  });
  const stacked = stackSeries(series);
  const top = stacked[stacked.length - 1].hi;
  const W = Math.max(220, (g.plotWidth ?? 380) as number);
  const H = Math.max(160, Math.round(W * 0.68));
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 18;
  const ml = 64;
  const mb = 46 + (g.x.title ? g.x.titleSize * 1.8 : 0);
  const legend = ids.map((id, i) => ({ id, title: table.dataSets.find((d) => d.id === id)?.title ?? `Set ${i + 1}` }));
  const width = ml + W + 130;
  const height = mt + H + mb;
  const X = makeScale(g.x, rows.map((p) => p.x), [0, W], false);
  const Y = makeScale(g.y, [0, Math.max(...top)], [H, 0], false);
  const fx = tickFormatter(g.x, X.ticks, X.log);
  const fy = tickFormatter(g.y, Y.ticks, Y.log);
  const colorOf = (i: number) => g.formats[ids[i]]?.color ?? schemeById(g.colorScheme).colors[i % schemeById(g.colorScheme).colors.length];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="stacked-area-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {stacked.map((band, i) => {
          const up = rows.map((p, k) => `${X.s(p.x).toFixed(2)},${Y.s(band.hi[k]).toFixed(2)}`);
          const down = rows
            .map((p, k) => `${X.s(p.x).toFixed(2)},${Y.s(band.lo[k]).toFixed(2)}`)
            .reverse();
          return (
            <polygon
              key={ids[i]}
              className="area-band"
              points={[...up, ...down].join(' ')}
              fill={colorOf(i)}
              fillOpacity={g.formats[ids[i]]?.barOpacity ?? 0.85}
              stroke={colorOf(i)}
              strokeWidth={1}
              onClick={(e) => events?.onDataSet?.(ids[i], e.detail >= 2)}
            />
          );
        })}
        <rect x={0} y={0} width={W} height={H} fill="none" stroke={g.axisColor ?? '#000'} strokeWidth={g.axisWidth ?? 1} />
        {X.ticks.map((tk, k) => (
          <g key={k}>
            <line x1={X.s(tk)} x2={X.s(tk)} y1={H} y2={H + 5} stroke={g.axisColor ?? '#000'} />
            <text x={X.s(tk)} y={H + 18} textAnchor="middle" fontSize={g.x.fontSize}>
              {fx(tk)}
            </text>
          </g>
        ))}
        {Y.ticks.map((tk, k) => (
          <g key={k}>
            <line x1={-5} x2={0} y1={Y.s(tk)} y2={Y.s(tk)} stroke={g.axisColor ?? '#000'} />
            <text x={-8} y={Y.s(tk) + 4} textAnchor="end" fontSize={g.y.fontSize}>
              {fy(tk)}
            </text>
          </g>
        ))}
        <text x={W / 2} y={H + 18 + g.x.titleSize * 1.5} textAnchor="middle" fontSize={g.x.titleSize} className="axis-title" onClick={() => events?.onAxis?.('x')}>
          {g.x.title || ''}
        </text>
        <text transform={`translate(${-ml + 14},${H / 2}) rotate(-90)`} textAnchor="middle" fontSize={g.y.titleSize} className="axis-title" onClick={() => events?.onAxis?.('y')}>
          {g.y.title || ''}
        </text>
        <g transform={`translate(${W + 14},0)`} className="area-legend">
          {legend.map((l, i) => (
            <g key={l.id} transform={`translate(0,${i * 18})`}>
              <rect width={12} height={12} y={-9} fill={colorOf(i)} fillOpacity={0.85} />
              <text x={17} y={1} fontSize={Math.max(9, g.y.fontSize - 1)}>
                {l.title}
              </text>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
