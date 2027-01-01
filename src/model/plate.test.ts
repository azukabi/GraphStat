import { describe, expect, it } from 'vitest';
import { groupPlate, plateTable, splitGrid, stripPlateHeaders } from './plate';

const header = ['', ...Array.from({ length: 12 }, (_, i) => String(i + 1))].join('\t');
const rows = 'ABCDEFGH'.split('');

function plate(cell: (r: number, c: number) => string, withHeaders = true) {
  const body = rows.map((letter, r) => [...(withHeaders ? [letter] : []), ...Array.from({ length: 12 }, (_, c) => cell(r, c))].join('\t'));
  return (withHeaders ? [header, ...body] : body).join('\n');
}

describe('plate layouts', () => {
  it('splits and strips row letters and column numbers', () => {
    const g = stripPlateHeaders(splitGrid(plate((r, c) => String(r * 12 + c))));
    expect(g.length).toBe(8);
    expect(g[0].length).toBe(12);
    expect(g[1][0]).toBe('12');
  });

  it('groups wells by label and subtracts the blank mean', () => {
    const values = plate((r, c) => String(c < 3 ? 0.1 + r * 0.01 : 1 + c / 10));
    const labels = plate((r, c) => (r > 1 ? '' : c < 3 ? 'Blank' : c < 6 ? 'Low' : c < 9 ? 'High' : ''), false);
    const res = groupPlate(values, labels, { subtractBlank: true });
    expect(res.size).toBe(96);
    expect(res.blank).toBeCloseTo(0.105, 10);
    expect(res.groups.map((g) => g.label)).toEqual(['Low', 'High']);
    expect(res.groups[0].wells.slice(0, 3)).toEqual(['A4', 'A5', 'A6']);
    expect(res.groups[0].values[0]).toBeCloseTo(1.3 - 0.105, 10);
    const t = plateTable('Plate', res);
    expect(t.kind).toBe('column');
    expect(t.dataSets.map((d) => d.title)).toEqual(['Low', 'High']);
    expect(t.dataSets[1].sub[0].length).toBe(6);
  });

  it('counts labelled wells with no number', () => {
    const values = plate((r, c) => (r === 0 && c === 0 ? '' : '2'));
    const labels = plate((r) => (r === 0 ? 'X' : ''), false);
    const res = groupPlate(values, labels);
    expect(res.missing).toBe(1);
    expect(res.groups[0].values.length).toBe(11);
  });
});
