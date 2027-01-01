// Parameter forms for the 0.21 analyses: Bayesian t test and ANOVA, robust regression,
// restricted mean survival time, repeated-measures correlation and qPCR (ΔΔCt).
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, VarPick, type Stage11Props } from './Stage11Forms';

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

function BayesTForm({ params, set, names }: Stage11Props) {
  const test = str(params.test, names.length < 2 ? 'oneSample' : 'unpaired');
  return (
    <div className="form bayes-t-form">
      <p className="muted">
        A Bayes factor compares how well two ideas explain the data: BF10 above 1 favours a difference, below 1 favours no difference. Values above 3 (or below 1/3) are usually called moderate evidence.
      </p>
      <Field label="Design">
        <Select
          className="bayes-test"
          value={test}
          onChange={(v) => set({ test: v })}
          options={[
            ['unpaired', 'Two independent groups'],
            ['paired', 'Paired (the same subjects, row by row)'],
            ['oneSample', 'One group against a hypothetical value'],
          ]}
        />
      </Field>
      {test === 'oneSample' && (
        <Field label="Hypothetical value">
          <NumberInput value={num(params.hypothetical, 0)} onChange={(v) => set({ hypothetical: v ?? 0 })} />
        </Field>
      )}
      <Field label="Prior width (Cauchy scale on the effect size)">
        <Select
          className="bayes-prior"
          value={String(params.prior ?? 0.7071)}
          onChange={(v) => set({ prior: Number(v) })}
          options={[
            ['0.5', 'Narrow (0.5): small effects expected'],
            ['0.7071', 'Medium (0.707): the usual default'],
            ['1', 'Wide (1): large effects expected'],
            ['1.4142', 'Very wide (1.414)'],
          ]}
        />
      </Field>
    </div>
  );
}

function BayesAnovaForm() {
  return (
    <div className="form bayes-anova-form">
      <p className="muted">
        A Bayes factor for whether the group means differ, from the BIC of the one-way model and of a model with one common mean (a unit-information prior). The ordinary ANOVA is shown beside it.
      </p>
    </div>
  );
}

function RobustForm({ params, set }: Stage11Props) {
  return (
    <div className="form robust-form">
      <p className="muted">Each point gets a weight from how far it lies from the line, so a few outlying points cannot pull the line towards them. Least squares is shown for comparison.</p>
      <Field label="Weighting">
        <Select
          className="robust-norm"
          value={str(params.norm, 'huber')}
          onChange={(v) => set({ norm: v })}
          options={[
            ['huber', "Huber (mild: down-weights outliers)"],
            ['tukey', 'Tukey biweight (strong: can ignore far outliers)'],
            ['hampel', 'Hampel (in between)'],
          ]}
        />
      </Field>
      <Level params={params} set={set} />
    </div>
  );
}

function RmstForm({ params, set }: Stage11Props) {
  const auto = params.tau === '' || params.tau === undefined || params.tau === null;
  return (
    <div className="form rmst-form">
      <p className="muted">The restricted mean survival time is the area under the Kaplan-Meier curve up to a time limit: the average event-free time within that window.</p>
      <label className="check-row">
        <input type="checkbox" className="rmst-auto" checked={auto} onChange={(e) => set({ tau: e.target.checked ? '' : 12 })} /> Time limit: the shortest of the groups' longest follow-up times
      </label>
      {!auto && (
        <Field label="Time limit">
          <NumberInput value={num(params.tau, 12)} min={0} onChange={(v) => set({ tau: v ?? '' })} />
        </Field>
      )}
      <Level params={params} set={set} />
    </div>
  );
}

function RmcorrForm({ params, set, names }: Stage11Props) {
  return (
    <div className="form rmcorr-form">
      <p className="muted">One row per measurement, with a column that says which subject it belongs to. Each subject keeps its own average level; the correlation comes from how the two measures change together within subjects.</p>
      <VarPick label="Subject" value={str(params.subject, names[0])} names={names} onChange={(v) => set({ subject: v })} />
      <VarPick label="First measure (X)" value={str(params.x, names[1])} names={names} onChange={(v) => set({ x: v })} />
      <VarPick label="Second measure (Y)" value={str(params.y, names[2])} names={names} onChange={(v) => set({ y: v })} />
      <Level params={params} set={set} />
    </div>
  );
}

function QpcrForm({ params, set, names, levels }: Stage11Props) {
  const group = str(params.group, names[0]);
  const target = str(params.target, names[1]);
  const refs = (params.references as string[] | undefined) ?? names.filter((n) => n !== group && n !== target);
  const levs = levels[group] ?? [];
  return (
    <div className="form qpcr-form">
      <p className="muted">One row per sample: its group, the Ct of the target gene, and the Ct of one or more reference genes (several are averaged). Fold change is shown against the control group.</p>
      <VarPick label="Group (sample type)" value={group} names={names} onChange={(v) => set({ group: v, control: undefined, references: undefined })} />
      <VarPick label="Target gene Ct" value={target} names={names} onChange={(v) => set({ target: v, references: undefined })} />
      <div className="side-head">Reference (housekeeping) genes</div>
      {names
        .filter((n) => n !== group && n !== target)
        .map((n) => (
          <label key={n} className="check-row">
            <input
              type="checkbox"
              className="qpcr-ref"
              checked={refs.includes(n)}
              onChange={(e) => set({ references: e.target.checked ? [...refs, n] : refs.filter((r) => r !== n) })}
            />{' '}
            {n}
          </label>
        ))}
      {levs.length > 0 && (
        <Field label="Control group">
          <Select className="qpcr-control" value={str(params.control, levs[0])} onChange={(v) => set({ control: v })} options={levs.map((l) => [l, l])} />
        </Field>
      )}
      <Field label="Target efficiency (%)">
        <NumberInput value={num(params.effTarget, 100)} min={50} max={150} onChange={(v) => set({ effTarget: v ?? 100 })} />
      </Field>
      <Field label="Reference efficiency (%)">
        <NumberInput value={num(params.effRef, 100)} min={50} max={150} onChange={(v) => set({ effRef: v ?? 100 })} />
      </Field>
      <p className="muted small">With both at 100% this is the 2^-ΔΔCt method. Other values use the efficiency-corrected ratio.</p>
      <Level params={params} set={set} />
    </div>
  );
}

export const STAGE21_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  bayesT: BayesTForm,
  bayesAnova: BayesAnovaForm,
  robustReg: RobustForm,
  rmst: RmstForm,
  rmcorr: RmcorrForm,
  qpcr: QpcrForm,
};
