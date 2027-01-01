import { dendroSegments, hclust } from './hclust';
import type { ReactNode } from 'react';
import type { DataTable, Graph } from '../model/types';
import { isExcluded, summaryRows, trimRowCount } from '../model/table';
import { fromSummary, summarize, type ColumnSummary } from '../stats/describe';
import { formatFor } from './defaults';
import { symbolPath, type Bracket, type GraphEvents } from './ColumnGraph';
import { HorizontalLayout, uprightText } from './horizontal';
import { AxisHandle, Frame, Grid, YAxis, frameStyle, makeScale, tickFormatter, tickLen, titleFont, xLabelBand, yAxisMargin } from './axes';
import { ErrorBar, GraphTitle, Legend, PageBg, PatternDefs, barFill, centerOf, errorRange, legendHeight, legendWidth, symbolPaint, whiskerRange, type LegendItem } from './parts';
import { schemeById } from './schemes';
import { heatColor, HEAT_MAPS } from './heat';

/** Summary of each cell of a grouped table: [row][data set on graph]. */
export function groupedCells(graph: Graph, table: DataTable): { rows: string[]; cells: (ColumnSummary | null)[][] } {
  const nRows = trimRowCount(table);
  const rows: string[] = [];
  const cells: (ColumnSummary | null)[][] = [];
  for (let r = 0; r < nRows; r++) {
    const line = graph.dataSetIds.map((id) => {
      const ds = table.dataSets.find((d) => d.id === id);
      if (!ds) return null;
      if (table.yFormat !== 'raw') {
        const s = summaryRows(table, ds, nRows)[r];
        return s ? fromSummary(s.mean, s.sd ?? NaN, s.n, s.sem, s.fixed) : null;
      }
      const vals: number[] = [];
      ds.sub.forEach((col, k) => {
        const v = col[r];
        if (v !== null && v !== undefined && Number.isFinite(v) && !isExcluded(ds, k, r)) vals.push(v);
      });
      return vals.length ? summarize(vals) : null;
    });
    if (line.every((c) => c === null) && !table.rowTitles[r]) continue;
    rows.push(table.rowTitles[r] || `Row ${r + 1}`);
    cells.push(line);
  }
  return { rows, cells };
}

export function GroupedGraph({ graph, table, events, brackets = [] }: { graph: Graph; table: DataTable; events?: GraphEvents; brackets?: Bracket[] }) {
  const g = graph;
  if (g.type === 'heatmap') return <HeatMap graph={g} table={table} events={events} />;
  const { rows, cells } = groupedCells(g, table);
  const sets = g.dataSetIds.map((id, i) => ({ id, title: table.dataSets.find((d) => d.id === id)?.title ?? '', f: g.formats[id] ?? formatFor(i, g.colorScheme) }));
  const k = Math.max(1, sets.length);
  const raw = table.yFormat === 'raw';
  const type = !raw && (g.type === 'groupedScatter' || g.type === 'groupedScatterBar' || g.type === 'groupedBox') ? (g.type === 'groupedScatter' ? 'groupedLine' : 'groupedBar') : g.type;
  const stacked = type === 'stackedBar';
  const separated = type === 'separatedBar';
  const line = type === 'groupedLine';
  const box = type === 'groupedBox';
  const scatter = type === 'groupedScatter' || type === 'groupedScatterBar';
  const barsDefault = type === 'groupedBar' || type === 'groupedScatterBar' || stacked || separated;
  const showBarOf = (f: (typeof sets)[number]['f']) => f.showBars ?? barsDefault;
  const anyBars = sets.some((s) => showBarOf(s.f));

  // y extent
  const ext: number[] = [];
  cells.forEach((ln) => {
    let pos = 0;
    let neg = 0;
    ln.forEach((s) => {
      if (!s || !s.n) return;
      const c = centerOf(g, s);
      if (stacked) {
        if (c >= 0) pos += c;
        else neg += c;
        ext.push(pos, neg);
        return;
      }
      if (g.center !== 'none') ext.push(c);
      const er = errorRange(g, s);
      if (er) ext.push(er[0], er[1]);
      if ((scatter || box) && raw) ext.push(s.min, s.max);
    });
  });
  const baseVal = g.baseline === 'value' && g.baselineAt !== undefined ? g.baselineAt : 0;
  const H = g.plotHeight;
  const bw = g.columnWidth;
  const nGroups = separated ? k : Math.max(1, rows.length);
  const perGroup = separated ? Math.max(1, rows.length) : k;
  const groupW = stacked ? bw * 1.6 : line ? bw * 1.6 : bw * perGroup;
  const gap = Math.max(14, bw * 0.8);
  const W = nGroups * (groupW + gap);
  const groupX0 = (r: number) => r * (groupW + gap) + gap / 2;
  const Y = makeScale(g.y, ext, [H, 0], true, anyBars);
  const fy = tickFormatter(g.y, Y.ticks, Y.log);
  const py = (v: number) => Y.s(v) as number;
  const [d0, d1] = Y.s.domain() as [number, number];
  const baseY = Y.log ? H : py(Math.max(Math.min(d0, d1), Math.min(baseVal, Math.max(d0, d1))));

  const fsx = frameStyle(g);
  const xfs = g.x.fontSize;
  const L = tickLen(g.x);
  const ml = yAxisMargin(g.y, Y.ticks.map(fy), g);
  const groupNames = separated ? sets.map((s) => s.title) : rows;
  const xBand = xLabelBand(g.x, groupNames);
  // ----- significance brackets (two-way ANOVA comparisons), stacked above the data -----
  const xOf = (r: number, si: number) => (separated ? groupX0(si) + r * bw + bw / 2 : line ? groupX0(r) + groupW / 2 : groupX0(r) + si * bw + bw / 2);
  const placed: { x1: number; x2: number; yy: number; label: string }[] = [];
  const st = g.stars;
  const starFs = st?.fontSize ?? 14;
  const canBracket = !stacked;
  if (canBracket && brackets.length) {
    const dist = st?.distance ?? 8;
    // Top of each bar or point cloud, by position along the axis.
    const slots: { x: number; top: number }[] = [];
    cells.forEach((ln, r) =>
      ln.forEach((s, si) => {
        if (!s || !s.n) return;
        const vals = g.center !== 'none' ? [centerOf(g, s)] : [];
        const er = errorRange(g, s);
        if (er) vals.push(er[1]);
        if ((scatter || box) && raw) vals.push(s.max);
        const t = Math.min(...vals.map(py).filter(Number.isFinite));
        slots.push({ x: xOf(r, si), top: Number.isFinite(t) ? Math.max(0, Math.min(H, t)) : H });
      }),
    );
    const rowIdx = new Map(rows.map((name, i) => [name, i]));
    const setIdx = new Map(sets.map((s, i) => [s.id, i]));
    const items = brackets
      .map((b) => {
        const ra = rowIdx.get(b.rowA ?? '');
        const rb = rowIdx.get(b.rowB ?? '');
        const sa = setIdx.get(b.a);
        const sb = setIdx.get(b.b);
        if (ra === undefined || rb === undefined || sa === undefined || sb === undefined) return null;
        const xa = xOf(ra, sa);
        const xb = xOf(rb, sb);
        return xa === xb ? null : { x1: Math.min(xa, xb), x2: Math.max(xa, xb), label: b.label };
      })
      .filter((b): b is { x1: number; x2: number; label: string } => b !== null)
      .sort((p, q) => p.x2 - p.x1 - (q.x2 - q.x1) || p.x1 - q.x1);
    const levelH = starFs + 8;
    for (const b of items) {
      const inside = slots.filter((s) => s.x >= b.x1 - 0.5 && s.x <= b.x2 + 0.5);
      const level = Math.min(H, ...inside.map((s) => s.top));
      const yy = level - dist - 4;
      placed.push({ ...b, yy });
      for (const s of inside) s.top = yy - levelH + 4;
    }
  }
  const extraTop = Math.max(0, -Math.min(0, ...placed.map((p) => p.yy - starFs - 2)));
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 : 16) + extraTop;
  const mb = fsx.offset + xBand + (g.x.title ? g.x.titleSize * 1.8 : 0) + 8;
  const rowColor = (r: number) => {
    const sc = schemeById(g.colorScheme);
    return sc.colors[r % sc.colors.length];
  };
  const legendItems: LegendItem[] = (g.showLegend ?? true)
    ? separated
      ? rows.map((r, i) => ({ id: `row${i}`, title: r, f: { ...formatFor(i, g.colorScheme), barFill: rowColor(i), barBorder: rowColor(i), color: rowColor(i) }, symbol: false, line: false, bar: true }))
      : sets.filter((s) => s.f.legend !== false).map((s) => ({ id: s.id, title: s.title, f: s.f, symbol: (scatter || line) && s.f.showSymbols && !showBarOf(s.f), line: line && s.f.showLine !== false, bar: showBarOf(s.f) || box }))
    : [];
  const legendW = legendWidth(legendItems, g);
  const width = Math.round(ml + W + 20 + legendW);
  const height = Math.round(mt + H + mb + legendHeight(legendItems, g, W));
  const horiz = g.direction === 'horizontal';
  const ev = events;
  const sel = ev?.selected;
  const clickDs = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation();
    if (id.startsWith('row')) return;
    ev?.onDataSet?.(id, e.detail >= 2);
  };
  const ctxDs = (id: string) => (e: React.MouseEvent) => {
    if (!ev?.onContext) return;
    e.preventDefault();
    e.stopPropagation();
    ev.onContext(id, e.clientX, e.clientY);
  };
  const groupX = (r: number) => r * (groupW + gap) + gap / 2;
  const ann = g.annotations && g.annotations.show !== 'none' ? g.annotations : null;

  const marks: ReactNode[] = [];
  sets.forEach((set, si) => {
    const f = set.f;
    const parts: ReactNode[] = [];
    const linePts: string[] = [];
    cells.forEach((ln, r) => {
      const s = ln[si];
      if (!s || !s.n) return;
      const c = centerOf(g, s);
      if (stacked) {
        let below = 0;
        for (let j = 0; j < si; j++) {
          const o = ln[j];
          if (o && o.n) {
            const oc = centerOf(g, o);
            if (Math.sign(oc) === Math.sign(c) || (oc >= 0 && c >= 0)) below += oc;
          }
        }
        const x0 = groupX(r) + (groupW - bw * 1.6) / 2;
        const y1 = py(below + c);
        const y0 = py(below);
        parts.push(<rect key={`s${r}`} x={x0} y={Math.min(y0, y1)} width={bw * 1.6} height={Math.abs(y0 - y1)} {...barFill(g, set.id, f)} stroke={f.barBorder} strokeWidth={f.barBorderWidth} />);
        return;
      }
      const cx = separated ? groupX(si) + r * bw + bw / 2 : line ? groupX(r) + groupW / 2 : groupX(r) + si * bw + bw / 2;
      const yc = py(c);
      const barW = bw * ((g.barWidthPct ?? 82) / 100);
      if (separated) {
        const col = rowColor(r);
        parts.push(<rect key={`b${r}`} x={cx - barW / 2} y={Math.min(yc, baseY)} width={barW} height={Math.abs(baseY - yc)} fill={col} fillOpacity={f.barOpacity || 0.35} stroke={col} strokeWidth={f.barBorderWidth} />);
      } else if (showBarOf(f) && g.center !== 'none') {
        parts.push(<rect key={`b${r}`} x={cx - barW / 2} y={Math.min(yc, baseY)} width={barW} height={Math.abs(baseY - yc)} {...barFill(g, set.id, f)} stroke={f.barBorder} strokeWidth={f.barBorderWidth} />);
      }
      if (box && raw) {
        const [wl, wh] = whiskerRange(g, s);
        const bx = barW * 0.8;
        parts.push(
          <line key={`wl${r}`} x1={cx} x2={cx} y1={py(wl)} y2={py(wh)} stroke={f.errorColor} strokeWidth={f.errorWidth} />,
          <rect key={`bx${r}`} x={cx - bx / 2} y={py(s.q3)} width={bx} height={Math.max(0.5, py(s.q1) - py(s.q3))} {...barFill(g, set.id, f)} stroke={f.barBorder} strokeWidth={f.barBorderWidth} />,
          <line key={`md${r}`} x1={cx - bx / 2} x2={cx + bx / 2} y1={py(s.median)} y2={py(s.median)} stroke={f.barBorder} strokeWidth={f.lineWidth} />,
        );
      }
      if (scatter && raw && f.showSymbols) {
        const vals = s.values;
        const spread = Math.min(bw * 0.6, f.symbolSize * 1.1 * vals.length);
        const paint = symbolPaint(f);
        vals.forEach((v, i) => {
          const dx = vals.length > 1 ? -spread / 2 + (spread * i) / (vals.length - 1) : 0;
          parts.push(<path key={`p${r}-${i}`} d={symbolPath(f.symbolShape, cx + dx, py(v), f.symbolSize)} {...paint} />);
        });
        if (g.center !== 'none') parts.push(<line key={`m${r}`} x1={cx - bw * 0.36} x2={cx + bw * 0.36} y1={yc} y2={yc} stroke={f.errorColor} strokeWidth={f.lineWidth} />);
      }
      if (line && g.center !== 'none') linePts.push(`${cx},${yc}`);
      const er = box ? null : errorRange(g, s);
      if (er && f.showErrorBars !== false) parts.push(<ErrorBar key={`e${r}`} k={`e${r}`} x={cx} yc={yc} ylo={py(er[0])} yhi={py(er[1])} f={{ ...f, errorCap: f.errorCap / 2 }} />);
      if (line && f.showSymbols && g.center !== 'none') parts.push(<path key={`mp${r}`} d={symbolPath(f.symbolShape, cx, yc, f.symbolSize)} {...symbolPaint(f)} />);
      if (ann && g.center !== 'none') {
        const top = Math.min(yc, er ? py(er[1]) : yc);
        parts.push(
          <text key={`an${r}`} className="annotation" x={cx} y={top - 5} {...uprightText(horiz, cx, top - 5)} fontSize={ann.fontSize} fill={ann.color}>
            {ann.show === 'n' ? `n=${s.n}` : ann.decimals === null ? String(+c.toPrecision(4)) : c.toFixed(ann.decimals)}
          </text>,
        );
      }
    });
    if (line && linePts.length > 1 && f.showLine !== false) parts.unshift(<polyline key="ln" points={linePts.join(' ')} fill="none" stroke={f.lineColor ?? f.color} strokeWidth={f.lineWidth} />);
    marks.push(
      <g key={set.id} className="grouped-set" onClick={clickDs(set.id)} onContextMenu={ctxDs(set.id)} style={ev ? { cursor: 'pointer' } : undefined} opacity={sel && sel !== set.id ? 0.45 : 1}>
        {parts}
      </g>,
    );
  });

  const stColor = st?.color ?? fsx.color;
  const stW = st?.lineWidth ?? 1;
  const stStyle = st?.style ?? 'bracket';
  const bracketMarks = placed.map((b, i) => (
    <g key={`br${i}`} className="sig-bracket" stroke={stColor} fill="none">
      <path d={stStyle === 'line' ? `M${b.x1},${b.yy}H${b.x2}` : stStyle === 'lineTicks' ? `M${b.x1},${b.yy + 3}V${b.yy - 3}M${b.x1},${b.yy}H${b.x2}M${b.x2},${b.yy + 3}V${b.yy - 3}` : `M${b.x1},${b.yy + 5}V${b.yy}H${b.x2}V${b.yy + 5}`} strokeWidth={stW} />
      <text x={(b.x1 + b.x2) / 2} y={b.yy - 3} {...uprightText(horiz, (b.x1 + b.x2) / 2, b.yy - 3)} fontSize={starFs} fill={stColor} stroke="none">
        {b.label}
      </text>
    </g>
  ));

  if (horiz && rows.length > 0) {
    return (
      <HorizontalLayout
        g={g}
        W={W}
        H={H}
        ext={ext}
        padZero
        includeZero={anyBars}
        cats={groupNames.map((name, r) => ({ label: name, pos: groupX(r) + groupW / 2 }))}
        body={
          <>
            {g.baseline !== 'hide' && anyBars && !Y.log && baseY > 0.5 && baseY < H - 0.5 && <line className="baseline" x1={0} x2={W} y1={baseY} y2={baseY} stroke={fsx.color} strokeWidth={fsx.width * 0.8} />}
            {marks}
            {bracketMarks}
          </>
        }
        legendItems={legendItems}
        legendW={legendW}
        extraRight={extraTop}
        events={ev}
        onLegend={ev ? clickDs : undefined}
      />
    );
  }

  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }}>
      <PageBg g={g} width={width} height={height} />
      <PatternDefs g={g} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={ev ? () => ev.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        <Grid g={g} W={W} H={H} y={{ ticks: Y.ticks, minors: Y.minors, p: py }} />
        <Frame g={g} W={W} H={H} />
        <YAxis g={g} axis={g.y} H={H} W={W} sc={Y} fmt={fy} ml={ml} onAxis={ev ? () => ev.onAxis?.('y') : undefined} />
        {marks}
        {bracketMarks}
        <g onDoubleClick={() => ev?.onAxis?.('x')} style={ev ? { cursor: 'pointer' } : undefined} className="x-axis">
          <rect x={0} y={H + 2} width={W} height={mb - 4} fill="transparent" />
          {ev && <AxisHandle g={g} x={W} y={H + frameStyle(g).offset} dir="h" length={W} />}
          {fsx.showX && <line x1={0} x2={W} y1={H + fsx.offset} y2={H + fsx.offset} stroke={fsx.color} strokeWidth={fsx.width} />}
          {g.baseline !== 'hide' && anyBars && !Y.log && baseY > 0.5 && baseY < H - 0.5 && <line className="baseline" x1={0} x2={W} y1={baseY} y2={baseY} stroke={fsx.color} strokeWidth={fsx.width * 0.8} />}
          {g.x.numbering !== 'none' &&
            groupNames.map((name, r) => {
              const cx = groupX(r) + groupW / 2;
              const ly = H + fsx.offset + L + 4 + xfs;
              return g.x.labelAngle === 0 ? (
                <text key={`xl${r}`} x={cx} y={ly} textAnchor="middle" fontSize={xfs} fontWeight={g.x.numberBold ? 'bold' : 'normal'}>
                  {name}
                </text>
              ) : (
                <text key={`xl${r}`} transform={`translate(${cx},${H + fsx.offset + L + 4}) rotate(${-g.x.labelAngle})`} textAnchor="end" dominantBaseline="hanging" fontSize={xfs} fontWeight={g.x.numberBold ? 'bold' : 'normal'}>
                  {name}
                </text>
              );
            })}
          {g.x.title && (
            <text className="gs-edit" data-edit="x" x={W / 2} y={H + fsx.offset + xBand + g.x.titleSize * 1.1} textAnchor="middle" fontSize={g.x.titleSize} {...titleFont(g.x)}>
              {g.x.title}
            </text>
          )}
        </g>
        {legendItems.length > 0 && <Legend g={g} items={legendItems} x={W + 22} W={W} bottomY={H + mb} onItem={ev ? clickDs : undefined} />}
        {rows.length === 0 && (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize={13} fill="#888">
            No data yet
          </text>
        )}
      </g>
    </svg>
  );
}

/** Heat map of a grouped table: one cell per row and data set, coloured by its mean (or median). */
export function HeatMap({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const base = groupedCells(g, table);
  const sets0 = g.dataSetIds.map((id) => ({ id, title: table.dataSets.find((d) => d.id === id)?.title ?? '' }));
  let rows = base.rows;
  let cells = base.cells;
  let sets = sets0;
  // Values, optionally scaled to z scores within each row or column (0.20) so rows on different scales compare.
  const raw = cells.map((ln) => ln.map((s) => (s && s.n ? centerOf(g, s) : NaN)));
  const scale = g.heat?.scale ?? 'none';
  const z = (xs: number[]) => {
    const f = xs.filter(Number.isFinite);
    const m = f.reduce((a, b) => a + b, 0) / Math.max(1, f.length);
    const sd = Math.sqrt(f.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, f.length - 1));
    return xs.map((v) => (Number.isFinite(v) && sd > 0 ? (v - m) / sd : Number.isFinite(v) ? 0 : NaN));
  };
  let M = raw;
  if (scale === 'row') M = raw.map(z);
  else if (scale === 'column' && raw.length) {
    const cols = raw[0].map((_, j) => z(raw.map((ln) => ln[j])));
    M = raw.map((ln, i) => ln.map((_, j) => cols[j][i]));
  }
  // Clustering (0.24): rows and/or columns reordered by average-linkage clustering, with dendrograms.
  const clus = g.heat?.cluster ?? 'none';
  const rowTree = (clus === 'rows' || clus === 'both') && M.length > 2 ? hclust(M) : null;
  const colTree = (clus === 'columns' || clus === 'both') && sets.length > 2 && M.length ? hclust(M[0].map((_, j) => M.map((ln) => ln[j]))) : null;
  if (rowTree) {
    rows = rowTree.order.map((i) => rows[i]);
    cells = rowTree.order.map((i) => cells[i]);
    M = rowTree.order.map((i) => M[i]);
  }
  if (colTree) {
    sets = colTree.order.map((j) => sets[j]);
    cells = cells.map((ln) => colTree.order.map((j) => ln[j]));
    M = M.map((ln) => colTree.order.map((j) => ln[j]));
  }
  const vals = M.flat().filter(Number.isFinite);
  const amax = vals.length ? Math.max(...vals.map(Math.abs)) : 1;
  const lo = scale !== 'none' ? -amax : g.y.min ?? (vals.length ? Math.min(...vals) : 0);
  const hi = scale !== 'none' ? amax : g.y.max ?? (vals.length ? Math.max(...vals) : 1);
  const map = g.heatColors ?? (scale !== 'none' ? 'blueRed' : HEAT_MAPS[0].id);
  const cw = Math.max(24, g.columnWidth);
  const ch = Math.max(14, Math.min(40, g.plotHeight / Math.max(1, rows.length)));
  const W = sets.length * cw;
  const H = rows.length * ch;
  const fs = g.y.fontSize;
  const DEN = 56;
  const labW = Math.max(...rows.map((r) => r.length * fs * 0.56), 20) + 14;
  const colLab = Math.max(...sets.map((s) => s.title.length * g.x.fontSize * 0.5), 20) * 0.75 + 8;
  // Row labels sit left of the cells, or right of them when a row tree takes the left side.
  const ml = rowTree ? DEN + 8 : labW;
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 : 16) + (colTree ? DEN + 8 : colLab);
  const legendX = W + 18 + (rowTree ? labW : 0);
  const width = Math.round(ml + legendX + 72);
  const height = Math.round(mt + H + 24 + (colTree ? colLab + 6 : 0));
  const rowSegs = rowTree ? dendroSegments(rowTree, (k) => k * ch + ch / 2) : [];
  const colSegs = colTree ? dendroSegments(colTree, (k) => k * cw + cw / 2) : [];
  const rh = rowTree ? Math.max(1e-9, ...rowTree.merges.map((m) => m.height)) : 1;
  const chh = colTree ? Math.max(1e-9, ...colTree.merges.map((m) => m.height)) : 1;
  const ann = g.annotations && g.annotations.show !== 'none' ? g.annotations : null;
  const ev = events;
  const fmt = (v: number) => (Math.abs(hi - lo) >= 10 ? v.toFixed(0) : +v.toPrecision(3) + '');
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }}>
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={ev ? () => ev.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {sets.map((s, j) =>
          colTree ? (
            <text key={`c${s.id}`} transform={`translate(${j * cw + cw / 2},${H + 12}) rotate(45)`} fontSize={g.x.fontSize} onDoubleClick={() => ev?.onAxis?.('x')}>
              {s.title}
            </text>
          ) : (
            <text key={`c${s.id}`} transform={`translate(${j * cw + cw / 2},-6) rotate(-45)`} fontSize={g.x.fontSize} onDoubleClick={() => ev?.onAxis?.('x')}>
              {s.title}
            </text>
          ),
        )}
        {rows.map((r, i) => (
          <text key={`r${i}`} x={rowTree ? W + 6 : -6} y={i * ch + ch / 2 + fs * 0.35} textAnchor={rowTree ? 'start' : 'end'} fontSize={fs} onDoubleClick={() => ev?.onAxis?.('y')}>
            {r}
          </text>
        ))}
        {rowSegs.length > 0 && (
          <g className="heat-dendro-rows" fill="none" stroke="#333" strokeWidth={1}>
            {rowSegs.map((sg, k) => (
              <polyline key={k} points={sg.pos.map((p, q) => `${-4 - (sg.h[q] / rh) * DEN},${p}`).join(' ')} />
            ))}
          </g>
        )}
        {colSegs.length > 0 && (
          <g className="heat-dendro-cols" fill="none" stroke="#333" strokeWidth={1}>
            {colSegs.map((sg, k) => (
              <polyline key={k} points={sg.pos.map((p, q) => `${p},${-4 - (sg.h[q] / chh) * DEN}`).join(' ')} />
            ))}
          </g>
        )}
        {cells.map((ln, i) =>
          ln.map((s, j) => {
            const v = M[i][j];
            const t = hi > lo ? (v - lo) / (hi - lo) : 0.5;
            return (
              <g key={`h${i}-${j}`} className="heat-cell" onClick={(e) => {
                e.stopPropagation();
                ev?.onDataSet?.(sets[j].id, e.detail >= 2);
              }}>
                <rect x={j * cw} y={i * ch} width={cw} height={ch} fill={Number.isFinite(v) ? heatColor(map, t) : '#f2f2f2'} stroke={g.gridColor ?? '#ffffff'} strokeWidth={g.gridWidth ?? 1} />
                {ann && Number.isFinite(v) && (
                  <text x={j * cw + cw / 2} y={i * ch + ch / 2 + ann.fontSize * 0.35} textAnchor="middle" fontSize={ann.fontSize} fill={t > 0.55 ? '#111' : '#fff'}>
                    {ann.show === 'n' ? s!.n : fmt(v)}
                  </text>
                )}
              </g>
            );
          }),
        )}
        <g transform={`translate(${legendX},0)`} className="heat-legend">
          {Array.from({ length: 40 }, (_, k) => (
            <rect key={k} x={0} y={(Math.min(H, 160) * k) / 40} width={14} height={Math.min(H, 160) / 40 + 0.5} fill={heatColor(map, 1 - k / 39)} />
          ))}
          <text x={20} y={9} fontSize={11}>
            {fmt(hi)}
          </text>
          <text x={20} y={Math.min(H, 160)} fontSize={11}>
            {fmt(lo)}
          </text>
          {scale !== 'none' && (
            <text x={0} y={Math.min(H, 160) + 16} fontSize={10} fill="#555">
              z score by {scale}
            </text>
          )}
        </g>
      </g>
    </svg>
  );
}
