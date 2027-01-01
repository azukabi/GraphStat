import { describe, expect, it } from 'vitest';
import { columnsOf, groupsOf, statOf, summarise, summarySummary, summaryName, type SummariseOptions } from './summarise';
import { makeMultivarTable } from './table';

const source = makeMultivarTable('Readings', [
  { title: 'Treatment', values: ['Control', 'Drug', 'Control', 'Drug', 'Control', 'Drug', ''] },
  { title: 'Day', values: ['1', '1', '2', '2', '1', '1', '1'] },
  { title: 'Reading', values: [10, 20, 12, 26, 14, 23, 99] },
  { title: 'Weight', values: [1, 2, null, 4, 5, 6, 7] },
]);

const ids = columnsOf(source).map((c) => c.id);
const base = (patch: Partial<SummariseOptions> = {}): SummariseOptions => ({
  tableId: source.id, groupBy: [ids[0]], values: [ids[2]], stats: ['n', 'mean', 'sd'],
  order: 'label', dropBlankGroups: true, name: '', ...patch,
});

describe('group and summarise', () => {
  it('lists every column of the table with its title', () => {
    expect(columnsOf(source).map((c) => c.title)).toEqual(['Treatment', 'Day', 'Reading', 'Weight']);
  });

  it('puts the rows of each group together', () => {
    const g = groupsOf(source, base());
    expect(g.map((x) => x.keys[0])).toEqual(['Control', 'Drug']);
    expect(g[0].rows).toEqual([0, 2, 4]);
  });

  it('leaves out rows with no group name, unless asked to keep them', () => {
    expect(groupsOf(source, base()).length).toBe(2);
    expect(groupsOf(source, base({ dropBlankGroups: false })).length).toBe(3);
  });

  it('splits each group again when two columns are chosen', () => {
    const g = groupsOf(source, base({ groupBy: [ids[0], ids[1]] }));
    expect(g.map((x) => x.keys.join(' '))).toEqual(['Control 1', 'Control 2', 'Drug 1', 'Drug 2']);
  });

  it('makes one row per group and one column per statistic', () => {
    const t = summarise(source, base());
    expect(t.kind).toBe('multivar');
    expect(t.dataSets.map((d) => d.title)).toEqual(['Treatment', 'n', 'Mean', 'SD']);
    expect(t.dataSets[1].sub[0]).toEqual([3, 3]);
    expect(t.dataSets[2].sub[0]![0]).toBeCloseTo(12, 10);
    expect(t.dataSets[2].sub[0]![1]).toBeCloseTo(23, 10);
  });

  it('names the columns after the data when more than one column is summarised', () => {
    const t = summarise(source, base({ values: [ids[2], ids[3]], stats: ['mean'] }));
    expect(t.dataSets.map((d) => d.title)).toEqual(['Treatment', 'Reading: Mean', 'Weight: Mean']);
  });

  it('skips blank cells and counts them when asked', () => {
    const t = summarise(source, base({ values: [ids[3]], stats: ['n', 'blanks', 'mean'] }));
    expect(t.dataSets[1].sub[0]).toEqual([2, 3]);
    expect(t.dataSets[2].sub[0]).toEqual([1, 0]);
    expect(t.dataSets[3].sub[0]![0]).toBeCloseTo(3, 10);
  });

  it('works out every statistic it offers', () => {
    const v = [2, 4, 4, 4, 5, 5, 7, 9];
    expect(statOf('n', v)).toBe(8);
    expect(statOf('mean', v)).toBeCloseTo(5, 10);
    expect(statOf('sd', v)).toBeCloseTo(2.138089935, 6);
    expect(statOf('sem', v)!).toBeCloseTo(0.755928946, 6);
    expect(statOf('median', v)).toBeCloseTo(4.5, 10);
    expect(statOf('min', v)).toBe(2);
    expect(statOf('max', v)).toBe(9);
    expect(statOf('range', v)).toBe(7);
    expect(statOf('sum', v)).toBe(40);
    expect(statOf('cv', v)!).toBeCloseTo(42.7617987, 5);
    expect(statOf('geomean', v)!).toBeCloseTo(4.603215596, 6);
  });

  it('gives a 95% interval that widens as the group shrinks', () => {
    const wide = statOf('ci', [1, 2, 3])!;
    const narrow = statOf('ci', [1, 2, 3, 1, 2, 3, 1, 2, 3, 2])!;
    expect(wide).toBeGreaterThan(narrow);
  });

  it('returns nothing rather than a wrong number for an empty or impossible group', () => {
    expect(statOf('mean', [null, null])).toBeNull();
    expect(statOf('sd', [5])).toBeNull();
    expect(statOf('geomean', [-1, 2])).toBeNull();
    expect(statOf('n', [null, 3])).toBe(1);
  });

  it('can order the rows by size or by how many rows each group has', () => {
    const big = makeMultivarTable('Big', [
      { title: 'Group', values: ['a', 'b', 'b', 'c', 'c', 'c'] },
      { title: 'Value', values: [9, 5, 5, 1, 1, 1] },
    ]);
    const cols = columnsOf(big).map((c) => c.id);
    const o = (order: SummariseOptions['order']) =>
      groupsOf(big, { tableId: big.id, groupBy: [cols[0]], values: [cols[1]], stats: ['mean'], order, dropBlankGroups: true, name: '' }).map((g) => g.keys[0]);
    expect(o('label')).toEqual(['a', 'b', 'c']);
    expect(o('mean')).toEqual(['a', 'b', 'c']);
    expect(o('count')).toEqual(['c', 'b', 'a']);
  });

  it('names the new table after the table it came from, unless told otherwise', () => {
    expect(summaryName(source, base())).toBe('Readings by Treatment');
    expect(summaryName(source, base({ name: 'My summary' }))).toBe('My summary');
  });

  it('says what the new table will hold before it is made', () => {
    expect(summarySummary(source, base())).toBe('2 groups, 4 columns, from 6 rows.');
    expect(summarySummary(source, base({ groupBy: [] }))).toMatch(/group by/);
  });
});
