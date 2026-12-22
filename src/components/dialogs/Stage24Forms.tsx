// Parameter forms for the 0.24 analyses: standard curve assays (ELISA) and the new statistics.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { Check, type Stage11Props } from './Stage11Forms';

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
        Fits a standard curve to the Standard wells, reads each sample's concentration off it and multiplies it by the dilution. The table needs the columns Type (Blank, Standard or Sample), Concentration, Dilution, Sample, Group and Reading; Analyze &gt; ELISA Assistant makes it for you.
      </p>
      <ElisaSettings params={params} set={set} />
    </div>
  );
}

export const STAGE24_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  elisa: ElisaForm,
};
