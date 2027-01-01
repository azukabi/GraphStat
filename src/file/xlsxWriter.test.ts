import { describe, expect, it } from 'vitest';
import { sheetNames, writeXlsx } from './xlsxWriter';
import { parseXlsx } from './importData';

describe('xlsx writer', () => {
  it('writes sheets that the importer reads back', () => {
    const bytes = writeXlsx([
      { name: 'Contents', rows: [['Analysis', 'Status'], ['t test of A', 'Exported']], bold: [0] },
      { name: 't test: A/B [1]', rows: [['P value', 0.0123], ['Mean <diff> & more', -1.5e-7], [null, 'x']] },
    ]);
    const back = parseXlsx(bytes);
    expect(back.map((s) => s.name)).toEqual(['Contents', 't test  A B  1']);
    expect(back[1].grid[0]).toEqual(['P value', '0.0123']);
    expect(back[1].grid[1][0]).toBe('Mean <diff> & more');
    expect(Number(back[1].grid[1][1])).toBeCloseTo(-1.5e-7, 12);
    expect(back[1].grid[2][1]).toBe('x');
  });
  it('makes sheet names short, legal and unique', () => {
    const n = sheetNames(['A'.repeat(40), 'A'.repeat(40), 'a'.repeat(40), '']);
    expect(n.every((x) => x.length <= 31)).toBe(true);
    expect(new Set(n.map((x) => x.toLowerCase())).size).toBe(4);
    expect(n[3]).toBe('Sheet');
  });
});
