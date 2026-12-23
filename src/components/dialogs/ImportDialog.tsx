import { useMemo, useState } from 'react';
import { Field, Modal } from '../Modal';
import { closeDialog, showToast, useStore } from '../../model/store';
import { gridToColumns, guessPlan, type ImportedFile, type ImportPlan } from '../../file/importData';
import { makeMultivarTable, makeTable } from '../../model/table';
import { describePlates, findKinetic, findPlates, kineticColumns, wellColumns } from '../../file/plateRead';
import { duplicateTable, gridToVariables, tableFromGrid } from '../../file/importTables';
import { addTable, uniqueName } from '../../actions';

const PREVIEW_ROWS = 12;
const PREVIEW_COLS = 8;

export function ImportDialog({ file }: { file: ImportedFile }) {
  const [sheetIndex, setSheetIndex] = useState(() => Math.max(0, file.sheets.findIndex((s) => s.grid.length > 0)));
  const sheet = file.sheets[sheetIndex];
  const [plan, setPlan] = useState<ImportPlan>(() => guessPlan(sheet.grid));
  const [asVars, setAsVars] = useState(!!file.fromStats);
  const [link, setLink] = useState(!!file.path && !file.fromStats);
  const filled = file.sheets.filter((s) => s.grid.length > 0);
  const [allSheets, setAllSheets] = useState(false);
  const result = useMemo(() => gridToColumns(sheet.grid, plan), [sheet, plan]);
  // A plate reader or another instrument writes the plate's own shape, not a table: offer to read it.
  const instrument = useMemo(() => {
    const plates = findPlates(sheet.grid);
    const kinetic = plates.length ? null : findKinetic(sheet.grid);
    return { plates, kinetic, found: plates.length > 0 || kinetic !== null };
  }, [sheet]);
  const [asPlate, setAsPlate] = useState(false);
  const plateCols = useMemo(
    () => (!instrument.found ? [] : instrument.kinetic ? kineticColumns(instrument.kinetic) : wellColumns(instrument.plates)),
    [instrument],
  );
  const baseName = file.name.replace(/\.[^.]+$/, '');

  const chooseSheet = (i: number) => {
    setSheetIndex(i);
    setPlan(guessPlan(file.sheets[i].grid));
    setAsPlate(false);
  };

  // Multiple variables: every column with content, numbers as numbers and the rest as text.
  const vars = useMemo(() => (asVars ? gridToVariables(sheet.grid, plan) : []), [asVars, sheet, plan]);
  const canImport = asPlate ? plateCols.length > 0 : asVars ? vars.length > 0 : result.columns.length > 0;

  // The same file imported twice makes two tables that look alike: say so before it happens.
  const tables = useStore((st) => st.project.tables);
  const already = useMemo(() => {
    if (allSheets || asPlate || !canImport) return null;
    const t = tableFromGrid('check', sheet.grid, asVars, plan).table;
    return t ? (duplicateTable(tables, t) ?? null) : null;
  }, [allSheets, asPlate, canImport, sheet, asVars, plan, tables]);

  const create = () => {
    if (allSheets && filled.length > 1) {
      // Every sheet becomes its own table, each with the layout guessed from its own cells.
      let n = 0;
      let same = 0;
      for (const sh of filled) {
        const { table } = tableFromGrid(uniqueName(`${baseName} – ${sh.name}`), sh.grid, asVars);
        if (!table) continue;
        if (duplicateTable(useStore.getState().project.tables, table)) same++;
        addTable(table);
        n++;
      }
      closeDialog();
      showToast(
        n ? `Imported ${n} worksheet${n === 1 ? '' : 's'} as ${n} table${n === 1 ? '' : 's'}.${same ? ` ${same} of them hold data the project already had.` : ''}` : 'No sheet had data to import.',
        n ? 'info' : 'error',
      );
      return;
    }
    if (!canImport) return;
    if (asPlate) {
      const t = makeMultivarTable(uniqueName(baseName), plateCols);
      addTable(t);
      closeDialog();
      showToast(
        instrument.kinetic
          ? `Read ${instrument.kinetic.wells.length} wells at ${instrument.kinetic.times.length} times: ${t.rowCount} rows.`
          : `Read ${instrument.plates.length} plate${instrument.plates.length === 1 ? '' : 's'}: ${t.rowCount} wells, one row each.`,
      );
      return;
    }
    const name = uniqueName(file.sheets.length > 1 ? `${baseName} – ${sheet.name}` : baseName);
    if (asVars) {
      const t = tableFromGrid(name, sheet.grid, true, plan).table!;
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
    <Modal title={`Import ${file.name}`} onOk={create} okLabel="Import" okDisabled={!canImport && !(allSheets && filled.length > 1)} onCancel={closeDialog} width={820}>
      <div className="form">
        {filled.length > 1 && (
          <label className="check-row">
            <input type="checkbox" className="import-all-sheets" checked={allSheets} onChange={(e) => (setAllSheets(e.target.checked), e.target.checked && setLink(false))} /> Import every worksheet ({filled.length}) as its own table
          </label>
        )}
        {file.sheets.length > 1 && !allSheets && (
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
        {instrument.found && !allSheets && (
          <label className="check-row">
            <input
              type="checkbox"
              className="import-as-plate"
              checked={asPlate}
              onChange={(e) => (setAsPlate(e.target.checked), e.target.checked && setLink(false))}
            />{' '}
            This looks like an instrument file. {describePlates(instrument.plates, instrument.kinetic)} Read it as one row per well.
          </label>
        )}
        {!asPlate && (
          <>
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
          </>
        )}
        {file.path && !asVars && !allSheets && (
          <label className="check-row">
            <input type="checkbox" className="link-file" checked={link} onChange={(e) => setLink(e.target.checked)} /> Link to the file: import it again whenever it changes, and update analyses and graphs
          </label>
        )}
        {already && (
          <p className="warn-text import-dup">
            This is the same data as the table “{already.name}”, which is already in the project. Importing it again makes a second copy.
          </p>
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
          {asPlate
            ? `Will import ${plateCols.length} columns and ${plateCols[0]?.values.length ?? 0} rows: ${plateCols.map((c) => c.title).join(', ')}`
            : asVars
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
