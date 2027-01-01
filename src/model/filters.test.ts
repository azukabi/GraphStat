import { describe, expect, it } from 'vitest';
import { applyFilter, filterCount, filterSummary, keptRows, type RowFilter } from './filters';
import { makeMultivarTable } from './table';

const t = makeMultivarTable('Trial', [
  { title: 'Site', values: ['North', 'South', 'North', 'South', 'North'] },
  { title: 'Age', values: [17, 24, 31, 19, 45] },
  { title: 'Score', values: [5, 8, null, 7, 9] },
]);
const [site, age] = t.dataSets.map((d) => d.id);

describe('row filters', () => {
  it('keeps the rows a word rule matches', () => {
    const f: RowFilter = { match: 'all', rules: [{ column: site, op: 'is', value: 'North' }] };
    expect(keptRows(t, f)).toEqual([0, 2, 4]);
  });

  it('matches words whatever the case, and can look for part of one', () => {
    expect(keptRows(t, { match: 'all', rules: [{ column: site, op: 'is', value: 'north' }] })).toEqual([0, 2, 4]);
    expect(keptRows(t, { match: 'all', rules: [{ column: site, op: 'contains', value: 'out' }] })).toEqual([1, 3]);
  });

  it('compares numbers, and takes a range', () => {
    expect(keptRows(t, { match: 'all', rules: [{ column: age, op: 'ge', value: 24 }] })).toEqual([1, 2, 4]);
    expect(keptRows(t, { match: 'all', rules: [{ column: age, op: 'between', value: 18, value2: 32 }] })).toEqual([1, 2, 3]);
  });

  it('joins rules with and, or with or', () => {
    const rules = [
      { column: site, op: 'is' as const, value: 'North' },
      { column: age, op: 'ge' as const, value: 18 },
    ];
    expect(keptRows(t, { match: 'all', rules })).toEqual([2, 4]);
    expect(keptRows(t, { match: 'any', rules })).toEqual([0, 1, 2, 3, 4]);
  });

  it('finds blank cells', () => {
    const score = t.dataSets[2].id;
    expect(keptRows(t, { match: 'all', rules: [{ column: score, op: 'blank' }] })).toEqual([2]);
    expect(keptRows(t, { match: 'all', rules: [{ column: score, op: 'notBlank' }] })).toEqual([0, 1, 3, 4]);
  });

  it('builds a table of the kept rows only, and counts them', () => {
    const f: RowFilter = { match: 'all', rules: [{ column: site, op: 'is', value: 'North' }] };
    const out = applyFilter(t, f);
    expect(out.rowCount).toBe(3);
    expect(out.dataSets[1].sub[0]).toEqual([17, 31, 45]);
    expect(out.dataSets[1].id).toBe(t.dataSets[1].id);
    expect(filterCount(t, f)).toEqual({ kept: 3, total: 5 });
  });

  it('gives back the same table object while nothing changes, so results are not recomputed', () => {
    const f: RowFilter = { match: 'all', rules: [{ column: site, op: 'is', value: 'North' }] };
    expect(applyFilter(t, f)).toBe(applyFilter(t, { ...f }));
  });

  it('leaves the table alone when no column is chosen', () => {
    expect(applyFilter(t, { match: 'all', rules: [{ column: '', op: 'is', value: 'x' }] })).toBe(t);
  });

  it('says in words what the filter does', () => {
    const f: RowFilter = { match: 'all', rules: [{ column: site, op: 'is', value: 'North' }, { column: age, op: 'ge', value: 18 }] };
    expect(filterSummary(t, f)).toBe('Site is North and Age is at least 18');
  });
});
