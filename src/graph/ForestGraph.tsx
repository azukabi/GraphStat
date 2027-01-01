// Forest plot graph (0.20): one row per subgroup or study from a multiple variables table,
// with its estimate as a square and its confidence limits as a line, and a reference line.
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { makeScale, tickFormatter } from './axes';
import { GraphTitle, PageBg } from './parts';

export interface ForestSpec {
  label: number | null;
  est: number;
  lo: number;
  hi: number;
  log: boolean;
  ref: number;
}

/** Which columns the forest plot uses. By default the first text column labels the rows and the first three number columns are the estimate and its limits. */
export function forestSpec(g: Graph, table: DataTable): ForestSpec {
  const isText = (i: number) => !!table.dataSets[i]?.text?.some((t) => t);
  const textCols = table.dataSets.map((_, i) => i).filter(isText);
  const numCols = table.dataSets.map((_, i) => i).filter((i) => !isText(i));
  const f = g.forest;
  const n = table.dataSets.length;
  const ok = (i: number | null | undefined, d: number) => (typeof i === 'number' && i >= 0 && i < n ? i : d);
  const est = ok(f?.est, numCols[0] ?? 0);
  const lo = ok(f?.lo, numCols[1] ?? 0);
  const hi = ok(f?.hi, numCols[2] ?? 0);
  const label = f ? (f.label === null ? null : ok(f.label, textCols[0] ?? -1)) : textCols[0] ?? null;
  const log = f?.log ?? false;
  return { label: label !== null && label >= 0 ? label : null, est, lo, hi, log, ref: f?.ref ?? (log ? 1 : 0) };
}

export function ForestGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const sp = forestSpec(g, table);
  const ev = events;
  const col = (i: number) => table.dataSets[i]?.sub[0] ?? [];
  const E = col(sp.est);
  const L = col(sp.lo);
  const U = col(sp.hi);
  const labels = sp.label === null ? null : table.dataSets[sp.label];
  const rows: { label: string; e: number | null; lo: number | null; hi: number | null; head: boolean }[] = [];
  for (let r = 0; r < table.rowCount; r++) {
    const lab = labels ? labels.text?.[r] ?? (labels.sub[0][r] ?? '').toString() : table.rowTitles[r] ?? `Row ${r + 1}`;
    const e = E[r] ?? null;
    const lo = L[r] ?? null;
    const hi = U[r] ?? null;
    if (!lab && e === null) continue;
    rows.push({ label: String(lab ?? ''), e, lo, hi, head: e === null && lo === null && hi === null });
  }
  const pos = (v: number | null): v is number => typeof v === 'number' && Number.isFinite(v) && (!sp.log || v > 0);
  const vals = rows.flatMap((r) => [r.e, r.lo, r.hi]).filter(pos);
  vals.push(sp.ref);
  const rowH = Math.max(16, Math.min(28, g.plotHeight / Math.max(1, rows.length)));
  const W = g.plotWidth ?? 320;
  const H = rows.length * rowH;
  const axis = { ...g.x, scale: sp.log ? ('log10' as const) : g.x.scale === 'log10' ? ('linear' as const) : g.x.scale };
  const X = makeScale(axis, vals, [0, W], false);
  const fx = tickFormatter(axis, X.ticks, X.log);
  const px = (v: number) => X.s(v) as number;
  const fs = g.y.fontSize;
  const ml = Math.max(40, ...rows.map((r) => r.label.length * fs * 0.56)) + 16;
  const mr = 130;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 18 : 26;
  const mb = 24 + (g.x.title ? g.x.titleSize * 1.8 : 0);
  const width = Math.round(ml + W + mr);
  const height = Math.round(mt + H + mb);
  const color = g.formats[table.dataSets[sp.est]?.id]?.color ?? '#1f4e8c';
  const sig = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : +v.toPrecision(3) + '');
  const name = (i: number) => table.dataSets[i]?.title ?? '';
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }} className="forest-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={ev ? () => ev.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        <text x={W + 12} y={-8} fontSize={fs} fontWeight="bold">
          {name(sp.est)} [{name(sp.lo)}, {name(sp.hi)}]
        </text>
        {pos(sp.ref) && <line className="forest-ref" x1={px(sp.ref)} x2={px(sp.ref)} y1={-4} y2={H} stroke="#888" strokeDasharray="4 3" />}
        {rows.map((r, i) => {
          const y = i * rowH + rowH / 2;
          return (
            <g key={i} className="forest-row">
              <text x={-10} y={y + fs * 0.35} textAnchor="end" fontSize={fs} fontWeight={r.head ? 'bold' : undefined} onDoubleClick={() => ev?.onAxis?.('y')}>
                {r.label}
              </text>
              {pos(r.lo) && pos(r.hi) && <line x1={px(Math.max(r.lo, X.s.domain()[0] as number))} x2={px(Math.min(r.hi, X.s.domain()[1] as number))} y1={y} y2={y} stroke={color} strokeWidth={1.5} />}
              {pos(r.e) && <rect className="forest-est" x={px(r.e) - 4.5} y={y - 4.5} width={9} height={9} fill={color} />}
              {pos(r.e) && (
                <text x={W + 12} y={y + fs * 0.35} fontSize={fs}>
                  {sig(r.e)}
                  {pos(r.lo) && pos(r.hi) ? ` [${sig(r.lo)}, ${sig(r.hi)}]` : ''}
                </text>
              )}
            </g>
          );
        })}
        <g transform={`translate(0,${H + 4})`} onDoubleClick={() => ev?.onAxis?.('x')}>
          <line x1={0} x2={W} y1={0} y2={0} stroke={g.axisColor ?? '#000'} strokeWidth={g.axisWidth ?? 1} />
          {X.ticks.map((t, k) => (
            <g key={k} transform={`translate(${px(t)},0)`}>
              <line y1={0} y2={5} stroke={g.axisColor ?? '#000'} />
              <text y={17} textAnchor="middle" fontSize={g.x.fontSize}>
                {fx(t)}
              </text>
            </g>
          ))}
          {g.x.title && (
            <text className="gs-edit" data-edit="x" x={W / 2} y={20 + g.x.titleSize * 1.3} textAnchor="middle" fontSize={g.x.titleSize}>
              {g.x.title}
            </text>
          )}
        </g>
        {rows.length === 0 && (
          <text x={W / 2} y={20} textAnchor="middle" fontSize={13} fill="#888">
            Choose the estimate and limit columns in Format Graph
          </text>
        )}
      </g>
    </svg>
  );
}
