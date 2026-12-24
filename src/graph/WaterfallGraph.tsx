import { scaleLinear } from 'd3-scale';
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { GraphTitle, Legend, PageBg, legendHeight, legendWidth, type LegendItem } from './parts';
import { tickLabel } from '../model/format';
import { formatFor } from './defaults';
import { isExcluded } from '../model/table';

/** Every value of the chosen data sets as one bar, sorted from highest to lowest (0.18), such as
 * each patient's change in tumour size. Bars are coloured by data set; 0 is the baseline. */
export function WaterfallGraph({ graph, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const g = graph;
  const bars: { v: number; id: string }[] = [];
  for (const id of g.dataSetIds) {
    const ds = table.dataSets.find((d) => d.id === id);
    if (!ds) continue;
    (ds.sub[0] ?? []).forEach((v, r) => {
      if (typeof v === 'number' && Number.isFinite(v) && !isExcluded(ds, 0, r)) bars.push({ v, id });
    });
  }
  bars.sort((a, b) => b.v - a.v);
  const fmt = (id: string) => g.formats[id] ?? formatFor(g.dataSetIds.indexOf(id), g.colorScheme);
  const n = Math.max(1, bars.length);
  const H = g.plotHeight;
  const W = Math.max(160, Math.min(900, n * Math.max(4, Math.min(22, 640 / n))));
  const step = W / n;
  const lo = Math.min(0, ...bars.map((b) => b.v));
  const hi = Math.max(0, ...bars.map((b) => b.v));
  const Y = scaleLinear()
    .domain([g.y.min ?? lo, g.y.max ?? hi])
    .nice(6)
    .range([H, 0]);
  const ticks = Y.ticks(6);
  const fs = g.y.fontSize;
  const items: LegendItem[] = g.showLegend && g.dataSetIds.length > 1 ? g.dataSetIds.map((id) => ({ id, title: table.dataSets.find((d) => d.id === id)?.title ?? '', f: fmt(id), symbol: false, line: false, bar: true })) : [];
  const ml = 64;
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 : 14) + 8;
  const mr = items.length ? legendWidth(items, g) + 16 : 16;
  const mb = 40;
  const width = Math.round(ml + W + mr);
  const height = Math.round(mt + H + mb + legendHeight(items, g, W));
  const y0 = Y(Math.max(Y.domain()[0], Math.min(0, Y.domain()[1])));
  const ref = g.waterfallLines ?? [];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="waterfall-graph" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }}>
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {bars.map((b, i) => {
          const f = fmt(b.id);
          const yv = Y(b.v);
          return <rect key={i} className="wf-bar" x={i * step + step * 0.1} y={Math.min(yv, y0)} width={step * 0.8} height={Math.max(0.5, Math.abs(y0 - yv))} fill={f.barFill ?? f.color} fillOpacity={f.barOpacity ?? 1} stroke={f.barBorder} strokeWidth={Math.min(f.barBorderWidth, step * 0.15)} />;
        })}
        {ref.map((v, k) => (Y(v) >= 0 && Y(v) <= H ? <line key={`ref${k}`} x1={0} x2={W} y1={Y(v)} y2={Y(v)} stroke="#555" strokeDasharray="5 4" /> : null))}
        <line x1={0} x2={W} y1={y0} y2={y0} stroke={g.axisColor ?? '#222'} />
        <line x1={0} x2={0} y1={0} y2={H} stroke={g.axisColor ?? '#222'} />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={-5} x2={0} y1={Y(t)} y2={Y(t)} stroke={g.axisColor ?? '#222'} />
            <text x={-8} y={Y(t) + fs / 3} fontSize={fs} textAnchor="end">
              {tickLabel(t, ticks.length > 1 ? ticks[1] - ticks[0] : 1, g.y.decimals)}
            </text>
          </g>
        ))}
        <text className="gs-edit" data-edit="yTitle" transform={`translate(${-48},${H / 2}) rotate(-90)`} fontSize={g.y.titleSize} fontWeight="bold" textAnchor="middle" onClick={events ? () => events.onAxis?.('y') : undefined}>
          {g.y.title}
        </text>
        <text x={W / 2} y={H + 24} fontSize={g.x.titleSize} fontWeight="bold" textAnchor="middle">
          {g.x.title || 'Each value, sorted'}
        </text>
      </g>
      {items.length > 0 && <Legend g={g} items={items} x={ml + W + 12} W={W + 2 * ml} bottomY={mt + H + mb} />}
    </svg>
  );
}
