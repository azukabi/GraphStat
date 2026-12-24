import { describe, expect, it } from 'vitest';
import { allowedText, breachMap, breaches, parseAllowed, ruleSummary, rulesText } from './rules';
import { makeMultivarTable } from './table';

function table() {
  const t = makeMultivarTable('Trial', [
    { title: 'Subject', values: ['S1', 'S2', 'S3', 'S2'] },
    { title: 'Sex', values: ['Male', 'female', 'Mail', null] },
    { title: 'Age', values: [34, 29, 140, 41] },
  ]);
  return t;
}

describe('rules a column must keep', () => {
  it('finds a word that is not on the list, whatever its case', () => {
    const t = table();
    t.dataSets[1].rules = { allowed: ['Male', 'Female'] };
    const b = breaches(t);
    expect(b).toHaveLength(1);
    expect(b[0].row).toBe(3);
    expect(b[0].why).toContain('Mail');
  });

  it('finds a value entered twice when the column must be unique', () => {
    const t = table();
    t.dataSets[0].rules = { unique: true };
    const b = breaches(t);
    expect(b.map((x) => x.row)).toEqual([4]);
    expect(b[0].why).toContain('row 2');
  });

  it('finds a blank in a row that is in use', () => {
    const t = table();
    t.dataSets[1].rules = { required: true };
    expect(breaches(t).map((x) => x.row)).toEqual([4]);
  });

  it('says nothing about a blank in a row nobody has used', () => {
    const t = makeMultivarTable('Trial', [{ title: 'Sex', values: ['Male', null] }]);
    t.dataSets[0].rules = { required: true };
    expect(breaches(t)).toHaveLength(0);
  });

  it('keeps the allowed range working alongside the new rules', () => {
    const t = table();
    t.dataSets[2].range = { min: 18, max: 110 };
    const b = breaches(t);
    expect(b).toHaveLength(1);
    expect(b[0].why).toContain('above the highest allowed value (110)');
  });

  it('marks the right cell for the grid, with a reason to show', () => {
    const t = table();
    t.dataSets[2].range = { min: 18, max: 110 };
    const m = breachMap(t);
    expect(m.get(`${t.dataSets[2].id}:0:2`)).toContain('110');
    expect(m.size).toBe(1);
  });

  it('leaves excluded cells alone', () => {
    const t = table();
    t.dataSets[2].range = { min: 18, max: 110 };
    t.dataSets[2].excluded = ['0:2'];
    expect(breaches(t)).toHaveLength(0);
  });

  it('says nothing at all about a column with no rules', () => {
    expect(breaches(table())).toHaveLength(0);
  });

  it('reads a list of words the way a person types it', () => {
    expect(parseAllowed(' Male, Female \n Other; Male ')).toEqual(['Male', 'Female', 'Other']);
    expect(allowedText(['Male', 'Female'])).toBe('Male, Female');
  });

  it('writes one line per column for the checks, and says what a column asks for', () => {
    const t = table();
    t.dataSets[1].rules = { allowed: ['Male', 'Female'], required: true };
    const lines = ruleSummary(t);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Sex: 2 cells');
    expect(rulesText(t.dataSets[1])).toBe('no blanks; one of: Male, Female');
  });
});
