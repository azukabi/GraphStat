// Parameter forms for the 0.25 lab helpers. Each helper finds its columns by name; the
// "Columns" block lets the user point a role at any other column of the table.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, Check, type Stage11Props } from './Stage11Forms';
import { ELISA_MODELS, Select } from './Stage24Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export interface Role {
  key: string;
  label: string;
  /** The column title looked for when the user picks none. */
  def: string;
  optional?: boolean;
}

export const ASSAY_ROLES: Partial<Record<AnalysisType, Role[]>> = {
  bioeq: [
    { key: 'subject', label: 'Subject', def: 'Subject', optional: true },
    { key: 'period', label: 'Period', def: 'Period', optional: true },
    { key: 'treatment', label: 'Formulation', def: 'Treatment' },
    { key: 'value', label: 'Measurement (AUC or Cmax)', def: 'Value' },
  ],
  validation: [
    { key: 'level', label: 'Nominal (known) amount', def: 'Nominal' },
    { key: 'run', label: 'Run or day', def: 'Run', optional: true },
    { key: 'measured', label: 'Measured', def: 'Measured' },
  ],
  rates: [
    { key: 'count', label: 'Cases or events', def: 'Cases' },
    { key: 'time', label: 'Person-time or population', def: 'Person-time' },
    { key: 'group', label: 'Group or place', def: 'Group', optional: true },
    { key: 'stratum', label: 'Stratum (age band, sex…)', def: 'Stratum', optional: true },
    { key: 'standard', label: 'Standard population', def: 'Standard population', optional: true },
    { key: 'period', label: 'Period, in order', def: 'Period', optional: true },
  ],
  weighted: [
    { key: 'value', label: 'Value to average', def: 'Value' },
    { key: 'weight', label: 'Weight', def: 'Weight' },
    { key: 'group', label: 'Group', def: 'Group', optional: true },
    { key: 'x', label: 'Draw a line against (optional)', def: 'X', optional: true },
  ],
  surveydesign: [
    { key: 'value', label: 'Value (or 1 and 0 for a share)', def: 'Value' },
    { key: 'weight', label: 'Sampling weight', def: 'Weight', optional: true },
    { key: 'stratum', label: 'Stratum (the layer it was sampled in)', def: 'Stratum', optional: true },
    { key: 'cluster', label: 'Cluster (the place sampled first)', def: 'Cluster', optional: true },
    { key: 'group', label: 'Group to compare', def: 'Group', optional: true },
    { key: 'fpc', label: 'Clusters in the population (for the correction)', def: 'Population size', optional: true },
  ],
  recurrent: [
    { key: 'subject', label: 'Person', def: 'Subject' },
    { key: 'stop', label: 'Time of the event, or end of follow-up', def: 'Time' },
    { key: 'event', label: 'Event (1) or end of follow-up (0)', def: 'Event', optional: true },
    { key: 'start', label: 'Start of this period', def: 'Start', optional: true },
    { key: 'group', label: 'Group to compare', def: 'Group', optional: true },
  ],
  multistate: [
    { key: 'subject', label: 'Person', def: 'Subject' },
    { key: 'time', label: 'Time of the move', def: 'Time' },
    { key: 'fromState', label: 'State left', def: 'From', optional: true },
    { key: 'toState', label: 'State entered (blank = end of follow-up)', def: 'To' },
  ],
  hiercurve: [
    { key: 'subject', label: 'Subject (well, animal, patient)', def: 'Subject' },
    { key: 'dose', label: 'Dose or concentration', def: 'Dose' },
    { key: 'response', label: 'Response', def: 'Response' },
    { key: 'group', label: 'Group to compare', def: 'Group', optional: true },
  ],
  refint: [
    { key: 'value', label: 'Result from the reference sample', def: 'Value' },
    { key: 'group', label: 'Group (sex, age band)', def: 'Group', optional: true },
  ],
  did: [
    { key: 'outcome', label: 'What was measured', def: 'Outcome' },
    { key: 'group', label: 'Group (treated and control)', def: 'Group' },
    { key: 'time', label: 'Time', def: 'Time', optional: true },
    { key: 'period', label: 'Before or after', def: 'Period', optional: true },
    { key: 'unit', label: 'Unit (ward, school, shop)', def: 'Unit', optional: true },
  ],
  its: [
    { key: 'time', label: 'Time', def: 'Time' },
    { key: 'outcome', label: 'What was measured', def: 'Outcome' },
  ],
  dca: [
    { key: 'truth', label: 'What actually happened', def: 'Actual' },
    { key: 'model', label: 'Predicted chance', def: 'Predicted' },
    { key: 'model2', label: 'A second predicted chance', def: 'Predicted 2', optional: true },
  ],
  capability: [
    { key: 'value', label: 'The result measured', def: 'Value' },
    { key: 'group', label: 'Subgroup (batch, day, run)', def: 'Subgroup', optional: true },
  ],
  trend: [
    { key: 'value', label: 'What was measured', def: 'Response' },
    { key: 'dose', label: 'Dose (the control first)', def: 'Dose' },
  ],
  escalation: [
    { key: 'dose', label: 'Dose', def: 'Dose' },
    { key: 'risk', label: 'True chance of harm you want to assume', def: 'Chance of harm' },
    { key: 'skeleton', label: 'Your guess for the CRM', def: 'Guess', optional: true },
  ],
  dta: [
    { key: 'study', label: 'Study', def: 'Study', optional: true },
    { key: 'tp', label: 'True positives', def: 'TP' },
    { key: 'fp', label: 'False positives', def: 'FP' },
    { key: 'fn', label: 'False negatives', def: 'FN' },
    { key: 'tn', label: 'True negatives', def: 'TN' },
  ],
  crt: [
    { key: 'outcome', label: 'Outcome', def: 'Outcome' },
    { key: 'group', label: 'Arm the cluster was assigned to', def: 'Group' },
    { key: 'cluster', label: 'Cluster (school, ward, village)', def: 'Cluster' },
  ],
  iv: [
    { key: 'outcome', label: 'Outcome', def: 'Outcome' },
    { key: 'treatment', label: 'Treatment, the part you suspect was chosen', def: 'Treatment' },
    { key: 'instrument', label: 'Instrument', def: 'Instrument' },
    { key: 'instrument2', label: 'A second instrument', def: 'Instrument 2', optional: true },
    { key: 'covariate', label: 'Something to hold steady', def: 'Covariate', optional: true },
    { key: 'covariate2', label: 'And another', def: 'Covariate 2', optional: true },
  ],
  rdd: [
    { key: 'outcome', label: 'Outcome', def: 'Outcome' },
    { key: 'running', label: 'The number the rule looked at', def: 'Running' },
  ],
  flexsurv: [
    { key: 'time', label: 'Time to the event, or to when you last saw them', def: 'Time' },
    { key: 'event', label: 'Event: 1 for the event, 0 for still well', def: 'Event' },
    { key: 'group', label: 'Group to compare', def: 'Group', optional: true },
  ],
  frailty: [
    { key: 'time', label: 'Time to the event, or to when you last saw them', def: 'Time' },
    { key: 'event', label: 'Event: 1 for the event, 0 for still well', def: 'Event' },
    { key: 'cluster', label: 'Cluster the subject belongs to', def: 'Cluster' },
    { key: 'group', label: 'Group to compare', def: 'Group', optional: true },
  ],
  plateeffect: [
    { key: 'row', label: 'Row (A, B, C or 1, 2, 3)', def: 'Row' },
    { key: 'column', label: 'Column', def: 'Column' },
    { key: 'value', label: 'What the well read', def: 'Value' },
    { key: 'treatment', label: 'Treatment in the well', def: 'Treatment', optional: true },
  ],
  netmeta: [
    { key: 'study', label: 'Study', def: 'Study', optional: true },
    { key: 'treatment1', label: 'First treatment', def: 'Treatment 1' },
    { key: 'treatment2', label: 'Second treatment', def: 'Treatment 2' },
    { key: 'effect', label: 'Effect of the second against the first', def: 'Effect' },
    { key: 'se', label: 'Standard error of that effect', def: 'SE' },
  ],
  circular: [
    { key: 'angle', label: 'Angle, bearing, time or day', def: 'Angle' },
    { key: 'group', label: 'Group', def: 'Group', optional: true },
  ],
  growth: [
    { key: 'time', label: 'Time', def: 'Time' },
    { key: 'value', label: 'Reading (density, count or mass)', def: 'Reading' },
    { key: 'group', label: 'Culture, strain or well', def: 'Culture', optional: true },
  ],
  diagnostic: [
    { key: 'truth', label: 'The true answer (gold standard)', def: 'Disease' },
    { key: 'test', label: 'The test being judged', def: 'Test' },
    { key: 'test2', label: 'A second test on the same patients', def: 'Second test', optional: true },
  ],
  gagerr: [
    { key: 'part', label: 'Part or sample', def: 'Part' },
    { key: 'operator', label: 'Operator or instrument', def: 'Operator', optional: true },
    { key: 'measured', label: 'Measured', def: 'Measured' },
  ],
  shelflife: [
    { key: 'batch', label: 'Batch', def: 'Batch', optional: true },
    { key: 'time', label: 'Time since release', def: 'Time' },
    { key: 'value', label: 'Measurement', def: 'Value' },
  ],
  blot: [
    { key: 'sample', label: 'Lane or sample name', def: 'Sample', optional: true },
    { key: 'group', label: 'Group', def: 'Group' },
    { key: 'blot', label: 'Blot or gel', def: 'Blot', optional: true },
    { key: 'target', label: 'Target band', def: 'Target' },
    { key: 'loading', label: 'Loading control band', def: 'Loading control' },
  ],
  protein: [
    { key: 'type', label: 'Type (Standard, Blank or Sample)', def: 'Type' },
    { key: 'sample', label: 'Sample name', def: 'Sample', optional: true },
    { key: 'conc', label: 'Standard concentration', def: 'Concentration' },
    { key: 'reading', label: 'Reading (absorbance)', def: 'Reading' },
    { key: 'dilution', label: 'Dilution factor', def: 'Dilution', optional: true },
  ],
  viability: [
    { key: 'type', label: 'Type (Blank, Control or Sample)', def: 'Type', optional: true },
    { key: 'compound', label: 'Compound', def: 'Compound', optional: true },
    { key: 'dose', label: 'Concentration', def: 'Concentration' },
    { key: 'reading', label: 'Reading', def: 'Reading' },
  ],
  kinetics: [
    { key: 'substrate', label: 'Substrate concentration', def: 'Substrate' },
    { key: 'rate', label: 'Rate', def: 'Rate' },
    { key: 'inhibitor', label: 'Inhibitor concentration', def: 'Inhibitor', optional: true },
  ],
  timecourse: [
    { key: 'subject', label: 'Subject (animal, patient, well)', def: 'Subject' },
    { key: 'group', label: 'Group', def: 'Group', optional: true },
    { key: 'time', label: 'Time', def: 'Time' },
    { key: 'value', label: 'Reading', def: 'Value' },
  ],
  combo: [
    { key: 'typ', label: 'Type (Blank), when there is one', def: 'Type', optional: true },
    { key: 'doseA', label: 'Dose of the first drug', def: 'Drug A' },
    { key: 'doseB', label: 'Dose of the second drug', def: 'Drug B' },
    { key: 'reading', label: 'Reading', def: 'Reading' },
  ],
  clonogenic: [
    { key: 'group', label: 'Group', def: 'Group', optional: true },
    { key: 'rep', label: 'Experiment', def: 'Experiment', optional: true },
    { key: 'dose', label: 'Dose', def: 'Dose' },
    { key: 'seeded', label: 'Cells seeded', def: 'Seeded' },
    { key: 'colonies', label: 'Colonies counted', def: 'Colonies' },
  ],
  scratch: [
    { key: 'well', label: 'Well or image', def: 'Well' },
    { key: 'group', label: 'Group', def: 'Group', optional: true },
    { key: 'time', label: 'Time', def: 'Time' },
    { key: 'area', label: 'Wound area or width', def: 'Area' },
  ],
  mmrm: [
    { key: 'subject', label: 'Subject (patient, animal, well)', def: 'Subject' },
    { key: 'group', label: 'Group', def: 'Group', optional: true },
    { key: 'time', label: 'Visit or time', def: 'Time' },
    { key: 'value', label: 'Reading', def: 'Value' },
  ],
  bmd: [
    { key: 'dose', label: 'Dose (the control must be 0)', def: 'Dose' },
    { key: 'value', label: 'Response (measurements)', def: 'Response', optional: true },
    { key: 'affected', label: 'Number affected (counts)', def: 'Affected', optional: true },
    { key: 'total', label: 'Number tested (counts)', def: 'Total', optional: true },
  ],
  batchfix: [
    { key: 'group', label: 'Group', def: 'Group' },
    { key: 'batch', label: 'Batch (plate, day, run)', def: 'Batch' },
    { key: 'value', label: 'Reading', def: 'Value' },
  ],
  pk: [
    { key: 'subject', label: 'Subject (patient, animal)', def: 'Subject', optional: true },
    { key: 'group', label: 'Group', def: 'Group', optional: true },
    { key: 'time', label: 'Time after the dose', def: 'Time' },
    { key: 'conc', label: 'Concentration', def: 'Concentration' },
    { key: 'dose', label: 'Dose given', def: 'Dose', optional: true },
  ],
  lod: [
    { key: 'conc', label: 'Standard concentration (0 for a blank)', def: 'Concentration' },
    { key: 'signal', label: 'Signal or reading', def: 'Signal' },
    { key: 'type', label: 'Type (Blank or Standard)', def: 'Type', optional: true },
  ],
  qc: [
    { key: 'label', label: 'Run or date', def: 'Run', optional: true },
    { key: 'level', label: 'Control level', def: 'Level', optional: true },
    { key: 'value', label: 'Reading', def: 'Value' },
  ],
  f2: [
    { key: 'time', label: 'Time', def: 'Time' },
    { key: 'ref', label: 'Reference (% released)', def: 'Reference' },
    { key: 'test', label: 'Test (% released)', def: 'Test' },
  ],
  particles: [
    { key: 'image', label: 'Image (Label, Slice or file name)', def: 'Label' },
    { key: 'group', label: 'Group', def: 'Group', optional: true },
    { key: 'area', label: 'Area', def: 'Area', optional: true },
    { key: 'count', label: 'Count (one row per image)', def: 'Count', optional: true },
  ],
};

/** The column picked for a role: the saved choice, else a column with the role's usual title. */
export function roleColumn(role: Role, params: Record<string, unknown>, names: string[]): string {
  const cols = (params.columns as Record<string, string> | undefined) ?? {};
  if (cols[role.key] !== undefined) return cols[role.key];
  const want = role.def.toLowerCase();
  const bare = (n: string) => n.trim().toLowerCase().replace(/\s*[([].*$/, '');
  // "Dose (Gy)" counts as "Dose": units in the title are common and should not need picking.
  return names.find((n) => n.trim().toLowerCase() === want) ?? names.find((n) => bare(n) === want) ?? '';
}

export function RoleColumns({ type, params, set, names }: Pick<Stage11Props, 'params' | 'set' | 'names'> & { type: AnalysisType }) {
  const roles = ASSAY_ROLES[type] ?? [];
  const cols = (params.columns as Record<string, string> | undefined) ?? {};
  return (
    <>
      <div className="side-head">Columns</div>
      {roles.map((r) => {
        const v = roleColumn(r, params, names);
        return (
          <Field key={r.key} label={r.label}>
            <Select
              className={`role-${r.key}`}
              value={v}
              onChange={(x) => set({ columns: { ...cols, [r.key]: x } })}
              options={[...(r.optional || !v ? ([['', r.optional ? '(none)' : '(pick a column)']] as [string, string][]) : []), ...names.map((n) => [n, n] as [string, string])]}
            />
          </Field>
        );
      })}
    </>
  );
}

/** The text values of the group column, for picking the control group. */
export function GroupPick({ label, value, groups, onChange }: { label: string; value: string; groups: string[]; onChange: (v: string) => void }) {
  if (!groups.length)
    return (
      <Field label={label}>
        <input className="inp" value={value} placeholder="the first group" onChange={(e) => onChange(e.target.value)} />
      </Field>
    );
  return (
    <Field label={label}>
      <Select className="assay-control" value={value || groups[0]} onChange={onChange} options={groups.map((g) => [g, g])} />
    </Field>
  );
}

const COMPARE: [string, string][] = [
  ['auto', "Yes: Welch's t test for two groups; ANOVA and Dunnett's test against the control for more"],
  ['none', 'No'],
];

export function BlotSettings({ params, set, groups }: Pick<Stage11Props, 'params' | 'set'> & { groups: string[] }) {
  return (
    <>
      <GroupPick label="Control group (fold change 1)" value={str(params.control, '')} groups={groups} onChange={(v) => set({ control: v })} />
      <Field label="Compare the groups">
        <Select className="assay-compare" value={str(params.compare, 'auto')} onChange={(v) => set({ compare: v })} options={COMPARE} />
      </Field>
      <Check checked={params.log2 === true} onChange={(v) => set({ log2: v })}>
        Test on log2 fold change (usual for ratios)
      </Check>
    </>
  );
}

export const PROTEIN_UNITS: [string, string][] = [
  ['µg/mL', 'µg/mL'],
  ['mg/mL', 'mg/mL'],
  ['µg/µL', 'µg/µL'],
];

export function ProteinSettings({ params, set }: Pick<Stage11Props, 'params' | 'set'>) {
  return (
    <>
      <Field label="Standard curve">
        <Select className="protein-model" value={str(params.model, 'linear')} onChange={(v) => set({ model: v })} options={[['linear', 'Straight line, the usual choice'], ...ELISA_MODELS.filter(([k]) => k !== 'linear')]} />
      </Field>
      <Field label="Units of the standards">
        <Select className="protein-units" value={str(params.units, 'µg/mL')} onChange={(v) => set({ units: v })} options={PROTEIN_UNITS} />
      </Field>
      <Field label="Protein per lane (µg)">
        <NumberInput value={num(params.targetUg, 20)} onChange={(v) => set({ targetUg: v ?? 20 })} />
      </Field>
      <Field label="Lane volume (µL)">
        <NumberInput value={num(params.laneVolume, 20)} onChange={(v) => set({ laneVolume: v ?? 20 })} />
      </Field>
    </>
  );
}

export function ViabilitySettings({ params, set }: Pick<Stage11Props, 'params' | 'set'>) {
  return (
    <>
      <Field label="Show as">
        <Select
          className="via-measure"
          value={str(params.measure, 'viability')}
          onChange={(v) => set({ measure: v })}
          options={[
            ['viability', 'Viability (% of control)'],
            ['inhibition', 'Inhibition (100 − viability)'],
          ]}
        />
      </Field>
      <Field label="Curve plateaus">
        <Select
          className="via-constrain"
          value={str(params.constrain, 'none')}
          onChange={(v) => set({ constrain: v })}
          options={[
            ['none', 'Fit both from the data'],
            ['top', 'Top fixed at the control level'],
            ['bottom', 'Bottom fixed at zero effect'],
            ['both', 'Both fixed'],
          ]}
        />
      </Field>
      <Field label="Concentration units">
        <input className="inp via-units" value={str(params.units, 'µM')} onChange={(e) => set({ units: e.target.value })} />
      </Field>
      <p className="muted small">Wells with Type "Control" (or concentration 0) are 100%; Blank wells are subtracted first.</p>
    </>
  );
}

export function KineticsSettings({ params, set }: Pick<Stage11Props, 'params' | 'set'>) {
  return (
    <>
      <Field label="Substrate units">
        <input className="inp kin-su" value={str(params.substrateUnits, 'mM')} onChange={(e) => set({ substrateUnits: e.target.value })} />
      </Field>
      <Field label="Rate units">
        <input className="inp kin-ru" value={str(params.rateUnits, 'µmol/min')} onChange={(e) => set({ rateUnits: e.target.value })} />
      </Field>
      <Field label="Inhibitor units">
        <input className="inp kin-iu" value={str(params.inhibitorUnits, 'µM')} onChange={(e) => set({ inhibitorUnits: e.target.value })} />
      </Field>
    </>
  );
}

export function TimecourseSettings({ params, set, groups }: Pick<Stage11Props, 'params' | 'set'> & { groups: string[] }) {
  return (
    <>
      <Field label="Show">
        <Select
          className="tc-change"
          value={str(params.change, 'absolute')}
          onChange={(v) => set({ change: v })}
          options={[
            ['absolute', 'Change from baseline'],
            ['percent', 'Percent change from baseline'],
            ['none', 'The readings as they are'],
          ]}
        />
      </Field>
      <Field label="Baseline">
        <Select
          className="tc-baseline"
          value={str(params.baseline, 'first')}
          onChange={(v) => set({ baseline: v })}
          options={[
            ['first', "Each subject's first reading"],
            ['until', 'Mean of the readings up to a time'],
          ]}
        />
      </Field>
      {params.baseline === 'until' && (
        <Field label="Baseline readings up to time">
          <NumberInput value={num(params.baselineUntil, 0)} onChange={(v) => set({ baselineUntil: v ?? 0 })} />
        </Field>
      )}
      <Field label="Peak">
        <Select
          className="tc-peak"
          value={str(params.peak, 'max')}
          onChange={(v) => set({ peak: v })}
          options={[
            ['max', 'Highest point (a rise)'],
            ['min', 'Lowest point (a fall)'],
          ]}
        />
      </Field>
      <Field label="Time units">
        <input className="inp tc-tu" value={str(params.timeUnits, 'min')} onChange={(e) => set({ timeUnits: e.target.value })} />
      </Field>
      <GroupPick label="Control group" value={str(params.control, '')} groups={groups} onChange={(v) => set({ control: v })} />
      <Field label="Compare the groups">
        <Select className="assay-compare" value={str(params.compare, 'auto')} onChange={(v) => set({ compare: v })} options={COMPARE} />
      </Field>
    </>
  );
}

export function ParticleSettings({ params, set, groups }: Pick<Stage11Props, 'params' | 'set'> & { groups: string[] }) {
  const opt = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return (
    <>
      <Field label="Smallest particle to count (area)">
        <NumberInput value={opt(params.minArea)} onChange={(v) => set({ minArea: v })} />
      </Field>
      <Field label="Largest particle to count (area)">
        <NumberInput value={opt(params.maxArea)} onChange={(v) => set({ maxArea: v })} />
      </Field>
      <Field label="Area of one image (for particles per unit area)">
        <NumberInput value={opt(params.fieldArea)} onChange={(v) => set({ fieldArea: v })} />
      </Field>
      <Field label="Area units">
        <input className="inp pa-au" value={str(params.areaUnits, '')} placeholder="for example µm²" onChange={(e) => set({ areaUnits: e.target.value })} />
      </Field>
      <GroupPick label="Control group" value={str(params.control, '')} groups={groups} onChange={(v) => set({ control: v })} />
      <Field label="Compare the groups">
        <Select className="assay-compare" value={str(params.compare, 'auto')} onChange={(v) => set({ compare: v })} options={COMPARE} />
      </Field>
    </>
  );
}

function groupsOf(p: Stage11Props, type: AnalysisType, key: string): string[] {
  const role = ASSAY_ROLES[type]?.find((r) => r.key === key);
  const col = role ? roleColumn(role, p.params, p.names) : '';
  return (col && p.levels[col]) || [];
}

function BlotForm(p: Stage11Props) {
  return (
    <>
      <RoleColumns type="blot" {...p} />
      <div className="side-head">Settings</div>
      <BlotSettings params={p.params} set={p.set} groups={groupsOf(p, 'blot', 'group')} />
    </>
  );
}

function ProteinForm(p: Stage11Props) {
  return (
    <>
      <RoleColumns type="protein" {...p} />
      <div className="side-head">Settings</div>
      <ProteinSettings params={p.params} set={p.set} />
      <Field label="Confidence level">
        <Select value={String(p.params.ciLevel ?? 0.95)} onChange={(v) => p.set({ ciLevel: Number(v) })} options={CI} />
      </Field>
    </>
  );
}

function ViabilityForm(p: Stage11Props) {
  return (
    <>
      <RoleColumns type="viability" {...p} />
      <div className="side-head">Settings</div>
      <ViabilitySettings params={p.params} set={p.set} />
    </>
  );
}

function KineticsForm(p: Stage11Props) {
  return (
    <>
      <RoleColumns type="kinetics" {...p} />
      <div className="side-head">Settings</div>
      <KineticsSettings params={p.params} set={p.set} />
    </>
  );
}

function TimecourseForm(p: Stage11Props) {
  return (
    <>
      <RoleColumns type="timecourse" {...p} />
      <div className="side-head">Settings</div>
      <TimecourseSettings params={p.params} set={p.set} groups={groupsOf(p, 'timecourse', 'group')} />
    </>
  );
}

function ParticleForm(p: Stage11Props) {
  return (
    <>
      <RoleColumns type="particles" {...p} />
      <div className="side-head">Settings</div>
      <ParticleSettings params={p.params} set={p.set} groups={groupsOf(p, 'particles', 'group')} />
    </>
  );
}

function EmmeansForm(p: Stage11Props) {
  const { params, set, names, levels } = p;
  const factorsAll = names.filter((n) => levels[n]);
  const numeric = names.filter((n) => !levels[n]);
  const response = str(params.response, numeric[numeric.length - 1] ?? '');
  const factors = ((params.factors as string[] | undefined) ?? factorsAll.slice(0, 1)).filter((f) => factorsAll.includes(f));
  const covs = ((params.covariates as string[] | undefined) ?? []).filter((c) => numeric.includes(c) && c !== response);
  const focus = factors.includes(str(params.focus, '')) ? str(params.focus, '') : factors[0] ?? '';
  const focusLevels = (focus && levels[focus]) || [];
  const compare = str(params.compare, 'pairwise');
  const contrasts = (params.contrasts as { name: string; weights: Record<string, number> }[] | undefined) ?? [{ name: '', weights: {} }];
  const setC = (i: number, patch: Partial<{ name: string; weights: Record<string, number> }>) => set({ contrasts: contrasts.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  return (
    <>
      <Field label="Response (outcome)">
        <Select className="em-response" value={response} onChange={(v) => set({ response: v })} options={numeric.map((n) => [n, n])} />
      </Field>
      <div className="side-head">Factors (one or two)</div>
      {factorsAll.map((f) => (
        <Check key={f} checked={factors.includes(f)} onChange={(v) => set({ factors: v ? [...factors, f].slice(-2) : factors.filter((x) => x !== f) })}>
          {f}
        </Check>
      ))}
      {factors.length === 2 && (
        <Check checked={params.interaction !== false} onChange={(v) => set({ interaction: v })}>
          Include the interaction of the two factors
        </Check>
      )}
      <div className="side-head">Covariates (numbers to adjust for)</div>
      {numeric.filter((n) => n !== response).map((c) => (
        <Check key={c} checked={covs.includes(c)} onChange={(v) => set({ covariates: v ? [...covs, c] : covs.filter((x) => x !== c) })}>
          {c}
        </Check>
      ))}
      <Field label="Subjects measured more than once (random intercept)">
        <Select className="em-subject" value={str(params.subject, '')} onChange={(v) => set({ subject: v })} options={[['', '(none: every row is a separate subject)'], ...names.filter((n) => !factors.includes(n) && n !== response).map((n) => [n, n] as [string, string])]} />
      </Field>
      <div className="side-head">Means and contrasts</div>
      <Field label="Adjusted means of">
        <Select className="em-focus" value={focus} onChange={(v) => set({ focus: v })} options={factors.map((f) => [f, f])} />
      </Field>
      <Field label="Compare">
        <Select
          className="em-compare"
          value={compare}
          onChange={(v) => set({ compare: v })}
          options={[
            ['pairwise', 'Every pair'],
            ['control', 'Each against a control'],
            ['custom', 'Custom contrasts (weights)'],
          ]}
        />
      </Field>
      {compare === 'control' && <GroupPick label="Control" value={str(params.control, '')} groups={focusLevels} onChange={(v) => set({ control: v })} />}
      {compare === 'custom' && (
        <div className="em-custom">
          {contrasts.map((c, i) => (
            <div key={i} className="em-contrast">
              <input className="inp em-cname" placeholder={`Contrast ${i + 1} name`} value={c.name} onChange={(e) => setC(i, { name: e.target.value })} />
              {focusLevels.map((L) => (
                <label key={L} className="em-w">
                  {L}{' '}
                  <input className="inp sm" type="number" step="any" value={c.weights[L] ?? ''} onChange={(e) => setC(i, { weights: { ...c.weights, [L]: e.target.value === '' ? 0 : Number(e.target.value) } })} />
                </label>
              ))}
            </div>
          ))}
          <button className="btn small" onClick={() => set({ contrasts: [...contrasts, { name: '', weights: {} }] })}>
            Add a contrast
          </button>
          <p className="muted small">Weights should add up to zero, for example +1 for a drug and −1 for the control, or +0.5, +0.5 and −1.</p>
        </div>
      )}
      <Field label="Adjust P values">
        <Select
          className="em-adjust"
          value={str(params.adjust, 'holm')}
          onChange={(v) => set({ adjust: v })}
          options={[
            ['holm', 'Holm'],
            ...(compare === 'pairwise' ? ([['tukey', 'Tukey']] as [string, string][]) : []),
            ['bonferroni', 'Bonferroni'],
            ['none', 'No adjustment'],
          ]}
        />
      </Field>
    </>
  );
}

export function ComboSettings({ params, set }: Pick<Stage11Props, 'params' | 'set'>) {
  return (
    <>
      <Field label="The readings are">
        <Select
          className="combo-measure"
          value={str(params.measure, 'viability')}
          onChange={(v) => set({ measure: v })}
          options={[
            ['viability', 'Readings: 0 doses of both drugs is the untreated control'],
            ['inhibition', 'Percent inhibition already worked out (0 to 100)'],
          ]}
        />
      </Field>
      <Field label="Name of the first drug">
        <input className="inp combo-na" value={str(params.nameA, '')} placeholder="the column title" onChange={(e) => set({ nameA: e.target.value })} />
      </Field>
      <Field label="Name of the second drug">
        <input className="inp combo-nb" value={str(params.nameB, '')} placeholder="the column title" onChange={(e) => set({ nameB: e.target.value })} />
      </Field>
      <Field label="Dose units">
        <input className="inp combo-units" value={str(params.units, 'µM')} onChange={(e) => set({ units: e.target.value })} />
      </Field>
      <p className="muted small">A score above 10 means synergy and below −10 antagonism. Loewe is shown as a combination index, where below 1 means synergy.</p>
    </>
  );
}

export function ClonogenicSettings({ params, set }: Pick<Stage11Props, 'params' | 'set'>) {
  return (
    <>
      <Field label="Survival curve">
        <Select
          className="clono-model"
          value={str(params.model, 'lq')}
          onChange={(v) => set({ model: v })}
          options={[
            ['lq', 'Linear-quadratic: SF = exp(−(αD + βD²))'],
            ['linear', 'Single hit: SF = exp(−αD)'],
          ]}
        />
      </Field>
      <Field label="Dose units">
        <input className="inp clono-units" value={str(params.doseUnits, 'Gy')} onChange={(e) => set({ doseUnits: e.target.value })} />
      </Field>
      <p className="muted small">Each experiment needs its own untreated plates (dose 0): they set its plating efficiency.</p>
    </>
  );
}

export function ScratchSettings({ params, set, groups }: Pick<Stage11Props, 'params' | 'set'> & { groups: string[] }) {
  return (
    <>
      <Field label="Time units">
        <input className="inp scratch-tu" value={str(params.timeUnits, 'h')} onChange={(e) => set({ timeUnits: e.target.value })} />
      </Field>
      <GroupPick label="Control group" value={str(params.control, '')} groups={groups} onChange={(v) => set({ control: v })} />
      <Field label="Compare the groups">
        <Select className="assay-compare" value={str(params.compare, 'auto')} onChange={(v) => set({ compare: v })} options={COMPARE} />
      </Field>
      <p className="muted small">Each well's first reading is its starting wound, so every well needs a reading at time 0.</p>
    </>
  );
}

function ComboForm(p: Stage11Props) {
  return (
    <>
      <RoleColumns type="combo" {...p} />
      <div className="side-head">Settings</div>
      <ComboSettings params={p.params} set={p.set} />
    </>
  );
}

function ClonogenicForm(p: Stage11Props) {
  return (
    <>
      <RoleColumns type="clonogenic" {...p} />
      <div className="side-head">Settings</div>
      <ClonogenicSettings params={p.params} set={p.set} />
    </>
  );
}

function ScratchForm(p: Stage11Props) {
  return (
    <>
      <RoleColumns type="scratch" {...p} />
      <div className="side-head">Settings</div>
      <ScratchSettings params={p.params} set={p.set} groups={groupsOf(p, 'scratch', 'group')} />
    </>
  );
}

export const STAGE25_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  blot: BlotForm,
  protein: ProteinForm,
  viability: ViabilityForm,
  kinetics: KineticsForm,
  timecourse: TimecourseForm,
  particles: ParticleForm,
  combo: ComboForm,
  clonogenic: ClonogenicForm,
  scratch: ScratchForm,
  emmeans: EmmeansForm,
};
