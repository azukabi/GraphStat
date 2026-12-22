import { describe, expect, it } from 'vitest';
import { readDta, readJsonData, readOds, readSav, readXpt } from './statFiles';

// Node's fs is loaded by name so the app's type check (browser types only) does not need Node types.
const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (p: URL, enc?: string) => Uint8Array & string };
const at = (f: string) => new URL(`./__fixtures__/${f}`, import.meta.url);
const load = (f: string) => new Uint8Array(readFileSync(at(f)));
const expected = JSON.parse(readFileSync(at('expected.json'), 'utf8')) as string[][];
const upper = (g: string[][]) => [g[0].map((h) => h.toLowerCase()), ...g.slice(1)];

describe('files from other statistics programs', () => {
  it.each(['sample.sav', 'sample-rows.sav', 'sample.zsav'])('SPSS %s', (f) => {
    expect(readSav(load(f))[0].grid).toEqual(expected);
  });
  it.each(['sample-114.dta', 'sample-117.dta', 'sample-118.dta', 'sample-119.dta'])('Stata %s', (f) => {
    expect(readDta(load(f))[0].grid).toEqual(expected);
  });
  it('SAS transport', () => {
    const s = readXpt(load('sample.xpt'));
    expect(s[0].name).toBe('TRIAL');
    expect(upper(s[0].grid)).toEqual(expected);
  });
  it('OpenDocument spreadsheet', () => {
    const s = readOds(load('sample.ods'));
    expect(s[0].name).toBe('Trial');
    expect(s[0].grid).toEqual(expected);
  });
  it('JSON in its common shapes', () => {
    const rec = [{ a: 1, b: 'x' }, { a: 2.5, c: true }];
    expect(readJsonData(JSON.stringify(rec))[0].grid).toEqual([['a', 'b', 'c'], ['1', 'x', ''], ['2.5', '', 'true']]);
    expect(readJsonData(JSON.stringify({ a: [1, 2], b: [3] }))[0].grid).toEqual([['a', 'b'], ['1', '3'], ['2', '']]);
    expect(readJsonData(JSON.stringify({ columns: ['a'], data: [[1], [2]] }))[0].grid).toEqual([['a'], ['1'], ['2']]);
    expect(() => readJsonData('{"a": 1}')).toThrow(/does not hold a table/);
  });
});
