import { describe, expect, it } from 'vitest';
import { gridPlacement, groupingColumns, sharedRange, tableForLevel, textLevels } from './smallMultiples';
import { makeMultivarTable } from './table';

const t = makeMultivarTable('Trial', [
  { title: 'Site', values: ['North', 'North', 'South', 'South', 'South'] },
  { title: 'Yield', values: [12, 14, 20, 22, 19] },
  { title: 'Plot', values: [1, 2, 3, 4, 5] },
]);

describe('small multiples', () => {
  it('finds the levels of a text column, in the order they appear', () => {
    expect(textLevels(t, t.dataSets[0].id)).toEqual(['North', 'South']);
  });

  it('offers only columns that could group the panels', () => {
    const cols = groupingColumns(t);
    expect(cols.map((c) => c.title)).toEqual(['Site']);
  });

  it('keeps only the rows of one level, and drops the grouping column', () => {
    const south = tableForLevel(t, t.dataSets[0].id, 'South', 'South');
    expect(south.rowCount).toBe(3);
    expect(south.dataSets.map((d) => d.title)).toEqual(['Yield', 'Plot']);
    expect(south.dataSets[0].sub[0]).toEqual([20, 22, 19]);
    expect(south.dataSets[0].id).not.toBe(t.dataSets[1].id);
  });

  it('lays the panels out across the page, left to right then down', () => {
    const p = gridPlacement(5, 2, 816, 1056);
    expect(p).toHaveLength(5);
    expect(p[0].y).toBe(p[1].y);
    expect(p[2].y).toBeGreaterThan(p[0].y);
    expect(p[0].x).toBeLessThan(p[1].x);
  });

  it('gives one range wide enough for every panel', () => {
    const a = tableForLevel(t, t.dataSets[0].id, 'North', 'North');
    const b = tableForLevel(t, t.dataSets[0].id, 'South', 'South');
    const r = sharedRange([a, b], new Set(['Plot']));
    expect(r).not.toBeNull();
    expect(r!.min).toBeLessThan(12);
    expect(r!.max).toBeGreaterThan(22);
  });
});
