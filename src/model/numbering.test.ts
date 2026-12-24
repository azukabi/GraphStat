import { describe, expect, it } from 'vitest';
import { DEFAULT_NUMBERING, danglingRefs, labelOf, numberProject, numbered, numberingText, resolveRefs, settingsOf, type NumberingSettings } from './numbering';
import type { Project } from './types';

function project(): Project {
  const p: Project = {
    formatVersion: 1, id: 'p', title: 'Study', tables: {}, analyses: {}, graphs: {}, layouts: {}, order: [],
  };
  p.tables.t1 = { id: 't1', name: 'Wound data' } as never;
  p.analyses.a1 = { id: 'a1', name: 'One-way ANOVA' } as never;
  p.graphs.g1 = { id: 'g1', name: 'Wound closure' } as never;
  p.analyses.a2 = { id: 'a2', name: 'Survival' } as never;
  p.graphs.g2 = { id: 'g2', name: 'Kaplan-Meier' } as never;
  p.layouts!.l1 = { id: 'l1', name: 'Figure page 1' } as never;
  p.order = ['t1', 'a1', 'g1', 'a2', 'g2', 'l1'];
  return p;
}

const on = (extra?: Partial<NumberingSettings>): NumberingSettings => ({ ...DEFAULT_NUMBERING, on: true, ...extra });

describe('figure and table numbers', () => {
  it('numbers figures and tables separately, in the order of the sheets', () => {
    const items = numberProject(project(), on());
    expect(items.map((i) => `${i.label}: ${i.name}`)).toEqual([
      'Table 1: One-way ANOVA',
      'Figure 1: Wound closure',
      'Table 2: Survival',
      'Figure 2: Kaplan-Meier',
      'Figure 3: Figure page 1',
    ]);
  });

  it('renumbers when a sheet moves', () => {
    const p = project();
    p.order = ['t1', 'a1', 'g2', 'g1', 'a2', 'l1'];
    expect(labelOf(p, 'g1', on())).toBe('Figure 2');
    expect(labelOf(p, 'g2', on())).toBe('Figure 1');
  });

  it('counts only what the settings say counts', () => {
    const graphsOnly = numberProject(project(), on({ figures: 'graphs' }));
    expect(graphsOnly.filter((i) => i.kind === 'figure').map((i) => i.name)).toEqual(['Wound closure', 'Kaplan-Meier']);
    const withData = numberProject(project(), on({ tables: 'both' }));
    expect(withData.find((i) => i.name === 'Wound data')?.label).toBe('Table 1');
    expect(withData.find((i) => i.name === 'One-way ANOVA')?.label).toBe('Table 2');
  });

  it('starts where it is told and uses the words it is given', () => {
    const items = numberProject(project(), on({ figureStart: 4, figureWord: 'Fig.' }));
    expect(items.find((i) => i.kind === 'figure')?.label).toBe('Fig. 4');
  });

  it('says nothing at all until numbering is turned on', () => {
    expect(settingsOf(project()).on).toBe(false);
    expect(labelOf(project(), 'g1')).toBeNull();
  });

  it('resolves a reference written in a note or a caption', () => {
    const items = numberProject(project(), on());
    expect(resolveRefs('Closure is shown in [fig:Wound closure], the test in [table:One-way ANOVA].', items))
      .toBe('Closure is shown in Figure 1, the test in Table 1.');
  });

  it('leaves a reference to nothing alone, and can list them', () => {
    const items = numberProject(project(), on());
    const text = 'See [fig:Nothing here] and [fig:Wound closure].';
    expect(resolveRefs(text, items)).toBe('See [fig:Nothing here] and Figure 1.');
    expect(danglingRefs(text, items)).toEqual(['[fig:Nothing here]']);
  });

  it('does not put the same number on a caption twice', () => {
    expect(numbered('Wound closure over time.', 'Figure 1')).toBe('Figure 1. Wound closure over time.');
    expect(numbered('Figure 1. Wound closure over time.', 'Figure 1')).toBe('Figure 1. Wound closure over time.');
    expect(numbered('A caption.', null)).toBe('A caption.');
  });

  it('writes a list to paste into a manuscript', () => {
    expect(numberingText(numberProject(project(), on())).split('\n')[0]).toBe('Table 1\tOne-way ANOVA');
  });
});
