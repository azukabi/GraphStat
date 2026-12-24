// Ridgeline plot (0.23): the distribution of each data set as a smooth curve, stacked one above
// the other with a little overlap, sharing one value axis.
import type { DataTable, Graph } from '../model/types';
import { buildColumns, type GraphEvents } from './ColumnGraph';
import { kde } from '../stats/describe';
import { makeScale, tickFormatter } from './axes';
import { GraphTitle, PageBg } from './parts';

export function RidgeGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const cols = buildColumns(g, table).map((c) => ({ ...c, vals: (c.byRow ?? []).filter((v): v is number => v !== null) }));
  const all = cols.flatMap((c) => c.vals);
  const W = g.plotWidth ?? 360;
  const rowH = Math.max(26, Math.min(70, g.plotHeight / Math.max(1, cols.length)));
  const overlap = 1.6;
  const fs = g.y.fontSize;
  const ml = Math.max(40, ...cols.map((c) => c.title.length * fs * 0.58)) + 14;
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 + 12 : 16) + rowH * (overlap - 1);
  const H = cols.length * rowH;
  const mb = 26 + (g.x.title ? g.x.titleSize * 1.8 : 0);
  const width = Math.round(ml + W + 24);
  const height = Math.round(mt + H + mb);
  if (all.length < 2) {
    return (
      <svg xmlns="http://www.w3.org/2000/svg" width={360} height={120} className="ridge-graph">
        <rect width={360} height={120} fill="#fff" />
        <text x={180} y={64} textAnchor="middle" fontSize={13} fill="#888">
          A ridgeline plot needs raw values
        </text>
      </svg>
    );
  }
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const pad = (hi - lo || 1) * 0.12;
  const axis = { ...g.y, scale: 'linear' as const };
  const X = makeScale(axis, [lo - pad, hi + pad], [0, W], false);
  const fx = tickFormatter(axis, X.ticks, X.log);
  const d0 = X.s.domain() as [number, number];
  const grid = Array.from({ length: 90 }, (_, i) => d0[0] + ((d0[1] - d0[0]) * i) / 89);
  const dens = cols.map((c) => (c.vals.length >= 2 ? kde(c.vals, grid) : grid.map(() => 0)));
  const top = Math.max(1e-12, ...dens.flat());
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="ridge-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {cols.map((c, i) => {
          const base = (i + 1) * rowH;
          const ys = dens[i].map((d) => base - (d / top) * rowH * overlap);
          const line = grid.map((v, k) => `${k ? 'L' : 'M'}${(X.s(v) as number).toFixed(1)},${ys[k].toFixed(1)}`).join('');
          const area = `${line}L${X.s(grid[grid.length - 1])},${base}L${X.s(grid[0])},${base}Z`;
          return (
            <g key={c.id} className="ridge" onClick={(e) => events?.onDataSet?.(c.id, e.detail >= 2)}>
              <path d={area} fill={c.f.barFill ?? c.f.color} fillOpacity={c.f.barOpacity ?? 0.8} stroke="none" />
              <path d={line} fill="none" stroke={c.f.color} strokeWidth={1.6} />
              <line x1={0} x2={W} y1={base} y2={base} stroke="#999" strokeWidth={0.6} />
              <text x={-8} y={base - 4} textAnchor="end" fontSize={fs}>
                {c.title}
              </text>
            </g>
          );
        })}
        <g transform={`translate(0,${H + 2})`} onDoubleClick={() => events?.onAxis?.('y')}>
          <line x1={0} x2={W} y1={0} y2={0} stroke={g.axisColor ?? '#000'} strokeWidth={g.axisWidth ?? 1} />
          {X.ticks.map((t, k) => (
            <g key={k} transform={`translate(${X.s(t)},0)`}>
              <line y1={0} y2={5} stroke={g.axisColor ?? '#000'} />
              <text y={17} textAnchor="middle" fontSize={g.y.fontSize}>
                {fx(t)}
              </text>
            </g>
          ))}
          {g.y.title && (
            <text className="gs-edit" data-edit="y" x={W / 2} y={20 + g.y.titleSize * 1.3} textAnchor="middle" fontSize={g.y.titleSize}>
              {g.y.title}
            </text>
          )}
        </g>
      </g>
    </svg>
  );
}
