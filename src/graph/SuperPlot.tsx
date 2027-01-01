// SuperPlot (0.25): every measured cell as a small point, coloured by the experiment (biological
// replicate) it came from, with each experiment's mean on top as a large symbol. The test runs on
// the experiment means, so n is the number of experiments, not the number of cells.
import type { DataTable, Graph } from '../model/types';
import type { GraphEvents } from './ColumnGraph';
import { makeScale, tickFormatter } from './axes';
import { GraphTitle, PageBg } from './parts';
import { schemeById } from './schemes';
import { ibeta, tCdf } from '../stats/describe';

export interface SuperSpec {
  condition: number;
  experiment: number;
  value: number;
  /** Join the means of one experiment across conditions. */
  link: boolean;
  /** Test the experiment means and draw brackets. */
  test: boolean;
}

const isText = (t: DataTable, i: number) => !!t.dataSets[i]?.text?.some((x) => x);

/** Which columns the SuperPlot uses. By default the first text column is the condition, the second the experiment, and the first number column the value. */
export function superSpec(g: Graph, table: DataTable): SuperSpec {
  const idx = table.dataSets.map((_, i) => i);
  const textCols = idx.filter((i) => isText(table, i));
  const numCols = idx.filter((i) => !isText(table, i));
  const s = g.superplot;
  const n = table.dataSets.length;
  const ok = (i: number | undefined, d: number) => (typeof i === 'number' && i >= 0 && i < n ? i : d);
  return {
    condition: ok(s?.condition, textCols[0] ?? 0),
    experiment: ok(s?.experiment, textCols[1] ?? textCols[0] ?? 0),
    value: ok(s?.value, numCols[0] ?? 0),
    link: s?.link ?? true,
    test: s?.test ?? true,
  };
}

const label = (t: DataTable, col: number, row: number): string | null => {
  const ds = t.dataSets[col];
  const txt = ds?.text?.[row];
  if (txt) return txt;
  const v = ds?.sub[0]?.[row];
  return v === null || v === undefined ? null : String(v);
};

export interface SuperData {
  conditions: string[];
  experiments: string[];
  cells: { c: number; e: number; v: number }[];
  /** means[c][e], null where an experiment has no cells in a condition. */
  means: (number | null)[][];
}

export function superData(table: DataTable, sp: SuperSpec): SuperData {
  const conditions: string[] = [];
  const experiments: string[] = [];
  const cells: SuperData['cells'] = [];
  const vds = table.dataSets[sp.value];
  const rows = Math.max(0, ...table.dataSets.map((d) => Math.max(d.sub[0]?.length ?? 0, d.text?.length ?? 0)));
  for (let r = 0; r < rows; r++) {
    const v = vds?.sub[0]?.[r];
    if (v === null || v === undefined || !Number.isFinite(v) || vds.excluded.includes(`0:${r}`)) continue;
    const c = label(table, sp.condition, r);
    const e = label(table, sp.experiment, r);
    if (c === null || e === null) continue;
    if (!conditions.includes(c)) conditions.push(c);
    if (!experiments.includes(e)) experiments.push(e);
    cells.push({ c: conditions.indexOf(c), e: experiments.indexOf(e), v });
  }
  const means = conditions.map((_, ci) =>
    experiments.map((_, ei) => {
      const vs = cells.filter((x) => x.c === ci && x.e === ei).map((x) => x.v);
      return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
    }),
  );
  return { conditions, experiments, cells, means };
}

const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const variance = (a: number[]) => {
  const m = mean(a);
  return a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1);
};
const fCdf = (f: number, d1: number, d2: number) => (f <= 0 ? 0 : ibeta((d1 * f) / (d1 * f + d2), d1 / 2, d2 / 2));

/** Two conditions compared on experiment means: paired t when two or more experiments have both, else Welch's t. */
export function compareMeans(a: (number | null)[], b: (number | null)[]): { p: number; test: string; n: number } | null {
  const pairs = a.map((x, i) => [x, b[i]] as const).filter((p): p is readonly [number, number] => p[0] !== null && p[1] !== null);
  if (pairs.length >= 2 && pairs.length === a.filter((x) => x !== null).length) {
    const d = pairs.map(([x, y]) => y - x);
    const sd = Math.sqrt(variance(d));
    if (!(sd > 0)) return { p: mean(d) === 0 ? 1 : 0, test: 'paired t test', n: d.length };
    const t = mean(d) / (sd / Math.sqrt(d.length));
    return { p: 2 * (1 - tCdf(Math.abs(t), d.length - 1)), test: 'paired t test', n: d.length };
  }
  const xa = a.filter((x): x is number => x !== null);
  const xb = b.filter((x): x is number => x !== null);
  if (xa.length < 2 || xb.length < 2) return null;
  const va = variance(xa) / xa.length;
  const vb = variance(xb) / xb.length;
  if (!(va + vb > 0)) return null;
  const t = (mean(xb) - mean(xa)) / Math.sqrt(va + vb);
  const df = (va + vb) ** 2 / (va ** 2 / (xa.length - 1) + vb ** 2 / (xb.length - 1));
  return { p: 2 * (1 - tCdf(Math.abs(t), df)), test: "Welch's t test", n: Math.min(xa.length, xb.length) };
}

/** All conditions at once: repeated measures (randomised block) ANOVA when every experiment has every condition, else one-way ANOVA. */
export function overallTest(means: (number | null)[][]): { p: number; test: string } | null {
  const k = means.length;
  if (k < 3) return null;
  const nE = means[0]?.length ?? 0;
  const complete = Array.from({ length: nE }, (_, e) => means.every((m) => m[e] !== null));
  const full = complete.filter(Boolean).length;
  if (full >= 2 && complete.every(Boolean)) {
    const y = means as number[][];
    const grand = mean(y.flat());
    const ssC = nE * y.reduce((s, m) => s + (mean(m) - grand) ** 2, 0);
    const ssE = k * Array.from({ length: nE }, (_, e) => (mean(y.map((m) => m[e])) - grand) ** 2).reduce((a, b) => a + b, 0);
    const ssT = y.flat().reduce((s, v) => s + (v - grand) ** 2, 0);
    const ssR = ssT - ssC - ssE;
    const d1 = k - 1;
    const d2 = (k - 1) * (nE - 1);
    if (!(ssR > 0)) return null;
    return { p: 1 - fCdf(ssC / d1 / (ssR / d2), d1, d2), test: 'repeated measures ANOVA' };
  }
  const groups = means.map((m) => m.filter((x): x is number => x !== null)).filter((g) => g.length);
  const N = groups.reduce((s, g) => s + g.length, 0);
  if (groups.length < 2 || N - groups.length < 1) return null;
  const grand = mean(groups.flat());
  const ssB = groups.reduce((s, g) => s + g.length * (mean(g) - grand) ** 2, 0);
  const ssW = groups.reduce((s, g) => s + g.reduce((a, v) => a + (v - mean(g)) ** 2, 0), 0);
  if (!(ssW > 0)) return null;
  const d1 = groups.length - 1;
  const d2 = N - groups.length;
  return { p: 1 - fCdf(ssB / d1 / (ssW / d2), d1, d2), test: 'one-way ANOVA' };
}

/** Holm adjustment of a list of P values. */
export function holm(ps: number[]): number[] {
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(ps.length);
  let run = 0;
  order.forEach(([p, i], k) => {
    run = Math.max(run, Math.min(1, p * (ps.length - k)));
    out[i] = run;
  });
  return out;
}

const pLabel = (p: number) => (p < 0.0001 ? 'P < 0.0001' : `P = ${p < 0.001 ? p.toFixed(4) : p.toFixed(3)}`);

export function SuperPlot({ graph: g, table, events }: { graph: Graph; table: DataTable; events?: GraphEvents }) {
  const sp = superSpec(g, table);
  const d = superData(table, sp);
  const colors = schemeById(g.colorScheme).colors;
  const colorOf = (e: number) => colors[e % colors.length].slice(0, 7);
  if (!d.cells.length || sp.condition === sp.experiment) {
    return (
      <svg xmlns="http://www.w3.org/2000/svg" width={380} height={120} className="superplot">
        <rect width={380} height={120} fill="#fff" />
        <text x={190} y={56} textAnchor="middle" fontSize={13} fill="#888">
          A SuperPlot needs a condition column, an experiment column
        </text>
        <text x={190} y={74} textAnchor="middle" fontSize={13} fill="#888">
          and a column of measured values
        </text>
      </svg>
    );
  }
  const cw = Math.max(60, g.columnWidth * 1.4);
  const W = d.conditions.length * cw;
  const H = g.plotHeight;
  const Y = makeScale(g.y, d.cells.map((c) => c.v), [H, 0], false);
  const fy = tickFormatter(g.y, Y.ticks, Y.log);
  const y = (v: number) => Y.s(v) as number;

  // Tests on the experiment means.
  const brackets: { i: number; j: number; label: string }[] = [];
  let note = '';
  if (sp.test && d.conditions.length >= 2) {
    if (d.conditions.length === 2) {
      const r = compareMeans(d.means[0], d.means[1]);
      if (r) {
        brackets.push({ i: 0, j: 1, label: pLabel(r.p) });
        note = `${r.test[0].toUpperCase()}${r.test.slice(1)} on experiment means, n = ${r.n} experiments`;
      }
    } else {
      const all = overallTest(d.means);
      const pairs = d.conditions.slice(1).map((_, k) => compareMeans(d.means[0], d.means[k + 1]));
      const adj = holm(pairs.map((p) => p?.p ?? 1));
      pairs.forEach((p, k) => p && brackets.push({ i: 0, j: k + 1, label: pLabel(adj[k]) }));
      if (all) note = `${all.test[0].toUpperCase()}${all.test.slice(1)} on experiment means: ${pLabel(all.p)}; brackets: against ${d.conditions[0]}, Holm adjusted`;
    }
  }

  const fs = g.y.fontSize;
  // The default "Value" title gives way to the value column's own title, units and all.
  const yTitle = g.y.title === 'Value' ? table.dataSets[sp.value]?.title ?? g.y.title : g.y.title;
  const starFs = g.stars?.fontSize ?? 12;
  const levelH = starFs + 10;
  const top = y(Math.max(...d.cells.map((c) => c.v)));
  const placed = brackets.map((b, k) => ({ ...b, yy: top - 10 - k * levelH }));
  const extraTop = Math.max(0, -(placed.length ? Math.min(...placed.map((p) => p.yy - starFs - 4)) : 0));
  const ml = Math.max(44, ...Y.ticks.map((t) => fy(t).length * fs * 0.6 + 14)) + (yTitle ? g.y.titleSize * 1.6 : 0);
  const mt = (g.showTitle && g.title ? g.titleSize * 2.2 : 16) + extraTop;
  const legendW = Math.max(...d.experiments.map((e) => e.length * fs * 0.6)) + 34;
  const mb = 36 + (g.x.title ? g.x.titleSize * 1.8 : 0) + (note ? 22 : 0);
  const width = Math.round(ml + W + 24 + legendW);
  const height = Math.round(mt + H + mb);
  const axisColor = g.axisColor ?? '#000';
  const jitter = (k: number) => (((k * 2654435761) % 1000) / 1000 - 0.5) * cw * 0.5;
  const ms = Math.max(4, (g.formats && Object.values(g.formats)[0]?.symbolSize) || 6);

  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={`${g.font}, Helvetica, sans-serif`} fill={g.textColor ?? undefined} className="superplot">
      <PageBg g={g} width={width} height={height} />
      <GraphTitle g={g} x={ml + W / 2} onTitle={events ? () => events.onAxis?.('title') : undefined} />
      <g transform={`translate(${ml},${mt})`}>
        {/* Y axis */}
        <g onDoubleClick={() => events?.onAxis?.('y')}>
          <line x1={0} x2={0} y1={0} y2={H} stroke={axisColor} strokeWidth={g.axisWidth ?? 1} />
          {Y.ticks.map((t, k) => (
            <g key={k} transform={`translate(0,${y(t)})`}>
              <line x1={-5} x2={0} stroke={axisColor} />
              <text x={-8} y={fs * 0.35} textAnchor="end" fontSize={fs}>
                {fy(t)}
              </text>
            </g>
          ))}
          {yTitle && (
            <text className="gs-edit" data-edit="y" transform={`translate(${-ml + g.y.titleSize},${H / 2}) rotate(-90)`} textAnchor="middle" fontSize={g.y.titleSize} fontWeight="bold">
              {yTitle}
            </text>
          )}
        </g>
        {/* X axis */}
        <line x1={0} x2={W} y1={H} y2={H} stroke={axisColor} strokeWidth={g.axisWidth ?? 1} />
        {d.conditions.map((c, i) => (
          <text key={c} x={i * cw + cw / 2} y={H + 18} textAnchor="middle" fontSize={g.x.fontSize}>
            {c}
          </text>
        ))}
        {g.x.title && (
          <text className="gs-edit" data-edit="x" x={W / 2} y={H + 22 + g.x.titleSize * 1.4} textAnchor="middle" fontSize={g.x.titleSize} fontWeight="bold">
            {g.x.title}
          </text>
        )}
        {/* Cells */}
        <g className="super-cells">
          {d.cells.map((c, k) => (
            <circle key={k} cx={c.c * cw + cw / 2 + jitter(k + 1)} cy={y(c.v)} r={ms / 3} fill={colorOf(c.e)} fillOpacity={0.45} />
          ))}
        </g>
        {/* Lines joining one experiment's means */}
        {sp.link &&
          d.experiments.map((_, e) => {
            const pts = d.conditions.map((_, c) => [c, d.means[c][e]] as const).filter((p): p is readonly [number, number] => p[1] !== null);
            if (pts.length < 2) return null;
            return <path key={`l${e}`} className="super-link" d={pts.map(([c, v], k) => `${k ? 'L' : 'M'}${c * cw + cw / 2},${y(v)}`).join('')} fill="none" stroke={colorOf(e)} strokeWidth={1.2} strokeOpacity={0.7} />;
          })}
        {/* Grand mean of the experiment means, with the SD of the experiment means */}
        {d.conditions.map((_, c) => {
          const ms2 = d.means[c].filter((x): x is number => x !== null);
          if (!ms2.length) return null;
          const m = mean(ms2);
          const sd = ms2.length > 1 ? Math.sqrt(variance(ms2)) : 0;
          const cx = c * cw + cw / 2;
          return (
            <g key={`m${c}`} className="super-mean">
              <line x1={cx - cw * 0.3} x2={cx + cw * 0.3} y1={y(m)} y2={y(m)} stroke="#1b1b3a" strokeWidth={2} />
              {sd > 0 && <path d={`M${cx},${y(m - sd)}V${y(m + sd)}M${cx - 6},${y(m - sd)}H${cx + 6}M${cx - 6},${y(m + sd)}H${cx + 6}`} stroke="#1b1b3a" strokeWidth={1.2} fill="none" />}
            </g>
          );
        })}
        {/* Experiment means */}
        <g className="super-exp-means">
          {d.means.map((row, c) =>
            row.map((m, e) => (m === null ? null : <circle key={`${c}-${e}`} cx={c * cw + cw / 2} cy={y(m)} r={ms * 0.9} fill={colorOf(e)} stroke="#fff" strokeWidth={1.5} />)),
          )}
        </g>
        {/* Brackets */}
        {placed.map((b, k) => {
          const x1 = b.i * cw + cw / 2;
          const x2 = b.j * cw + cw / 2;
          return (
            <g key={`b${k}`} className="sig-bracket">
              <path d={`M${x1 + 4},${b.yy + 6}V${b.yy}H${x2 - 4}V${b.yy + 6}`} fill="none" stroke={g.stars?.color ?? axisColor} strokeWidth={g.stars?.lineWidth ?? 1.2} />
              <text x={(x1 + x2) / 2} y={b.yy - 4} textAnchor="middle" fontSize={starFs} fill={g.stars?.color ?? axisColor}>
                {b.label}
              </text>
            </g>
          );
        })}
        {note && (
          <text className="super-note" x={0} y={H + mb - 8} fontSize={Math.max(9, fs - 2)} fill="#555">
            {note}
          </text>
        )}
        {/* Legend: one colour per experiment */}
        <g transform={`translate(${W + 20},4)`} className="super-legend">
          <text fontSize={fs} fontWeight="bold" y={0}>
            {table.dataSets[sp.experiment]?.title ?? 'Experiment'}
          </text>
          {d.experiments.map((e, k) => (
            <g key={e} transform={`translate(0,${(k + 1) * (fs + 6)})`}>
              <circle cx={6} cy={-fs * 0.35} r={5} fill={colorOf(k)} />
              <text x={16} fontSize={fs}>
                {e}
              </text>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
