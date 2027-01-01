import { describe, expect, it } from 'vitest';
import { parsePasted, pasteCellText } from './paste';

describe('pasting from a spreadsheet', () => {
  it('reads numbers as spreadsheets show them', () => {
    expect(['1,234.5', '12%', '(3.2)', '\u22124', '$5', ' 7\u00a0', '1 234', '2.5E-3', '#N/A', '#DIV/0!', 'NA', '', 'abc'].map(pasteCellText)).toEqual([
      '1234.5', '12', '-3.2', '-4', '5', '7', '1234', '0.0025', '', '', '', '', 'abc',
    ]);
  });
  it('keeps titles, blanks and quoted cells', () => {
    const p = parsePasted('Control\tDrug\n1.5\t2\n\t3,000\n"x\ty"\t4\n');
    expect(p.titles).toEqual(['Control', 'Drug']);
    expect(p.rows).toEqual([['1.5', '2'], ['', '3000'], ['x\ty', '4']]);
  });
  it('treats all-number text as data', () => {
    expect(parsePasted('1\t2\n3\t4').titles).toBeNull();
  });
});

describe('title row', () => {
  it('is found even when some cells below hold text', () => {
    expect(parsePasted('Before\tAfter\n1\t2\n\toops\n').titles).toEqual(['Before', 'After']);
  });
  it('is not taken when the first row mixes words and numbers', () => {
    expect(parsePasted('a\t1\n2\t3').titles).toBeNull();
  });
});
