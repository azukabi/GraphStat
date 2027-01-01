import type { ReactNode } from 'react';
import { Field, NumberInput, Tabs } from '../Modal';
import type { AnalysisType } from '../../model/types';
import type { Stage11Props } from './Stage11Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function Radio({ checked, onChange, children, className }: { checked: boolean; onChange: () => void; children: ReactNode; className?: string }) {
  return (
    <label className="check-row">
      <input type="radio" className={className} checked={checked} onChange={onChange} /> {children}
    </label>
  );
}

function TostForm({ params, set, names }: Stage11Props) {
  const design = str(params.design, names.length === 1 ? 'onesample' : 'unpaired');
  const lower = num(params.lower, -1);
  const upper = num(params.upper, 1);
  return (
    <div className="form tost-form">
      <p className="muted">
        An equivalence test asks whether a difference is small enough not to matter. Set the margins: the smallest differences that would matter, below and above zero. The groups are equivalent when the {(100 - 2 * num(params.alpha, 0.05) * 100).toFixed(0)}% confidence interval of the difference
        lies entirely inside them.
      </p>
      <div className="side-head">Design</div>
      {names.length >= 2 && (
        <>
          <Radio checked={design === 'unpaired'} onChange={() => set({ design: 'unpaired' })}>
            Unpaired: {names[1]} minus {names[0]}
          </Radio>
          <Radio checked={design === 'paired'} onChange={() => set({ design: 'paired' })}>
            Paired (matched rows): {names[1]} minus {names[0]}
          </Radio>
        </>
      )}
      <Radio checked={design === 'onesample'} onChange={() => set({ design: 'onesample' })}>
        One sample: the mean of {names[0]} minus a value
      </Radio>
      {design === 'onesample' && (
        <Field label="Compare with">
          <NumberInput value={num(params.hypothetical, 0)} onChange={(v) => set({ hypothetical: v ?? 0 })} />
        </Field>
      )}
      {design === 'unpaired' && (
        <label className="check-row">
          <input type="checkbox" checked={params.welch !== false} onChange={(e) => set({ welch: e.target.checked })} /> Don't assume equal SDs (Welch)
        </label>
      )}
      <div className="side-head">Equivalence margins (in the units of the data)</div>
      <div className="radio-row">
        <Field label="Lower">
          <NumberInput className="tost-lower" value={lower} onChange={(v) => v !== null && set({ lower: v })} />
        </Field>
        <Field label="Upper">
          <NumberInput className="tost-upper" value={upper} onChange={(v) => v !== null && set({ upper: v })} />
        </Field>
      </div>
      {!(lower < upper) && <p className="warn">The lower margin must be below the upper one.</p>}
      <Field label="Alpha (each one-sided test)">
        <NumberInput value={num(params.alpha, 0.05)} min={0.001} max={0.25} onChange={(v) => v !== null && set({ alpha: v })} />
      </Field>
    </div>
  );
}

function AncovaForm({ params, set, names, levels }: Stage11Props) {
  const textVars = names.filter((n) => levels[n]);
  const numVars = names.filter((n) => !levels[n]);
  const factor = str(params.factor, textVars[0] ?? names[0]);
  const response = str(params.response, numVars[numVars.length - 1] ?? names[names.length - 1]);
  const covs = (params.covariates as string[] | undefined) ?? numVars.filter((n) => n !== response && n !== factor);
  return (
    <Tabs tabs={[{ id: 'model', label: 'Model' }, { id: 'compare', label: 'Multiple Comparisons' }]}>
      {(tab) =>
        tab === 'model' ? (
          <div className="form ancova-form">
            <p className="muted">Compare groups on a response after adjusting for covariates, such as comparing treatments on final weight adjusted for starting weight.</p>
            <Field label="Response (numbers)">
              <select className="inp ancova-response" value={response} onChange={(e) => set({ response: e.target.value })}>
                {names.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
            <Field label="Groups (a text column)">
              <select className="inp ancova-factor" value={factor} onChange={(e) => set({ factor: e.target.value })}>
                {names.map((n) => (
                  <option key={n} value={n}>
                    {n}
                    {levels[n] ? ` (${levels[n].length} groups)` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <div className="side-head">Covariates</div>
            {names
              .filter((n) => n !== response && n !== factor)
              .map((n) => (
                <label key={n} className="check-row">
                  <input
                    type="checkbox"
                    checked={covs.includes(n)}
                    onChange={(e) => set({ covariates: names.filter((x) => x !== response && x !== factor && (x === n ? e.target.checked : covs.includes(x))) })}
                  />{' '}
                  {n}
                </label>
              ))}
          </div>
        ) : (
          <div className="form">
            <div className="side-head">Compare the adjusted means</div>
            <Radio checked={str(params.compare, 'all') === 'none'} onChange={() => set({ compare: 'none' })}>
              No multiple comparisons
            </Radio>
            <Radio checked={str(params.compare, 'all') === 'all'} onChange={() => set({ compare: 'all' })}>
              Every pair of groups
            </Radio>
            <Radio checked={params.compare === 'control'} onChange={() => set({ compare: 'control' })}>
              Each group with the first (Dunnett)
            </Radio>
            {str(params.compare, 'all') === 'all' && (
              <Field label="Correction">
                <select className="inp" value={str(params.method, 'sidak')} onChange={(e) => set({ method: e.target.value })}>
                  <option value="sidak">Šídák</option>
                  <option value="bonferroni">Bonferroni</option>
                  <option value="tukey">Tukey (Tukey-Kramer)</option>
                  <option value="holmSidak">Holm-Šídák</option>
                </select>
              </Field>
            )}
            <Field label="Alpha">
              <NumberInput value={num(params.alpha, 0.05)} onChange={(v) => set({ alpha: v ?? 0.05 })} />
            </Field>
          </div>
        )
      }
    </Tabs>
  );
}

export const STAGE16_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  tost: TostForm,
  ancova: AncovaForm,
};
