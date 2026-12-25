// 0.34: the Learn panel. It sits beside the sheet, drives the real program and ticks each step off.
import { useMemo, useState } from 'react';
import { closeLearn, showToast, useStore } from '../model/store';
import { runCommand } from '../actions';
import { LESSONS, doneSteps, finishedLessons, forgetProgress, lessonById, markFinished, quickStartHtml } from '../model/lessons';

export function LearnPanel() {
  const learn = useStore((s) => s.learn);
  const project = useStore((s) => s.project);
  const [finished, setFinished] = useState<string[]>(() => finishedLessons());
  const lesson = learn?.lessonId ? lessonById(learn.lessonId) : undefined;
  const done = useMemo(() => (lesson ? doneSteps(lesson, project) : []), [lesson, project]);
  if (!learn) return null;

  const openLesson = (id: string) => useStore.setState({ learn: { lessonId: id, step: 0 } });
  const setStep = (step: number) => useStore.setState({ learn: { lessonId: learn.lessonId, step } });

  const printSheet = async () => {
    const bytes = await window.gs.reportPdf({ html: quickStartHtml(), pageSize: navigator.language === 'en-US' ? 'Letter' : 'A4' });
    const where = await window.gs.exportSave({ defaultName: 'GraphStat quick start.pdf', ext: 'pdf', bytes });
    if (where) showToast(`Saved the quick start sheet to ${where}.`);
  };

  if (!lesson) {
    return (
      <aside className="learn-panel">
        <header className="learn-head">
          <h2>Learn</h2>
          <button className="btn learn-close" title="Close the Learn panel" onClick={closeLearn}>
            ×
          </button>
        </header>
        <p className="muted learn-intro">
          Each lesson walks you through the program itself: you do the steps in GraphStat and the panel ticks them off as
          they are done. Nothing here is a video, and nothing needs the internet.
        </p>
        <div className="learn-list">
          {LESSONS.map((l) => (
            <button key={l.id} className={`learn-item${finished.includes(l.id) ? ' done' : ''}`} data-lesson={l.id} onClick={() => openLesson(l.id)}>
              <span className="learn-item-title">
                {finished.includes(l.id) ? '✓ ' : ''}
                {l.title}
              </span>
              <span className="learn-item-about">{l.about}</span>
              <span className="learn-item-time">{l.minutes} min · {l.steps.length} steps</span>
            </button>
          ))}
        </div>
        <div className="learn-foot">
          <button className="btn learn-print" onClick={() => void printSheet()}>
            Printable quick start…
          </button>
          {finished.length > 0 && (
            <button className="btn learn-forget" onClick={() => { forgetProgress(); setFinished([]); }}>
              Start again
            </button>
          )}
        </div>
      </aside>
    );
  }

  const i = Math.min(learn.step, lesson.steps.length - 1);

  const last = i === lesson.steps.length - 1;
  const finish = () => {
    markFinished(lesson.id);
    setFinished(finishedLessons());
    useStore.setState({ learn: { lessonId: '', step: 0 } });
  };

  return (
    <aside className="learn-panel">
      <header className="learn-head">
        <h2>{lesson.title}</h2>
        <button className="btn learn-close" title="Close the Learn panel" onClick={closeLearn}>
          ×
        </button>
      </header>
      <p className="muted learn-learns">{lesson.learns}</p>
      <ol className="learn-steps">
        {lesson.steps.map((s, k) => (
          <li key={k} className={`learn-step${k === i ? ' on' : ''}${done[k] ? ' ticked' : ''}`}>
            <button className="learn-step-jump" onClick={() => setStep(k)}>
              <span className="learn-tick">{done[k] ? '✓' : k === i ? '●' : '○'}</span>
              <span className="learn-say">{s.say}</span>
            </button>
            {k === i && s.hint ? <p className="learn-hint muted">{s.hint}</p> : null}
            {k === i && s.cmd ? (
              <button
                className="btn primary learn-do"
                onClick={() => {
                  runCommand(s.cmd!);
                }}
              >
                {s.cmdLabel ?? 'Do it for me'}
              </button>
            ) : null}
          </li>
        ))}
      </ol>
      <div className="learn-foot">
        <button className="btn learn-back" disabled={i === 0} onClick={() => setStep(i - 1)}>
          Back
        </button>
        {last ? (
          <button className="btn primary learn-finish" onClick={finish}>
            Finish
          </button>
        ) : (
          <button className="btn primary learn-next" onClick={() => setStep(i + 1)}>
            Next
          </button>
        )}
        <button className="btn learn-all" onClick={() => useStore.setState({ learn: { lessonId: '', step: 0 } })}>
          All lessons
        </button>
      </div>
    </aside>
  );
}
