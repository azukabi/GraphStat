import { describe, expect, it } from 'vitest';
import { makeTable } from '../model/table';
import { dataSignature, duplicateTable } from './importTables';

const t = (name: string, a: number[], b: number[]) => makeTable(name, 'raw', [{ title: 'A', values: [a] }, { title: 'B', values: [b] }]);

describe('the same data imported twice', () => {
  it('matches two tables with the same values whatever they are called', () => {
    const one = t('Plate 1', [1, 2, 3], [4, 5, 6]);
    const two = t('Plate 1 (2)', [1, 2, 3], [4, 5, 6]);
    expect(dataSignature(one)).toBe(dataSignature(two));
    expect(duplicateTable({ [one.id]: one }, two)?.name).toBe('Plate 1');
  });

  it('tells apart different values, different titles and a different order', () => {
    const one = t('A', [1, 2, 3], [4, 5, 6]);
    expect(dataSignature(one)).not.toBe(dataSignature(t('A', [1, 2, 3.5], [4, 5, 6])));
    expect(dataSignature(one)).not.toBe(dataSignature(t('A', [4, 5, 6], [1, 2, 3])));
    const renamed = t('A', [1, 2, 3], [4, 5, 6]);
    renamed.dataSets[1].title = 'C';
    expect(dataSignature(one)).not.toBe(dataSignature(renamed));
  });

  it('does not match a table against itself and finds nothing when the project is empty', () => {
    const one = t('A', [1, 2], [3, 4]);
    expect(duplicateTable({ [one.id]: one }, one)).toBeUndefined();
    expect(duplicateTable({}, one)).toBeUndefined();
  });
});
