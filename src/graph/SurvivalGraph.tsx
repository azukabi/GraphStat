import type { ReactNode } from 'react';
import type { DataTable, Graph } from '../model/types';
import { formatFor } from './defaults';
import { Frame, Grid, XAxisNumeric, YAxis, dashArray, frameStyle, makeScale, tickFormatter, xLabelBand, yAxisMargin } from './axes';
import { GraphTitle, Legend, PageBg, legendHeight, legendWidth, symbolPaint, type LegendItem } from './parts';
import { kaplanMeier, subjects } from '../stats/kaplan';
import { symbolPath, type GraphEvents } from './ColumnGraph';

/** Kaplan-Meier survival curves drawn as staircases, with ticks at censored times. */
export function SurvivalGraph({ graph, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const g = graph;
  const pct = g.survPercent !== false;
  const k = pct ? 100 : 1;
  const sets = g.dataSetIds
    .map((id, i) => {
      const subj = subjects(table, id);
      return { id, title: table.dataSets.find((d) => d.id === id)?.title ?? '', f: g.formats[id] ?? formatFor(i, g.colorScheme), subj, km: kaplanMeier(subj) };
    })
    .filter((s) => s.subj.length > 0);
  const maxT = Math.max(1, ...sets.flatMap((s) => s.subj.map((x) => x[0])));
  const H = g.plotHeight;
  const W = g.plotWidth ?? 360;
  const X = makeScale(g.x, [0, maxT], [0, W], false, true);
  const Y = makeScale(g.y, [0, k], [H, 0], false, true);
  const fx = tickFormatter(g.x, X.ticks, X.log);
  const fy = tickFormatter(g.y, Y.ticks, Y.log);
  const px = (v: number) => X.s(v) as number;
  // Cumulative incidence draws 1 - S, so the curve rises from 0.
  const inc = !!g.cumInc;
  const py = (v: number) => Y.s(inc ? k - v : v) as number;

  const fsx = frameStyle(g);
  const ml = Math.max(yAxisMargin(g.y, Y.ticks.map(fy), g), g.atRisk ? Math.max(...sets.map((s) => s.title.length), 14) * g.x.fontSize * 0.58 + 24 : 0);
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 : 16;
  const mbAxis = fsx.offset + xLabelBand(g.x, X.ticks.map(fx)) + (g.x.title ? g.x.titleSize * 1.8 : 0) + 8;
  // Number at risk at each X tick: subjects whose time is at or after the tick.
  const riskTicks = X.ticks.filter((t) => t >= 0 && t <= maxT);
  const riskRowH = Math.max(14, g.x.fontSize + 4);
  const riskH = g.atRisk && sets.length ? 22 + riskRowH * sets.length : 0;
  const mb = mbAxis + riskH;
  const legendItems: LegendItem[] = (g.showLegend ?? true) ? sets.filter((s) => s.f.legend !== false).map((s) => ({ id: s.id, title: s.title, f: { ...s.f, lineColor: s.f.lineColor ?? s.f.color }, symbol: false, line: true, bar: false })) : [];
  const legendW = legendWidth(legendItems, g);
  const width = Math.round(ml + W + 20 + legendW);
  const height = Math.round(mt + H + mb + legendHeight(legendItems, g, W));
  const ev = events;
  const sel = ev?.selected;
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

  const marks: ReactNode[] = sets.map((s) => {
    const color = s.f.lineColor ?? s.f.color;
    const w = s.f.lineWidth || 1.5;
    // Staircase: start at 100% at time 0, step down at each event time.
    let d = `M${px(0)},${py(k)}`;
    let lastS = 1;
    for (const st of s.km) {
      if (st.S !== lastS) {
        d += `H${px(st.t)}V${py(st.S * k)}`;
        lastS = st.S;
      }
    }
    d += `H${px(s.km[s.km.length - 1]?.t ?? 0)}`;
    const parts: ReactNode[] = [];
    if (g.type === 'survivalCI') {
      const band = (key: 'lo' | 'hi') => {
        let p = `M${px(0)},${py(k)}`;
        let last = 1;
        for (const st of s.km) {
          const v = st[key];
          if (v === null) continue;
          if (v !== last) {
            p += `H${px(st.t)}V${py(v * k)}`;
            last = v;
          }
        }
        return p + `H${px(s.km[s.km.length - 1]?.t ?? 0)}`;
      };
      parts.push(<path key="lo" d={band('lo')} fill="none" stroke={color} strokeWidth={Math.max(0.8, w * 0.6)} strokeDasharray="3 3" opacity={0.8} />);
      parts.push(<path key="hi" d={band('hi')} fill="none" stroke={color} strokeWidth={Math.max(0.8, w * 0.6)} strokeDasharray="3 3" opacity={0.8} />);
    }
    if (s.f.showArea) parts.push(<path key="area" className="km-area" d={`${d}V${py(0)}H${px(0)}Z`} fill={s.f.areaColor ?? color} fillOpacity={s.f.areaOpacity ?? 0.25} stroke="none" />);
    parts.push(<path key="km" className="km-curve" d={d} fill="none" stroke={color} strokeWidth={w} strokeDasharray={dashArray(s.f.linePattern, w)} />);
    // Censored subjects: a short vertical tick on the curve (or a symbol for each subject).
    if (g.type === 'survivalPoints') {
      const paint = symbolPaint(s.f);
      s.km.forEach((st, i) => parts.push(<path key={`p${i}`} d={symbolPath(s.f.symbolShape, px(st.t), py(st.S * k), s.f.symbolSize)} {...paint} />));
    } else if (g.censorMarks !== false) {
      s.km.forEach((st, i) => {
        if (!st.censored) return;
        const x = px(st.t);
        const y = py(st.S * k);
        const h = Math.max(4, s.f.symbolSize * 0.7);
        parts.push(<line key={`c${i}`} className="censor-mark" x1={x} x2={x} y1={y - h} y2={y + h} stroke={color} strokeWidth={Math.max(1, w)} />);
      });
    }
    return (
      <g key={s.id} className="km-set" onClick={clickDs(s.id)} onContextMenu={ctxDs(s.id)} style={ev ? { cursor: 'pointer' } : undefined} opacity={sel && sel !== s.id ? 0.45 : 1}>
        {parts}
      </g>
    );
  });

  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }}>
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={ev ? () => ev.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        <Grid g={g} W={W} H={H} x={{ ticks: X.ticks, minors: X.minors, p: px }} y={{ ticks: Y.ticks, minors: Y.minors, p: py }} />
        <Frame g={g} W={W} H={H} />
        <YAxis g={g} axis={g.y} H={H} W={W} sc={Y} fmt={fy} ml={ml} onAxis={ev ? () => ev.onAxis?.('y') : undefined} />
        <XAxisNumeric g={g} axis={g.x} H={H} W={W} sc={X} fmt={fx} onAxis={ev ? () => ev.onAxis?.('x') : undefined} />
        {marks}
        {riskH > 0 && (
          <g className="at-risk" transform={`translate(0,${H + mbAxis})`} fontSize={g.x.fontSize}>
            <text x={-16} y={12} textAnchor="end" fontWeight="bold">
              Number at risk
            </text>
            {sets.map((s, i) => (
              <g key={s.id} transform={`translate(0,${22 + i * riskRowH + riskRowH - 4})`}>
                <text x={-16} textAnchor="end" fill={s.f.lineColor ?? s.f.color}>
                  {s.title}
                </text>
                {riskTicks.map((t) => (
                  <text key={t} x={px(t)} textAnchor="middle">
                    {s.subj.filter((x) => x[0] >= t).length}
                  </text>
                ))}
              </g>
            ))}
          </g>
        )}
        {legendItems.length > 0 && <Legend g={g} items={legendItems} x={W + 22} W={W} bottomY={H + mb} onItem={ev ? clickDs : undefined} />}
        {sets.length === 0 && (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill="#888">
            Enter times and 1 (event) or 0 (censored)
          </text>
        )}
      </g>
    </svg>
  );
}
