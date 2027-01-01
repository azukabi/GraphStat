// Parameter forms for the 0.20 analyses: mixed models with random slopes, GEE, Fine-Gray,
// quantile regression, Passing-Bablok and multiple imputation.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, Predictors, VarPick, type Stage11Props } from './Stage11Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function Select({ value, onChange, options, className }: { value: string; onChange: (v: string) => void; options: [string, string][]; className?: string }) {
  return (
    <select className={`inp ${className ?? ''}`} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function Level({ params, set }: Pick<Stage11Props, 'params' | 'set'>) {
  return (
    <Field label="Confidence level">
      <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
    </Field>
  );
}

function LmmForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[names.length - 1]);
  const group = str(params.group, names[0]);
  const others = names.filter((n) => n !== out && n !== group);
  return (
    <div className="form lmm-form">
      <p className="muted">Repeated measurements on each subject (one row per measurement). Each subject gets its own intercept, and optionally its own slope for a predictor such as time.</p>
      <VarPick label="Outcome" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <VarPick label="Subject (cluster) identifier" value={group} names={names} onChange={(v) => set({ group: v, predictors: undefined })} />
      <Field label="Random slope for">
        <Select className="lmm-slope" value={str(params.slope, 'none')} onChange={(v) => set({ slope: v })} options={[['none', 'None (random intercepts only)'], ...others.map((n) => [n, n] as [string, string])]} />
      </Field>
      <Field label="Fit by">
        <Select value={str(params.method, 'reml')} onChange={(v) => set({ method: v })} options={[['reml', 'Restricted maximum likelihood (REML)'], ['ml', 'Maximum likelihood (to compare fixed effects by AIC)']]} />
      </Field>
      <Predictors {...p} exclude={[out, group]} />
      <Level params={params} set={set} />
    </div>
  );
}

function GeeForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[names.length - 1]);
  const group = str(params.group, names[0]);
  return (
    <div className="form gee-form">
      <p className="muted">A population-average regression for repeated or clustered rows. Standard errors are robust to how rows of one subject are correlated.</p>
      <VarPick label="Outcome" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <VarPick label="Subject (cluster) identifier" value={group} names={names} onChange={(v) => set({ group: v, predictors: undefined })} />
      <Field label="Outcome distribution">
        <Select className="gee-family" value={str(params.family, 'gaussian')} onChange={(v) => set({ family: v })} options={[['gaussian', 'Normal (Gaussian)'], ['binomial', 'Binomial: yes/no'], ['poisson', 'Poisson: counts']]} />
      </Field>
      <Field label="Working correlation">
        <Select
          className="gee-corr"
          value={str(params.corr, 'exchangeable')}
          onChange={(v) => set({ corr: v })}
          options={[
            ['exchangeable', 'Exchangeable (any two rows of a subject equally correlated)'],
            ['ar1', 'AR1 (rows in time order; nearer rows more correlated)'],
            ['independence', 'Independence'],
          ]}
        />
      </Field>
      <Predictors {...p} exclude={[out, group]} />
      <Level params={params} set={set} />
    </div>
  );
}

function FineGrayForm(p: Stage11Props) {
  const { params, set, names } = p;
  const time = str(params.time, names[0]);
  const status = str(params.status, names[1] ?? names[0]);
  return (
    <div className="form finegray-form">
      <p className="muted">Regression for the cumulative incidence of one event when other events compete. The event code column holds the censoring code, the code of the event of interest, and other codes for competing events.</p>
      <VarPick label="Time" value={time} names={names} onChange={(v) => set({ time: v, predictors: undefined })} />
      <VarPick label="Event code" value={status} names={names} onChange={(v) => set({ status: v, predictors: undefined })} />
      <Field label="Code of the event of interest">
        <NumberInput value={num(params.cause, 1)} onChange={(v) => set({ cause: v ?? 1 })} />
      </Field>
      <Field label="Code for censored">
        <NumberInput value={num(params.censor, 0)} onChange={(v) => set({ censor: v ?? 0 })} />
      </Field>
      <Field label="Standard errors">
        <Select value={str(params.se, 'robust')} onChange={(v) => set({ se: v })} options={[['robust', 'Robust (sandwich), recommended'], ['model', 'Model-based']]} />
      </Field>
      <Predictors {...p} exclude={[time, status]} />
      <Level params={params} set={set} />
    </div>
  );
}

const QUANTILE_SETS: [string, string][] = [
  ['0.5', 'Median only'],
  ['0.25,0.5,0.75', 'Quartiles (0.25, 0.5, 0.75)'],
  ['0.1,0.25,0.5,0.75,0.9', '0.1, 0.25, 0.5, 0.75, 0.9'],
  ['0.05,0.5,0.95', '0.05, 0.5, 0.95'],
];

function QuantregForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[0]);
  const qs = ((params.quantiles as number[] | undefined) ?? [0.5]).join(',');
  return (
    <div className="form quantreg-form">
      <p className="muted">Models a quantile of the outcome (such as the median) instead of the mean. Robust to outliers, and shows whether predictors affect the low and high ends differently.</p>
      <VarPick label="Outcome" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <Field label="Quantiles">
        <Select className="quantreg-q" value={QUANTILE_SETS.some(([v]) => v === qs) ? qs : '0.5'} onChange={(v) => set({ quantiles: v.split(',').map(Number) })} options={QUANTILE_SETS} />
      </Field>
      <Predictors {...p} exclude={[out]} />
      <Level params={params} set={set} />
    </div>
  );
}

function PassingBablokForm({ params, set }: Stage11Props) {
  return (
    <div className="form pb-form">
      <p className="muted">
        Compares two measurement methods on the same samples (one row per sample). The first column is the reference method (X), the second the new method (Y). A slope of 1 and an intercept of 0 mean the methods agree.
      </p>
      <Level params={params} set={set} />
    </div>
  );
}

function MiceForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[0]);
  return (
    <div className="form mice-form">
      <p className="muted">Multiple linear regression when some values are missing: each blank is filled in many times by chained equations, each filled-in data set is analyzed, and the results are pooled (Rubin's rules).</p>
      <VarPick label="Outcome" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <Field label="Number of imputations">
        <NumberInput value={num(params.imputations, 20)} min={2} max={200} onChange={(v) => set({ imputations: Math.round(v ?? 20) })} />
      </Field>
      <Field label="Random seed">
        <NumberInput value={num(params.seed, 1)} min={1} onChange={(v) => set({ seed: Math.round(v ?? 1) })} />
      </Field>
      <Predictors {...p} exclude={[out]} />
      <Level params={params} set={set} />
    </div>
  );
}

export const STAGE20_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  lmm: LmmForm,
  gee: GeeForm,
  finegray: FineGrayForm,
  quantreg: QuantregForm,
  passingBablok: PassingBablokForm,
  mice: MiceForm,
};
