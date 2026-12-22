import { describe, expect, it } from 'vitest';
import { summarizeBatch } from './batch';
import type { Project } from '../model/types';

describe('batch summary', () => {
  it('puts the P values and main results of each table side by side', () => {
    const p = {
      tables: { t1: { name: 'Day 1' }, t2: { name: 'Day 2' } },
      analyses: { a1: { id: 'a1', tableId: 't1' }, a2: { id: 'a2', tableId: 't2' } },
    } as unknown as Project;
    const tab = (pv: number, d: number) => ({ title: 'Unpaired t test', columns: ['', ''], rows: [{ label: 'P value', cells: [pv], fmt: 'p' as const }, { label: 'Difference', cells: [d] }] });
    const r = summarizeBatch(p, { a1: { status: 'ok', result: { tabs: [tab(0.01, 2)] } }, a2: { status: 'ok', result: { tabs: [tab(0.4, -1)] } } }, ['a1', 'a2']);
    expect(r.status).toBe('ok');
    const [pv, all] = r.result!.tabs;
    expect(pv.columns).toEqual(['Table', 'P value']);
    expect(pv.rows.map((x) => [x.label, x.cells[0]])).toEqual([['Day 1', 0.01], ['Day 2', 0.4]]);
    expect(all.columns).toEqual(['', 'Day 1', 'Day 2']);
    expect(all.rows[1]).toEqual({ label: 'Difference', cells: [2, -1] });
  });
  it('waits while a result is running', () => {
    const p = { tables: {}, analyses: { a1: { id: 'a1', tableId: 't1' } } } as unknown as Project;
    expect(summarizeBatch(p, { a1: { status: 'running' } }, ['a1']).status).toBe('running');
  });
});
