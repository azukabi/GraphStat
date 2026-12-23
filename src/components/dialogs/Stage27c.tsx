// 0.27: the project check page — one list of everything worth looking at before the project,
// its figures or its numbers go anywhere else.
import { useMemo } from 'react';
import { Modal } from '../Modal';
import { closeDialog, setActive, showToast, useStore } from '../../model/store';
import { checkProject, checkSummary, checkText, type ProjectIssue } from '../../model/projectCheck';
import type { Id } from '../../model/types';

const AREAS: ProjectIssue['area'][] = ['Data', 'Analyses', 'Graphs', 'Figure pages', 'Project'];

export function ProjectCheckDialog() {
  const project = useStore((s) => s.project);
  const results = useStore((s) => s.results);
  const issues = useMemo(() => checkProject(project, results), [project, results]);
  const { warn, info, clean } = checkSummary(issues);
  const go = (id: Id | undefined) => {
    if (!id) return;
    closeDialog();
    setActive(id);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(checkText(project, issues));
    showToast('Copied the check list.');
  };
  const save = async () => {
    const where = await window.gs.exportSave({
      defaultName: `${project.title || 'Untitled'} check.txt`,
      ext: 'txt',
      bytes: new TextEncoder().encode(checkText(project, issues)),
    });
    if (where) showToast('Saved the check list.');
  };
  return (
    <Modal
      title="Project check"
      onOk={closeDialog}
      okLabel="Close"
      onCancel={closeDialog}
      width={760}
      extraButtons={
        <>
          <button className="btn check-copy" onClick={() => void copy()}>
            Copy
          </button>
          <button className="btn check-save" onClick={() => void save()}>
            Save as Text…
          </button>
        </>
      }
    >
      <div className="project-check">
        <p className={`check-head ${clean ? 'ok' : 'warn'}`}>
          {clean
            ? info
              ? `Nothing needs attention, and ${info} thing${info === 1 ? ' is' : 's are'} worth knowing.`
              : 'Nothing needs attention.'
            : `${warn} thing${warn === 1 ? '' : 's'} to look at${info ? `, and ${info} worth knowing.` : '.'}`}
        </p>
        <p className="muted">
          These are the things that usually hold a figure or a table up: missing titles, type too small to read, assumptions a test leans on,
          values left out, and pages whose graphs do not match. Click a name to open that sheet.
        </p>
        {AREAS.map((area) => {
          const mine = issues.filter((i) => i.area === area);
          if (!mine.length) return null;
          return (
            <div key={area} className={`check-group check-${area.split(' ')[0].toLowerCase()}`}>
              <div className="side-head">{area}</div>
              {mine.map((i, k) => (
                <div key={k} className={`check-row-item lvl-${i.level}`}>
                  <span className={`chk-dot ${i.level}`} />
                  {i.sheetId ? (
                    <button className="linkish check-sheet" onClick={() => go(i.sheetId as Id)}>
                      {i.sheet}
                    </button>
                  ) : null}
                  <span className="check-text">{i.text}</span>
                </div>
              ))}
            </div>
          );
        })}
        {clean && <p className="muted">The project has been looked over: data, analyses, graphs and figure pages.</p>}
      </div>
    </Modal>
  );
}
