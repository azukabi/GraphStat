import { describe, expect, it } from 'vitest';
import { dateTicks, dateToSerial, formatDate, looksLikeDates, parseDate, serialToDate } from './dates';

const serial = (y: number, m: number, d: number) => dateToSerial(new Date(Date.UTC(y, m - 1, d)));

describe('reading dates', () => {
  it('reads the usual written forms', () => {
    const want = serial(2026, 12, 23);
    for (const s of ['2026-12-23', '23/12/2026', '23-12-2026', '23.12.2026', '23 Dec 2026', 'December 23, 2026', '20261223']) {
      expect(parseDate(s)).toBe(want);
    }
    expect(parseDate('12/23/2026', 'mdy')).toBe(want);
    expect(parseDate('23/12/26')).toBe(want);
  });

  it('keeps the time of day as part of the day', () => {
    expect(parseDate('2026-12-23 06:00')).toBe(serial(2026, 12, 23) + 0.25);
    expect(parseDate('2026-12-23T12:00:00')).toBe(serial(2026, 12, 23) + 0.5);
    expect(parseDate('23/12/2026 1:30 pm')).toBeCloseTo(serial(2026, 12, 23) + (13 * 60 + 30) / 1440, 9);
    expect(parseDate('06:00')).toBe(0.25);
  });

  it('refuses what is not a date', () => {
    for (const s of ['', 'Control', '31/04/2026', '2026-13-01', '12', 'n/a', '1,234']) expect(parseDate(s)).toBeNull();
  });

  it('reads the day first or the month first, as the column shows', () => {
    expect(looksLikeDates(['01/02/2026', '15/02/2026', '28/02/2026'])).toEqual({ dates: true, order: 'dmy' });
    expect(looksLikeDates(['01/02/2026', '02/15/2026', '02/28/2026'])).toEqual({ dates: true, order: 'mdy' });
    expect(looksLikeDates(['2026-01-05', '2026-02-05']).dates).toBe(true);
    expect(looksLikeDates(['1.5', '2.5', '3.5']).dates).toBe(false);
    expect(looksLikeDates(['Control', 'Treated']).dates).toBe(false);
    expect(looksLikeDates(['2026-01-05']).dates).toBe(false);
    // One stray cell does not stop a column of dates being dates.
    expect(looksLikeDates(['01/02/2026', '02/02/2026', '03/02/2026', '04/02/2026', '05/02/2026', '06/02/2026', '07/02/2026', '08/02/2026', '09/02/2026', 'missing']).dates).toBe(true);
  });
});

describe('writing dates', () => {
  it('fills in the format tokens', () => {
    const v = serial(2026, 12, 23) + (14 * 60 + 5) / 1440;
    expect(formatDate(v, 'yyyy-MM-dd')).toBe('2026-12-23');
    expect(formatDate(v, 'd MMM yyyy')).toBe('23 Dec 2026');
    expect(formatDate(v, 'MMMM')).toBe('December');
    expect(formatDate(v, 'dd/MM HH:mm')).toBe('23/12 14:05');
    expect(formatDate(v, 'EEE')).toBe('Wed');
  });

  it('writes back what it read', () => {
    const v = parseDate('23 Dec 2026')!;
    expect(formatDate(v, 'dd/MM/yyyy')).toBe('23/12/2026');
    expect(serialToDate(v).getUTCDate()).toBe(23);
  });
});

describe('ticks on a date axis', () => {
  const span = (a: [number, number, number], b: [number, number, number]) => dateTicks(serial(...a), serial(...b));

  it('steps by day over a fortnight', () => {
    const t = span([2026, 3, 1], [2026, 3, 8]);
    expect(t.ticks.every((v) => Number.isInteger(v))).toBe(true);
    expect(t.ticks.length).toBeGreaterThan(3);
    expect(t.ticks.length).toBeLessThan(12);
    expect(t.format).toBe('d MMM');
  });

  it('steps by month over a year and by year over a century', () => {
    const m = span([2026, 1, 1], [2026, 12, 31]);
    expect(m.format).toBe('MMM yyyy');
    expect(m.ticks.map((v) => serialToDate(v).getUTCDate()).every((d) => d === 1)).toBe(true);
    const y = span([1920, 1, 1], [2020, 1, 1]);
    expect(y.format).toBe('yyyy');
    expect(y.ticks.map((v) => serialToDate(v).getUTCFullYear())).toContain(2000);
    expect(y.ticks.length).toBeLessThan(12);
  });

  it('steps by hour or minute inside a day', () => {
    const h = dateTicks(serial(2026, 3, 1), serial(2026, 3, 1) + 0.5);
    expect(h.format).toBe('HH:mm');
    expect(h.ticks.length).toBeGreaterThan(2);
    const mi = dateTicks(0, 1 / 48);
    expect(mi.format).toBe('HH:mm');
    expect(mi.ticks.length).toBeGreaterThan(2);
  });

  it('never runs away on a huge or empty span', () => {
    expect(dateTicks(serial(1000, 1, 1), serial(3000, 1, 1)).ticks.length).toBeLessThan(30);
    expect(dateTicks(5, 5).ticks).toEqual([5]);
  });
});
