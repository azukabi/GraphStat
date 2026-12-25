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
  sem: {
    needs: 'A Many-variables table with several measured columns per idea, one row per subject. Three measures of each idea is the usual minimum.',
    answers: 'Do these measures hang together as the things you think they measure, and do those things act on one another?',
    look: ['What each measure says about its factor: a loading under about 0.4 means the measure is pulling its own way.', 'How reliable each factor is: omega, and the share of the measures\u2019 scatter the factor explains.', 'Does the model fit? CFI and TLI near 0.95, RMSEA under 0.08.', 'Where it misfits: the pairs the model cannot account for.'],
    watch: ['A model with many factors and few rows is not identified: a hundred rows and three measures per factor is a working floor.', 'Chi-square turns significant on large samples whatever the model, so read it beside CFI and RMSEA.', 'Arrows between factors are your claim, not the data\u2019s: the same numbers fit the arrows reversed.'],
  },
  flexsurv: {
    needs: 'A Many-variables table with a time column, an event column (1 for the event, 0 for still well) and the columns to compare.',
    answers: 'What does survival look like when no standard shape fits, and how much does each factor change the risk?',
    look: ['The number of knots the fit chose, and the AIC table behind that choice.', 'Each hazard ratio with its interval.', 'Survival read off at a few plain times, which is what a reader wants.'],
    watch: ['More knots always fit better in sample; the AIC choice is there to stop you taking them.', 'A hazard ratio still assumes the difference holds all along: look at the curves.', 'Beyond the last event time the curve is an extension, not a measurement.'],
  },
  frailty: {
    needs: 'A Many-variables table with time, event, the factors, and a column saying which cluster each row belongs to (ward, litter, family, clinic).',
    answers: 'Subjects in the same cluster fail together: how much, and what is left for the factors once that is allowed for?',
    look: ['The frailty variance, and Kendall\u2019s tau beside it as something you can picture.', 'The median hazard ratio between two clusters: the size of the cluster effect in plain terms.', 'The boundary test, which says whether the clustering is worth keeping at all.'],
    watch: ['Fewer than about eight clusters leaves the frailty variance barely estimable.', 'The boundary test uses half a chi-square, because a variance cannot go below zero.', 'Ignoring the clusters makes every interval too narrow.'],
  },
  iv: {
    needs: 'A Many-variables table: the outcome, the exposure you doubt, at least one instrument, and any controls.',
    answers: 'What does the exposure do, when something else nudged it and that nudge cannot touch the outcome any other way?',
    look: ['The 2SLS estimate beside the ordinary one: the gap is what the confounding was doing.', 'The first-stage F: under 10 the instrument is weak and the answer unstable.', 'Wu-Hausman, which asks whether ordinary regression was good enough after all.'],
    watch: ['A weak instrument is worse than none: it biases the answer towards the ordinary one and widens nothing.', 'The instrument must act on the outcome only through the exposure; no test can check that for you.', 'With several instruments, Sargan only tests them against each other.'],
  },
  rdd: {
    needs: 'A Many-variables table with the outcome, the score that decided who was treated, and the cutoff.',
    answers: 'Did crossing the cutoff change the outcome, for the people who were close to it?',
    look: ['The jump at the cutoff with its interval.', 'The bandwidth table: an answer that moves a lot as the window changes is not an answer.', 'The placebo cutoffs, which should show nothing.'],
    watch: ['Crowding just on one side of the cutoff means the score was gamed, and the design fails.', 'The estimate is about people near the cutoff only.', 'Controls should not jump at the cutoff; if they do, something else changes there too.'],
  },
  crt: {
    needs: 'A Many-variables table: one row per person, with the outcome, the arm, and the cluster each person belongs to.',
    answers: 'What did the intervention do, when whole schools or clinics were randomised rather than people?',
    look: ['The ICC with its interval, and the design effect it implies.', 'The four answers side by side: they should broadly agree.', 'The clusters-needed table, for the next study.'],
    watch: ['The naive analysis is shown only to see the damage: never quote it.', 'With fewer than about fifteen clusters per arm, the cluster-level t test is the safe one.', 'Unequal cluster sizes cost power, which the design effect accounts for.'],
  },
  dta: {
    needs: 'A Many-variables table with one row per study and four count columns: true positives, false positives, false negatives and true negatives.',
    answers: 'Across these studies, how good is the test, and how much do the studies disagree?',
    look: ['Pooled sensitivity and specificity with their intervals.', 'What the test does to 1000 people at a prevalence you choose.', 'The prediction range, which says what the next study might find.', 'The summary ROC curve with each study on it.'],
    watch: ['Sensitivity and specificity trade off, which is why they are pooled together rather than one at a time.', 'A study with an empty cell has half added to all four: say so.', 'A correlation pinned at the boundary means the model has reached the edge of what the studies can tell it.'],
  },
  composition: {
    needs: 'A Many-variables table with one row per sample and one column per part. Percentages, counts or weights: only the ratios matter.',
    answers: 'What is the average make-up, which parts move together, and do the groups differ?',
    look: ['The geometric centre, which is the honest average for parts of a whole.', 'Which parts keep their ratio, and which do not.', 'The map of the samples, by Aitchison distance.', 'The last tab, which shows what the raw percentages would have told you instead.'],
    watch: ['One part cannot rise without another falling, so a plain correlation between percentages is mostly arithmetic.', 'Zeros are replaced, not ignored: with many zeros, say which replacement you used.', 'The answers do not change if the totals do, which is the point.'],
  },
  predictcalc: {
    needs: 'A Many-variables table with the outcome and the columns to predict from, one row per subject.',
    answers: 'For someone with these values, what does the model predict, and how sure is it?',
    look: ['The prediction itself, with the interval for the average.', 'For a measured outcome, the wider range for one new observation: that is the one a patient cares about.', 'The model behind it, before you quote anything.', 'The table to print, for the values you will use again.'],
    watch: ['A value left blank is held at its average, which is a choice, not a default to ignore.', 'Outside the range of the data the prediction is an extension of the model, not a measurement.', 'The interval covers the uncertainty in the model, not whether the model is the right one.'],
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
