import type { ReactNode } from 'react';
import { Field, NumberInput, Tabs } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CURVE_MODELS } from '../../model/curveModels';
import { STAGE16_FORMS } from './Stage16Forms';

type Params = Record<string, unknown>;
type Setter = (patch: Params) => void;
export type Stage11Props = { params: Params; set: Setter; names: string[]; levels: Record<string, string[]>; rows: string[]; tableKind?: string };

function Radio({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="check-row">
      <input type="radio" checked={checked} onChange={onChange} /> {children}
    </label>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="check-row">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {children}
    </label>
  );
}

function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <select className="inp" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
export const CI: [string, string][] = [
  ['0.9', '90%'],
  ['0.95', '95%'],
  ['0.99', '99%'],
];

/** Choose one variable from the selected columns. */
export function VarPick({ label, value, names, onChange }: { label: string; value: string | undefined; names: string[]; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <Select value={value ?? names[0] ?? ''} onChange={onChange} options={names.map((n) => [n, n])} />
    </Field>
  );
}

/** Tick the predictors; for each text variable pick its reference level. */
export function Predictors({ params, set, names, levels, exclude }: Stage11Props & { exclude: string[] }) {
  const all = names.filter((n) => !exclude.includes(n));
  const chosen = (params.predictors as string[] | undefined) ?? all;
  const refs = (params.refs as Record<string, string> | undefined) ?? {};
  return (
    <>
      <div className="side-head">Predictors (independent variables)</div>
      {all.map((n) => (
        <div key={n} className="pred-row">
          <Check checked={chosen.includes(n)} onChange={(v) => set({ predictors: all.filter((x) => (x === n ? v : chosen.includes(x))) })}>
            {n}
          </Check>
          {levels[n] && chosen.includes(n) && (
            <span className="muted small">
              {' '}reference level{' '}
              <select className="inp small" value={refs[n] ?? levels[n][0]} onChange={(e) => set({ refs: { ...refs, [n]: e.target.value } })}>
                {levels[n].map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </span>
          )}
        </div>
      ))}
      <p className="muted small">Columns that hold text (such as Male and Female) are categories: each level is compared with its reference level.</p>
    </>
  );
}

function CoxForm(p: Stage11Props) {
  const { params, set, names, levels } = p;
  const time = str(params.time, names[0]);
  const event = str(params.event, names[1] ?? names[0]);
  const lev = levels[event] ?? ['0', '1'];
  return (
    <Tabs tabs={[{ id: 'model', label: 'Model' }, { id: 'options', label: 'Options' }]}>
      {(tab) =>
        tab === 'model' ? (
          <div className="form">
            <VarPick label="Time variable" value={time} names={names} onChange={(v) => set({ time: v, predictors: undefined })} />
            <VarPick label="Event (or censored) variable" value={event} names={names} onChange={(v) => set({ event: v, predictors: undefined, eventCode: undefined })} />
            <Field label="Value that means an event (death)">
              <Select value={str(params.eventCode, lev.includes('1') ? '1' : lev[lev.length - 1])} onChange={(v) => set({ eventCode: v })} options={lev.map((l) => [l, l])} />
            </Field>
            <Predictors {...p} exclude={[time, event]} />
          </div>
        ) : (
          <div className="form">
            <div className="side-head">Tied event times</div>
            <Radio checked={str(params.ties, 'efron') === 'efron'} onChange={() => set({ ties: 'efron' })}>
              Efron (recommended)
            </Radio>
            <Radio checked={params.ties === 'exact'} onChange={() => set({ ties: 'exact' })}>
              Exact (discrete) partial likelihood, slower with many ties
            </Radio>
            <Radio checked={params.ties === 'breslow'} onChange={() => set({ ties: 'breslow' })}>
              Breslow
            </Radio>
            <Field label="Confidence level">
              <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
            </Field>
          </div>
        )
      }
    </Tabs>
  );
}

function MLogisticForm(p: Stage11Props) {
  const { params, set, names, levels } = p;
  const out = str(params.outcome, names[0]);
  const lev = levels[out] ?? ['0', '1'];
  return (
    <Tabs tabs={[{ id: 'model', label: 'Model' }, { id: 'options', label: 'Options' }]}>
      {(tab) =>
        tab === 'model' ? (
          <div className="form">
            <VarPick label="Outcome (dependent variable)" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined, positive: undefined })} />
            <Field label="Value that counts as the outcome (1)">
              <Select value={str(params.positive, defaultPositive(lev))} onChange={(v) => set({ positive: v })} options={lev.map((l) => [l, l])} />
            </Field>
            <Predictors {...p} exclude={[out]} />
          </div>
        ) : (
          <div className="form">
            <Field label="Classification cutoff">
              <NumberInput value={num(params.cutoff, 0.5)} min={0} max={1} onChange={(v) => set({ cutoff: v ?? 0.5 })} />
            </Field>
            <Field label="Confidence level">
              <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
            </Field>
          </div>
        )
      }
    </Tabs>
  );
}

function MultifactorForm({ params, set, names, levels }: Stage11Props) {
  const resp = str(params.response, names.find((n) => !levels[n]) ?? names[names.length - 1]);
  const facs = (params.factors as string[] | undefined) ?? names.filter((n) => levels[n] && n !== resp);
  return (
    <Tabs tabs={[{ id: 'model', label: 'Model' }, { id: 'compare', label: 'Multiple Comparisons' }]}>
      {(tab) =>
        tab === 'model' ? (
          <div className="form">
            <VarPick label="Response (numbers)" value={resp} names={names} onChange={(v) => set({ response: v })} />
            <div className="side-head">Grouping variables (factors)</div>
            {names
              .filter((n) => n !== resp)
              .map((n) => (
                <Check key={n} checked={facs.includes(n)} onChange={(v) => set({ factors: names.filter((x) => x !== resp && (x === n ? v : facs.includes(x))) })}>
                  {n}
                  {levels[n] ? ` (${levels[n].length} levels)` : ''}
                </Check>
              ))}
            <Field label="Interactions">
              <Select
                value={str(params.interactions, 'all')}
                onChange={(v) => set({ interactions: v })}
                options={[
                  ['all', 'All interactions (full model)'],
                  ['two', 'Two-way interactions only'],
                  ['none', 'Main effects only'],
                ]}
              />
            </Field>
          </div>
        ) : (
          <div className="form">
            <div className="side-head">Compare the levels of each factor</div>
            <Radio checked={str(params.compare, 'none') === 'none'} onChange={() => set({ compare: 'none' })}>
              No multiple comparisons
            </Radio>
            <Radio checked={params.compare === 'control'} onChange={() => set({ compare: 'control' })}>
              Each level with the first, the control (Dunnett)
            </Radio>
            <Radio checked={params.compare === 'all'} onChange={() => set({ compare: 'all' })}>
              Every pair of levels (Tukey)
            </Radio>
            <Field label="Alpha">
              <NumberInput value={num(params.alpha, 0.05)} onChange={(v) => set({ alpha: v ?? 0.05 })} />
            </Field>
          </div>
        )
      }
    </Tabs>
  );
}

function Scale({ params, set }: { params: Params; set: Setter }) {
  return (
    <Field label="Before clustering">
      <Select
        value={str(params.scale, 'standardize')}
        onChange={(v) => set({ scale: v })}
        options={[
          ['standardize', 'Standardize each variable (mean 0, SD 1)'],
          ['center', 'Center each variable (mean 0)'],
          ['none', 'Use the values as they are'],
        ]}
      />
    </Field>
  );
}

function KMeansForm({ params, set }: Stage11Props) {
  return (
    <Tabs tabs={[{ id: 'main', label: 'K-means Clustering' }]}>
      {() => (
        <div className="form">
          <Scale params={params} set={set} />
          <Field label="Fewest clusters">
            <NumberInput value={num(params.kMin, 1)} min={1} onChange={(v) => set({ kMin: Math.max(1, Math.round(v ?? 1)) })} />
          </Field>
          <Field label="Most clusters">
            <NumberInput value={num(params.kMax, 8)} min={1} max={30} onChange={(v) => set({ kMax: Math.max(1, Math.min(30, Math.round(v ?? 8))) })} />
          </Field>
          <Field label="Random starts for each count">
            <NumberInput value={num(params.starts, 25)} min={1} max={200} onChange={(v) => set({ starts: Math.max(1, Math.round(v ?? 25)) })} />
          </Field>
          <Field label="Random seed">
            <NumberInput value={num(params.seed, 53273)} onChange={(v) => set({ seed: Math.round(v ?? 1) })} />
          </Field>
          <p className="muted small">Text columns are left out. The best count is the one with the highest silhouette score.</p>
        </div>
      )}
    </Tabs>
  );
}

function HClustForm({ params, set }: Stage11Props) {
  return (
    <Tabs tabs={[{ id: 'main', label: 'Hierarchical Clustering' }]}>
      {() => (
        <div className="form">
          <Scale params={params} set={set} />
          <Field label="Distance">
            <Select
              value={str(params.distance, 'euclidean')}
              onChange={(v) => set({ distance: v })}
              options={[
                ['euclidean', 'Euclidean'],
                ['cityblock', 'Manhattan'],
                ['correlation', 'Correlation (1 − r)'],
                ['cosine', 'Cosine'],
              ]}
            />
          </Field>
          <Field label="Linkage">
            <Select
              value={str(params.linkage, 'average')}
              onChange={(v) => set({ linkage: v })}
              options={[
                ['average', 'Group average (UPGMA)'],
                ['complete', 'Complete'],
                ['single', 'Single'],
                ['ward', 'Ward'],
                ['centroid', 'Centroid'],
              ]}
            />
          </Field>
          <Field label="Number of clusters to mark">
            <NumberInput value={num(params.clusters, 3)} min={1} onChange={(v) => set({ clusters: Math.max(1, Math.round(v ?? 3)) })} />
          </Field>
          <Check checked={params.clusterColumns !== false} onChange={(v) => set({ clusterColumns: v })}>
            Also cluster the variables on the heat map (dendrogram above the columns)
          </Check>
        </div>
      )}
    </Tabs>
  );
}

function ExtractForm({ params, set, names, levels }: Stage11Props) {
  const keep = (params.variables as string[] | undefined) ?? names;
  const where = (params.where as { variable?: string; op?: string; value?: string } | undefined) ?? {};
  const setWhere = (patch: Record<string, unknown>) => set({ where: { ...where, ...patch } });
  return (
    <Tabs tabs={[{ id: 'main', label: 'Extract and Rearrange' }]}>
      {() => (
        <div className="form">
          <div className="side-head">Variables to keep, in this order</div>
          {keep.map((n, i) => (
            <div key={n} className="pred-row">
              <span>{n}</span>{' '}
              <button className="btn small" disabled={i === 0} onClick={() => set({ variables: keep.map((x, j) => (j === i - 1 ? n : j === i ? keep[i - 1] : x)) })}>
                ↑
              </button>
              <button className="btn small" onClick={() => set({ variables: keep.filter((x) => x !== n) })}>
                Remove
              </button>
            </div>
          ))}
          {names.filter((n) => !keep.includes(n)).length > 0 && (
            <Field label="Add back">
              <Select value="" onChange={(v) => v && set({ variables: [...keep, v] })} options={[['', 'Choose…'] as [string, string], ...names.filter((n) => !keep.includes(n)).map((n): [string, string] => [n, n])]} />
            </Field>
          )}
          <div className="side-head">Keep only rows where</div>
          <div className="pred-row">
            <select className="inp" value={where.variable ?? ''} onChange={(e) => setWhere({ variable: e.target.value || undefined })}>
              <option value="">(every row)</option>
              {names.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
            <select className="inp small" value={where.op ?? '='} onChange={(e) => setWhere({ op: e.target.value })}>
              {['=', '!=', '<', '<=', '>', '>='].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <input className="inp" list="extract-levels" value={where.value ?? ''} onChange={(e) => setWhere({ value: e.target.value })} placeholder="value" />
            <datalist id="extract-levels">{(levels[where.variable ?? ''] ?? []).map((l) => <option key={l} value={l} />)}</datalist>
          </div>
          <Check checked={params.dropMissing === true} onChange={(v) => set({ dropMissing: v })}>
            Leave out rows with a blank in any kept variable
          </Check>
        </div>
      )}
    </Tabs>
  );
}

const FNS: [string, string][] = [
  ['log10', 'log(A)'],
  ['ln', 'ln(A)'],
  ['sqrt', 'square root of A'],
  ['recip', '1/A'],
  ['square', 'A squared'],
  ['zscore', 'Z score of A'],
  ['mulK', 'A × K'],
  ['addK', 'A + K'],
  ['sum', 'A + B'],
  ['diff', 'A − B'],
  ['prod', 'A × B'],
  ['ratio', 'A / B'],
];

function SelectTransformForm({ params, set, names }: Stage11Props) {
  const list = (params.new as { a?: string; b?: string; fn?: string; k?: number; name?: string }[] | undefined) ?? [{ a: names[0], fn: 'log10' }];
  const upd = (i: number, patch: Record<string, unknown>) => set({ new: list.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  return (
    <Tabs tabs={[{ id: 'main', label: 'Select and Transform' }]}>
      {() => (
        <div className="form">
          <Check checked={params.keep !== false} onChange={(v) => set({ keep: v })}>
            Keep the original variables too
          </Check>
          <div className="side-head">New variables</div>
          {list.map((s, i) => {
            const two = ['sum', 'diff', 'prod', 'ratio'].includes(s.fn ?? '');
            return (
              <div key={i} className="pred-row">
                <Select value={s.fn ?? 'log10'} onChange={(v) => upd(i, { fn: v })} options={FNS} />
                <span className="muted small">A =</span>
                <Select value={s.a ?? names[0]} onChange={(v) => upd(i, { a: v })} options={names.map((n) => [n, n])} />
                {two && (
                  <>
                    <span className="muted small">B =</span>
                    <Select value={s.b ?? names[1] ?? names[0]} onChange={(v) => upd(i, { b: v })} options={names.map((n) => [n, n])} />
                  </>
                )}
                {(s.fn === 'mulK' || s.fn === 'addK') && <NumberInput value={s.k ?? 1} onChange={(v) => upd(i, { k: v ?? 1 })} />}
                <input className="inp" placeholder="Name (optional)" value={s.name ?? ''} onChange={(e) => upd(i, { name: e.target.value })} />
                <button className="btn small" onClick={() => set({ new: list.filter((_, j) => j !== i) })}>
                  Remove
                </button>
              </div>
            );
          })}
          <button className="btn" onClick={() => set({ new: [...list, { a: names[0], fn: 'log10' }] })}>
            Add a variable
          </button>
        </div>
      )}
    </Tabs>
  );
}

function ObsExpForm({ params, set, rows }: Stage11Props) {
  const exp = (params.expected as (number | null)[] | undefined) ?? [];
  return (
    <Tabs tabs={[{ id: 'main', label: 'Compare Observed and Expected' }]}>
      {() => (
        <div className="form">
          <div className="side-head">Enter the expected values as</div>
          <Radio checked={params.as !== 'percent'} onChange={() => set({ as: 'counts' })}>
            Number of subjects (counts)
          </Radio>
          <Radio checked={params.as === 'percent'} onChange={() => set({ as: 'percent' })}>
            Percentage (or ratio, such as 9:3:3:1)
          </Radio>
          <div className="side-head">Expected value of each category</div>
          {rows.map((r, i) => (
            <Field key={i} label={r}>
              <NumberInput value={exp[i] ?? null} allowEmpty placeholder="equal" onChange={(v) => set({ expected: rows.map((_, j) => (j === i ? v : exp[j] ?? null)) })} />
            </Field>
          ))}
          <div className="side-head">Test</div>
          <Radio checked={params.test !== 'binomial'} onChange={() => set({ test: 'chi2' })}>
            Chi-square goodness of fit
          </Radio>
          <Radio checked={params.test === 'binomial'} onChange={() => set({ test: 'binomial' })}>
            Binomial test (exactly two categories)
          </Radio>
          <Check checked={params.yates === true} onChange={(v) => set({ yates: v })}>
            Yates' correction (two categories)
          </Check>
        </div>
      )}
    </Tabs>
  );
}

function ParamList({ params, set }: { params: Params; set: Setter }) {
  const p = (params.params as Record<string, number> | undefined) ?? {};
  const entries = Object.entries(p);
  return (
    <>
      <div className="side-head">Parameters used in the equation</div>
      {entries.map(([k, v]) => (
        <div key={k} className="pred-row">
          <input
            className="inp small"
            value={k}
            onChange={(e) => {
              const nk = e.target.value.replace(/[^A-Za-z0-9_]/g, '');
              const next: Record<string, number> = {};
              for (const [kk, vv] of entries) next[kk === k ? nk : kk] = vv;
              set({ params: next });
            }}
          />
          <span>=</span>
          <NumberInput value={v} onChange={(nv) => set({ params: { ...p, [k]: nv ?? 0 } })} />
          <button
            className="btn small"
            onClick={() => {
              const next = { ...p };
              delete next[k];
              set({ params: next });
            }}
          >
            Remove
          </button>
        </div>
      ))}
      <button className="btn small" onClick={() => set({ params: { ...p, [`K${entries.length + 1}`]: 1 } })}>
        Add a parameter
      </button>
    </>
  );
}

function XRange({ params, set }: { params: Params; set: Setter }) {
  return (
    <>
      <Field label="Start at X =">
        <NumberInput value={num(params.xFrom, 0)} onChange={(v) => set({ xFrom: v ?? 0 })} />
      </Field>
      <Field label="End at X =">
        <NumberInput value={num(params.xTo, 10)} onChange={(v) => set({ xTo: v ?? 10 })} />
      </Field>
      <Field label="Number of X values">
        <NumberInput value={num(params.points, 101)} min={2} onChange={(v) => set({ points: Math.max(2, Math.round(v ?? 101)) })} />
      </Field>
    </>
  );
}

const EQ_HELP = 'Write Y in terms of X, such as  Bottom + (Top-Bottom)/(1+10^((LogEC50-X)*HillSlope)). Use ^ for powers and exp, ln, log, sqrt, sin, cos, abs.';

function FunctionForm({ params, set }: Stage11Props) {
  return (
    <Tabs tabs={[{ id: 'main', label: 'Plot a Function' }]}>
      {() => (
        <div className="form">
          <Field label="Equation">
            <input className="inp wide" value={str(params.equation, 'Y = A*exp(-K*X)')} onChange={(e) => set({ equation: e.target.value })} />
          </Field>
          <p className="muted small">{EQ_HELP}</p>
          <ParamList params={params} set={set} />
          <XRange params={params} set={set} />
        </div>
      )}
    </Tabs>
  );
}

function SimXYForm({ params, set }: Stage11Props) {
  return (
    <Tabs tabs={[{ id: 'eq', label: 'Equation' }, { id: 'err', label: 'Random Error' }]}>
      {(tab) =>
        tab === 'eq' ? (
          <div className="form">
            <Field label="Equation">
              <input className="inp wide" value={str(params.equation, 'Y = A*exp(-K*X)')} onChange={(e) => set({ equation: e.target.value })} />
            </Field>
            <p className="muted small">{EQ_HELP}</p>
            <ParamList params={params} set={set} />
            <XRange params={{ points: 11, ...params }} set={set} />
            <Field label="Replicates">
              <NumberInput value={num(params.replicates, 3)} min={1} max={50} onChange={(v) => set({ replicates: Math.max(1, Math.round(v ?? 3)) })} />
            </Field>
          </div>
        ) : (
          <div className="form">
            <Radio checked={str(params.error, 'gaussian') === 'gaussian'} onChange={() => set({ error: 'gaussian' })}>
              Gaussian error with this SD
            </Radio>
            <Radio checked={params.error === 'relative'} onChange={() => set({ error: 'relative' })}>
              Relative error: SD is this percent of Y
            </Radio>
            <Radio checked={params.error === 'none'} onChange={() => set({ error: 'none' })}>
              No random error
            </Radio>
            <Field label={params.error === 'relative' ? 'SD (%)' : 'SD'}>
              <NumberInput value={num(params.sd, 1)} min={0} onChange={(v) => set({ sd: v ?? 1 })} />
            </Field>
            <Seed params={params} set={set} />
          </div>
        )
      }
    </Tabs>
  );
}

function Seed({ params, set }: { params: Params; set: Setter }) {
  return (
    <div className="pred-row">
      <Field label="Random seed">
        <NumberInput value={num(params.seed, 12345)} onChange={(v) => set({ seed: Math.round(v ?? 1) })} />
      </Field>
      <button className="btn small" onClick={() => set({ seed: Math.floor(Math.random() * 1e9) })}>
        New random numbers
      </button>
    </div>
  );
}

function GroupsEditor({ params, set, defaults }: { params: Params; set: Setter; defaults: { title: string; mean: number; sd: number; n: number }[] }) {
  const groups = (params.groups as { title: string; mean: number; sd: number; n: number }[] | undefined) ?? defaults;
  const upd = (i: number, patch: Record<string, unknown>) => set({ groups: groups.map((g, j) => (j === i ? { ...g, ...patch } : g)) });
  return (
    <>
      <table className="mini-table">
        <thead>
          <tr>
            <th>Group</th>
            <th>Mean</th>
            <th>SD</th>
            <th>N</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {groups.map((g, i) => (
            <tr key={i}>
              <td>
                <input className="inp" value={g.title} onChange={(e) => upd(i, { title: e.target.value })} />
              </td>
              <td>
                <NumberInput value={g.mean} onChange={(v) => upd(i, { mean: v ?? 0 })} />
              </td>
              <td>
                <NumberInput value={g.sd} min={0} onChange={(v) => upd(i, { sd: v ?? 0 })} />
              </td>
              <td>
                <NumberInput value={g.n} min={1} onChange={(v) => upd(i, { n: Math.max(1, Math.round(v ?? 1)) })} />
              </td>
              <td>
                <button className="btn small" onClick={() => set({ groups: groups.filter((_, j) => j !== i) })}>
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn small" onClick={() => set({ groups: [...groups, { title: `Group ${groups.length + 1}`, mean: 10, sd: 2, n: 10 }] })}>
        Add a group
      </button>
    </>
  );
}

function SimColumnForm({ params, set }: Stage11Props) {
  return (
    <Tabs tabs={[{ id: 'main', label: 'Simulate Column Data' }]}>
      {() => (
        <div className="form">
          <GroupsEditor params={params} set={set} defaults={[{ title: 'Control', mean: 10, sd: 2, n: 10 }, { title: 'Treated', mean: 13, sd: 2, n: 10 }]} />
          <Field label="Distribution">
            <Select
              value={str(params.distribution, 'gaussian')}
              onChange={(v) => set({ distribution: v })}
              options={[
                ['gaussian', 'Gaussian (normal)'],
                ['lognormal', 'Lognormal'],
              ]}
            />
          </Field>
          <Seed params={params} set={set} />
        </div>
      )}
    </Tabs>
  );
}

/** Monte Carlo: simulate data many times, analyze each simulated data set, and tabulate power and estimates. */
function MonteCarloForm({ params, set }: Stage11Props) {
  const test = str(params.test, 'ttest');
  const xy = test === 'linreg';
  return (
    <Tabs tabs={[{ id: 'sim', label: 'Simulate' }, { id: 'an', label: 'Analyze and Tabulate' }]}>
      {(tab) =>
        tab === 'sim' ? (
          <div className="form">
            {xy ? (
              <>
                <Field label="Equation">
                  <input className="inp wide" value={str(params.equation, 'Y = 0.5*X + 1')} onChange={(e) => set({ equation: e.target.value })} />
                </Field>
                <p className="muted small">{EQ_HELP}</p>
                <ParamList params={params} set={set} />
                <XRange params={{ points: 11, ...params }} set={set} />
                <Field label="Replicates">
                  <NumberInput value={num(params.replicates, 1)} min={1} max={50} onChange={(v) => set({ replicates: Math.max(1, Math.round(v ?? 1)) })} />
                </Field>
                <Field label="Gaussian error, SD">
                  <NumberInput value={num(params.sd, 1)} min={0} onChange={(v) => set({ sd: v ?? 1 })} />
                </Field>
              </>
            ) : (
              <>
                <p className="muted small">Each simulation draws new Gaussian values for every group.</p>
                <GroupsEditor params={params} set={set} defaults={[{ title: 'Control', mean: 10, sd: 2, n: 10 }, { title: 'Treated', mean: 12, sd: 2, n: 10 }]} />
              </>
            )}
            <Seed params={params} set={set} />
          </div>
        ) : (
          <div className="form">
            <Field label="Analyze each simulated data set with">
              <Select
                value={test}
                onChange={(v) => set({ test: v })}
                options={[
                  ['ttest', 'Unpaired t test (two groups)'],
                  ['welch', "Welch's t test (two groups)"],
                  ['mannwhitney', 'Mann-Whitney test (two groups)'],
                  ['anova1', 'One-way ANOVA'],
                  ['kruskal', 'Kruskal-Wallis test'],
                  ['linreg', 'Linear regression (is the slope zero?)'],
                ]}
              />
            </Field>
            <Field label="Number of simulations">
              <NumberInput value={num(params.simulations, 1000)} min={10} max={20000} onChange={(v) => set({ simulations: Math.min(20000, Math.max(10, Math.round(v ?? 1000))) })} />
            </Field>
            <Field label="Count P values below (alpha)">
              <NumberInput value={num(params.alpha, 0.05)} min={0.0001} max={0.5} onChange={(v) => set({ alpha: v ?? 0.05 })} />
            </Field>
            <p className="muted small">The results give the fraction of simulations with P below alpha (the power), with its 95% confidence interval, and the spread of the estimate.</p>
          </div>
        )
      }
    </Tabs>
  );
}

function Sim2x2Form({ params, set }: Stage11Props) {
  return (
    <Tabs tabs={[{ id: 'main', label: 'Simulate 2x2 Table' }]}>
      {() => (
        <div className="form">
          <Field label="Group 1: number of subjects">
            <NumberInput value={num(params.n1, 50)} min={1} onChange={(v) => set({ n1: Math.max(1, Math.round(v ?? 50)) })} />
          </Field>
          <Field label="Group 1: chance of the outcome (0 to 1)">
            <NumberInput value={num(params.p1, 0.3)} min={0} max={1} onChange={(v) => set({ p1: Math.min(1, Math.max(0, v ?? 0.3)) })} />
          </Field>
          <Field label="Group 2: number of subjects">
            <NumberInput value={num(params.n2, 50)} min={1} onChange={(v) => set({ n2: Math.max(1, Math.round(v ?? 50)) })} />
          </Field>
          <Field label="Group 2: chance of the outcome (0 to 1)">
            <NumberInput value={num(params.p2, 0.5)} min={0} max={1} onChange={(v) => set({ p2: Math.min(1, Math.max(0, v ?? 0.5)) })} />
          </Field>
          <Seed params={params} set={set} />
        </div>
      )}
    </Tabs>
  );
}

/** Simple nonlinear regression on a multiple variables table: pick X, Y, an optional grouping variable and the model. */
function MvNonlinForm({ params, set, names }: Stage11Props) {
  const x = str(params.x, names[0]);
  const y = str(params.y, names[1] ?? names[0]);
  const groups = [...new Set(CURVE_MODELS.map((m) => m.group))];
  return (
    <div className="form">
      <VarPick label="X variable" value={x} names={names} onChange={(v) => set({ x: v })} />
      <VarPick label="Y variable" value={y} names={names} onChange={(v) => set({ y: v })} />
      <Field label="Separate curve for each value of">
        <Select value={str(params.group, 'none')} onChange={(v) => set({ group: v === 'none' ? undefined : v })} options={[['none', '(one curve for all rows)'], ...names.filter((n) => n !== x && n !== y).map((n): [string, string] => [n, n])]} />
      </Field>
      <Field label="Model">
        <select className="inp mv-model" value={str(params.model, 'logAgonist4')} onChange={(e) => set({ model: e.target.value })}>
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {CURVE_MODELS.filter((m) => m.group === g).map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <Field label="Confidence level">
        <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
      </Field>
    </div>
  );
}

/** Kaplan-Meier survival on a multiple variables table: time, event and an optional grouping variable. */
function MvSurvivalForm({ params, set, names, levels }: Stage11Props) {
  const time = str(params.time, names[0]);
  const event = str(params.event, names[1] ?? names[0]);
  const lev = levels[event] ?? ['0', '1'];
  return (
    <div className="form">
      <VarPick label="Time variable" value={time} names={names} onChange={(v) => set({ time: v })} />
      <VarPick label="Event (or censored) variable" value={event} names={names} onChange={(v) => set({ event: v, eventCode: undefined })} />
      <Field label="Value that means an event (death)">
        <Select value={str(params.eventCode, lev.includes('1') ? '1' : lev[lev.length - 1])} onChange={(v) => set({ eventCode: v })} options={lev.map((l) => [l, l])} />
      </Field>
      <Field label="Compare groups defined by">
        <Select value={str(params.group, 'none')} onChange={(v) => set({ group: v === 'none' ? undefined : v })} options={[['none', '(one curve for all subjects)'], ...names.filter((n) => n !== time && n !== event).map((n): [string, string] => [n, n])]} />
      </Field>
      <Field label="Confidence level">
        <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
      </Field>
    </div>
  );
}

export const STAGE11_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  cox: CoxForm,
  mvNonlin: MvNonlinForm,
  mvSurvival: MvSurvivalForm,
  mlogistic: MLogisticForm,
  multifactor: MultifactorForm,
  kmeans: KMeansForm,
  hclust: HClustForm,
  extract: ExtractForm,
  selectTransform: SelectTransformForm,
  obsexp: ObsExpForm,
  function: FunctionForm,
  simXY: SimXYForm,
  simColumn: SimColumnForm,
  sim2x2: Sim2x2Form,
  montecarlo: MonteCarloForm,
  ...STAGE16_FORMS,
};

const POSITIVE_WORDS = ['1', 'yes', 'y', 'true', 'pass', 'passed', 'success', 'positive', 'event', 'case', 'died', 'dead'];

/** The outcome value that counts as 1 when none is chosen; the same rule as the engine's default_positive. */
function defaultPositive(lev: string[]): string {
  for (const w of POSITIVE_WORDS) {
    const hit = lev.find((l) => l.trim().toLowerCase() === w);
    if (hit) return hit;
  }
  return [...lev].sort()[lev.length - 1];
}
