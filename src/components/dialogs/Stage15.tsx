import { useEffect, useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, edit, showToast, useStore } from '../../model/store';
import { formatResult } from '../../model/format';
import type { AnalysisResult, Id } from '../../model/types';
import { allStyles, applyStyle, deleteStyle, saveStyle, styleFromGraph, type GraphStyle } from '../../graph/styles';
import { runOnce } from '../../stats/engine';
import { SpecChart, type SpecChartData } from '../../graph/ResultCharts';
import { Sel } from './controls';

type Design = 'ttest2' | 'paired' | 'onemean' | 'anova1' | 'prop2' | 'oneprop' | 'regress' | 'logrank' | 'corr' | 'mcnemar' | 'rmanova' | 'rm2' | 'surv';
const DESIGNS: { id: Design; label: string }[] = [
  { id: 'ttest2', label: 'Unpaired t test (two groups)' },
  { id: 'paired', label: 'Paired t test' },
  { id: 'onemean', label: 'One group against a known value' },
  { id: 'anova1', label: 'One-way ANOVA' },
  { id: 'prop2', label: 'Compare two proportions' },
  { id: 'oneprop', label: 'One proportion against a known value' },
  { id: 'regress', label: 'Predictors added to a regression' },
  { id: 'logrank', label: 'Survival: logrank test' },
  { id: 'corr', label: 'Correlation (Pearson r)' },
  { id: 'mcnemar', label: 'Paired proportions (McNemar)' },
  { id: 'rmanova', label: 'Repeated measures, one group' },
  { id: 'rm2', label: 'Two groups, repeated readings' },
  { id: 'surv', label: 'Survival: median, accrual, follow-up' },
];

/** Power and sample size calculator (Analyze menu). */
export function PowerDialog() {
  const [p, setP] = useState<Record<string, string | number>>({ design: 'ttest2', find: 'n', alpha: 0.05, tails: 2, power: 0.8, n: 20, delta: 5, sd: 10, means: '10, 12, 15', p1: 0.2, p2: 0.35, p0: 0.5, f2: 0.15, tested: 1, predictors: 1, dropout: 0, hr: 0.5, pevent: 0.6, r: 0.3, p10: 0.2, p01: 0.08, rho: 0.5, eps: 1, reps: 3, median: 12, accrual: 12, follow: 12, ratio: 1, rmmeans: '10, 12, 13, 13' });
  const [res, setRes] = useState<AnalysisResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const set = (patch: Record<string, string | number>) => setP((q) => ({ ...q, ...patch }));
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      runOnce('power', {}, p)
        .then((r) => live && (setRes(r), setErr(null)))
        .catch((e: Error) => live && (setErr(e.message), setRes(null)));
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [p]);
  const num = (k: string, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <input className={`inp sm pw-${k}`} value={String(p[k] ?? '')} onChange={(e) => set({ [k]: e.target.value })} />
    </Field>
  );
  const d = p.design as Design;
  const [tabIdx, setTabIdx] = useState(0);
  const tab = res?.tabs[Math.min(tabIdx, (res?.tabs.length ?? 1) - 1)];
  const copy = () => {
    if (!tab) return;
    const text = tab.rows.map((r) => [r.label, ...r.cells.map((c, j) => formatResult(r, c, j))].join('\t')).join('\n');
    navigator.clipboard?.writeText(text).catch(() => {});
  };
  return (
    <Modal title="Power and Sample Size" onOk={closeDialog} onCancel={closeDialog} okLabel="Close" width={820}>
      <div className="power-dlg">
        <div className="form">
          <Field label="Design">
            <Sel value={d} onChange={(v) => set({ design: v })} options={DESIGNS} />
          </Field>
          <div className="side-head">Find</div>
          <label className="radio-row">
            <input type="radio" name="pfind" checked={p.find === 'n'} onChange={() => set({ find: 'n' })} /> Sample size for a given power
          </label>
          <label className="radio-row">
            <input type="radio" name="pfind" className="pw-find-power" checked={p.find === 'power'} onChange={() => set({ find: 'power' })} /> Power for a given sample size
          </label>
          <label className="radio-row">
            <input type="radio" name="pfind" className="pw-find-effect" checked={p.find === 'effect'} onChange={() => set({ find: 'effect' })} /> The smallest effect a given sample size could see
          </label>
          {p.find !== 'power' && num('power', 'Power wanted (0 to 1)')}
          {p.find !== 'n' && num('n', d === 'paired' || d === 'mcnemar' ? 'Number of pairs' : d === 'corr' || d === 'rmanova' || d === 'onemean' || d === 'oneprop' || d === 'regress' ? 'Number of subjects' : d === 'surv' ? 'Subjects in the control group' : 'Subjects per group')}
          {num('alpha', 'Alpha')}
          {d !== 'anova1' && d !== 'rmanova' && (
            <Field label="Tails">
              <Sel value={Number(p.tails)} onChange={(v) => set({ tails: v })} options={[{ id: 2, label: 'Two-tailed' }, { id: 1, label: 'One-tailed' }]} />
            </Field>
          )}
          <div className="side-head">Effect to detect</div>
          {(d === 'ttest2' || d === 'paired') && (
            <>
              {num('delta', d === 'paired' ? 'Mean difference' : 'Difference between means')}
              {num('sd', d === 'paired' ? 'SD of the differences' : 'SD (each group)')}
            </>
          )}
          {d === 'anova1' && (
            <>
              {num('means', 'Group means', 'Separated by commas')}
              {num('sd', 'SD (each group)')}
            </>
          )}
          {d === 'prop2' && (
            <>
              {num('p1', 'Proportion in group 1 (0 to 1)')}
              {num('p2', 'Proportion in group 2 (0 to 1)')}
            </>
          )}
          {d === 'corr' && num('r', 'Correlation to detect (r)')}
          {d === 'mcnemar' && (
            <>
              {num('p10', 'Fraction of pairs positive, then negative')}
              {num('p01', 'Fraction of pairs negative, then positive')}
            </>
          )}
          {d === 'rmanova' && (
            <>
              {num('rmmeans', 'Mean at each time', 'Separated by commas')}
              {num('sd', 'SD at each time')}
              {num('rho', 'Correlation between readings of one subject')}
              {num('eps', 'Sphericity epsilon (1 if unsure)')}
            </>
          )}
          {d === 'rm2' && (
            <>
              {num('delta', 'Difference between group means')}
              {num('sd', 'SD of one reading')}
              {num('reps', 'Readings per subject')}
              {num('rho', 'Correlation between readings of one subject')}
            </>
          )}
          {d === 'surv' && (
            <>
              {num('median', 'Median survival, control group')}
              {num('hr', 'Hazard ratio (other ÷ control)')}
              {num('accrual', 'Accrual time (same units)')}
              {num('follow', 'Extra follow-up after accrual')}
              {num('ratio', 'Allocation: other group per control')}
            </>
          )}
          {d === 'logrank' && (
            <>
              {num('hr', 'Hazard ratio')}
              {num('pevent', 'Fraction of subjects with an event (0 to 1)')}
            </>
          )}
          {d === 'onemean' && (
            <>
              {num('delta', 'Difference from the known value')}
              {num('sd', 'SD')}
            </>
          )}
          {d === 'oneprop' && (
            <>
              {num('p0', 'The known proportion (0 to 1)')}
              {num('p1', 'The proportion to detect (0 to 1)')}
            </>
          )}
          {d === 'regress' && (
            <>
              {num('f2', 'Effect size f² of the predictors tested', '0.02 small, 0.15 medium, 0.35 large')}
              {num('tested', 'Predictors being tested')}
              {num('predictors', 'Predictors in the whole model')}
            </>
          )}
          {(d === 'ttest2' || d === 'prop2' || d === 'rm2') && num('ratio', 'Second group, as a multiple of the first', '1 for equal groups')}
          {p.find === 'n' && num('dropout', 'Dropout allowed for (%)', 'Added to what must be recruited')}
        </div>
        <div className="power-out">
          {err && <p className="warn-text">{err}</p>}
          {res && res.tabs.length > 1 && (
            <div className="tab-list pw-tabs">
              {res.tabs.map((t, i) => (
                <button key={t.title} role="tab" aria-selected={i === Math.min(tabIdx, res.tabs.length - 1)} className={`tab ${i === Math.min(tabIdx, res.tabs.length - 1) ? 'on' : ''}`} onClick={() => setTabIdx(i)}>
                  {t.title}
                </button>
              ))}
            </div>
          )}
          {tab && (
            <>
              <table className="res-table power-table">
                {tab.columns.filter(Boolean).length > 1 && (
                  <thead>
                    <tr>
                      {tab.columns.map((c, i) => (
                        <th key={i} scope="col">{c}</th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {tab.rows.map((r, i) =>
                    r.section ? (
                      <tr key={i} className="sec">
                        <td colSpan={2}>{r.label}</td>
                      </tr>
                    ) : (
                      <tr key={i}>
                        <td>{r.label}</td>
                        {(r.cells.length ? r.cells : ['']).map((c, j) => (
                          <td key={j} className="num">{c === '' ? '' : formatResult(r, c, j)}</td>
                        ))}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
              {tab.chart && <SpecChart spec={tab.chart as unknown as SpecChartData} xTitle={d === 'paired' ? 'Number of pairs' : 'Subjects per group'} />}
              <button className="btn" onClick={copy}>
                Copy results
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Graph styles: save the look of a graph under a name, and apply a saved or built-in style. */
export function GraphStylesDialog({ graphId }: { graphId: Id }) {
  const graphs = useStore((s) => s.project.graphs);
  const graph = graphs[graphId];
  const [list, setList] = useState<GraphStyle[]>(() => allStyles());
  const [sel, setSel] = useState<string>(() => list[0]?.id ?? '');
  const [name, setName] = useState('');
  const [scope, setScope] = useState<'this' | 'all'>('this');
  if (!graph) return null;
  const chosen = list.find((s) => s.id === sel);
  const apply = () => {
    if (!chosen) return;
    const ids = scope === 'all' ? Object.keys(graphs) : [graphId];
    edit(`Apply style ${chosen.name}`, (p) => {
      for (const id of ids) if (p.graphs[id]) applyStyle(p.graphs[id], chosen);
    });
    showToast(`Applied "${chosen.name}" to ${ids.length === 1 ? 'this graph' : `${ids.length} graphs`}.`);
    closeDialog();
  };
  const save = () => {
    const nm = name.trim();
    if (!nm) return;
    const st = styleFromGraph(graph, nm);
    saveStyle(st);
    const next = allStyles();
    setList(next);
    setSel(next.find((s) => s.name === nm)?.id ?? st.id);
    setName('');
    showToast(`Saved the look of "${graph.name}" as "${nm}".`);
  };
  return (
    <Modal title="Graph Styles" onCancel={closeDialog} onOk={apply} okLabel="Apply" okDisabled={!chosen} width={560}>
      <div className="styles-dlg">
        <div className="side-head">Styles</div>
        <div className="style-list">
          {list.map((s) => (
            <label key={s.id} className={`style-row ${s.id === sel ? 'on' : ''}`}>
              <input type="radio" name="gstyle" checked={s.id === sel} onChange={() => setSel(s.id)} />
              <span className="style-swatches">
                {(s.formats ?? []).slice(0, 4).map((f, i) => (
                  <i key={i} style={{ background: f.barFill ?? f.color ?? '#999', borderColor: f.barBorder ?? f.color ?? '#333' }} />
                ))}
              </span>
              <span className="style-name">{s.name}</span>
              <span className="muted small">{s.builtIn ? 'built in' : 'saved'}</span>
              {!s.builtIn && (
                <button
                  className="btn small style-del"
                  onClick={(e) => {
                    e.preventDefault();
                    deleteStyle(s.id);
                    const next = allStyles();
                    setList(next);
                    if (sel === s.id) setSel(next[0]?.id ?? '');
                  }}
                >
                  Delete
                </button>
              )}
            </label>
          ))}
        </div>
        <label className="radio-row">
          <input type="radio" checked={scope === 'this'} onChange={() => setScope('this')} /> Apply to this graph
        </label>
        <label className="radio-row">
          <input type="radio" className="style-all" checked={scope === 'all'} onChange={() => setScope('all')} /> Apply to every graph in the project ({Object.keys(graphs).length})
        </label>
        <p className="muted small">A style changes fonts, text sizes, frame, gridlines, axis appearance and the colors and symbols of data sets. Data, titles, axis ranges and graph size stay as they are.</p>
        <div className="side-head">Save this graph's look</div>
        <div className="radio-row">
          <input className="inp style-name-inp" placeholder="Style name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
          <button className="btn style-save" disabled={!name.trim()} onClick={save}>
            Save Style
          </button>
        </div>
      </div>
    </Modal>
  );
}
