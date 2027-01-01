import { describe, expect, it } from 'vitest';
import { quickTransform } from './quickTransform';
import { makeTable } from './table';

describe('quick transforms', () => {
  const t = makeTable('A', 'raw', [{ title: 'X', values: [[1, 10, 100, 0, null, 10]] }]);
  t.dataSets[0].excluded = ['0:2'];
  it('takes logs and leaves impossible values blank', () => {
    const { table, skipped } = quickTransform(t, 'log10');
    expect(table.dataSets[0].sub[0].slice(0, 6)).toEqual([0, 1, 2, null, null, 1]);
    expect(skipped).toBe(1);
    expect(table.dataSets[0].excluded).toEqual(['0:2']);
    expect(table.name).toBe('A (log10)');
  });
  it('ranks each column with ties averaged, leaving excluded values as they were', () => {
    const { table } = quickTransform(t, 'rank');
    expect(table.dataSets[0].sub[0].slice(0, 6)).toEqual([2, 3.5, 100, 1, null, 3.5]);
  });
  it('normalizes each column from 0 to 100', () => {
    const { table } = quickTransform(t, 'normalize');
    expect(table.dataSets[0].sub[0][1]).toBe(100);
    expect(table.dataSets[0].sub[0][3]).toBe(0);
  });
});
