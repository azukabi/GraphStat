// Parameter forms for the 0.24 analyses: standard curve assays (ELISA) and the new statistics.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, Check, Predictors, VarPick, type Stage11Props } from './Stage11Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export function Select({ value, onChange, options, className }: { value: string; onChange: (v: string) => void; options: [string, string][]; className?: string }) {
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

export const ELISA_MODELS: [string, string][] = [
  ['4pl', '4-parameter logistic (4PL), the usual choice'],
  ['5pl', '5-parameter logistic (5PL), for a lopsided curve'],
  ['linear', 'Straight line'],
  ['loglog', 'Straight line on log-log axes'],
];

/** The curve settings, shared by the analysis's Parameters dialog and the ELISA assistant. */
export function ElisaSettings({ params, set }: Pick<Stage11Props, 'params' | 'set'>) {
  return (
    <>
      <Field label="Standard curve">
        <Select className="elisa-model" value={str(params.model, '4pl')} onChange={(v) => set({ model: v })} options={ELISA_MODELS} />
      </Field>
      <Field label="Weighting">
        <Select
          className="elisa-weighting"
          value={str(params.weighting, 'none')}
          onChange={(v) => set({ weighting: v })}
          options={[
            ['none', 'None'],
            ['y2', '1/Y² (when the scatter grows with the reading)'],
          ]}
        />
      </Field>
      <Field label="Concentration units">
        <input className="inp elisa-units" value={str(params.units, '')} placeholder="for example pg/mL" onChange={(e) => set({ units: e.target.value })} />
      </Field>
      <Field label="Flag replicates with a CV above (%)">
        <NumberInput value={num(params.cvLimit, 15)} onChange={(v) => set({ cvLimit: v ?? 15 })} />
      </Field>
      <Field label="Compare the groups">
        <Select
          className="elisa-compare"
          value={str(params.compare, 'auto')}
          onChange={(v) => set({ compare: v })}
          options={[
            ['auto', "Yes: Welch's t test for two groups, one-way ANOVA for more"],
            ['none', 'No'],
          ]}
        />
      </Field>
      <Check checked={params.blank !== false} onChange={(v) => set({ blank: v })}>
        Subtract the mean of the Blank wells of each plate
      </Check>
      <Check checked={str(params.scope, 'plate') === 'plate'} onChange={(v) => set({ scope: v ? 'plate' : 'all' })}>
        Fit a separate curve for each plate that has its own standards
      </Check>
    </>
  );
}

function ElisaForm({ params, set }: Stage11Props) {
  return (
    <div className="form elisa-form">
      <p className="muted">
        Fits a standard curve to the Standard wells, reads each sample's concentration off it and multiplies it by the dilution. The table needs the columns Type (Blank, Standard or Sample), Concentration, Dilution, Sample, Group and Reading; Analyze &gt; Lab Assistants &gt; ELISA makes it for you.
      </p>
      <ElisaSettings params={params} set={set} />
    </div>
  );
}


function Level({ params, set }: Pick<Stage11Props, 'params' | 'set'>) {
  return (
    <Field label="Confidence level">
      <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
    </Field>
  );
}

/** Tick boxes for a list of variables kept in params[key]; none chosen means all that are offered. */
function VarChecks({ params, set, names, keyName, title, exclude = [] }: Pick<Stage11Props, 'params' | 'set' | 'names'> & { keyName: string; title: string; exclude?: string[] }) {
  const all = names.filter((n) => !exclude.includes(n));
  const chosen = (params[keyName] as string[] | undefined) ?? all;
  return (
    <>
      <div className="side-head">{title}</div>
      {all.map((n) => (
        <div key={n} className="pred-row">
          <Check checked={chosen.includes(n)} onChange={(v) => set({ [keyName]: all.filter((x) => (x === n ? v : chosen.includes(x))) })}>
            {n}
          </Check>
        </div>
      ))}
    </>
  );
}

function CochranForm({ params, set, names }: Stage11Props) {
  return (
    <div className="form cochranq-form">
      <p className="muted">Three or more yes/no answers from the same subjects, one column each (such as the same patients tested with three methods). Is the proportion of “yes” the same in every column?</p>
      <VarChecks params={params} set={set} names={names} keyName="variables" title="Yes/no columns to compare" />
      <Field label="Value that counts as yes (blank: 1, Yes, Pass and the like)">
        <input className="inp" value={str(params.positive, '')} onChange={(e) => set({ positive: e.target.value || undefined })} />
      </Field>
    </div>
  );
}

function MhForm({ params, set, names }: Stage11Props) {
  return (
    <div className="form mh-form">
      <p className="muted">A 2×2 association (exposure and outcome) checked within strata such as sites, age bands or batches, and pooled into one odds ratio. One row per subject, or one row per cell with a count column.</p>
      <VarPick label="Stratum" value={str(params.stratum, names[0])} names={names} onChange={(v) => set({ stratum: v })} />
      <VarPick label="Exposure or group (two values)" value={str(params.exposure, names[1])} names={names} onChange={(v) => set({ exposure: v })} />
      <VarPick label="Outcome (two values)" value={str(params.outcome, names[2])} names={names} onChange={(v) => set({ outcome: v })} />
      <Field label="Count of each row">
        <Select value={str(params.count, 'none')} onChange={(v) => set({ count: v })} options={[['none', 'None: each row is one subject'], ...names.map((n) => [n, n] as [string, string])]} />
      </Field>
      <Check checked={params.correction !== false} onChange={(v) => set({ correction: v })}>
        Continuity correction
      </Check>
      <Level params={params} set={set} />
    </div>
  );
}

function GlmmForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[names.length - 1]);
  const group = str(params.group, names[0]);
  const fam = str(params.family, 'binomial');
  return (
    <div className="form glmm-form">
      <p className="muted">Logistic or Poisson regression for repeated rows of the same subjects: each subject gets its own baseline (a random intercept). Effects are for a typical subject.</p>
      <VarPick label="Outcome" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <VarPick label="Subject (cluster) identifier" value={group} names={names} onChange={(v) => set({ group: v, predictors: undefined })} />
      <Field label="Outcome">
        <Select className="glmm-family" value={fam} onChange={(v) => set({ family: v })} options={[['binomial', 'Yes/no (mixed logistic regression)'], ['poisson', 'Counts (mixed Poisson regression)']]} />
      </Field>
      {fam === 'poisson' && (
        <Field label="Exposure (time or size; counts are per unit of it)">
          <Select value={str(params.exposure, 'none')} onChange={(v) => set({ exposure: v })} options={[['none', 'None'], ...names.map((n) => [n, n] as [string, string])]} />
        </Field>
      )}
      <Predictors {...p} exclude={[out, group, str(params.exposure, '')]} />
      <Level params={params} set={set} />
    </div>
  );
}

function PartialForm({ params, set, names, levels }: Stage11Props) {
  const x = str(params.x, names[0]);
  const y = str(params.y, names[1] ?? names[0]);
  const numeric = names.filter((n) => !levels[n]);
  return (
    <div className="form partialcorr-form">
      <p className="muted">How strongly two variables are related once the effect of other variables is taken out of both.</p>
      <VarPick label="First variable" value={x} names={numeric} onChange={(v) => set({ x: v, controls: undefined })} />
      <VarPick label="Second variable" value={y} names={numeric} onChange={(v) => set({ y: v, controls: undefined })} />
      <Field label="Method">
        <Select value={str(params.method, 'pearson')} onChange={(v) => set({ method: v })} options={[['pearson', 'Pearson'], ['spearman', 'Spearman (ranks; for skewed values)']]} />
      </Field>
      <VarChecks params={params} set={set} names={numeric} keyName="controls" title="Control for" exclude={[x, y]} />
      <Level params={params} set={set} />
    </div>
  );
}

function ModelCompForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[0]);
  return (
    <div className="form modelcomp-form">
      <p className="muted">Fits a model with every combination of the predictors you tick (up to 8) and ranks them by AICc, with BIC, R² and Akaike weights.</p>
      <VarPick label="Outcome" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <Field label="Model">
        <Select className="modelcomp-family" value={str(params.family, 'linear')} onChange={(v) => set({ family: v })} options={[['linear', 'Linear regression'], ['logistic', 'Logistic regression (yes/no outcome)'], ['poisson', 'Poisson regression (counts)']]} />
      </Field>
      <Predictors {...p} exclude={[out]} />
    </div>
  );
}

export const STAGE24_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  elisa: ElisaForm,
  cochranq: CochranForm,
  mh: MhForm,
  glmm: GlmmForm,
  partialcorr: PartialForm,
  modelcomp: ModelCompForm,
};
