import { useEffect, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, redo, selectDrawing, undo, useStore } from '../../model/store';
import { newId } from '../../model/ids';
import type { Drawing, Id } from '../../model/types';
import { insetPicture } from '../../graph/inset';

/** Insert > Inset Graph: another graph of the project, drawn live inside this one. */
export function InsetGraphDialog({ graphId }: { graphId: Id }) {
  const project = useStore((s) => s.project);
  const others = project.order.filter((id) => project.graphs[id] && id !== graphId);
  const [pick, setPick] = useState<Id | undefined>(others[0]);
  const [size, setSize] = useState(40);
  const ok = () => {
    if (!pick) return;
    const pic = insetPicture(pick);
    const host = project.graphs[graphId];
    const w = Math.round(((host.plotWidth ?? 360) * size) / 100);
    const h = pic ? Math.round((w * pic.h) / pic.w) : Math.round(w * 0.75);
    const x = 60 + (host.plotWidth ?? 360) - w;
    const d: Drawing = { id: newId(), kind: 'image', x, y: 30, x2: x + w, y2: 30 + h, inset: pick, color: '#222222', width: 0.75 };
    edit('Insert inset graph', (p) => {
      const g = p.graphs[graphId];
      g.drawings = [...(g.drawings ?? []), d];
    });
    selectDrawing({ graphId, id: d.id });
    closeDialog();
  };
  return (
    <Modal title="Insert Inset Graph" onOk={ok} okDisabled={!pick} onCancel={closeDialog} width={460}>
      <div className="form inset-dialog">
        <p className="muted">The inset shows another graph of this project and updates when its data change. Drag it into place and resize it with the Select tool.</p>
        {others.length === 0 ? (
          <p className="warn">This project has no other graph yet. Make one first.</p>
        ) : (
          <div className="ds-picks" style={{ maxHeight: 220, overflow: 'auto' }}>
            {others.map((id) => (
              <label key={id} className="check-row">
                <input type="radio" className="inset-pick" checked={pick === id} onChange={() => setPick(id)} /> {project.graphs[id].name}
              </label>
            ))}
          </div>
        )}
        <label className="field">
          <span className="field-label">Width (% of the plot):</span>
          <select className="inp" value={size} onChange={(e) => setSize(Number(e.target.value))}>
            {[25, 33, 40, 50, 60].map((v) => (
              <option key={v} value={v}>
                {v}%
              </option>
            ))}
          </select>
        </label>
      </div>
    </Modal>
  );
}

/** View > Undo History: every change since the project was opened; click one to go back (or forward) to just after it. */
export function HistoryDialog() {
  const undoSteps = useStore((s) => s.undo);
  const redoSteps = useStore((s) => s.redo);
  const done = undoSteps.map((u) => u.label);
  const ahead = [...redoSteps].reverse().map((u) => u.label);
  const goTo = (target: number) => {
    let now = useStore.getState().undo.length;
    while (now > target && useStore.getState().undo.length) {
      undo();
      now--;
    }
    while (now < target && useStore.getState().redo.length) {
      redo();
      now++;
    }
  };
  const row = (label: string, target: number, state: 'done' | 'current' | 'ahead') => (
    <button key={target} className={`hist-row ${state}`} onClick={() => goTo(target)} title={state === 'ahead' ? 'Redo up to here' : 'Go back to just after this change'}>
      <span className="hist-n">{target}</span>
      {label}
      {state === 'current' && <span className="hist-now">now</span>}
    </button>
  );
  return (
    <Modal title="Undo History" onOk={closeDialog} okLabel="Close" onCancel={closeDialog} width={460}>
      <div className="history-list">
        {row('Opened or new project', 0, done.length === 0 ? 'current' : 'done')}
        {done.map((l, i) => row(l, i + 1, i === done.length - 1 ? 'current' : 'done'))}
        {ahead.map((l, i) => row(l, done.length + i + 1, 'ahead'))}
      </div>
      <p className="muted small">Greyed steps were undone; click one to redo up to it. Making a new change clears them.</p>
    </Modal>
  );
}

type Shortcut = { cmd: string; label: string; builtIn: string; current: string };

/** A key press as an Electron accelerator, such as CmdOrCtrl+Shift+K. */
function accelOf(e: React.KeyboardEvent): string | null {
  const k = e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return null;
  const named: Record<string, string> = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Escape: 'Esc', '+': 'Plus' };
  let key = named[k] ?? (k.length === 1 ? k.toUpperCase() : k);
  if (/^F\d{1,2}$/.test(k)) key = k;
  const mods = [e.ctrlKey || e.metaKey ? 'CmdOrCtrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : ''].filter(Boolean);
  // A shortcut needs a modifier, except the function keys.
  if (!mods.length && !/^F\d{1,2}$/.test(key)) return null;
  return [...mods, key].join('+');
}

const pretty = (a: string) => (navigator.platform.startsWith('Mac') ? a.replace('CmdOrCtrl', '⌘').replace('Alt', '⌥').replace('Shift', '⇧').replace(/\+/g, '') : a.replace('CmdOrCtrl', 'Ctrl'));

/** View > Keyboard Shortcuts: give any menu command a shortcut of your own. */
export function ShortcutsDialog() {
  const [list, setList] = useState<Shortcut[] | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [listening, setListening] = useState<string | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    void window.gs.shortcutsList?.().then((l) => setList(l));
  }, []);
  const cur = (s: Shortcut) => (s.cmd in edits ? edits[s.cmd] : s.current);
  const all = list ?? [];
  const used = new Map<string, number>();
  for (const s of all) if (cur(s)) used.set(cur(s), (used.get(cur(s)) ?? 0) + 1);
  const shown = all.filter((s) => !q || s.label.toLowerCase().includes(q.toLowerCase()) || cur(s).toLowerCase().includes(q.toLowerCase()));
  const ok = async () => {
    if (list) {
      const map: Record<string, string> = {};
      for (const s of list) {
        const v = cur(s);
        if (v !== s.builtIn) map[s.cmd] = v;
      }
      await window.gs.shortcutsSet(map);
    }
    closeDialog();
  };
  return (
    <Modal title="Keyboard Shortcuts" onOk={ok} onCancel={closeDialog} width={620} okDisabled={[...used.values()].some((n) => n > 1)}>
      <div className="form shortcuts">
        <p className="muted">Click a shortcut, then press the keys you want (with Ctrl{navigator.platform.startsWith('Mac') ? ' or ⌘' : ''}, Alt or Shift, or a function key). Clear removes it; Reset brings back the built-in one.</p>
        <input className="inp an-search" placeholder="Search commands…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="shortcut-list">
          {!list && <p className="muted">Loading…</p>}
          {shown.map((s) => {
            const v = cur(s);
            const clash = !!v && (used.get(v) ?? 0) > 1;
            return (
              <div key={s.cmd} className={`shortcut-row ${clash ? 'clash' : ''}`}>
                <span className="sc-label">{s.label}</span>
                <button
                  className={`btn small sc-key ${listening === s.cmd ? 'on' : ''}`}
                  onClick={() => setListening(s.cmd)}
                  onBlur={() => setListening((l) => (l === s.cmd ? null : l))}
                  onKeyDown={(e) => {
                    if (listening !== s.cmd) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.key === 'Escape') return setListening(null);
                    const a = accelOf(e);
                    if (a) {
                      setEdits({ ...edits, [s.cmd]: a });
                      setListening(null);
                    }
                  }}
                >
                  {listening === s.cmd ? 'Press keys…' : v ? pretty(v) : '—'}
                </button>
                <button className="btn small" disabled={!v} onClick={() => setEdits({ ...edits, [s.cmd]: '' })}>
                  Clear
                </button>
                <button className="btn small" disabled={v === s.builtIn} onClick={() => setEdits({ ...edits, [s.cmd]: s.builtIn })}>
                  Reset
                </button>
                {clash && <span className="warn small">Used twice</span>}
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}
