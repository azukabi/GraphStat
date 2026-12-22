// 0.23 dialogs: the data change log, help pages and the first-run tour.
import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, showToast, useStore } from '../../model/store';
import type { AuditEntry } from '../../model/types';
import { HELP_PAGES } from '../../model/help';
import { findSample } from '../../model/gallery';
import { openSample } from '../../actions';

const NO_AUDIT: AuditEntry[] = [];

function csvCell(s: string) {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function AuditDialog() {
  const log = useStore((s) => s.project.audit ?? NO_AUDIT);
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const f = q.trim().toLowerCase();
    return [...log].reverse().filter((e) => !f || e.what.toLowerCase().includes(f) || e.tables.some((t) => t.toLowerCase().includes(f)));
  }, [log, q]);
  const exportCsv = async () => {
    const text = ['Time,Change,Tables', ...log.map((e) => [new Date(e.at).toISOString(), e.what, e.tables.join('; ')].map(csvCell).join(','))].join('\n');
    const where = await window.gs.exportSave({ defaultName: 'Data change log.csv', ext: 'csv', bytes: new TextEncoder().encode(text) });
    if (where) showToast(`Saved the change log to ${where}.`);
  };
  return (
    <Modal
      title="Data Change Log"
      onCancel={closeDialog}
      onOk={closeDialog}
      okLabel="Close"
      width={680}
      extraButtons={
        <button className="btn audit-export" disabled={!log.length} onClick={() => void exportCsv()}>
          Export CSV…
        </button>
      }
    >
      <p className="muted">Every change to a data table, with the date and time: typing, pasting, excluding values, imports and more. It is saved in the project file, and undo does not erase it.</p>
      <input className="inp audit-filter" placeholder="Filter by change or table" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%', marginBottom: 8 }} />
      {rows.length === 0 ? (
        <p className="muted">{log.length ? 'Nothing matches.' : 'No data changes yet.'}</p>
      ) : (
        <div className="audit-scroll">
          <table className="res-table audit-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Change</th>
                <th>Table</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 1000).map((e, i) => (
                <tr key={i} className="audit-row">
                  <td>{new Date(e.at).toLocaleString()}</td>
                  <td>{e.what}</td>
                  <td>{e.tables.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

export function HelpDialog({ page }: { page?: string }) {
  const [id, setId] = useState(page ?? HELP_PAGES[0].id);
  const [q, setQ] = useState('');
  const f = q.trim().toLowerCase();
  const list = HELP_PAGES.filter((p) => !f || p.title.toLowerCase().includes(f) || p.body.some((b) => b.toLowerCase().includes(f)));
  const cur = HELP_PAGES.find((p) => p.id === id) ?? HELP_PAGES[0];
  return (
    <Modal title="Graph stat Help" onCancel={closeDialog} onOk={closeDialog} okLabel="Close" width={860}>
      <div className="help-dlg">
        <div className="help-side">
          <input className="inp help-search" placeholder="Search help" value={q} onChange={(e) => setQ(e.target.value)} />
          {list.map((p) => (
            <button key={p.id} className={`help-link ${p.id === cur.id ? 'on' : ''}`} onClick={() => setId(p.id)}>
              {p.title}
            </button>
          ))}
        </div>
        <div className="help-page">
          <h2>{cur.title}</h2>
          {cur.body.map((b, i) => (b.startsWith('- ') ? <li key={i}>{b.slice(2)}</li> : <p key={i}>{b}</p>))}
          {!!cur.tryIt?.length && (
            <div className="help-try">
              <b>Try it:</b>
              {cur.tryIt.map((id) => {
                const smp = findSample(id);
                return smp ? (
                  <button
                    key={id}
                    className="btn help-try-btn"
                    title={smp.description}
                    onClick={() => {
                      closeDialog();
                      openSample(id, true);
                    }}
                  >
                    {smp.label}
                  </button>
                ) : null;
              })}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

const TOUR = [
  { title: 'Welcome to Graph stat', text: 'Graph stat keeps data, results and graphs together in one project. Change a number and every result and graph that uses it updates by itself.' },
  { title: '1. Make a data table', text: 'Choose the kind of table that fits your experiment: Column for groups, XY for curves, Grouped for two factors, and so on. "Start with sample data" fills one in so you can try things.' },
  { title: '2. Analyze', text: 'Press the Analyze button in the Stats group of the toolbar. Not sure which test? Analyze > Which Test? asks a few questions and suggests one.' },
  { title: '3. Graph', text: 'Each table gets a graph straight away. Double-click any part of it to format it, or use Change Graph Type for another kind of graph.' },
  { title: '4. Share', text: 'Put graphs on a figure page (Insert > Layout) at journal sizes, then export as PDF, TIFF or PNG. Ctrl+K finds any command by name.' },
];

export function TourDialog() {
  const [i, setI] = useState(0);
  const done = () => {
    localStorage.setItem('gs.tourDone', '1');
    closeDialog();
  };
  const last = i === TOUR.length - 1;
  return (
    <Modal title="Quick Tour" onCancel={done} onOk={last ? done : () => setI(i + 1)} okLabel={last ? 'Start' : 'Next'} width={520} extraButtons={i > 0 ? <button className="btn" onClick={() => setI(i - 1)}>Back</button> : undefined}>
      <div className="tour-step">
        <h2>{TOUR[i].title}</h2>
        <p>{TOUR[i].text}</p>
        <div className="tour-dots">
          {TOUR.map((_, k) => (
            <span key={k} className={k === i ? 'on' : ''} />
          ))}
        </div>
      </div>
    </Modal>
  );
}
