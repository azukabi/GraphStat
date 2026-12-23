// Parameter forms for the 0.26 statistics: repeated visits with missing readings (MMRM),
// benchmark doses, and taking the batch out before the groups are compared.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, Check, type Stage11Props } from './Stage11Forms';
import { Select } from './Stage24Forms';
import { ASSAY_ROLES, GroupPick, RoleColumns, roleColumn } from './Stage25Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function groupsOf(p: Stage11Props, type: AnalysisType, key: string): string[] {
  const role = ASSAY_ROLES[type]?.find((r) => r.key === key);
  const col = role ? roleColumn(role, p.params, p.names) : '';
  return (col && p.levels[col]) || [];
}

function MmrmForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One row for each reading. Subjects keep the visits they have: nothing is filled in for a visit a subject missed.
      </p>
      <RoleColumns type="mmrm" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Covariance between visits">
        <Select
          className="mmrm-cov"
          value={str(params.covariance, 'unstructured')}
          onChange={(v) => set({ covariance: v })}
          options={[
            ['unstructured', 'Unstructured: every pair of visits free (the usual choice)'],
            ['cs', 'Compound symmetry: one correlation for every pair'],
            ['ar1', 'Autoregressive: visits further apart are less alike'],
          ]}
        />
      </Field>
      <GroupPick label="Compare the groups against" value={str(params.control, '')} groups={groupsOf(p, 'mmrm', 'group')} onChange={(v) => set({ control: v })} />
    </>
  );
}

function BmdForm(p: Stage11Props) {
  const { params, set } = p;
  const kind = str(params.kind, 'continuous');
  return (
    <>
      <p className="muted">The dose that shifts the response by a set amount, with its lower confidence limit, and the highest dose that does not differ from the control.</p>
      <RoleColumns type="bmd" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Response">
        <Select
          className="bmd-kind"
          value={kind}
          onChange={(v) => set({ kind: v, bmrType: v === 'quantal' ? 'extra' : 'relative' })}
          options={[
            ['continuous', 'Measurements (one reading per animal or well)'],
            ['quantal', 'Counts affected out of the number tested'],
          ]}
        />
      </Field>
      <Field label="Benchmark response">
        <Select
          className="bmd-type"
          value={str(params.bmrType, kind === 'quantal' ? 'extra' : 'relative')}
          onChange={(v) => set({ bmrType: v })}
          options={
            kind === 'quantal'
              ? [
                  ['extra', 'Extra risk above the background'],
                  ['added', 'Added risk'],
                ]
              : [
                  ['relative', 'A fraction of the control mean'],
                  ['sd', 'Standard deviations from the control mean'],
                ]
          }
        />
      </Field>
      <Field label="How much">
        <NumberInput value={num(params.bmr, 0.1)} onChange={(v) => set({ bmr: v ?? 0.1 })} />
      </Field>
      <Field label="Dose units">
        <input className="inp bmd-units" value={str(params.doseUnits, '')} placeholder="for example mg/kg" onChange={(e) => set({ doseUnits: e.target.value })} />
      </Field>
      <Field label="Confidence level">
        <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
      </Field>
    </>
  );
}

function BatchForm(p: Stage11Props) {
  const { params, set } = p;
  const method = str(params.method, 'mean');
  return (
    <>
      <p className="muted">How much of the spread is the plate or the day, and the group means once it is taken out.</p>
      <RoleColumns type="batchfix" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Correction">
        <Select
          className="batch-method"
          value={method}
          onChange={(v) => set({ method: v })}
          options={[
            ['mean', 'Shift each batch to the same mean'],
            ['control', 'Divide by the control of the same batch (fold change)'],
          ]}
        />
      </Field>
      {method === 'control' && (
        <GroupPick label="Control group" value={str(params.control, '')} groups={groupsOf(p, 'batchfix', 'group')} onChange={(v) => set({ control: v })} />
      )}
      {method === 'mean' && (
        <Check checked={!!params.log} onChange={(v) => set({ log: v })}>
          Work on logs, so the correction is a ratio
        </Check>
      )}
    </>
  );
}

export const STAGE26_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  mmrm: MmrmForm,
  bmd: BmdForm,
  batchfix: BatchForm,
};
