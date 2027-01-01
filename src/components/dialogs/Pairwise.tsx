import { useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, useStore } from '../../model/store';
import type { Id, StarOptions } from '../../model/types';
import { allComparisons, bracketLabel, starSources } from '../../graph/stars';
import { pValue } from '../../model/format';
import { ColorPick, P, Section, Sel, ThickSelect } from './controls';
import { GraphPreview, useGraphDraft } from './FormatGraph';

export const DEFAULT_STARS: StarOptions = { analysisId: null, show: 'significant', label: 'stars', fontSize: 14 };

const THRESHOLDS = [
  { id: -1, label: 'All comparisons' },
  { id: 0.1, label: 'P ≤ 0.1' },
  { id: 0.05, label: 'P ≤ 0.05' },
  { id: 0.01, label: 'P ≤ 0.01' },
  { id: 0.001, label: 'P ≤ 0.001' },
  { id: 0.0001, label: 'P ≤ 0.0001' },
];

function BracketIcon({ style }: { style: NonNullable<StarOptions['style']> }) {
  const d = style === 'line' ? 'M6,12H42' : style === 'lineTicks' ? 'M6,9V15M6,12H42M42,9V15' : 'M6,18V10H42V18';
  return (
    <svg width="48" height="22" aria-hidden>
      <path d={d} fill="none" stroke="#222" strokeWidth={1.5} />
      <text x={24} y={7} textAnchor="middle" fontSize={8}>
        **
      </text>
    </svg>
  );
}

export function PairwiseDialog({ graphId, tab: initial }: { graphId: Id; tab?: 'appearance' | 'comparisons' }) {
  const { draft, setDraft, apply, table } = useGraphDraft(graphId);
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  const [tab, setTab] = useState<'appearance' | 'comparisons'>(initial ?? 'appearance');
  if (!table) return null;
  const st: StarOptions = draft.stars ?? { ...DEFAULT_STARS, analysisId: starSources(project, draft)[0]?.id ?? null };
  const set = (patch: Partial<StarOptions>) => setDraft({ ...draft, stars: { ...st, ...patch } });
  const sources = starSources(project, draft);
  const comps = allComparisons(project, results, st.analysisId);
  const hidden = new Set(st.hidden ?? []);
  const sampleP = 0.0032;
  return (
    <Modal
      title="Pairwise Comparison Brackets"
      onOk={() => {
        apply('Format pairwise comparisons');
        closeDialog();
      }}
      onApply={() => apply('Format pairwise comparisons')}
      onCancel={closeDialog}
      width={1000}
    >
      <div className="fmt-layout">
        <div className="fmt-controls">
          <div className="pg" style={{ marginBottom: 8 }}>
            <P label="Analysis:" wide>
              <Sel className="inp" value={st.analysisId ?? ''} onChange={(v) => set({ analysisId: v || null, hidden: [] })} options={[{ id: '', label: 'None (no pairwise comparisons)' }, ...sources.map((a) => ({ id: a.id, label: a.name }))]} />
            </P>
          </div>
          {sources.length === 0 && <p className="muted small">Analyze this table with a t test or one-way ANOVA first (Analyze menu). Its comparisons can then be drawn on the graph.</p>}
          <div className="tab-list" role="tablist">
            <button role="tab" aria-selected={tab === 'appearance'} className={`tab ${tab === 'appearance' ? 'on' : ''}`} onClick={() => setTab('appearance')}>
              Appearance
            </button>
            <button role="tab" aria-selected={tab === 'comparisons'} className={`tab ${tab === 'comparisons' ? 'on' : ''}`} onClick={() => setTab('comparisons')}>
              Comparisons on Graph
            </button>
          </div>
          {tab === 'appearance' ? (
            <div className="pform">
              <Section title="Show results as">
                <div className="radios">
                  <label className="check-row">
                    <input type="radio" checked={st.label === 'p'} onChange={() => set({ label: 'p' })} /> Numeric P values
                  </label>
                  <label className="check-row">
                    <input type="radio" checked={st.label !== 'p' && st.label !== 'letters'} onChange={() => set({ label: 'stars' })} /> Asterisks (* P ≤ 0.05, ** ≤ 0.01, *** ≤ 0.001, **** ≤ 0.0001)
                  </label>
                  <label className="check-row">
                    <input type="radio" className="stars-letters" checked={st.label === 'letters'} onChange={() => set({ label: 'letters' })} /> Letters above the groups (a, b, ab): groups that share a letter do not differ
                  </label>
                </div>
                <div className="pg">
                  <P label="Prefix:">
                    <Sel value={st.prefix ?? 'P='} disabled={st.label !== 'p'} onChange={(v) => set({ prefix: v })} options={[{ id: 'P=', label: 'P=' }, { id: 'p=', label: 'p=' }, { id: 'P ', label: 'P' }, { id: 'none', label: 'None' }]} />
                  </P>
                  <P label="Decimals:">
                    <Sel value={st.decimals ?? -1} disabled={st.label !== 'p'} onChange={(v) => set({ decimals: v < 0 ? null : v })} options={[{ id: -1, label: 'Auto' }, ...[2, 3, 4].map((d) => ({ id: d, label: String(d) }))]} />
                  </P>
                  <P label="Also show:">
                    <Sel
                      className="inp sm stars-effect"
                      value={st.effect ?? 'none'}
                      onChange={(v) => set({ effect: v })}
                      options={[
                        { id: 'none', label: 'Nothing else' },
                        { id: 'd', label: "Effect size (Cohen's d)" },
                        { id: 'diff', label: 'Difference between means (Δ)' },
                      ]}
                    />
                  </P>
                  <P label="Example:">
                    <span className="example">{bracketLabel(st, sampleP)}</span>
                  </P>
                </div>
              </Section>
              <Section title="Which comparisons">
                <div className="pg">
                  <P label="Show:" wide>
                    <Sel className="inp sm stars-show" value={st.show} onChange={(v) => set({ show: v })} options={[{ id: 'significant', label: 'Only statistically significant ones' }, { id: 'all', label: 'All, labelling the others "ns"' }]} />
                  </P>
                  <P label="Threshold:">
                    <Sel value={st.threshold ?? -1} onChange={(v) => set({ threshold: v < 0 ? null : v })} options={THRESHOLDS} />
                  </P>
                </div>
              </Section>
              <Section title="Lines">
                <div className="bracket-styles">
                  {(['bracket', 'lineTicks', 'line'] as const).map((s) => (
                    <button key={s} className={`cgt-icon ${(st.style ?? 'bracket') === s ? 'on' : ''}`} onClick={() => set({ style: s })} aria-label={s}>
                      <BracketIcon style={s} />
                    </button>
                  ))}
                </div>
                <div className="pg">
                  <P label="Thickness:">
                    <ThickSelect value={st.lineWidth ?? 1.2} onChange={(v) => set({ lineWidth: v })} />
                  </P>
                  <P label="Color:">
                    <ColorPick value={st.color ?? '#222222'} onChange={(c) => set({ color: c })} />
                  </P>
                  <P label="Distance from data:">
                    <Sel value={st.distance ?? 8} onChange={(v) => set({ distance: v })} options={[2, 4, 8, 12, 16, 24].map((v) => ({ id: v, label: `${v} px` }))} />
                  </P>
                </div>
                <p className="muted small">
                  A bracket can be dragged on the graph with the Select tool, to clear a tall bar or a label.
                  {Object.keys(st.moved ?? {}).length > 0 && (
                    <>
                      {' '}
                      <button className="btn sm star-reset" onClick={() => set({ moved: {} })}>
                        Put them all back
                      </button>
                    </>
                  )}
                </p>
              </Section>
              <Section title="Text">
                <div className="pg">
                  <P label="Font size:">
                    <Sel value={st.fontSize} onChange={(v) => set({ fontSize: v })} options={[8, 9, 10, 11, 12, 14, 16, 18, 20, 24].map((v) => ({ id: v, label: `${v} pt` }))} />
                  </P>
                </div>
              </Section>
            </div>
          ) : (
            <div className="pform">
              <p className="muted small">Choose which comparisons to draw. The P value of each comes from the analysis.</p>
              <div className="comp-list">
                {comps.map((c) => (
                  <label key={c.key} className="check-row">
                    <input
                      type="checkbox"
                      checked={!hidden.has(c.key)}
                      onChange={(e) => {
                        const next = new Set(hidden);
                        if (e.target.checked) next.delete(c.key);
                        else next.add(c.key);
                        set({ hidden: [...next] });
                      }}
                    />
                    {c.label} <span className="muted">P = {c.p === null || c.p === undefined ? '—' : pValue(c.p)}</span>
                  </label>
                ))}
                {!comps.length && <p className="muted small">No comparisons yet. Pick an analysis above, and wait for it to finish calculating.</p>}
              </div>
              <div className="row-fields">
                <button className="btn small" onClick={() => set({ hidden: [] })}>
                  Select All
                </button>
                <button className="btn small" onClick={() => set({ hidden: comps.map((c) => c.key) })}>
                  Deselect All
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="fmt-preview">
          <div className="side-head">Preview</div>
          <GraphPreview graph={{ ...draft, stars: st }} table={table} />
        </div>
      </div>
    </Modal>
  );
}
