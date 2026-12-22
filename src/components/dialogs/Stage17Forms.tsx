import type { ReactNode } from 'react';
import { Field, Tabs } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, Predictors, VarPick, type Stage11Props } from './Stage11Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);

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

function PoissonForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[0]);
  const expo = str(params.exposure, '');
  return (
    <Tabs tabs={[{ id: 'model', label: 'Model' }, { id: 'options', label: 'Options' }]}>
      {(tab) =>
        tab === 'model' ? (
          <div className="form poisson-form">
            <p className="muted">Model counts (events, cells, visits) from several variables. Results are given as ratios: how many times higher the count is per unit of each predictor.</p>
            <VarPick label="Outcome (counts)" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
            <Field label="Exposure (offset), for rates">
              <Select
                value={expo}
                onChange={(v) => set({ exposure: v || undefined, predictors: undefined })}
                options={[['', 'None: model the counts themselves'], ...names.filter((n) => n !== out).map((n) => [n, n] as [string, string])]}
              />
            </Field>
            <Predictors {...p} exclude={[out, ...(expo ? [expo] : [])]} />
          </div>
        ) : (
          <div className="form">
            <Level params={params} set={set} />
          </div>
        )
      }
    </Tabs>
  );
}

function KappaForm({ params, set, names, tableKind }: Stage11Props) {
  // A contingency table has no rater columns to pick (rows: rater 1, columns: rater 2).
  const multivar = tableKind !== 'contingency';
  return (
    <div className="form kappa-form">
      <p className="muted">Agreement between two raters beyond what chance would give. On a contingency table, rows are rater 1 and columns rater 2, with the categories in the same order.</p>
      {multivar && names.length >= 2 && (
        <>
          <VarPick label="Rater 1" value={str(params.rater1, names[0])} names={names} onChange={(v) => set({ rater1: v })} />
          <VarPick label="Rater 2" value={str(params.rater2, names[1])} names={names} onChange={(v) => set({ rater2: v })} />
        </>
      )}
      <Field label="Weights (for ordered categories)">
        <Select
          className="kappa-weights"
          value={str(params.weights, 'none')}
          onChange={(v) => set({ weights: v })}
          options={[
            ['none', 'None: any disagreement counts fully'],
            ['linear', 'Linear: near misses count partly'],
            ['quadratic', 'Quadratic'],
          ]}
        />
      </Field>
      <Level params={params} set={set} />
    </div>
  );
}

function FleissForm(_: Stage11Props) {
  return (
    <div className="form">
      <p className="muted">Agreement among three or more raters. Each row is one subject, each column one rater, and each cell the category that rater chose (words or numbers).</p>
    </div>
  );
}

function IccForm({ params, set }: Stage11Props) {
  return (
    <div className="form icc-form">
      <p className="muted">Reliability of measurements: each row is one subject, each column one rater (or repeat). Every ICC is shown; pick the one to report.</p>
      <Field label="Report">
        <Select
          className="icc-model"
          value={str(params.model, 'ICC2')}
          onChange={(v) => set({ model: v })}
          options={[
            ['ICC1', 'ICC1: one-way random, single rater'],
            ['ICC1k', 'ICC1k: one-way random, average of raters'],
            ['ICC2', 'ICC2: two-way random, absolute agreement, single rater'],
            ['ICC2k', 'ICC2k: two-way random, absolute agreement, average'],
            ['ICC3', 'ICC3: two-way mixed, consistency, single rater'],
            ['ICC3k', 'ICC3k: two-way mixed, consistency, average'],
          ]}
        />
      </Field>
      <Level params={params} set={set} />
    </div>
  );
}

function CronbachForm({ params, set }: Stage11Props) {
  return (
    <div className="form">
      <p className="muted">Internal consistency of a scale: each row is one person, each column one item of the questionnaire or test.</p>
      <Level params={params} set={set} />
    </div>
  );
}

export const STAGE17_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  poisson: PoissonForm,
  kappa: KappaForm,
  fleiss: FleissForm,
  icc: IccForm,
  cronbach: CronbachForm,
};
