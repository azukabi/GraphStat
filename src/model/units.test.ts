import { describe, expect, it } from 'vitest';
import { autoYTitle, stripUnit, syncAutoTitles, unitOf } from './units';
import { checkTable } from './projectTools';
import type { DataTable, Graph } from './types';

const table = (titles: string[], kind: DataTable['kind'] = 'column'): DataTable =>
  ({
    id: 't',
    name: 'T',
    kind,
    yFormat: 'replicates',
    rowCount: 3,
    rowTitles: ['', '', ''],
    dataSets: titles.map((title, i) => ({ id: `d${i}`, title, sub: [[1, 2, 3]], excluded: [] })),
  }) as unknown as DataTable;

describe('units in column titles', () => {
  it('reads the unit at the end of a title', () => {
    expect(unitOf('Height (cm)')).toBe('cm');
    expect(unitOf('Dose [mg/kg]')).toBe('mg/kg');
    expect(unitOf('Control')).toBe('');
    expect(stripUnit('Height (cm)')).toBe('Height');
  });
  it('makes the Y title from shared units', () => {
    expect(autoYTitle(table(['Control (ng/mL)', 'Treated (ng/mL)']))).toBe('Value (ng/mL)');
    expect(autoYTitle(table(['Control (ng/mL)', 'Treated (mg/L)']))).toBe('Value');
    expect(autoYTitle(table(['Signal (AU)'], 'xy'))).toBe('Signal (AU)');
  });
  it('follows renamed columns only while the title is automatic', () => {
    const t = table(['A (s)', 'B (s)']);
    const g = { tableId: 't', dataSetIds: ['d0', 'd1'], y: { title: 'Value (s)', autoTitle: 'Value (s)' } } as unknown as Graph;
    t.dataSets[0].title = 'A (min)';
    t.dataSets[1].title = 'B (min)';
    syncAutoTitles({ g }, { t });
    expect(g.y.title).toBe('Value (min)');
    g.y.title = 'Time to fall';
    t.dataSets[0].title = 'A (h)';
    t.dataSets[1].title = 'B (h)';
    syncAutoTitles({ g }, { t });
    expect(g.y.title).toBe('Time to fall');
  });
  it('flags values outside the allowed range', () => {
    const t = table(['Age (years)']);
    t.dataSets[0].sub = [[34, 152, 41]];
    t.dataSets[0].range = { min: 0, max: 120 };
    const c = checkTable(t).find((x) => x.text.includes('allowed range'));
    expect(c?.level).toBe('warn');
    expect(c?.text).toContain('row 2: 152');
  });
});
