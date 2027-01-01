// Parameter forms for the 0.19 analyses: meta-analysis, generalized linear models,
// comparing two ROC curves and competing risks.
import type { ReactNode } from 'react';
import { Field, NumberInput, Tabs } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, Predictors, VarPick, type Stage11Props } from './Stage11Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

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

function MetaForm({ params, set, names }: Stage11Props) {
  const input = str(params.input, 'se');
  const others = (skip: string[]) => names.filter((n) => !skip.includes(n));
  const study = str(params.study, names[0]);
  const est = str(params.estimate, others([study])[0] ?? names[0]);
  return (
    <div className="form meta-form">
      <p className="muted">One row per study: the study's name, its estimate (a mean difference, a log odds ratio, an odds or risk ratio, a correlation…) and its standard error or confidence limits.</p>
      <VarPick label="Study names" value={study} names={names} onChange={(v) => set({ study: v })} />
      <VarPick label="Estimate" value={est} names={others([study])} onChange={(v) => set({ estimate: v })} />
      <Field label="Precision given as">
        <Select className="meta-input" value={input} onChange={(v) => set({ input: v })} options={[['se', 'Standard error'], ['ci', 'Confidence limits (lower and upper)']]} />
      </Field>
      {input === 'se' ? (
        <VarPick label="Standard error" value={str(params.se, others([study, est])[0])} names={others([study, est])} onChange={(v) => set({ se: v })} />
      ) : (
        <>
          <VarPick label="Lower limit" value={str(params.lower, others([study, est])[0])} names={others([study, est])} onChange={(v) => set({ lower: v })} />
          <VarPick label="Upper limit" value={str(params.upper, others([study, est])[1])} names={others([study, est])} onChange={(v) => set({ upper: v })} />
          <Field label="Level of those limits">
            <Select value={String(params.inputLevel ?? 0.95)} onChange={(v) => set({ inputLevel: Number(v) })} options={CI} />
          </Field>
        </>
      )}
      <Field label="The estimates are">
        <Select
          className="meta-measure"
          value={str(params.measure, 'difference')}
          onChange={(v) => set({ measure: v })}
          options={[
            ['difference', 'Differences or other effects on a linear scale (pooled as they are)'],
            ['ratio', 'Ratios (odds, risk or hazard ratios: pooled on the log scale)'],
          ]}
        />
      </Field>
      <Field label="Model">
        <Select
          className="meta-model"
          value={str(params.model, 'random')}
          onChange={(v) => set({ model: v })}
          options={[
            ['random', 'Random effects (the true effect varies between studies)'],
            ['fixed', 'Fixed effect (inverse variance: one true effect)'],
          ]}
        />
      </Field>
      {str(params.model, 'random') === 'random' && (
        <Field label="Between-study variance (tau²)">
          <Select
            className="meta-tau2"
            value={str(params.tau2, 'reml')}
            onChange={(v) => set({ tau2: v })}
            options={[
              ['reml', 'Restricted maximum likelihood (REML)'],
              ['dl', 'DerSimonian-Laird'],
              ['pm', 'Paule-Mandel'],
            ]}
          />
        </Field>
      )}
      <Level params={params} set={set} />
    </div>
  );
}

const FAMILIES: [string, string, string][] = [
  ['gaussian', 'Normal (Gaussian): any measurement', 'identity'],
  ['binomial', 'Binomial: yes/no outcomes (logistic)', 'logit'],
  ['poisson', 'Poisson: counts', 'log'],
  ['negbin', 'Negative binomial: counts that vary more than Poisson', 'log'],
  ['gamma', 'Gamma: positive, right-skewed values', 'log'],
  ['invgauss', 'Inverse Gaussian: positive, very skewed values', 'log'],
];

function GlmForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[0]);
  const fam = str(params.family, 'gaussian');
  const defLink = FAMILIES.find((f) => f[0] === fam)?.[2] ?? 'identity';
  return (
    <Tabs tabs={[{ id: 'model', label: 'Model' }, { id: 'options', label: 'Options' }]}>
      {(tab) =>
        tab === 'model' ? (
          <div className="form glm-form">
            <p className="muted">A regression whose outcome need not be Gaussian: choose the distribution that fits the outcome, and the link between the predictors and its mean.</p>
            <VarPick label="Outcome" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
            <Field label="Distribution (family)">
              <Select className="glm-family" value={fam} onChange={(v) => set({ family: v, link: undefined })} options={FAMILIES.map(([v, l]) => [v, l])} />
            </Field>
            <Field label="Link">
              <Select
                className="glm-link"
                value={str(params.link, defLink)}
                onChange={(v) => set({ link: v })}
                options={[
                  ['identity', 'Identity'],
                  ['log', 'Log'],
                  ['logit', 'Logit'],
                  ['probit', 'Probit'],
                  ['cloglog', 'Complementary log-log'],
                  ['inverse', 'Inverse'],
                ].map(([v, l]) => [v, v === defLink ? `${l} (usual for this family)` : l] as [string, string])}
              />
            </Field>
            <Predictors {...p} exclude={[out]} />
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

function RocCompareForm({ params, set, names, tableKind }: Stage11Props) {
  const multivar = tableKind === 'multivar';
  return (
    <div className="form roc-compare-form">
      {multivar ? (
        <>
          <p className="muted">Paired: both tests measured on the same subjects. Choose the outcome (0/1 or two labels) and the two tests; the areas are compared with DeLong's method.</p>
          <VarPick label="Outcome (has the condition?)" value={str(params.outcome, names[0])} names={names} onChange={(v) => set({ outcome: v })} />
          <VarPick label="First test" value={str(params.test1, names[1])} names={names} onChange={(v) => set({ test1: v })} />
          <VarPick label="Second test" value={str(params.test2, names[2])} names={names} onChange={(v) => set({ test2: v })} />
        </>
      ) : (
        <p className="muted">Unpaired: choose four data sets, in this order: controls and patients for the first test, then controls and patients for the second test.</p>
      )}
      <Field label="Higher values mean">
        <Select
          value={str(params.direction, 'higher')}
          onChange={(v) => set({ direction: v })}
          options={[
            ['higher', 'More likely to have the condition'],
            ['lower', 'Less likely to have the condition'],
          ]}
        />
      </Field>
      <Level params={params} set={set} />
    </div>
  );
}

function CmpriskForm({ params, set, names }: Stage11Props) {
  return (
    <div className="form cmprisk-form">
      <p className="muted">
        Use when other events stop follow-up and prevent the event you study (for example death from another cause). The event code column holds 0 for censored, the code of the event of interest, and other codes for competing events.
      </p>
      <VarPick label="Time" value={str(params.time, names[0])} names={names} onChange={(v) => set({ time: v })} />
      <VarPick label="Event code" value={str(params.status, names[1])} names={names} onChange={(v) => set({ status: v })} />
      <Field label="Code of the event of interest">
        <NumberInput value={num(params.cause, 1)} min={1} onChange={(v) => set({ cause: v ?? 1 })} />
      </Field>
      <Field label="Compare groups in">
        <Select value={str(params.group, names[2] ?? '')} onChange={(v) => set({ group: v })} options={[...names.map((n) => [n, n] as [string, string]), ['', 'No groups']]} />
      </Field>
      <Level params={params} set={set} />
    </div>
  );
}

export const STAGE19_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  meta: MetaForm,
  glm: GlmForm,
  rocCompare: RocCompareForm,
  cmprisk: CmpriskForm,
};
