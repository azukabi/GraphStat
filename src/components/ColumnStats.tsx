import type { DataTable } from '../model/types';
import { columnValues } from '../model/table';
import { sig4 } from '../model/format';
import { runCommand } from '../actions';

function stats(v: number[]) {
  const n = v.length;
  if (!n) return null;
  const s = [...v].sort((a, b) => a - b);
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null;
  const q = (p: number) => {
    const h = (n - 1) * p;
    const lo = Math.floor(h);
    return s[lo] + (s[Math.min(n - 1, lo + 1)] - s[lo]) * (h - lo);
  };
  return { n, mean, sd, sem: sd !== null ? sd / Math.sqrt(n) : null, median: q(0.5), min: s[0], max: s[n - 1], cv: sd !== null && mean !== 0 ? (100 * sd) / Math.abs(mean) : null };
}

/** Live column statistics under a data table (0.17): they skip blanks and excluded values. */
export function ColumnStats({ table }: { table: DataTable }) {
  if (table.yFormat !== 'raw') return null;
  const sets = table.dataSets.filter((d) => !d.text?.some((t) => t)).map((d) => ({ d, s: stats(columnValues(d)), excl: d.excluded.length }));
  if (!sets.some((x) => x.s)) return null;
  const rows: [string, (x: NonNullable<ReturnType<typeof stats>>) => number | null][] = [
    ['N', (x) => x.n],
    ['Mean', (x) => x.mean],
    ['SD', (x) => x.sd],
    ['SEM', (x) => x.sem],
    ['Median', (x) => x.median],
    ['Minimum', (x) => x.min],
    ['Maximum', (x) => x.max],
    ['CV (%)', (x) => x.cv],
  ];
  return (
    <div className="col-stats">
      <div className="col-stats-head">
        <b>Column statistics</b>
        <span className="muted small"> Blank and excluded values are left out. They update as you type.</span>
        <button className="btn small" onClick={() => runCommand('view.colStats')}>
          Hide
        </button>
      </div>
      <div className="col-stats-scroll">
        <table className="res-table">
          <thead>
            <tr>
              <th />
              {sets.map(({ d }) => (
                <th key={d.id}>{d.title}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, f]) => (
              <tr key={label}>
                <td className="res-label">{label}</td>
                {sets.map(({ d, s }) => (
                  <td key={d.id} className="num">
                    {s ? (label === 'N' ? String(f(s)) : f(s) === null ? '' : sig4(f(s) as number)) : ''}
                  </td>
                ))}
              </tr>
            ))}
            {sets.some((x) => x.excl) && (
              <tr>
                <td className="res-label">Excluded</td>
                {sets.map(({ d, excl }) => (
                  <td key={d.id} className="num">
                    {excl || ''}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
