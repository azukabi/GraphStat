import { scaleLinear } from 'd3-scale';
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { GraphTitle, PageBg, symbolPaint, symbolPathFor } from './parts';
import { tickLabel } from '../model/format';
import { formatFor } from './defaults';
import { isExcluded } from '../model/table';

/** A small seeded random number generator, so the bootstrap (and the picture) is the same every time. */
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: number[]) => {
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1));
};

/** Bootstrap distribution of the difference between two means: resampled when the groups are small enough, else drawn from the normal approximation. */
export function bootDiffs(ref: number[], other: number[], B = 4000, seed = 19019): number[] {
  const rnd = mulberry(seed);
  const out: number[] = new Array(B);
  if (ref.length * B + other.length * B > 4e7) {
    const se = Math.sqrt(sd(ref) ** 2 / ref.length + sd(other) ** 2 / other.length);
    const d = mean(other) - mean(ref);
    for (let b = 0; b < B; b++) {
      const u = Math.max(1e-12, rnd());
      const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
      out[b] = d + z * se;
    }
    return out;
  }
  for (let b = 0; b < B; b++) {
    let sa = 0;
    for (let i = 0; i < ref.length; i++) sa += ref[Math.floor(rnd() * ref.length)];
    let sb = 0;
    for (let i = 0; i < other.length; i++) sb += other[Math.floor(rnd() * other.length)];
    out[b] = sb / other.length - sa / ref.length;
  }
  return out;
}

const quantile = (sorted: number[], p: number) => {
  const pos = p * (sorted.length - 1);
  const a = Math.floor(pos);
  return sorted[a] + (sorted[Math.min(a + 1, sorted.length - 1)] - sorted[a]) * (pos - a);
};

/** Cumming estimation plot for several groups (0.19): every value on top; below, each group's mean difference
 * from the first group (the control), with its bootstrap distribution and 95% CI. */
export function EstimationGraph({ graph, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const g = graph;
  const groups = g.dataSetIds
    .map((id, i) => {
      const ds = table.dataSets.find((d) => d.id === id);
      const vals: number[] = [];
      ds?.sub.forEach((col, k) =>
        col.forEach((v, r) => {
          if (typeof v === 'number' && Number.isFinite(v) && !isExcluded(ds, k, r)) vals.push(v);
        }),
      );
      return { id, title: ds?.title ?? '', vals, f: g.formats[id] ?? formatFor(i, g.colorScheme) };
    })
    .filter((x) => x.title !== '');
  const cw = Math.max(48, g.columnWidth ?? 70);
  const W = Math.max(cw, groups.length * cw);
  const H1 = g.plotHeight;
  const H2 = Math.round(g.plotHeight * 0.7);
  const gap = 34;
  const ml = 70;
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 : 14) + 6;
  const fs = g.x.fontSize;
  const mb = fs + 16;
  const width = ml + W + 24;
  const height = Math.round(mt + H1 + gap + H2 + mb);
  const all = groups.flatMap((x) => x.vals);
  const Y = scaleLinear()
    .domain([g.y.min ?? Math.min(...(all.length ? all : [0])), g.y.max ?? Math.max(...(all.length ? all : [1]))])
    .nice(6)
    .range([H1, 0]);
  const ref = groups[0];
  const diffs = groups.slice(1).map((x, i) => {
    if (!ref || ref.vals.length < 2 || x.vals.length < 2) return null;
    const boots = bootDiffs(ref.vals, x.vals, 4000, 19019 + i).sort((a, b) => a - b);
    return { d: mean(x.vals) - mean(ref.vals), lo: quantile(boots, 0.025), hi: quantile(boots, 0.975), boots };
  });
  const dv = diffs.flatMap((d) => (d ? [d.lo, d.hi, d.boots[0], d.boots[d.boots.length - 1]] : []));
  const D = scaleLinear()
    .domain([Math.min(0, ...dv), Math.max(0, ...dv)])
    .nice(5)
    .range([H2, 0]);
  const axis = g.axisColor ?? '#222';
  const ticks1 = Y.ticks(6);
  const ticks2 = D.ticks(5);
  const step1 = ticks1.length > 1 ? ticks1[1] - ticks1[0] : 1;
  const step2 = ticks2.length > 1 ? ticks2[1] - ticks2[0] : 1;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="estimation-graph" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} style={{ background: '#fff' }}>
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {/* Top: every value, a mean and SD gap beside each group */}
        <line x1={0} x2={0} y1={0} y2={H1} stroke={axis} />
        {ticks1.map((t) => (
          <g key={`a${t}`}>
            <line x1={-5} x2={0} y1={Y(t)} y2={Y(t)} stroke={axis} />
            <text x={-8} y={Y(t) + g.y.fontSize / 3} fontSize={g.y.fontSize} textAnchor="end">
              {tickLabel(t, step1, g.y.decimals)}
            </text>
          </g>
        ))}
        <text className="gs-edit" data-edit="y" transform={`translate(${-ml + 16},${H1 / 2}) rotate(-90)`} fontSize={g.y.titleSize} fontWeight="bold" textAnchor="middle" onClick={events ? () => events.onAxis?.('y') : undefined}>
          {g.y.title}
        </text>
        {groups.map((x, i) => {
          const cx = i * cw + cw / 2;
          const rnd = mulberry(7 + i);
          const m = x.vals.length ? mean(x.vals) : NaN;
          const s = x.vals.length > 1 ? sd(x.vals) : 0;
          const r = Math.min(x.f.symbolSize, 8);
          return (
            <g key={x.id} className="est-group" onClick={events ? (e) => (e.stopPropagation(), events.onDataSet?.(x.id, e.detail >= 2)) : undefined}>
              {x.vals.length > 2000 ? (
                <path d={x.vals.map((v) => symbolPathFor('circle', cx - 6 + (rnd() - 0.5) * cw * 0.5, Y(v), 3)).join('')} {...symbolPaint(x.f)} fillOpacity={0.4} />
              ) : (
                x.vals.map((v, k) => <path key={k} d={symbolPathFor(x.f.symbolShape, cx - 6 + (rnd() - 0.5) * Math.min(cw * 0.45, 8 + x.vals.length), Y(v), r)} {...symbolPaint(x.f)} />)
              )}
              {Number.isFinite(m) && (
                <g stroke="#222" strokeWidth={1.6}>
                  <line x1={cx + cw * 0.3} x2={cx + cw * 0.3} y1={Y(m - s)} y2={Y(m) - 3} />
                  <line x1={cx + cw * 0.3} x2={cx + cw * 0.3} y1={Y(m) + 3} y2={Y(m + s)} />
                  <circle cx={cx + cw * 0.3} cy={Y(m)} r={2.5} fill="#222" stroke="none" />
                </g>
              )}
            </g>
          );
        })}
        {/* Bottom: differences from the first group */}
        <g transform={`translate(0,${H1 + gap})`}>
          <line x1={0} x2={0} y1={0} y2={H2} stroke={axis} />
          <line x1={0} x2={W} y1={D(0)} y2={D(0)} stroke="#999" strokeDasharray="4 3" />
          {ticks2.map((t) => (
            <g key={`d${t}`}>
              <line x1={-5} x2={0} y1={D(t)} y2={D(t)} stroke={axis} />
              <text x={-8} y={D(t) + g.y.fontSize / 3} fontSize={g.y.fontSize} textAnchor="end">
                {tickLabel(t, step2, g.y.decimals)}
              </text>
            </g>
          ))}
          <text transform={`translate(${-ml + 16},${H2 / 2}) rotate(-90)`} fontSize={Math.max(10, g.y.titleSize - 2)} fontWeight="bold" textAnchor="middle">
            {`Difference from ${groups[0]?.title ?? 'the first'}`.slice(0, 40)}
          </text>
          {diffs.map((d, i) => {
            if (!d) return null;
            const cx = (i + 1) * cw + cw / 2;
            const f = groups[i + 1].f;
            // Half violin of the bootstrap distribution: a histogram smoothed by a small moving average.
            const bins = 40;
            const lo = d.boots[0];
            const hi = d.boots[d.boots.length - 1];
            const w = (hi - lo) / bins || 1;
            const cnt = new Array(bins).fill(0);
            for (const b of d.boots) cnt[Math.min(bins - 1, Math.floor((b - lo) / w))]++;
            const sm = cnt.map((_, k) => (cnt[k - 1] ?? 0) * 0.25 + cnt[k] * 0.5 + (cnt[k + 1] ?? 0) * 0.25);
            const mx = Math.max(...sm) || 1;
            const half = cw * 0.38;
            const path = `M${cx},${D(lo)}` + sm.map((c, k) => `L${cx + (c / mx) * half},${D(lo + (k + 0.5) * w)}`).join('') + `L${cx},${D(hi)}Z`;
            return (
              <g key={`diff${i}`} className="est-diff">
                <path d={path} fill={f.color} fillOpacity={0.3} stroke="none" />
                <line x1={cx} x2={cx} y1={D(d.lo)} y2={D(d.hi)} stroke="#222" strokeWidth={2} />
                <circle cx={cx} cy={D(d.d)} r={4.5} fill="#222" />
              </g>
            );
          })}
          {groups.map((x, i) => (
            <text key={`l${x.id}`} x={i * cw + cw / 2} y={H2 + fs + 8} fontSize={fs} textAnchor="middle">
              {x.title}
            </text>
          ))}
        </g>
      </g>
    </svg>
  );
}
