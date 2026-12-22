import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { decodePzfx, readPrism, readPzfx, readPzfxBytes } from './prismFiles';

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
  it('reads tables in their order, with excluded values, X and row titles', () => {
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
  it('reads only the data tables', () => {
    const r = readPrism(zip);
    expect(r.skipped).toEqual([]);
    const t = r.tables[0];
    expect([t.name, t.kind, t.replicates, t.rowTitles]).toEqual(['Weights', 'grouped', 2, ['Week 1', 'Week 2']]);
    expect(t.dataSets.map((d) => d.title)).toEqual(['Male', 'Female']);
    expect(t.dataSets[0].sub).toEqual([[1, 5], [2, null]]);
    expect(t.dataSets[1].sub).toEqual([[3, 7], [4, 8]]);
    expect(t.dataSets[1].excluded).toEqual(['1:0']);
    expect(r.tables).toHaveLength(1); // results and info sheets are not imported
  });
});
