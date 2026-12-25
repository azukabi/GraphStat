// 0.35: three more ways to show parts of a whole.
//  - Mosaic: a contingency table drawn to scale. Column width is that column's share of the total and
//    the heights inside a column are its own shares, so every tile's area is its count. Tiles are
//    tinted by how far the count sits from what independence would give.
//  - Treemap: one rectangle per row, laid out squarified so the shapes stay close to square.
//  - Waffle: a hundred squares, so a reader can count the parts instead of judging angles.
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { textWidth } from './ColumnGraph';
import { GraphTitle, PageBg } from './parts';
import { slicesOf, sliceColor } from './PartsGraph';

function Empty({ text }: { text: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={420} height={120}>
      <rect width={420} height={120} fill="#fff" />
      <text x={210} y={64} textAnchor="middle" fontSize={13} fill="#888">
        {text}
      </text>
    </svg>
  );
}

export type MosaicTile = { col: number; row: number; x: number; y: number; w: number; h: number; n: number; expected: number; resid: number };

/** Counts laid out so that every tile's area is its share of the grand total. */
export function mosaicLayout(counts: number[][], width: number, height: number, gap = 2) {
  const nCol = counts.length;
  const nRow = counts[0]?.length ?? 0;
  const colTotal = counts.map((c) => c.reduce((a, b) => a + b, 0));
  const rowTotal: number[] = [];
  for (let r = 0; r < nRow; r++) rowTotal.push(counts.reduce((a, c) => a + (c[r] ?? 0), 0));
  const grand = colTotal.reduce((a, b) => a + b, 0);
  const tiles: MosaicTile[] = [];
  if (!grand) return { tiles, colTotal, rowTotal, grand };
  const freeW = width - gap * Math.max(nCol - 1, 0);
  let x = 0;
  for (let c = 0; c < nCol; c++) {
    const w = (colTotal[c] / grand) * freeW;
    const inner = counts[c].filter((v) => v > 0).length;
    const freeH = height - gap * Math.max(inner - 1, 0);
    let y = 0;
    for (let r = 0; r < nRow; r++) {
      const n = counts[c][r] ?? 0;
      if (n <= 0) continue;
      const h = colTotal[c] > 0 ? (n / colTotal[c]) * freeH : 0;
      const expected = (colTotal[c] * rowTotal[r]) / grand;
      const resid = expected > 0 ? (n - expected) / Math.sqrt(expected) : 0;
      tiles.push({ col: c, row: r, x, y, w, h, n, expected, resid });
      y += h + gap;
    }
    x += w + gap;
  }
  return { tiles, colTotal, rowTotal, grand };
}

/** Blue where there are more than expected, red where fewer; pale until the residual passes 2. */
export function residualFill(resid: number): string {
  const a = Math.min(Math.abs(resid) / 4, 1);
  if (Math.abs(resid) < 2) return `rgba(150,158,166,${0.18 + a * 0.12})`;
  return resid > 0 ? `rgba(0,87,255,${0.25 + a * 0.5})` : `rgba(255,30,86,${0.25 + a * 0.5})`;
}

export function MosaicGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const sets = g.dataSetIds.map((id) => table.dataSets.find((d) => d.id === id)).filter((d): d is NonNullable<typeof d> => !!d);
  const counts = sets.map((ds) => {
    const out: number[] = [];
    for (let r = 0; r < table.rowCount; r++) {
      const v = ds.sub[0]?.[r];
      out.push(v !== null && v !== undefined && Number.isFinite(v) && v > 0 && !ds.excluded.includes(`0:${r}`) ? v : 0);
    }
    return out;
  });
  if (counts.length < 2 || table.rowCount < 2) return <Empty text="A mosaic needs two or more columns and two or more rows of counts" />;
  const H = g.plotHeight;
  const W = Math.max(240, g.plotWidth ?? 420);
  const { tiles, grand } = mosaicLayout(counts, W, H);
  if (!grand) return <Empty text="No counts to draw" />;
  const rowNames = table.rowTitles.map((t, i) => t || `Row ${i + 1}`);
  const ml = Math.max(...rowNames.map((t) => textWidth(t, g.y.fontSize))) + 12;
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 20) + g.x.fontSize + 10;
  const width = ml + W + 14;
  const height = mt + H + 34;
  // Row labels follow the first column, where no two tiles of different rows share a height.
  const label = new Map<number, MosaicTile>();
  for (const t of tiles) if (t.col === 0) label.set(t.row, t);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="mosaic-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {tiles.map((t, i) => (
          <g key={i} onClick={(e) => events?.onDataSet?.(sets[t.col].id, e.detail >= 2)}>
            <rect x={t.x} y={t.y} width={Math.max(t.w, 1)} height={Math.max(t.h, 1)} fill={residualFill(t.resid)} stroke="#2b3138" strokeWidth={0.7}>
              <title>{`${sets[t.col].title || 'Column'} / ${rowNames[t.row]}: ${t.n} (expected ${t.expected.toFixed(1)}, residual ${t.resid.toFixed(2)})`}</title>
            </rect>
            {t.w > 26 && t.h > 14 ? (
              <text x={t.x + t.w / 2} y={t.y + t.h / 2 + 4} textAnchor="middle" fontSize={Math.min(g.y.fontSize, 12)} stroke="#fff" strokeWidth={2.4} paintOrder="stroke">
                {t.n}
              </text>
            ) : null}
          </g>
        ))}
        {[...label.entries()].map(([r, t]) => (
          <text key={r} x={-6} y={t.y + t.h / 2 + 4} textAnchor="end" fontSize={g.y.fontSize}>
            {rowNames[r]}
          </text>
        ))}
        {sets.map((ds, c) => {
          const first = tiles.find((t) => t.col === c);
          if (!first) return null;
          return (
            <text key={ds.id} x={first.x + first.w / 2} y={-8} textAnchor="middle" fontSize={g.x.fontSize} fontWeight="bold">
              {ds.title || `Column ${c + 1}`}
            </text>
          );
        })}
        <text x={0} y={H + 24} fontSize={11} fill="#5a636c">
          {`${grand} in all. Blue: more than independence would give; red: fewer. Pale tiles are within 2 standard residuals.`}
        </text>
      </g>
    </svg>
  );
}

export type TreeTile = { row: number; title: string; value: number; frac: number; x: number; y: number; w: number; h: number };

/** Squarified treemap: rectangles stay as close to square as the shares allow. */
export function treemapLayout(items: { row: number; title: string; value: number; frac: number }[], width: number, height: number): TreeTile[] {
  const sorted = [...items].sort((a, b) => b.value - a.value).filter((s) => s.value > 0);
  const total = sorted.reduce((a, s) => a + s.value, 0);
  if (!total) return [];
  const out: TreeTile[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let area = sorted.map((s) => (s.value / total) * width * height);
  let i = 0;
  const worst = (run: number[], side: number) => {
    const sum = run.reduce((a, b) => a + b, 0);
    const max = Math.max(...run);
    const min = Math.min(...run);
    const s2 = sum * sum;
    return Math.max((side * side * max) / s2, s2 / (side * side * min));
  };
  while (i < area.length) {
    const side = Math.min(w, h);
    const run: number[] = [area[i]];
    let j = i + 1;
    while (j < area.length && worst([...run, area[j]], side) <= worst(run, side)) {
      run.push(area[j]);
      j++;
    }
    const sum = run.reduce((a, b) => a + b, 0);
    const thick = sum / side;
    let at = 0;
    for (let k = 0; k < run.length; k++) {
      const len = run[k] / thick;
      const s = sorted[i + k];
      if (w >= h) out.push({ ...s, x, y: y + at, w: thick, h: len });
      else out.push({ ...s, x: x + at, y, w: len, h: thick });
      at += len;
    }
    if (w >= h) {
      x += thick;
      w -= thick;
    } else {
      y += thick;
      h -= thick;
    }
    i = j;
    if (w <= 0.5 || h <= 0.5) break;
  }
  return out;
}

export function TreemapGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const dsId = g.dataSetIds[0];
  const slices = dsId ? slicesOf(table, dsId) : [];
  if (slices.length < 2) return <Empty text="A treemap needs two or more positive values in one column" />;
  const H = g.plotHeight;
  const W = Math.max(240, g.plotWidth ?? 420);
  const tiles = treemapLayout(slices, W, H);
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 20;
  const width = W + 20;
  const height = mt + H + 20;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="treemap-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={width / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(10,${mt})`} onClick={(e) => events?.onDataSet?.(dsId, e.detail >= 2)}>
        {tiles.map((t) => (
          <g key={t.row}>
            <rect x={t.x} y={t.y} width={Math.max(t.w - 2, 1)} height={Math.max(t.h - 2, 1)} fill={sliceColor(g, t.row)} fillOpacity={0.85} stroke="#ffffff" strokeWidth={1.4} rx={2}>
              <title>{`${t.title}: ${t.value} (${(t.frac * 100).toFixed(1)}%)`}</title>
            </rect>
            {t.h > 26 && t.w > textWidth(t.title, g.y.fontSize) + 14 ? (
              <text x={t.x + 6} y={t.y + g.y.fontSize + 6} fontSize={g.y.fontSize} stroke="#fff" strokeWidth={2.6} paintOrder="stroke">
                {t.title}
                <tspan x={t.x + 6} dy={g.y.fontSize + 2} fontSize={Math.max(g.y.fontSize - 2, 8)}>
                  {`${(t.frac * 100).toFixed(1)}%`}
                </tspan>
              </text>
            ) : t.h > 16 && t.w > 34 ? (
              <text x={t.x + t.w / 2} y={t.y + t.h / 2 + 4} textAnchor="middle" fontSize={Math.max(g.y.fontSize - 2, 8)} stroke="#fff" strokeWidth={2.4} paintOrder="stroke">
                {`${(t.frac * 100).toFixed(1)}%`}
              </text>
            ) : null}
          </g>
        ))}
      </g>
    </svg>
  );
}

export type WaffleCell = { row: number; count: number };

/** How many of the hundred squares each row gets: largest remainder, so they always add to 100. */
export function waffleCounts(fracs: number[], squares = 100): number[] {
  const raw = fracs.map((f) => f * squares);
  const base = raw.map((v) => Math.floor(v));
  let left = squares - base.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ i, rem: v - Math.floor(v) })).sort((a, b) => b.rem - a.rem);
  for (const o of order) {
    if (left <= 0) break;
    base[o.i]++;
    left--;
  }
  return base;
}

export function WaffleGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const dsId = g.dataSetIds[0];
  const slices = dsId ? slicesOf(table, dsId) : [];
  if (!slices.length) return <Empty text="A waffle needs positive values in one column" />;
  const counts = waffleCounts(slices.map((s) => s.frac));
  const side = Math.max(8, Math.min(Math.floor(g.plotHeight / 10) - 3, 34));
  const gap = Math.max(2, Math.round(side * 0.14));
  const grid = 10 * side + 9 * gap;
  const items = slices.map((s, i) => ({ ...s, n: counts[i] })).filter((s) => s.n > 0);
  const legendW = Math.max(...items.map((s) => textWidth(`${s.title} ${s.n}%`, g.y.fontSize))) + 30;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 20;
  const width = grid + legendW + 30;
  const height = mt + grid + 28;
  // Filled from the bottom left, row by row, so the eye reads it like a stack.
  const order: number[] = [];
  items.forEach((s) => {
    for (let k = 0; k < s.n; k++) order.push(s.row);
  });
  const colorOf = (row: number) => sliceColor(g, row);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="waffle-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={width / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(14,${mt})`} onClick={(e) => events?.onDataSet?.(dsId, e.detail >= 2)}>
        {order.map((row, k) => {
          const c = k % 10;
          const r = 9 - Math.floor(k / 10);
          return <rect key={k} x={c * (side + gap)} y={r * (side + gap)} width={side} height={side} rx={2} fill={colorOf(row)} fillOpacity={0.9} />;
        })}
        <g transform={`translate(${grid + 16},6)`}>
          {items.map((s, i) => (
            <g key={s.row} transform={`translate(0,${i * (g.y.fontSize + 9)})`}>
              <rect width={12} height={12} rx={2} fill={colorOf(s.row)} fillOpacity={0.9} />
              <text x={18} y={11} fontSize={g.y.fontSize}>
                {`${s.title} \u2014 ${s.n}%`}
              </text>
            </g>
          ))}
        </g>
        <text x={0} y={grid + 20} fontSize={11} fill="#5a636c">
          Each square is one percent of the total.
        </text>
      </g>
    </svg>
  );
}
