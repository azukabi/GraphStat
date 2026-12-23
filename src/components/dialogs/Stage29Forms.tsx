// Parameter forms for the 0.29 analyses.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import type { Stage11Props } from './Stage11Forms';
import { Select } from './Stage24Forms';
import { RoleColumns } from './Stage25Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function BioeqForm(p: Stage11Props) {
  const { params, set } = p;
  const design = str(params.design, 'crossover');
  return (
    <>
      <p className="muted">
        One row for each measurement: the subject, which period it was, which formulation they took, and
        the measurement itself (AUC or Cmax). The work is done on the logarithm, so the answer is a ratio.
      </p>
      <RoleColumns type="bioeq" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Design">
        <Select
          className="be-design"
          value={design}
          onChange={(v) => set({ design: v })}
          options={[
            ['crossover', 'Crossover: every subject takes both, in one order or the other'],
            ['parallel', 'Parallel: two groups, one formulation each'],
          ]}
        />
      </Field>
      <Field label="Which formulation is the test one">
        <input
          className="inp be-test"
          value={str(params.test, '')}
          placeholder="Left blank: the one whose name says Test"
          onChange={(e) => set({ test: e.target.value })}
        />
      </Field>
      <Field label="Accepted limits (%)">
        <span className="row-gap">
          <NumberInput className="be-lower" value={num(params.lower, 80)} onChange={(v) => set({ lower: v ?? 80 })} />
          <NumberInput className="be-upper" value={num(params.upper, 125)} onChange={(v) => set({ upper: v ?? 125 })} />
        </span>
      </Field>
      <Field label="One-sided alpha (0.05 gives a 90% interval)">
        <NumberInput className="be-alpha" value={num(params.alpha, 0.05)} onChange={(v) => set({ alpha: v ?? 0.05 })} />
      </Field>
      <Field label="Power to plan the next study for">
        <NumberInput className="be-power" value={num(params.power, 0.8)} onChange={(v) => set({ power: v ?? 0.8 })} />
      </Field>
      <p className="muted small">
        The limits of 80% to 125% are the usual ones, and they are not symmetrical by accident: they are
        symmetrical on the log scale, where the work is done.
      </p>
    </>
  );
}

function ValidationForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One row for each measurement of a sample whose content you know: the nominal amount, which run or day
        it was measured in, and what the method gave. Repeats at a level, in more than one run, let
        repeatability and intermediate precision be told apart.
      </p>
      <RoleColumns type="validation" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Confidence level for the slope and intercept">
        <NumberInput className="mv-conf" value={num(params.confidence, 0.95)} onChange={(v) => set({ confidence: v ?? 0.95 })} />
      </Field>
    </>
  );
}

function GageForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One row for each measurement: which part it was, who or what measured it, and the reading. Each part
        has to be measured at least twice by each operator, or the measuring error cannot be separated.
      </p>
      <RoleColumns type="gagerr" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Keep the part-by-operator interaction when its P value is below">
        <NumberInput className="gr-inter" value={num(params.interactionAlpha, 0.25)} onChange={(v) => set({ interactionAlpha: v ?? 0.25 })} />
      </Field>
      <p className="muted small">Above that level the interaction is folded into the measuring error, which is the usual practice.</p>
    </>
  );
}

export const STAGE29_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  bioeq: BioeqForm,
  validation: ValidationForm,
  gagerr: GageForm,
};
