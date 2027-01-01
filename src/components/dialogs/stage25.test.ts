import { describe, expect, it } from 'vitest';
import { bandValues, buildAssayTable, colsFromText, laneGroups } from './Stage25';

describe('lab assistant paste helpers', () => {
  it('reads ImageJ results: the Area column, or the last number', () => {
    expect(bandValues(' \tArea\tMean\n1\t1520.5\t40\n2\t1610\t41\n')).toEqual([1520.5, 1610]);
    expect(bandValues('1\t900\n2\t950')).toEqual([900, 950]);
  });
  it('expands lane groups and repeats a short list', () => {
    expect(laneGroups('Control x2, Drug x2', 4)).toEqual(['Control', 'Control', 'Drug', 'Drug']);
    expect(laneGroups('A\nB', 4)).toEqual(['A', 'B', 'A', 'B']);
  });
  it('keeps text roles as words', () => {
    const cols = colsFromText('Blot\tGroup\tTarget\n1\tControl\t10\n2\tDrug\t12', true);
    expect(cols.map((c) => c.title)).toEqual(['Blot', 'Group', 'Target']);
    const t = buildAssayTable('X', cols, ['Blot']);
    expect(t.dataSets[0].text).toEqual(['1', '2']);
    expect(t.dataSets[2].sub[0].slice(0, 2)).toEqual([10, 12]);
  });
});
