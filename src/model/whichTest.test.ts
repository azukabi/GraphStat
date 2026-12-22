import { describe, expect, it } from 'vitest';
import { ANALYSES } from './analyses';
import { suggestTests, type Answers } from './whichTest';

describe('which-test guide', () => {
  it('suggests the usual tests', () => {
    expect(suggestTests({ goal: 'compare', groups: 'two', normal: 'yes' })[0].label).toMatch(/Unpaired t test/);
    expect(suggestTests({ goal: 'compare', groups: 'two', paired: true, normal: 'no' })[0].label).toBe('Wilcoxon matched-pairs test');
    expect(suggestTests({ goal: 'compare', groups: 'more', normal: 'no' })[0].label).toBe('Kruskal-Wallis test');
    expect(suggestTests({ goal: 'compare', groups: 'more', factors: 2 })[0].type).toBe('anova2');
    expect(suggestTests({ goal: 'compare', groups: 'two', bayes: true })[0].type).toBe('bayesT');
    expect(suggestTests({ goal: 'relate', repeated: true })[0].type).toBe('rmcorr');
    expect(suggestTests({ goal: 'predict', outcome: 'yesno' })[0].type).toBe('mlogistic');
    expect(suggestTests({ goal: 'survival' })[1].type).toBe('rmst');
  });

  it('only suggests analyses that exist, on a table they apply to', () => {
    const goals: Answers[] = [];
    for (const goal of ['compare', 'relate', 'predict', 'survival', 'counts', 'agree', 'explore'] as const)
      for (const groups of ['one', 'two', 'more'] as const)
        for (const normal of ['yes', 'no'] as const)
          for (const extra of [{}, { paired: true }, { paired: true, factors: 2 as const }, { factors: 2 as const }, { nested: true }, { shape: 'line' as const }, { shape: 'curve' as const }, { repeated: true }, { outcome: 'count' as const }, { agreeKind: 'raters' as const }, { agreeKind: 'items' as const }, { bayes: true }])
            goals.push({ goal, groups, normal, ...extra });
    for (const a of goals)
      for (const s of suggestTests(a)) {
        const def = ANALYSES.find((d) => d.type === s.type);
        expect(def, s.type).toBeTruthy();
        expect((def!.tables ?? ['column']).includes(s.table), `${s.type} on ${s.table}`).toBe(true);
      }
  });
});
