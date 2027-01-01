import { describe, expect, it } from 'vitest';
import { binColumn, compileFormula, fillFormula, longToWide, mergeTables, newFormulaSet, refreshFormulas, wideToLong } from './dataTools';
import { makeMultivarTable, makeTable } from './table';

const people = () =>
  makeMultivarTable('People', [
    { title: 'ID', values: ['a', 'b', 'c', 'd'] },
    { title: 'Weight', values: [60, 82, 95, null] },
    { title: 'Height', values: [1.6, 1.8, 1.75, 1.7] },
    { title: 'Sex', values: ['F', 'M', 'M', 'F'] },
  ]);

describe('formula columns', () => {
  it('computes from other columns, with functions, text and blanks', () => {
    const t = people();
    const bmi = compileFormula('round([Weight] / Height^2, 1)', t);
    expect([0, 1, 2, 3].map(bmi)).toEqual([23.4, 25.3, 31, null]);
    const flag = compileFormula('if(Sex = "m", 1, 0) + row', t);
    expect([0, 1, 2, 3].map(flag)).toEqual([1, 3, 4, 4]);
    expect(compileFormula('ln(exp(2)) * 2 - -1', t)(0)).toBeCloseTo(5);
    expect(compileFormula('if(Weight > 80, "heavy", "light")', t)(2)).toBe('heavy');
  });

  it('gives readable errors', () => {
    const t = people();
    expect(() => compileFormula('[Mass] * 2', t)).toThrow(/no column named "Mass"/);
    expect(() => compileFormula('foo(Weight)', t)).toThrow(/Unknown function/);
    expect(() => compileFormula('Weight *', t)).toThrow();
    expect(() => compileFormula('[BMI] + 1', { ...t, dataSets: [...t.dataSets, { ...t.dataSets[1], title: 'BMI' }] }, 'BMI')).toThrow(/its own column/);
  });

  it('follows the columns it uses', () => {
    const t = people();
    const ds = newFormulaSet(t, 'Double', '2 * Weight');
    t.dataSets.push(ds);
    expect(ds.sub[0]).toEqual([120, 164, 190, null]);
    t.dataSets[1].sub[0][3] = 70;
    refreshFormulas(t);
    expect(ds.sub[0][3]).toBe(140);
    ds.formula = 'Sex';
    expect(fillFormula(t, ds)).toBeNull();
    expect(ds.text).toEqual(['F', 'M', 'M', 'F']);
  });
});

describe('recode and bin', () => {
  it('bins at cut points with labels, equal widths and quantiles', () => {
    const t = people();
    const w = t.dataSets[1];
    expect(binColumn(t, w, { mode: 'cuts', cuts: [70, 90], labels: ['low', 'mid', 'high'] })).toEqual(['low', 'mid', 'high', null]);
    expect(binColumn(t, w, { mode: 'equal', n: 2 })).toEqual(['< 77.5', '≥ 77.5', '≥ 77.5', null]);
    expect(binColumn(t, w, { mode: 'quantile', n: 3 }).filter(Boolean).length).toBe(3);
  });
  it('recodes values one by one', () => {
    const t = people();
    expect(binColumn(t, t.dataSets[3], { mode: 'map', pairs: [{ from: 'f', to: 'Female' }] })).toEqual(['Female', 'M', 'M', 'Female']);
    expect(binColumn(t, t.dataSets[3], { mode: 'map', pairs: [{ from: 'F', to: 'Female' }], other: 'Other' })).toEqual(['Female', 'Other', 'Other', 'Female']);
  });
});

describe('reshape', () => {
  it('goes from wide to long and back', () => {
    const wide = makeTable('Doses', 'raw', [
      { title: 'Low', values: [[1, 2, 3]] },
      { title: 'High', values: [[4, 5]] },
    ]);
    const long = wideToLong(wide);
    expect(long.kind).toBe('multivar');
    expect(long.dataSets.map((d) => d.title)).toEqual(['Row', 'Group', 'Value']);
    expect(long.dataSets[1].text).toEqual(['Low', 'Low', 'Low', 'High', 'High']);
    expect(long.dataSets[2].sub[0]).toEqual([1, 2, 3, 4, 5]);
    const back = longToWide(long, long.dataSets[1].id, long.dataSets[2].id);
    expect(back.dataSets.map((d) => d.title)).toEqual(['Low', 'High']);
    expect(back.dataSets[1].sub[0]).toEqual([4, 5, null]);
    const byId = longToWide(long, long.dataSets[1].id, long.dataSets[2].id, long.dataSets[0].id);
    expect(byId.rowTitles).toEqual(['Row 1', 'Row 2', 'Row 3']);
  });
  it('refuses two values for one ID in a group', () => {
    const t = makeMultivarTable('Dup', [
      { title: 'ID', values: [1, 1] },
      { title: 'G', values: ['A', 'A'] },
      { title: 'V', values: [3, 4] },
    ]);
    expect(() => longToWide(t, t.dataSets[1].id, t.dataSets[2].id, t.dataSets[0].id)).toThrow(/appears twice/);
  });
});

describe('merge', () => {
  it('joins by a key, keeping every row of the first table', () => {
    const a = people();
    const b = makeMultivarTable('Labs', [
      { title: 'Subject', values: ['c', 'A', 'z'] },
      { title: 'Glucose', values: [5.1, 4.8, 6.0] },
      { title: 'Weight', values: [1, 2, 3] },
    ]);
    const { table, unmatched } = mergeTables(a, b, a.dataSets[0].id, b.dataSets[0].id);
    expect(table.dataSets.map((d) => d.title)).toEqual(['ID', 'Weight', 'Height', 'Sex', 'Glucose', 'Weight (Labs)']);
    expect(table.dataSets[4].sub[0]).toEqual([4.8, null, 5.1, null]);
    expect(unmatched).toBe(2);
    const byOrder = mergeTables(a, b);
    expect(byOrder.table.dataSets[4].text).toEqual(['c', 'A', 'z', null]);
  });
});
