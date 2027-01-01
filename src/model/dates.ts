// Dates and times (0.27). A date is kept as a plain number: days since 1 January 1970, with the
// time of day as the fraction. Every analysis and graph then works on it as it works on any
// number, and the difference between two dates is a number of days.

export const DAY_MS = 86400000;

/** The date a serial number stands for, read in UTC so that no time zone shifts a day. */
export function serialToDate(serial: number): Date {
  return new Date(Math.round(serial * DAY_MS));
}

export function dateToSerial(d: Date): number {
  return d.getTime() / DAY_MS;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type DateOrder = 'dmy' | 'mdy' | 'ymd';

/** The formats offered for a date axis and for date columns. */
export const DATE_FORMATS: [string, string][] = [
  ['auto', 'Choose to fit the axis'],
  ['yyyy-MM-dd', '2026-12-23'],
  ['dd/MM/yyyy', '23/12/2026'],
  ['MM/dd/yyyy', '12/23/2026'],
  ['d MMM yyyy', '23 Dec 2026'],
  ['MMM yyyy', 'Dec 2026'],
  ['MMMM', 'December'],
  ['yyyy', '2026'],
  ['dd/MM HH:mm', '23/12 14:05'],
  ['HH:mm', '14:05'],
  ['HH:mm:ss', '14:05:30'],
];

const pad = (n: number, w = 2) => String(Math.abs(n)).padStart(w, '0');

/** A serial number written out, using the tokens of DATE_FORMATS. */
export function formatDate(serial: number, format = 'yyyy-MM-dd'): string {
  if (!Number.isFinite(serial)) return '';
  const d = serialToDate(serial);
  const parts: Record<string, string> = {
    yyyy: String(d.getUTCFullYear()),
    yy: pad(d.getUTCFullYear() % 100),
    MMMM: MONTHS[d.getUTCMonth()],
    MMM: MONTHS[d.getUTCMonth()].slice(0, 3),
    MM: pad(d.getUTCMonth() + 1),
    dd: pad(d.getUTCDate()),
    EEE: DAYS[d.getUTCDay()].slice(0, 3),
    HH: pad(d.getUTCHours()),
    mm: pad(d.getUTCMinutes()),
    ss: pad(d.getUTCSeconds()),
    d: String(d.getUTCDate()),
    M: String(d.getUTCMonth() + 1),
    H: String(d.getUTCHours()),
  };
  return format.replace(/yyyy|yy|MMMM|MMM|MM|dd|EEE|HH|mm|ss|d|M|H/g, (t) => parts[t] ?? t);
}

const MONTH_NAME = /^([a-z]{3,})$/i;

function monthFromName(s: string): number | null {
  const low = s.toLowerCase();
  const i = MONTHS.findIndex((m) => m.toLowerCase().startsWith(low.slice(0, 3)));
  return i < 0 ? null : i + 1;
}

/**
 * A date typed or imported as text, as a serial number. Understands 2026-12-23, 23/12/2026,
 * 12/23/2026, 23 Dec 2026 and Dec 23, 2026, each with an optional time of day.
 * `order` settles 03/04/2026, which is March or April depending on where you are.
 */
export function parseDate(text: string, order: DateOrder = 'dmy'): number | null {
  const s = String(text ?? '').trim();
  if (!s) return null;
  const tm = /(?:^|[ T])(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?\s*(am|pm)?$/i.exec(s);
  let time = 0;
  let head = s;
  if (tm) {
    let h = Number(tm[1]);
    const ap = tm[4]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (h > 23 || Number(tm[2]) > 59) return null;
    time = (h * 3600 + Number(tm[2]) * 60 + Number(tm[3] ?? 0)) / 86400;
    head = s.slice(0, tm.index).trim();
    if (!head) return time; // a bare time of day, on day zero
  }
  const bits = head.split(/[\s./\-,]+/).filter(Boolean);
  if (bits.length === 1 && /^\d{8}$/.test(bits[0])) bits.splice(0, 1, bits[0].slice(0, 4), bits[0].slice(4, 6), bits[0].slice(6));
  if (bits.length !== 3) return null;
  let y: number | null = null;
  let mo: number | null = null;
  let da: number | null = null;
  const named = bits.findIndex((b) => MONTH_NAME.test(b));
  if (named >= 0) {
    mo = monthFromName(bits[named]);
    const rest = bits.filter((_, i) => i !== named).map(Number);
    if (rest.some((n) => !Number.isInteger(n))) return null;
    // The four-digit number is the year; otherwise the larger one is.
    const yi = rest.findIndex((n) => n > 31);
    y = yi >= 0 ? rest[yi] : rest[1];
    da = yi >= 0 ? rest[1 - yi] : rest[0];
  } else {
    const n = bits.map(Number);
    if (n.some((v) => !Number.isInteger(v))) return null;
    const ord: DateOrder = bits[0].length === 4 ? 'ymd' : order;
    if (ord === 'ymd') [y, mo, da] = n;
    else if (ord === 'mdy') [mo, da, y] = n;
    else [da, mo, y] = n;
  }
  if (y === null || mo === null || da === null) return null;
  if (y < 100) y += y < 70 ? 2000 : 1900;
  if (mo < 1 || mo > 12 || da < 1 || da > 31 || y < 1 || y > 9999) return null;
  const d = new Date(Date.UTC(y, mo - 1, da));
  // Date rolls 31 April over to 1 May: a date that rolls over was never a real date.
  if (d.getUTCFullYear() !== y || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== da) return null;
  return dateToSerial(d) + time;
}

/**
 * Whether a column of text holds dates, and in which order its day and month come.
 * A column counts as dates when nearly every filled cell parses.
 */
export function looksLikeDates(values: (string | null | undefined)[]): { dates: boolean; order: DateOrder } {
  const filled = values.map((v) => String(v ?? '').trim()).filter((v) => v !== '');
  if (filled.length < 2) return { dates: false, order: 'dmy' };
  // Plain numbers are numbers, not dates, whatever they could mean.
  if (filled.every((v) => /^-?\d+(\.\d+)?$/.test(v))) return { dates: false, order: 'dmy' };
  const score = (o: DateOrder) => filled.filter((v) => parseDate(v, o) !== null).length;
  const dmy = score('dmy');
  const mdy = score('mdy');
  const best = Math.max(dmy, mdy);
  if (best < filled.length * 0.9) return { dates: false, order: 'dmy' };
  // When both orders read every cell, the first number above 12 settles it.
  let order: DateOrder = dmy >= mdy ? 'dmy' : 'mdy';
  if (dmy === mdy) {
    for (const v of filled) {
      const m = /^(\d{1,2})[./-](\d{1,2})[./-]/.exec(v);
      if (!m) continue;
      if (Number(m[1]) > 12) {
        order = 'dmy';
        break;
      }
      if (Number(m[2]) > 12) {
        order = 'mdy';
        break;
      }
    }
  }
  return { dates: true, order };
}

const STEPS: { days: number; format: string }[] = [
  { days: 1 / 1440, format: 'HH:mm' },
  { days: 5 / 1440, format: 'HH:mm' },
  { days: 15 / 1440, format: 'HH:mm' },
  { days: 1 / 24, format: 'HH:mm' },
  { days: 3 / 24, format: 'dd/MM HH:mm' },
  { days: 6 / 24, format: 'dd/MM HH:mm' },
  { days: 1, format: 'd MMM' },
  { days: 2, format: 'd MMM' },
  { days: 7, format: 'd MMM' },
  { days: 14, format: 'd MMM' },
];

/** Round, readable ticks for a date axis, with the format that suits their spacing. */
export function dateTicks(lo: number, hi: number, target = 6): { ticks: number[]; format: string } {
  if (!(hi > lo)) return { ticks: [lo], format: 'yyyy-MM-dd' };
  const span = hi - lo;
  for (const st of STEPS) {
    if (span / st.days > target * 1.6) continue;
    const ticks: number[] = [];
    // Days and longer start at midnight; shorter steps start at a round hour or minute.
    const first = Math.ceil(lo / st.days - 1e-9) * st.days;
    for (let v = first; v <= hi + 1e-9; v += st.days) ticks.push(+v.toFixed(9));
    // Inside a day the date adds nothing, so the clock alone is the label.
    if (ticks.length) return { ticks, format: span < 1.2 ? 'HH:mm' : st.format };
  }
  // Months and years: step by calendar months so every tick is the first of a month.
  const months = span / 30.44;
  for (const step of [1, 2, 3, 6]) {
    if (months / step > target * 1.6) continue;
    return { ticks: monthTicks(lo, hi, step), format: step >= 6 ? 'MMM yyyy' : 'MMM yyyy' };
  }
  const years = span / 365.25;
  let ystep = 1;
  for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000]) {
    ystep = s;
    if (years / s <= target * 1.6) break;
  }
  const ticks: number[] = [];
  const y0 = serialToDate(lo).getUTCFullYear();
  for (let y = Math.ceil(y0 / ystep) * ystep; ; y += ystep) {
    const v = dateToSerial(new Date(Date.UTC(y, 0, 1)));
    if (v > hi + 1e-9) break;
    if (v >= lo - 1e-9) ticks.push(v);
    if (ticks.length > 200) break;
  }
  return { ticks, format: 'yyyy' };
}

function monthTicks(lo: number, hi: number, step: number): number[] {
  const d = serialToDate(lo);
  let y = d.getUTCFullYear();
  let m = Math.ceil(d.getUTCMonth() / step) * step;
  if (m > 11) {
    m = 0;
    y++;
  }
  const out: number[] = [];
  for (let i = 0; i < 400; i++) {
    const v = dateToSerial(new Date(Date.UTC(y, m, 1)));
    if (v > hi + 1e-9) break;
    if (v >= lo - 1e-9) out.push(v);
    m += step;
    while (m > 11) {
      m -= 12;
      y++;
    }
  }
  return out;
}

/** How a date is written on an axis: the chosen format, or the one that fits the ticks. */
export function dateLabel(serial: number, format: string | undefined, auto: string): string {
  return formatDate(serial, !format || format === 'auto' ? auto : format);
}
