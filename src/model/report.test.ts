import { describe, expect, it } from 'vitest';
import { analysisChecklist, methodsParagraph } from './report';
import type { Analysis, DataTable } from './types';

const table: DataTable = {
  id: 't', name: 'Data', kind: 'column', yFormat: 'raw', rowCount: 10, rowTitles: [],
  dataSets: [
    { id: 'a', title: 'Control', sub: [[1, 1.1, 0.9, 1.2, 1, 1.05, 0.95, 1.1, 1, 1]], excluded: ['0:9'] },
    { id: 'b', title: 'Drug', sub: [[1, 1.2, 1.1, 1.3, 1, 1.4, 1.2, 1.1, 30, 1]], excluded: [] },
  ],
};

describe('methods paragraph and checklist (0.18)', () => {
  it('describes a t test', () => {
    const a: Analysis = { id: 'x', name: 'n', type: 'ttest', tableId: 't', dataSetIds: ['a', 'b'], params: { test: 'unpaired', tails: 2, ciLevel: 0.95 } };
    const m = methodsParagraph(a, table, '0.18.0');
    expect(m).toContain('Data: Control and Drug.');
    expect(m).toContain('an unpaired two-sample t test (two-tailed)');
    expect(m).toContain('1 value was excluded');
    expect(m).toContain('Graph stat 0.18.0');
  });
  it('warns about skew, unequal SDs and far-out values', () => {
    const a: Analysis = { id: 'x', name: 'n', type: 'ttest', tableId: 't', dataSetIds: ['a', 'b'], params: { test: 'unpaired' } };
    const c = analysisChecklist(a, table);
    const warns = c.filter((x) => x.level === 'warn').map((x) => x.text);
    expect(warns.some((t) => t.startsWith('Skewed data: Drug'))).toBe(true);
    expect(warns.some((t) => t.startsWith('Unequal spread'))).toBe(true);
    expect(warns.some((t) => t.startsWith('Far-out values') && t.includes('Drug (1)'))).toBe(true);
    expect(c.some((x) => x.level === 'info' && x.text.startsWith('1 excluded value'))).toBe(true);
  });
});
