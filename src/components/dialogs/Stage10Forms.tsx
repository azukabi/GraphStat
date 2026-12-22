import type { ReactNode } from 'react';
import { Field, NumberInput, Tabs } from '../Modal';
import type { AnalysisType } from '../../model/types';

type Params = Record<string, unknown>;
type Setter = (patch: Params) => void;
export type Stage10Props = { params: Params; set: Setter; names: string[]; tableKind: string };

function Radio({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="check-row">
      <input type="radio" checked={checked} onChange={onChange} /> {children}
    </label>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="check-row">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {children}
    </label>
  );
}

function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <select className="inp" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

const CI: [string, string][] = [
  ['0.9', '90%'],
  ['0.95', '95%'],
  ['0.99', '99%'],
];

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);

function One({ label, children }: { label: string; children: () => ReactNode }) {
  return <Tabs tabs={[{ id: 'main', label }]}>{() => <div className="form">{children()}</div>}</Tabs>;
}

const Y_FUNCS: [string, string][] = [
  ['none', 'Y = Y (no change)'],
  ['mulK', 'Y = Y * K'],
  ['addK', 'Y = Y + K'],
  ['subK', 'Y = Y − K'],
  ['divK', 'Y = Y / K'],
  ['square', 'Y = Y squared'],
  ['powK', 'Y = Y ^ K'],
  ['log10', 'Y = log(Y)'],
  ['ln', 'Y = ln(Y)'],
  ['log2', 'Y = log2(Y)'],
  ['logK', 'Y = log base K of Y'],
  ['pow10', 'Y = 10 ^ Y'],
  ['exp', 'Y = e ^ Y'],
  ['recip', 'Y = 1 / Y'],
  ['sqrt', 'Y = square root of Y'],
  ['logit', 'Y = logit(Y) = ln(Y / (1 − Y))'],
  ['arcsin', 'Y = arcsine(square root of Y)'],
  ['abs', 'Y = absolute value of Y'],
  ['kMinusY', 'Y = K − Y'],
  ['kDivY', 'Y = K / Y'],
];
const X_FUNCS: [string, string][] = [
  ['none', 'X = X (no change)'],
  ['mulK', 'X = X * K'],
  ['addK', 'X = X + K'],
  ['divK', 'X = X / K'],
  ['log10', 'X = log(X)'],
  ['ln', 'X = ln(X)'],
  ['pow10', 'X = 10 ^ X'],
  ['recip', 'X = 1 / X'],
  ['sqrt', 'X = square root of X'],
];
const usesK = (f: string) => ['mulK', 'addK', 'subK', 'divK', 'powK', 'logK', 'kMinusY', 'kDivY'].includes(f);

function TransformForm({ params, set, tableKind }: Stage10Props) {
  const y = str(params.y, 'log10');
  const x = str(params.x, 'none');
  return (
    <One label="Transform">
      {() => (
        <>
          <div className="side-head">Transform Y values</div>
          <Field label="Function">
            <Select value={y} onChange={(v) => set({ y: v })} options={Y_FUNCS} />
          </Field>
          {usesK(y) && (
            <Field label="K">
              <NumberInput value={num(params.yK, 1)} onChange={(v) => set({ yK: v ?? 1 })} />
            </Field>
          )}
          <Field label="Then, within each data set">
            <Select
              value={str(params.yFunction, '')}
              onChange={(v) => set({ yFunction: v })}
              options={[
                ['', 'Nothing more'],
                ['zscore', 'Z score: (Y − mean) / SD'],
                ['centre', 'Subtract the mean'],
                ['rank', 'Rank (smallest = 1)'],
                ['fractionOfTotal', 'Fraction of the column total'],
              ]}
            />
          </Field>
          {tableKind === 'xy' && (
            <>
              <div className="side-head">Transform X values</div>
              <Field label="Function">
                <Select value={x} onChange={(v) => set({ x: v })} options={X_FUNCS} />
              </Field>
              {usesK(x) && (
                <Field label="K">
                  <NumberInput value={num(params.xK, 1)} onChange={(v) => set({ xK: v ?? 1 })} />
                </Field>
              )}
              <Check checked={params.drop === true} onChange={(v) => set({ drop: v })}>
                Leave out rows whose X can't be transformed (such as the log of zero)
              </Check>
            </>
          )}
          <p className="muted">Values that can't be transformed (log of a negative, 1/0) are left blank. Use "Graph these results" on the result sheet to make a new table and graph.</p>
        </>
      )}
    </One>
  );
}

function TransformConcForm({ params, set }: Stage10Props) {
  const zero = str(params.zero, 'lowerDecades');
  return (
    <One label="Transform Concentrations">
      {() => (
        <>
          <Field label="Multiply each X by (change units)">
            <NumberInput value={num(params.multiply, 1)} onChange={(v) => set({ multiply: v ?? 1 })} />
          </Field>
          <div className="side-head">A concentration of zero</div>
          <Radio checked={zero === 'lowerDecades'} onChange={() => set({ zero: 'lowerDecades' })}>
            Replace with a value this many log units below the lowest concentration:
          </Radio>
          {zero === 'lowerDecades' && <NumberInput value={num(params.decades, 2)} onChange={(v) => set({ decades: v ?? 2 })} />}
          <Radio checked={zero === 'value'} onChange={() => set({ zero: 'value' })}>
            Replace with this value:
          </Radio>
          {zero === 'value' && <NumberInput value={num(params.zeroValue, 1e-10)} onChange={(v) => set({ zeroValue: v ?? 1e-10 })} />}
          <Radio checked={zero === 'leave'} onChange={() => set({ zero: 'leave' })}>
            Leave it (its log is blank)
          </Radio>
          <Field label="Then take">
            <Select
              value={str(params.log, 'log10')}
              onChange={(v) => set({ log: v })}
              options={[
                ['log10', 'The logarithm (base 10)'],
                ['ln', 'The natural logarithm'],
                ['none', 'No logarithm'],
              ]}
            />
          </Field>
        </>
      )}
    </One>
  );
}

function NormalizeForm({ params, set }: Stage10Props) {
  const zero = str(params.zero, 'smallest');
  const hundred = str(params.hundred, 'largest');
  return (
    <One label="Normalize">
      {() => (
        <>
          <div className="side-head">How is 0% defined?</div>
          <Radio checked={zero === 'smallest'} onChange={() => set({ zero: 'smallest' })}>
            Smallest value in each data set
          </Radio>
          <Radio checked={zero === 'first'} onChange={() => set({ zero: 'first' })}>
            First value in each data set
          </Radio>
          <Radio checked={zero === 'value'} onChange={() => set({ zero: 'value' })}>
            This value:
          </Radio>
          {zero === 'value' && <NumberInput value={num(params.zeroValue, 0)} onChange={(v) => set({ zeroValue: v ?? 0 })} />}
          <div className="side-head">How is 100% defined?</div>
          <Radio checked={hundred === 'largest'} onChange={() => set({ hundred: 'largest' })}>
            Largest value in each data set
          </Radio>
          <Radio checked={hundred === 'last'} onChange={() => set({ hundred: 'last' })}>
            Last value in each data set
          </Radio>
          <Radio checked={hundred === 'sum'} onChange={() => set({ hundred: 'sum' })}>
            Sum of all values in each data set
          </Radio>
          <Radio checked={hundred === 'mean'} onChange={() => set({ hundred: 'mean' })}>
            Mean of the values in each data set
          </Radio>
          <Radio checked={hundred === 'value'} onChange={() => set({ hundred: 'value' })}>
            This value:
          </Radio>
          {hundred === 'value' && <NumberInput value={num(params.hundredValue, 100)} onChange={(v) => set({ hundredValue: v ?? 100 })} />}
          <div className="side-head">Present the results as</div>
          <Radio checked={params.as !== 'fraction'} onChange={() => set({ as: 'percent' })}>
            Percentages
          </Radio>
          <Radio checked={params.as === 'fraction'} onChange={() => set({ as: 'fraction' })}>
            Fractions
          </Radio>
          <Check checked={params.perReplicate === true} onChange={(v) => set({ perReplicate: v })}>
            Normalize each replicate column by itself (otherwise 0% and 100% come from the row means)
          </Check>
        </>
      )}
    </One>
  );
}

function PruneForm({ params, set, tableKind }: Stage10Props) {
  const mode = str(params.mode, 'average');
  return (
    <One label="Prune Rows">
      {() => (
        <>
          <Radio checked={mode === 'average'} onChange={() => set({ mode: 'average' })}>
            Average every K rows (X too)
          </Radio>
          <Radio checked={mode === 'keepEvery'} onChange={() => set({ mode: 'keepEvery' })}>
            Keep every Kth row, starting with the first
          </Radio>
          {(mode === 'average' || mode === 'keepEvery') && (
            <Field label="K">
              <NumberInput value={num(params.k, 2)} min={1} onChange={(v) => set({ k: Math.max(1, Math.round(v ?? 2)) })} />
            </Field>
          )}
          {tableKind === 'xy' && (
            <Radio checked={mode === 'range'} onChange={() => set({ mode: 'range' })}>
              Keep only rows with X in this range
            </Radio>
          )}
          {mode === 'range' && (
            <>
              <Field label="From X">
                <NumberInput value={(params.xMin as number | null) ?? null} allowEmpty placeholder="any" onChange={(v) => set({ xMin: v })} />
              </Field>
              <Field label="To X">
                <NumberInput value={(params.xMax as number | null) ?? null} allowEmpty placeholder="any" onChange={(v) => set({ xMax: v })} />
              </Field>
            </>
          )}
        </>
      )}
    </One>
  );
}

function BaselineForm({ params, set, names }: Stage10Props) {
  const base = str(params.baseline, 'lastColumn');
  return (
    <One label="Remove Baseline">
      {() => (
        <>
          <div className="side-head">Where are the baseline values?</div>
          <Radio checked={base === 'lastColumn'} onChange={() => set({ baseline: 'lastColumn' })}>
            In the last data set ({names[names.length - 1] ?? '—'})
          </Radio>
          <Radio checked={base === 'firstColumn'} onChange={() => set({ baseline: 'firstColumn' })}>
            In the first data set ({names[0] ?? '—'})
          </Radio>
          <Radio checked={base === 'firstRow'} onChange={() => set({ baseline: 'firstRow' })}>
            In the first row of each data set
          </Radio>
          <Radio checked={base === 'lastRow'} onChange={() => set({ baseline: 'lastRow' })}>
            In the last row of each data set
          </Radio>
          <Radio checked={base === 'value'} onChange={() => set({ baseline: 'value' })}>
            A value:
          </Radio>
          {base === 'value' && <NumberInput value={num(params.value, 0)} onChange={(v) => set({ value: v ?? 0 })} />}
          <Field label="Calculate">
            <Select
              value={str(params.operation, 'difference')}
              onChange={(v) => set({ operation: v })}
              options={[
                ['difference', 'Difference: data − baseline'],
                ['ratio', 'Ratio: data / baseline'],
                ['percent', 'Percent: 100 × data / baseline'],
                ['percentDiff', 'Percent difference: 100 × (data − baseline) / baseline'],
                ['sum', 'Sum: data + baseline'],
              ]}
            />
          </Field>
          {(base === 'lastColumn' || base === 'firstColumn') && (
            <Check checked={params.pairReplicates === true} onChange={(v) => set({ pairReplicates: v })}>
              Match replicates: subtract replicate 1 of the baseline from replicate 1 of the data, and so on (otherwise use the baseline mean)
            </Check>
          )}
        </>
      )}
    </One>
  );
}

function TransposeForm({ params, set }: Stage10Props) {
  const out = str(params.output, 'grouped');
  return (
    <One label="Transpose">
      {() => (
        <>
          <p className="muted">Each row becomes a data set, and each data set (or replicate column) becomes a row.</p>
          <div className="side-head">Make the result a</div>
          <Radio checked={out === 'grouped'} onChange={() => set({ output: 'grouped' })}>
            Grouped table
          </Radio>
          <Radio checked={out === 'column'} onChange={() => set({ output: 'column' })}>
            Column table
          </Radio>
          <Radio checked={out === 'xy'} onChange={() => set({ output: 'xy' })}>
            XY table (X = 1, 2, 3…)
          </Radio>
        </>
      )}
    </One>
  );
}

function AucForm({ params, set }: Stage10Props) {
  return (
    <One label="Area Under Curve">
      {() => (
        <>
          <Field label="Baseline: Y =">
            <NumberInput value={num(params.baseline, 0)} onChange={(v) => set({ baseline: v ?? 0 })} />
          </Field>
          <Field label="Ignore peaks less than this % of the Y range">
            <NumberInput value={num(params.minPeakPct, 10)} min={0} max={100} onChange={(v) => set({ minPeakPct: v ?? 10 })} />
          </Field>
          <Field label="Peaks">
            <Select
              value={str(params.peaks, 'above')}
              onChange={(v) => set({ peaks: v })}
              options={[
                ['above', 'Above the baseline'],
                ['below', 'Below the baseline'],
                ['both', 'Above and below'],
              ]}
            />
          </Field>
          <Field label="Confidence level">
            <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
          </Field>
          <p className="muted">The area joins the points (or the means of the replicates) with straight lines: the trapezoid rule.</p>
        </>
      )}
    </One>
  );
}

function SmoothForm({ params, set }: Stage10Props) {
  const what = str(params.what, 'smooth');
  return (
    <One label="Smooth, Differentiate or Integrate">
      {() => (
        <>
          <div className="side-head">Calculate</div>
          <Radio checked={what === 'smooth'} onChange={() => set({ what: 'smooth' })}>
            Smoothed curve only
          </Radio>
          <Radio checked={what === 'd1'} onChange={() => set({ what: 'd1' })}>
            First derivative
          </Radio>
          <Radio checked={what === 'd2'} onChange={() => set({ what: 'd2' })}>
            Second derivative
          </Radio>
          <Radio checked={what === 'integral'} onChange={() => set({ what: 'integral' })}>
            Integral (cumulative area)
          </Radio>
          <div className="side-head">Smoothing first</div>
          <Field label="Neighbors to average on each side (0 = no smoothing)">
            <NumberInput value={num(params.neighbors, 2)} min={0} max={10} onChange={(v) => set({ neighbors: Math.max(0, Math.min(10, Math.round(v ?? 0))) })} />
          </Field>
          <Field label="Smoothing polynomial">
            <Select
              value={String(params.order ?? 0)}
              onChange={(v) => set({ order: Number(v) })}
              options={[
                ['0', 'Zero order (moving average)'],
                ['2', 'Second order (Savitzky-Golay)'],
              ]}
            />
          </Field>
        </>
      )}
    </One>
  );
}

function SplineForm({ params, set }: Stage10Props) {
  const m = str(params.method, 'spline');
  return (
    <One label="Fit Spline/LOWESS">
      {() => (
        <>
          <Radio checked={m === 'spline'} onChange={() => set({ method: 'spline' })}>
            Cubic spline (goes through every point)
          </Radio>
          <Radio checked={m === 'smoothing'} onChange={() => set({ method: 'smoothing' })}>
            Smoothing spline
          </Radio>
          {m === 'smoothing' && (
            <Field label="Number of knots (0 = automatic)">
              <NumberInput value={num(params.knots, 0)} min={0} onChange={(v) => set({ knots: Math.max(0, Math.round(v ?? 0)) })} />
            </Field>
          )}
          <Radio checked={m === 'lowess'} onChange={() => set({ method: 'lowess' })}>
            LOWESS
          </Radio>
          {m === 'lowess' && (
            <Field label="Smoothness">
              <Select
                value={str(params.lowess, 'medium')}
                onChange={(v) => set({ lowess: v })}
                options={[
                  ['fine', 'Fine'],
                  ['medium', 'Medium'],
                  ['coarse', 'Coarse'],
                ]}
              />
            </Field>
          )}
          <Radio checked={m === 'pointToPoint'} onChange={() => set({ method: 'pointToPoint' })}>
            Point to point
          </Radio>
          <Field label="Points on the curve">
            <NumberInput value={num(params.points, 200)} min={10} max={5000} onChange={(v) => set({ points: Math.max(10, Math.min(5000, Math.round(v ?? 200))) })} />
          </Field>
        </>
      )}
    </One>
  );
}

function DemingForm({ params, set }: Stage10Props) {
  const e = str(params.errors, 'equal');
  return (
    <One label="Deming Regression">
      {() => (
        <>
          <Radio checked={e === 'equal'} onChange={() => set({ errors: 'equal' })}>
            X and Y have the same measurement error (same units)
          </Radio>
          <Radio checked={e === 'sd'} onChange={() => set({ errors: 'sd' })}>
            X and Y errors differ. Enter the SD of each:
          </Radio>
          {e === 'sd' && (
            <>
              <Field label="SD of X errors">
                <NumberInput value={num(params.sdX, 1)} onChange={(v) => set({ sdX: v ?? 1 })} />
              </Field>
              <Field label="SD of Y errors">
                <NumberInput value={num(params.sdY, 1)} onChange={(v) => set({ sdY: v ?? 1 })} />
              </Field>
            </>
          )}
          <Field label="Confidence level">
            <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
          </Field>
        </>
      )}
    </One>
  );
}

function LogisticForm({ params, set }: Stage10Props) {
  return (
    <One label="Simple Logistic Regression">
      {() => (
        <>
          <p className="muted">X goes in the X column. Each Y column holds the outcome as 1 or 0. Every Y column is fitted by itself.</p>
          <Field label="Confidence level">
            <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
          </Field>
        </>
      )}
    </One>
  );
}

const ROW_STATS: [string, string][] = [
  ['mean', 'Mean'],
  ['sd', 'SD'],
  ['sem', 'SEM'],
  ['n', 'N'],
  ['ci', 'Confidence interval'],
  ['sum', 'Sum'],
  ['median', 'Median'],
  ['min', 'Minimum'],
  ['max', 'Maximum'],
  ['cv', 'Coefficient of variation'],
];

function RowStatsForm({ params, set }: Stage10Props) {
  const chosen = (params.stats as string[] | undefined) ?? ['mean', 'sd', 'sem', 'n'];
  return (
    <One label="Row Statistics">
      {() => (
        <>
          <div className="side-head">For each row, calculate across</div>
          <Radio checked={params.scope !== 'each'} onChange={() => set({ scope: 'all' })}>
            Every value in the row (all data sets)
          </Radio>
          <Radio checked={params.scope === 'each'} onChange={() => set({ scope: 'each' })}>
            The replicates of each data set, separately
          </Radio>
          <div className="side-head">Calculate</div>
          {ROW_STATS.map(([k, l]) => (
            <Check key={k} checked={chosen.includes(k)} onChange={(v) => set({ stats: ROW_STATS.map(([kk]) => kk).filter((kk) => (kk === k ? v : chosen.includes(kk))) })}>
              {l}
            </Check>
          ))}
          <Field label="Confidence level">
            <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
          </Field>
        </>
      )}
    </One>
  );
}

function FreqForm({ params, set }: Stage10Props) {
  const tab = str(params.tabulate, 'count');
  return (
    <One label="Frequency Distribution">
      {() => (
        <>
          <div className="side-head">Tabulate</div>
          <Radio checked={tab === 'count'} onChange={() => set({ tabulate: 'count' })}>
            Number of values
          </Radio>
          <Radio checked={tab === 'relativePct'} onChange={() => set({ tabulate: 'relativePct' })}>
            Relative frequencies as percents
          </Radio>
          <Radio checked={tab === 'relativeFrac'} onChange={() => set({ tabulate: 'relativeFrac' })}>
            Relative frequencies as fractions
          </Radio>
          <Check checked={params.cumulative === true} onChange={(v) => set({ cumulative: v })}>
            Cumulative
          </Check>
          <div className="side-head">Bins</div>
          <Field label="Bin width (blank = automatic)">
            <NumberInput value={(params.binWidth as number | null) ?? null} allowEmpty placeholder="Auto" onChange={(v) => set({ binWidth: v })} />
          </Field>
          <Field label="Center of the first bin (blank = automatic)">
            <NumberInput value={(params.firstCenter as number | null) ?? null} allowEmpty placeholder="Auto" onChange={(v) => set({ firstCenter: v })} />
          </Field>
        </>
      )}
    </One>
  );
}

function PStackForm({ params, set }: Stage10Props) {
  const c = str(params.correction, 'bky');
  const fdr = c === 'bky' || c === 'bh' || c === 'by';
  return (
    <One label="Analyze a Stack of P Values">
      {() => (
        <>
          <div className="side-head">Approach</div>
          <Radio checked={c === 'bky'} onChange={() => set({ correction: 'bky' })}>
            False discovery rate: two-stage step-up method of Benjamini, Krieger and Yekutieli (recommended)
          </Radio>
          <Radio checked={c === 'bh'} onChange={() => set({ correction: 'bh' })}>
            False discovery rate: original method of Benjamini and Hochberg
          </Radio>
          <Radio checked={c === 'by'} onChange={() => set({ correction: 'by' })}>
            False discovery rate: Benjamini and Yekutieli
          </Radio>
          <Radio checked={c === 'holmSidak'} onChange={() => set({ correction: 'holmSidak' })}>
            Correct for multiple comparisons: Holm-Šídák
          </Radio>
          <Radio checked={c === 'sidak'} onChange={() => set({ correction: 'sidak' })}>
            Correct for multiple comparisons: Šídák-Bonferroni
          </Radio>
          <Radio checked={c === 'bonferroni'} onChange={() => set({ correction: 'bonferroni' })}>
            Correct for multiple comparisons: Bonferroni
          </Radio>
          <Radio checked={c === 'none'} onChange={() => set({ correction: 'none' })}>
            No correction
          </Radio>
          {fdr ? (
            <Field label="Desired FDR (Q), %">
              <NumberInput value={num(params.Q, 0.05) * 100} min={0.1} max={50} onChange={(v) => set({ Q: (v ?? 5) / 100 })} />
            </Field>
          ) : (
            <Field label="Alpha">
              <NumberInput value={num(params.alpha, 0.05)} onChange={(v) => set({ alpha: v ?? 0.05 })} />
            </Field>
          )}
          <Check checked={params.sort !== false} onChange={(v) => set({ sort: v })}>
            List the results from the smallest P value to the largest
          </Check>
        </>
      )}
    </One>
  );
}

function Anova3Form({ params, set, names }: Stage10Props) {
  const nm = (params.names as Record<string, string> | undefined) ?? {};
  const setName = (k: string, v: string) => set({ names: { ...nm, [k]: v } });
  return (
    <One label="Three-way ANOVA">
      {() => (
        <>
          <p className="muted">
            Data sets: {names.join(', ')}. The first factor compares {names[0]}+{names[1]} with {names[2]}+{names[3]}; the second compares {names[0]}+{names[2]} with {names[1]}+{names[3]}; the rows are the third factor. Ordinary (no repeated measures), full model.
          </p>
          <Field label="Name of the row factor">
            <input className="inp" value={nm.row ?? ''} placeholder="Row factor" onChange={(e) => setName('row', e.target.value)} />
          </Field>
          <Field label="Name of factor AB vs CD">
            <input className="inp" value={nm.a ?? ''} placeholder="(AB vs CD)" onChange={(e) => setName('a', e.target.value)} />
          </Field>
          <Field label="Name of factor AC vs BD">
            <input className="inp" value={nm.b ?? ''} placeholder="(AC vs BD)" onChange={(e) => setName('b', e.target.value)} />
          </Field>
          <Field label="Alpha">
            <NumberInput value={num(params.alpha, 0.05)} onChange={(v) => set({ alpha: v ?? 0.05 })} />
          </Field>
        </>
      )}
    </One>
  );
}

export const STAGE10_FORMS: Partial<Record<AnalysisType, (p: Stage10Props) => ReactNode>> = {
  transform: TransformForm,
  transformConc: TransformConcForm,
  normalize: NormalizeForm,
  prune: PruneForm,
  baseline: BaselineForm,
  transpose: TransposeForm,
  auc: AucForm,
  smooth: SmoothForm,
  spline: SplineForm,
  deming: DemingForm,
  logistic: LogisticForm,
  rowStats: RowStatsForm,
  freq: FreqForm,
  pstack: PStackForm,
  anova3: Anova3Form,
};
