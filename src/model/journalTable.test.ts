import { describe, expect, it } from 'vitest';
import { DEFAULT_STYLE, formatP, laidOut, rowsFromResult, starsFor, toLatex, toText } from './journalTable';
import type { AnalysisResult } from './types';

const res = {
  tabs: [
    {
      title: 'Hazard ratios',
      columns: ['', 'Hazard ratio', 'Lower 95% CI', 'Upper 95% CI', 'P value'],
      rows: [
        { label: 'Treatment', cells: [0.62, 0.41, 0.94, 0.0241] },
        { label: 'Age (per year)', cells: [1.031, 1.004, 1.058, 0.0244] },
        { label: 'Method', cells: ['Cox', '', '', ''] },
      ],
    },
    { title: 'How it was fitted', columns: ['', 'Note'], rows: [{ label: 'Ties', cells: ['Efron'] }] },
  ],
} as unknown as AnalysisResult;

describe('tables for journals', () => {
  it('takes the estimate, the interval and the P value out of a result', () => {
    const rows = rowsFromResult('Cox regression', res);
    expect(rows[0].section).toBe(true);
    expect(rows[0].label).toBe('Cox regression');
    expect(rows[1].label).toBe('Treatment');
    expect(rows[1].estimate).toBe(0.62);
    expect(rows[1].lo).toBe(0.41);
    expect(rows[1].p).toBeCloseTo(0.0241);
  });

  it('leaves out tabs that hold no estimates', () => {
    expect(rowsFromResult('Cox regression', res).some((r) => r.label === 'Ties')).toBe(false);
  });

  it('reads an interval written in one cell, and takes the P value from another tab', () => {
    const split = {
      tabs: [
        { title: 'Parameter estimates', columns: ['Parameter estimates', 'Variable', 'Estimate', '95% CI (profile likelihood)'], rows: [{ label: 'Treatment', cells: ['Treatment', -0.48, '-0.89 to -0.06'] }] },
        { title: 'Standard errors', columns: ['Wald tests', 'Variable', 'SE', 'Z', 'P value'], rows: [{ label: 'Treatment', cells: ['Treatment', 0.21, -2.26, 0.0241] }] },
      ],
    } as unknown as AnalysisResult;
    const rows = rowsFromResult('Cox regression', split);
    expect(rows).toHaveLength(2);
    expect(rows[1].estimate).toBe(-0.48);
    expect(rows[1].lo).toBe(-0.89);
    expect(rows[1].hi).toBe(-0.06);
    expect(rows[1].p).toBeCloseTo(0.0241);
  });

  it('writes P values the way journals ask for them', () => {
    expect(formatP(0.0241, 'three')).toBe('0.024');
    expect(formatP(0.0004, 'three')).toBe('<0.001');
    expect(formatP(0.0004, 'two')).toBe('0.0004');
    expect(formatP(0.00002, 'two')).toBe('<0.0001');
    expect(starsFor(0.0241)).toBe('*');
    expect(starsFor(0.4)).toBe('ns');
  });

  it('lays the table out with the columns a journal expects', () => {
    const out = laidOut(rowsFromResult('Cox regression', res), DEFAULT_STYLE);
    expect(out.head).toEqual(['', 'Estimate', '95% CI', 'P value']);
    expect(out.rows[1].cells).toEqual(['Treatment', '0.62', '0.41 to 0.94', '0.024']);
    expect(out.rows[0].cells[0]).toBe('Cox regression');
  });

  it('adds n and stars when they are asked for', () => {
    const out = laidOut(rowsFromResult('Cox regression', res), { ...DEFAULT_STYLE, showN: true, stars: true });
    expect(out.head).toEqual(['', 'n', 'Estimate', '95% CI', 'P value', '']);
    expect(out.rows[1].cells[5]).toBe('*');
  });

  it('writes LaTeX in the booktabs style, with the special characters escaped', () => {
    const tex = toLatex(rowsFromResult('Cox regression', res), DEFAULT_STYLE, 'Survival after treatment (95% CI)');
    expect(tex).toContain('\\toprule');
    expect(tex).toContain('\\caption{Survival after treatment (95\\% CI)}');
    expect(tex).toContain('Treatment & 0.62 & 0.41 to 0.94 & 0.024 \\\\');
  });

  it('writes the table as tab separated text', () => {
    const txt = toText(rowsFromResult('Cox regression', res), DEFAULT_STYLE);
    expect(txt.split('\n')[0]).toBe('\tEstimate\t95% CI\tP value');
    expect(txt).toContain('Age (per year)\t1.03\t1.00 to 1.06\t0.024');
  });
});

describe('two kinds of estimate for the same variable', () => {
  it('keeps both, the second named after the tab it came from', () => {
    const r = {
      tabs: [
        { title: 'Parameter estimates', columns: ['Parameter estimates', 'Variable', 'Estimate', '95% CI'], rows: [{ label: 'β1', cells: ['Treatment', -0.48, { low: -0.89, high: -0.06 }] }] },
        { title: 'Hazard ratios', columns: ['Hazard ratios', 'Variable', 'Estimate', '95% CI'], rows: [{ label: 'exp(β1)', cells: ['Treatment', 0.62, { low: 0.41, high: 0.94 }] }] },
      ],
    } as unknown as AnalysisResult;
    const rows = rowsFromResult('Cox regression', r);
    expect(rows.map((x) => x.label)).toEqual(['Cox regression', 'Treatment', 'Treatment (hazard ratios)']);
    expect(rows[1].lo).toBe(-0.89);
    expect(rows[2].estimate).toBe(0.62);
  });
});
