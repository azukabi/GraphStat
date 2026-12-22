import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { cellNumber, detectDelimiter, gridToColumns, guessPlan, parseDelimited, parseXlsx, readImportFile } from './importData';

describe('delimited text', () => {
  it('reads quoted fields, doubled quotes and newlines inside quotes', () => {
    const g = parseDelimited('a,"b,c","say ""hi"""\r\n1,"2\n3",4\n', ',');
    expect(g).toEqual([
      ['a', 'b,c', 'say "hi"'],
      ['1', '2\n3', '4'],
    ]);
  });
  it('detects tabs, commas and semicolons', () => {
    expect(detectDelimiter('x\ty\n1\t2\n')).toBe('\t');
    expect(detectDelimiter('x,y\n1,2\n')).toBe(',');
    expect(detectDelimiter('x;y\n1,5;2,5\n')).toBe(';');
  });
  it('guesses a header row and decimal commas', () => {
    const g = parseDelimited('Control;Treated\n1,5;2,25\n3,5;4\n', ';');
    const plan = guessPlan(g);
    expect(plan).toEqual({ titlesInFirstRow: true, rowTitlesInFirstColumn: false, decimalComma: true });
    const r = gridToColumns(g, plan);
    expect(r.titles).toEqual(['Control', 'Treated']);
    expect(r.columns).toEqual([
      [1.5, 3.5],
      [2.25, 4],
    ]);
  });
  it('uses the first column as row titles when it holds text', () => {
    const g = parseDelimited('Subject,Before,After\nS01,2.8,4.9\nS02,3.6,5.2\nS03,,5.2\n', ',');
    const plan = guessPlan(g);
    expect(plan.rowTitlesInFirstColumn).toBe(true);
    const r = gridToColumns(g, plan);
    expect(r.rowTitles).toEqual(['S01', 'S02', 'S03']);
    expect(r.columns).toEqual([
      [2.8, 3.6, null],
      [4.9, 5.2, 5.2],
    ]);
  });
  it('reads thousands separators and counts text cells', () => {
    expect(cellNumber('1,234.5', false)).toBe(1234.5);
    expect(cellNumber('3,7', true)).toBe(3.7);
    const r = gridToColumns([['A'], ['1'], ['n/a'], ['2']], { titlesInFirstRow: true, rowTitlesInFirstColumn: false, decimalComma: false });
    expect(r.columns[0]).toEqual([1, null, 2]);
    expect(r.skipped).toBe(1);
  });
});

function xlsx(): Uint8Array {
  const files: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Results &amp; notes" sheetId="1" r:id="rId1"/><sheet name="Empty" sheetId="2" r:id="rId2"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Type="ws" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="ws" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>Male</t></si><si><r><t>Fe</t></r><r><t>male</t></r></si></sst>'),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
        '<row r="2"><c r="A2"><v>54</v></c><c r="B2"><v>43</v></c></row>' +
        '<row r="3"><c r="B3"><f>SUM(B2)</f><v>34</v></c></row>' +
        '<row r="5"><c r="A5" t="inlineStr"><is><t>45</t></is></c></row>' +
        '</sheetData></worksheet>',
    ),
    'xl/worksheets/sheet2.xml': strToU8('<worksheet><sheetData/></worksheet>'),
  };
  return zipSync(files);
}

describe('xlsx', () => {
  it('reads shared strings, rich text, formulas, gaps and inline strings', () => {
    const sheets = parseXlsx(xlsx());
    expect(sheets.map((s) => s.name)).toEqual(['Results & notes', 'Empty']);
    expect(sheets[0].grid).toEqual([
      ['Male', 'Female'],
      ['54', '43'],
      ['', '34'],
      ['', ''],
      ['45', ''],
    ]);
    expect(sheets[1].grid).toEqual([]);
  });
  it('turns a workbook into columns', () => {
    const f = readImportFile('data.xlsx', xlsx());
    const r = gridToColumns(f.sheets[0].grid, guessPlan(f.sheets[0].grid));
    expect(r.titles).toEqual(['Male', 'Female']);
    expect(r.columns).toEqual([
      [54, null, null, 45],
      [43, 34, null, null],
    ]);
  });
  it('explains old .xls files', () => {
    expect(() => readImportFile('old.xls', new Uint8Array([1, 2]))).toThrow(/\.xlsx or \.csv/);
  });
});
