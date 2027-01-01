import { scaleLinear } from 'd3-scale';
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { GraphTitle, PageBg } from './parts';
import { tickLabel } from '../model/format';
import { formatFor } from './defaults';
import { isExcluded } from '../model/table';

/** The variables a panels graph uses: split by a text column, X and Y numeric columns (the first that fit, unless chosen). */
export function panelVars(table: DataTable, g: Graph) {
  const text = table.dataSets.filter((d) => d.text?.some((t) => t));
  const nums = table.dataSets.filter((d) => !d.text?.some((t) => t) && d.sub[0]?.some((v) => typeof v === 'number'));
  const by = text.find((d) => d.id === g.panels?.by) ?? text[0];
  const x = nums.find((d) => d.id === g.panels?.x) ?? nums[0];
  const y = nums.find((d) => d.id === g.panels?.y) ?? nums.find((d) => d !== x);
  return { by, x, y };
}

/** Small multiples (0.17): one scatter panel per value of a text column, all on the same axes. */
export function PanelsGraph({ graph, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const g = graph;
  const { by, x, y } = panelVars(table, g);
  const fs = Math.max(9, g.y.fontSize - 1);
  if (!by || !x || !y) {
    return (
      <svg xmlns="http://www.w3.org/2000/svg" width={420} height={120} className="panels-graph">
        <text x={20} y={60} fontSize={13} fill="#888">
          Panels need a text column to split by and two number columns.
        </text>
      </svg>
    );
  }
  const n = Math.max(x.sub[0].length, y.sub[0].length, by.text?.length ?? 0);
  const pts: { lev: string; x: number; y: number }[] = [];
  for (let r = 0; r < n; r++) {
    const lev = by.text?.[r];
    const xv = x.sub[0][r];
    const yv = y.sub[0][r];
    if (!lev || typeof xv !== 'number' || typeof yv !== 'number' || isExcluded(x, 0, r) || isExcluded(y, 0, r)) continue;
    pts.push({ lev, x: xv, y: yv });
  }
  const levels = [...new Set(pts.map((p) => p.lev))];
  const k = levels.length;
  const ncol = Math.min(k, k <= 4 ? k : Math.ceil(Math.sqrt(k)));
  const nrow = Math.ceil(k / Math.max(1, ncol));
  const cell = Math.max(120, Math.min(220, Math.round((g.plotHeight * 1.2) / Math.max(1, nrow))));
  const gap = 24;
  const ml = 56;
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 : 16) + 18;
  const mb = 50;
  const width = ml + ncol * cell + (ncol - 1) * gap + 16;
  const height = mt + nrow * (cell + 22) - 22 + mb;
  const pad = (lo: number, hi: number) => (hi - lo) * 0.06 || 1;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const X = scaleLinear().domain([Math.min(...xs) - pad(Math.min(...xs), Math.max(...xs)), Math.max(...xs) + pad(Math.min(...xs), Math.max(...xs))]).nice(4).range([0, cell]);
  const Y = scaleLinear().domain([Math.min(...ys) - pad(Math.min(...ys), Math.max(...ys)), Math.max(...ys) + pad(Math.min(...ys), Math.max(...ys))]).nice(4).range([cell, 0]);
  // Ticks kept off the panel edges, so labels of neighbouring panels never touch.
  const inner = (sc: typeof X, n: number) => {
    const [lo, hi] = sc.domain();
    const m = (hi - lo) * 0.04;
    return sc.ticks(n).filter((t) => t >= lo + m && t <= hi - m);
  };
  const xt = inner(X, 4);
  const yt = Y.ticks(4);

  const lab = (t: number, tt: number[]) => tickLabel(t, tt.length > 1 ? tt[1] - tt[0] : 1, null);
  const f = g.formats[x.id] ?? formatFor(0, g.colorScheme);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }} className="panels-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + (width - ml) / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      {levels.map((lev, i) => {
        const r = Math.floor(i / ncol);
        const c = i % ncol;
        const x0 = ml + c * (cell + gap);
        const y0 = mt + r * (cell + 22);
        return (
          <g key={lev} className="panel" transform={`translate(${x0},${y0})`}>
            <rect y={-18} width={cell} height={16} fill="#eef2f5" />
            <text x={cell / 2} y={-6} fontSize={fs} textAnchor="middle" fontWeight="bold">
              {lev}
            </text>
            <rect width={cell} height={cell} fill="none" stroke={g.axisColor ?? '#222'} strokeWidth={0.8} />
            {pts
              .filter((p) => p.lev === lev)
              .map((p, j) => (
                <circle key={j} className="panel-point" cx={X(p.x)} cy={Y(p.y)} r={Math.max(2, f.symbolSize / 3)} fill={f.color} fillOpacity={0.7} />
              ))}
            {r === nrow - 1 || i + ncol >= k
              ? xt.map((t) => (
                  <g key={t}>
                    <line x1={X(t)} x2={X(t)} y1={cell} y2={cell + 4} stroke="#222" />
                    <text x={X(t)} y={cell + 15} fontSize={fs - 1} textAnchor="middle">
                      {lab(t, xt)}
                    </text>
                  </g>
                ))
              : null}
            {c === 0 &&
              yt.map((t) => (
                <g key={t}>
                  <line x1={-4} x2={0} y1={Y(t)} y2={Y(t)} stroke="#222" />
                  <text x={-6} y={Y(t) + 3} fontSize={fs - 1} textAnchor="end">
                    {lab(t, yt)}
                  </text>
                </g>
              ))}
          </g>
        );
      })}
      <text x={ml + (width - ml - 16) / 2} y={height - 10} fontSize={fs + 1} textAnchor="middle" fontWeight="bold">
        {x.title}
      </text>
      <text transform={`translate(14,${mt + (height - mt - mb) / 2}) rotate(-90)`} fontSize={fs + 1} textAnchor="middle" fontWeight="bold">
        {y.title}
      </text>
    </svg>
  );
}
