import { scaleLinear } from 'd3-scale';
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { GraphTitle, PageBg } from './parts';
import { tickLabel } from '../model/format';

/** Scatterplot matrix (0.16): every pair of numeric variables of a multiple variables table, with a histogram of each on the diagonal. */
export function ScatterMatrix({ graph, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const g = graph;
  const vars = table.dataSets.filter((d) => !d.text?.some((t) => t) && d.sub[0]?.some((v) => typeof v === 'number')).slice(0, 8);
  const k = vars.length;
  const cell = Math.max(90, Math.min(160, Math.round(600 / Math.max(1, k))));
  const gap = 10;
  const ml = 50;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 : 16;
  const mb = 34;
  const span = k * cell + (k - 1) * gap;
  const width = ml + span + 16;
  const height = mt + span + mb;
  const fs = Math.max(8, Math.min(11, g.y.fontSize - 2));
  const color = g.formats[vars[0]?.id]?.color ?? '#0057ff';
  const scales = vars.map((d) => {
    const v = d.sub[0].filter((x): x is number => typeof x === 'number');
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    const pad = (hi - lo) * 0.06 || 1;
    return scaleLinear().domain([lo - pad, hi + pad]).nice(4);
  });
  // Ticks well inside the cell, so labels of neighbouring cells never touch.
  const ticksOf = (i: number) => {
    const [lo, hi] = scales[i].domain();
    const m = (hi - lo) * 0.08;
    return scales[i].ticks(3).filter((t) => t > lo + m && t < hi - m);
  };
  const label = (i: number, t: number) => {
    const tt = ticksOf(i);
    return tickLabel(t, tt.length > 1 ? tt[1] - tt[0] : 1, null);
  };
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }} className="scatter-matrix">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + span / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {vars.map((dy, r) =>
          vars.map((dx, c) => {
            const x0 = c * (cell + gap);
            const y0 = r * (cell + gap);
            const sx = scales[c].copy().range([0, cell]);
            const sy = scales[r].copy().range([cell, 0]);
            const xs = dx.sub[0];
            const ys = dy.sub[0];
            let body;
            if (r === c) {
              const v = xs.filter((x): x is number => typeof x === 'number');
              const [lo, hi] = sx.domain();
              const nb = Math.max(4, Math.min(12, Math.round(Math.sqrt(v.length)) + 1));
              const w = (hi - lo) / nb;
              const counts = Array(nb).fill(0);
              for (const x of v) counts[Math.min(nb - 1, Math.max(0, Math.floor((x - lo) / w)))]++;
              const top = Math.max(1, ...counts);
              body = (
                <g className="sm-hist">
                  {counts.map((n, i) => (
                    <rect key={i} x={(i * cell) / nb} y={cell - (n / top) * (cell - 18)} width={cell / nb - 1} height={(n / top) * (cell - 18)} fill={color} fillOpacity={0.45} />
                  ))}
                  <text x={cell / 2} y={13} fontSize={fs + 1} fontWeight="bold" textAnchor="middle">
                    {dx.title}
                  </text>
                </g>
              );
            } else {
              body = (
                <g className="sm-points">
                  {xs.map((x, i) => {
                    const y = ys[i];
                    return typeof x === 'number' && typeof y === 'number' ? <circle key={i} cx={sx(x)} cy={sy(y)} r={2.4} fill={color} fillOpacity={0.6} /> : null;
                  })}
                </g>
              );
            }
            return (
              <g key={`${r}-${c}`} transform={`translate(${x0},${y0})`}>
                <rect width={cell} height={cell} fill="none" stroke={g.axisColor ?? '#222'} strokeWidth={0.8} />
                {body}
                {r === k - 1 &&
                  ticksOf(c).map((t) => (
                    <g key={t}>
                      <line x1={sx(t)} x2={sx(t)} y1={cell} y2={cell + 4} stroke="#222" />
                      <text x={sx(t)} y={cell + 14} fontSize={fs} textAnchor="middle">
                        {label(c, t)}
                      </text>
                    </g>
                  ))}
                {c === 0 &&
                  r !== 0 &&
                  ticksOf(r).map((t) => (
                    <g key={t}>
                      <line x1={-4} x2={0} y1={sy(t)} y2={sy(t)} stroke="#222" />
                      <text x={-6} y={sy(t) + 3} fontSize={fs} textAnchor="end">
                        {label(r, t)}
                      </text>
                    </g>
                  ))}
              </g>
            );
          }),
        )}
        {k < 2 && (
          <text x={60} y={30} fontSize={13} fill="#888">
            A scatterplot matrix needs two or more numeric variables.
          </text>
        )}
      </g>
    </svg>
  );
}
