import { describe, expect, it } from 'vitest';
import { applySteps } from './cleaning';
import { makeTable } from './table';

describe('cleaning steps', () => {
  it('applies steps in order to a copy', () => {
    const t = makeTable('Raw', 'raw', [
      { title: 'A', values: [[1, -999, 10, 100, null, 2, 3, 2.5]] },
      { title: 'B', values: [[4, 5, 6, null, null, 5.5, 4.5, 5]] },
    ]);
    const { table, changed } = applySteps(t, [{ kind: 'sentinel', value: -999 }, { kind: 'transform', fn: 'log10' }, { kind: 'round', decimals: 2 }, { kind: 'dropEmptyRows' }]);
    expect(t.dataSets[0].sub[0][1]).toBe(-999);
    expect(table.id).not.toBe(t.id);
    expect(table.name).toBe('Raw (cleaned)');
    expect(table.rowCount).toBe(7);
    expect(table.dataSets[0].sub[0].slice(0, 4)).toEqual([0, null, 1, 2]);
    expect(changed).toBeGreaterThan(0);
  });

  it('excludes far-out values without deleting them', () => {
    const t = makeTable('Raw', 'raw', [{ title: 'A', values: [[10, 11, 12, 10.5, 11.5, 60]] }]);
    const { table } = applySteps(t, [{ kind: 'outliers', k: 3 }]);
    expect(table.dataSets[0].excluded).toEqual(['0:5']);
    expect(table.dataSets[0].sub[0][5]).toBe(60);
  });
});
