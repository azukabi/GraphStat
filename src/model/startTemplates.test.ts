import { describe, expect, it } from 'vitest';
import { START_TEMPLATES, projectFromTemplate } from './startTemplates';

describe('starting templates', () => {
  it('every template makes a table and a graph, and no data', () => {
    for (const t of START_TEMPLATES) {
      const p = projectFromTemplate(t);
      const tables = Object.values(p.tables);
      expect(tables).toHaveLength(1);
      expect(Object.keys(p.graphs)).toHaveLength(1);
      const values = tables[0].dataSets.flatMap((d) => d.sub.flat());
      expect(values.every((v) => v === null || v === undefined)).toBe(true);
    }
  });

  it('the columns are named, so the table says what to type where', () => {
    const p = projectFromTemplate(START_TEMPLATES.find((t) => t.id === 'twoGroups')!);
    const titles = Object.values(p.tables)[0].dataSets.map((d) => d.title);
    expect(titles).toEqual(['Control', 'Treated']);
  });

  it('the analysis is set up where the template has one, on the table that was made', () => {
    const p = projectFromTemplate(START_TEMPLATES.find((t) => t.id === 'doseResponse')!);
    const a = Object.values(p.analyses);
    expect(a).toHaveLength(1);
    expect(a[0].type).toBe('nonlin');
    expect(a[0].tableId).toBe(Object.keys(p.tables)[0]);
  });

  it('a template without an obvious analysis makes none', () => {
    const p = projectFromTemplate(START_TEMPLATES.find((t) => t.id === 'timeCourse')!);
    expect(Object.keys(p.analyses)).toHaveLength(0);
  });

  it('each template has its own name and id', () => {
    const ids = START_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(START_TEMPLATES.every((t) => t.name && t.what && t.youType)).toBe(true);
  });
});
