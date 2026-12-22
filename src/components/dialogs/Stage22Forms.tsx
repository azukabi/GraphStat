// Parameter forms for the 0.22 analyses: Scheirer-Ray-Hare and Schild analysis.
import type { ReactNode } from 'react';
import { Field } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, type Stage11Props } from './Stage11Forms';

function SrhForm() {
  return (
    <div className="form srh-form">
      <p className="muted">
        Rows are one factor and data sets the other, with replicate values in each cell. All values are ranked together, and the two-way ANOVA sums of squares of the ranks give a chi-square test for each factor and the interaction.
      </p>
    </div>
  );
}

function SchildForm({ params, set, names }: Stage11Props) {
  return (
    <div className="form schild-form">
      <p className="muted">
        X is the log of the agonist concentration. One data set is the curve without antagonist; each other data set is a curve with a fixed antagonist concentration. Graph stat reads the concentrations from data set titles such as “10 nM”, or enter them here.
      </p>
      <Field label={`Antagonist concentrations (M), one per data set, 0 for the control: ${names.join(', ')}`}>
        <input className="inp schild-concs" value={String(params.concs ?? '')} placeholder="e.g. 0, 1e-8, 1e-7, 1e-6 (blank: read from titles)" onChange={(e) => set({ concs: e.target.value })} />
      </Field>
      <Field label="Confidence level">
        <select className="inp" value={String(params.ciLevel ?? 0.95)} onChange={(e) => set({ ciLevel: Number(e.target.value) })}>
          {CI.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}

export const STAGE22_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  srh: SrhForm,
  schild: SchildForm,
};
