import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { pythonScriptZip } from './pythonScript';
import { makeTable } from '../model/table';
import type { Analysis, Project } from '../model/types';

describe('Python script export', () => {
  it('packs the script, the data and the statistics code', () => {
    const t = makeTable('Enzyme', 'raw', [
      { title: 'Control', values: [[1, 2, 3, 4]] },
      { title: 'Treated', values: [[3, 4, 5, 7]] },
    ]);
    const a: Analysis = { id: 'a1', name: 't test of Enzyme', type: 'ttest', tableId: t.id, dataSetIds: t.dataSets.map((d) => d.id), params: { test: 'unpaired' } };
    const p = { title: 'Demo', tables: { [t.id]: t }, analyses: { a1: a } } as unknown as Project;
    const z = unzipSync(pythonScriptZip(p, a, undefined, '0.23.0'));
    const names = Object.keys(z);
    expect(names).toContain('t_test_of_Enzyme/analysis.py');
    expect(names).toContain('t_test_of_Enzyme/graphstat/__init__.py');
    const job = JSON.parse(strFromU8(z['t_test_of_Enzyme/analysis.json']));
    expect(job.type).toBe('ttest');
    expect(job.data.columns).toHaveLength(2);
  });
});
