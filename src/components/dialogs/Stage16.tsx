import { useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, setActive, showToast } from '../../model/store';
import type { PrismImport } from '../../file/prismFiles';
import { addTable, uniqueName } from '../../actions';

const kindName: Record<string, string> = { column: 'Column', xy: 'XY', grouped: 'Grouped', contingency: 'Contingency', survival: 'Survival', parts: 'Parts of a total', nested: 'Nested', multivar: 'Multiple variables' };

/** Choose which tables of a Prism file to bring in. */
export function PrismImportDialog({ fileName, data }: { fileName: string; data: PrismImport }) {
  // Empty tables (Prism keeps blank sheets) start unticked.
  const [pick, setPick] = useState<Set<number>>(() => new Set(data.tables.flatMap((t, i) => (t.rowCount > 0 ? [i] : []))));
  const toggle = (i: number, on: boolean) =>
    setPick((s) => {
      const n = new Set(s);
      if (on) n.add(i);
      else n.delete(i);
      return n;
    });
  const go = () => {
    const chosen = data.tables.filter((_, i) => pick.has(i));
    let first: string | null = null;
    for (const t of chosen) {
      t.name = uniqueName(t.name);
      addTable(t);
      first ??= t.id;
    }
    if (first) setActive(first);
    closeDialog();
    showToast(`Imported ${chosen.length} table${chosen.length === 1 ? '' : 's'} from ${fileName}.${data.skipped.length ? ` Not imported: ${data.skipped.join('; ')}.` : ''}`);
  };
  return (
    <Modal title={`Import from ${fileName}`} onOk={go} okLabel="Import" okDisabled={!pick.size} onCancel={closeDialog} width={640}>
      <div className="form prism-import">
        <p className="muted">
          Only the data comes in: values, titles, replicates, row titles and excluded values. Analyses and graphs are not read; make them in Graph stat with Analyze and the graph tools.
        </p>
        <div className="side-head">Data tables ({data.tables.length})</div>
        <div className="prism-list">
          {data.tables.map((t, i) => (
            <label key={t.id} className="check-row">
              <input type="checkbox" className="prism-table" checked={pick.has(i)} onChange={(e) => toggle(i, e.target.checked)} /> {t.name}
              <span className="muted small">
                {' '}
                {kindName[t.kind] ?? t.kind}, {t.dataSets.length} data set{t.dataSets.length === 1 ? '' : 's'}, {t.rowCount} row{t.rowCount === 1 ? '' : 's'}
                {t.replicates && t.replicates > 1 ? `, ${t.replicates} replicates` : ''}
              </span>
            </label>
          ))}
          {!data.tables.length && <p className="muted">No data tables with values were found.</p>}
        </div>
        {data.tables.length > 1 && (
          <div className="radio-row">
            <button className="btn small" onClick={() => setPick(new Set(data.tables.map((_, i) => i)))}>
              Select all
            </button>
            <button className="btn small" onClick={() => setPick(new Set())}>
              Select none
            </button>
          </div>
        )}
        {data.skipped.length > 0 && <p className="warn">Could not be read: {data.skipped.join('; ')}</p>}
      </div>
    </Modal>
  );
}
