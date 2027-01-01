// 0.32: compare this project with a saved version or with another project file.
import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, showToast, useStore } from '../../model/store';
import { compareProjects, diffSummary, diffText, type ProjectDiff } from '../../model/compareProjects';
import { deserialize } from '../../file/io';
import type { Project } from '../../model/types';

type Side = { kind: 'now' } | { kind: 'version'; id: string } | { kind: 'file'; path: string; project: Project };

function label(side: Side, project: Project): string {
  if (side.kind === 'now') return 'This project now';
  if (side.kind === 'file') return side.path.split(/[\\/]/).pop() ?? 'Another file';
  const v = project.versions?.find((x) => x.id === side.id);
  return v ? `Saved version “${v.name}”` : 'A saved version';
}

function resolve(side: Side, project: Project): Project | null {
  if (side.kind === 'now') return project;
  if (side.kind === 'file') return side.project;
  const v = project.versions?.find((x) => x.id === side.id);
  if (!v) return null;
  try {
    return JSON.parse(v.data) as Project;
  } catch {
    return null;
  }
}

export function CompareDialog() {
  const project = useStore((s) => s.project);
  const versions = project.versions ?? [];
  const [left, setLeft] = useState<Side>(versions.length ? { kind: 'version', id: versions[versions.length - 1].id } : { kind: 'now' });
  const [right, setRight] = useState<Side>({ kind: 'now' });
  const [diff, setDiff] = useState<ProjectDiff | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const options = useMemo(
    () => [{ value: 'now', text: 'This project now' }, ...versions.map((v) => ({ value: `v:${v.id}`, text: `Saved version: ${v.name}` })), { value: 'file', text: 'Another project file…' }],
    [versions],
  );

  const pick = async (value: string, set: (s: Side) => void) => {
    if (value === 'now') return set({ kind: 'now' });
    if (value.startsWith('v:')) return set({ kind: 'version', id: value.slice(2) });
    const path = await window.gs.openDialog();
    if (!path) return;
    try {
      const bytes = await window.gs.readFile(path);
      set({ kind: 'file', path, project: deserialize(bytes) });
    } catch (e) {
      showToast(`Could not read that project: ${(e as Error).message}`, 'error');
    }
  };

  useEffect(() => {
    const a = resolve(left, project);
    const b = resolve(right, project);
    setDiff(a && b ? compareProjects(a, b, label(left, project), label(right, project)) : null);
  }, [left, right, project]);

  const value = (s: Side) => (s.kind === 'now' ? 'now' : s.kind === 'version' ? `v:${s.id}` : 'file');

  return (
    <Modal
      title="Compare Two Projects"
      width={760}
      onCancel={closeDialog}
      okLabel="Close"
      onOk={closeDialog}
      extraButtons={
        <>
          <button
            className="btn cmp-copy"
            disabled={!diff}
            onClick={() => void navigator.clipboard.writeText(diffText(diff!)).then(() => showToast('The comparison was copied.'))}
          >
            Copy
          </button>
          <button
            className="btn cmp-save"
            disabled={!diff}
            onClick={async () => {
              const p = await window.gs.saveDialog('comparison.txt');
              if (!p) return;
              await window.gs.writeFile(p, new TextEncoder().encode(diffText(diff!)));
              showToast('The comparison was saved.');
            }}
          >
            Save as Text…
          </button>
        </>
      }
    >
      <div className="form compare-form">
        <p className="muted">
          Pick what to compare. Sheets are matched by their place in the project, and by name when two separate files
          are compared, so a renamed sheet still lines up.
        </p>
        <div className="cmp-sides">
          <label>
            Left (the older one){' '}
            <select className="inp cmp-left" value={value(left)} onChange={(e) => void pick(e.target.value, setLeft)}>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.text}
                </option>
              ))}
            </select>
          </label>
          <label>
            Right (the newer one){' '}
            <select className="inp cmp-right" value={value(right)} onChange={(e) => void pick(e.target.value, setRight)}>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.text}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!diff && <p className="muted">That version could not be read.</p>}
        {diff && (
          <>
            <p className="cmp-summary">
              <b>{label(left, project)}</b> → <b>{label(right, project)}</b>: {diffSummary(diff)}
            </p>
            {diff.sections.length === 0 && <p className="muted">Nothing differs in the sheets, their data, their settings or their graphs.</p>}
            <div className="cmp-list">
              {diff.sections.map((s) => (
                <section key={s.title} className="cmp-section">
                  <h4>{s.title}</h4>
                  <ul>
                    {s.lines.map((l, i) => {
                      const key = `${s.title}:${i}`;
                      const isOpen = open[key] ?? i < 3;
                      return (
                        <li key={i} className={`cmp-line cmp-${l.kind}`}>
                          <span className="cmp-mark">{l.kind === 'added' ? '+' : l.kind === 'removed' ? '−' : '~'}</span>
                          {l.detail?.length ? (
                            <button className="link cmp-toggle" onClick={() => setOpen({ ...open, [key]: !isOpen })}>
                              {l.text} ({l.detail.length})
                            </button>
                          ) : (
                            l.text
                          )}
                          {l.detail && isOpen && (
                            <ul className="cmp-detail">
                              {l.detail.map((d, j) => (
                                <li key={j}>{d}</li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
