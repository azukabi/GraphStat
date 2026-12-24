// Parameter forms for the 0.29 analyses.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { Predictors, VarPick, type Stage11Props } from './Stage11Forms';
import { Select } from './Stage24Forms';
import { RoleColumns } from './Stage25Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function RatesForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One row for each group, stratum or period: how many cases, and the person-time or population they came from.
        Fill in the stratum and standard population columns only if the groups differ in make-up.
      </p>
      <RoleColumns type="rates" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Report rates per">
        <Select
          className="rt-per"
          value={String(num(params.per, 1000))}
          onChange={(v) => set({ per: Number(v) })}
          options={[
            ['1', '1 (a plain rate)'],
            ['100', '100'],
            ['1000', '1,000'],
            ['10000', '10,000'],
            ['100000', '100,000'],
          ]}
        />
      </Field>
      <Field label="Compare the others with">
        <input className="inp sm rt-ref" value={str(params.reference, '')} placeholder="the first group" onChange={(e) => set({ reference: e.target.value || undefined })} />
      </Field>
    </>
  );
}

function CircularForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        For readings that run round a circle: compass bearings, times of day, days of the year, phases. Near the
        wrap-around the ordinary mean is wrong, so everything here is worked out on the circle itself.
      </p>
      <RoleColumns type="circular" {...p} />
      <div className="side-head">Settings</div>
      <Field label="The readings are">
        <Select
          className="cc-unit"
          value={str(params.unit, 'degrees')}
          onChange={(v) => set({ unit: v })}
          options={[
            ['degrees', 'Degrees (0 to 360)'],
            ['radians', 'Radians (0 to 2π)'],
            ['hours', 'Hours of the day (0 to 24)'],
            ['days', 'Days of the year (1 to 365)'],
            ['months', 'Months (1 to 12)'],
          ]}
        />
      </Field>
      <Field label="Expected direction (leave blank for none)">
        <NumberInput
          className="cc-expected"
          value={num(params.expected, NaN)}
          onChange={(v) => set({ expected: v === null || !Number.isFinite(v) ? undefined : v })}
        />
      </Field>
      <Field label="Petals in the rose diagram">
        <NumberInput className="cc-bins" value={num(params.bins, 16)} onChange={(v) => set({ bins: Math.max(4, Math.min(72, Math.round(v ?? 16))) })} min={4} max={72} step={1} />
      </Field>
    </>
  );
}

function GrowthForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One row for each reading: when it was taken, what it was, and which culture it came from. The whole curve is
        fitted, so the lag, the fastest rate and the ceiling all come from the same fit.
      </p>
      <RoleColumns type="growth" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Curve">
        <Select
          className="gw-model"
          value={str(params.model, 'auto')}
          onChange={(v) => set({ model: v })}
          options={[
            ['auto', 'Pick the one that fits best'],
            ['logistic', 'Logistic (symmetrical)'],
            ['gompertz', 'Gompertz (slows down late)'],
            ['richards', 'Richards (shape of its own)'],
          ]}
        />
      </Field>
      <Field label="Time is measured in">
        <input className="inp sm gw-unit" value={str(params.timeUnit, '')} placeholder="h, min, days…" onChange={(e) => set({ timeUnit: e.target.value })} />
      </Field>
      <label className="check-row">
        <input type="checkbox" className="gw-logged" checked={!!params.logged} onChange={(e) => set({ logged: e.target.checked })} /> The readings are already logged
      </label>
    </>
  );
}

function DiagnosticForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One row for each patient: what the test said, and what they really had. A test can look excellent here
        and still mislead in a clinic where the disease is rare, so set the prevalence you care about.
      </p>
      <RoleColumns type="diagnostic" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Prevalence to report at (%)">
        <NumberInput
          className="dx-prev"
          value={num(params.prevalence, NaN)}
          onChange={(v) => set({ prevalence: v === null || !Number.isFinite(v) ? undefined : Math.max(0.01, Math.min(99.99, v)) })}
          min={0.01}
          max={99.99}
          step={1}
        />
      </Field>
      <p className="muted">Leave it blank to use the prevalence of this sample.</p>
      <Field label="Precision wanted in a future study (±%)">
        <NumberInput className="dx-precision" value={num(params.precision, 5)} onChange={(v) => set({ precision: Math.max(0.5, Math.min(25, v ?? 5)) })} min={0.5} max={25} step={0.5} />
      </Field>
      <Field label="Confidence level">
        <Select
          className="dx-level"
          value={String(num(params.ciLevel, 0.95))}
          onChange={(v) => set({ ciLevel: Number(v) })}
          options={[
            ['0.9', '90%'],
            ['0.95', '95%'],
            ['0.99', '99%'],
          ]}
        />
      </Field>
    </>
  );
}

function BioeqForm(p: Stage11Props) {
  const { params, set } = p;
  const design = str(params.design, 'crossover');
  return (
    <>
      <p className="muted">
        One row for each measurement: the subject, which period it was, which formulation they took, and
        the measurement itself (AUC or Cmax). The work is done on the logarithm, so the answer is a ratio.
      </p>
      <RoleColumns type="bioeq" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Design">
        <Select
          className="be-design"
          value={design}
          onChange={(v) => set({ design: v })}
          options={[
            ['crossover', 'Crossover: every subject takes both, in one order or the other'],
            ['parallel', 'Parallel: two groups, one formulation each'],
          ]}
        />
      </Field>
      <Field label="Which formulation is the test one">
        <input
          className="inp be-test"
          value={str(params.test, '')}
          placeholder="Left blank: the one whose name says Test"
          onChange={(e) => set({ test: e.target.value })}
        />
      </Field>
      <Field label="Accepted limits (%)">
        <span className="row-gap">
          <NumberInput className="be-lower" value={num(params.lower, 80)} onChange={(v) => set({ lower: v ?? 80 })} />
          <NumberInput className="be-upper" value={num(params.upper, 125)} onChange={(v) => set({ upper: v ?? 125 })} />
        </span>
      </Field>
      <Field label="One-sided alpha (0.05 gives a 90% interval)">
        <NumberInput className="be-alpha" value={num(params.alpha, 0.05)} onChange={(v) => set({ alpha: v ?? 0.05 })} />
      </Field>
      <Field label="Power to plan the next study for">
        <NumberInput className="be-power" value={num(params.power, 0.8)} onChange={(v) => set({ power: v ?? 0.8 })} />
      </Field>
      <p className="muted small">
        The limits of 80% to 125% are the usual ones, and they are not symmetrical by accident: they are
        symmetrical on the log scale, where the work is done.
      </p>
    </>
  );
}

function ValidationForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One row for each measurement of a sample whose content you know: the nominal amount, which run or day
        it was measured in, and what the method gave. Repeats at a level, in more than one run, let
        repeatability and intermediate precision be told apart.
      </p>
      <RoleColumns type="validation" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Confidence level for the slope and intercept">
        <NumberInput className="mv-conf" value={num(params.confidence, 0.95)} onChange={(v) => set({ confidence: v ?? 0.95 })} />
      </Field>
    </>
  );
}

function GageForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One row for each measurement: which part it was, who or what measured it, and the reading. Each part
        has to be measured at least twice by each operator, or the measuring error cannot be separated.
      </p>
      <RoleColumns type="gagerr" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Keep the part-by-operator interaction when its P value is below">
        <NumberInput className="gr-inter" value={num(params.interactionAlpha, 0.25)} onChange={(v) => set({ interactionAlpha: v ?? 0.25 })} />
      </Field>
      <p className="muted small">Above that level the interaction is folded into the measuring error, which is the usual practice.</p>
    </>
  );
}

function PenalizedForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[0] ?? '');
  return (
    <div className="form penalized-form">
      <p className="muted">
        Every predictor is put on the same footing, then a penalty pulls the coefficients towards zero. The lasso
        pushes the ones that earn nothing all the way to zero, so what is left is the shortlist.
      </p>
      <VarPick label="Column to predict" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <Field label="Penalty">
        <Select
          className="pen-alpha"
          value={str(params.alpha, '1')}
          onChange={(v) => set({ alpha: Number(v) })}
          options={[
            ['1', 'Lasso: drop the predictors that earn nothing'],
            ['0.5', 'Elastic net: halfway, good when predictors move together'],
            ['0.25', 'Elastic net, mostly ridge'],
            ['0', 'Ridge: shrink them all, drop none'],
          ]}
        />
      </Field>
      <Field label="Strength chosen by">
        <Select
          className="pen-choose"
          value={str(params.choose, 'oneSe')}
          onChange={(v) => set({ choose: v })}
          options={[
            ['oneSe', 'The simplest fit within one standard error (fewer predictors)'],
            ['min', 'The smallest cross-validated error (best fit)'],
          ]}
        />
      </Field>
      <Field label="Folds">
        <NumberInput className="pen-folds" value={num(params.folds, 10)} onChange={(v) => set({ folds: Math.max(3, Math.round(v ?? 10)) })} min={3} max={20} step={1} />
      </Field>
      <Predictors {...p} exclude={[out]} />
    </div>
  );
}

function ModelCheckForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[0] ?? '');
  const model = str(params.model, 'auto');
  return (
    <div className="form modelcheck-form">
      <p className="muted">
        The rows are split into folds. Each fold in turn is held back, the model is fitted on the rest and
        asked about the rows it has not seen, so the scores are the ones to expect on new data. Rows whose
        answer is blank are filled in by a model fitted on all the rest.
      </p>
      <VarPick label="Column to predict" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <Field label="Model">
        <Select
          className="mc-model"
          value={model}
          onChange={(v) => set({ model: v })}
          options={[
            ['auto', 'Pick for me: regression for a measurement, logistic for a yes or no'],
            ['linear', 'Linear regression (a measurement)'],
            ['logistic', 'Logistic regression (a yes or no)'],
            ['tree', 'One decision tree'],
            ['forest', 'A forest of trees'],
          ]}
        />
      </Field>
      <Field label="Folds">
        <NumberInput className="mc-folds" value={num(params.folds, 5)} onChange={(v) => set({ folds: Math.max(2, Math.round(v ?? 5)) })} min={2} max={20} step={1} />
      </Field>
      <Field label="Times to repeat the whole thing">
        <NumberInput className="mc-repeats" value={num(params.repeats, 1)} onChange={(v) => set({ repeats: Math.max(1, Math.round(v ?? 1)) })} min={1} max={20} step={1} />
      </Field>
      <Field label="Chance above which it says yes">
        <NumberInput className="mc-cutoff" value={num(params.cutoff, 0.5)} onChange={(v) => set({ cutoff: v ?? 0.5 })} min={0.01} max={0.99} step={0.05} />
      </Field>
      <Predictors {...p} exclude={[out]} />
    </div>
  );
}

/** Which column holds the readings, by its place in the table. */
function SeriesColumn({ params, set, names }: Stage11Props) {
  if (names.length < 2) return null;
  return (
    <Field label="Column of readings">
      <Select
        className="ts-column"
        value={String(num(params.column, 0))}
        onChange={(v) => set({ column: Number(v) })}
        options={names.map((n, i) => [String(i), n] as [string, string])}
      />
    </Field>
  );
}

function AcfForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        The readings are taken in the order of the rows. Each lag asks how much a reading still looks like the
        one that many steps earlier.
      </p>
      <SeriesColumn {...p} />
      <Field label="Lags to look at (0 chooses for you)">
        <NumberInput className="ts-lags" value={num(params.lags, 0)} onChange={(v) => set({ lags: v ?? 0 })} />
      </Field>
    </>
  );
}

function DecomposeForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        The season is how many readings it takes to come round again: 12 for monthly readings over a year, 7
        for daily readings over a week, 24 for hourly readings over a day.
      </p>
      <SeriesColumn {...p} />
      <Field label="Season length (readings)">
        <NumberInput className="ts-period" value={num(params.period, 12)} onChange={(v) => set({ period: v ?? 12 })} />
      </Field>
      <Field label="How the parts go together">
        <Select
          className="ts-kind"
          value={str(params.kind, 'additive')}
          onChange={(v) => set({ kind: v })}
          options={[
            ['additive', 'Added: the season moves the reading by so much'],
            ['multiplicative', 'Multiplied: the season moves it by so many per cent'],
          ]}
        />
      </Field>
    </>
  );
}

function ChangePointForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        Each split has to beat what the best of many splits would manage by chance, so a quiet series is left
        in one piece.
      </p>
      <SeriesColumn {...p} />
      <Field label="Level a split has to beat">
        <NumberInput className="ts-alpha" value={num(params.alpha, 0.05)} onChange={(v) => set({ alpha: v ?? 0.05 })} />
      </Field>
      <Field label="Shortest stretch to allow (readings)">
        <NumberInput className="ts-min" value={num(params.minSegment, 3)} onChange={(v) => set({ minSegment: Math.max(2, Math.round(v ?? 3)) })} />
      </Field>
    </>
  );
}

function ForecastForm(p: Stage11Props) {
  const { params, set } = p;
  const seasonal = params.seasonal === true;
  return (
    <>
      <p className="muted">
        The forecast carries the level and the slope forward, and the season too if you ask for one. The
        interval widens the further ahead it goes.
      </p>
      <SeriesColumn {...p} />
      <Field label="Steps ahead">
        <NumberInput className="ts-horizon" value={num(params.horizon, 6)} onChange={(v) => set({ horizon: Math.max(1, Math.round(v ?? 6)) })} />
      </Field>
      <label className="check-row">
        <input type="checkbox" className="ts-seasonal" checked={seasonal} onChange={(e) => set({ seasonal: e.target.checked })} /> The series has a season
      </label>
      {seasonal && (
        <Field label="Season length (readings)">
          <NumberInput className="ts-fperiod" value={num(params.period, 12)} onChange={(v) => set({ period: v ?? 12 })} />
        </Field>
      )}
      <Field label="Confidence of the interval">
        <NumberInput className="ts-level" value={num(params.level, 0.95)} onChange={(v) => set({ level: v ?? 0.95 })} />
      </Field>
    </>
  );
}

function NetMetaForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One row for each comparison a study made: the two treatments, the effect of the second against the first, and
        the standard error of that effect. A study that compared three treatments is entered as its separate pairs.
      </p>
      <RoleColumns type="netmeta" {...p} />
      <div className="side-head">Settings</div>
      <Field label="Compare everything with">
        <input className="inp sm nm-ref" value={str(params.reference, '')} placeholder="the first treatment seen" onChange={(e) => set({ reference: e.target.value || undefined })} />
      </Field>
      <Field label="What the numbers are">
        <Select
          className="nm-measure"
          value={str(params.measure, 'difference')}
          onChange={(v) => set({ measure: v })}
          options={[
            ['difference', 'Differences (they can be added up as they are)'],
            ['ratio', 'Logs of ratios (shown back as ratios)'],
          ]}
        />
      </Field>
      <Field label="Model">
        <Select
          className="nm-model"
          value={str(params.model, 'random')}
          onChange={(v) => set({ model: v })}
          options={[
            ['random', 'Random effects (studies may differ)'],
            ['fixed', 'Fixed effect (one true value)'],
          ]}
        />
      </Field>
      <Field label="A good result is">
        <Select
          className="nm-dir"
          value={params.smallerBetter === false ? 'larger' : 'smaller'}
          onChange={(v) => set({ smallerBetter: v === 'smaller' })}
          options={[
            ['smaller', 'A smaller number'],
            ['larger', 'A larger number'],
          ]}
        />
      </Field>
      <Field label="Confidence of the intervals">
        <NumberInput className="nm-level" value={num(params.ciLevel, 0.95)} onChange={(v) => set({ ciLevel: v ?? 0.95 })} />
      </Field>
    </>
  );
}

function IrtForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        One column for each question and one row for each person, marked 1 for a right answer and 0 for a wrong one.
        Questions everyone got right, or everyone got wrong, are left out: they say nothing about who is stronger.
      </p>
      <Field label="Model">
        <Select
          className="irt-model"
          value={str(params.model, 'rasch')}
          onChange={(v) => set({ model: v })}
          options={[
            ['rasch', 'Rasch: every question separates people equally well'],
            ['twopl', 'Two parameter: each question has its own power to separate'],
          ]}
        />
      </Field>
      <p className="muted">Whichever you pick, the other model is fitted too and the two are compared.</p>
    </>
  );
}

function WeightedForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        Pick the column to average and the column that holds each row's weight. What the weights mean changes the
        error bars, so say which kind they are.
      </p>
      <RoleColumns type="weighted" {...p} />
      <div className="side-head">Settings</div>
      <Field label="The weights are">
        <Select
          className="wt-kind"
          value={str(params.weights, 'sampling')}
          onChange={(v) => set({ weights: v })}
          options={[
            ['sampling', 'Sampling weights: the row stands for that many people'],
            ['frequency', 'Frequency weights: the row is that many identical observations'],
          ]}
        />
      </Field>
      <Field label="Confidence of the intervals">
        <NumberInput className="wt-level" value={num(params.ciLevel, 0.95)} onChange={(v) => set({ ciLevel: v ?? 0.95 })} />
      </Field>
    </>
  );
}

function PSplineForm(p: Stage11Props) {
  const { params, set } = p;
  return (
    <>
      <p className="muted">
        A smooth curve with no equation behind it. Use it when the points clearly bend and no named model fits;
        there is nothing to quote as a parameter, so read the shape, the peak and the halfway point off the curve.
      </p>
      <Field label="Smoothing">
        <Select
          className="ps-smooth"
          value={params.smooth === undefined || params.smooth === 'auto' ? 'auto' : 'hand'}
          onChange={(v) => set({ smooth: v === 'auto' ? undefined : 1 })}
          options={[
            ['auto', 'Chosen by cross-validation'],
            ['hand', 'Set by hand'],
          ]}
        />
      </Field>
      {params.smooth !== undefined && params.smooth !== 'auto' ? (
        <Field label="How much to smooth (higher is straighter)">
          <NumberInput className="ps-lambda" value={num(params.smooth, 1)} onChange={(v) => set({ smooth: v ?? 1 })} />
        </Field>
      ) : null}
      <Field label="Pieces to allow (knots)">
        <NumberInput className="ps-knots" value={num(params.knots, 10)} onChange={(v) => set({ knots: v ?? 10 })} />
      </Field>
      <Field label="Fit against the log of X">
        <input type="checkbox" className="ps-logx" checked={params.logX === true} onChange={(e) => set({ logX: e.target.checked })} />
      </Field>
      <Field label="Confidence of the band">
        <NumberInput className="ps-level" value={num(params.ciLevel, 0.95)} onChange={(v) => set({ ciLevel: v ?? 0.95 })} />
      </Field>
    </>
  );
}

export const STAGE29_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  rates: RatesForm,
  netmeta: NetMetaForm,
  irt: IrtForm,
  weighted: WeightedForm,
  pspline: PSplineForm,
  circular: CircularForm,
  growth: GrowthForm,
  diagnostic: DiagnosticForm,
  bioeq: BioeqForm,
  validation: ValidationForm,
  gagerr: GageForm,
  penalized: PenalizedForm,
  modelcheck: ModelCheckForm,
  acf: AcfForm,
  decompose: DecomposeForm,
  changepoint: ChangePointForm,
  forecast: ForecastForm,
};
