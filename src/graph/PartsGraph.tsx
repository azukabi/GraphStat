import type { ReactNode } from 'react';
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { textWidth } from './ColumnGraph';
import { GraphTitle, PageBg } from './parts';
import { schemeById } from './schemes';

export const PIE_DEFAULTS: NonNullable<Graph['pie']> = { labels: 'percent', hole: 50, start: 0, border: '#ffffff', borderWidth: 1.5 };

export const OF_PIE_DEFAULTS: NonNullable<NonNullable<Graph['pie']>['ofPie']> = { on: false, mode: 'smallest', count: 3, under: 10, shape: 'pie', label: 'Other', gap: 60 };

/** Grey, so the combined slice reads as a group rather than one more category. */
export const OF_PIE_COLOR = '#9aa1a9';

export interface Slice {
  row: number;
  title: string;
  value: number;
  frac: number;
}

/** The positive, included values of one data set (one "whole"), one per row. */
export function slicesOf(table: DataTable, dsId: string): Slice[] {
  const ds = table.dataSets.find((d) => d.id === dsId);
  if (!ds) return [];
  const out: Slice[] = [];
  for (let r = 0; r < table.rowCount; r++) {
    const v = ds.sub[0]?.[r];
    if (v === null || v === undefined || !Number.isFinite(v) || v <= 0 || ds.excluded.includes(`0:${r}`)) continue;
    out.push({ row: r, title: table.rowTitles[r] ?? `Row ${r + 1}`, value: v, frac: 0 });
  }
  const total = out.reduce((a, s) => a + s.value, 0);
  out.forEach((s) => (s.frac = total > 0 ? s.value / total : 0));
  return out;
}

/** Pie of pies: the slices that move to the second chart, and the main pie with them added together. */
export function splitOfPie(slices: Slice[], o: NonNullable<NonNullable<Graph['pie']>['ofPie']>): { main: Slice[]; broken: Slice[] } {
  const keep = new Set(slices.map((s) => s.row));
  let taken: Slice[];
  if (o.mode === 'rows') taken = slices.filter((s) => (o.rows ?? []).includes(s.row));
  else if (o.mode === 'under') taken = slices.filter((s) => s.frac * 100 < o.under);
  else taken = [...slices].sort((a, b) => a.value - b.value).slice(0, Math.max(0, o.count));
  const takenRows = new Set(taken.map((s) => s.row));
  // Breaking out every slice, or fewer than two, would leave nothing to compare.
  if (takenRows.size < 2 || takenRows.size >= keep.size) return { main: slices, broken: [] };
  const rest = slices.filter((s) => !takenRows.has(s.row));
  const broken = slices.filter((s) => takenRows.has(s.row));
  const sum = broken.reduce((a, x) => a + x.value, 0);
  const total = slices.reduce((a, x) => a + x.value, 0);
  const main = [...rest, { row: -1, title: o.label || 'Other', value: sum, frac: total > 0 ? sum / total : 0 }];
  const bt = sum || 1;
  return { main, broken: broken.map((x) => ({ ...x, frac: x.value / bt })) };
}

/** Slice colour for a row: an override from the Format Graph dialog, else the colour scheme. */
export function sliceColor(g: Graph, row: number): string {
  const over = g.pie?.colors?.[row];
  if (over) return over;
  const c = schemeById(g.colorScheme).colors;
  return c[row % c.length];
}

function fmtValue(v: number): string {
  return Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(4)));
}

function label(kind: NonNullable<Graph['pie']>['labels'], s: Slice): string {
  const pct = `${(s.frac * 100).toFixed(s.frac * 100 >= 10 ? 0 : 1)}%`;
  switch (kind) {
    case 'percent':
      return pct;
    case 'value':
      return fmtValue(s.value);
    case 'category':
      return s.title;
    case 'categoryPercent':
      return `${s.title} ${pct}`;
    default:
      return '';
  }
}

/** Pie and donut charts (one per data set), or 100% stacked bars, for a parts-of-whole table. */
export function PartsGraph({ graph, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const g = graph;
  const p = { ...PIE_DEFAULTS, ...g.pie };
  const ev = events;
  const sel = ev?.selected;
  const sets = g.dataSetIds.map((id) => ({ id, title: table.dataSets.find((d) => d.id === id)?.title ?? '', slices: slicesOf(table, id) })).filter((s) => s.slices.length > 0);
  // Categories for the legend: every row that has a value in any data set.
  const rows = [...new Set(sets.flatMap((s) => s.slices.map((x) => x.row)))].sort((a, b) => a - b);
  const showLegend = g.showLegend ?? true;
  const legendW = showLegend && rows.length ? Math.max(...rows.map((r) => textWidth(table.rowTitles[r] ?? `Row ${r + 1}`, 12)), 30) + 40 : 0;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 : 16;
  const clickDs = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    ev?.onDataSet?.(id, e.detail >= 2);
  };
  const ctxDs = (id: string) => (e: React.MouseEvent) => {
    if (!ev?.onContext) return;
    e.preventDefault();
    e.stopPropagation();
    ev.onContext(id, e.clientX, e.clientY);
  };

  let body: ReactNode;
  let plotW: number;
  let plotH: number;
  if (g.type === 'partsBar') {
    // One horizontal bar per data set, each split into its fractions.
    const W = g.plotWidth ?? 360;
    const bh = Math.max(18, Math.min(48, (g.plotHeight - 10) / Math.max(1, sets.length) - 12));
    const titleW = Math.max(0, ...sets.map((s) => textWidth(s.title, 12))) + 10;
    plotW = titleW + W;
    plotH = sets.length * (bh + 12) + 30;
    body = (
      <g>
        {sets.map((s, i) => {
          let x0 = 0;
          const y = i * (bh + 12);
          return (
            <g key={s.id} className="parts-set" onClick={clickDs(s.id)} onContextMenu={ctxDs(s.id)} style={ev ? { cursor: 'pointer' } : undefined} opacity={sel && sel !== s.id ? 0.45 : 1}>
              <text x={titleW - 8} y={y + bh / 2 + 4} textAnchor="end" fontSize={12}>
                {s.title}
              </text>
              {s.slices.map((sl) => {
                const w = sl.frac * W;
                const x = titleW + x0;
                x0 += w;
                if (p.hidden?.[sl.row]) return <g key={sl.row} />;
                const txt = label(p.labels, sl);
                return (
                  <g key={sl.row}>
                    <rect className="parts-slice" x={x} y={y} width={w} height={bh} fill={sliceColor(g, sl.row)} stroke={p.border} strokeWidth={p.borderWidth} />
                    {txt && textWidth(txt, 11) < w - 4 && (
                      <text x={x + w / 2} y={y + bh / 2 + 4} textAnchor="middle" fontSize={11} fill="#fff" pointerEvents="none">
                        {txt}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
        <g transform={`translate(${titleW},${sets.length * (bh + 12) + 2})`}>
          <line x1={0} x2={W} y1={0} y2={0} stroke="#000" />
          {[0, 25, 50, 75, 100].map((t) => (
            <g key={t}>
              <line x1={(t / 100) * W} x2={(t / 100) * W} y1={0} y2={5} stroke="#000" />
              <text x={(t / 100) * W} y={18} textAnchor="middle" fontSize={11}>
                {t}%
              </text>
            </g>
          ))}
        </g>
      </g>
    );
  } else {
    // A pie (or donut) per data set, side by side, with the data set title underneath.
    const D = Math.max(80, g.plotHeight);
    const R = D / 2;
    const hole = g.type === 'donut' ? Math.min(90, Math.max(0, p.hole)) / 100 : 0;
    const gap = 30;
    const maxExplode = Math.max(0, ...rows.map((r) => p.explode?.[r] ?? 0)) / 100;
    const pad = R * maxExplode;
    const total = (sl: Slice[]) => sl.reduce((a, x) => a + x.value, 0);
    const totalText = (sl: Slice[]) => `${p.totalPrefix ?? ''}${fmtValue(total(sl))}${p.totalSuffix ?? ''}`;
    const below = p.showTotal && !hole;
    plotW = sets.length * (D + 2 * pad) + Math.max(0, sets.length - 1) * gap;
    plotH = D + 2 * pad + (sets.length > 1 ? 26 : 6) + (below ? 20 : 0);
    const innerC = p.innerBorder ?? p.border;
    const innerW = p.innerBorderWidth ?? p.borderWidth;
    const renderPie = (slices: Slice[], cx: number, cy: number, R: number, hole: number, keyp: string, expl: boolean, start = p.start) => {
      let a0 = (start * Math.PI) / 180;
      const spans: Record<number, [number, number]> = {};
      const nodes = slices.map((sl) => {
        const a1 = a0 + sl.frac * 2 * Math.PI;
        const mid = (a0 + a1) / 2;
        const off = (R * (expl ? (p.explode?.[sl.row] ?? 0) : 0)) / 100;
        const ox = off * Math.sin(mid);
        const oy = -off * Math.cos(mid);
        const pt = (a: number, r: number) => [cx + ox + r * Math.sin(a), cy + oy - r * Math.cos(a)];
        const r0 = R * hole;
        let d: string;
        let outer: string;
        if (sl.frac >= 0.9999) {
          const ring = (r: number, sweep: 0 | 1) => `M${cx},${cy - r}A${r},${r} 0 1 ${sweep} ${cx - 0.01},${cy - r}Z`;
          d = ring(R, 1) + (hole ? ring(r0, 0) : '');
          outer = d;
        } else {
          const large = a1 - a0 > Math.PI ? 1 : 0;
          const [x0, y0] = pt(a0, R);
          const [x1, y1] = pt(a1, R);
          if (hole) {
            const [x2, y2] = pt(a1, r0);
            const [x3, y3] = pt(a0, r0);
            d = `M${x0},${y0}A${R},${R} 0 ${large} 1 ${x1},${y1}L${x2},${y2}A${r0},${r0} 0 ${large} 0 ${x3},${y3}Z`;
            outer = `M${x0},${y0}A${R},${R} 0 ${large} 1 ${x1},${y1}M${x2},${y2}A${r0},${r0} 0 ${large} 0 ${x3},${y3}`;
          } else {
            const [ccx, ccy] = pt(0, 0);
            d = `M${ccx},${ccy}L${x0},${y0}A${R},${R} 0 ${large} 1 ${x1},${y1}Z`;
            outer = `M${x0},${y0}A${R},${R} 0 ${large} 1 ${x1},${y1}`;
          }
        }
        const txt = label(p.labels, sl);
        const lr = hole ? (R * (1 + hole)) / 2 : R * 0.62;
        const [lx, ly] = pt(mid, lr);
        spans[sl.row] = [a0, a1];
        a0 = a1;
        if (p.hidden?.[sl.row]) return <g key={`${keyp}${sl.row}`} />;
        return (
          <g key={`${keyp}${sl.row}`}>
            <path className="parts-slice" d={d} fill={sl.row < 0 ? OF_PIE_COLOR : sliceColor(g, sl.row)} stroke={innerC} strokeWidth={innerW} strokeLinejoin="round" fillRule="evenodd" />
            {(p.borderWidth !== innerW || p.border !== innerC) && <path d={outer} fill="none" stroke={p.border} strokeWidth={p.borderWidth} />}
            {txt && sl.frac >= 0.06 && (
              <text x={lx} y={ly + 4} textAnchor="middle" fontSize={11} fill="#fff" pointerEvents="none" style={{ paintOrder: 'stroke' }} stroke="rgba(0,0,0,0.35)" strokeWidth={2}>
                {txt}
              </text>
            )}
          </g>
        );
      });
      return { nodes, spans };
    };
    const ofPie = { ...OF_PIE_DEFAULTS, ...p.ofPie, on: !!p.ofPie?.on && (g.type === 'pie' || g.type === 'donut') };
    const split = ofPie.on && sets.length === 1 ? splitOfPie(sets[0].slices, ofPie) : { main: sets[0]?.slices ?? [], broken: [] };
    const second = split.broken.length > 0;
    const R2 = R * 0.58;
    const secW = second ? ofPie.gap + (ofPie.shape === 'bar' ? 46 : 2 * R2) : 0;
    plotW += secW;
    body = sets.map((s, i) => {
      const cx = i * (D + 2 * pad + gap) + R + pad;
      const cy = R + pad;
      const main = second ? split.main : s.slices;
      // Turn the pie so that the combined slice faces the second chart.
      const startAt = second && !p.start ? 90 - 360 * (1 - (main[main.length - 1]?.frac ?? 0) / 2) : p.start;
      const { nodes: pieces, spans } = renderPie(main, cx, cy, R, hole, `${s.id}-`, true, startAt);
      let extra: ReactNode = null;
      if (second) {
        const sx = cx + R + pad + ofPie.gap + (ofPie.shape === 'bar' ? 0 : R2);
        const span = spans[-1] ?? [0, 0];
        const edge = (a: number) => [cx + R * Math.sin(a), cy - R * Math.cos(a)];
        const [ex0, ey0] = edge(span[0]);
        const [ex1, ey1] = edge(span[1]);
        const top = ofPie.shape === 'bar' ? cy - R2 : cy - R2;
        const bot = ofPie.shape === 'bar' ? cy + R2 : cy + R2;
        const lx = ofPie.shape === 'bar' ? sx : sx - R2;
        let y0 = cy - R2;
        extra = (
          <g className="of-pie">
            <path className="of-pie-link" d={`M${ex0},${ey0}L${lx},${top}L${lx},${bot}L${ex1},${ey1}Z`} fill={OF_PIE_COLOR} fillOpacity={0.18} stroke={OF_PIE_COLOR} strokeWidth={0.8} />
            {ofPie.shape === 'bar'
              ? split.broken.map((sl) => {
                  const h = sl.frac * 2 * R2;
                  const y = y0;
                  y0 += h;
                  const txt = label(p.labels, sl);
                  return (
                    <g key={`b${sl.row}`}>
                      <rect className="parts-slice" x={sx} y={y} width={46} height={h} fill={sliceColor(g, sl.row)} stroke={innerC} strokeWidth={innerW} />
                      {txt && h > 12 && (
                        <text x={sx + 23} y={y + h / 2 + 4} textAnchor="middle" fontSize={11} fill="#fff" pointerEvents="none">
                          {txt}
                        </text>
                      )}
                    </g>
                  );
                })
              : renderPie(split.broken, sx, cy, R2, hole, `${s.id}-b`, false).nodes}
            <text className="of-pie-title" x={ofPie.shape === 'bar' ? sx + 23 : sx} y={cy + R2 + 16} textAnchor="middle" fontSize={12}>
              {ofPie.label || 'Other'}
            </text>
          </g>
        );
      }
      return (
        <g key={s.id} className="parts-set" onClick={clickDs(s.id)} onContextMenu={ctxDs(s.id)} style={ev ? { cursor: 'pointer' } : undefined} opacity={sel && sel !== s.id ? 0.45 : 1}>
          {pieces}
          {extra}
          {p.showTotal && (
            <text className="parts-total" x={cx} y={hole ? cy + 5 : D + 2 * pad + 16} textAnchor="middle" fontSize={hole ? 14 : 12} fontWeight={hole ? 'bold' : undefined}>
              {totalText(s.slices)}
            </text>
          )}
          {sets.length > 1 && (
            <text x={cx} y={D + 2 * pad + 18 + (below ? 20 : 0)} textAnchor="middle" fontSize={12}>
              {s.title}
            </text>
          )}
        </g>
      );
    });
  }

  const ml = 20;
  const width = Math.round(ml + Math.max(plotW, 120) + 24 + legendW);
  const height = Math.round(mt + Math.max(plotH, rows.length * 20 + 10) + 14);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }}>
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + plotW / 2} onTitle={ev ? () => ev.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {body}
        {showLegend && rows.length > 0 && (
          <g className="legend" transform={`translate(${plotW + 24},0)`}>
            {rows.map((r, k) => (
              <g key={r} transform={`translate(0,${12 + k * 20})`}>
                <rect x={2} y={-6} width={14} height={12} fill={sliceColor(g, r)} stroke={p.border === '#ffffff' ? '#888' : p.border} strokeWidth={0.6} />
                <text x={24} y={4} fontSize={12}>
                  {table.rowTitles[r] ?? `Row ${r + 1}`}
                </text>
              </g>
            ))}
          </g>
        )}
        {sets.length === 0 && (
          <text x={60} y={40} fontSize={13} fill="#888">
            Enter positive values to see the parts of the whole
          </text>
        )}
      </g>
    </svg>
  );
}
