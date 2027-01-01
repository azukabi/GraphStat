import { describe, expect, it } from 'vitest';
import { compare, diffText, fits, numbersOf, replaceData, snapshot } from './reanalyse';
import type { AnalysisResult, Analysis } from './types';
import { emptyProject } from './store';
import { makeTable } from './table';
import { newId } from './ids';
import type { ResultState } from './store';

const result = (p: number, diff: number): AnalysisResult =>
  ({
    tabs: [{ title: 'Unpaired t test', columns: ['', 'Value'], rows: [{ label: 'P value', cells: [p] }, { label: 'Difference', cells: [diff] }, { label: 'Test', cells: ['Welch'] }] }],
    values: { p },
  }) as unknown as AnalysisResult;

function project(res: AnalysisResult) {
  const p = emptyProject();
  const t = makeTable('Enzyme', 'raw', [{ title: 'Control', values: [[1, 2, 3]] }, { title: 'Treated', values: [[4, 5, 6]] }]);
  p.tables[t.id] = t;
  const a: Analysis = { id: newId(), name: 'Unpaired t test', type: 'ttest', tableId: t.id, dataSetIds: [], params: {} };
  p.analyses[a.id] = a;
  const results: Record<string, ResultState> = { [a.id]: { status: 'ok', result: res } };
  return { p, t, a, results };
}

describe('running the project again on new data', () => {
  it('picks up every number in a result, and skips the words', () => {
    const map = numbersOf('a1', 'Unpaired t test', result(0.004, 12.5));
    expect(map.size).toBe(2);
    expect([...map.values()].map((v) => v.row)).toEqual(['P value', 'Difference']);
  });

  it('says nothing changed when the numbers are the same', () => {
    const a = project(result(0.004, 12.5));
    const before = snapshot(a.p, a.results);
    const after = snapshot(a.p, { [a.a.id]: { status: 'ok', result: result(0.004, 12.5) } });
    const d = compare(before, after);
    expect(d.changed).toHaveLength(0);
    expect(d.same).toBe(2);
  });

  it('lists the numbers that moved, biggest change first', () => {
    const a = project(result(0.004, 12.5));
    const b = project(result(0.004, 25.0));
    // the same analysis id in both snapshots
    b.p.analyses = { [a.a.id]: { ...a.a } };
    const after = new Map([...snapshot(b.p, { [a.a.id]: { status: 'ok', result: result(0.02, 25.0) } })]);
    const d = compare(snapshot(a.p, a.results), after);
    expect(d.changed).toHaveLength(2);
    expect(d.changed[0].row).toBe('P value'); // 400% beats 100%
    expect(d.changed[0].before).toBe(0.004);
    expect(d.changed[0].after).toBe(0.02);
    expect(Math.round(d.changed[1].percent ?? 0)).toBe(100);
  });

  it('ignores a change far below the tolerance', () => {
    const a = project(result(0.004, 12.5));
    const after = snapshot(a.p, { [a.a.id]: { status: 'ok', result: result(0.004, 12.500000001) } });
    expect(compare(snapshot(a.p, a.results), after).changed).toHaveLength(0);
  });

  it('notices a number that has gone and one that is new', () => {
    const a = project(result(0.004, 12.5));
    const thin = { tabs: [{ title: 'Unpaired t test', columns: ['', 'Value'], rows: [{ label: 'P value', cells: [0.004] }, { label: 'Spread', cells: [3] }] }] } as unknown as AnalysisResult;
    const d = compare(snapshot(a.p, a.results), snapshot(a.p, { [a.a.id]: { status: 'ok', result: thin } }));
    expect(d.gone.map((g) => g.row)).toEqual(['Difference']);
    expect(d.added.map((g) => g.row)).toEqual(['Spread']);
  });

  it('judges whether a file fits the table it would replace', () => {
    const { t } = project(result(0.004, 12.5));
    expect(fits(t, 2, 20).note).toContain('the same shape');
    expect(fits(t, 3, 20).note).toContain('extra');
    expect(fits(t, 1, 20).note).toContain('missing');
    expect(fits(t, 0, 0).ok).toBe(false);
  });

  it('writes the changes out as text', () => {
    const a = project(result(0.004, 12.5));
    const after = snapshot(a.p, { [a.a.id]: { status: 'ok', result: result(0.02, 12.5) } });
    const text = diffText(compare(snapshot(a.p, a.results), after), 'Enzyme study');
    expect(text).toContain('What changed in Enzyme study');
    expect(text).toContain('P value');
    expect(text).toContain('1 numbers moved, 1 stayed the same');
  });
});

describe('putting the new data into the old table', () => {
  it('keeps the column ids and titles, and takes the new values', () => {
    const t = makeTable('Enzyme', 'raw', [{ title: 'Control', values: [[1, 2, 3]] }, { title: 'Treated', values: [[4, 5, 6]] }]);
    const fresh = makeTable('new', 'raw', [{ title: 'A', values: [[9, 8]] }, { title: 'B', values: [[7, 6]] }]);
    const out = replaceData(t, fresh);
    expect(out.dataSets[0].id).toBe(t.dataSets[0].id);
    expect(out.dataSets[0].title).toBe('Control');
    expect(out.dataSets[0].sub[0].slice(0, 2)).toEqual([9, 8]);
    expect(out.rowCount).toBe(2);
  });

  it('empties a column the new file does not have, and adds one it brings', () => {
    const t = makeTable('Enzyme', 'raw', [{ title: 'Control', values: [[1]] }, { title: 'Treated', values: [[4]] }]);
    const one = makeTable('new', 'raw', [{ title: 'A', values: [[9]] }]);
    expect(replaceData(t, one).dataSets[1].sub[0][0]).toBe(null);
    const three = makeTable('new', 'raw', [{ title: 'A', values: [[9]] }, { title: 'B', values: [[8]] }, { title: 'C', values: [[7]] }]);
    const wide = replaceData(t, three);
    expect(wide.dataSets).toHaveLength(3);
    expect(wide.dataSets[2].title).toBe('C');
  });
});
