import { useMemo, useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, showToast } from '../../model/store';
import { gridToColumns, guessPlan, type ImportedFile, type ImportPlan } from '../../file/importData';
import { makeMultivarTable, makeTable } from '../../model/table';
import { cellNumber } from '../../file/importData';
import { addTable, uniqueName } from '../../actions';

const PREVIEW_ROWS = 12;
const PREVIEW_COLS = 8;

export function ImportDialog({ file }: { file: ImportedFile }) {
  const [sheetIndex, setSheetIndex] = useState(() => Math.max(0, file.sheets.findIndex((s) => s.grid.length > 0)));
  const sheet = file.sheets[sheetIndex];
  const [plan, setPlan] = useState<ImportPlan>(() => guessPlan(sheet.grid));
  const [asVars, setAsVars] = useState(!!file.fromStats);
  const [link, setLink] = useState(!!file.path && !file.fromStats);
  const result = useMemo(() => gridToColumns(sheet.grid, plan), [sheet, plan]);
  const baseName = file.name.replace(/\.[^.]+$/, '');

  const chooseSheet = (i: number) => {
    setSheetIndex(i);
    setPlan(guessPlan(file.sheets[i].grid));
  };

  // Multiple variables: every column with content, numbers as numbers and the rest as text.
  const vars = useMemo(() => {
    if (!asVars) return [];
    const g = sheet.grid;
    const body = plan.titlesInFirstRow ? g.slice(1) : g;
    const head = plan.titlesInFirstRow ? g[0] ?? [] : [];
    const c0 = plan.rowTitlesInFirstColumn ? 1 : 0;
    const w = Math.max(0, ...g.map((r) => r.length)) - c0;
    const out: { title: string; values: (number | string | null)[] }[] = [];
    for (let c = 0; c < w; c++) {
      const values = body.map((r) => {
        const t = (r[c + c0] ?? '').trim();
        if (t === '') return null;
        const v = cellNumber(t, plan.decimalComma);
        return typeof v === 'number' ? v : t;
      });
      if (values.some((v) => v !== null)) out.push({ title: head[c + c0] || `Variable ${c + 1}`, values });
    }
    return out;
  }, [asVars, sheet, plan]);
  const canImport = asVars ? vars.length > 0 : result.columns.length > 0;

  const create = () => {
    if (!canImport) return;
    const name = uniqueName(file.sheets.length > 1 ? `${baseName} – ${sheet.name}` : baseName);
    if (asVars) {
      const t = makeMultivarTable(name, vars);
      const body = plan.titlesInFirstRow ? sheet.grid.slice(1) : sheet.grid;
      t.rowTitles = Array.from({ length: t.rowCount }, (_, r) => (plan.rowTitlesInFirstColumn ? body[r]?.[0] || null : null));
      addTable(t);
      closeDialog();
      showToast(`Imported ${vars.length} variable${vars.length === 1 ? '' : 's'} and ${t.rowCount} rows into a multiple variables table.`);
      return;
    }
    const table = makeTable(
      name,
      'raw',
      result.columns.map((values, i) => ({ title: result.titles[i], values: [values] })),
    );
    table.rowTitles = result.rowTitles.slice(0, table.rowCount);
    while (table.rowTitles.length < table.rowCount) table.rowTitles.push(null);
    if (link && file.path) table.link = { path: file.path, sheet: sheet.name, plan, updated: Date.now() };
    addTable(table);
    closeDialog();
    showToast(
      `Imported ${result.columns.length} column${result.columns.length === 1 ? '' : 's'} and ${table.rowCount} rows.` +
        (result.skipped ? ` ${result.skipped} cell${result.skipped === 1 ? '' : 's'} with text were left blank.` : ''),
    );
  };

  const g = sheet.grid;
  const width = Math.min(PREVIEW_COLS, Math.max(0, ...g.map((r) => r.length)));
  return (
    <Modal title={`Import ${file.name}`} onOk={create} okLabel="Import" okDisabled={!canImport} onCancel={closeDialog} width={820}>
      <div className="form">
        {file.sheets.length > 1 && (
          <Field label="Worksheet">
            <select className="inp" value={sheetIndex} onChange={(e) => chooseSheet(Number(e.target.value))}>
              {file.sheets.map((s, i) => (
                <option key={i} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <label className="check-row">
          <input type="radio" className="import-as-column" checked={!asVars} onChange={() => setAsVars(false)} /> Column table: each column becomes a data set; cells with text are left blank
        </label>
        <label className="check-row">
          <input type="radio" className="import-as-vars" checked={asVars} onChange={() => (setAsVars(true), setLink(false))} /> Multiple variables table: each column is a variable and each row a case; text such as group names is kept
        </label>
        <label className="check-row">
          <input type="checkbox" checked={plan.titlesInFirstRow} onChange={(e) => setPlan({ ...plan, titlesInFirstRow: e.target.checked })} /> The first row holds column titles
        </label>
        <label className="check-row">
          <input type="checkbox" checked={plan.rowTitlesInFirstColumn} onChange={(e) => setPlan({ ...plan, rowTitlesInFirstColumn: e.target.checked })} /> The first column holds row titles
        </label>
        <label className="check-row">
          <input type="checkbox" checked={plan.decimalComma} onChange={(e) => setPlan({ ...plan, decimalComma: e.target.checked })} /> Numbers use a decimal comma (3,7 means 3.7)
        </label>
        {file.path && !asVars && (
          <label className="check-row">
            <input type="checkbox" className="link-file" checked={link} onChange={(e) => setLink(e.target.checked)} /> Link to the file: import it again whenever it changes, and update analyses and graphs
          </label>
        )}
        <div className="side-head">
          File preview ({g.length} rows{g.length > PREVIEW_ROWS ? `, first ${PREVIEW_ROWS} shown` : ''})
        </div>
        <div className="import-preview">
          <table>
            <tbody>
              {g.slice(0, PREVIEW_ROWS).map((r, i) => (
                <tr key={i} className={i === 0 && plan.titlesInFirstRow ? 'hdr' : ''}>
                  {Array.from({ length: width }, (_, c) => (
                    <td key={c} className={c === 0 && plan.rowTitlesInFirstColumn ? 'rowtitle' : ''}>
                      {r[c] ?? ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={canImport ? 'muted' : 'warn'}>
          {asVars
            ? vars.length
              ? `Will import ${vars.length} variable${vars.length === 1 ? '' : 's'}: ${vars.slice(0, 6).map((v) => v.title).join(', ')}${vars.length > 6 ? '…' : ''}`
              : 'Nothing was found to import. Check the options above.'
            : result.columns.length
            ? `Will import ${result.columns.length} data set${result.columns.length === 1 ? '' : 's'}: ${result.titles.slice(0, 6).join(', ')}${result.titles.length > 6 ? '…' : ''}`
            : 'No numbers were found to import. Check the options above.'}
        </p>
      </div>
    </Modal>
  );
}
