// Parameter forms for the 0.33 analyses.
import type { ReactNode } from 'react';
import { Field } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, Check, Predictors, VarPick, type Stage11Props } from './Stage11Forms';
import { RoleColumns } from './Stage25Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);

function Level({ params, set }: Pick<Stage11Props, 'params' | 'set'>) {
  return (
    <Field label="Confidence level">
      <select className="inp" value={String(params.ciLevel ?? 0.95)} onChange={(e) => set({ ciLevel: Number(e.target.value) })}>
        {CI.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </Field>
  );
}

function MultinomForm(p: Stage11Props) {
  const out = str(p.params.outcome, p.names[0] ?? '');
  const lev = p.levels[out] ?? [];
  const ref = str(p.params.reference, [...lev].sort()[0] ?? '');
  return (
    <div className="form multinom-form">
      <p className="muted">
        For an outcome with three or more choices that have no order, such as which of four phenotypes a cell shows.
        Each choice is compared with one reference choice, so every effect reads as "this many times as likely as the
        reference".
      </p>
      <VarPick label="Outcome" value={out} names={p.names} onChange={(v) => p.set({ outcome: v, predictors: undefined, reference: undefined })} />
      <Field label="Compare the other choices with">
        <select className="inp mn-reference" value={ref} onChange={(e) => p.set({ reference: e.target.value })}>
          {[...lev].sort().map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <Predictors {...p} exclude={[out]} />
      <Level params={p.params} set={p.set} />
    </div>
  );
}

function ClogitForm(p: Stage11Props) {
  const set = str(p.params.set, p.names[0] ?? '');
  const out = str(p.params.outcome, p.names.find((x) => x !== set) ?? '');
  const lev = p.levels[out] ?? [];
  return (
    <div className="form clogit-form">
      <p className="muted">
        One row per person: which matched set they belong to, whether they are the case or a control, and the things
        to compare. Whatever the sets were matched on (age, sex, clinic) cancels out, so do not list it here.
      </p>
      <VarPick label="Matched set" value={set} names={p.names} onChange={(v) => p.set({ set: v, predictors: undefined })} />
      <VarPick label="Case or control" value={out} names={p.names.filter((x) => x !== set)} onChange={(v) => p.set({ outcome: v, case: undefined, predictors: undefined })} />
      {lev.length > 0 && (
        <Field label="Which value means a case">
          <select className="inp cl-case" value={str(p.params.case, lev.includes('1') ? '1' : [...lev].sort()[lev.length - 1])} onChange={(e) => p.set({ case: e.target.value })}>
            {lev.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Predictors {...p} exclude={[set, out]} />
      <Level params={p.params} set={p.set} />
    </div>
  );
}

function HierCurveForm(p: Stage11Props) {
  return (
    <div className="form hiercurve-form">
      <p className="muted">
        One row per reading: which subject it came from, the dose and the response. Each subject gets its own
        four-parameter curve, and the curves are fitted as one population, so a subject with few or noisy points is
        pulled towards the rest instead of giving a wild EC50.
      </p>
      <RoleColumns type="hiercurve" {...p} />
      <span className="hc-logdose">
        <Check checked={p.params.logDose === true} onChange={(v) => p.set({ logDose: v })}>
          The dose column already holds the logarithm of the dose
        </Check>
      </span>
      <Level params={p.params} set={p.set} />
    </div>
  );
}

function RefIntForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form refint-form">
      <p className="muted">
        One row per person in the healthy reference sample. The interval covers the middle of their results, and each
        end comes with a confidence interval of its own, because the ends are what a laboratory will quote.
      </p>
      <RoleColumns type="refint" {...p} />
      <Field label="The interval should cover">
        <select className="inp ri-coverage" value={String(params.coverage ?? 0.95)} onChange={(e) => set({ coverage: Number(e.target.value) })}>
          <option value="0.95">The middle 95% (the usual choice)</option>
          <option value="0.9">The middle 90%</option>
          <option value="0.99">The middle 99%</option>
        </select>
      </Field>
      <Field label="How to work it out">
        <select className="inp ri-method" value={str(params.method, 'auto')} onChange={(e) => set({ method: e.target.value })}>
          <option value="auto">Choose for me by the sample size</option>
          <option value="rank">Rank-based (120 results or more)</option>
          <option value="parametric">Parametric, on a logarithm if that helps</option>
          <option value="robust">Robust (a small sample)</option>
        </select>
      </Field>
      <Field label="Confidence level for each end">
        <select className="inp ri-conf" value={String(params.ciLevel ?? 0.9)} onChange={(e) => set({ ciLevel: Number(e.target.value) })}>
          <option value="0.9">90%</option>
          <option value="0.95">95%</option>
        </select>
      </Field>
    </div>
  );
}

function DidForm(p: Stage11Props) {
  const { params, set } = p;
  const groupCol = str(params.group, p.names.find((nm) => /group/i.test(nm)) ?? '');
  const groups = p.levels[groupCol] ?? [];
  return (
    <div className="form did-form">
      <p className="muted">
        One row per reading: what was measured, which group it belongs to, and when. The treated group's extra movement
        after the change is the answer; whatever both groups were already doing cancels out.
      </p>
      <RoleColumns type="did" {...p} />
      <Field label="Which group had the change">
        <select className="inp did-treated" value={str(params.treated, groups[groups.length - 1] ?? '')} onChange={(e) => set({ treated: e.target.value })}>
          {groups.length === 0 ? <option value="">(the second group)</option> : null}
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </Field>
      <Field label="The change happened at time" hint="Leave blank if you have a Before/After column instead.">
        <input className="inp did-start" value={str(params.start, '')} onChange={(e) => set({ start: e.target.value })} />
      </Field>
    </div>
  );
}

function ItsForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form its-form">
      <p className="muted">
        One row per reading, in time order. A straight line is fitted before the change and another after it, so you
        get the jump at the change, the change in slope, and where the old path would have put the series.
      </p>
      <RoleColumns type="its" {...p} />
      <Field label="The change happened at time">
        <input className="inp its-start" value={str(params.start, '')} onChange={(e) => set({ start: e.target.value })} />
      </Field>
    </div>
  );
}

function DcaForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form dca-form">
      <p className="muted">
        A test can be accurate and still not be worth doing. Say the chance at which you would act, and this weighs
        the cases it finds against the people it treats for nothing, beside treating everybody and treating nobody.
      </p>
      <RoleColumns type="dca" {...p} />
      <Field label="I would act at a chance of" hint="0.2 means you would act on a 1 in 5 chance.">
        <input className="inp dca-threshold" value={String(params.threshold ?? 0.2)} onChange={(e) => set({ threshold: Number(e.target.value) })} />
      </Field>
      <Field label="Show thresholds from">
        <input className="inp dca-low" value={String(params.lowThreshold ?? 0.01)} onChange={(e) => set({ lowThreshold: Number(e.target.value) })} />
      </Field>
      <Field label="Show thresholds up to">
        <input className="inp dca-high" value={String(params.highThreshold ?? 0.5)} onChange={(e) => set({ highThreshold: Number(e.target.value) })} />
      </Field>
      <Field label="Cost of doing the test itself" hint="In the same units as net benefit; leave at 0 if the test is free and harmless.">
        <input className="inp dca-harm" value={String(params.harm ?? 0)} onChange={(e) => set({ harm: Number(e.target.value) })} />
      </Field>
    </div>
  );
}

function PathForm(p: Stage11Props) {
  const { params, set, names } = p;
  const x = str(params.x, names[0] ?? '');
  const y = str(params.outcome, names[names.length - 1] ?? '');
  const middle = names.filter((nm) => nm !== x && nm !== y);
  const meds = (params.mediators as string[] | undefined) ?? middle.slice(0, 2);
  const covs = (params.covariates as string[] | undefined) ?? [];
  return (
    <div className="form path-form">
      <p className="muted">
        X acts on the outcome partly straight away and partly through things in between. Tick the mediators: they are
        taken in the order they appear in the table, and each one may act on the ones after it.
      </p>
      <VarPick label="X (the cause)" value={x} names={names} onChange={(v) => set({ x: v, mediators: undefined, covariates: undefined })} />
      <VarPick label="Outcome" value={y} names={names} onChange={(v) => set({ outcome: v, mediators: undefined, covariates: undefined })} />
      <div className="side-head">Mediators, in table order</div>
      {middle.map((nm) => (
        <div key={nm} className="pred-row">
          <Check
            checked={meds.includes(nm)}
            onChange={(v) => set({ mediators: middle.filter((o) => (o === nm ? v : meds.includes(o))), covariates: covs.filter((c) => c !== nm) })}
          >
            {nm}
          </Check>
        </div>
      ))}
      <div className="side-head">Held constant (optional)</div>
      {middle.filter((nm) => !meds.includes(nm)).map((nm) => (
        <div key={nm} className="pred-row">
          <Check checked={covs.includes(nm)} onChange={(v) => set({ covariates: middle.filter((o) => (o === nm ? v : covs.includes(o))) })}>
            {nm}
          </Check>
        </div>
      ))}
      <Check checked={Boolean(params.standardise)} onChange={(v) => set({ standardise: v })}>
        Put every column on the same scale first
      </Check>
      <Level params={params} set={set} />
    </div>
  );
}

function DiversityForm(p: Stage11Props) {
  const { params, set, names, levels } = p;
  const textCols = names.filter((nm) => levels[nm]);
  const group = str(params.group, textCols[textCols.length - 1] ?? '');
  return (
    <div className="form diversity-form">
      <p className="muted">
        One row per sample, one column of counts per species, taxon or cell type. Text columns are not counted: one of
        them can name the samples and another can say which group each belongs to.
      </p>
      <Field label="Group (optional)" hint="Leave empty to describe the samples without comparing groups.">
        <select className="inp dv-group" value={group} onChange={(e) => set({ group: e.target.value })}>
          <option value="">(no groups)</option>
          {textCols.map((nm) => (
            <option key={nm} value={nm}>
              {nm}
            </option>
          ))}
        </select>
      </Field>
      <Field label="How far apart two samples are">
        <select className="inp dv-distance" value={str(params.distance, 'bray')} onChange={(e) => set({ distance: e.target.value })}>
          <option value="bray">Bray-Curtis: which kinds, and how much of each</option>
          <option value="jaccard">Jaccard: only which kinds are there</option>
        </select>
      </Field>
      <Field label="Permutations for the group test">
        <select className="inp dv-reps" value={String(params.reps ?? 999)} onChange={(e) => set({ reps: Number(e.target.value) })}>
          <option value="199">199 (quick)</option>
          <option value="999">999 (the usual choice)</option>
          <option value="4999">4999 (slow, for a close call)</option>
        </select>
      </Field>
    </div>
  );
}

function HowMany({ params, set, most }: Pick<Stage11Props, 'params' | 'set'> & { most: number }) {
  return (
    <>
      <Field label="How many groups" hint="Left to the fit, BIC chooses between 1 and the limit below.">
        <select className="inp sg-groups" value={String(params.groups ?? 0)} onChange={(e) => set({ groups: Number(e.target.value) })}>
          <option value="0">Choose for me</option>
          {[1, 2, 3, 4, 5, 6].map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Try at most">
        <select className="inp sg-most" value={String(params.mostGroups ?? most)} onChange={(e) => set({ mostGroups: Number(e.target.value) })}>
          {[2, 3, 4, 5, 6].map((k) => (
            <option key={k} value={k}>
              {k} groups
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

function MixtureForm(p: Stage11Props) {
  const { params, set, names, levels } = p;
  const numbers = names.filter((nm) => !levels[nm]);
  const chosen = (params.variables as string[] | undefined) ?? numbers;
  return (
    <div className="form mixture-form">
      <p className="muted">
        For measurements that may come from two or more kinds of thing mixed together. Each group is fitted as a bell,
        and every row gets the chance of belonging to each. A fitted group is a description, not proof: the tables say
        how separate the groups are, so you can judge that yourself.
      </p>
      <div className="side-head">Measurements to use</div>
      {numbers.map((nm) => (
        <div key={nm} className="pred-row">
          <Check checked={chosen.includes(nm)} onChange={(v) => set({ variables: numbers.filter((o) => (o === nm ? v : chosen.includes(o))) })}>
            {nm}
          </Check>
        </div>
      ))}
      <HowMany params={params} set={set} most={5} />
    </div>
  );
}

function LatentClassForm(p: Stage11Props) {
  const { params, set, names } = p;
  const chosen = (params.variables as string[] | undefined) ?? names;
  return (
    <div className="form latentclass-form">
      <p className="muted">
        For a set of questions with two to six answers each. Columns with more answers than that, or with numbers that
        run freely, are left out.
      </p>
      <div className="side-head">Questions to use</div>
      {names.map((nm) => (
        <div key={nm} className="pred-row">
          <Check checked={chosen.includes(nm)} onChange={(v) => set({ variables: names.filter((o) => (o === nm ? v : chosen.includes(o))) })}>
            {nm}
          </Check>
        </div>
      ))}
      <HowMany params={params} set={set} most={4} />
    </div>
  );
}

function PlsForm(p: Stage11Props) {
  const { params, set, names, levels } = p;
  const numbers = names.filter((nm) => !levels[nm]);
  const out = str(params.outcome, numbers[numbers.length - 1] ?? '');
  return (
    <div className="form pls-form">
      <p className="muted">
        Every numeric column except the outcome is used as a predictor. The number of components is chosen by
        cross-validation, so the score you are shown is for rows the fit has not seen.
      </p>
      <VarPick label="Outcome (the number to predict)" value={out} names={numbers} onChange={(v) => set({ outcome: v })} />
      <Field label="Components">
        <select className="inp pls-components" value={String(params.components ?? 0)} onChange={(e) => set({ components: Number(e.target.value) })}>
          <option value="0">Choose for me by cross-validation</option>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Cross-validation folds">
        <select className="inp pls-folds" value={String(params.folds ?? 10)} onChange={(e) => set({ folds: Number(e.target.value) })}>
          <option value="5">5</option>
          <option value="10">10</option>
          <option value="0">Leave one row out</option>
        </select>
      </Field>
      <Check checked={params.oneSe !== false} onChange={(v) => set({ oneSe: v })}>
        Prefer the simplest model within one standard error of the best
      </Check>
    </div>
  );
}

function CapabilityForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form capability-form">
      <p className="muted">
        A confidence interval says where the average sits. This says where the results themselves will fall, and
        whether they fit the limits you were given. Subgroups are optional: with them, the short-term spread comes
        from within a batch rather than from the whole run.
      </p>
      <RoleColumns type="capability" {...p} />
      <Field label="The range should hold">
        <select className="inp cap-coverage" value={String(params.coverage ?? 0.99)} onChange={(e) => set({ coverage: Number(e.target.value) })}>
          <option value="0.9">90% of future results</option>
          <option value="0.95">95% of future results</option>
          <option value="0.99">99% of future results</option>
        </select>
      </Field>
      <Field label="Confidence">
        <select className="inp cap-confidence" value={String(params.confidence ?? 0.95)} onChange={(e) => set({ confidence: Number(e.target.value) })}>
          <option value="0.9">90%</option>
          <option value="0.95">95%</option>
          <option value="0.99">99%</option>
        </select>
      </Field>
      <Field label="Lower specification limit" hint="Leave blank if there is none.">
        <input className="inp cap-lower" value={str(params.lower as string, '')} onChange={(e) => set({ lower: e.target.value })} />
      </Field>
      <Field label="Upper specification limit">
        <input className="inp cap-upper" value={str(params.upper as string, '')} onChange={(e) => set({ upper: e.target.value })} />
      </Field>
      <Field label="Target" hint="Only used for Cpm.">
        <input className="inp cap-target" value={str(params.target as string, '')} onChange={(e) => set({ target: e.target.value })} />
      </Field>
    </div>
  );
}

function TrendForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form trend-form">
      <p className="muted">
        For a dose-response that is not expected to turn back on itself. Numeric doses are put in order by their
        value; doses written as words keep the order they appear in the table, so the control must come first.
      </p>
      <RoleColumns type="trend" {...p} />
      <Field label="Which way the response should move">
        <select className="inp tr-direction" value={str(params.direction, 'auto')} onChange={(e) => set({ direction: e.target.value })}>
          <option value="auto">Work it out from the data</option>
          <option value="up">Up with the dose</option>
          <option value="down">Down with the dose</option>
        </select>
      </Field>
      <Field label="Call it an effect below">
        <select className="inp tr-alpha" value={String(params.alpha ?? 0.05)} onChange={(e) => set({ alpha: Number(e.target.value) })}>
          <option value="0.05">0.05</option>
          <option value="0.01">0.01</option>
          <option value="0.1">0.10</option>
        </select>
      </Field>
      <Field label="Permutations">
        <select className="inp tr-reps" value={String(params.reps ?? 1999)} onChange={(e) => set({ reps: Number(e.target.value) })}>
          <option value="499">499 (quick)</option>
          <option value="1999">1999 (the usual choice)</option>
          <option value="4999">4999 (slow, for a close call)</option>
        </select>
      </Field>
    </div>
  );
}

function EscalationForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form escalation-form">
      <p className="muted">
        One row per dose, lowest first, with the chance of harm you want to assume at that dose, written as 0.25 for a
        quarter. Nothing here is measured data: this is a rehearsal, run before anyone is treated.
      </p>
      <RoleColumns type="escalation" {...p} />
      <Field label="Chance of harm you are aiming at">
        <select className="inp es-target" value={String(params.target ?? 0.25)} onChange={(e) => set({ target: Number(e.target.value) })}>
          <option value="0.17">About 1 in 6 (0.17)</option>
          <option value="0.2">1 in 5 (0.20)</option>
          <option value="0.25">1 in 4 (0.25)</option>
          <option value="0.33">1 in 3 (0.33)</option>
        </select>
      </Field>
      <Field label="Patients per cohort">
        <select className="inp es-cohort" value={String(params.cohort ?? 3)} onChange={(e) => set({ cohort: Number(e.target.value) })}>
          {[1, 2, 3, 4, 5, 6].map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Most patients the CRM may treat">
        <select className="inp es-most" value={String(params.mostPatients ?? 30)} onChange={(e) => set({ mostPatients: Number(e.target.value) })}>
          {[18, 24, 30, 36, 48, 60].map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Trials to simulate">
        <select className="inp es-sims" value={String(params.sims ?? 1000)} onChange={(e) => set({ sims: Number(e.target.value) })}>
          <option value="500">500 (quick)</option>
          <option value="1000">1000</option>
          <option value="4000">4000 (slow, steadier numbers)</option>
        </select>
      </Field>
    </div>
  );
}

function PlateEffectForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form plateeffect-form">
      <p className="muted">
        One row per well: which row and column it sat in, and what it read. Rows may be letters or numbers. Add the
        treatment column and this also says whether the treatments were spread over the plate or sat together.
      </p>
      <RoleColumns type="plateeffect" {...p} />
      <Field label="Permutations for the neighbour test">
        <select className="inp pe-reps" value={String(params.reps ?? 999)} onChange={(e) => set({ reps: Number(e.target.value) })}>
          <option value="299">299 (quick)</option>
          <option value="999">999 (the usual choice)</option>
          <option value="4999">4999 (slow, for a close call)</option>
        </select>
      </Field>
    </div>
  );
}

export const STAGE33_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  multinom: MultinomForm,
  clogit: ClogitForm,
  hiercurve: HierCurveForm,
  refint: RefIntForm,
  did: DidForm,
  its: ItsForm,
  dca: DcaForm,
  pathmodel: PathForm,
  diversity: DiversityForm,
  mixture: MixtureForm,
  latentclass: LatentClassForm,
  pls: PlsForm,
  capability: CapabilityForm,
  trend: TrendForm,
  escalation: EscalationForm,
  plateeffect: PlateEffectForm,
};
