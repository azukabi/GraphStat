import { describe, expect, it } from 'vitest';
import { buildElisaTable, emptyLayout, findPlateGrid, layoutSummary, parseList, setBlank, setSamples, setStandards } from './elisa';
import { galleryItems, SAMPLE_ANALYSIS, searchGallery } from './gallery';
import { ANALYSES } from './analyses';
import { HELP_PAGES } from './help';

describe('ELISA plate layout', () => {
  it('fills a dilution series down the rows, replicates side by side', () => {
    const l = setStandards(emptyLayout(96), { r0: 0, c0: 0, r1: 3, c1: 1 }, { top: 800, fold: 2, levels: 'down', zeroLast: true });
    expect(l.wells.A1).toEqual({ kind: 'standard', conc: 800 });
    expect(l.wells.A2.conc).toBe(800);
    expect(l.wells.C1.conc).toBe(200);
    expect(l.wells.D2.conc).toBe(0);
    expect(layoutSummary(l)).toMatchObject({ standards: 8, levels: 4 });
  });
  it('names samples in pairs and keeps group and dilution', () => {
    const l = setSamples(emptyLayout(96), { r0: 0, c0: 2, r1: 1, c1: 5 }, { prefix: 'S', start: 1, reps: 2, along: 'across', group: 'Treated', dilution: 4 });
    expect(l.wells.A3).toMatchObject({ kind: 'sample', name: 'S1', group: 'Treated', dilution: 4 });
    expect(l.wells.A4.name).toBe('S1');
    expect(l.wells.A5.name).toBe('S2');
    expect(l.wells.B3.name).toBe('S3');
    expect(layoutSummary(l).samples).toBe(4);
  });
  it('reads a plate block with row letters and column numbers from a spreadsheet', () => {
    const grid = [['Reader export'], [], ['', '1', '2', '3'], ['A', '0.1', '0.2', '0.3'], ['B', '0.4', '0.5', '0.6'], [], ['Other']];
    expect(findPlateGrid(grid)).toEqual([
      ['0.1', '0.2', '0.3'],
      ['0.4', '0.5', '0.6'],
    ]);
    expect(parseList('1000, 500;250\n125')).toEqual([1000, 500, 250, 125]);
  });
  it('builds the long table of used wells from every plate', () => {
    let l = setStandards(emptyLayout(96), { r0: 0, c0: 0, r1: 1, c1: 0 }, { top: 10, fold: 10, levels: 'down' });
    l = setBlank(l, { r0: 2, c0: 0, r1: 2, c1: 0 });
    l = setSamples(l, { r0: 0, c0: 1, r1: 0, c1: 1 }, { prefix: 'X', start: 1, reps: 1, along: 'across', group: 'G', dilution: 2 });
    const r = [['1.5', '0.7'], ['0.3', ''], ['0.05', '']];
    const { table, missing } = buildElisaTable('Plate', [{ name: 'P1', readings: r }, { name: 'P2', readings: r }], l);
    expect(missing).toBe(0);
    expect(table.kind).toBe('multivar');
    expect(table.dataSets.map((d) => d.title)).toEqual(['Plate', 'Well', 'Type', 'Sample', 'Group', 'Concentration', 'Dilution', 'Reading']);
    expect(table.rowCount).toBeGreaterThanOrEqual(8);
    expect(table.dataSets[2].text?.slice(0, 4)).toEqual(['Standard', 'Sample', 'Standard', 'Blank']);
    expect(table.dataSets[0].text?.[4]).toBe('P2');
  });
});

describe('sample data gallery', () => {
  const items = galleryItems();
  it('lists every example once, each with a known analysis', () => {
    const ids = items.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    const types = new Set(ANALYSES.map((a) => a.type));
    for (const [id, type] of Object.entries(SAMPLE_ANALYSIS)) {
      expect(ids).toContain(id);
      expect(types.has(type)).toBe(true);
    }
    expect(items.length).toBeGreaterThan(45);
  });
  it('searches words in any order and filters by table kind', () => {
    expect(searchGallery(items, 'elisa', 'all').map((s) => s.id)).toEqual(['mvElisa']);
    expect(searchGallery(items, '', 'XY').every((s) => s.kind === 'XY')).toBe(true);
  });
  it('help pages only offer examples that exist', () => {
    const ids = new Set(items.map((s) => s.id));
    for (const p of HELP_PAGES) for (const id of p.tryIt ?? []) expect(ids.has(id)).toBe(true);
  });
});
