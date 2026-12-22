// "Which test?" guide: a few plain questions about the data lead to a suggested analysis,
// the table it needs, and a short reason. Written for Graph stat.
import type { AnalysisType, DataTable } from './types';

export type TableKind = DataTable['kind'];

export type Goal = 'compare' | 'relate' | 'predict' | 'survival' | 'counts' | 'agree' | 'explore';
export interface Answers {
  goal: Goal;
  /** compare: how many groups (or one group against a known value). */
  groups?: 'one' | 'two' | 'more';
  /** compare: one grouping factor, or two (e.g. treatment and time). */
  factors?: 1 | 2;
  /** compare: the same subjects measured in every group. */
  paired?: boolean;
  /** compare/relate: roughly bell-shaped values without big outliers. */
  normal?: 'yes' | 'no' | 'unsure';
  /** compare: also wants to show evidence for "no difference". */
  bayes?: boolean;
  /** compare: replicates nested inside subjects (e.g. cells within animals). */
  nested?: boolean;
  /** relate: a straight line, a curve (dose-response...) or only how strongly two things move together. */
  shape?: 'line' | 'curve' | 'strength';
  /** relate: several measurements per subject. */
  repeated?: boolean;
  /** predict: the outcome. */
  outcome?: 'measure' | 'yesno' | 'count';
  /** agree: comparing two methods, or raters. */
  agreeKind?: 'methods' | 'raters' | 'items';
}

export interface Suggestion {
  type: AnalysisType;
  label: string;
  table: TableKind;
  why: string;
}

const S = (type: AnalysisType, label: string, table: TableKind, why: string): Suggestion => ({ type, label, table, why });

/** The main suggestion first, then alternatives worth knowing. */
export function suggestTests(a: Answers): Suggestion[] {
  const normal = a.normal ?? 'unsure';
  switch (a.goal) {
    case 'compare': {
      if (a.nested) {
        return a.groups === 'more'
          ? [S('nested1', 'Nested one-way ANOVA', 'nested', 'Replicates inside subjects are not independent; the nested model treats the subject as the unit.')]
          : [S('nestedt', 'Nested t test', 'nested', 'Replicates inside subjects are not independent; the nested model treats the subject as the unit.')];
      }
      if (a.groups === 'one') {
        return [S('onesample', 'Compare with a hypothetical value', 'column', normal === 'no' ? 'Choose the Wilcoxon signed-rank option: it does not assume a bell-shaped distribution.' : 'One-sample t test of the mean against the value you expect.')];
      }
      if (a.factors === 2) {
        return [
          normal === 'no'
            ? S('art', 'Aligned rank transform ANOVA', 'grouped', 'Two factors, values far from bell-shaped: ART tests main effects and the interaction on ranks.')
            : S('anova2', 'Two-way ANOVA', 'grouped', `Two factors and their interaction${a.paired ? ', with repeated measures' : ''}.`),
          ...(normal === 'no' ? [S('srh', 'Scheirer-Ray-Hare test', 'grouped', 'A simpler rank-based two-way test; less powerful than ART.')] : []),
          S('multit', 'Multiple t tests, one per row', 'grouped', 'When you only want to compare the two groups at each row, with a false discovery rate.'),
        ];
      }
      if (a.groups === 'two') {
        const main =
          normal === 'no'
            ? S('ttest', a.paired ? 'Wilcoxon matched-pairs test' : 'Mann-Whitney test', 'column', 'Values are not bell-shaped, so a rank test is safer. Pick it in the test options.')
            : S('ttest', a.paired ? 'Paired t test' : "Unpaired t test (Welch's)", 'column', a.paired ? 'The same subjects in both groups: the test works on the differences.' : "Welch's version does not assume equal SDs.");
        const out = [main, S('bayesT', 'Bayesian t test', 'column', 'Gives a Bayes factor, which can also show evidence that there is no difference.')];
        if (a.bayes) out.reverse();
        out.push(S('tost', 'Equivalence test (TOST)', 'column', 'When the question is whether the groups are the same within a margin you choose.'));
        return out;
      }
      const main =
        normal === 'no'
          ? S('anova1', a.paired ? 'Friedman test' : 'Kruskal-Wallis test', 'column', 'Values are not bell-shaped, so a rank test is safer. Pick it in the test options; Dunn\'s test compares pairs.')
          : S('anova1', a.paired ? 'Repeated-measures one-way ANOVA' : 'One-way ANOVA', 'column', 'Then compare pairs with Tukey (all pairs) or Dunnett (each against a control).');
      const out = [main, S('bayesAnova', 'Bayesian one-way ANOVA', 'column', 'Gives a Bayes factor for whether the group means differ.')];
      if (a.bayes) out.reverse();
      return out;
    }
    case 'relate': {
      if (a.repeated) return [S('rmcorr', 'Repeated-measures correlation', 'multivar', 'Several measurements per subject: rm correlation uses within-subject changes, so rows are not treated as independent.'), S('lmm', 'Linear mixed model', 'multivar', 'When you also want the slope with a random effect for each subject.')];
      if (a.shape === 'curve') return [S('nonlin', 'Curve fitting (nonlinear regression)', 'xy', 'Choose a model such as a dose-response curve or exponential decay.')];
      if (a.shape === 'line')
        return normal === 'no'
          ? [S('robustReg', 'Robust linear regression', 'xy', 'A few outlying points cannot pull a robust line towards them.'), S('linreg', 'Linear regression', 'xy', 'Ordinary least squares, for comparison.')]
          : [S('linreg', 'Linear regression', 'xy', 'Slope, intercept and R², and a test of whether the slope is zero.'), S('robustReg', 'Robust linear regression', 'xy', 'If a few points look like outliers.')];
      return [S('correlation', normal === 'no' ? 'Correlation (Spearman)' : 'Correlation (Pearson)', 'xy', normal === 'no' ? "Spearman's rank correlation does not assume bell-shaped values or a straight line." : "Pearson's r measures how closely the points follow a straight line.")];
    }
    case 'predict': {
      if (a.outcome === 'yesno') return [S('mlogistic', 'Multiple logistic regression', 'multivar', 'A yes/no outcome from one or more predictors; gives odds ratios.')];
      if (a.outcome === 'count') return [S('poisson', 'Poisson regression', 'multivar', 'Counts (events per subject or per time); gives rate ratios.'), S('glm', 'Generalized linear model', 'multivar', 'For over-dispersed counts, choose the negative binomial family.')];
      return [S('mlr', 'Multiple linear regression', 'multivar', 'A measured outcome from several predictors.'), S('quantreg', 'Quantile regression', 'multivar', 'When you care about the median or other percentiles, or there are outliers.')];
    }
    case 'survival':
      return [
        S('survival', 'Kaplan-Meier survival', 'survival', 'Survival curves with censoring, compared by the log-rank test.'),
        S('rmst', 'Restricted mean survival time', 'survival', 'Average event-free time up to a time limit; useful when hazards are not proportional.'),
        S('cox', 'Cox proportional hazards regression', 'multivar', 'Hazard ratios adjusted for several predictors.'),
      ];
    case 'counts':
      if (a.paired) return [S('contingency', "McNemar's test", 'contingency', 'The same subjects classified twice (before and after, or two tests): choose McNemar in the test options. Rows are the first result, columns the second.')];
      return [S('contingency', "Chi-square or Fisher's exact test", 'contingency', 'Counts of subjects in each group and outcome; gives relative risk or odds ratio for 2×2 tables.')];
    case 'agree':
      if (a.agreeKind === 'raters') return [S('kappa', "Cohen's kappa", 'contingency', 'Two raters sorting the same subjects into categories.'), S('icc', 'Intraclass correlation (ICC)', 'column', 'Raters giving measured scores.')];
      if (a.agreeKind === 'items') return [S('cronbach', "Cronbach's alpha", 'column', 'Whether the items of a scale measure the same thing.')];
      return [S('blandAltman', 'Bland-Altman method comparison', 'column', 'The bias and limits of agreement between two methods.'), S('passingBablok', 'Passing-Bablok method comparison', 'column', 'Whether the methods differ by a constant or proportional amount.')];
    case 'explore':
      return [S('descriptive', 'Descriptive statistics', 'column', 'Mean, SD, median, quartiles and CIs for each column.'), S('normality', 'Test for normality', 'column', 'Checks whether values look bell-shaped before choosing a test.'), S('pca', 'Principal component analysis', 'multivar', 'Many variables: which ones vary together.')];
  }
}

export const TABLE_NAMES: Record<TableKind, string> = {
  column: 'Column',
  xy: 'XY',
  grouped: 'Grouped',
  contingency: 'Contingency',
  survival: 'Survival',
  parts: 'Parts of a total',
  nested: 'Nested',
  multivar: 'Multiple variables',
};
