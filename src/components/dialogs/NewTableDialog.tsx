import { useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog } from '../../model/store';
import { SAMPLE_GRAPH, MULTIVAR_SAMPLES, NESTED_SAMPLES, makeMultivarTable, makeNestedTable, CONTINGENCY_SAMPLES, GROUPED_SAMPLES, PARTS_SAMPLES, makePartsTable, SAMPLES, SURVIVAL_SAMPLES, XY_SAMPLES, makeContingencyTable, makeGroupedTable, makeSurvivalTable, makeTable, makeXYTable, Y_FORMAT_LABELS } from '../../model/table';
import type { YFormat } from '../../model/types';
import { addTable, uniqueName } from '../../actions';

type Kind = 'column' | 'xy' | 'grouped' | 'contingency' | 'survival' | 'parts' | 'multivar' | 'nested';

const KINDS = [
  { id: 'column', label: 'Column', ready: true, about: 'One group per column. Compare groups with t tests and ANOVA.' },
  { id: 'xy', label: 'XY', ready: true, about: 'Each point has an X and a Y value. Regression, curve fitting and correlation.' },
  { id: 'grouped', label: 'Grouped', ready: true, about: 'Two factors: rows and data sets. Two-way ANOVA and multiple t tests.' },
  { id: 'multivar', label: 'Multiple variables', ready: true, about: 'Each row is one case and each column one variable. Correlation matrix, multiple regression, PCA.' },
  { id: 'survival', label: 'Survival', ready: true, about: 'Time to an event for each subject. Kaplan-Meier curves and logrank test.' },
  { id: 'contingency', label: 'Contingency', ready: true, about: "Counts of subjects in each group with each outcome. Chi-square and Fisher's exact test." },
  { id: 'nested', label: 'Nested', ready: true, about: 'Several values from each subject, several subjects per treatment. Nested t test and nested ANOVA.' },
  { id: 'parts', label: 'Parts of a total', ready: true, about: 'Parts that add up to a whole. Pie and donut charts, percent of total.' },
];

export function NewTableDialog() {
  const [kind, setKind] = useState<Kind>('column');
  const [mode, setMode] = useState<'empty' | 'sample'>('empty');
  const [fmt, setFmt] = useState<YFormat>('raw');
  const [reps, setReps] = useState(1);
  const [xErr, setXErr] = useState(false);
  const [sample, setSample] = useState(SAMPLES[1].id);
  const samplesFor = (k: Kind) => (k === 'xy' ? XY_SAMPLES : k === 'grouped' ? GROUPED_SAMPLES : k === 'contingency' ? CONTINGENCY_SAMPLES : k === 'survival' ? SURVIVAL_SAMPLES : k === 'parts' ? PARTS_SAMPLES : k === 'nested' ? NESTED_SAMPLES : k === 'multivar' ? MULTIVAR_SAMPLES : SAMPLES.filter((s) => s.id !== 'empty'));
  const samples = samplesFor(kind);

  const pickKind = (k: Kind) => {
    setKind(k);
    setSample(samplesFor(k)[0].id);
    if (k === 'grouped' && reps === 1) setReps(3);
  };

  const create = () => {
    if (mode === 'sample') {
      const t = samples.find((s) => s.id === sample)!.build();
      t.name = uniqueName(t.name);
      addTable(t, SAMPLE_GRAPH[sample]);
    } else if (kind === 'contingency') {
      addTable(makeContingencyTable(uniqueName('Contingency 1'), ['Group 1', 'Group 2'], null));
    } else if (kind === 'nested') {
      addTable(makeNestedTable(uniqueName('Nested 1'), null, reps > 1 ? reps : 3));
    } else if (kind === 'multivar') {
      addTable(makeMultivarTable(uniqueName('Multiple variables 1'), null));
    } else if (kind === 'parts') {
      addTable(makePartsTable(uniqueName('Parts of a total 1'), [], null));
    } else if (kind === 'survival') {
      addTable(makeSurvivalTable(uniqueName('Survival 1'), null));
    } else if (kind === 'grouped') {
      addTable(makeGroupedTable(uniqueName('Grouped data 1'), fmt, fmt === 'raw' ? reps : 1, [], null));
    } else if (kind === 'xy') {
      const t = makeXYTable(uniqueName('XY data 1'), fmt, fmt === 'raw' ? reps : 1, [], null);
      if (xErr) t.xErr = [];
      addTable(t);
    } else {
      addTable(makeTable(uniqueName('Data 1'), fmt, null));
    }
    closeDialog();
  };

  return (
    <Modal title="New data table" onOk={create} onCancel={closeDialog} okLabel="Create" width={780}>
      <div className="newtable">
        <div className="kind-list">
          <div className="side-head">Table type</div>
          {KINDS.map((k) => (
            <button
              key={k.id}
              className={`kind ${k.id === kind ? 'on' : ''}`}
              disabled={!k.ready}
              onClick={() => k.ready && pickKind(k.id as Kind)}
              title={k.ready ? k.about : `${k.about} Coming in a later stage.`}
            >
              <span className="kind-name">{k.label}</span>
              {!k.ready && <span className="soon">later</span>}
            </button>
          ))}
        </div>
        <div className="kind-detail">
          <h3>{kind === 'xy' ? 'XY table' : kind === 'grouped' ? 'Grouped table' : kind === 'contingency' ? 'Contingency table' : kind === 'survival' ? 'Survival table' : kind === 'parts' ? 'Parts of whole table' : kind === 'nested' ? 'Nested table' : kind === 'multivar' ? 'Multiple variables table' : 'Column table'}</h3>
          <p className="muted">
            {kind === 'nested'
              ? 'Each data set is one treatment and each subcolumn one subject (a culture, an animal, a tank). Enter the replicate values of each subject down its subcolumn. Nested analyses treat the subjects as a random factor.'
              : kind === 'multivar'
              ? 'Each row is one case (a subject or a sample) and each column one variable. Use it to correlate many variables, predict one variable from others, or reduce them with principal components.'
              : kind === 'parts'
              ? 'Each row is one part (name it in the row title) and each column a whole. The parts are shown as a pie or donut chart and as fractions of the total.'
              : kind === 'contingency'
              ? 'Counts, not values: each row is a group (exposure or treatment) and each column an outcome. Enter how many subjects fall in each cell.'
              : kind === 'survival'
                ? 'One row per subject. X is the time from the start to the event (death, relapse) or to the last time the subject was seen. In the group\'s column enter 1 for an event or 0 for censored. The analysis and graph are made for you.'
                : kind === 'xy'
              ? 'One X column and one or more Y data sets. Use it for standard curves, dose-response, time courses and correlation.'
              : kind === 'grouped'
                ? 'Two grouping factors: each row is a level of one factor (name it in the row title) and each data set a level of the other. Replicates go side by side.'
                : 'Each column is one group, with one value per row. Use it to describe groups and compare them.'}
          </p>
          <div className="radio-row">
            <label>
              <input type="radio" checked={mode === 'empty'} onChange={() => setMode('empty')} /> Enter or paste my own data
            </label>
          </div>
          {mode === 'empty' && kind === 'nested' && (
            <div className="indent">
              <label className="radio-row">
                Subjects per treatment:&nbsp;
                <select className="inp" value={reps > 1 ? reps : 3} onChange={(e) => setReps(Number(e.target.value))} style={{ width: 80 }}>
                  {[2, 3, 4, 5, 6, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {mode === 'empty' && kind === 'xy' && (
            <div className="indent">
              <div className="side-head">X values</div>
              <label className="radio-row">
                <input type="radio" name="xfmt" checked={!xErr} onChange={() => setXErr(false)} /> Numbers
              </label>
              <label className="radio-row">
                <input type="radio" name="xfmt" className="new-x-err" checked={xErr} onChange={() => setXErr(true)} /> Numbers with error values to plot horizontal error bars
              </label>
              <div className="side-head">Y values</div>
            </div>
          )}
          {mode === 'empty' && (kind === 'column' || kind === 'xy' || kind === 'grouped') && (
            <div className="indent">
              <label className="radio-row">
                <input type="radio" name="fmt" checked={fmt === 'raw'} onChange={() => setFmt('raw')} />{' '}
                {kind === 'xy' ? 'Enter Y values: one per point, or replicates side by side' : kind === 'grouped' ? 'Enter replicate values side by side' : Y_FORMAT_LABELS.raw}
              </label>
              <label className="radio-row">
                <input type="radio" name="fmt" checked={fmt !== 'raw'} onChange={() => setFmt(fmt === 'raw' ? 'meanSDN' : fmt)} /> Enter and plot error values already calculated elsewhere
              </label>
              {fmt !== 'raw' && (
                <label className="radio-row indent">
                  Enter:&nbsp;
                  <select className="inp new-fmt" value={fmt} onChange={(e) => setFmt(e.target.value as YFormat)}>
                    {(Object.keys(Y_FORMAT_LABELS) as YFormat[])
                      .filter((f) => f !== 'raw')
                      .map((f) => (
                        <option key={f} value={f}>
                          {Y_FORMAT_LABELS[f].replace(/^Enter /, '').replace(/^./, (c) => c.toUpperCase())}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {kind !== 'column' && fmt === 'raw' && (
                <label className="radio-row">
                  {kind === 'xy' ? 'Replicate Y values per X:' : 'Replicates per cell:'}&nbsp;
                  <select className="inp" value={reps} onChange={(e) => setReps(Number(e.target.value))} style={{ width: 80 }}>
                    {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          <div className="radio-row">
            <label>
              <input type="radio" checked={mode === 'sample'} onChange={() => setMode('sample')} /> Start with sample data
            </label>
          </div>
          {mode === 'sample' && (
            <div className="indent">
              {samples.map((s) => (
                <label key={s.id} className="radio-row sample">
                  <input type="radio" name="sample" checked={sample === s.id} onChange={() => setSample(s.id)} />
                  <span>
                    <strong>{s.label}</strong>
                    <br />
                    <span className="muted">{s.description}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
