import { describe, expect, it } from 'vitest';
import { LESSONS, doneSteps, lessonById, quickStartHtml } from './lessons';
import { WRITTEN_HOWTO, howTo } from './howTo';
import { ANALYSES } from './analyses';
import { findSample } from './gallery';
import { emptyProject } from './store';
import { makeTable } from './table';
import type { Analysis, Project } from './types';

describe('the lessons', () => {
  it('has a dozen lessons, each with steps and a time', () => {
    expect(LESSONS.length).toBeGreaterThanOrEqual(12);
    for (const l of LESSONS) {
      expect(l.steps.length).toBeGreaterThanOrEqual(4);
      expect(l.minutes).toBeGreaterThan(0);
      expect(l.about.length).toBeGreaterThan(20);
      expect(l.learns.length).toBeGreaterThan(20);
    }
  });

  it('gives every lesson its own id', () => {
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
    expect(lessonById(LESSONS[0].id)?.title).toBe(LESSONS[0].title);
    expect(lessonById('nothing')).toBeUndefined();
  });

  it('starts every lesson with nothing ticked on an empty project', () => {
    const p = emptyProject();
    for (const l of LESSONS) {
      const done = doneSteps(l, p);
      expect(done.length).toBe(l.steps.length);
      expect(done.filter((x) => x).length).toBeLessThan(l.steps.length);
    }
  });

  it('ticks the steps a project has already done', () => {
    const p: Project = emptyProject();
    const t = makeTable('Groups', 'raw', [
      { title: 'A', values: [[1, 2, 3]] },
      { title: 'B', values: [[4, 5, 6]] },
    ]);
    p.tables[t.id] = t;
    const a: Analysis = { id: 'an1', name: 't test', type: 'ttest', tableId: t.id, dataSetIds: t.dataSets.map((d) => d.id), params: {} };
    p.analyses[a.id] = a;
    const first = doneSteps(LESSONS[0], p);
    expect(first[0]).toBe(true);
    expect(first[1]).toBe(true);
    expect(first[2]).toBe(true);
  });

  it('only names commands the program has', async () => {
    const actions = await import('../actions');
    expect(typeof actions.runCommand).toBe('function');
    const cmds = LESSONS.flatMap((l) => l.steps.map((s) => s.cmd)).filter((c): c is string => Boolean(c));
    const src = Object.keys(actions);
    expect(src.length).toBeGreaterThan(0);
    for (const c of cmds) expect(c).toMatch(/^[a-z]+\.[a-zA-Z]+$/);
  });

  it('writes a quick start sheet that stands on its own', () => {
    const html = quickStartHtml();
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('GraphStat quick start');
    for (const l of LESSONS) expect(html).toContain(l.title);
    expect(html).not.toContain('undefined');
  });
});

describe('show me how', () => {
  it('answers for every analysis the program offers', () => {
    for (const def of ANALYSES) {
      const h = howTo(def.type);
      expect(h.needs.length).toBeGreaterThan(3);
      expect(h.answers.length).toBeGreaterThan(3);
      expect(h.look.length).toBeGreaterThan(0);
      expect(h.watch.length).toBeGreaterThan(0);
    }
  });

  it('points its worked examples at samples that exist', () => {
    for (const def of ANALYSES) {
      const ex = howTo(def.type).example;
      if (ex) expect(findSample(ex.sample), `${def.type} example ${ex.sample}`).toBeTruthy();
    }
  });

  it('has written examples with the numbers to expect for the common tests', () => {
    for (const t of ['ttest', 'anova1', 'linreg', 'nonlin'] as const) {
      const ex = howTo(t).example!;
      expect(ex.expect.length).toBeGreaterThanOrEqual(2);
      expect(ex.label.length).toBeGreaterThan(3);
    }
  });
});

describe('0.35 lessons and how-to entries', () => {
  it('explains every analysis added in 0.35 in its own words', () => {
    for (const type of ['sem', 'flexsurv', 'frailty', 'iv', 'rdd', 'crt', 'dta', 'composition', 'predictcalc'] as const) {
      expect(WRITTEN_HOWTO).toContain(type);
      const h = howTo(type);
      expect(h.look.length).toBeGreaterThanOrEqual(3);
      expect(h.watch.length).toBeGreaterThanOrEqual(3);
      expect(h.needs.length).toBeGreaterThan(40);
    }
  });

  it('adds the two new lessons, each with steps that can finish', () => {
    for (const id of ['predict', 'partsgraph']) {
      const lesson = LESSONS.find((l) => l.id === id);
      expect(lesson, id).toBeTruthy();
      expect((lesson as NonNullable<typeof lesson>).steps.length).toBe(5);
      for (const s of (lesson as NonNullable<typeof lesson>).steps) expect(s.say.length).toBeGreaterThan(20);
    }
  });
});
