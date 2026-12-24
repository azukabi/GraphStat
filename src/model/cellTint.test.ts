import { describe, expect, it } from 'vitest';
import { DEFAULT_TINT, cellTint, tintColor, tintInk, tintLegend, tintScales, tintSummary } from './cellTint';
import type { DataTable } from './types';

function table(sets: number[][][]): DataTable {
  return {
    id: 't', name: 'T', kind: 'column', yFormat: 'mean',
    rowCount: Math.max(...sets.map((s) => s[0].length)), rowTitles: [],
    dataSets: sets.map((sub, i) => ({ id: `d${i}`, title: `D${i}`, sub, excluded: [] })),
  } as unknown as DataTable;
}

describe('colouring cells by value', () => {
  it('runs from one end of the scale to the other', () => {
    expect(tintColor(0, 0, 10, 'heat')).toBe('rgb(37, 99, 235)');
    expect(tintColor(10, 0, 10, 'heat')).toBe('rgb(220, 38, 38)');
    expect(tintColor(5, 0, 10, 'heat')).toBe('rgb(255, 255, 255)');
  });

  it('keeps a value outside the ends at the nearest end', () => {
    expect(tintColor(-50, 0, 10, 'heat')).toBe(tintColor(0, 0, 10, 'heat'));
    expect(tintColor(99, 0, 10, 'heat')).toBe(tintColor(10, 0, 10, 'heat'));
  });

  it('writes in black on a pale colour and white on a dark one', () => {
    expect(tintInk('rgb(255, 255, 255)')).toBe('#0f172a');
    expect(tintInk('rgb(29, 78, 216)')).toBe('#ffffff');
  });

  it('puts the whole table on one scale by default', () => {
    const t = table([[[1, 2]], [[9, 10]]]);
    const s = tintScales(t, DEFAULT_TINT);
    expect(s.get('d0')).toEqual([1, 10]);
    expect(s.get('d1')).toEqual([1, 10]);
  });

  it('can give each data set its own scale', () => {
    const s = tintScales(table([[[1, 2]], [[9, 10]]]), { ...DEFAULT_TINT, scope: 'column' });
    expect(s.get('d0')).toEqual([1, 2]);
    expect(s.get('d1')).toEqual([9, 10]);
  });

  it('can ignore the furthest values at each end', () => {
    const many = [[Array.from({ length: 21 }, (_, i) => (i === 20 ? 1000 : i))]];
    const s = tintScales(table(many), { ...DEFAULT_TINT, trim: true });
    expect(s.get('d0')?.[1]).toBeLessThan(1000);
  });

  it('takes fixed ends when they are given', () => {
    const s = tintScales(table([[[1, 2, 3]]]), { ...DEFAULT_TINT, low: 0, high: 100 });
    expect(s.get('d0')).toEqual([0, 100]);
  });

  it('leaves blanks and text alone', () => {
    const s = tintScales(table([[[1, 10]]]), DEFAULT_TINT);
    expect(cellTint(null, 'd0', s, DEFAULT_TINT)).toBeUndefined();
    expect(cellTint(undefined, 'd0', s, DEFAULT_TINT)).toBeUndefined();
    expect(cellTint(5, 'd0', s, DEFAULT_TINT)).toBeDefined();
  });

  it('does nothing at all when it is turned off', () => {
    const off = { ...DEFAULT_TINT, on: false };
    expect(tintScales(table([[[1, 10]]]), off).size).toBe(0);
    expect(cellTint(5, 'd0', new Map(), off)).toBeUndefined();
    expect(tintSummary(table([[[1, 10]]]), off)).toBe('Cells are not coloured.');
  });

  it('leaves a table of one number alone, because there is no scale', () => {
    expect(tintScales(table([[[7]]]), DEFAULT_TINT).size).toBe(0);
  });

  it('shows five steps as a legend', () => {
    const l = tintLegend(table([[[0, 100]]]), DEFAULT_TINT);
    expect(l.map((s) => s.value)).toEqual([0, 25, 50, 75, 100]);
    expect(new Set(l.map((s) => s.colour)).size).toBe(5);
  });

  it('says in words what the colours mean', () => {
    expect(tintSummary(table([[[1, 10]]]), DEFAULT_TINT)).toContain('the whole table on one scale');
    expect(tintSummary(table([[[1, 10]]]), { ...DEFAULT_TINT, scope: 'column', trim: true })).toContain('ignoring the furthest 5%');
  });
});
