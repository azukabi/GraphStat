import { useEffect, useState } from 'react';
import { edit, useStore } from '../model/store';
import type { Id } from '../model/types';

const OPEN_KEY = 'gs.notesOpen';

/** Notes kept with any sheet (0.14): a panel under the sheet that opens and closes. */
export function SheetNotes({ id }: { id: Id }) {
  const saved = useStore((s) => s.project.notes?.[id] ?? '');
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === '1');
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved, id]);
  useEffect(() => {
    const on = (e: Event) => setOpen((e as CustomEvent<boolean>).detail);
    window.addEventListener('gs-notes', on);
    return () => window.removeEventListener('gs-notes', on);
  }, []);
  const toggle = () => {
    const v = !open;
    setOpen(v);
    localStorage.setItem(OPEN_KEY, v ? '1' : '0');
  };
  const commit = () => {
    if (text === saved) return;
    edit('Edit sheet notes', (p) => {
      if (!p.notes) p.notes = {};
      if (text.trim()) p.notes[id] = text;
      else delete p.notes[id];
    });
  };
  return (
    <div className={`sheet-notes ${open ? 'open' : ''}`}>
      <button className="sheet-notes-head" onClick={toggle} aria-expanded={open} title={open ? 'Hide notes' : 'Show notes for this sheet'}>
        <span className="caret">{open ? '▾' : '▸'}</span> Notes{!open && saved ? `: ${saved.split('\n')[0].slice(0, 80)}` : ''}
      </button>
      {open && (
        <textarea
          className="sheet-notes-text"
          value={text}
          placeholder="Notes about this sheet: where the data came from, what you changed, what to check. Saved with the project."
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.stopPropagation()}
        />
      )}
    </div>
  );
}

/** Opens the notes panel of the sheet on screen (View > Sheet Notes). */
export function showSheetNotes() {
  localStorage.setItem(OPEN_KEY, '1');
  window.dispatchEvent(new CustomEvent('gs-notes', { detail: true }));
  setTimeout(() => (document.querySelector('.sheet-notes-text') as HTMLTextAreaElement | null)?.focus(), 30);
}
