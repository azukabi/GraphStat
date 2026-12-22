import { describe, expect, it } from 'vitest';
import { buildPaste, detectPaste } from './smartPaste';

describe('paste with preview', () => {
  it('reads a wide tab-separated paste with a header', () => {
    const { grid, opts } = detectPaste('Control\tTreated\n1.5\t2.5\n1.7\t2.9\n\t3.1\n');
    expect(opts).toMatchObject({ sep: 'tab', header: true, layout: 'wide', decimalComma: false });
    const r = buildPaste(grid, opts);
    expect(r.titles).toEqual(['Control', 'Treated']);
    expect(r.columns[0]).toEqual([1.5, 1.7, null]);
    expect(r.columns[1]).toEqual([2.5, 2.9, 3.1]);
  });

  it('spots decimal commas with semicolons', () => {
    const { grid, opts } = detectPaste('A;B\n1,5;2,25\n1.234,5;3,0\n');
    expect(opts.sep).toBe('semicolon');
    expect(opts.decimalComma).toBe(true);
    expect(buildPaste(grid, opts).columns).toEqual([
      [1.5, 1234.5],
      [2.25, 3],
    ]);
  });

  it('keeps a one-column decimal-comma paste as one column', () => {
    const { grid, opts } = detectPaste('2,5\n3,75\n4,0\n');
    expect(opts.sep).toBe('tab');
    expect(opts.decimalComma).toBe(true);
    expect(buildPaste(grid, opts).columns).toEqual([[2.5, 3.75, 4]]);
  });

  it('turns a long layout into one data set per group', () => {
    const text = 'Group\tValue\nLow\t3\nHigh\t8\nLow\t4\nHigh\t9\nLow\t5\nHigh\t7\n';
    const { grid, opts } = detectPaste(text);
    expect(opts.layout).toBe('long');
    const r = buildPaste(grid, opts);
    expect(r.titles).toEqual(['Low', 'High']);
    expect(r.columns).toEqual([
      [3, 4, 5],
      [8, 9, 7],
    ]);
  });
});
