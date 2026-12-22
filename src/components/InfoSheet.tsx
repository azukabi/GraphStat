// Info sheets (0.13): free-text notes about the experiment plus named constants. A constant's value
// shows in any text box on a graph or layout that contains {its name}.
import { useState } from 'react';
import { edit, useStore } from '../model/store';
import type { Id, InfoSheet as Info } from '../model/types';

function change(id: Id, label: string, fn: (i: Info) => void) {
  edit(label, (p) => {
    const i = p.infos?.[id];
    if (i) fn(i as Info);
  });
}

export function InfoSheet({ id }: { id: Id }) {
  const info = useStore((s) => s.project.infos?.[id]);
  const [notes, setNotes] = useState<string | null>(null);
  if (!info) return null;
  return (
    <div className="sheet info-sheet">
      <div className="sheet-head">
        <h2>{info.name}</h2>
        <span className="muted">Notes and constants kept with the project. Type {'{name}'} in any text on a graph or layout to show a constant's value there.</span>
      </div>
      <div className="info-body">
        <section>
          <h3>Constants</h3>
          <table className="info-constants">
            <thead>
              <tr>
                <th>Name</th>
                <th>Value</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {info.constants.map((c, i) => (
                <tr key={i}>
                  <td>
                    <input className="inp info-name" value={c.name} onChange={(e) => change(id, 'Edit constant', (x) => (x.constants[i].name = e.target.value))} />
                  </td>
                  <td>
                    <input className="inp info-value" value={c.value} onChange={(e) => change(id, 'Edit constant', (x) => (x.constants[i].value = e.target.value))} />
                  </td>
                  <td>
                    <button className="btn small" title="Remove this constant" onClick={() => change(id, 'Remove constant', (x) => x.constants.splice(i, 1))}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn small info-add" onClick={() => change(id, 'Add constant', (x) => x.constants.push({ name: `Constant ${x.constants.length + 1}`, value: '' }))}>
            + Add constant
          </button>
        </section>
        <section className="info-notes-wrap">
          <h3>Notes</h3>
          <textarea
            className="info-notes"
            value={notes ?? info.notes}
            placeholder="Experiment, protocol, who ran it, anything else worth keeping with the data."
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => {
              if (notes !== null && notes !== info.notes) change(id, 'Edit notes', (x) => (x.notes = notes));
              setNotes(null);
            }}
            onKeyDown={(e) => e.stopPropagation()}
          />
        </section>
      </div>
    </div>
  );
}
