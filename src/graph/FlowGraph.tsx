// 0.27: how the rows move between groups. Each chosen text column is a stage; the boxes of a stage
// are its categories, and a ribbon between two boxes is as thick as the number of rows that go
// from one to the other.
import type { DataTable, Graph } from '../model/types';
import { type GraphEvents } from './ColumnGraph';
import { GraphTitle, PageBg } from './parts';
import { schemeById } from './schemes';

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

export type FlowStage = { title: string; boxes: { label: string; n: number; y0: number; y1: number }[] };

/** The stages, their boxes and the ribbons between them, laid out from the chosen columns. */
export function flowLayout(stages: { title: string; values: string[] }[], height: number, gap: number) {
  const n = Math.max(...stages.map((s) => s.values.length), 0);
  const rows: number[] = [];
  for (let r = 0; r < n; r++) if (stages.every((s) => (s.values[r] ?? '').trim() !== '')) rows.push(r);
  const out: FlowStage[] = stages.map((s) => {
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(s.values[r], (counts.get(s.values[r]) ?? 0) + 1);
    const labels = [...counts.keys()].sort();
    const total = rows.length || 1;
    const free = height - gap * Math.max(labels.length - 1, 0);
    let y = 0;
    const boxes = labels.map((label) => {
      const n2 = counts.get(label) as number;
      const h = (n2 / total) * free;
      const box = { label, n: n2, y0: y, y1: y + h };
      y += h + gap;
      return box;
    });
    return { title: s.title, boxes };
  });
  // Ribbons stack inside each box in the order of the boxes they join.
  const links: { stage: number; from: string; to: string; n: number; a0: number; a1: number; b0: number; b1: number }[] = [];
  for (let k = 0; k + 1 < stages.length; k++) {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const key = `${stages[k].values[r]}\u0000${stages[k + 1].values[r]}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const used0 = new Map<string, number>();
    const used1 = new Map<string, number>();
    const share = (box: { n: number; y0: number; y1: number }, count: number) => ((box.y1 - box.y0) * count) / Math.max(box.n, 1);
    for (const [key, count] of [...counts.entries()].sort()) {
      const [from, to] = key.split('\u0000');
      const a = out[k].boxes.find((b) => b.label === from);
      const b = out[k + 1].boxes.find((x) => x.label === to);
      if (!a || !b) continue;
      const ah = share(a, count);
      const bh = share(b, count);
      const a0 = a.y0 + (used0.get(from) ?? 0);
      const b0 = b.y0 + (used1.get(to) ?? 0);
      used0.set(from, (used0.get(from) ?? 0) + ah);
      used1.set(to, (used1.get(to) ?? 0) + bh);
      links.push({ stage: k, from, to, n: count, a0, a1: a0 + ah, b0, b1: b0 + bh });
    }
  }
  return { stages: out, links, rows: rows.length };
}

const BOX_W = 16;

export function FlowGraph({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const sets = g.dataSetIds.map((id) => table.dataSets.find((d) => d.id === id)).filter((d): d is NonNullable<typeof d> => !!d);
  const stages = sets
    .map((ds) => ({ title: ds.title || 'Column', values: (ds.text ?? []).map((t) => (t ?? '').trim()) }))
    .filter((s) => {
      const filled = s.values.filter((v) => v !== '');
      if (!filled.length) return false;
      // A column of names or ids is not a stage: it has a different value in nearly every row.
      const kinds = new Set(filled).size;
      return kinds >= 2 && kinds <= 12 && kinds <= filled.length * 0.6;
    });
  if (stages.length < 2) return <Empty text="A flow needs two or more columns of group names" />;
  const colors = schemeById(g.colorScheme).colors;
  const H = g.plotHeight;
  const W = Math.max(260, (g.plotWidth ?? 420) as number);
  const { stages: laid, links, rows } = flowLayout(stages, H, 10);
  if (!rows) return <Empty text="No rows have a group in every column" />;
  const mt = g.showTitle && g.title ? g.titleSize * 2.2 + 10 : 20;
  const ml = 10;
  const mb = 34;
  const width = ml + W + 150;
  const height = mt + H + mb;
  const xOf = (k: number) => (laid.length === 1 ? 0 : (k * (W - BOX_W)) / (laid.length - 1));
  const firstLabels = laid[0].boxes.map((b) => b.label);
  const colorOf = (label: string) => colors[Math.max(0, firstLabels.indexOf(label)) % colors.length];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="flow-graph">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {links.map((l, i) => {
          const x1 = xOf(l.stage) + BOX_W;
          const x2 = xOf(l.stage + 1);
          const mx = (x1 + x2) / 2;
          return (
            <path
              key={i}
              className="flow-link"
              d={`M${x1},${l.a0} C${mx},${l.a0} ${mx},${l.b0} ${x2},${l.b0} L${x2},${l.b1} C${mx},${l.b1} ${mx},${l.a1} ${x1},${l.a1} Z`}
              fill={colorOf(l.from)}
              fillOpacity={0.34}
            >
              <title>{`${l.from} → ${l.to}: ${l.n}`}</title>
            </path>
          );
        })}
        {laid.map((st, k) => (
          <g key={k} className="flow-stage" onClick={(e) => events?.onDataSet?.(sets[k].id, e.detail >= 2)}>
            <text x={xOf(k) + BOX_W / 2} y={-6} textAnchor="middle" fontSize={g.x.fontSize} fontWeight="bold">
              {st.title}
            </text>
            {st.boxes.map((b, i) => (
              <g key={i}>
                <rect x={xOf(k)} y={b.y0} width={BOX_W} height={Math.max(b.y1 - b.y0, 1)} fill={colorOf(b.label)} rx={2} />
                <text
                  x={k === laid.length - 1 ? xOf(k) + BOX_W + 6 : xOf(k) - 6}
                  y={(b.y0 + b.y1) / 2 + 4}
                  textAnchor={k === laid.length - 1 ? 'start' : 'end'}
                  fontSize={g.y.fontSize}
                  stroke="#fff"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {`${b.label} (${b.n})`}
                </text>
              </g>
            ))}
          </g>
        ))}
        <text x={0} y={H + 22} fontSize={11} fill="#5a636c">
          {`${rows} rows with a group in every column`}
        </text>
      </g>
    </svg>
  );
}
