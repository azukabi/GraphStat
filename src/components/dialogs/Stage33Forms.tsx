// Parameter forms for the 0.33 analyses.
import type { ReactNode } from 'react';
import { Field } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, Predictors, VarPick, type Stage11Props } from './Stage11Forms';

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

export const STAGE33_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  multinom: MultinomForm,
};
