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
  return names.find((n) => n.trim().toLowerCase() === role.def.toLowerCase()) ?? '';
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

export const STAGE25_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  blot: BlotForm,
  protein: ProteinForm,
  viability: ViabilityForm,
  kinetics: KineticsForm,
  timecourse: TimecourseForm,
  particles: ParticleForm,
};
