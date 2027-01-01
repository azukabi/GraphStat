// 0.24 graphs: the slope chart (each subject's change across the columns, coloured by whether it
// went up or down, with the mean drawn bold) and the radar chart (one shape per data set or row,
// one spoke per row or variable).
import type { DataTable, Graph } from '../model/types';
import { buildColumns, type GraphEvents } from './ColumnGraph';
import { groupedCells } from './GroupedGraph';
import { makeScale, tickFormatter } from './axes';
import { centerOf, GraphTitle, PageBg } from './parts';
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

export function SlopeGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const cols = buildColumns(g, table);
  if (cols.length < 2 || table.yFormat !== 'raw') return <Empty text="A slope chart needs two or more columns of raw values" />;
  const colors = schemeById(g.colorScheme).colors;
  const up = g.formats[cols[0].id]?.color ?? colors[0];
  const down = g.formats[cols[1].id]?.color ?? colors[1];
  const nRows = Math.max(...cols.map((c) => c.byRow.length));
  const all = cols.flatMap((c) => c.byRow.filter((v): v is number => v !== null && v !== undefined));
  if (!all.length) return <Empty text="No values to draw" />;
  const W = Math.max(160, (g.plotWidth ?? 120 * cols.length) as number);
  const H = g.plotHeight;
  const fs = g.y.fontSize;
  const ml = 56 + (g.y.title ? g.y.titleSize * 1.6 : 0);
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 18;
  const mb = 34 + (g.x.title ? g.x.titleSize * 1.8 : 0);
  const width = Math.round(ml + W + 110);
  const height = Math.round(mt + H + mb);
  const Y = makeScale(g.y, all, [H, 0], false, g.y.min === 0);
  const fy = tickFormatter(g.y, Y.ticks, Y.log);
  const xs = cols.map((_, i) => (cols.length === 1 ? W / 2 : (i * W) / (cols.length - 1)));
  const lines: { pts: [number, number][]; dir: number }[] = [];
  let nUp = 0;
  let nDown = 0;
  for (let r = 0; r < nRows; r++) {
    const pts: [number, number][] = [];
    const vals: number[] = [];
    cols.forEach((c, i) => {
      const v = c.byRow[r];
      if (v !== null && v !== undefined && (!Y.log || v > 0)) {
        pts.push([xs[i], Y.s(v) as number]);
        vals.push(v);
      }
    });
    if (pts.length < 2) continue;
    const dir = Math.sign(vals[vals.length - 1] - vals[0]);
    if (dir > 0) nUp++;
    else if (dir < 0) nDown++;
    lines.push({ pts, dir });
  }
  const means = cols.map((c) => {
    const v = c.byRow.filter((x): x is number => x !== null && x !== undefined);
    return v.length ? (g.center === 'median' ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : v.reduce((a, b) => a + b, 0) / v.length) : NaN;
  });
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="slope-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        <g onDoubleClick={() => events?.onAxis?.('y')}>
          <line x1={-12} x2={-12} y1={0} y2={H} stroke={g.axisColor ?? '#000'} strokeWidth={g.axisWidth ?? 1} />
          {Y.ticks.map((t, k) => (
            <g key={k} transform={`translate(-12,${Y.s(t)})`}>
              <line x1={-5} x2={0} stroke={g.axisColor ?? '#000'} />
              <text x={-8} y={fs * 0.35} textAnchor="end" fontSize={fs}>
                {fy(t)}
              </text>
            </g>
          ))}
          {g.y.title && (
            <text className="gs-edit" data-edit="y" transform={`translate(${-48},${H / 2}) rotate(-90)`} textAnchor="middle" fontSize={g.y.titleSize} fontWeight={g.y.titleBold === false ? undefined : 'bold'}>
              {g.y.title}
            </text>
          )}
        </g>
        {xs.map((x, i) => (
          <g key={`c${i}`}>
            <line x1={x} x2={x} y1={0} y2={H} stroke="#d5d9df" strokeWidth={1} />
            <text x={x} y={H + 18} textAnchor="middle" fontSize={g.x.fontSize} onClick={(e) => events?.onDataSet?.(cols[i].id, e.detail >= 2)}>
              {cols[i].title}
            </text>
          </g>
        ))}
        <g className="slope-lines" fill="none">
          {lines.map((l, k) => (
            <polyline key={k} points={l.pts.map((p) => `${p[0]},${p[1]}`).join(' ')} stroke={l.dir > 0 ? up : l.dir < 0 ? down : '#9aa4b2'} strokeWidth={1.3} strokeOpacity={0.75} />
          ))}
          {lines.map((l, k) =>
            l.pts.map((p, q) => <circle key={`${k}-${q}`} cx={p[0]} cy={p[1]} r={2.6} fill={l.dir > 0 ? up : l.dir < 0 ? down : '#9aa4b2'} />),
          )}
        </g>
        {g.center !== 'none' && means.every(Number.isFinite) && (
          <g className="slope-mean">
            <polyline points={means.map((m, i) => `${xs[i]},${Y.s(m)}`).join(' ')} fill="none" stroke="#1b1b3a" strokeWidth={3.2} />
            {means.map((m, i) => (
              <rect key={i} x={xs[i] - 5} y={(Y.s(m) as number) - 5} width={10} height={10} fill="#1b1b3a" />
            ))}
          </g>
        )}
        {g.x.title && (
          <text className="gs-edit" data-edit="x" x={W / 2} y={H + 24 + g.x.titleSize * 1.3} textAnchor="middle" fontSize={g.x.titleSize} fontWeight="bold">
            {g.x.title}
          </text>
        )}
        <g transform={`translate(${W + 18},4)`} fontSize={11} className="slope-legend">
          <line x1={0} x2={16} y1={0} y2={0} stroke={up} strokeWidth={2} />
          <text x={22} y={4}>Up ({nUp})</text>
          <line x1={0} x2={16} y1={18} y2={18} stroke={down} strokeWidth={2} />
          <text x={22} y={22}>Down ({nDown})</text>
          {g.center !== 'none' && (
            <>
              <line x1={0} x2={16} y1={36} y2={36} stroke="#1b1b3a" strokeWidth={3.2} />
              <text x={22} y={40}>{g.center === 'median' ? 'Median' : 'Mean'}</text>
            </>
          )}
        </g>
      </g>
    </svg>
  );
}

/** Radar data: spokes and one series of values per shape. */
export function radarData(g: Graph, table: DataTable): { spokes: string[]; series: { id: string; title: string; values: number[] }[] } {
  if (table.kind === 'multivar') {
    // Spokes are the numeric columns; each row is a shape (up to 12).
    const ds = g.dataSetIds.map((id) => table.dataSets.find((d) => d.id === id)).filter((d) => d && !d.text?.some((t) => t));
    const n = Math.min(12, table.rowCount);
    const series = [];
    for (let r = 0; r < n; r++) {
      const values = ds.map((d) => {
        const v = d!.sub[0]?.[r];
        return typeof v === 'number' ? v : NaN;
      });
      if (values.some(Number.isFinite)) series.push({ id: `row${r}`, title: table.rowTitles?.[r] || `Row ${r + 1}`, values });
    }
    return { spokes: ds.map((d) => d!.title), series };
  }
  const { rows, cells } = groupedCells(g, table);
  return {
    spokes: rows,
    series: g.dataSetIds.map((id, j) => ({ id, title: table.dataSets.find((d) => d.id === id)?.title ?? '', values: cells.map((ln) => (ln[j] && ln[j]!.n ? centerOf(g, ln[j]!) : NaN)) })),
  };
}

export function RadarGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const { spokes, series } = radarData(g, table);
  if (spokes.length < 3 || !series.length) return <Empty text="A radar chart needs three or more spokes (rows or variables)" />;
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  const R = Math.max(90, Math.min(g.plotHeight, g.plotWidth ?? 300) / 2);
  const fs = g.x.fontSize;
  const labPad = Math.max(...spokes.map((s) => s.length)) * fs * 0.55 + 12;
  const cx = labPad + R;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 16;
  const cy = mt + R + fs * 1.6;
  const legendW = Math.max(...series.map((s) => s.title.length)) * 6.5 + 30;
  const width = Math.round(cx + R + labPad + legendW);
  const height = Math.round(cy + R + fs * 2 + 10);
  const lo = g.y.min ?? Math.min(0, ...all);
  const Y = makeScale({ ...g.y, scale: 'linear', min: lo }, all.length ? all : [0, 1], [0, R], false, true);
  const ticks = Y.ticks.filter((t) => t >= lo);
  const fy = tickFormatter(g.y, Y.ticks, false);
  const ang = (k: number) => -Math.PI / 2 + (2 * Math.PI * k) / spokes.length;
  const pt = (k: number, v: number) => {
    const r = Math.max(0, Y.s(v) as number);
    return [cx + r * Math.cos(ang(k)), cy + r * Math.sin(ang(k))];
  };
  const colors = schemeById(g.colorScheme).colors;
  const colorOf = (id: string, i: number) => g.formats[id]?.color ?? colors[i % colors.length];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="radar-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={cx} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g className="radar-grid" fill="none" stroke="#d5d9df">
        {ticks.map((t, i) => (
          <polygon key={i} points={spokes.map((_, k) => pt(k, t).join(',')).join(' ')} />
        ))}
        {spokes.map((_, k) => {
          const [x, y] = pt(k, Y.s.domain()[1] as number);
          return <line key={k} x1={cx} y1={cy} x2={x} y2={y} />;
        })}
      </g>
      <g onDoubleClick={() => events?.onAxis?.('y')}>
        {ticks.map((t, i) => (
          <text key={i} x={cx + 3} y={cy - (Y.s(t) as number) - 2} fontSize={9} fill="#667085">
            {fy(t)}
          </text>
        ))}
      </g>
      {spokes.map((s, k) => {
        const [x, y] = pt(k, Y.s.domain()[1] as number);
        const c = Math.cos(ang(k));
        return (
          <text key={k} x={x + c * 8} y={y + Math.sin(ang(k)) * (fs * 0.9 + 6) + fs * 0.35} textAnchor={Math.abs(c) < 0.2 ? 'middle' : c > 0 ? 'start' : 'end'} fontSize={fs} onDoubleClick={() => events?.onAxis?.('x')}>
            {s}
          </text>
        );
      })}
      {series.map((s, i) => {
        const pts = s.values.map((v, k) => (Number.isFinite(v) ? pt(k, v) : pt(k, lo)));
        const col = colorOf(s.id, i);
        return (
          <g key={s.id} className="radar-shape" onClick={(e) => events?.onDataSet?.(s.id, e.detail >= 2)}>
            <polygon points={pts.map((p) => p.join(',')).join(' ')} fill={col} fillOpacity={0.18} stroke={col} strokeWidth={2} />
            {pts.map((p, k) => (Number.isFinite(s.values[k]) ? <circle key={k} cx={p[0]} cy={p[1]} r={3} fill={col} /> : null))}
          </g>
        );
      })}
      <g transform={`translate(${cx + R + labPad},${mt + 6})`} fontSize={11} className="radar-legend">
        {series.map((s, i) => (
          <g key={s.id} transform={`translate(0,${i * 16})`}>
            <rect width={11} height={11} fill={colorOf(s.id, i)} />
            <text x={16} y={10}>
              {s.title}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
