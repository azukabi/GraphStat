// Parameter forms for the 0.32 analyses.
import type { ReactNode } from 'react';
import { Field } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { Check, VarPick, type Stage11Props } from './Stage11Forms';
import { RoleColumns } from './Stage25Forms';
import { Select } from './Stage24Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const CI: [string, string][] = [['0.9', '90%'], ['0.95', '95%'], ['0.99', '99%']];

function MetaRegForm({ params, set, names }: Stage11Props) {
  const others = (skip: string[]) => names.filter((n) => !skip.includes(n));
  const study = str(params.study, names[0] ?? '');
  const est = str(params.estimate, others([study])[0] ?? names[0] ?? '');
  const se = str(params.se, others([study, est])[0] ?? '');
  const rest = others([study, est, se]);
  const mods = (params.mods as string[] | undefined) ?? rest.slice(0, 1);
  return (
    <div className="form metareg-form">
      <p className="muted">
        One row per study: its estimate, the standard error of that estimate, and the study features that might explain
        why the studies disagree (a dose, a year, a length of follow-up, or a word such as the setting).
      </p>
      <VarPick label="Study names" value={study} names={names} onChange={(v) => set({ study: v })} />
      <VarPick label="Estimate" value={est} names={others([study])} onChange={(v) => set({ estimate: v })} />
      <VarPick label="Standard error" value={se} names={others([study, est])} onChange={(v) => set({ se: v })} />
      <div className="side-head">Study features to test (moderators)</div>
      {rest.map((n) => (
        <div key={n} className="pred-row mr-mod">
          <Check checked={mods.includes(n)} onChange={(v) => set({ mods: rest.filter((x) => (x === n ? v : mods.includes(x))) })}>
            {n}
          </Check>
        </div>
      ))}
      <p className="muted small">A column of words is split into its groups, each compared with the first one in alphabetical order.</p>
      <Field label="The estimates are">
        <Select
          className="mr-measure"
          value={str(params.measure, 'difference')}
          onChange={(v) => set({ measure: v })}
          options={[
            ['difference', 'Differences or other effects on a linear scale'],
            ['ratio', 'Ratios (odds, risk or hazard ratios: fitted on the log scale)'],
          ]}
        />
      </Field>
      <Field label="Split the studies into subgroups by">
        <Select
          className="mr-subgroup"
          value={str(params.subgroup, '')}
          onChange={(v) => set({ subgroup: v })}
          options={[['', 'The first column of words among the features above'], ...names.map((n) => [n, n] as [string, string])]}
        />
      </Field>
      <Field label="Between-study variance (tau²) by">
        <Select
          value={str(params.tau2, 'reml')}
          onChange={(v) => set({ tau2: v })}
          options={[['reml', 'Restricted maximum likelihood (REML)'], ['dl', 'DerSimonian-Laird'], ['pm', 'Paule-Mandel']]}
        />
      </Field>
      <span className="mr-knapp"><Check checked={params.knapp !== false} onChange={(v) => set({ knapp: v })}>
        Knapp-Hartung confidence intervals (wider, and safer with few studies)
      </Check></span>
      <Field label="Confidence level">
        <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
      </Field>
    </div>
  );
}

function SurveyDesignForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form survey-form">
      <p className="muted">
        One row per person or household. Say which layer (stratum) and which place (cluster) it came from, and its
        sampling weight; the standard errors then take the design into account instead of pretending it was a simple
        random sample.
      </p>
      <RoleColumns type="surveydesign" {...p} />
      <Field label="Work out">
        <Select
          className="sv-stat"
          value={str(params.statistic, 'mean')}
          onChange={(v) => set({ statistic: v })}
          options={[
            ['mean', 'The average'],
            ['total', 'The total for the whole population'],
            ['proportion', 'The share saying yes (the value column holds 1 and 0)'],
          ]}
        />
      </Field>
      <Field label="Confidence level">
        <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
      </Field>
    </div>
  );
}

function RecurrentForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form recurrent-form">
      <p className="muted">
        One row per event, and one last row per person with the event column set to 0 for the day their follow-up
        ended. Without that last row the person is taken to have been followed only to their final event.
      </p>
      <RoleColumns type="recurrent" {...p} />
      <Field label="Confidence level">
        <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
      </Field>
    </div>
  );
}

function MultistateForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form multistate-form">
      <p className="muted">
        One row per move: who moved, when, from which state and to which. Leave the To column blank on a person's last
        row to say their follow-up ended there.
      </p>
      <RoleColumns type="multistate" {...p} />
      <Field label="Follow everyone up to (blank: the last time in the table)">
        <input
          className="inp ms-horizon"
          value={typeof params.horizon === 'number' ? String(params.horizon) : ''}
          onChange={(e) => set({ horizon: e.target.value.trim() === '' ? undefined : Number(e.target.value) })}
        />
      </Field>
    </div>
  );
}

export const STAGE32_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  metareg: MetaRegForm,
  surveydesign: SurveyDesignForm,
  recurrent: RecurrentForm,
  multistate: MultistateForm,
};
