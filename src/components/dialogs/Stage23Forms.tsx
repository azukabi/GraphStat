// Parameter forms for the 0.23 analyses: MANOVA, ordinal regression, zero-inflated counts,
// mediation, parametric survival, discriminant analysis and factor analysis.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, Check, Predictors, VarPick, type Stage11Props } from './Stage11Forms';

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

/** Tick boxes for a list of numeric variables kept in params[key]; none chosen means all of them. */
function NumericVars({ params, set, names, levels, exclude, keyName, title }: Stage11Props & { exclude: string[]; keyName: string; title: string }) {
  const all = names.filter((n) => !exclude.includes(n) && !levels[n]);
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

function groupDefault(names: string[], levels: Record<string, string[]>) {
  return names.find((n) => levels[n]) ?? names[0];
}

function ManovaForm(p: Stage11Props) {
  const group = str(p.params.group, groupDefault(p.names, p.levels));
  return (
    <div className="form manova-form">
      <p className="muted">One row per subject: a column that names the group, and two or more numeric outcomes. MANOVA asks whether the groups differ on the outcomes taken together; one-way ANOVA of each outcome follows.</p>
      <VarPick label="Groups" value={group} names={p.names} onChange={(v) => p.set({ group: v, outcomes: undefined })} />
      <NumericVars {...p} exclude={[group]} keyName="outcomes" title="Outcomes" />
    </div>
  );
}

function OrdinalForm(p: Stage11Props) {
  const out = str(p.params.outcome, groupDefault(p.names, p.levels));
  const lev = p.levels[out];
  return (
    <div className="form ordinal-form">
      <p className="muted">For an outcome with ordered categories, such as none, mild, moderate and severe. Each predictor has one effect on the odds of a higher category (proportional odds).</p>
      <VarPick label="Outcome" value={out} names={p.names} onChange={(v) => p.set({ outcome: v, predictors: undefined, order: undefined })} />
      <Field label="Order, lowest first">
        <input className="inp ordinal-order" value={str(p.params.order, '')} placeholder={lev ? lev.join(', ') : 'Numbers, lowest first'} onChange={(e) => p.set({ order: e.target.value })} />
      </Field>
      <p className="muted small">Blank: numbers from low to high, or a common scale such as none, mild, moderate, severe. Type the order when the categories are other words.</p>
      <Field label="Link">
        <Select className="ordinal-link" value={str(p.params.link, 'logit')} onChange={(v) => p.set({ link: v })} options={[['logit', 'Logit (odds ratios)'], ['probit', 'Probit']]} />
      </Field>
      <Predictors {...p} exclude={[out]} />
      <Level params={p.params} set={p.set} />
    </div>
  );
}

function ZeroInflForm(p: Stage11Props) {
  const out = str(p.params.outcome, p.names[0]);
  return (
    <div className="form zeroinfl-form">
      <p className="muted">For counts with more zeros than a count model expects, such as visits by people who never go. A logistic part models the extra zeros, and a count part models the rest.</p>
      <VarPick label="Outcome (counts)" value={out} names={p.names} onChange={(v) => p.set({ outcome: v, predictors: undefined })} />
      <Field label="Count distribution">
        <Select className="zeroinfl-dist" value={str(p.params.dist, 'poisson')} onChange={(v) => p.set({ dist: v })} options={[['poisson', 'Poisson'], ['negbin', 'Negative binomial (more spread)']]} />
      </Field>
      <Field label="Extra zeros depend on">
        <Select value={str(p.params.inflation, 'const')} onChange={(v) => p.set({ inflation: v })} options={[['const', 'Nothing (one share for everyone)'], ['same', 'The same predictors']]} />
      </Field>
      <Predictors {...p} exclude={[out]} />
      <Level params={p.params} set={p.set} />
    </div>
  );
}

function MediationForm({ params, set, names }: Stage11Props) {
  return (
    <div className="form mediation-form">
      <p className="muted">Does X act on the outcome through the mediator? The indirect effect is a × b, with a bootstrap confidence interval.</p>
      <VarPick label="X (cause or treatment)" value={str(params.x, names[0])} names={names} onChange={(v) => set({ x: v })} />
      <VarPick label="Mediator" value={str(params.mediator, names[1])} names={names} onChange={(v) => set({ mediator: v })} />
      <VarPick label="Outcome" value={str(params.outcome, names[2])} names={names} onChange={(v) => set({ outcome: v })} />
      <Field label="Bootstrap resamples">
        <NumberInput value={num(params.nboot, 5000)} onChange={(v) => set({ nboot: v ?? 5000 })} />
      </Field>
      <Field label="Random seed">
        <NumberInput value={num(params.seed, 1)} onChange={(v) => set({ seed: v ?? 1 })} />
      </Field>
      <Level params={params} set={set} />
    </div>
  );
}

function ParSurvForm({ params, set }: Stage11Props) {
  return (
    <div className="form parsurv-form">
      <p className="muted">Fits a smooth survival curve of a chosen shape to each group. Gives median survival, how much longer one group survives (time ratio) and which shape fits best.</p>
      <Field label="Distribution">
        <Select
          className="parsurv-dist"
          value={str(params.dist, 'weibull')}
          onChange={(v) => set({ dist: v })}
          options={[
            ['weibull', 'Weibull'],
            ['exponential', 'Exponential (constant hazard)'],
            ['lognormal', 'Log-normal'],
            ['loglogistic', 'Log-logistic'],
          ]}
        />
      </Field>
      <Level params={params} set={set} />
    </div>
  );
}

function LdaForm(p: Stage11Props) {
  const group = str(p.params.group, groupDefault(p.names, p.levels));
  return (
    <div className="form lda-form">
      <p className="muted">Finds the combinations of the numeric variables that best separate the groups, and how well they sort each row into its group, also when that row is left out.</p>
      <VarPick label="Groups" value={group} names={p.names} onChange={(v) => p.set({ group: v, predictors: undefined })} />
      <NumericVars {...p} exclude={[group]} keyName="predictors" title="Variables" />
    </div>
  );
}

function FactorForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form factor-form">
      <p className="muted">Looks for a few hidden factors behind many related variables, such as the items of a questionnaire.</p>
      <NumericVars {...p} exclude={[]} keyName="variables" title="Variables" />
      <Field label="Number of factors">
        <input className="inp sm factor-n" value={params.nfactors === undefined ? '' : String(params.nfactors)} placeholder="Auto" onChange={(e) => set({ nfactors: e.target.value === '' ? undefined : Number(e.target.value) })} />
      </Field>
      <Field label="Method">
        <Select value={str(params.method, 'ml')} onChange={(v) => set({ method: v })} options={[['ml', 'Maximum likelihood'], ['pa', 'Principal axis']]} />
      </Field>
      <Field label="Rotation">
        <Select
          className="factor-rotation"
          value={str(params.rotation, 'varimax')}
          onChange={(v) => set({ rotation: v })}
          options={[
            ['varimax', 'Varimax (uncorrelated factors)'],
            ['quartimax', 'Quartimax'],
            ['promax', 'Promax (factors may correlate)'],
            ['none', 'None'],
          ]}
        />
      </Field>
      <p className="muted small">Auto: as many factors as eigenvalues above 1.</p>
    </div>
  );
}

export const STAGE23_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  manova: ManovaForm,
  ordinal: OrdinalForm,
  zeroinfl: ZeroInflForm,
  mediation: MediationForm,
  parsurv: ParSurvForm,
  lda: LdaForm,
  factor: FactorForm,
};
