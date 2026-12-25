// Parameter forms for the 0.35 analyses.
import { useEffect, type ReactNode } from 'react';
import { Field } from '../Modal';
import type { AnalysisType } from '../../model/types';
import type { Stage11Props } from './Stage11Forms';
import { RoleColumns } from './Stage25Forms';

const FACTOR_COUNT = [1, 2, 3, 4];

function rec(v: unknown): Record<string, number> {
  return v && typeof v === 'object' ? (v as Record<string, number>) : {};
}
function names(v: unknown): Record<string, string> {
  return v && typeof v === 'object' ? (v as Record<string, string>) : {};
}
function list(v: unknown): string[] {
  return Array.isArray(v) ? (v as string[]).map(String) : [];
}

function SemForm({ params, set, names: cols }: Stage11Props) {
  const assign = rec(params.itemFactor);
  // Nothing assigned yet: split the measures into two or three even groups, in the order they sit in the table.
  useEffect(() => {
    if (Object.keys(assign).length || cols.length < 4) return;
    const k = cols.length % 3 === 0 && cols.length >= 6 ? 3 : 2;
    const per = Math.ceil(cols.length / k);
    const next: Record<string, number> = {};
    cols.forEach((c, i) => {
      next[c] = Math.min(k, Math.floor(i / per) + 1);
    });
    set({ itemFactor: next, paths: k === 3 ? ['1>2', '2>3'] : ['1>2'] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const labels = names(params.factorNames);
  const paths = list(params.paths);
  const used = [...new Set(Object.values(assign).filter((f) => Number(f) >= 1).map(Number))].sort();
  const count = Math.max(used.length ? Math.max(...used) : 2, 2);
  const factors = Array.from({ length: count }, (_, i) => i + 1);
  const labelOf = (f: number) => labels[String(f)] || `Factor ${f}`;

  const setFactorCount = (n: number) => {
    const next = { ...assign };
    for (const k of Object.keys(next)) if (Number(next[k]) > n) delete next[k];
    set({ itemFactor: next, paths: paths.filter((p) => p.split('>').every((x) => Number(x) <= n)) });
  };
  const assignTo = (col: string, f: number) => {
    const next = { ...assign };
    if (f < 1) delete next[col];
    else next[col] = f;
    set({ itemFactor: next });
  };
  const togglePath = (a: number, b: number) => {
    const key = `${a}>${b}`;
    const other = `${b}>${a}`;
    const next = paths.includes(key) ? paths.filter((p) => p !== key) : [...paths.filter((p) => p !== other), key];
    set({ paths: next });
  };

  return (
    <div className="form sem-form">
      <p className="muted">
        Say which measures belong to which factor. Three measures for a factor is the comfortable minimum, two will do at a
        pinch, and one tells you nothing the column does not already say. Then draw the arrows you want tested between the
        factors; factors with no arrow between them are simply allowed to correlate.
      </p>
      <Field label="How many factors">
        <select className="inp sem-count" value={String(count)} onChange={(e) => setFactorCount(Number(e.target.value))}>
          {FACTOR_COUNT.filter((n) => n >= 2).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Name the factors">
        <div className="sem-names">
          {factors.map((f) => (
            <input
              key={f}
              className="inp sem-name"
              data-factor={f}
              placeholder={`Factor ${f}`}
              value={labels[String(f)] ?? ''}
              onChange={(e) => set({ factorNames: { ...labels, [String(f)]: e.target.value } })}
            />
          ))}
        </div>
      </Field>
      <Field label="Which factor each measure belongs to">
        <div className="sem-items">
          {cols.map((c) => (
            <label key={c} className="sem-item">
              <span className="sem-item-name">{c}</span>
              <select className="inp sem-pick" data-col={c} value={String(assign[c] ?? 0)} onChange={(e) => assignTo(c, Number(e.target.value))}>
                <option value="0">leave it out</option>
                {factors.map((f) => (
                  <option key={f} value={f}>
                    {labelOf(f)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </Field>
      <Field label="Arrows between the factors">
        <div className="sem-paths">
          {factors.flatMap((a) =>
            factors
              .filter((b) => b !== a)
              .map((b) => (
                <label key={`${a}>${b}`} className="chk">
                  <input
                    type="checkbox"
                    className="sem-path"
                    data-path={`${a}>${b}`}
                    checked={paths.includes(`${a}>${b}`)}
                    onChange={() => togglePath(a, b)}
                  />{' '}
                  {labelOf(a)} → {labelOf(b)}
                </label>
              )),
          )}
        </div>
      </Field>
    </div>
  );
}

function FlexSurvForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form flexsurv-form">
      <p className="muted">
        The curve is fitted on the log cumulative hazard scale, where survival data lie nearest to a straight line, and the
        knots let it bend. More knots always fit better, so the program chooses as many as AIC says are earned.
      </p>
      <RoleColumns type="flexsurv" {...p} />
      <Field label="Interior knots">
        <select className="inp fs-knots" value={String(params.knots ?? 'auto')} onChange={(e) => set({ knots: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })}>
          <option value="auto">Let AIC choose (0 to 3)</option>
          <option value="0">None: a Weibull curve</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
        </select>
      </Field>
    </div>
  );
}

function FrailtyForm(p: Stage11Props) {
  return (
    <div className="form frailty-form">
      <p className="muted">
        Each cluster gets its own multiplier on the hazard, drawn from a gamma with a mean of 1. Three clusters is the bare
        minimum and ten or more is where the spread between them can be pinned down.
      </p>
      <RoleColumns type="frailty" {...p} />
    </div>
  );
}

function IvForm(p: Stage11Props) {
  return (
    <div className="form iv-form">
      <p className="muted">
        An instrument must do two things: move the treatment, and have no other way of touching the outcome. The first can be
        tested and is shown as the first-stage F. The second cannot be tested at all \u2014 it is an argument you have to make.
      </p>
      <RoleColumns type="iv" {...p} />
    </div>
  );
}

function RddForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form rdd-form">
      <p className="muted">
        Give the number the rule looked at \u2014 a score, an age, a date as a number \u2014 and where the cutoff sat. Everyone on one
        side was treated; the jump at the cutoff is the effect for the people right at it.
      </p>
      <RoleColumns type="rdd" {...p} />
      <Field label="The cutoff">
        <input className="inp rd-cutoff" value={String(params.cutoff ?? 0)} onChange={(e) => set({ cutoff: Number(e.target.value) })} />
      </Field>
      <Field label="Bandwidth: how far either side to look" hint="Leave at 0 and the program picks one, then shows the answer at half and twice that.">
        <input className="inp rd-bandwidth" value={String(params.bandwidth ?? 0)} onChange={(e) => set({ bandwidth: Number(e.target.value) })} />
      </Field>
    </div>
  );
}

function CrtForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <div className="form crt-form">
      <p className="muted">
        One row per subject, with the cluster it belongs to and the arm that cluster was assigned to. Every subject in a
        cluster must share the arm; if they do not, it was not a cluster-randomised trial and the tables will say so.
      </p>
      <RoleColumns type="crt" {...p} />
      <Field label="Difference the next trial should detect" hint="Leave at 0 to plan around the difference this trial saw.">
        <input className="inp crt-delta" value={String(params.delta ?? 0)} onChange={(e) => set({ delta: Number(e.target.value) })} />
      </Field>
      <Field label="Power for that plan">
        <select className="inp crt-power" value={String(params.power ?? 0.8)} onChange={(e) => set({ power: Number(e.target.value) })}>
          <option value="0.8">80%</option>
          <option value="0.9">90%</option>
          <option value="0.95">95%</option>
        </select>
      </Field>
      <Field label="Permutations">
        <select className="inp crt-reps" value={String(params.reps ?? 1999)} onChange={(e) => set({ reps: Number(e.target.value) })}>
          <option value="499">499 (quick)</option>
          <option value="1999">1999 (the usual choice)</option>
          <option value="4999">4999</option>
        </select>
      </Field>
    </div>
  );
}

function DtaForm(p: Stage11Props) {
  return (
    <div className="form dta-form">
      <p className="muted">
        One row per study, with its four counts: true positives, false positives, false negatives and true negatives. Counts,
        not percentages. A study with an empty cell gets a half added to all four, which is what keeps its logits finite.
      </p>
      <RoleColumns type="dta" {...p} />
    </div>
  );
}

function CompositionForm({ params, set, names: cols }: Stage11Props) {
  return (
    <div className="form composition-form">
      <p className="muted">
        One row per sample, one column per part. Percentages, counts or weights all work: only the ratios matter. Every text
        column is taken as a label, and the first or the one named below as the group.
      </p>
      <Field label="Group the samples by">
        <select className="inp comp-group" value={String(params.group ?? '')} onChange={(e) => set({ group: e.target.value })}>
          <option value="">(the first text column)</option>
          {cols.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Permutations">
        <select className="inp comp-reps" value={String(params.reps ?? 999)} onChange={(e) => set({ reps: Number(e.target.value) })}>
          <option value="299">299 (quick)</option>
          <option value="999">999 (the usual choice)</option>
          <option value="4999">4999</option>
        </select>
      </Field>
      <Field label="Replace a zero with this share of the smallest part seen">
        <select className="inp comp-zero" value={String(params.zeroFraction ?? 0.65)} onChange={(e) => set({ zeroFraction: Number(e.target.value) })}>
          <option value="0.5">Half</option>
          <option value="0.65">65% (the usual choice)</option>
          <option value="0.8">80%</option>
        </select>
      </Field>
    </div>
  );
}

function PredictForm({ params, set, names: cols, levels }: Stage11Props) {
  const outcome = String(params.outcome ?? cols[0] ?? '');
  const rest = cols.filter((c) => c !== outcome);
  const chosen = (params.predictors as string[] | undefined) ?? rest;
  const family = String(params.family ?? 'linear');
  const at = (params.at as Record<string, string> | undefined) ?? {};
  const setAt = (key: string, v: string) => set({ at: { ...at, [key]: v } });
  const outLevels = levels[outcome] ?? [];
  return (
    <div className="form predict-form">
      <Field label="What you want to predict">
        <select className="inp pc-outcome" value={outcome} onChange={(e) => set({ outcome: e.target.value, predictors: undefined, at: {} })}>
          {cols.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </Field>
      <Field label="What kind of outcome it is">
        <select className="inp pc-family" value={family} onChange={(e) => set({ family: e.target.value })}>
          <option value="linear">A measured number</option>
          <option value="logistic">A yes/no answer</option>
          <option value="poisson">A count of events</option>
        </select>
      </Field>
      {family === 'logistic' && outLevels.length ? (
        <Field label="Which answer counts as the event">
          <select className="inp pc-event" value={String(params.event ?? outLevels[outLevels.length - 1])} onChange={(e) => set({ event: e.target.value })}>
            {outLevels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <p className="muted">Tick the columns to predict from, then type the values you want the prediction for. Anything left blank is held at its average in the data.</p>
      <div className="pc-list">
        {rest.map((c) => {
          const on = chosen.includes(c);
          const key = `col${cols.indexOf(c)}`;
          const lv = levels[c] ?? [];
          return (
            <div key={c} className="pc-row">
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => set({ predictors: e.target.checked ? [...chosen, c] : chosen.filter((x) => x !== c) })}
                />{' '}
                {c}
              </label>
              {on ? (
                lv.length ? (
                  <select className="inp pc-at" value={at[key] ?? ''} onChange={(e) => setAt(key, e.target.value)}>
                    <option value="">(the first group)</option>
                    {lv.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input className="inp pc-at" value={at[key] ?? ''} placeholder="average" onChange={(e) => setAt(key, e.target.value)} />
                )
              ) : null}
            </div>
          );
        })}
      </div>
      <Field label="How sure the interval should be">
        <select className="inp pc-conf" value={String(params.conf ?? 95)} onChange={(e) => set({ conf: Number(e.target.value) })}>
          <option value="80">80%</option>
          <option value="90">90%</option>
          <option value="95">95%</option>
          <option value="99">99%</option>
        </select>
      </Field>
    </div>
  );
}

export const STAGE35_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  sem: SemForm,
  flexsurv: FlexSurvForm,
  frailty: FrailtyForm,
  iv: IvForm,
  rdd: RddForm,
  crt: CrtForm,
  dta: DtaForm,
  composition: CompositionForm,
  predictcalc: PredictForm,
};
