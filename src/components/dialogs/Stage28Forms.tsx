// Parameter forms for the 0.28 lab workhorses: pharmacokinetics, detection limits, control
// charts and release profile similarity.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import type { Stage11Props } from './Stage11Forms';
import { Select } from './Stage24Forms';
import { RoleColumns } from './Stage25Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

const QC_RULES: [string, string][] = [
  ['1-3s', 'One reading more than 3 SD from the mean'],
  ['1-2s', 'One reading more than 2 SD from the mean'],
  ['2-2s', 'Two in a row more than 2 SD out on the same side'],
  ['R-4s', 'Two in a row more than 4 SD apart'],
  ['4-1s', 'Four in a row more than 1 SD out on the same side'],
  ['10x', 'Ten in a row on the same side of the mean'],
];

function PkForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">One row for each sample: who it came from, how long after the dose, and what was measured. Nothing is fitted to the whole curve; the half-life comes from the tail.</p>
      <RoleColumns type="pk" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Area under the curve">
        <Select
          className="pk-trapezoid"
          value={str(params.trapezoid, 'linlog')}
          onChange={(v) => set({ trapezoid: v })}
          options={[
            ['linlog', 'Straight on the way up, log on the way down (the usual choice)'],
            ['linear', 'Straight lines throughout'],
          ]}
        />
      </Field>
      <Field label="Fewest points in the tail">
        <NumberInput className="pk-tail" value={num(params.tailPoints, 3)} onChange={(v) => set({ tailPoints: v })} min={3} max={12} step={1} />
      </Field>
      <Field label="Dose, if there is no dose column">
        <NumberInput className="pk-dose" value={num(params.dose, 0)} onChange={(v) => set({ dose: v })} min={0} step={1} />
      </Field>
      <p className="muted small">The clearance and the volume are only worked out when a dose is known.</p>
    </>
  );
}

function LodForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">A calibration curve of standards, blanks included. The limits are a number of standard deviations of the noise, divided by the slope.</p>
      <RoleColumns type="lod" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Noise to use">
        <Select
          className="lod-basis"
          value={str(params.basis, 'residual')}
          onChange={(v) => set({ basis: v })}
          options={[
            ['residual', 'The scatter of the standards about the line'],
            ['blank', 'The spread of the blank readings (three or more blanks)'],
            ['intercept', 'The standard error of the intercept'],
          ]}
        />
      </Field>
      <Field label="Multiple for the detection limit">
        <NumberInput className="lod-k" value={num(params.kLod, 3.3)} onChange={(v) => set({ kLod: v })} min={1} max={10} step={0.1} />
      </Field>
      <Field label="Multiple for the quantification limit">
        <NumberInput className="loq-k" value={num(params.kLoq, 10)} onChange={(v) => set({ kLoq: v })} min={2} max={30} step={1} />
      </Field>
    </>
  );
}

function QcForm(p: Stage11Props) {
  const { params, set } = p;
  const rules = (params.rules as string[] | undefined) ?? QC_RULES.map(([id]) => id);
  return (
    <>
      <p className="muted">One row for each run of the control, in the order they were measured. Leave the mean and SD blank to take them from the readings themselves.</p>
      <RoleColumns type="qc" {...p} />
      <div className="side-head">The line to judge against</div>
      <Field label="Mean (blank: from the readings)">
        <NumberInput className="qc-mean" value={num(params.mean, 0)} onChange={(v) => set({ mean: v || undefined })} step={1} />
      </Field>
      <Field label="SD (blank: from the readings)">
        <NumberInput className="qc-sd" value={num(params.sd, 0)} onChange={(v) => set({ sd: v || undefined })} min={0} step={0.1} />
      </Field>
      <Field label="Or take them from the first N readings">
        <NumberInput className="qc-baseline" value={num(params.baselineN, 0)} onChange={(v) => set({ baselineN: v || undefined })} min={0} max={200} step={1} />
      </Field>
      <div className="side-head">Rules</div>
      <div className="qc-rules">
        {QC_RULES.map(([id, label]) => (
          <label key={id} className="check-row">
            <input
              type="checkbox"
              className={`qc-rule-${id}`}
              checked={rules.includes(id)}
              onChange={(e) => set({ rules: QC_RULES.map(([x]) => x).filter((x) => (x === id ? e.target.checked : rules.includes(x))) })}
            />{' '}
            <b>{id}</b> — {label}
          </label>
        ))}
      </div>
    </>
  );
}

function F2Form(p: Stage11Props) {
  return (
    <>
      <p className="muted">One row for each time point, with the percentage released by the reference batch and by the test batch. f2 of 50 or more means the two profiles are taken as alike.</p>
      <RoleColumns type="f2" {...p} />
      <p className="muted small">Only one time point at which both profiles are above 85% is used, which is the usual rule.</p>
    </>
  );
}

export const STAGE28_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  pk: PkForm,
  lod: LodForm,
  qc: QcForm,
  f2: F2Form,
};
