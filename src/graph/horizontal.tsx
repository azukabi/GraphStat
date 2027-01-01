import type { ReactNode } from 'react';
import type { Graph } from '../model/types';
import { Frame, Grid, XAxisNumeric, frameStyle, makeScale, tickFormatter, tickLen, titleFont, xLabelBand } from './axes';
import { GraphTitle, Legend, PageBg, PatternDefs, legendHeight, type LegendItem } from './parts';
import type { GraphEvents } from './ColumnGraph';

/**
 * Draws a column or grouped graph turned on its side. The marks are drawn exactly as for a
 * vertical graph (categories along x, values along y, plot W wide and H tall) and turned a
 * quarter turn, so the value axis runs along the bottom and the categories down the left.
 */
export function HorizontalLayout({
  g,
  W,
  H,
  ext,
  padZero,
  includeZero,
  cats,
  body,
  legendItems,
  legendW,
  extraRight = 0,
  events,
  onLegend,
}: {
  g: Graph;
  W: number;
  H: number;
  ext: number[];
  padZero: boolean;
  includeZero: boolean;
  cats: { label: string; pos: number }[];
  body: ReactNode;
  legendItems: LegendItem[];
  legendW: number;
  extraRight?: number;
  events?: GraphEvents;
  onLegend?: (id: string) => (e: React.MouseEvent) => void;
}) {
  const ev = events;
  const fsx = frameStyle(g);
  const V = makeScale(g.y, ext, [0, H], padZero, includeZero);
  const vx = (v: number) => V.s(v) as number;
  const fmtV = tickFormatter(g.y, V.ticks, V.log);
  const fs = g.x.fontSize;
  const L = tickLen(g.x);
  const catW = Math.max(10, ...cats.map((c) => c.label.length * fs * 0.56));
  const ml = 14 + (g.x.title ? g.x.titleSize * 1.4 : 0) + (g.x.numbering === 'none' ? 0 : catW) + L + 8 + fsx.offset;
  const mb = fsx.offset + xLabelBand(g.y, V.ticks.map(fmtV)) + (g.y.title ? g.y.titleSize * 1.8 : 0) + 8;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 : 16;
  const PW = H;
  const PH = W;
  const width = Math.round(ml + PW + 20 + extraRight + legendW);
  const height = Math.round(mt + PH + mb + legendHeight(legendItems, g, PW));
  const major = g.majorGrid ?? (g.gridY ? 'y' : 'none');
  const swapGrid = (v: string | undefined) => (v === 'y' || v === 'xy' ? 'x' : 'none') as Graph['majorGrid'];
  const hide = g.hideAxes === 'y' ? 'x' : g.hideAxes === 'x' ? 'y' : g.hideAxes;
  const valueAxisG: Graph = { ...g, x: { ...g.y }, y: { ...g.x }, hideAxes: hide };
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }} className="horizontal-graph">
      <PageBg g={g} width={width} height={height} />
      <PatternDefs g={g} />
      <GraphTitle g={g} x={ml + PW / 2} onTitle={ev ? () => ev.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        <Grid g={{ ...g, majorGrid: swapGrid(major), minorGrid: swapGrid(g.minorGrid) }} W={PW} H={PH} x={{ ticks: V.ticks, minors: V.minors, p: vx }} y={{ ticks: [], minors: [], p: vx }} />
        <Frame g={g} W={PW} H={PH} />
        <XAxisNumeric g={valueAxisG} axis={g.y} H={PH} W={PW} sc={V} fmt={fmtV} onAxis={ev ? () => ev.onAxis?.('y') : undefined} />
        <g onDoubleClick={() => ev?.onAxis?.('x')} style={ev ? { cursor: 'pointer' } : undefined} className="x-axis">
          <rect x={-ml + 8} y={0} width={ml - 8} height={PH} fill="transparent" />
          {fsx.showX && <line x1={-fsx.offset} x2={-fsx.offset} y1={0} y2={PH} stroke={fsx.color} strokeWidth={fsx.width} />}
          {cats.map((c, i) => (
            <g key={`c${i}`}>
              {fsx.showX && g.x.tickDirection !== 'none' && <line x1={-fsx.offset - (g.x.tickDirection === 'in' ? -L : L)} x2={-fsx.offset} y1={c.pos} y2={c.pos} stroke={fsx.color} strokeWidth={fsx.width} />}
              {g.x.numbering !== 'none' && (
                <text x={-fsx.offset - L - 4} y={c.pos + fs * 0.35} textAnchor="end" fontSize={fs} fontWeight={g.x.numberBold ? 'bold' : 'normal'}>
                  {c.label}
                </text>
              )}
            </g>
          ))}
          {g.x.title && (
            <text className="gs-edit" data-edit="x" transform={`translate(${-ml + 14 + g.x.titleSize * 0.8},${PH / 2}) rotate(-90)`} textAnchor="middle" fontSize={g.x.titleSize} {...titleFont(g.x)}>
              {g.x.title}
            </text>
          )}
        </g>
        <g transform={`matrix(0,1,-1,0,${H},0)`}>{body}</g>
        {legendItems.length > 0 && <Legend g={g} items={legendItems} x={PW + 22 + extraRight} W={PW} bottomY={PH + mb} onItem={onLegend} />}
      </g>
    </svg>
  );
}

/** Props for a text drawn inside the turned group so it still reads left to right. */
export function uprightText(horiz: boolean, x: number, y: number) {
  return horiz ? { textAnchor: 'start' as const, dy: '0.35em', transform: `rotate(-90 ${x} ${y})` } : { textAnchor: 'middle' as const };
}
