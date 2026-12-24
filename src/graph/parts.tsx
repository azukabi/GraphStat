// Pieces every graph shares: centre and error values, fill patterns, legends,
// the title and the page background.
import { useState, type ReactNode } from 'react';
import { edit } from '../model/store';
import type { DataSetFormat, FillPattern, Graph, SymbolShape } from '../model/types';
import type { ColumnSummary } from '../stats/describe';
import { graphTitleFont } from './axes';

export function centerOf(g: Graph, s: ColumnSummary): number {
  if (g.center === 'median' && s.values.length) return s.median;
  if (g.center === 'geomean' && s.gmean !== undefined) return s.gmean;
  return s.mean;
}

export function errorRange(g: Graph, s: ColumnSummary): [number, number] | null {
  if (g.center === 'none') return null;
  const c = centerOf(g, s);
  const geo = g.center === 'geomean' && s.gmean !== undefined;
  // Summary data entered with its own error values: draw those whatever error the graph asks for.
  if (s.fixed && g.error !== 'none') return s.fixed;
  switch (g.error) {
    case 'sd':
      if (geo && s.gsdFactor) return [c / s.gsdFactor, c * s.gsdFactor];
      return Number.isFinite(s.sd) ? [c - s.sd, c + s.sd] : null;
    case 'gsd':
      return s.gsdFactor && s.gmean ? [s.gmean / s.gsdFactor, s.gmean * s.gsdFactor] : null;
    case 'sem':
      return Number.isFinite(s.sem) ? [c - s.sem, c + s.sem] : null;
    case 'ci95':
      if (geo && s.gciLow !== undefined) return [s.gciLow, s.gciHigh!];
      if (g.center === 'median' && s.medCiLow !== undefined) return [s.medCiLow, s.medCiHigh!];
      return Number.isFinite(s.ciLow) ? [s.ciLow, s.ciHigh] : null;
    case 'medci':
      return s.medCiLow !== undefined ? [s.medCiLow, s.medCiHigh!] : null;
    case 'range':
      return s.values.length ? [s.min, s.max] : null;
    case 'iqr':
      return s.values.length ? [s.q1, s.q3] : null;
    default:
      return null;
  }
}

/** The choices of the "Plot" list in Change Graph Type and Format Graph. */
export const PLOT_CHOICES: { id: string; label: string; center: Graph['center']; error: Graph['error']; rawOnly?: boolean }[] = [
  { id: 'mean', label: 'Mean', center: 'mean', error: 'none' },
  { id: 'meanSD', label: 'Mean with SD', center: 'mean', error: 'sd' },
  { id: 'meanSEM', label: 'Mean with SEM', center: 'mean', error: 'sem' },
  { id: 'meanCI', label: 'Mean with 95% CI', center: 'mean', error: 'ci95' },
  { id: 'meanRange', label: 'Mean with range', center: 'mean', error: 'range', rawOnly: true },
  { id: 'gmean', label: 'Geometric mean', center: 'geomean', error: 'none', rawOnly: true },
  { id: 'gmeanSD', label: 'Geometric mean with geometric SD', center: 'geomean', error: 'gsd', rawOnly: true },
  { id: 'gmeanCI', label: 'Geometric mean with 95% CI', center: 'geomean', error: 'ci95', rawOnly: true },
  { id: 'median', label: 'Median', center: 'median', error: 'none', rawOnly: true },
  { id: 'medianCI', label: 'Median with 95% CI', center: 'median', error: 'medci', rawOnly: true },
  { id: 'medianRange', label: 'Median with range', center: 'median', error: 'range', rawOnly: true },
  { id: 'medianIQR', label: 'Median with interquartile range', center: 'median', error: 'iqr', rawOnly: true },
  { id: 'none', label: 'No line or error bar', center: 'none', error: 'none' },
];

export function plotChoiceOf(g: Graph): string {
  const hit = PLOT_CHOICES.find((p) => p.center === g.center && p.error === g.error);
  if (hit) return hit.id;
  if (g.center === 'median') return g.error === 'ci95' ? 'medianCI' : 'median';
  if (g.center === 'geomean') return 'gmean';
  return 'meanSD';
}

export const WHISKER_CHOICES: { id: Graph['whiskers']; label: string }[] = [
  { id: 'minmax', label: 'Min to Max' },
  { id: 'tukey', label: 'Tukey' },
  { id: 'p10p90', label: '10-90 percentile' },
  { id: 'p5p95', label: '5-95 percentile' },
  { id: 'p2p98', label: '2.5-97.5 percentile' },
  { id: 'p1p99', label: '1-99 percentile' },
  { id: 'minmaxAll', label: 'Min to Max, show all points' },
];

export function whiskerRange(g: Graph, s: ColumnSummary): [number, number] {
  const pct = s.pct ?? (() => NaN);
  switch (g.whiskers) {
    case 'minmax':
    case 'minmaxAll':
      return [s.min, s.max];
    case 'p5p95':
      return [s.p5, s.p95];
    case 'p10p90':
      return [pct(10), pct(90)];
    case 'p2p98':
      return [pct(2.5), pct(97.5)];
    case 'p1p99':
      return [pct(1), pct(99)];
    default: {
      const iqr = s.q3 - s.q1;
      const lo = s.values.find((v) => v >= s.q1 - 1.5 * iqr) ?? s.min;
      const hi = [...s.values].reverse().find((v) => v <= s.q3 + 1.5 * iqr) ?? s.max;
      return [lo, hi];
    }
  }
}

export const PATTERNS: { id: FillPattern; label: string }[] = [
  { id: 'none', label: 'Solid' },
  { id: 'hatch', label: 'Diagonal' },
  { id: 'backHatch', label: 'Back diagonal' },
  { id: 'crossHatch', label: 'Cross hatch' },
  { id: 'horizontal', label: 'Horizontal' },
  { id: 'vertical', label: 'Vertical' },
  { id: 'dots', label: 'Dots' },
];

const patId = (graphId: string, dsId: string) => `pat-${graphId}-${dsId}`.replace(/[^A-Za-z0-9_-]/g, '');

/** SVG pattern definitions for data sets whose bars use a fill pattern. */
export function PatternDefs({ g }: { g: Graph }) {
  const defs: ReactNode[] = [];
  for (const [id, f] of Object.entries(g.formats)) {
    const p = f.barPattern;
    if (!p || p === 'none') continue;
    const c = f.barBorder;
    const lines =
      p === 'hatch' ? <path d="M-1,1 l2,-2 M0,8 l8,-8 M7,9 l2,-2" stroke={c} strokeWidth={1.2} />
      : p === 'backHatch' ? <path d="M-1,7 l2,2 M0,0 l8,8 M7,-1 l2,2" stroke={c} strokeWidth={1.2} />
      : p === 'crossHatch' ? <path d="M0,8 l8,-8 M0,0 l8,8" stroke={c} strokeWidth={1} />
      : p === 'horizontal' ? <path d="M0,4 h8" stroke={c} strokeWidth={1.2} />
      : p === 'vertical' ? <path d="M4,0 v8" stroke={c} strokeWidth={1.2} />
      : <circle cx={4} cy={4} r={1.3} fill={c} />;
    defs.push(
      <pattern key={id} id={patId(g.id, id)} width={8} height={8} patternUnits="userSpaceOnUse">
        <rect width={8} height={8} fill={f.barFill} fillOpacity={f.barOpacity} />
        {lines}
      </pattern>,
    );
  }
  return defs.length ? <defs>{defs}</defs> : null;
}

/** Fill and opacity for a bar, box or violin of a data set. */
export function barFill(g: Graph, dsId: string, f: DataSetFormat): { fill: string; fillOpacity: number } {
  if (f.barPattern && f.barPattern !== 'none') return { fill: `url(#${patId(g.id, dsId)})`, fillOpacity: 1 };
  return { fill: f.barFill, fillOpacity: f.barOpacity };
}

/** Symbol fill, outline colour and outline width for a data set. */
export function symbolPaint(f: DataSetFormat, shape: SymbolShape = f.symbolShape) {
  const open = shape === 'cross' || shape === 'plus';
  return {
    fill: open ? 'none' : f.symbolFill === 'hollow' ? '#ffffff' : f.color,
    stroke: open ? f.color : f.symbolBorderColor ?? f.color,
    strokeWidth: open ? 1.6 : f.symbolBorderWidth ?? 1,
  };
}

export function PageBg({ g, width, height }: { g: Graph; width: number; height: number }) {
  return <rect className="page-bg" x={0} y={0} width={width} height={height} fill={g.pageBg ?? '#ffffff'} />;
}

export function GraphTitle({ g, x, onTitle }: { g: Graph; x: number; onTitle?: () => void }) {
  if (!g.showTitle || !g.title) return null;
  return (
    <text className="gs-edit" data-edit="title" x={x} y={g.titleSize * 1.4} textAnchor="middle" fontSize={g.titleSize} fill={g.textColor ?? undefined} {...graphTitleFont(g)} onDoubleClick={onTitle} style={onTitle ? { cursor: 'pointer' } : undefined}>
      {g.title}
    </text>
  );
}

export interface LegendItem {
  id: string;
  title: string;
  f: DataSetFormat;
  symbol: boolean;
  line: boolean;
  bar: boolean;
}

const itemText = (s: LegendItem) => s.f.legendText || s.title;
const itemWidth = (s: LegendItem) => Math.max(itemText(s).length * 12 * 0.56, 12) + 44;

/** Extra room at the right of the plot for the legend (none when the legend sits below the graph). */
export function legendWidth(items: LegendItem[], g?: Graph): number {
  if (!items.length || g?.legendPlace === 'bottom') return 0;
  return Math.max(...items.map((s) => itemText(s).length * 12 * 0.56), 30) + 44;
}

/** Rows of a legend placed below the graph, centred under a plot W px wide (0.19). */
function bottomRows(items: LegendItem[], W: number): { items: LegendItem[]; width: number }[] {
  const max = Math.max(W + 100, 260); // stays inside the graph: the plot has margins on both sides
  const rows: { items: LegendItem[]; width: number }[] = [];
  for (const s of items) {
    const w = itemWidth(s);
    const row = rows[rows.length - 1];
    if (row && row.width + w <= max) {
      row.items.push(s);
      row.width += w;
    } else rows.push({ items: [s], width: w });
  }
  return rows;
}

/** Extra height below the graph for a legend placed there (0.19). */
export function legendHeight(items: LegendItem[], g: Graph, W: number): number {
  if (!items.length || g.legendPlace !== 'bottom') return 0;
  return bottomRows(items, W).length * 20 + 14;
}

/**
 * The legend: a coloured mark and the group name for each data set. It sits at the right of the plot (x),
 * or centred under it when the graph's legendPlace is 'bottom' (give the plot width W and the y below the X axis).
 */
export function Legend({ g, items, x, onItem, W, bottomY }: { g: Graph; items: LegendItem[]; x: number; onItem?: (id: string) => (e: React.MouseEvent) => void; W?: number; bottomY?: number }) {
  // In the editor (onItem given) the legend can be dragged anywhere; a short press is still a click.
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const base = g.legendPos ?? { dx: 0, dy: 0 };
  const dx = base.dx + (drag?.dx ?? 0);
  const dy = base.dy + (drag?.dy ?? 0);
  const interactive = !!onItem;
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const el = e.currentTarget as Element;
    const k = (el as SVGGElement).ownerSVGElement?.getScreenCTM()?.a || 1;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    let last = { dx: 0, dy: 0 };
    // Follow the pointer on the window, so a fast drag that leaves the legend keeps going.
    const move = (ev: PointerEvent) => {
      const mx = (ev.clientX - x0) / k;
      const my = (ev.clientY - y0) / k;
      if (!moved && Math.abs(mx) <= 3 && Math.abs(my) <= 3) return;
      moved = true;
      last = { dx: Math.round(mx), dy: Math.round(my) };
      setDrag(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      if (!moved) return;
      // The click that follows a drag must not open the legend's editor or its data set.
      el.setAttribute('data-dragged', '1');
      setTimeout(() => el.removeAttribute('data-dragged'), 0);
      const next = { dx: base.dx + last.dx, dy: base.dy + last.dy };
      edit('Move legend', (p) => {
        p.graphs[g.id].legendPos = next.dx || next.dy ? next : undefined;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <g
      className={`legend${interactive ? ' legend-drag' : ''}`}
      transform={dx || dy ? `translate(${dx},${dy})` : undefined}
      onPointerDown={interactive ? onDown : undefined}
      onClickCapture={(e) => {
        if ((e.currentTarget as Element).hasAttribute('data-dragged')) e.stopPropagation();
      }}
      style={interactive ? { cursor: drag ? 'grabbing' : 'move' } : undefined}
    >
      {places(g, items, x, W, bottomY).map(({ s, tx, ty }) => (
        <g key={`lg${s.id}`} transform={`translate(${tx},${ty})`} onClick={onItem?.(s.id)} style={onItem ? { cursor: 'pointer' } : undefined}>
          {s.bar && <rect x={2} y={-6} width={16} height={12} {...barFill(g, s.id, s.f)} stroke={s.f.barBorder} strokeWidth={1} />}
          {s.line && <line x1={-2} x2={22} y1={0} y2={0} stroke={s.f.lineColor ?? s.f.color} strokeWidth={1.6} />}
          {s.symbol && <path d={symbolPathFor(s.f.symbolShape, 10, 0, Math.min(10, s.f.symbolSize))} {...symbolPaint(s.f)} />}
          <text className="gs-edit" data-edit={`legend:${s.id}`} x={30} y={4} fontSize={12} fill={g.textColor ?? undefined}>
            {s.f.legendText || s.title}
          </text>
        </g>
      ))}
    </g>
  );
}

function places(g: Graph, items: LegendItem[], x: number, W?: number, bottomY?: number): { s: LegendItem; tx: number; ty: number }[] {
  if (g.legendPlace === 'bottom' && W !== undefined && bottomY !== undefined) {
    const out: { s: LegendItem; tx: number; ty: number }[] = [];
    bottomRows(items, W).forEach((row, r) => {
      let tx = W / 2 - row.width / 2 + 8;
      for (const s of row.items) {
        out.push({ s, tx, ty: bottomY + 12 + r * 20 });
        tx += itemWidth(s);
      }
    });
    return out;
  }
  return items.map((s, k) => ({ s, tx: x, ty: 12 + k * 20 }));
}

export function symbolPathFor(shape: SymbolShape, x: number, y: number, size: number): string {
  const r = size / 2;
  switch (shape) {
    case 'square':
      return `M${x - r * 0.88},${y - r * 0.88}h${r * 1.76}v${r * 1.76}h${-r * 1.76}Z`;
    case 'triangle':
      return `M${x},${y - r * 1.1}L${x + r},${y + r * 0.7}L${x - r},${y + r * 0.7}Z`;
    case 'triangleDown':
      return `M${x},${y + r * 1.1}L${x + r},${y - r * 0.7}L${x - r},${y - r * 0.7}Z`;
    case 'diamond':
      return `M${x},${y - r * 1.15}L${x + r},${y}L${x},${y + r * 1.15}L${x - r},${y}Z`;
    case 'cross':
      return `M${x - r},${y - r}L${x + r},${y + r}M${x + r},${y - r}L${x - r},${y + r}`;
    case 'plus':
      return `M${x - r},${y}H${x + r}M${x},${y - r}V${y + r}`;
    default:
      return `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
  }
}

/** Error bar with caps, vertical. */
export function ErrorBar({ x, yc, ylo, yhi, f, k }: { x: number; yc: number; ylo: number; yhi: number; f: DataSetFormat; k: string }) {
  const up = f.errorDirection !== 'down';
  const down = f.errorDirection !== 'up';
  const cap = f.errorCap;
  return (
    <g key={k} stroke={f.errorColor} strokeWidth={f.errorWidth} className="err">
      {up && <line x1={x} x2={x} y1={yc} y2={yhi} />}
      {down && <line x1={x} x2={x} y1={yc} y2={ylo} />}
      {cap > 0 && up && <line x1={x - cap} x2={x + cap} y1={yhi} y2={yhi} />}
      {cap > 0 && down && <line x1={x - cap} x2={x + cap} y1={ylo} y2={ylo} />}
    </g>
  );
}

/** A data set's format with any individual formatting of one point (Format This Point) applied. */
export function pointFormat(g: Graph, dsId: string, row: number | undefined, f: DataSetFormat): DataSetFormat {
  if (row === undefined) return f;
  const o = g.pointFormats?.[`${dsId}:${row}`];
  if (!o) return f;
  return { ...f, ...(o.color ? { color: o.color, symbolBorderColor: o.color } : {}), ...(o.symbolShape ? { symbolShape: o.symbolShape } : {}), ...(o.symbolSize ? { symbolSize: o.symbolSize } : {}) };
}
