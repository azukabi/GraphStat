import { describe, expect, it } from 'vitest';
import { analysisCode, dataFrameCode, rFileName, rName, rScript } from './rScript';
import type { Analysis, DataTable, Project } from './types';

function columnTable(): DataTable {
  return {
    id: 't', name: 'Groups', kind: 'column', yFormat: 'raw', rowCount: 3, rowTitles: [],
    dataSets: [
      { id: 'a', title: 'Control', sub: [[1, 2, 3]], excluded: [] },
      { id: 'b', title: 'Treated', sub: [[4, 5, 6]], excluded: [] },
    ],
  } as unknown as DataTable;
}

function xyTable(): DataTable {
  return {
    id: 't', name: 'Curve', kind: 'xy', yFormat: 'raw', rowCount: 3, rowTitles: [], x: [1, 2, 3], xTitle: 'Dose (mg)',
    dataSets: [{ id: 'a', title: 'Response', sub: [[10, 20, 30]], excluded: [] }],
  } as unknown as DataTable;
}

const project = { title: 'My work' } as unknown as Project;
const analysis = (type: string, params: Record<string, unknown> = {}) => ({ id: 'x', name: 'Test of groups', type, params } as unknown as Analysis);

describe('writing an analysis out as R', () => {
  it('turns a title into a name R will accept', () => {
    expect(rName('Dose (mg)')).toBe('Dose.mg');
    expect(rName('2nd reading')).toBe('V.2nd.reading');
    const used = new Set<string>();
    expect([rName('Value', used), rName('Value', used)]).toEqual(['Value', 'Value.2']);
  });

  it('lays a grouped table out one value per row, as R wants it', () => {
    const { code, columns, long } = dataFrameCode(columnTable());
    expect(long).toBe(true);
    expect(columns).toEqual(['Value', 'Group']);
    expect(code).toContain('Value = c(1, 2, 3, 4, 5, 6)');
    expect(code).toContain('"Control", "Control", "Control", "Treated"');
  });

  it('keeps an XY table wide, with the X column first', () => {
    const { code, columns } = dataFrameCode(xyTable());
    expect(columns).toEqual(['Dose.mg', 'Response']);
    expect(code).toContain('Dose.mg = c(1, 2, 3)');
    expect(code).toContain('Response = c(10, 20, 30)');
  });

  it('writes blanks as NA', () => {
    const t = columnTable();
    t.dataSets[0].sub[0][1] = null;
    expect(dataFrameCode(t).code).toContain('1, 3, 4');
  });

  it('leaves out excluded cells of a grouped table', () => {
    const t = columnTable();
    t.dataSets[0].excluded = ['0:0'];
    expect(dataFrameCode(t).code).toContain('Value = c(2, 3, 4, 5, 6)');
  });

  it('writes the right call for each kind of analysis', () => {
    expect(analysisCode('ttest.unpaired', ['Value', 'Group'], true).join(' ')).toContain('t.test(Value ~ Group');
    expect(analysisCode('anova1', ['Value', 'Group'], true).join(' ')).toContain('aov(Value ~ Group');
    expect(analysisCode('linreg', ['Dose', 'Response'], false).join(' ')).toContain('lm(Response ~ Dose');
    expect(analysisCode('cox', ['Time', 'Event'], false).join(' ')).toContain('coxph(Surv(Time, Event)');
    expect(analysisCode('correlation', ['A', 'B'], false, { spearman: true }).join(' ')).toContain('method = "spearman"');
  });

  it('names the package a call needs', () => {
    expect(analysisCode('survival', ['Time', 'Event'], false)[0]).toBe('library(survival)');
    expect(analysisCode('multinom', ['Outcome'], false)[0]).toBe('library(nnet)');
  });

  it('says plainly when there is no equivalent', () => {
    const lines = analysisCode('qpcr', ['Value'], false);
    expect(lines[0]).toContain('no one-line equivalent');
    expect(lines[1]).toContain('data frame above is ready');
  });

  it('puts a header, the data and the call into one script', () => {
    const s = rScript(project, analysis('anova1'), columnTable());
    expect(s).toContain('# Test of groups');
    expect(s).toContain('My work');
    expect(s).toContain('df <- data.frame(');
    expect(s).toContain('TukeyHSD(fit)');
    expect(s.trim().endsWith('TukeyHSD(fit)')).toBe(true);
  });

  it('warns that R and Graph stat may differ a little', () => {
    expect(rScript(project, analysis('ttest.unpaired'), columnTable())).toContain('small differences are normal');
  });

  it('names the file after the analysis', () => {
    expect(rFileName(analysis('anova1'))).toBe('test-of-groups.R');
  });

  it('wraps a long column over several lines', () => {
    const t = columnTable();
    t.dataSets[0].sub = [Array.from({ length: 80 }, (_, i) => i)];
    t.rowCount = 80;
    const code = dataFrameCode(t).code;
    expect(code.split('\n').length).toBeGreaterThan(5);
    expect(code).toContain('Value = c(');
  });
});
