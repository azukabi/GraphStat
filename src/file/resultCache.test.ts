import { describe, expect, it } from 'vitest';
import { emptyProject, type ResultState } from '../model/store';
import { makeTable } from '../model/table';
import { analysisKey } from '../stats/engine';
import { deserialize, savedResults, serialize } from './io';
import type { AnalysisResult } from '../model/types';

const result = (p: number): AnalysisResult => ({ tabs: [{ title: 'Test', columns: ['', ''], rows: [{ label: 'P value', cells: [p] }] }], values: { p } });

function project() {
  const p = emptyProject();
  const t = makeTable('Heights', 'raw', [{ title: 'A', values: [[1, 2, 3]] }, { title: 'B', values: [[4, 5, 6]] }]);
  p.tables[t.id] = t;
  p.order.push(t.id);
  const a = { id: 'an1', name: 'Unpaired t test', type: 'ttest' as const, tableId: t.id, dataSetIds: t.dataSets.map((d) => d.id), params: {} };
  p.analyses[a.id] = a;
  p.order.push(a.id);
  return { p, t, a };
}

describe('results saved with the project', () => {
  it('are written into the file and read back with the inputs they came from', () => {
    const { p, t, a } = project();
    const results: Record<string, ResultState> = { [a.id]: { status: 'ok', result: result(0.03) } };
    const bytes = serialize(p, results);
    const back = savedResults(bytes);
    expect(Object.keys(back)).toEqual([a.id]);
    expect(back[a.id].key).toBe(analysisKey(t, a));
    expect(back[a.id].result.values).toEqual({ p: 0.03 });
    // The project itself still reads as before.
    expect(Object.keys(deserialize(bytes).analyses)).toEqual([a.id]);
  });

  it('leaves out results that failed or are still running, and old files have none', () => {
    const { p, a } = project();
    expect(savedResults(serialize(p, { [a.id]: { status: 'error', error: 'no' } }))).toEqual({});
    expect(savedResults(serialize(p, { [a.id]: { status: 'running' } }))).toEqual({});
    expect(savedResults(serialize(p))).toEqual({});
  });

  it('skips a result too big to be worth saving', () => {
    const { p, a } = project();
    const big: AnalysisResult = { tabs: [{ title: 'Big', columns: [''], rows: Array.from({ length: 40000 }, (_, i) => ({ label: `Row ${i}`, cells: [i] })) }] };
    expect(savedResults(serialize(p, { [a.id]: { status: 'ok', result: big } }))).toEqual({});
  });

  it('changes the key when the data changes, so the analysis runs again', () => {
    const { t, a } = project();
    const before = analysisKey(t, a);
    t.dataSets[0].sub[0][0] = 99;
    expect(analysisKey(t, a)).not.toBe(before);
  });
});
