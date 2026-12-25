import { useState, type ReactNode } from 'react';
import { ShowMeHow } from './ShowMeHow';
import { Field, Modal, NumberInput, Tabs } from '../Modal';
import { closeDialog, edit, useStore } from '../../model/store';
import { analysisDef, analysisName } from '../../model/analyses';
import type { AnalysisType, Id } from '../../model/types';
import { addAnalysis, addBatchAnalysis, uniqueName } from '../../actions';
import { CURVE_MODELS } from '../../model/curveModels';
import { Sel } from './controls';
import { trimRowCount } from '../../model/table';
import { STAGE10_FORMS } from './Stage10Forms';
import { STAGE11_FORMS } from './Stage11Forms';
import { STAGE17_FORMS } from './Stage17Forms';
import { STAGE18_FORMS } from './Stage18Forms';
import { STAGE19_FORMS } from './Stage19Forms';
import { STAGE20_FORMS } from './Stage20Forms';
import { STAGE21_FORMS } from './Stage21Forms';
import { STAGE22_FORMS } from './Stage22Forms';
import { STAGE23_FORMS } from './Stage23Forms';
import { STAGE24_FORMS } from './Stage24Forms';
import { STAGE26_FORMS } from './Stage26Forms';
import { STAGE27_FORMS } from './Stage27Forms';
import { STAGE28_FORMS } from './Stage28Forms';
import { STAGE29_FORMS } from './Stage29Forms';
import { STAGE32_FORMS } from './Stage32Forms';
import { STAGE33_FORMS } from './Stage33Forms';
import { STAGE35_FORMS } from './Stage35Forms';
import { STAGE25_FORMS } from './Stage25Forms';

type Params = Record<string, unknown>;
type Setter = (patch: Params) => void;

function Radio({ checked, onChange, children, disabled }: { checked: boolean; onChange: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className={`check-row ${disabled ? 'disabled' : ''}`}>
      <input type="radio" checked={checked} onChange={onChange} disabled={disabled} /> {children}
    </label>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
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

const CI_OPTIONS: [string, string][] = [
  ['0.9', '90%'],
  ['0.95', '95%'],
  ['0.99', '99%'],
];
const TAILS: [string, string][] = [
  ['2', 'Two-tailed (recommended)'],
  ['1', 'One-tailed'],
];
const ALPHA: [string, string][] = [
  ['0.1', '0.10'],
  ['0.05', '0.05 (recommended)'],
  ['0.01', '0.01'],
  ['0.001', '0.001'],
];

export function ParamsDialog({ analysisId, draft }: { analysisId?: Id; draft?: { type: string; tableId: Id; dataSetIds: Id[]; also?: Id[]; params?: Record<string, unknown> } }) {
  const project = useStore((s) => s.project);
  const existing = analysisId ? project.analyses[analysisId] : null;
  const type = (existing?.type ?? draft?.type) as AnalysisType;
  const def = analysisDef(type);
  const tableId = existing?.tableId ?? draft!.tableId;
  const table = project.tables[tableId];
  const dsIds = existing?.dataSetIds ?? draft!.dataSetIds;
  const [params, setParams] = useState<Params>({ ...def.defaults, ...(draft?.params ?? {}), ...(existing?.params ?? {}) });
  const set: Setter = (patch) => setParams((p) => ({ ...p, ...patch }));
  const names = dsIds.map((id) => table?.dataSets.find((d) => d.id === id)?.title ?? '?');
  const summary = table?.yFormat !== 'raw';
  const rowNames = table ? table.rowTitles.slice(0, trimRowCount(table)).map((t, i) => t || `Row ${i + 1}`) : [];

  const ok = () => {
    if (existing) {
      edit('Change analysis parameters', (p) => {
        const a = p.analyses[existing.id];
        a.params = params;
        // Keep an automatic name in step with the chosen test.
        if (table && a.name.startsWith(analysisName(a.type, table, existing.params).replace(/ \d+$/, ''))) {
          const base = analysisName(a.type, table, params);
          if (!a.name.startsWith(base)) a.name = uniqueName(base);
        }
      });
    } else if (draft?.also?.length) {
      addBatchAnalysis(type, { tableId, dataSetIds: dsIds }, draft.also, params);
    } else {
      addAnalysis(type, tableId, dsIds, params);
    }
    closeDialog();
  };

  let body: ReactNode;
  switch (type) {
    case 'descriptive':
      body = <DescriptiveForm params={params} set={set} names={names} />;
      break;
    case 'normality':
      body = <NormalityForm params={params} set={set} names={names} />;
      break;
    case 'outliers':
      body = <OutliersForm params={params} set={set} names={names} />;
      break;
    case 'onesample':
      body = <OneSampleForm params={params} set={set} names={names} />;
      break;
    case 'anova1':
      body = <AnovaForm params={params} set={set} names={names} summary={summary} />;
      break;
    case 'linreg':
      body = <LinregForm params={params} set={set} names={names} />;
      break;
    case 'nonlin':
      body = <NonlinForm params={params} set={set} names={names} />;
      break;
    case 'anova2':
      body = <TwoWayForm params={params} set={set} names={names} rows={rowNames} summary={summary} />;
      break;
    case 'multit':
      body = <MultiTForm params={params} set={set} names={names} summary={summary} />;
      break;
    case 'correlation':
      body = <CorrelationForm params={params} set={set} names={names} xy={table?.kind === 'xy'} />;
      break;
    case 'contingency':
      body = <ContingencyForm params={params} set={set} names={names} rows={rowNames} />;
      break;
    case 'survival':
      body = <SurvivalForm params={params} set={set} names={names} />;
      break;
    case 'fraction':
      body = <FractionForm params={params} set={set} names={names} />;
      break;
    case 'roc':
      body = <RocForm params={params} set={set} names={names} />;
      break;
    case 'blandAltman':
      body = <BlandAltmanForm params={params} set={set} names={names} />;
      break;
    case 'nestedt':
      body = <NestedTForm params={params} set={set} names={names} />;
      break;
    case 'nested1':
      body = <Nested1Form params={params} set={set} names={names} />;
      break;
    case 'corrMatrix':
      body = <CorrMatrixForm params={params} set={set} names={names} />;
      break;
    case 'mlr':
      body = <MlrForm params={params} set={set} names={names} />;
      break;
    case 'pca':
      body = <PcaForm params={params} set={set} names={names} />;
      break;
    default: {
      const F = STAGE10_FORMS[type];
      const G = STAGE11_FORMS[type] ?? STAGE17_FORMS[type] ?? STAGE18_FORMS[type] ?? STAGE19_FORMS[type] ?? STAGE20_FORMS[type] ?? STAGE21_FORMS[type] ?? STAGE22_FORMS[type] ?? STAGE23_FORMS[type] ?? STAGE24_FORMS[type] ?? STAGE25_FORMS[type] ?? STAGE26_FORMS[type] ?? STAGE27_FORMS[type] ?? STAGE28_FORMS[type] ?? STAGE29_FORMS[type] ?? STAGE32_FORMS[type] ?? STAGE33_FORMS[type] ?? STAGE35_FORMS[type];
      const levels: Record<string, string[]> = {};
      for (const id of dsIds) {
        const ds = table?.dataSets.find((d) => d.id === id);
        if (ds?.text?.some((x) => x)) levels[ds.title] = [...new Set(ds.text.filter((x): x is string => !!x))];
      }
      body = G ? (
        <G params={params} set={set} names={names} levels={levels} rows={rowNames} tableKind={table?.kind} />
      ) : F ? (
        <F params={params} set={set} names={names} tableKind={table?.kind ?? 'column'} />
      ) : (
        <TTestForm params={params} set={set} names={names} summary={summary} />
      );
    }
  }

  return (
    <Modal title={`Parameters: ${def.label}`} onOk={ok} onCancel={closeDialog} width={640}>
      {body}
      <ShowMeHow type={type} />
    </Modal>
  );
}

type FormProps = { params: Params; set: Setter; names: string[] };

function DescriptiveForm({ params, set, names }: FormProps) {
  return (
    <Tabs tabs={[{ id: 'calc', label: 'Calculations' }]}>
      {() => (
        <div className="form">
          <p className="muted">Describe: {names.join(', ')}</p>
          <label className="check-row">
            <input type="checkbox" checked disabled /> Mean, SD, SEM and number of values
          </label>
          <Check checked={!!params.quartiles} onChange={(v) => set({ quartiles: v })}>
            Minimum, quartiles, median, maximum and range
          </Check>
          <Check checked={!!params.ci} onChange={(v) => set({ ci: v })}>
            Confidence interval of the mean
          </Check>
          {!!params.ci && (
            <Field label="Confidence level">
              <Select value={String(params.ciLevel)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
            </Field>
          )}
          <Check checked={!!params.cv} onChange={(v) => set({ cv: v })}>
            Coefficient of variation
          </Check>
          <Check checked={!!params.advanced} onChange={(v) => set({ advanced: v })}>
            Geometric mean, geometric SD factor, skewness and kurtosis
          </Check>
          <Check checked={!!params.sum} onChange={(v) => set({ sum: v })}>
            Sum
          </Check>
        </div>
      )}
    </Tabs>
  );
}

function NormalityForm({ params, set, names }: FormProps) {
  return (
    <Tabs tabs={[{ id: 'tests', label: 'Tests' }]}>
      {() => (
        <div className="form">
          <p className="muted">Test: {names.join(', ')}</p>
          <div className="side-head">Which tests?</div>
          <Check checked={!!params.dagostino} onChange={(v) => set({ dagostino: v })}>
            D'Agostino-Pearson omnibus test (needs 8 or more values)
          </Check>
          <Check checked={!!params.anderson} onChange={(v) => set({ anderson: v })}>
            Anderson-Darling test (needs 8 or more values)
          </Check>
          <Check checked={!!params.shapiro} onChange={(v) => set({ shapiro: v })}>
            Shapiro-Wilk test
          </Check>
          <Check checked={!!params.ks} onChange={(v) => set({ ks: v })}>
            Kolmogorov-Smirnov test, with Dallal-Wilkinson-Lilliefors P value
          </Check>
          <Field label="Significance level (alpha)">
            <Select value={String(params.alpha)} onChange={(v) => set({ alpha: Number(v) })} options={ALPHA} />
          </Field>
        </div>
      )}
    </Tabs>
  );
}

function OutliersForm({ params, set, names }: FormProps) {
  return (
    <Tabs tabs={[{ id: 'method', label: 'Method' }]}>
      {() => (
        <div className="form">
          <p className="muted">Look for outliers in: {names.join(', ')}</p>
          <div className="side-head">Method</div>
          <Radio checked={params.method === 'rout'} onChange={() => set({ method: 'rout' })}>
            ROUT (recommended): finds one or more outliers
          </Radio>
          <Radio checked={params.method === 'grubbs'} onChange={() => set({ method: 'grubbs' })}>
            Grubbs: finds at most one outlier
          </Radio>
          <Radio checked={params.method === 'iterGrubbs'} onChange={() => set({ method: 'iterGrubbs' })}>
            Iterative Grubbs: repeats Grubbs after removing each outlier
          </Radio>
          {params.method === 'rout' ? (
            <Field label="Q (maximum false discovery rate)" hint="1% is a good default. Higher Q finds more outliers, and more false ones.">
              <Select value={String(params.Q)} onChange={(v) => set({ Q: Number(v) })} options={[['0.1', '0.1%'], ['1', '1%'], ['5', '5%'], ['10', '10%']]} />
            </Field>
          ) : (
            <Field label="Alpha">
              <Select value={String(params.alpha)} onChange={(v) => set({ alpha: Number(v) })} options={[['0.05', '0.05'], ['0.01', '0.01'], ['0.001', '0.001'], ['0.0001', '0.0001']]} />
            </Field>
          )}
        </div>
      )}
    </Tabs>
  );
}

function OneSampleForm({ params, set, names }: FormProps) {
  return (
    <Tabs tabs={[{ id: 'test', label: 'Test' }, { id: 'options', label: 'Options' }]}>
      {(tab) =>
        tab === 'test' ? (
          <div className="form">
            <p className="muted">Test: {names.join(', ')}</p>
            <div className="side-head">Choose a test</div>
            <Radio checked={params.test === 't'} onChange={() => set({ test: 't' })}>
              One sample t test: compare the mean with a hypothetical value
            </Radio>
            <Radio checked={params.test === 'wilcoxon'} onChange={() => set({ test: 'wilcoxon' })}>
              Wilcoxon signed-rank test: compare the median with a hypothetical value
            </Radio>
            <Field label={params.test === 'wilcoxon' ? 'Hypothetical median' : 'Hypothetical mean'}>
              <NumberInput value={Number(params.hypothetical ?? 0)} onChange={(v) => set({ hypothetical: v ?? 0 })} />
            </Field>
          </div>
        ) : (
          <div className="form">
            <Field label="P value">
              <Select value={String(params.tails)} onChange={(v) => set({ tails: Number(v) })} options={TAILS} />
            </Field>
            <Field label="Confidence level">
              <Select value={String(params.ciLevel)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
            </Field>
          </div>
        )
      }
    </Tabs>
  );
}

const PAIRED_TESTS = new Set(['paired', 'ratioPaired', 'wilcoxon']);
const NONPARAM_TESTS = new Set(['mannWhitney', 'ks', 'wilcoxon']);

function TTestForm({ params, set, names, summary }: FormProps & { summary: boolean }) {
  const test = String(params.test ?? 'welch');
  const paired = PAIRED_TESTS.has(test);
  const gaussian = !NONPARAM_TESTS.has(test);
  const choose = (p: boolean, g: boolean) => {
    if (!p && g) set({ test: test === 'unpaired' ? 'unpaired' : 'welch' });
    else if (!p && !g) set({ test: test === 'ks' ? 'ks' : 'mannWhitney' });
    else if (p && g) set({ test: test === 'ratioPaired' ? 'ratioPaired' : 'paired' });
    else set({ test: 'wilcoxon' });
  };
  return (
    <Tabs tabs={[{ id: 'design', label: 'Experimental design' }, { id: 'options', label: 'Options' }]}>
      {(tab) =>
        tab === 'design' ? (
          <div className="form">
            <p className="muted">
              Column A: <strong>{names[0]}</strong> &nbsp; Column B: <strong>{names[1]}</strong>
            </p>
            {summary && <p className="muted">This table holds mean, SD and N, so only the unpaired and Welch t tests can run.</p>}
            <div className="side-head">Experimental design</div>
            <Radio checked={!paired} onChange={() => choose(false, gaussian)}>
              Unpaired: different subjects in each group
            </Radio>
            <Radio checked={paired} onChange={() => choose(true, gaussian)} disabled={summary}>
              Paired: each row is one subject, or a matched pair
            </Radio>
            <div className="side-head">Assume a Gaussian distribution?</div>
            <Radio checked={gaussian} onChange={() => choose(paired, true)}>
              Yes. Use a parametric test (t test)
            </Radio>
            <Radio checked={!gaussian} onChange={() => choose(paired, false)} disabled={summary}>
              No. Use a nonparametric test
            </Radio>
            <div className="side-head">Choose the test</div>
            {!paired && gaussian && (
              <>
                <Radio checked={test === 'welch'} onChange={() => set({ test: 'welch' })}>
                  Welch's t test: does not assume equal SDs (recommended)
                </Radio>
                <Radio checked={test === 'unpaired'} onChange={() => set({ test: 'unpaired' })}>
                  Unpaired t test: assumes both groups have the same SD
                </Radio>
              </>
            )}
            {!paired && !gaussian && (
              <>
                <Radio checked={test === 'mannWhitney'} onChange={() => set({ test: 'mannWhitney' })}>
                  Mann-Whitney test: compare ranks
                </Radio>
                <Radio checked={test === 'ks'} onChange={() => set({ test: 'ks' })}>
                  Kolmogorov-Smirnov test: compare cumulative distributions
                </Radio>
              </>
            )}
            {paired && gaussian && (
              <>
                <Radio checked={test === 'paired'} onChange={() => set({ test: 'paired' })}>
                  Paired t test: the differences between pairs are consistent
                </Radio>
                <Radio checked={test === 'ratioPaired'} onChange={() => set({ test: 'ratioPaired' })}>
                  Ratio paired t test: the ratios between pairs are consistent
                </Radio>
              </>
            )}
            {paired && !gaussian && (
              <Radio checked onChange={() => set({ test: 'wilcoxon' })}>
                Wilcoxon matched-pairs signed rank test
              </Radio>
            )}
          </div>
        ) : (
          <div className="form">
            <Field label="P value">
              <Select value={String(params.tails)} onChange={(v) => set({ tails: Number(v) })} options={TAILS} />
            </Field>
            <Field label="Report the difference as">
              <Select
                value={String(params.direction)}
                onChange={(v) => set({ direction: v })}
                options={[
                  ['BminusA', `${names[1]} − ${names[0]} (B − A)`],
                  ['AminusB', `${names[0]} − ${names[1]} (A − B)`],
                ]}
              />
            </Field>
            <Field label="Confidence level">
              <Select value={String(params.ciLevel)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
            </Field>
          </div>
        )
      }
    </Tabs>
  );
}

const MATCHED_ANOVA = new Set(['rm', 'mixed', 'friedman']);
const NONPARAM_ANOVA = new Set(['kruskal', 'friedman']);

function AnovaForm({ params, set, names, summary }: FormProps & { summary?: boolean }) {
  const test = String(params.test ?? 'ordinary');
  const matched = MATCHED_ANOVA.has(test);
  const gaussian = !NONPARAM_ANOVA.has(test);
  const choose = (m: boolean, g: boolean) => {
    const t = m ? (g ? 'rm' : 'friedman') : g ? 'ordinary' : 'kruskal';
    const posttest = g ? (params.posttest === 'dunn' || params.posttest === undefined ? 'tukey' : params.posttest) : params.posttest === 'none' ? 'none' : 'dunn';
    set({ test: t, posttest });
  };
  const compare = String(params.compare ?? 'all');
  const posttest = String(params.posttest ?? 'tukey');
  const welchLike = test === 'welch' || test === 'brownForsythe';
  const methods: [string, string][] = !gaussian
    ? [['dunn', "Dunn's test (recommended)"]]
    : welchLike
      ? [['gamesHowell', compare === 'all' ? 'Games-Howell (recommended)' : 'Šídák on Welch t tests']]
      : compare === 'all'
        ? [
            ['tukey', "Tukey's test (recommended)"],
            ['sidak', 'Šídák'],
            ['holmSidak', 'Holm-Šídák'],
            ['bonferroni', 'Bonferroni'],
            ['fisher', "Fisher's LSD (no correction)"],
          ]
        : [
            ['dunnett', "Dunnett's test (recommended)"],
            ['sidak', 'Šídák'],
            ['holmSidak', 'Holm-Šídák'],
            ['bonferroni', 'Bonferroni'],
            ['fisher', "Fisher's LSD (no correction)"],
          ];
  const setCompare = (c: string) => {
    if (c === 'none') return set({ posttest: 'none' });
    const first = !gaussian ? 'dunn' : welchLike ? 'gamesHowell' : c === 'all' ? 'tukey' : 'dunnett';
    const keep = posttest !== 'none' && posttest !== 'tukey' && posttest !== 'dunnett' && gaussian && !welchLike;
    set({ compare: c, posttest: keep ? posttest : first });
  };
  const compareValue = posttest === 'none' ? 'none' : compare;

  return (
    <Tabs tabs={[{ id: 'design', label: 'Experimental design' }, { id: 'mc', label: 'Multiple comparisons' }, { id: 'options', label: 'Options' }]}>
      {(tab) =>
        tab === 'design' ? (
          <div className="form">
            <p className="muted">Compare: {names.join(', ')}</p>
            {summary && <p className="muted">This table holds mean, SD and N, so only ordinary, Welch and Brown-Forsythe ANOVA can run.</p>}
            <div className="side-head">Experimental design</div>
            <Radio checked={!matched} onChange={() => choose(false, gaussian)}>
              No matching or pairing: different subjects in each group
            </Radio>
            <Radio checked={matched} onChange={() => choose(true, gaussian)} disabled={summary}>
              Each row is matched: the same subject (or matched set) in every column
            </Radio>
            <div className="side-head">Assume a Gaussian distribution of residuals?</div>
            <Radio checked={gaussian} onChange={() => choose(matched, true)}>
              Yes. Use ANOVA
            </Radio>
            <Radio checked={!gaussian} onChange={() => choose(matched, false)} disabled={summary}>
              No. Use a nonparametric test ({matched ? 'Friedman' : 'Kruskal-Wallis'})
            </Radio>
            {!matched && gaussian && (
              <>
                <div className="side-head">Assume equal SDs?</div>
                <Radio checked={test === 'ordinary'} onChange={() => set({ test: 'ordinary', posttest: posttest === 'gamesHowell' ? 'tukey' : posttest })}>
                  Yes. Use ordinary ANOVA
                </Radio>
                <Radio checked={test === 'welch'} onChange={() => set({ test: 'welch', posttest: posttest === 'none' ? 'none' : 'gamesHowell' })}>
                  No. Use Welch ANOVA
                </Radio>
                <Radio checked={test === 'brownForsythe'} onChange={() => set({ test: 'brownForsythe', posttest: posttest === 'none' ? 'none' : 'gamesHowell' })}>
                  No. Use Brown-Forsythe ANOVA
                </Radio>
              </>
            )}
            {matched && gaussian && (
              <>
                <div className="side-head">Which model?</div>
                <Radio checked={test === 'rm'} onChange={() => set({ test: 'rm' })}>
                  Repeated measures ANOVA (rows with a missing value are left out)
                </Radio>
                <Radio checked={test === 'mixed'} onChange={() => set({ test: 'mixed' })}>
                  Mixed-effects model (keeps subjects with missing values)
                </Radio>
              </>
            )}
            {matched && gaussian && test === 'rm' && (
              <>
                <div className="side-head">Assume sphericity (equal variability of differences)?</div>
                <Radio checked={!params.sphericity && params.correction !== 'hf'} onChange={() => set({ sphericity: false, correction: 'gg' })}>
                  No. Use the Geisser-Greenhouse correction (recommended)
                </Radio>
                <Radio checked={!params.sphericity && params.correction === 'hf'} onChange={() => set({ sphericity: false, correction: 'hf' })}>
                  No. Use the Huynh-Feldt correction (less conservative)
                </Radio>
                <Radio checked={!!params.sphericity} onChange={() => set({ sphericity: true })}>
                  Yes. No correction
                </Radio>
                <p className="muted small">The results also show Mauchly's test of sphericity.</p>
              </>
            )}
            {matched && test !== 'mixed' && <p className="muted small">Rows with a missing value are left out.</p>}
            {test === 'mixed' && <p className="muted small">Fit by REML with a random intercept for each subject (compound symmetry). With no missing values it gives the same results as repeated measures ANOVA that assumes sphericity.</p>}
          </div>
        ) : tab === 'mc' ? (
          <div className="form">
            <div className="side-head">Which comparisons?</div>
            <Radio checked={compareValue === 'none'} onChange={() => setCompare('none')}>
              No multiple comparisons
            </Radio>
            <Radio checked={compareValue === 'all'} onChange={() => setCompare('all')}>
              Compare the mean{gaussian ? '' : ' rank'} of each column with every other column
            </Radio>
            <Radio checked={compareValue === 'control'} onChange={() => setCompare('control')}>
              Compare each column with a control column
            </Radio>
            {compareValue === 'control' && (
              <Field label="Control column">
                <Select value={String(params.control ?? 0)} onChange={(v) => set({ control: Number(v) })} options={names.map((n, i) => [String(i), n])} />
              </Field>
            )}
            {compareValue !== 'none' && (
              <Field label="Test">
                <Select value={methods.some(([v]) => v === posttest) ? posttest : methods[0][0]} onChange={(v) => set({ posttest: v })} options={methods} />
              </Field>
            )}
          </div>
        ) : (
          <div className="form">
            <Field label="Significance level (alpha)">
              <Select value={String(params.alpha)} onChange={(v) => set({ alpha: Number(v) })} options={ALPHA} />
            </Field>
          </div>
        )
      }
    </Tabs>
  );
}

function LinregForm({ params, set, names }: FormProps) {
  return (
    <Tabs
      tabs={[
        { id: 'fit', label: 'Fit' },
        { id: 'compare', label: 'Compare' },
      ]}
    >
      {(tab) =>
        tab === 'fit' ? (
          <div className="form">
            <p className="muted">Fit a straight line to: {names.join(', ')}</p>
            <Check checked={!!params.throughOrigin} onChange={(v) => set({ throughOrigin: v })}>
              Force the line through the origin (X=0, Y=0)
            </Check>
            <Field label="Confidence level for slope and intercept">
              <Select value={String(params.ciLevel)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
            </Field>
            <Check checked={!!params.interpolate} onChange={(v) => set({ interpolate: v })}>
              Interpolate unknowns from the line (rows with Y but no X get an X value)
            </Check>
          </div>
        ) : (
          <div className="form">
            <Check checked={!!params.compare} onChange={(v) => set({ compare: v })}>
              Test whether the slopes and intercepts differ between data sets
            </Check>
            <p className="muted small">Uses an analysis of covariance F test. Needs two or more data sets.</p>
          </div>
        )
      }
    </Tabs>
  );
}

const EQ_FUNCS = new Set(['exp', 'ln', 'log', 'log10', 'log2', 'sqrt', 'abs', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'min', 'max', 'pi', 'e']);

/** Parameter names of a typed equation, in order (the engine checks the equation properly). */
export function equationParams(eq: string): string[] {
  const body = eq.includes('=') ? eq.slice(eq.indexOf('=') + 1) : eq;
  const out: string[] = [];
  for (const m of body.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    const n = m[0];
    const next = body.slice((m.index ?? 0) + n.length).trimStart();
    if (n.toUpperCase() === 'X' || (EQ_FUNCS.has(n.toLowerCase()) && (next.startsWith('(') || ['pi', 'e'].includes(n.toLowerCase())))) continue;
    if (/^\d/.test(n) || out.includes(n)) continue;
    out.push(n);
  }
  return out;
}

const WEIGHT_CHOICES: [string, string][] = [
  ['none', 'No weighting: minimize the sum of squares of the distances'],
  ['y2', 'Weighted by 1/Y² (relative distances; scatter grows with Y)'],
  ['y', 'Weighted by 1/Y (Poisson; counts)'],
  ['x2', 'Weighted by 1/X²'],
  ['x', 'Weighted by 1/X'],
];

function NonlinForm({ params, set, names }: FormProps) {
  const key = String(params.model ?? 'logAgonist4');
  const custom = key === 'custom';
  const equation = String(params.equation ?? 'Y = Bottom + (Top-Bottom)*exp(-K*X)');
  const model = CURVE_MODELS.find((m) => m.key === key) ?? CURVE_MODELS[0];
  const pnames = custom ? equationParams(equation) : model.params;
  const fixed = (params.fixed ?? {}) as Record<string, number | null>;
  const limits = (params.limits ?? {}) as Record<string, [number | null, number | null]>;
  const initial = (params.initial ?? {}) as Record<string, number | null>;
  const shared = (params.shared ?? []) as string[];
  const groups = [...new Set(CURVE_MODELS.map((m) => m.group))];
  const setIn = (field: 'fixed' | 'initial', name: string, v: number | null) => {
    const f = { ...((params[field] ?? {}) as Record<string, number | null>) };
    if (v === null) delete f[name];
    else f[name] = v;
    set({ [field]: f });
  };
  const setLimit = (name: string, k: 0 | 1, v: number | null) => {
    const l = { ...limits };
    const cur: [number | null, number | null] = [...(l[name] ?? [null, null])] as [number | null, number | null];
    cur[k] = v;
    if (cur[0] === null && cur[1] === null) delete l[name];
    else l[name] = cur;
    set({ limits: l });
  };
  const compare = String(params.compareWith ?? 'none');
  return (
    <Tabs
      tabs={[
        { id: 'model', label: 'Model' },
        { id: 'constrain', label: 'Constrain' },
        { id: 'weights', label: 'Weights' },
        { id: 'diag', label: 'Diagnostics' },
        { id: 'compare', label: 'Compare' },
        { id: 'ci', label: 'Confidence' },
        { id: 'interp', label: 'Interpolate' },
      ]}
    >
      {(tab) => {
        if (tab === 'model')
          return (
            <div className="form">
              <p className="muted">Fit a curve to: {names.join(', ')}</p>
              <div className="model-pick">
                {groups.map((g) => (
                  <div key={g}>
                    <div className="an-group">{g}</div>
                    {CURVE_MODELS.filter((m) => m.group === g).map((m) => (
                      <button key={m.key} className={`an-item ${m.key === key ? 'on' : ''}`} onClick={() => set({ model: m.key, fixed: {}, limits: {}, initial: {}, shared: [] })}>
                        {m.label}
                      </button>
                    ))}
                  </div>
                ))}
                <div>
                  <div className="an-group">Your own equation</div>
                  <button className={`an-item user-eq ${custom ? 'on' : ''}`} onClick={() => set({ model: 'custom', equation, fixed: {}, limits: {}, shared: [] })}>
                    User-defined equation
                  </button>
                </div>
              </div>
              {custom ? (
                <>
                  <Field label="Equation" hint="Y = … using X, parameter names, + - * / ^ and exp, ln, log, sqrt, abs, sin, cos, tan, min, max">
                    <input className="inp eq-input" value={equation} onChange={(e) => set({ equation: e.target.value })} style={{ width: '100%', fontFamily: 'monospace' }} />
                  </Field>
                  <p className="muted">Parameters: {pnames.join(', ') || 'none found'}. Initial values help the fit find the right curve.</p>
                  {pnames.map((n) => (
                    <Field key={n} label={`Initial ${n}`}>
                      <NumberInput value={initial[n] ?? null} allowEmpty placeholder="1" onChange={(v) => setIn('initial', n, v)} />
                    </Field>
                  ))}
                </>
              ) : (
                <>
                  <div className="equation">{model.equation}</div>
                  {['logAgonist4', 'logAgonist3', 'logInhibitor4', 'logInhibitor3'].includes(key) && (
                    <Field label={`Also report ${key.startsWith('logInhibitor') ? 'IC' : 'EC'} values (percent, separated by commas)`}>
                      <input className="inp ec-list" value={String(params.ecList ?? '')} placeholder="e.g. 10, 20, 80, 90" onChange={(e) => set({ ecList: e.target.value })} />
                    </Field>
                  )}
                  {key === 'logAgonistF' && (
                    <Field label="F (percent of the maximal response)">
                      <NumberInput className="ec-f" value={Number(params.ecF ?? 80)} min={1} max={99} onChange={(v) => v !== null && v > 0 && v < 100 && set({ ecF: v })} />
                    </Field>
                  )}
                </>
              )}
            </div>
          );
        if (tab === 'constrain')
          return (
            <div className="form">
              <p className="muted">Leave Constant blank to fit the parameter. Limits keep it inside a range.{names.length > 1 ? ' Shared fits one value for every data set (a global fit).' : ''}</p>
              <table className="constrain-table">
                <thead>
                  <tr>
                    <th>Parameter</th>
                    <th>Constant</th>
                    <th>Lower limit</th>
                    <th>Upper limit</th>
                    {names.length > 1 && <th>Shared</th>}
                  </tr>
                </thead>
                <tbody>
                  {pnames.map((n) => (
                    <tr key={n}>
                      <td>{n}</td>
                      <td>
                        <NumberInput value={fixed[n] ?? null} allowEmpty placeholder="Fit" onChange={(v) => setIn('fixed', n, v)} />
                      </td>
                      <td>
                        <NumberInput value={limits[n]?.[0] ?? null} allowEmpty placeholder="none" onChange={(v) => setLimit(n, 0, v)} />
                      </td>
                      <td>
                        <NumberInput value={limits[n]?.[1] ?? null} allowEmpty placeholder="none" onChange={(v) => setLimit(n, 1, v)} />
                      </td>
                      {names.length > 1 && (
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            className={`share-${n}`}
                            checked={shared.includes(n)}
                            disabled={fixed[n] != null}
                            onChange={(e) => set({ shared: e.target.checked ? [...shared, n] : shared.filter((x) => x !== n) })}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {shared.length > 0 && <p className="muted">With shared parameters the confidence intervals are asymptotic.</p>}
            </div>
          );
        if (tab === 'weights')
          return (
            <div className="form">
              <div className="side-head">Weighting method</div>
              {WEIGHT_CHOICES.map(([id, label]) => (
                <Radio key={id} checked={String(params.weighting ?? 'none') === id} onChange={() => set({ weighting: id })}>
                  {label}
                </Radio>
              ))}
            </div>
          );
        if (tab === 'diag')
          return (
            <div className="form">
              <div className="side-head">Outliers</div>
              <Radio checked={params.outliers !== 'remove'} onChange={() => set({ outliers: 'none' })}>
                No special handling of outliers
              </Radio>
              <Radio checked={params.outliers === 'remove'} onChange={() => set({ outliers: 'remove' })}>
                <span className="rout-remove">Detect and remove outliers (ROUT)</span>
              </Radio>
              {params.outliers === 'remove' && (
                <Field label="Q (maximum false discovery rate, %)">
                  <Sel value={Number(params.routQ ?? 1)} onChange={(v) => set({ routQ: v })} options={[0.1, 0.5, 1, 2, 5, 10].map((v) => ({ id: v, label: `${v}%` }))} />
                </Field>
              )}
              <div className="side-head">Residuals</div>
              <label className="check-row">
                <input type="checkbox" checked={params.residualTests !== false} onChange={(e) => set({ residualTests: e.target.checked })} /> Runs test and normality tests of the residuals
              </label>
              <p className="muted small">The runs test asks whether the curve systematically misses the data (too few runs of points above or below it).</p>
            </div>
          );
        if (tab === 'compare')
          return (
            <div className="form">
              <p className="muted">Fit a second model to the same data and see which fits better: the extra sum-of-squares F test (for models with different numbers of parameters) and Akaike's criterion (AICc).</p>
              <Field label="Second model">
                <select className="inp compare-model" value={compare} onChange={(e) => set({ compareWith: e.target.value })}>
                  <option value="none">No comparison</option>
                  {groups.map((g) => (
                    <optgroup key={g} label={g}>
                      {CURVE_MODELS.filter((m) => m.group === g).map((m) => (
                        <option key={m.key} value={m.key}>
                          {m.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  <option value="custom">User-defined equation…</option>
                </select>
              </Field>
              {compare === 'custom' && (
                <Field label="Equation of the second model">
                  <input className="inp" value={String(params.compareEquation ?? 'Y = Top*X/(K + X)')} onChange={(e) => set({ compareEquation: e.target.value })} style={{ width: '100%', fontFamily: 'monospace' }} />
                </Field>
              )}
              <div className="side-head">Do the best-fit values differ between data sets?</div>
              <p className="muted">Tick parameters to test whether one value (shared by all data sets) fits as well as a separate value for each data set. For LogEC50 this compares the EC50s and reports their ratio.</p>
              <div className="compare-params">
                {pnames.map((n) => {
                  const cp = (params.compareParams ?? []) as string[];
                  return (
                    <label key={n} className="check-row">
                      <input type="checkbox" checked={cp.includes(n)} disabled={shared.length > 0} onChange={(e) => set({ compareParams: e.target.checked ? [...cp, n] : cp.filter((x) => x !== n) })} /> {n}
                    </label>
                  );
                })}
              </div>
              {shared.length > 0 && <p className="muted small">Not available while parameters are shared on the Constrain tab.</p>}
              {((params.compareParams ?? []) as string[]).length > 0 && (
                <>
                  <div className="side-head">Which data sets to compare</div>
                  <p className="muted">With three or more data sets the test above says only whether they are all alike. Pick the comparisons you want and each one is tested on its own, with the P values adjusted by Holm's method.</p>
                  <select className="inp compare-pairs" value={String(params.comparePairs ?? 'none')} onChange={(e) => set({ comparePairs: e.target.value })}>
                    <option value="none">Only the overall test</option>
                    <option value="first">Each data set against the first</option>
                    <option value="all">Every pair of data sets</option>
                  </select>
                </>
              )}
            </div>
          );
        if (tab === 'ci')
          return (
            <div className="form">
              <Field label="Confidence level">
                <Select value={String(params.ciLevel)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
              </Field>
              <Radio checked={params.ciMethod !== 'asymptotic'} onChange={() => set({ ciMethod: 'profile' })}>
                Profile likelihood intervals (more accurate, can be asymmetrical)
              </Radio>
              <Radio checked={params.ciMethod === 'asymptotic'} onChange={() => set({ ciMethod: 'asymptotic' })}>
                Asymptotic (symmetrical) intervals
              </Radio>
            </div>
          );
        return (
          <div className="form">
            <Check checked={!!params.interpolate} onChange={(v) => set({ interpolate: v })}>
              Interpolate unknowns from the standard curve (rows with Y but no X get an X value)
            </Check>
          </div>
        );
      }}
    </Tabs>
  );
}

function CorrelationForm({ params, set, names, xy }: FormProps & { xy: boolean }) {
  return (
    <Tabs tabs={[{ id: 'calc', label: 'Calculations' }]}>
      {() => (
        <div className="form">
          <p className="muted">{xy ? `Correlate X with each of: ${names.join(', ')}` : `Correlate every pair of: ${names.join(', ')}`}</p>
          <Radio checked={params.method !== 'spearman'} onChange={() => set({ method: 'pearson' })}>
            Pearson correlation (assumes Gaussian distributions)
          </Radio>
          <Radio checked={params.method === 'spearman'} onChange={() => set({ method: 'spearman' })}>
            Spearman nonparametric correlation
          </Radio>
          <Field label="P value">
            <Select value={String(params.tails)} onChange={(v) => set({ tails: Number(v) })} options={TAILS} />
          </Field>
          <Field label="Confidence level">
            <Select value={String(params.ciLevel)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
          </Field>
        </div>
      )}
    </Tabs>
  );
}

function ContingencyForm({ params, set, names, rows }: FormProps & { rows: string[] }) {
  const is2x2 = names.length === 2 && rows.length === 2;
  const test = String(params.test ?? 'auto');
  const effect = String(params.effect ?? 'rrar');
  return (
    <Tabs
      tabs={[
        { id: 'main', label: 'Main calculations' },
        { id: 'options', label: 'Options' },
      ]}
    >
      {(tab) =>
        tab === 'main' ? (
          <div className="form">
            <p className="muted">
              {rows.length} rows × {names.length} columns{is2x2 ? '' : '. Fisher\'s exact test, relative risk and odds ratio need a 2 × 2 table, so chi-square is used.'}
            </p>
            <div className="side-head">Which test?</div>
            <Radio checked={is2x2 && (test === 'auto' || test === 'fisher')} onChange={() => set({ test: 'fisher' })} disabled={!is2x2}>
              Fisher's exact test (recommended for 2 × 2 tables)
            </Radio>
            <Radio checked={test === 'chi2' || (!is2x2 && test !== 'chi2yates')} onChange={() => set({ test: 'chi2' })}>
              Chi-square test
            </Radio>
            <Radio checked={test === 'chi2yates'} onChange={() => set({ test: 'chi2yates' })} disabled={!is2x2}>
              Chi-square test with Yates' continuity correction
            </Radio>
            <Radio checked={test === 'mcnemar'} onChange={() => set({ test: 'mcnemar' })} disabled={!is2x2}>
              <span className="mcnemar-opt">McNemar's test: the same subjects measured twice (rows = first result, columns = second result)</span>
            </Radio>
            <Check checked={!!params.trend} onChange={(v) => set({ trend: v })}>
              Chi-square test for trend (rows in a natural order, two columns)
            </Check>
            <div className="side-head">Effect size (2 × 2 tables)</div>
            <Radio checked={effect === 'rrar'} onChange={() => set({ effect: 'rrar' })} disabled={!is2x2}>
              Relative risk, difference between proportions (attributable risk) and NNT. For prospective and experimental studies.
            </Radio>
            <Radio checked={effect === 'or'} onChange={() => set({ effect: 'or' })} disabled={!is2x2}>
              Odds ratio. For case-control (retrospective) studies.
            </Radio>
            <Radio checked={effect === 'sens'} onChange={() => set({ effect: 'sens' })} disabled={!is2x2}>
              Sensitivity, specificity and predictive values. Rows are the test result (positive first), columns the true state (disease first).
            </Radio>
            <Radio checked={effect === 'none'} onChange={() => set({ effect: 'none' })}>
              No effect size
            </Radio>
          </div>
        ) : (
          <div className="form">
            <Field label="P value">
              <Select value={String(params.tails ?? 2)} onChange={(v) => set({ tails: Number(v) })} options={TAILS} />
            </Field>
            <Field label="Confidence level">
              <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
            </Field>
          </div>
        )
      }
    </Tabs>
  );
}

function SurvivalForm({ params, set, names }: FormProps) {
  return (
    <Tabs tabs={[{ id: 'main', label: 'Survival' }]}>
      {() => (
        <div className="form">
          <p className="muted">Groups: {names.join(', ')}. The logrank (Mantel-Cox), logrank test for trend and Gehan-Breslow-Wilcoxon tests compare the curves.</p>
          <Field label="Code for death or event">
            <NumberInput value={Number(params.eventCode ?? 1)} onChange={(v) => v !== null && set({ eventCode: v })} />
          </Field>
          <Field label="Code for censored subject">
            <NumberInput value={Number(params.censorCode ?? 0)} onChange={(v) => v !== null && set({ censorCode: v })} />
          </Field>
          <Field label="Confidence level">
            <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
          </Field>
          <Check checked={params.pairwise !== false} onChange={(v) => set({ pairwise: v })}>
            With three or more groups, compare every pair of curves (logrank, with hazard ratios)
          </Check>
          {params.pairwise !== false && (
            <Field label="Correct for multiple comparisons">
              <Select
                value={String(params.pairwiseCorrection ?? 'holmSidak')}
                onChange={(v) => set({ pairwiseCorrection: v })}
                options={[
                  ['holmSidak', 'Holm-Šídák'],
                  ['bonferroni', 'Bonferroni'],
                  ['none', 'None (uncorrected P values)'],
                ]}
              />
            </Field>
          )}
        </div>
      )}
    </Tabs>
  );
}

function FractionForm({ params, set, names }: FormProps) {
  const divide = String(params.divide ?? 'column');
  return (
    <Tabs tabs={[{ id: 'main', label: 'Fraction of Total' }]}>
      {() => (
        <div className="form">
          <p className="muted">Data sets: {names.join(', ')}.</p>
          <div className="side-head">Divide each value by</div>
            <Radio checked={divide === 'column'} onChange={() => set({ divide: 'column' })}>
              Its column total
            </Radio>
            <Radio checked={divide === 'row'} onChange={() => set({ divide: 'row' })}>
              Its row total
            </Radio>
            <Radio checked={divide === 'grand'} onChange={() => set({ divide: 'grand' })}>
              The grand total
            </Radio>
          
          <div className="side-head">Show the results as</div>
            <Radio checked={params.as !== 'fraction'} onChange={() => set({ as: 'percent' })}>
              Percentages
            </Radio>
            <Radio checked={params.as === 'fraction'} onChange={() => set({ as: 'fraction' })}>
              Fractions
            </Radio>
          
          <Check checked={params.ci !== false} onChange={(v) => set({ ci: v })}>
            When the values are counts, show the confidence interval of each fraction (Wilson/Brown hybrid)
          </Check>
          <Field label="Confidence level">
            <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
          </Field>
        </div>
      )}
    </Tabs>
  );
}

function RocForm({ params, set, names }: FormProps) {
  const higher = params.direction !== 'lower';
  return (
    <Tabs tabs={[{ id: 'main', label: 'ROC curve' }]}>
      {() => (
        <div className="form">
          <p className="muted">
            Controls: {names[0] ?? '?'}. Patients: {names[1] ?? '?'}.
          </p>
          <div className="side-head">Direction</div>
            <Radio checked={higher} onChange={() => set({ direction: 'higher' })}>
              Higher values mean the condition is present (patients have larger values)
            </Radio>
            <Radio checked={!higher} onChange={() => set({ direction: 'lower' })}>
              Lower values mean the condition is present
            </Radio>
          
          <Field label="Confidence level">
            <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
          </Field>
        </div>
      )}
    </Tabs>
  );
}

function BlandAltmanForm({ params, set, names }: FormProps) {
  const calc = String(params.calc ?? 'diff');
  return (
    <Tabs tabs={[{ id: 'main', label: 'Bland-Altman' }]}>
      {() => (
        <div className="form">
          <p className="muted">
            Method A: {names[0] ?? '?'}. Method B: {names[1] ?? '?'}.
          </p>
          <div className="side-head">Calculate</div>
            <Radio checked={calc === 'diff'} onChange={() => set({ calc: 'diff' })}>
              Difference (A - B) vs. average
            </Radio>
            <Radio checked={calc === 'ratio'} onChange={() => set({ calc: 'ratio' })}>
              Ratio (A / B) vs. average
            </Radio>
            <Radio checked={calc === 'pctdiff'} onChange={() => set({ calc: 'pctdiff' })}>
              % Difference (100 × (A - B) / average) vs. average
            </Radio>
          
          <Field label="Confidence level for the limits of agreement">
            <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
          </Field>
        </div>
      )}
    </Tabs>
  );
}

const POSTTESTS: [string, string][] = [
  ['sidak', 'Šídák (recommended)'],
  ['tukey', 'Tukey'],
  ['bonferroni', 'Bonferroni'],
  ['holmSidak', 'Holm-Šídák'],
  ['dunnett', 'Dunnett (compare with a control)'],
  ['fisher', "Fisher's LSD (no correction)"],
  ['none', 'No multiple comparisons'],
];

function TwoWayForm({ params, set, names, rows, summary }: FormProps & { rows: string[]; summary: boolean }) {
  const matching = String(params.matching ?? 'none');
  const rm = matching !== 'none';
  const mode = String(params.compare ?? 'withinRows');
  const levels = mode === 'withinRows' || mode === 'mainCols' ? names : rows;
  return (
    <Tabs
      tabs={[
        { id: 'rm', label: 'Repeated measures' },
        { id: 'model', label: 'Model' },
        { id: 'mc', label: 'Multiple comparisons' },
      ]}
    >
      {(tab) => {
        if (tab === 'rm')
          return (
            <div className="form">
              <p className="muted">Rows: {rows.join(', ') || '(none)'}. Data sets: {names.join(', ')}.</p>
              <div className="side-head">Are the values matched (repeated measures)?</div>
              <Radio checked={matching === 'none'} onChange={() => set({ matching: 'none' })}>
                No. Every value is from a different subject.
              </Radio>
              <Radio checked={matching === 'stacked'} onChange={() => set({ matching: 'stacked', compare: 'withinRows' })} disabled={summary}>
                Yes. Each subcolumn is one subject, measured down the rows (for example, over time).
              </Radio>
              <Radio checked={matching === 'rows'} onChange={() => set({ matching: 'rows', compare: 'withinRows' })} disabled={summary}>
                Yes. Each subject is measured across a row (the same subcolumn in every data set).
              </Radio>
              {summary && <p className="muted small">Repeated measures needs the individual values, not mean, SD and N.</p>}
              {rm && (
                <>
                  <div className="side-head">Which model?</div>
                  <Radio checked={params.fit !== 'mixed'} onChange={() => set({ fit: 'anova' })}>
                    Repeated measures ANOVA (subjects with a missing value are left out)
                  </Radio>
                  <Radio checked={params.fit === 'mixed'} onChange={() => set({ fit: 'mixed' })}>
                    Mixed-effects model (keeps subjects with missing values)
                  </Radio>
                </>
              )}
              {rm && params.fit !== 'mixed' && (
                <>
                  <div className="side-head">Sphericity</div>
                  <Radio checked={!params.sphericity} onChange={() => set({ sphericity: false })}>
                    Don't assume sphericity. Use the Geisser-Greenhouse correction (recommended).
                  </Radio>
                  <Radio checked={!!params.sphericity} onChange={() => set({ sphericity: true })}>
                    Assume sphericity (equal variability of differences)
                  </Radio>
                </>
              )}
            </div>
          );
        if (tab === 'model')
          return (
            <div className="form">
              <Radio checked={params.interaction !== false || rm} onChange={() => set({ interaction: true })}>
                Full model: row effect, column effect and their interaction
              </Radio>
              <Radio checked={params.interaction === false && !rm} onChange={() => set({ interaction: false })} disabled={rm}>
                Main effects only (assume no interaction)
              </Radio>
              <Field label="Significance level (alpha)">
                <Select value={String(params.alpha)} onChange={(v) => set({ alpha: Number(v) })} options={ALPHA} />
              </Field>
            </div>
          );
        return (
          <div className="form">
            <Field label="Which comparisons?">
              <Select
                value={mode}
                onChange={(v) => set({ compare: v, control: 0 })}
                options={[
                  ['withinRows', 'Within each row, compare data sets (simple effects)'],
                  ['withinCols', 'Within each data set, compare rows (simple effects)'],
                  ...((rm ? [] : [
                    ['mainCols', 'Compare data set means (main column effect)'],
                    ['mainRows', 'Compare row means (main row effect)'],
                    ['cells', 'Compare every cell with every other cell'],
                  ]) as [string, string][]),
                  ['none', 'No multiple comparisons'],
                ]}
              />
            </Field>
            {mode !== 'none' && (
              <>
                <Field label="Test">
                  <Select value={String(params.posttest ?? 'sidak')} onChange={(v) => set({ posttest: v, compareTo: v === 'dunnett' ? 'control' : params.compareTo })} options={POSTTESTS} />
                </Field>
                {mode !== 'cells' && (
                  <>
                    <Radio checked={params.compareTo !== 'control'} onChange={() => set({ compareTo: 'all', posttest: params.posttest === 'dunnett' ? 'sidak' : params.posttest })}>
                      Compare each mean with every other mean
                    </Radio>
                    <Radio checked={params.compareTo === 'control'} onChange={() => set({ compareTo: 'control' })}>
                      Compare each mean with a control
                    </Radio>
                    {params.compareTo === 'control' && (
                      <Field label="Control">
                        <Select value={String(params.control ?? 0)} onChange={(v) => set({ control: Number(v) })} options={levels.map((n, i) => [String(i), n])} />
                      </Field>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        );
      }}
    </Tabs>
  );
}

function MultiTForm({ params, set, names, summary }: FormProps & { summary: boolean }) {
  const corr = String(params.correction ?? 'bky');
  const fdr = corr === 'bky' || corr === 'bh' || corr === 'by';
  return (
    <Tabs
      tabs={[
        { id: 'test', label: 'Test' },
        { id: 'mc', label: 'Multiple comparisons' },
      ]}
    >
      {(tab) =>
        tab === 'test' ? (
          <div className="form">
            <p className="muted">Compare {names.join(' and ')} in each row.</p>
            <Radio checked={params.test === 'unpaired' || !params.test} onChange={() => set({ test: 'unpaired' })}>
              Unpaired t test, same SD in both groups
            </Radio>
            <Radio checked={params.test === 'welch'} onChange={() => set({ test: 'welch' })}>
              Welch t test, SDs may differ
            </Radio>
            <Radio checked={params.test === 'paired'} onChange={() => set({ test: 'paired' })} disabled={summary}>
              Paired t test (subcolumns matched)
            </Radio>
            <Radio checked={params.test === 'mannWhitney'} onChange={() => set({ test: 'mannWhitney' })} disabled={summary}>
              Mann-Whitney test (nonparametric)
            </Radio>
          </div>
        ) : (
          <div className="form">
            <Field label="Method">
              <Select
                value={corr}
                onChange={(v) => set({ correction: v })}
                options={[
                  ['bky', 'False discovery rate: two-stage step-up (Benjamini, Krieger and Yekutieli), recommended'],
                  ['bh', 'False discovery rate: Benjamini and Hochberg'],
                  ['by', 'False discovery rate: Benjamini and Yekutieli'],
                  ['holmSidak', 'Holm-Šídák'],
                  ['sidak', 'Šídák'],
                  ['bonferroni', 'Bonferroni'],
                  ['none', 'No correction'],
                ]}
              />
            </Field>
            {fdr ? (
              <Field label="Desired false discovery rate (Q)">
                <Select value={String(params.Q ?? 0.01)} onChange={(v) => set({ Q: Number(v) })} options={[['0.01', '1%'], ['0.05', '5%'], ['0.1', '10%']]} />
              </Field>
            ) : (
              <Field label="Significance level (alpha)">
                <Select value={String(params.alpha ?? 0.05)} onChange={(v) => set({ alpha: Number(v) })} options={ALPHA} />
              </Field>
            )}
          </div>
        )
      }
    </Tabs>
  );
}

function NestedTForm({ params, set, names }: FormProps) {
  return (
    <Tabs tabs={[{ id: 'main', label: 'Nested t test' }]}>
      {() => (
        <div className="form">
          <p className="muted">
            Compare {names[0] ?? '?'} with {names[1] ?? '?'}. Each subcolumn is one subject; the subjects are a random factor in a mixed model fit by REML.
          </p>
          <Field label="P value">
            <Select value={String(params.tails ?? 2)} onChange={(v) => set({ tails: Number(v) })} options={TAILS} />
          </Field>
          <Field label="Confidence level">
            <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
          </Field>
        </div>
      )}
    </Tabs>
  );
}

function Nested1Form({ params, set, names }: FormProps) {
  return (
    <Tabs tabs={[{ id: 'main', label: 'Nested one-way ANOVA' }, { id: 'mc', label: 'Multiple Comparisons' }]}>
      {(tab) =>
        tab === 'main' ? (
          <div className="form">
            <p className="muted">Treatments: {names.join(', ')}. Each subcolumn is one subject, fitted as a random factor (REML).</p>
            <Field label="Significance level (alpha)">
              <Select value={String(params.alpha ?? 0.05)} onChange={(v) => set({ alpha: Number(v) })} options={ALPHA} />
            </Field>
          </div>
        ) : (
          <div className="form">
            <div className="side-head">Follow-up tests</div>
            <Select
              value={String(params.posttest ?? 'tukey')}
              onChange={(v) => set({ posttest: v })}
              options={[
                ['tukey', 'Compare every mean with every other mean: Tukey (recommended)'],
                ['bonferroni', 'Compare every mean with every other mean: Bonferroni'],
                ['sidak', 'Compare every mean with every other mean: Sidak'],
                ['fisher', 'Compare every mean with every other mean: Fisher LSD (no correction)'],
                ['dunnett', 'Compare each mean with the first (control): Dunnett'],
                ['none', 'No multiple comparisons'],
              ]}
            />
          </div>
        )
      }
    </Tabs>
  );
}

function CorrMatrixForm({ params, set, names }: FormProps) {
  return (
    <Tabs tabs={[{ id: 'main', label: 'Correlation Matrix' }]}>
      {() => (
        <div className="form">
          <p className="muted">Variables: {names.join(', ')}.</p>
          <div className="side-head">Correlation coefficient</div>
          <Radio checked={params.method !== 'spearman'} onChange={() => set({ method: 'pearson' })}>
            Pearson (data from a Gaussian distribution)
          </Radio>
          <Radio checked={params.method === 'spearman'} onChange={() => set({ method: 'spearman' })}>
            Spearman (nonparametric, ranks)
          </Radio>
          <div className="side-head">Missing values</div>
          <Radio checked={params.missing !== 'listwise'} onChange={() => set({ missing: 'pairwise' })}>
            Use every row that has both values of each pair
          </Radio>
          <Radio checked={params.missing === 'listwise'} onChange={() => set({ missing: 'listwise' })}>
            Use only rows with no missing values
          </Radio>
          <Field label="P value">
            <Select value={String(params.tails ?? 2)} onChange={(v) => set({ tails: Number(v) })} options={TAILS} />
          </Field>
        </div>
      )}
    </Tabs>
  );
}

function MlrForm({ params, set, names }: FormProps) {
  const dep = Number(params.dependent ?? 0);
  const exclude = (params.exclude as number[] | undefined) ?? [];
  return (
    <Tabs tabs={[{ id: 'model', label: 'Model' }, { id: 'options', label: 'Options' }]}>
      {(tab) =>
        tab === 'model' ? (
          <div className="form">
            <Field label="Dependent variable (Y)">
              <Select value={String(dep)} onChange={(v) => set({ dependent: Number(v), exclude: exclude.filter((j) => j !== Number(v)) })} options={names.map((n, i) => [String(i), n])} />
            </Field>
            <div className="side-head">Independent variables</div>
            {names.map((n, i) =>
              i === dep ? null : (
                <Check key={i} checked={!exclude.includes(i)} onChange={(v) => set({ exclude: v ? exclude.filter((j) => j !== i) : [...exclude, i] })}>
                  {n}
                </Check>
              ),
            )}
            <Check checked={params.intercept !== false} onChange={(v) => set({ intercept: v })}>
              Include the intercept
            </Check>
          </div>
        ) : (
          <div className="form">
            <Field label="Confidence level">
              <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI_OPTIONS} />
            </Field>
            <p className="muted">Results include the parameter table, ANOVA, R squared, VIF, a normality test of the residuals and an actual vs. predicted graph.</p>
          </div>
        )
      }
    </Tabs>
  );
}

function PcaForm({ params, set, names }: FormProps) {
  const sel = String(params.select ?? 'parallel');
  const exclude = (params.exclude as number[] | undefined) ?? [];
  return (
    <Tabs tabs={[{ id: 'data', label: 'Data' }, { id: 'select', label: 'Components' }]}>
      {(tab) =>
        tab === 'data' ? (
          <div className="form">
            <div className="side-head">Variables to analyze</div>
            {names.map((n, i) => (
              <Check key={i} checked={!exclude.includes(i)} onChange={(v) => set({ exclude: v ? exclude.filter((j) => j !== i) : [...exclude, i] })}>
                {n}
              </Check>
            ))}
            <div className="side-head">Scaling</div>
            <Radio checked={params.method !== 'center'} onChange={() => set({ method: 'standardize' })}>
              Standardize: center and scale each variable to SD 1 (recommended)
            </Radio>
            <Radio checked={params.method === 'center'} onChange={() => set({ method: 'center' })}>
              Center only (variables keep their own units)
            </Radio>
          </div>
        ) : (
          <div className="form">
            <div className="side-head">How many components?</div>
            <Radio checked={sel === 'parallel'} onChange={() => set({ select: 'parallel' })}>
              Parallel analysis (recommended)
            </Radio>
            {sel === 'parallel' && (
              <div className="indent">
                <Field label="Simulations">
                  <NumberInput value={Number(params.simulations ?? 1000)} onChange={(v) => set({ simulations: v ?? 1000 })} />
                </Field>
                <Field label="Percentile">
                  <NumberInput value={Number(params.percentile ?? 95)} onChange={(v) => set({ percentile: v ?? 95 })} />
                </Field>
                <Field label="Random seed">
                  <NumberInput value={Number(params.seed ?? 881129)} onChange={(v) => set({ seed: v ?? 881129 })} />
                </Field>
              </div>
            )}
            <Radio checked={sel === 'kaiser'} onChange={() => set({ select: 'kaiser' })}>
              Eigenvalue greater than 1 (Kaiser rule)
            </Radio>
            <Radio checked={sel === 'proportion'} onChange={() => set({ select: 'proportion' })}>
              Enough to explain a share of the variance
            </Radio>
            {sel === 'proportion' && (
              <Field label="Share of variance (0 to 1)">
                <NumberInput value={Number(params.proportion ?? 0.75)} onChange={(v) => set({ proportion: v ?? 0.75 })} />
              </Field>
            )}
            <Radio checked={sel === 'fixed'} onChange={() => set({ select: 'fixed' })}>
              A fixed number of components
            </Radio>
            {sel === 'fixed' && (
              <Field label="Components">
                <NumberInput value={Number(params.components ?? 2)} onChange={(v) => set({ components: v ?? 2 })} />
              </Field>
            )}
            <Radio checked={sel === 'all'} onChange={() => set({ select: 'all' })}>
              All components
            </Radio>
          </div>
        )
      }
    </Tabs>
  );
}
