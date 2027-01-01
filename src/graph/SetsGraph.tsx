// Venn and UpSet diagrams (0.23) from a multiple variables table. Each chosen column is one set:
// a text column lists the names of its members, and a number column marks members with any
// value other than 0 (the row is the member).
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { formatFor } from './defaults';
import { GraphTitle, PageBg } from './parts';

export interface SetData {
  names: string[];
  colors: string[];
  members: Set<string>[];
}

export function setsOf(g: Graph, table: DataTable): SetData {
  const names: string[] = [];
  const colors: string[] = [];
  const members: Set<string>[] = [];
  g.dataSetIds.forEach((id, i) => {
    const ds = table.dataSets.find((d) => d.id === id);
    if (!ds) return;
    const s = new Set<string>();
    const isText = !!ds.text?.some((t) => t);
    for (let r = 0; r < table.rowCount; r++) {
      if (isText) {
        const t = ds.text?.[r];
        if (t && String(t).trim()) s.add(String(t).trim());
      } else {
        const v = ds.sub[0]?.[r];
        if (v !== null && v !== undefined && Number.isFinite(v) && v !== 0) s.add(table.rowTitles[r] || `Row ${r + 1}`);
      }
    }
    names.push(ds.title);
    colors.push((g.formats[id] ?? formatFor(i, g.colorScheme)).color);
    members.push(s);
  });
  return { names, colors, members };
}

/** Every non-empty exact intersection: which sets, and how many members belong to exactly those sets. */
export function intersections(sd: SetData): { mask: number; count: number; items: string[] }[] {
  const all = new Set<string>();
  sd.members.forEach((s) => s.forEach((m) => all.add(m)));
  const by = new Map<number, string[]>();
  for (const m of all) {
    let mask = 0;
    sd.members.forEach((s, i) => s.has(m) && (mask |= 1 << i));
    if (!by.has(mask)) by.set(mask, []);
    by.get(mask)!.push(m);
  }
  return [...by.entries()].map(([mask, items]) => ({ mask, count: items.length, items })).sort((a, b) => b.count - a.count || a.mask - b.mask);
}

function Empty({ g, text }: { g: Graph; text: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={360} height={120} viewBox="0 0 360 120" fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="sets-graph">
      <rect width={360} height={120} fill="#fff" />
      <text x={180} y={64} textAnchor="middle" fontSize={13} fill="#888">
        {text}
      </text>
    </svg>
  );
}

export function VennGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const sd = setsOf(g, table);
  const k = sd.names.length;
  if (k < 2 || k > 3) return <Empty g={g} text={k > 3 ? 'A Venn diagram shows 2 or 3 sets: use the UpSet plot for more' : 'Choose 2 or 3 columns (sets) to draw'} />;
  const inter = intersections(sd);
  const count = (mask: number) => inter.find((x) => x.mask === mask)?.count ?? 0;
  const W = g.plotWidth ?? 360;
  const R = W * 0.26;
  const cx = W / 2;
  const fs = g.y.fontSize + 1;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 12 : 16;
  const H = k === 2 ? R * 2 + 50 : R * 2 + R * 0.9 + 50;
  const width = Math.round(W + 40);
  const height = Math.round(mt + H);
  const centres = k === 2 ? [[cx - R * 0.55, R + 30], [cx + R * 0.55, R + 30]] : [[cx - R * 0.55, R + 30], [cx + R * 0.55, R + 30], [cx, R + 30 + R * 0.95]];
  // Label spots for each region (mask), placed by eye for the fixed layout.
  const spots: Record<number, [number, number]> =
    k === 2
      ? { 1: [cx - R * 1.0, R + 30], 2: [cx + R * 1.0, R + 30], 3: [cx, R + 30] }
      : {
          1: [cx - R * 0.95, R * 0.75 + 30],
          2: [cx + R * 0.95, R * 0.75 + 30],
          4: [cx, R * 2.35 + 30],
          3: [cx, R * 0.6 + 30],
          5: [cx - R * 0.6, R * 1.65 + 30],
          6: [cx + R * 0.6, R * 1.65 + 30],
          7: [cx, R * 1.3 + 30],
        };
  const op = Math.min(0.75, Math.max(0.15, (g.formats[g.dataSetIds[0]]?.barOpacity ?? 0.8) * 0.45));
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="sets-graph venn-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={width / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(20,${mt})`}>
        {centres.map(([x, y], i) => (
          <circle key={i} className="venn-set" cx={x} cy={y} r={R} fill={sd.colors[i]} fillOpacity={op} stroke={sd.colors[i]} strokeWidth={2} />
        ))}
        {Object.entries(spots).map(([m, [x, y]]) => (
          <text key={m} className="venn-count" x={x} y={y + fs * 0.35} textAnchor="middle" fontSize={fs} fontWeight="bold">
            {count(Number(m))}
          </text>
        ))}
        {centres.map(([x, y], i) => {
          const below = k === 3 && i === 2;
          return (
            <text key={`n${i}`} x={below ? x : i === 0 ? x - R * 0.55 : x + R * 0.55} y={below ? y + R + fs * 1.3 : y - R - 8} textAnchor="middle" fontSize={fs} fill={sd.colors[i]} fontWeight="bold">
              {sd.names[i]} ({sd.members[i].size})
            </text>
          );
        })}
      </g>
    </svg>
  );
}

export function UpSetGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const sd = setsOf(g, table);
  const k = sd.names.length;
  if (k < 2) return <Empty g={g} text="Choose at least 2 columns (sets) to draw" />;
  const inter = intersections(sd).slice(0, 40);
  const fs = g.y.fontSize;
  const colW = Math.max(16, Math.min(30, (g.plotWidth ?? 360) / Math.max(1, inter.length)));
  const barH = g.plotHeight ?? 200;
  const rowH = 20;
  const nameW = Math.max(60, ...sd.names.map((n) => n.length * fs * 0.6)) + 12;
  const sizeW = 90;
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 + 12 : 16) + 16;
  const W = inter.length * colW;
  const width = Math.round(sizeW + nameW + W + 20);
  const height = Math.round(mt + barH + 10 + k * rowH + 20);
  const maxC = Math.max(1, ...inter.map((x) => x.count));
  const maxS = Math.max(1, ...sd.members.map((s) => s.size));
  const main = sd.colors[0] ?? '#1b1b3a';
  const x0 = sizeW + nameW;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="sets-graph upset-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={width / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${x0},${mt})`}>
        <text x={-8} y={4} textAnchor="end" fontSize={fs - 1} fill="#555">
          Members in exactly these sets
        </text>
        {inter.map((it, i) => {
          const h = (it.count / maxC) * (barH - 20);
          return (
            <g key={it.mask} className="upset-bar">
              <rect x={i * colW + colW * 0.15} y={barH - h} width={colW * 0.7} height={h} fill={main} />
              <text x={i * colW + colW / 2} y={barH - h - 4} textAnchor="middle" fontSize={fs - 2}>
                {it.count}
              </text>
            </g>
          );
        })}
        <line x1={0} x2={W} y1={barH} y2={barH} stroke="#000" />
        <g transform={`translate(0,${barH + 10})`}>
          {sd.names.map((_, r) => (
            <rect key={`bg${r}`} x={0} y={r * rowH} width={W} height={rowH} fill={r % 2 ? '#fff' : '#f2f3f7'} />
          ))}
          {inter.map((it, i) => {
            const on = sd.names.map((_, r) => !!(it.mask & (1 << r)));
            const rows = on.map((v, r) => (v ? r : -1)).filter((r) => r >= 0);
            const cx = i * colW + colW / 2;
            return (
              <g key={it.mask}>
                {rows.length > 1 && <line x1={cx} x2={cx} y1={rows[0] * rowH + rowH / 2} y2={rows[rows.length - 1] * rowH + rowH / 2} stroke={main} strokeWidth={2.5} />}
                {on.map((v, r) => (
                  <circle key={r} className={v ? 'upset-dot on' : 'upset-dot'} cx={cx} cy={r * rowH + rowH / 2} r={Math.min(6, colW * 0.25)} fill={v ? sd.colors[r] : '#d5d7de'} />
                ))}
              </g>
            );
          })}
          {sd.names.map((n, r) => (
            <g key={`n${r}`}>
              <text x={-8} y={r * rowH + rowH / 2 + fs * 0.35} textAnchor="end" fontSize={fs} fill={sd.colors[r]} fontWeight="bold">
                {n}
              </text>
              <rect x={-nameW - (sd.members[r].size / maxS) * (sizeW - 24)} y={r * rowH + 4} width={(sd.members[r].size / maxS) * (sizeW - 24)} height={rowH - 8} fill={sd.colors[r]} />
              <text x={-nameW - (sd.members[r].size / maxS) * (sizeW - 24) - 3} y={r * rowH + rowH / 2 + 4} textAnchor="end" fontSize={fs - 2}>
                {sd.members[r].size}
              </text>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
