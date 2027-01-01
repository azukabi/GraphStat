// 0.27 graphs: the dumbbell (one row per subject, a line from its first value to its last with a
// dot at each end) and the lollipop (a thin stick from the axis to a dot).
import type { DataTable, Graph } from '../model/types';
import { buildColumns, type GraphEvents } from './ColumnGraph';
import { makeScale, tickFormatter } from './axes';
import { GraphTitle, PageBg } from './parts';
import { schemeById } from './schemes';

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

const LABEL_W = 110;

function rowLabel(table: DataTable, r: number) {
  const t = table.rowTitles[r];
  return t && String(t).trim() ? String(t) : `Row ${r + 1}`;
}

/** Each row is a line between the first and the last column, with a dot at each end. */
export function DumbbellGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const cols = buildColumns(g, table);
  if (cols.length < 2) return <Empty text="A dumbbell plot needs two columns" />;
  const colors = schemeById(g.colorScheme).colors;
  const first = cols[0];
  const last = cols[cols.length - 1];
  const cFirst = g.formats[first.id]?.color ?? colors[0];
  const cLast = g.formats[last.id]?.color ?? colors[1 % colors.length];
  const nRows = Math.max(first.byRow.length, last.byRow.length);
  const rows: { r: number; a: number; b: number }[] = [];
  for (let r = 0; r < nRows; r++) {
    const a = first.byRow[r];
    const b = last.byRow[r];
    if (a === null || a === undefined || b === null || b === undefined) continue;
    rows.push({ r, a, b });
  }
  if (!rows.length) return <Empty text="No pairs of values to draw" />;
  if (g.sortRows === 'value') rows.sort((p, q) => p.a - q.a);
  else if (g.sortRows === 'change') rows.sort((p, q) => p.b - p.a - (q.b - q.a));
  const all = rows.flatMap((p) => [p.a, p.b]);
  const W = Math.max(200, (g.plotWidth ?? 360) as number);
  const rowH = Math.max(14, Math.min(28, 420 / rows.length));
  const H = Math.round(rows.length * rowH);
  const ml = LABEL_W;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 18;
  const mb = 40 + (g.x.title ? g.x.titleSize * 1.8 : 0);
  const width = Math.round(ml + W + 120);
  const height = mt + H + mb;
  const X = makeScale(g.x, all, [0, W], false);
  const fx = tickFormatter(g.x, X.ticks, X.log);
  const y = (i: number) => i * rowH + rowH / 2;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="dumbbell-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {X.ticks.map((t, k) => (
          <g key={k}>
            <line x1={X.s(t)} x2={X.s(t)} y1={0} y2={H} stroke="#e4e7eb" />
            <text x={X.s(t)} y={H + 16} textAnchor="middle" fontSize={g.x.fontSize}>
              {fx(t)}
            </text>
          </g>
        ))}
        <line x1={0} x2={W} y1={H} y2={H} stroke={g.axisColor ?? '#000'} strokeWidth={g.axisWidth ?? 1} />
        {rows.map((p, i) => (
          <g key={p.r} className="dumbbell-row">
            <text x={-8} y={y(i) + 4} textAnchor="end" fontSize={g.y.fontSize}>
              {rowLabel(table, p.r)}
            </text>
            <line x1={X.s(p.a)} x2={X.s(p.b)} y1={y(i)} y2={y(i)} stroke="#b7bec6" strokeWidth={2.5} strokeLinecap="round" />
            <circle cx={X.s(p.a)} cy={y(i)} r={5} fill={cFirst} onClick={(e) => events?.onDataSet?.(first.id, e.detail >= 2)} />
            <circle cx={X.s(p.b)} cy={y(i)} r={5} fill={cLast} onClick={(e) => events?.onDataSet?.(last.id, e.detail >= 2)} />
          </g>
        ))}
        {g.x.title && (
          <text className="gs-edit" data-edit="x" x={W / 2} y={H + 20 + g.x.titleSize * 1.4} textAnchor="middle" fontSize={g.x.titleSize} fontWeight="bold">
            {g.x.title}
          </text>
        )}
        {g.showLegend !== false && (
          <g transform={`translate(${W + 16},2)`} fontSize={11} className="dumbbell-legend">
            <circle cx={5} cy={5} r={5} fill={cFirst} />
            <text x={16} y={9}>{first.title}</text>
            <circle cx={5} cy={25} r={5} fill={cLast} />
            <text x={16} y={29}>{last.title}</text>
          </g>
        )}
      </g>
    </svg>
  );
}

/** A stick from the axis to a dot: one per row when a single column is plotted, else one per group. */
export function LollipopGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const cols = buildColumns(g, table);
  if (!cols.length) return <Empty text="Nothing to draw" />;
  const colors = schemeById(g.colorScheme).colors;
  const perRow = cols.length === 1;
  const items: { label: string; value: number; color: string; id: string }[] = [];
  if (perRow) {
    const c = cols[0];
    const color = g.formats[c.id]?.color ?? colors[0];
    c.byRow.forEach((v, r) => {
      if (v !== null && v !== undefined) items.push({ label: rowLabel(table, r), value: v, color, id: c.id });
    });
  } else {
    cols.forEach((c, i) => {
      const v = g.center === 'median' ? c.s.median : c.s.mean;
      if (v !== null && v !== undefined && Number.isFinite(v)) items.push({ label: c.title, value: v, color: g.formats[c.id]?.color ?? colors[i % colors.length], id: c.id });
    });
  }
  if (!items.length) return <Empty text="No values to draw" />;
  if (g.sortRows === 'value') items.sort((a, b) => a.value - b.value);
  const vals = items.map((i) => i.value);
  const base = Math.min(0, ...vals);
  const W = Math.max(200, (g.plotWidth ?? 360) as number);
  const rowH = Math.max(14, Math.min(30, 420 / items.length));
  const H = Math.round(items.length * rowH);
  const ml = LABEL_W;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 18;
  const mb = 40 + (g.x.title ? g.x.titleSize * 1.8 : 0);
  const width = Math.round(ml + W + 40);
  const height = mt + H + mb;
  const X = makeScale(g.x, [...vals, base], [0, W], false);
  const fx = tickFormatter(g.x, X.ticks, X.log);
  const y = (i: number) => i * rowH + rowH / 2;
  const x0 = X.s(Math.max(base, (X.s.domain() as number[])[0])) as number;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="lollipop-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {X.ticks.map((t, k) => (
          <g key={k}>
            <line x1={X.s(t)} x2={X.s(t)} y1={0} y2={H} stroke="#e4e7eb" />
            <text x={X.s(t)} y={H + 16} textAnchor="middle" fontSize={g.x.fontSize}>
              {fx(t)}
            </text>
          </g>
        ))}
        <line x1={0} x2={W} y1={H} y2={H} stroke={g.axisColor ?? '#000'} strokeWidth={g.axisWidth ?? 1} />
        {items.map((it, i) => (
          <g key={i} className="lollipop-row" onClick={(e) => events?.onDataSet?.(it.id, e.detail >= 2)}>
            <text x={-8} y={y(i) + 4} textAnchor="end" fontSize={g.y.fontSize}>
              {it.label}
            </text>
            <line x1={x0} x2={X.s(it.value)} y1={y(i)} y2={y(i)} stroke={it.color} strokeWidth={2} strokeOpacity={0.6} />
            <circle cx={X.s(it.value)} cy={y(i)} r={Math.max(4, rowH / 5)} fill={it.color} />
          </g>
        ))}
        {g.x.title && (
          <text className="gs-edit" data-edit="x" x={W / 2} y={H + 20 + g.x.titleSize * 1.4} textAnchor="middle" fontSize={g.x.titleSize} fontWeight="bold">
            {g.x.title}
          </text>
        )}
      </g>
    </svg>
  );
}
