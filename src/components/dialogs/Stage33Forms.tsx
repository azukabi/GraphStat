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

export const STAGE33_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  multinom: MultinomForm,
  clogit: ClogitForm,
  hiercurve: HierCurveForm,
};
