import { describe, expect, it } from 'vitest';
import { convertTableFormat, makeTable, summaryCell, subTitles } from './table';

describe('summary data formats (0.13)', () => {
  it('reads each format as mean, SD, SEM and N', () => {
    expect(summaryCell('meanSEMN', 10, 2, 4)).toMatchObject({ mean: 10, sd: 4, sem: 2, n: 4 });
    expect(summaryCell('meanCVN', 20, 10, 5)).toMatchObject({ sd: 2, n: 5 });
    expect(summaryCell('meanSEM', 10, 2, null)).toMatchObject({ sd: null, sem: 2, n: null });
    expect(summaryCell('meanErr', 10, 3, 1)?.fixed).toEqual([9, 13]);
    expect(summaryCell('meanLimits', 10, 14, 7)?.fixed).toEqual([7, 14]);
    expect(subTitles('meanCV')).toEqual(['Mean', '%CV']);
  });

  it('converts raw replicates to mean, SEM and N and back to means', () => {
    const t = makeTable('T', 'raw', [{ title: 'A', values: [[2, 4, 6]] }, { title: 'B', values: [[1, 1, 4]] }]);
    const s = convertTableFormat(t, 'meanSEMN');
    expect(s.rowCount).toBe(1);
    expect(s.dataSets[0].sub.map((c) => c[0])).toEqual([4, 2 / Math.sqrt(3), 3]);
    const sd = convertTableFormat(s, 'meanSDN');
    expect(sd.dataSets[0].sub[1][0]).toBeCloseTo(2);
    const lim = convertTableFormat(sd, 'meanLimits');
    expect(lim.dataSets[0].sub.map((c) => c[0])).toEqual([4, 6, 2]);
    const back = convertTableFormat(sd, 'raw');
    expect(back.dataSets[1].sub).toEqual([[2]]);
    expect(back.rowCount).toBe(1);
  });
});
