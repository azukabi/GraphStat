import { describe, expect, it } from 'vitest';
import { checkTable, searchProject } from './projectTools';
import { makeMultivarTable, makeTable } from './table';
import { emptyProject } from './store';
import { buildReportHtml } from '../file/report';

const project = () => {
  const p = emptyProject();
  const t = makeTable('Liver enzymes', 'raw', [
    { title: 'Control', values: [[10, 12, 11, 13, 12, 11, 10, 95]] },
    { title: 'Treated <A>', values: [[20, 22, 21]] },
  ]);
  t.rowTitles[2] = 'Mouse 3';
  p.tables[t.id] = t;
  p.order.push(t.id);
  p.notes = { [t.id]: 'Samples taken on day 4' };
  return { p, t };
};

describe('project search', () => {
  it('finds names, titles, notes and numbers', () => {
    const { p, t } = project();
    expect(searchProject(p, 'liver').map((h) => h.where)).toEqual(['Sheet name']);
    expect(searchProject(p, 'treated')[0]).toMatchObject({ sheetId: t.id, where: 'Column 2 title' });
    expect(searchProject(p, 'mouse')[0].where).toBe('Row 3 title');
    expect(searchProject(p, 'day 4')[0].where).toBe('Sheet notes');
    expect(searchProject(p, '95')[0].where).toBe('Control, row 8');
    expect(searchProject(p, '  ')).toEqual([]);
  });
});

describe('data checks', () => {
  it('flags far-out values, unequal n and repeated titles', () => {
    const { t } = project();
    t.rowTitles[3] = 'Mouse 3';
    const txt = checkTable(t).map((c) => c.text).join('\n');
    expect(txt).toMatch(/Control: 1 far-out value .*95/);
    expect(txt).toMatch(/unequal group sizes \(n from 3 to 8\)/);
    expect(txt).toMatch(/Repeated row titles: Mouse 3/);
  });

  it('flags mixed text, capitals and repeated rows', () => {
    const t = makeMultivarTable('People', [
      { title: 'Sex', values: ['F', 'm', 'M', 'm'] },
      { title: 'Age', values: [30, 41, 52, 41] },
    ]);
    const txt = checkTable(t).map((c) => c.text).join('\n');
    expect(txt).toMatch(/differ only in capitals/);
    expect(txt).toMatch(/1 row repeats an earlier row exactly \(row 4\)/);
  });

  it('says when nothing is wrong', () => {
    const t = makeTable('OK', 'raw', [{ title: 'A', values: [[1, 2, 3]] }, { title: 'B', values: [[2, 3, 4]] }]);
    expect(checkTable(t).at(-1)).toEqual({ level: 'ok', text: 'No problems found.' });
  });
});

describe('report', () => {
  it('escapes text and includes data, notes and graphs', () => {
    const { p } = project();
    const html = buildReportHtml(p, {}, { version: '0.19.0', graphSvg: () => '<svg/>', date: new Date(0) });
    expect(html).toContain('Treated &lt;A&gt;');
    expect(html).not.toContain('Treated <A>');
    expect(html).toContain('Samples taken on day 4');
    expect(html).toContain('Graph stat 0.19.0');
    expect(html).toMatch(/<td>Mouse 3<\/td><td>11<\/td><td>21<\/td>/);
  });
});
