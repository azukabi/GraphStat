// 0.34: "Show me how" — what each analysis needs, what it answers, and an example to try.
import { ANALYSES, analysisDef } from './analyses';
import { SAMPLE_ANALYSIS } from './gallery';
import type { AnalysisType } from './types';

export type HowTo = {
  /** How the data must be laid out. */
  needs: string;
  /** What question it answers, in the reader's words. */
  answers: string;
  /** What to read first in the results, in order. */
  look: string[];
  /** The traps worth naming. */
  watch: string[];
  /** A worked example from the sample gallery. */
  example?: { sample: string; label: string; expect: string[] };
};

const HOW: Partial<Record<AnalysisType, HowTo>> = {
  ttest: {
    needs: 'Two columns of a Column table, one group each. For a paired test, one subject per row, so the row is the pair.',
    answers: 'Are the averages of these two groups further apart than the scatter within them can explain?',
    look: ['The difference between the means, with its 95% confidence interval.', 'The P value.', 'n in each group, which the table repeats so you can check nothing was left out.'],
    watch: ['Paired means the same subject measured twice, not two groups of the same size.', 'Unequal spread: turn on Welch\u2019s correction, which costs nothing when the spreads match.', 'Two columns of ratios or concentrations usually belong on a log scale first.'],
    example: { sample: 'twoGroups', label: 'Two groups: enzyme activity', expect: ['The difference is 8.83 U/mg (95% CI 5.71 to 12.0).', 't = 6.105 with 13 degrees of freedom, P = 0.000037.', 'Control n = 8, knock-down n = 7.'] },
  },
  anova1: {
    needs: 'One Column table with one column per group, or a Grouped table for two factors.',
    answers: 'Does anything differ across these groups, and if so which pairs?',
    look: ['The overall P value: it says only that something differs.', 'The pairwise table: each difference, its adjusted P value and its interval.', 'R\u00b2, which says how much of the scatter the grouping accounts for.'],
    watch: ['Choose the comparisons before you see the data: every pair, or every group against one control.', 'Repeated measures means the same subjects in every column; ticking it when they are not makes the P value too small.', 'A group with far wider scatter than the rest wants Brown-Forsythe or Welch instead.'],
    example: { sample: 'threeGroups', label: 'Three groups: plant height', expect: ['Means 12.79, 15.17 and 17.91 cm.', 'F = 84.65, P < 0.0001.', 'Every pair differs, the largest gap being 5.12 cm.'] },
  },
  linreg: {
    needs: 'An XY table: X in the first column, Y beside it. Leave Y blank on a row to interpolate that X, or X blank to read a value off the line.',
    answers: 'How much does Y change per unit of X, and how well does a straight line hold?',
    look: ['The slope with its 95% interval: this is the finding.', 'R\u00b2, how much of the scatter the line accounts for.', 'The P value for a slope of zero.'],
    watch: ['R\u00b2 near 1 does not mean a line is right: look at the points about it.', 'Only fit over the range you measured; beyond it the line is a guess.', 'If X carries its own measurement error, use Deming regression instead.'],
    example: { sample: 'xyLine', label: 'Standard curve: protein assay', expect: ['Slope 0.03153 absorbance per µg, intercept 0.0497.', 'R\u00b2 = 0.9991.', 'The two unknowns interpolate to 5.09 and 8.99 µg.'] },
  },
  nonlin: {
    needs: 'An XY table with the dose, or its log, on X and the response on Y. Replicates sit side by side in one data set.',
    answers: 'Where is the half-way point of the curve, how high does it reach, and do two curves differ?',
    look: ['EC50 or IC50 with its confidence interval.', 'Bottom, top and slope.', 'The curve drawn through the points, and R\u00b2.'],
    watch: ['Without points on both plateaus the half-way point is guesswork, whatever the interval says.', 'Fit the log of the concentration, not the concentration.', 'Compare two curves with the F test rather than by eye.'],
    example: { sample: 'xyDose', label: 'Dose-response, in triplicate', expect: ['Agonist alone: log EC50 \u2212 7.20, so EC50 \u2248 63 nM, top 99.6.', 'With the antagonist: log EC50 \u2212 6.31, EC50 \u2248 490 nM.', 'The shift is about eightfold, and the tops agree.'] },
  },
  correlation: {
    needs: 'Two columns of numbers measured on the same subjects, one subject per row.',
    answers: 'Do these two measurements move together?',
    look: ['r, between \u22121 and 1.', 'Its confidence interval.', 'The P value.'],
    watch: ['Correlation says nothing about which causes which, or about the steepness.', 'One far-out point can make or break r: look at the scatter plot.', 'Use Spearman when the relationship is steady but not straight.'],
  },
  survival: {
    needs: 'A Survival table: a time for each subject, with 1 for the event and 0 for a subject still well when last seen.',
    answers: 'How long do subjects last, and does one group last longer?',
    look: ['Median survival in each group.', 'The logrank P value.', 'The hazard ratio with its interval.'],
    watch: ['A 0 is information, not a blank: it says the subject was followed that long without the event.', 'The far right of a curve rests on a handful of subjects.', 'A hazard ratio assumes the difference holds all the way along; check the curves do not cross.'],
  },
  descriptive: {
    needs: 'Any Column table. Each column is summarised on its own.',
    answers: 'What are these numbers like, before any test?',
    look: ['n, mean and median together: when they part company the data are skewed.', 'SD for spread, SEM for the precision of the mean.', 'The normality tests, with the graph beside them.'],
    watch: ['A normality test on a handful of numbers passes almost anything.', 'Quote SD when describing the subjects and SEM or an interval when describing the estimate.'],
  },
  contingency: {
    needs: 'A Contingency table: counts of subjects, never percentages or averages.',
    answers: 'Does the outcome depend on the group?',
    look: ['The risk or odds ratio with its interval.', 'The P value, from Fisher\u2019s exact test on small counts.', 'The percentages in each row, which the table works out for you.'],
    watch: ['Counts only: a table of percentages gives a P value that means nothing.', 'Paired tables, such as two tests on the same subjects, need McNemar\u2019s test.'],
  },
};

const GENERIC_LOOK = ['The estimate and its confidence interval first.', 'The P value second, as a measure of how surely the estimate is not nothing.', 'How many rows went in, which the table repeats.'];

/** What to show in the "Show me how" panel of this analysis, with a sensible fallback for every type. */
export function howTo(type: AnalysisType): HowTo {
  const def = analysisDef(type);
  const written = HOW[type];
  const sample = Object.keys(SAMPLE_ANALYSIS).find((id) => SAMPLE_ANALYSIS[id] === type);
  const base: HowTo = {
    needs: `A ${(def.tables ?? ['any']).join(' or ')} table.`,
    answers: def.description ?? def.label,
    look: GENERIC_LOOK,
    watch: ['Check the data before the test: blanks, repeats and values that cannot be right change the answer more than the choice of test.'],
  };
  const out = { ...base, ...(written ?? {}) };
  if (!out.example && sample) out.example = { sample, label: '', expect: [] };
  return out;
}

/** Every analysis this version explains in its own words, for the tests to keep honest. */
export const WRITTEN_HOWTO = Object.keys(HOW) as AnalysisType[];

export function hasWorkedExample(type: AnalysisType): boolean {
  return Boolean(howTo(type).example);
}

/** One line for the panel's heading, so a dialog can say what it is about to do. */
export function howToSummary(type: AnalysisType): string {
  const h = howTo(type);
  return `${h.answers} Needs: ${h.needs.replace(/^A /, 'a ')}`;
}

export const ALL_TYPES = ANALYSES.map((a) => a.type);
