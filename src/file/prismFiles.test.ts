import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { decodePzfx, readPrism, readPzfx, readPzfxBytes, writePrism, writePzfx } from './prismFiles';
import type { DataTable, Project } from '../model/types';

const PZFX = `<?xml version="1.0" encoding="UTF-8"?>
<GraphPadPrismFile xmlns="http://graphpad.com/prism/Prism.htm" PrismXMLVersion="5.00">
<Created><OriginalVersion CreatedByProgram="Test" CreatedByVersion="1" Login="" DateTime=""/></Created>
<InfoSequence><Ref ID="Info0" Selected="1"/></InfoSequence>
<Info ID="Info0"><Title>Project info 1</Title><Notes>Made up &amp; small</Notes>
<Constant><Name>Experimenter</Name><Value>Lab A</Value></Constant></Info>
<TableSequence><Ref ID="Table1"/><Ref ID="Table0"/></TableSequence>
<Table ID="Table0" XFormat="none" TableType="OneWay" EVFormat="AsteriskAfterNumber">
<Title>Heights</Title>
<YColumn Width="81" Decimals="1" Subcolumns="1"><Title>Control</Title><Subcolumn><d>1.5</d><d Excluded="1">9.9</d><d/><d>2.5</d></Subcolumn></YColumn>
<YColumn Width="81" Decimals="1" Subcolumns="1"><Title>Treated</Title><Subcolumn><d>3</d><d>4</d></Subcolumn></YColumn>
</Table>
<Table ID="Table1" XFormat="numbers" YFormat="replicates" Replicates="2" TableType="XY" EVFormat="AsteriskAfterNumber">
<Title>Dose</Title>
<RowTitlesColumn Width="39"><Subcolumn><d>low</d><d>high</d></Subcolumn></RowTitlesColumn>
<XColumn Width="81" Subcolumns="1" Decimals="0"><Title>Conc</Title><Subcolumn><d>1</d><d>10</d></Subcolumn></XColumn>
<YColumn Width="81" Decimals="1" Subcolumns="2"><Title>Response</Title><Subcolumn><d>5</d><d>7</d></Subcolumn><Subcolumn><d>6</d><d>8</d></Subcolumn></YColumn>
</Table>
<Table ID="Table2" XFormat="none" YFormat="SDN" TableType="TwoWay" EVFormat="AsteriskAfterNumber">
<Title>Summary</Title>
<YColumn Width="81" Decimals="1" Subcolumns="3"><Title>A</Title><Subcolumn><d>10</d></Subcolumn><Subcolumn><d>2</d></Subcolumn><Subcolumn><d>5</d></Subcolumn></YColumn>
</Table>
</GraphPadPrismFile>`;

describe('Prism .pzfx', () => {
  it('reads tables in their order, with excluded values, X, row titles and info', () => {
    const r = readPzfx(PZFX);
    expect(r.tables.map((t) => t.name)).toEqual(['Dose', 'Heights']);
    const [dose, heights] = r.tables;
    expect(dose.kind).toBe('xy');
    expect(dose.x).toEqual([1, 10]);
    expect(dose.xTitle).toBe('Conc');
    expect(dose.replicates).toBe(2);
    expect(dose.rowTitles).toEqual(['low', 'high']);
    expect(dose.dataSets[0].sub).toEqual([[5, 7], [6, 8]]);
    expect(heights.kind).toBe('column');
    expect(heights.rowCount).toBe(4);
    expect(heights.dataSets[0].sub[0]).toEqual([1.5, 9.9, null, 2.5]);
    expect(heights.dataSets[0].excluded).toEqual(['0:1']);
    expect(heights.dataSets[1].sub[0]).toEqual([3, 4, null, null]);
    expect(r.infos).toEqual([{ name: 'Project info 1', notes: 'Made up & small', constants: [{ name: 'Experimenter', value: 'Lab A' }] }]);
  });
  it('reads UTF-16 and Latin-1 files, comma decimals, HugeTable and a trailing Prism template', () => {
    const body = `<GraphPadPrismFile PrismXMLVersion="5.00"><TableSequence><Ref ID="Table0"/></TableSequence>
<HugeTable ID="Table0" XFormat="none" YFormat="replicates" Replicates="2" TableType="TwoWay"><Title>Wide µg</Title>
<YColumn Subcolumns="2"><Title><TextAlign align="Center">Day 1</TextAlign></Title><Subcolumn><d>3,5</d><d>1.</d></Subcolumn><Subcolumn><d>2</d><d>-0,25</d></Subcolumn></YColumn>
</HugeTable>
<!--Analyses, graphs and layouts as compressed binary. Don&apos;t edit this part of the file.-->
<Template dt:dt="bin.base64" xmlns:dt="urn:schemas-microsoft-com:datatypes">eNrsXX9s&lt;G1cd</Template></GraphPadPrismFile>`;
    const utf16 = new Uint8Array(2 + body.length * 2);
    utf16[0] = 0xff;
    utf16[1] = 0xfe;
    for (let i = 0; i < body.length; i++) utf16[2 + i * 2] = body.charCodeAt(i) & 0xff, utf16[3 + i * 2] = body.charCodeAt(i) >> 8;
    for (const bytes of [utf16, new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>${body}`)]) {
      const t = readPzfxBytes(bytes).tables[0];
      expect(t.name).toBe('Wide µg');
      expect(t.kind).toBe('grouped');
      expect(t.dataSets[0].title).toBe('Day 1');
      expect(t.dataSets[0].sub).toEqual([[3.5, 1], [2, -0.25]]);
    }
    const latin1 = Uint8Array.from(`<?xml version="1.0" encoding="ISO-8859-1"?><a>\u00b5</a>`, (c) => c.charCodeAt(0));
    expect(decodePzfx(latin1)).toContain('µ');
  });

  it('writes tables that read back the same', () => {
    const r = readPzfx(PZFX);
    const tables: Record<string, DataTable> = {};
    for (const t of r.tables) tables[t.id] = t;
    const project = { order: r.tables.map((t) => t.id), tables, infos: { i: { id: 'i', ...r.infos[0] } } } as unknown as Project;
    const w = writePzfx(project, '0.16.0');
    expect(w.written).toBe(2);
    const back = readPzfx(w.xml);
    expect(back.tables.map((t) => [t.name, t.kind, t.x ?? null, t.rowTitles, t.dataSets.map((d) => [d.title, d.sub, d.excluded])])).toEqual(
      r.tables.map((t) => [t.name, t.kind, t.x ?? null, t.rowTitles, t.dataSets.map((d) => [d.title, d.sub, d.excluded])]),
    );
    expect(back.infos).toEqual(r.infos);
  });
  it('reads summary formats (mean, SD, N)', () => {
    const doc = PZFX.replace('<Ref ID="Table1"/><Ref ID="Table0"/>', '<Ref ID="Table2"/>');
    const t = readPzfx(doc).tables[0];
    expect(t.kind).toBe('grouped');
    expect(t.yFormat).toBe('meanSDN');
    expect(t.dataSets[0].sub).toEqual([[10], [2], [5]]);
  });
});

describe('Prism .prism', () => {
  const j = (o: unknown) => strToU8(JSON.stringify(o));
  const zip = zipSync({
    'document.json': j({ sheets: { data: ['S1'], analyses: ['A1'], info: ['I1'] } }),
    'data/sheets/S1/sheet.json': j({ title: 'Weights', table: { uid: 'T1', format: 'grouped', dataFormat: 'y_replicates', replicatesCount: 2, rowTitlesDataSet: 'RT', dataSets: ['D1', 'D2', 'D3'] } }),
    'data/sets/RT.json': j({ format: 'text', attributes: ['DS_ATTR_RT'] }),
    'data/sets/D1.json': j({ title: 'Male', 'replicate ranges': [{ range: '0~1' }] }),
    'data/sets/D2.json': j({ title: 'Female', 'replicate ranges': [{ range: '0~1' }] }),
    'data/sets/D3.json': j({ 'replicate ranges': [{ range: '0~1' }] }),
    'data/tables/T1/content.json': j({ numberOfColumns: 7, numberOfRows: 2 }),
    'data/tables/T1/data.csv': strToU8('Week 1,1,2,3,4*,,\nWeek 2,5,,7,8,,\n'),
    'analyses/A1/result_sheets/V1.json': j({ dataSheet: 'S2', viewIdx: 0 }),
    'data/sheets/S2/sheet.json': j({ title: 'Two-way ANOVA:Results', table: { uid: 'T2', format: 'view', rowTitlesDataSet: 'RT2', dataSets: ['E1'] } }),
    'data/sets/E1.json': j({ format: 'text' }),
    'data/tables/T2/content.json': j({ numberOfColumns: 2, numberOfRows: 2 }),
    'data/tables/T2/data.csv': strToU8('P value,0.0123\nSignificant?,Yes\n'),
    'info/I1/sheet.json': j({ title: 'Project info 1', notesText: 'n', constants: [{ name: { string: 'Date' }, value: { string: '2024' } }] }),
  });
  it('reads data tables, result tables and info sheets', () => {
    const r = readPrism(zip);
    expect(r.skipped).toEqual([]);
    const t = r.tables[0];
    expect([t.name, t.kind, t.replicates, t.rowTitles]).toEqual(['Weights', 'grouped', 2, ['Week 1', 'Week 2']]);
    expect(t.dataSets.map((d) => d.title)).toEqual(['Male', 'Female']);
    expect(t.dataSets[0].sub).toEqual([[1, 5], [2, null]]);
    expect(t.dataSets[1].sub).toEqual([[3, 7], [4, 8]]);
    expect(t.dataSets[1].excluded).toEqual(['1:0']);
    expect(r.results[0].name).toBe('Prism results – Two-way ANOVA:Results');
    expect(r.results[0].dataSets.map((d) => d.text)).toEqual([['P value', 'Significant?'], ['0.0123', 'Yes']]);
    expect(r.infos[0].constants).toEqual([{ name: 'Date', value: '2024' }]);
  });
});

describe('Prism .prism writer (0.18)', () => {
  it('writes tables that read back the same', () => {
    const grouped = {
      id: 'g', name: 'Weights', kind: 'grouped' as const, yFormat: 'raw' as const, replicates: 2, rowCount: 2, rowTitles: ['Week 1', 'Week 2'],
      dataSets: [
        { id: 'a', title: 'Male', sub: [[1, 5], [2, null]], excluded: [] },
        { id: 'b', title: 'Female, "B"', sub: [[3, 7], [4, 8]], excluded: [] },
      ],
    };
    const xy = { id: 'x', name: 'Dose', kind: 'xy' as const, yFormat: 'meanSDN' as const, x: [1, 2], xTitle: 'Dose', rowCount: 2, rowTitles: [null, null], dataSets: [{ id: 'c', title: 'R', sub: [[10, 11], [1, 2], [3, 3]], excluded: [] }] };
    const mv = { id: 'm', name: 'MV', kind: 'multivar' as const, yFormat: 'raw' as const, rowCount: 2, rowTitles: [null, null], dataSets: [{ id: 'd', title: 'Sex', sub: [[null, null]], text: ['F', 'M'], excluded: [] }, { id: 'e', title: 'Age', sub: [[30, 40]], excluded: [] }] };
    const p = { formatVersion: 1, id: 'p', title: 'T', tables: { g: grouped, x: xy, m: mv }, analyses: {}, graphs: {}, order: ['g', 'x', 'm'], infos: { i: { id: 'i', name: 'Info', notes: 'hello', constants: [{ name: 'Lab', value: 'A' }] } } } as unknown as Project;
    const { bytes, written } = writePrism(p, '0.18.0');
    expect(written).toBe(3);
    const r = readPrism(bytes);
    expect(r.skipped).toEqual([]);
    expect(r.tables.map((t) => [t.name, t.kind, t.yFormat])).toEqual([['Weights', 'grouped', 'raw'], ['Dose', 'xy', 'meanSDN'], ['MV', 'multivar', 'raw']]);
    expect(r.tables[0].rowTitles).toEqual(['Week 1', 'Week 2']);
    expect(r.tables[0].dataSets.map((d) => [d.title, d.sub])).toEqual([['Male', [[1, 5], [2, null]]], ['Female, "B"', [[3, 7], [4, 8]]]]);
    expect(r.tables[1].x).toEqual([1, 2]);
    expect(r.tables[1].dataSets[0].sub).toEqual([[10, 11], [1, 2], [3, 3]]);
    expect(r.tables[2].dataSets[0].text).toEqual(['F', 'M']);
    expect(r.tables[2].dataSets[1].sub).toEqual([[30, 40]]);
    expect(r.infos[0]).toEqual({ name: 'Info', notes: 'hello', constants: [{ name: 'Lab', value: 'A' }] });
  });

  it('writes one-column data sets the way Prism does (y_single, replicates list, data.dt)', () => {
    const col = { id: 'c', name: 'Data 1', kind: 'column' as const, yFormat: 'raw' as const, rowCount: 4, rowTitles: [null, null, null, null],
      dataSets: [{ id: 'a', title: 'Control', sub: [[5.9, 7.1, 6.1, 5.2]], excluded: [] }, { id: 'b', title: 'Clodronate', sub: [[0.4, 0.8, 1.1, null]], excluded: [] }] };
    const xy = { id: 'x', name: 'Curve', kind: 'xy' as const, yFormat: 'raw' as const, x: [0, 1], xTitle: 'Conc', rowCount: 2, rowTitles: [null, null], dataSets: [{ id: 'y', title: 'R', sub: [[2, 3]], excluded: [] }] };
    const p = { formatVersion: 1, id: 'p', title: 'T', tables: { c: col, x: xy }, analyses: {}, graphs: {}, order: ['c', 'x'] } as unknown as Project;
    const { bytes } = writePrism(p, '0.20.0');
    const z = unzipSync(bytes);
    const json = (k: string) => JSON.parse(strFromU8(z[k]));
    const sheets = Object.keys(z).filter((k) => k.endsWith('/sheet.json')).map(json);
    const colSheet = sheets.find((s) => s.title === 'Data 1');
    expect(colSheet.table).toMatchObject({ '@class': 'DataTable', format: 'column', dataFormat: 'y_single' });
    expect(colSheet.table.replicatesCount).toBeUndefined();
    const set = json(`data/sets/${colSheet.table.dataSets[1]}.json`);
    expect(set.format).toBe('y_single');
    expect(set['replicate ranges']).toBeUndefined();
    expect(set.replicates[0]).toMatchObject({ firstRow: 0, lastRow: 2, valueType: 'real' });
    expect(strFromU8(z[`data/tables/${colSheet.table.uid}/data.dt`])).toMatch(/^[0-9a-f]{32}$/);
    const xySheet = sheets.find((s) => s.title === 'Curve');
    expect(xySheet.table).toMatchObject({ '@class': 'XYDataTable', dataFormat: 'y_single', xDataSetFormat: 'y_single' });
    expect(json(`data/sets/${xySheet.table.xDataSet}.json`)).toMatchObject({ format: 'y_single', attributes: ['DS_ATTR_X'] });
    const r = readPrism(bytes);
    expect(r.tables[0].dataSets.map((d) => d.sub)).toEqual([[[5.9, 7.1, 6.1, 5.2]], [[0.4, 0.8, 1.1, null]]]);
    expect(r.tables[1].x).toEqual([0, 1]);
  });
});
