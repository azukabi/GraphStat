import type { AnalysisType, DataTable } from './types';

export interface AnalysisDef {
  type: AnalysisType;
  label: string;
  group: string;
  description: string;
  minSets: number;
  maxSets: number;
  rawOnly: boolean;
  defaults: Record<string, unknown>;
  hidden?: boolean;
  /** Which tables it applies to. Default: column tables. */
  tables?: DataTable['kind'][];
  /** Runs by itself when the table is made (survival). */
  automatic?: boolean;
}

export const ANALYSES: AnalysisDef[] = [
  {
    type: 'batchSummary',
    label: 'Summary of several tables',
    group: 'Compare groups (column)',
    description: 'The same analysis run on several tables, side by side.',
    minSets: 0,
    maxSets: 0,
    rawOnly: false,
    defaults: {},
    hidden: true,
    tables: [],
  },
  {
    type: 'descriptive',
    label: 'Descriptive statistics',
    group: 'Compare groups (column)',
    description: 'Mean, SD, SEM, median, quartiles, confidence interval and more for each column.',
    minSets: 1,
    maxSets: 999,
    rawOnly: true,
    tables: ['column', 'nested', 'multivar'],
    defaults: { quartiles: true, ci: true, ciLevel: 0.95, cv: true, advanced: true, sum: true },
  },
  {
    type: 'normality',
    label: 'Normality tests',
    group: 'Compare groups (column)',
    description: "Do the values look like a sample from a Gaussian distribution? D'Agostino-Pearson, Anderson-Darling, Shapiro-Wilk and Kolmogorov-Smirnov.",
    minSets: 1,
    maxSets: 999,
    rawOnly: true,
    tables: ['column', 'nested', 'multivar'],
    defaults: { dagostino: true, anderson: true, shapiro: true, ks: true, alpha: 0.05 },
  },
  {
    type: 'outliers',
    label: 'Find outliers',
    group: 'Compare groups (column)',
    description: 'Find values far from the rest with ROUT or Grubbs, and list the data without them.',
    minSets: 1,
    maxSets: 999,
    rawOnly: true,
    tables: ['column', 'nested', 'multivar'],
    defaults: { method: 'rout', Q: 1, alpha: 0.05 },
  },
  {
    type: 'onesample',
    label: 'Compare with a hypothetical value',
    group: 'Compare groups (column)',
    description: 'Compare the mean (or median) of each column with a hypothetical value.',
    minSets: 1,
    maxSets: 999,
    rawOnly: true,
    tables: ['column', 'nested', 'multivar'],
    defaults: { test: 't', hypothetical: 0, tails: 2, ciLevel: 0.95 },
  },
  {
    type: 'tost',
    label: 'Equivalence test (TOST)',
    group: 'Compare groups (column)',
    description: 'Two one-sided t tests: is the difference between two groups (or a mean and a value) small enough to call them equivalent?',
    minSets: 1,
    maxSets: 2,
    rawOnly: false,
    tables: ['column'],
    defaults: { design: 'unpaired', lower: -1, upper: 1, alpha: 0.05, welch: true },
  },
  {
    type: 'bootstrap',
    label: 'Bootstrap confidence intervals',
    group: 'Compare groups (column)',
    description: 'Resample each data set thousands of times for a CI of the mean, median, SD or trimmed mean, and of the difference between two data sets. Makes no assumption of a Gaussian distribution.',
    minSets: 1,
    maxSets: 999,
    rawOnly: true,
    tables: ['column'],
    defaults: { statistic: 'mean', method: 'bca', resamples: 10000, ciLevel: 0.95, difference: 'none', seed: 18001 },
  },
  {
    type: 'permutation',
    label: 'Permutation test',
    group: 'Compare groups (column)',
    description: 'Compare two groups (unpaired or paired) or three or more groups by shuffling the group labels: an exact P value for small samples, Monte Carlo otherwise.',
    minSets: 2,
    maxSets: 999,
    rawOnly: true,
    tables: ['column'],
    defaults: { design: 'unpaired', statistic: 'mean', tail: 'two-sided', permutations: 20000, seed: 18002 },
  },
  {
    type: 'art',
    label: 'Aligned rank transform ANOVA',
    group: 'Two factors (grouped)',
    description: 'A nonparametric two-way ANOVA (Wobbrock et al. 2011): tests both factors and their interaction without assuming Gaussian residuals.',
    minSets: 2,
    maxSets: 999,
    rawOnly: true,
    tables: ['grouped'],
    defaults: { alpha: 0.05, posthoc: 'tukey' },
  },
  {
    type: 'rocCompare',
    label: 'Compare two ROC curves',
    group: 'Compare groups (column)',
    description: 'Are two diagnostic tests equally accurate? Compares the areas under their ROC curves: paired (same subjects, DeLong) from a multiple variables table, or unpaired from four columns.',
    minSets: 3,
    maxSets: 4,
    rawOnly: true,
    tables: ['column', 'multivar'],
    defaults: { direction: 'higher', ciLevel: 0.95 },
  },
  {
    type: 'ancova',
    label: 'ANCOVA (analysis of covariance)',
    group: 'Many variables',
    description: 'Compare groups on a response adjusted for numeric covariates: adjusted means, test of parallel slopes and comparisons.',
    minSets: 3,
    maxSets: 999,
    rawOnly: true,
    tables: ['multivar'],
    defaults: { compare: 'all', method: 'sidak', alpha: 0.05 },
  },
  {
    type: 'ttest',
    label: 'Two groups: t tests, Mann-Whitney or Wilcoxon',
    group: 'Compare groups (column)',
    description: 'Compare two groups: unpaired, Welch, paired and ratio t tests, Mann-Whitney, Kolmogorov-Smirnov and Wilcoxon.',
    minSets: 2,
    maxSets: 2,
    rawOnly: false,
    tables: ['column', 'multivar'],
    defaults: { test: 'welch', tails: 2, ciLevel: 0.95, direction: 'BminusA' },
  },
  {
    type: 'anova1',
    label: 'One-way ANOVA, Kruskal-Wallis or Friedman',
    group: 'Compare groups (column)',
    description: 'Compare three or more groups: ordinary, Welch, Brown-Forsythe and repeated measures ANOVA, Kruskal-Wallis and Friedman, with multiple comparisons.',
    minSets: 2,
    maxSets: 999,
    rawOnly: false,
    tables: ['column', 'multivar'],
    defaults: { test: 'ordinary', sphericity: false, posttest: 'tukey', compare: 'all', control: 0, alpha: 0.05 },
  },
  {
    type: 'linreg',
    label: 'Linear regression',
    group: 'Curves and relationships (XY)',
    description: 'Fit a straight line to each data set: slope, intercept, R², compare slopes and intercepts, and read unknowns off the line.',
    minSets: 1,
    maxSets: 999,
    rawOnly: false,
    tables: ['xy'],
    defaults: { ciLevel: 0.95, throughOrigin: false, compare: true, interpolate: true },
  },
  {
    type: 'nonlin',
    label: 'Curve fitting (nonlinear regression)',
    group: 'Curves and relationships (XY)',
    description: 'Fit a dose-response, exponential, Michaelis-Menten, binding, Gaussian or polynomial model, with confidence intervals and interpolation.',
    minSets: 1,
    maxSets: 999,
    rawOnly: false,
    tables: ['xy'],
    defaults: { model: 'logAgonist4', ciLevel: 0.95, ciMethod: 'profile', fixed: {}, interpolate: true },
  },
  {
    type: 'correlation',
    label: 'Correlation',
    group: 'Curves and relationships (XY)',
    description: 'Pearson or Spearman correlation coefficient with its confidence interval and P value. On a column table, every pair of columns.',
    minSets: 1,
    maxSets: 999,
    rawOnly: true,
    tables: ['xy', 'column'],
    defaults: { method: 'pearson', tails: 2, ciLevel: 0.95 },
  },
  {
    type: 'anova2',
    label: 'Two-way ANOVA',
    group: 'Two factors (grouped)',
    description: 'Do the row factor, the column factor and their interaction affect the values? Ordinary or repeated measures, with multiple comparisons.',
    minSets: 2,
    maxSets: 999,
    rawOnly: false,
    tables: ['grouped'],
    defaults: { matching: 'none', sphericity: false, interaction: true, posttest: 'sidak', compare: 'withinRows', compareTo: 'all', control: 0, alpha: 0.05 },
  },
  {
    type: 'multit',
    label: 'Multiple t tests (one per row)',
    group: 'Two factors (grouped)',
    description: 'Compare two data sets row by row, with a false discovery rate or a multiple comparisons correction. Results include a volcano plot.',
    minSets: 2,
    maxSets: 2,
    rawOnly: false,
    tables: ['grouped'],
    defaults: { test: 'unpaired', correction: 'bky', Q: 0.01, alpha: 0.05 },
  },
  {
    type: 'contingency',
    label: "Chi-square or Fisher's exact test",
    group: 'Counts and proportions',
    description: "Is the distribution of outcomes the same in each group? Fisher's exact test or chi-square, chi-square for trend, relative risk, odds ratio, or sensitivity and specificity.",
    minSets: 2,
    maxSets: 999,
    rawOnly: false,
    tables: ['contingency'],
    defaults: { test: 'auto', effect: 'rrar', tails: 2, ciLevel: 0.95, trend: false },
  },
  {
    type: 'survival',
    label: 'Survival analysis (Kaplan-Meier)',
    group: 'Time to event',
    description: 'Kaplan-Meier survival proportions, median survival, and comparison of the curves by the logrank and Gehan-Breslow-Wilcoxon tests, with hazard ratios.',
    minSets: 1,
    maxSets: 999,
    rawOnly: false,
    tables: ['survival'],
    automatic: true,
    defaults: { ciLevel: 0.95, eventCode: 1, censorCode: 0, pairwise: true },
  },
  {
    type: 'fraction',
    label: 'Percent of total',
    group: 'Shares of a total',
    description: 'Each value as a fraction or percent of its column total (or row or grand total), with confidence intervals for counts.',
    minSets: 1,
    maxSets: 999,
    rawOnly: false,
    tables: ['parts', 'contingency', 'grouped'],
    defaults: { as: 'percent', divide: 'column', ci: true, ciLevel: 0.95 },
  },
  {
    type: 'roc',
    label: 'ROC curve',
    group: 'Compare groups (column)',
    description: 'How well does a test separate controls (first column) from patients (second column)? Area under the curve, and sensitivity and specificity at each cutoff.',
    minSets: 2,
    maxSets: 2,
    rawOnly: true,
    defaults: { direction: 'higher', ciLevel: 0.95 },
  },
  {
    type: 'passingBablok',
    label: 'Passing-Bablok method comparison',
    group: 'Compare groups (column)',
    description: 'Do two methods agree? A regression line that tolerates outliers and error in both methods: slope and intercept with CIs, and a test of linearity.',
    minSets: 2,
    maxSets: 2,
    rawOnly: true,
    tables: ['column'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'blandAltman',
    label: 'Bland-Altman method comparison',
    group: 'Compare groups (column)',
    description: 'Do two methods agree? Bias and 95% limits of agreement from the difference between paired measurements.',
    minSets: 2,
    maxSets: 2,
    rawOnly: true,
    defaults: { calc: 'diff', ciLevel: 0.95 },
  },
  {
    type: 'nestedt',
    label: 'Nested t test',
    group: 'Nested data',
    description: 'Compare two treatments when each subject (subcolumn) was measured several times. A mixed model treats the subjects as a random effect.',
    minSets: 2,
    maxSets: 2,
    rawOnly: true,
    tables: ['nested'],
    defaults: { tails: 2, ciLevel: 0.95, alpha: 0.05 },
  },
  {
    type: 'nested1',
    label: 'Nested one-way ANOVA',
    group: 'Nested data',
    description: 'Compare three or more treatments with several subjects each and several values per subject, then compare the treatments in pairs.',
    minSets: 2,
    maxSets: 999,
    rawOnly: true,
    tables: ['nested'],
    defaults: { posttest: 'tukey', alpha: 0.05 },
  },
  {
    type: 'corrMatrix',
    label: 'Correlation matrix',
    group: 'Many variables',
    description: 'Pearson or Spearman correlation of every pair of variables, with P values and a heat map.',
    minSets: 2,
    maxSets: 999,
    rawOnly: true,
    tables: ['multivar', 'column'],
    defaults: { method: 'pearson', tails: 2, missing: 'pairwise' },
  },
  {
    type: 'mlr',
    label: 'Multiple linear regression',
    group: 'Many variables',
    description: 'Predict one variable from several others by least squares: coefficients, CIs, P values, R squared, ANOVA and VIF.',
    minSets: 2,
    maxSets: 999,
    rawOnly: true,
    tables: ['multivar'],
    defaults: { dependent: 0, intercept: true, ciLevel: 0.95 },
  },
  {
    type: 'pca',
    label: 'Principal Component Analysis (PCA)',
    group: 'Many variables',
    description: 'Reduce many variables to a few components: eigenvalues, variance explained, loadings, scores, scree plot and biplot.',
    minSets: 2,
    maxSets: 999,
    rawOnly: true,
    tables: ['multivar'],
    defaults: { method: 'standardize', select: 'parallel', simulations: 1000, percentile: 95, seed: 881129, proportion: 0.75, components: 2 },
  },
  {
    type: 'transform', label: 'Transform', group: 'Transform, Normalize…',
    description: 'Change every Y value (log, square root, reciprocal, Y*K, Z score, rank and more) and, on XY tables, the X values. Makes a new table.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['column', 'xy', 'grouped', 'contingency', 'parts', 'multivar'],
    defaults: { y: 'log10', yK: 1, x: 'none', xK: 1, yFunction: '' },
  },
  {
    type: 'transformConc', label: 'Transform X values', group: 'Transform, Normalize…',
    description: 'Change the units of X, replace a zero concentration, and take the logarithm. Makes a new table.',
    minSets: 1, maxSets: 999, rawOnly: false, tables: ['xy'],
    defaults: { multiply: 1, zero: 'lowerDecades', decades: 2, zeroValue: 1e-10, log: 'log10' },
  },
  {
    type: 'normalize', label: 'Normalize', group: 'Transform, Normalize…',
    description: 'Rescale each data set so its smallest (or first) value is 0% and its largest (or last, or a value you enter) is 100%.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['column', 'xy', 'grouped', 'contingency', 'parts', 'multivar'],
    defaults: { zero: 'smallest', hundred: 'largest', zeroValue: 0, hundredValue: 100, as: 'percent', perReplicate: false },
  },
  {
    type: 'prune', label: 'Thin out rows', group: 'Transform, Normalize…',
    description: 'Average every K rows, keep every Kth row, or keep only rows with X in a range.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy', 'grouped', 'column'],
    defaults: { mode: 'average', k: 2 },
  },
  {
    type: 'baseline', label: 'Subtract baseline or combine columns', group: 'Transform, Normalize…',
    description: 'Subtract or divide by a baseline column, the first or last row, or a value: difference, ratio, percent or percent difference.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy', 'grouped', 'column'],
    defaults: { baseline: 'lastColumn', operation: 'difference', value: 0, pairReplicates: false },
  },
  {
    type: 'transpose', label: 'Transpose X and Y', group: 'Transform, Normalize…',
    description: 'Each row becomes a data set and each data set (or replicate) becomes a row.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['column', 'xy', 'grouped', 'contingency', 'parts', 'multivar'],
    defaults: { output: 'grouped' },
  },
  {
    type: 'pspline', label: 'Flexible curve, with no equation', group: 'Curves and relationships (XY)',
    description: 'For points that clearly bend when no named model is right: a smooth curve of cubic pieces, bent only as far as the data call for (the smoothing is chosen by cross-validation), with a confidence band, where the response peaks, where it climbs fastest, where it is halfway, and a test of whether a straight line would have done.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy'],
    defaults: { knots: 10, ciLevel: 0.95, logX: false },
  },
  {
    type: 'auc', label: 'Area under curve', group: 'Curves and relationships (XY)',
    description: 'Area under each curve by the trapezoid rule, above a baseline, with its standard error, confidence interval and each peak.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy'],
    defaults: { baseline: 0, minPeakPct: 10, peaks: 'above', ciLevel: 0.95 },
  },
  {
    type: 'smooth', label: 'Smooth, derivative or integral', group: 'Curves and relationships (XY)',
    description: 'Smooth with a moving average or polynomial, take the first or second derivative, or the cumulative integral. Makes a new table.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy'],
    defaults: { what: 'smooth', neighbors: 2, order: 0 },
  },
  {
    type: 'spline', label: 'Spline or LOWESS fit', group: 'Curves and relationships (XY)',
    description: 'Draw a curve through the data without a model: cubic spline, smoothing spline, LOWESS or point to point.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy'],
    defaults: { method: 'spline', lowess: 'medium', knots: 0, points: 200 },
  },
  {
    type: 'deming', label: 'Deming regression (errors in X and Y)', group: 'Curves and relationships (XY)',
    description: 'A straight line when both X and Y have measurement error. Slope, intercept and their standard errors (jackknife).',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy'],
    defaults: { errors: 'equal', sdX: 1, sdY: 1, ciLevel: 0.95 },
  },
  {
    type: 'logistic', label: 'Logistic regression (one X)', group: 'Curves and relationships (XY)',
    description: 'Predict a 0/1 outcome (Y) from X: coefficients with profile-likelihood CIs, odds ratio, X at 50%, likelihood ratio test, ROC area and R squared.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'rowStats', label: 'Statistics for each row', group: 'Curves and relationships (XY)',
    description: 'Mean, SD, SEM, N, sum and more of each row, across all data sets or within each.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy', 'grouped', 'column', 'contingency'],
    defaults: { scope: 'all', stats: ['mean', 'sd', 'sem', 'n'], ciLevel: 0.95 },
  },
  {
    type: 'freq', label: 'Frequency distribution', group: 'Compare groups (column)',
    description: 'Count the values in each bin: number, percent or fraction, optionally cumulative. Makes a histogram.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['column', 'multivar', 'nested'],
    defaults: { tabulate: 'count', cumulative: false, binWidth: null, firstCenter: null },
  },
  {
    type: 'pstack', label: 'Adjust a list of P values', group: 'Compare groups (column)',
    description: 'Correct a column of P values for multiple comparisons: false discovery rate (two-stage, BH, BY) or Bonferroni, Šídák, Holm-Šídák.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['column'],
    defaults: { correction: 'bky', Q: 0.05, alpha: 0.05, sort: true },
  },
  {
    type: 'anova3', label: 'Three-way ANOVA', group: 'Two factors (grouped)',
    description: 'Four data sets (A, B, C, D) make two two-level factors (AB vs CD, AC vs BD); the rows are the third factor. Full model.',
    minSets: 4, maxSets: 4, rawOnly: true, tables: ['grouped'],
    defaults: { alpha: 0.05 },
  },
  {
    type: 'cox', label: 'Cox proportional hazards regression', group: 'Many variables',
    description: 'Hazard ratios for several predictors of survival time, with profile-likelihood CIs. Text columns are categories.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ties: 'efron', ciLevel: 0.95 },
  },
  {
    type: 'mvNonlin', label: 'Curve fit of one variable', group: 'Many variables',
    description: 'Fit a curve of one variable against another, optionally a separate curve for each group.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { model: 'logAgonist4', ciLevel: 0.95, ciMethod: 'profile', fixed: {}, interpolate: false },
  },
  {
    type: 'mvSurvival', label: 'Kaplan-Meier survival', group: 'Many variables',
    description: 'Kaplan-Meier curves from a time and an event column, compared between the groups of a third column with the log-rank test.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'mlogistic', label: 'Multiple logistic regression', group: 'Many variables',
    description: 'Predict a yes/no outcome from several variables: odds ratios, ROC area, classification table, Hosmer-Lemeshow.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { cutoff: 0.5, ciLevel: 0.95 },
  },
  {
    type: 'glm', label: 'Generalized linear model (GLM)', group: 'Many variables',
    description: 'Regression with a non-Gaussian outcome: binomial, Poisson, negative binomial, gamma or inverse Gaussian, with the link you choose. Coefficients, ratios, deviance and AIC.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { family: 'gaussian', ciLevel: 0.95 },
  },
  {
    type: 'lmm', label: 'Linear mixed model (random slopes)', group: 'Many variables',
    description: 'Repeated measurements per subject: fixed effects with random intercepts and, optionally, random slopes, fit by REML. Tests whether the random slope is needed.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { method: 'reml', slope: 'none', ciLevel: 0.95 },
  },
  {
    type: 'gee', label: 'Generalized estimating equations (GEE)', group: 'Many variables',
    description: 'Population-average regression for clustered or repeated rows (normal, yes/no or count outcomes) with robust standard errors and a working correlation.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { family: 'gaussian', corr: 'exchangeable', ciLevel: 0.95 },
  },
  {
    type: 'finegray', label: 'Fine-Gray competing risks regression', group: 'Many variables',
    description: 'Subdistribution hazard ratios: how predictors change the cumulative incidence of one event when other events compete.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { cause: 1, censor: 0, se: 'robust', ciLevel: 0.95 },
  },
  {
    type: 'quantreg', label: 'Quantile regression', group: 'Many variables',
    description: 'Regression of the median (or other quantiles) of the outcome: robust to outliers, and shows effects at the low and high ends.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { quantiles: [0.5], ciLevel: 0.95 },
  },
  {
    type: 'mice', label: 'Multiple imputation (MICE) regression', group: 'Many variables',
    description: 'Multiple linear regression with missing values filled in by chained equations, many times over, and pooled by Rubin\'s rules.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { imputations: 20, seed: 1, ciLevel: 0.95 },
  },
  {
    type: 'manova', label: 'MANOVA (several outcomes)', group: 'Many variables',
    description: 'One-way multivariate ANOVA: do the groups differ on two or more outcomes taken together? Pillai, Wilks, Hotelling-Lawley and Roy, then ANOVA of each outcome.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'ordinal', label: 'Ordinal logistic regression', group: 'Many variables',
    description: 'Regression for an outcome with ordered categories (proportional odds). Odds ratios of a higher category, and the cut points.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { link: 'logit', ciLevel: 0.95 },
  },
  {
    type: 'multinom', label: 'Multinomial logistic regression (unordered choices)', group: 'Many variables',
    description: 'Regression for an outcome with three or more choices that have no order. Odds ratios against a reference choice, a test of each predictor over all the choices, and predictions for rows whose outcome is blank.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'clogit', label: 'Matched case-control (conditional logistic)', group: 'Many variables',
    description: 'For cases matched to controls on age, sex or clinic: odds ratios estimated inside the matched sets, so whatever was matched on cancels out. With matched pairs and one yes/no exposure this is McNemar\'s odds ratio.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'hiercurve', label: 'One dose-response curve per subject, fitted together', group: 'Many variables',
    description: 'Every well, animal or patient keeps its own curve, but the curves are treated as one population: a noisy subject is pulled towards the others, and the population EC50 comes from all of them at once.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95, logDose: false },
  },
  {
    type: 'refint', label: 'Reference interval (the normal range)', group: 'Many variables',
    description: 'The central 95% of results from a healthy reference sample, with confidence limits on each end: rank-based, parametric or robust as the sample size allows, and a test of whether men and women (or any groups) need separate intervals.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { coverage: 0.95, ciLevel: 0.9, method: 'auto' },
  },
  {
    type: 'did', label: 'Difference in differences (before and after, with a control)', group: 'Many variables',
    description: 'A treated group and a control group, each measured before and after a change. Whatever both groups were already doing cancels out, and what is left is the extra movement in the treated group, with a check on whether the two were moving in step beforehand.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'its', label: 'Interrupted time series (one series, one change)', group: 'Readings in order',
    description: 'One series measured many times before and after a change: the jump at the change, the change in slope, and where the old path would have put it, with standard errors that allow for readings being alike from one time to the next.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'dca', label: 'Is the test worth using? (decision curve)', group: 'Many variables',
    description: 'Net benefit against the chance at which you would act, for one or two predicted risks, against treating everybody and treating nobody. Says which strategy wins at your threshold and how many people are spared a pointless treatment.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { threshold: 0.2, lowThreshold: 0.01, highThreshold: 0.5, harm: 0 },
  },
  {
    type: 'zeroinfl', label: 'Zero-inflated count regression', group: 'Many variables',
    description: 'Poisson or negative binomial regression with a separate part for extra zeros. Rate ratios, odds ratios of an extra zero, and AIC against the plain model.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { dist: 'poisson', inflation: 'const', ciLevel: 0.95 },
  },
  {
    type: 'mediation', label: 'Mediation analysis', group: 'Many variables',
    description: 'Does X act on the outcome through a mediator? Paths a, b, direct and total effects, and the indirect effect with a bootstrap interval.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { nboot: 5000, seed: 1, ciLevel: 0.95 },
  },
  {
    type: 'pathmodel', label: 'Path model (several mediators)', group: 'Many variables',
    description: 'X acts on the outcome through a chain of mediators. Every route from start to finish with its own effect and a bootstrap interval, the direct, indirect and total effects, each equation, and a diagram of the arrows.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { nboot: 2000, seed: 5, ciLevel: 0.95, standardise: false },
  },
  {
    type: 'predictcalc', label: 'Prediction calculator', group: 'Many variables',
    description: 'Fit a model to the columns you choose, then type the values you care about and read off what the model predicts, with an interval around it. Measured outcomes, yes/no outcomes and counts. The last tab is a table you can print and take with you.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { family: 'linear', conf: 95 },
  },
  {
    type: 'composition', label: 'Parts of a whole (compositional data)', group: 'Many variables',
    description: 'Percentages that add to 100 are not ordinary numbers: one part cannot rise without another falling. Works in log-ratios instead \u2014 the geometric centre of each group, which parts keep their ratio, a map by Aitchison distance, PERMANOVA between groups, and a tab showing what the raw percentages would have told you.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { reps: 999, seed: 11, zeroFraction: 0.65 },
  },
  {
    type: 'dta', label: 'Pooling studies of a diagnostic test', group: 'Many variables',
    description: 'Sensitivity and specificity pooled together by a bivariate random-effects model, since a looser threshold raises one and lowers the other. Gives each study, the pooled pair with likelihood ratios, how much the studies differ, the range the next study would land in, and the summary ROC curve.',
    minSets: 4, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'crt', label: 'Trial that randomised clusters', group: 'Study planning',
    description: 'For a trial that assigned schools, wards or villages instead of people: the intraclass correlation with its interval, the design effect, what the trial is worth in independent subjects, the answer by cluster summary, mixed model and permutation beside the naive one, and how many clusters the next trial would need.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { reps: 1999, seed: 17, power: 0.8, delta: 0 },
  },
  {
    type: 'iv', label: 'Instrumental variables (two-stage least squares)', group: 'Many variables',
    description: 'When the treatment was chosen rather than assigned, an instrument \u2014 something that moved the treatment but has no other way to the outcome \u2014 recovers the effect. Gives the two-stage estimate beside the plain regression, the strength of the instrument, the Wu-Hausman test, and Sargan when there is more than one.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'rdd', label: 'Jump at a cutoff (regression discontinuity)', group: 'Many variables',
    description: 'A rule decided who was treated at some cutoff, so the people just either side are as good as randomised. Fits a line each side with a triangular weight, reads the jump at the cutoff, and checks it at other bandwidths, at pretend cutoffs, and for crowding on one side.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { cutoff: 0, bandwidth: 0 },
  },
  {
    type: 'flexsurv', label: 'Flexible survival curve (splines)', group: 'Time to event',
    description: 'A smooth survival curve fitted on the log cumulative hazard scale, so the shape follows the data instead of being forced into a Weibull. Chooses how many knots it needs by AIC, gives hazard ratios between groups, and can be read at any time, including between events.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { knots: 'auto' },
  },
  {
    type: 'frailty', label: 'Survival in clusters (shared frailty)', group: 'Time to event',
    description: 'Subjects from the same hospital, litter or family are not independent. Each cluster gets its own multiplier on the hazard, so the intervals tell the truth; reports how much the clusters differ, the agreement within a cluster, and hazard ratios as seen within one.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'sem', label: 'Factors you cannot measure (structural equation model)', group: 'Many variables',
    description: 'Each factor is something no single column measures \u2014 ability, satisfaction, inflammation \u2014 and several columns are its symptoms. Fits the measurement model and the arrows between the factors together, with standardised loadings, reliability, CFI, TLI, RMSEA, SRMR, where the model misfits, and a diagram.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { itemFactor: {}, factorNames: {}, paths: [] },
  },
  {
    type: 'diversity', label: 'Communities and diversity', group: 'Many variables',
    description: 'For counts of species, taxa or cell types, one row per sample: richness, Chao1, Shannon, Simpson and evenness per sample, rarefaction curves, Bray-Curtis or Jaccard distances, a map of the samples, and PERMANOVA with a check on how scattered each group is.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { distance: 'bray', reps: 999, seed: 11 },
  },
  {
    type: 'mixture', label: 'Hidden subgroups in numbers (finite mixture)', group: 'Many variables',
    description: 'Find groups nobody labelled: each group is a bell, or an ellipse across several measurements. The number of groups is chosen by BIC, every row is placed with how sure the fit is, and the tables say how separate the groups really are.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { mostGroups: 5, starts: 10, seed: 3 },
  },
  {
    type: 'latentclass', label: 'Hidden subgroups in answers (latent class)', group: 'Many variables',
    description: 'Groups of people who answer a set of yes/no or multiple-choice questions the same way. The number of classes is chosen by BIC, with the usual answer of each class and where every row was placed.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { mostGroups: 4, starts: 12, seed: 4 },
  },
  {
    type: 'pls', label: 'Many correlated predictors (PLS regression)', group: 'Many variables',
    description: 'For spectra, panels and plate readouts, where the predictors outnumber the rows and move together. A few directions through the predictors are chosen by cross-validation, with an importance score for every predictor and an honest estimate of how well it predicts fresh rows.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { folds: 10, oneSe: true, seed: 6 },
  },
  {
    type: 'capability', label: 'Where future results will fall (tolerance and capability)', group: 'Many variables',
    description: 'The range that holds a stated share of future results, normal-based or distribution-free, and Cp, Cpk, Pp, Ppk and Cpm against your own specification limits, with the short-term spread taken from within subgroups.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { coverage: 0.99, confidence: 0.95 },
  },
  {
    type: 'trend', label: 'Dose trend and the lowest effective dose', group: 'Many variables',
    description: 'A dose-response that only goes one way: the Jonckheere-Terpstra trend test, averages pushed into order by pool-adjacent-violators, and a Williams step-down from the highest dose to find the lowest dose with an effect and the highest without one.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { direction: 'auto', alpha: 0.05, reps: 1999, seed: 17 },
  },
  {
    type: 'escalation', label: 'Dose escalation: 3 + 3 against CRM', group: 'Study planning',
    description: 'Run both escalation rules against doses whose true chance of harm you state, many times over: which dose each rule recommends, how many patients it treats, how many are harmed, and how often it stops with no dose at all.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { target: 0.25, cohort: 3, mostPatients: 30, sims: 1000, seed: 23 },
  },
  {
    type: 'plateeffect', label: 'Is it the treatment, or where the well sits?', group: 'Lab assays',
    description: 'Takes a plate as it was read and asks whether position is doing the work: the outer ring against the rest, ring by ring, a slope across the rows or columns, whether neighbouring wells agree (Moran\u2019s I), and what the group averages become once the row and column are allowed for.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { reps: 999, seed: 29 },
  },
  {
    type: 'elisa', label: 'Standard curve assay (ELISA)', group: 'Many variables',
    description: 'Plate assays such as ELISA: subtract the blank, fit a 4PL, 5PL or straight standard curve, read each sample off it, multiply by the dilution and compare the groups.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { model: '4pl', weighting: 'none', blank: true, scope: 'plate', cvLimit: 15, compare: 'auto', units: '', ciLevel: 0.95 },
  },
  {
    type: 'blot', label: 'Western blot band ratios', group: 'Many variables',
    description: 'Band intensities from ImageJ or any gel software: each target band divided by its loading control, as fold change against the control lanes of the same blot, with group comparisons.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { control: '', log2: false, compare: 'auto' },
  },
  {
    type: 'protein', label: 'Protein assay (Bradford or BCA)', group: 'Many variables',
    description: 'Read sample protein concentrations off a standard curve, correct for dilution, and work out how many µL to load for the same µg in every lane.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { model: 'linear', units: 'µg/mL', targetUg: 20, laneVolume: 20, ciLevel: 0.95 },
  },
  {
    type: 'viability', label: 'Cell viability and IC50', group: 'Many variables',
    description: 'Viability as percent of the untreated control after subtracting the blank, a dose-response curve and IC50 for each compound, and a test of whether the IC50s differ.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { measure: 'viability', constrain: 'none', units: 'µM' },
  },
  {
    type: 'kinetics', label: 'Enzyme kinetics (Michaelis-Menten, inhibition)', group: 'Many variables',
    description: 'Fit Vmax and Km. With an inhibitor column, fit competitive, non-competitive, uncompetitive and mixed inhibition together and rank them by AICc.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { substrateUnits: 'mM', rateUnits: 'µmol/min', inhibitorUnits: 'µM' },
  },
  {
    type: 'timecourse', label: 'Time course (change from baseline, AUC, peak)', group: 'Many variables',
    description: "Readings of each subject over time: change from the subject's own baseline, the area under it, the peak and the time of the peak, with the groups compared.",
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { change: 'absolute', baseline: 'first', peak: 'max', compare: 'auto', control: '', timeUnits: 'min', valueUnits: '' },
  },
  {
    type: 'particles', label: 'Particle counts per image (ImageJ)', group: 'Many variables',
    description: 'Results of ImageJ Analyze Particles, one row per particle or one row per image: counts, mean size and covered area per image, then per group.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { compare: 'auto', control: '', minArea: null, maxArea: null, fieldArea: null, areaUnits: '' },
  },
  {
    type: 'combo', label: 'Drug combination synergy', group: 'Many variables',
    description: 'Two drugs crossed at several doses: Bliss, highest single agent, Loewe and ZIP scores, a synergy map and the single-drug IC50s.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { measure: 'viability', nameA: '', nameB: '', units: 'µM' },
  },
  {
    type: 'pk', label: 'Pharmacokinetics (no model)', group: 'Many variables',
    description: 'Cmax, Tmax, the area under the concentration-time curve, the half-life from the tail, and the clearance and volume a dose implies, for each subject.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { trapezoid: 'linlog', tailPoints: 3 },
  },
  {
    type: 'lod', label: 'Detection and quantification limits', group: 'Many variables',
    description: 'The lowest amount a method can see and the lowest it can measure, worked out from the calibration line and the noise around it.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { basis: 'residual', kLod: 3.3, kLoq: 10 },
  },
  {
    type: 'qc', label: 'Quality control chart (Levey-Jennings)', group: 'Many variables',
    description: 'Every reading of a control against its mean and the 1, 2 and 3 SD lines, with the run rules that say when the method has drifted.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { rules: ['1-3s', '1-2s', '2-2s', 'R-4s', '4-1s', '10x'] },
  },
  {
    type: 'f2', label: 'Release profile similarity (f2)', group: 'Many variables',
    description: 'Are two dissolution or release profiles alike? The similarity factor f2 and the difference factor f1, with the usual rule about points above 85%.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'clonogenic', label: 'Colony formation (clonogenic assay)', group: 'Many variables',
    description: 'Plating efficiency and surviving fraction at each dose, a linear-quadratic survival curve with SF2 and the dose leaving 10%, and a test of whether the groups differ.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { model: 'lq', doseUnits: 'Gy' },
  },
  {
    type: 'scratch', label: 'Wound healing (scratch assay)', group: 'Many variables',
    description: 'Each well\u2019s wound over time as percent closed, with the closure rate, the time to half closure and the groups compared.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { timeUnits: 'h', compare: 'auto', control: '' },
  },
  {
    type: 'emmeans', label: 'Adjusted means and contrasts', group: 'Many variables',
    description: 'Group means adjusted for another factor and for covariates, from a linear model or a mixed model with subjects, with every-pair, against-control or custom contrasts.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { interaction: true, compare: 'pairwise', adjust: 'holm', ciLevel: 0.95 },
  },
  {
    type: 'cochranq', label: "Cochran's Q (several yes/no answers)", group: 'Many variables',
    description: 'Three or more yes/no answers from the same subjects: is the proportion of yes the same in each? With pairwise McNemar tests.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'mh', label: 'Mantel-Haenszel (stratified 2×2 tables)', group: 'Many variables',
    description: 'An exposure and a yes/no outcome checked within strata (sites, age bands) and pooled into one odds ratio, with the Breslow-Day test of equal odds ratios.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { correction: true, ciLevel: 0.95 },
  },
  {
    type: 'glmm', label: 'Mixed-effects logistic or Poisson regression', group: 'Many variables',
    description: 'Yes/no outcomes or counts with repeated rows per subject: a random intercept for each subject, fitted by maximum likelihood.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { family: 'binomial', ciLevel: 0.95 },
  },
  {
    type: 'partialcorr', label: 'Partial correlation', group: 'Many variables',
    description: 'The correlation of two variables after the effect of other variables is removed from both, with the matrix of all partial correlations.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { method: 'pearson', ciLevel: 0.95 },
  },
  {
    type: 'modelcomp', label: 'Compare regression models (AICc table)', group: 'Many variables',
    description: 'Every combination of the chosen predictors, ranked by AICc, with BIC, R², Akaike weights and the importance of each predictor.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { family: 'linear', top: 20 },
  },
  {
    type: 'mmrm', label: 'Repeated visits with missing readings (MMRM)', group: 'Many variables',
    description: 'A mean for every group and visit, fitted with the visits of each subject correlated. Subjects keep the visits they have, so a missed visit costs only that reading.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { covariance: 'unstructured' },
  },
  {
    type: 'propensity', label: 'Groups that were not randomised (propensity score)', group: 'Many variables',
    description: 'Match or weight the rows so that two groups that were not randomised look alike in the background variables, with the balance before and after and the difference in the balanced sample.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { method: 'match', caliper: 0.2, ratio: 1, estimand: 'att', trim: 0.01 },
  },
  {
    type: 'tvcox', label: 'Cox model with a covariate that changes (time-varying)', group: 'Many variables',
    description: 'A Cox model whose rows are periods of follow-up, so a covariate that changes part way through counts only from the moment it changes.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'landmark', label: 'Landmark survival analysis', group: 'Many variables',
    description: 'Survival measured from a chosen landmark time, among the subjects still being followed then, with the status as it stood at that moment.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'tdroc', label: 'Time-dependent ROC (a marker against survival)', group: 'Many variables',
    description: 'How well a marker measured at the start tells apart the subjects who have the event by a chosen time from those who do not, with censoring allowed for by weighting.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { higherIsWorse: true },
  },
  {
    type: 'bmd', label: 'Benchmark dose and no-effect dose', group: 'Many variables',
    description: 'The dose that shifts the response by a set amount, with its lower confidence limit, beside the highest dose you tested that does not differ from the control.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { kind: 'continuous', bmr: 0.1, bmrType: 'relative', ciLevel: 0.95, alpha: 0.05 },
  },
  {
    type: 'batchfix', label: 'Batch (plate or day) correction', group: 'Many variables',
    description: 'How much of the spread is the plate or the day, the group means before and after it is taken out, and a table of corrected values to graph.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { method: 'mean' },
  },
  {
    type: 'tree', label: 'Decision tree you can read', group: 'Many variables',
    description: 'Splits the rows by one column at a time into a tree of yes/no questions, shows the rules, how often it is right on rows held back, and which columns it leaned on.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { task: 'auto', depth: 3, minLeaf: 5, folds: 5, seed: 1 },
  },
  {
    type: 'forest', label: 'Random forest (many trees)', group: 'Many variables',
    description: 'Hundreds of trees, each grown on a fresh draw of the rows. Rows left out of a tree score it, so the accuracy needs no held-back set, and every column gets an importance.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { task: 'auto', trees: 200, mtry: 0, minLeaf: 1, seed: 1 },
  },
  {
    type: 'parsurv', label: 'Parametric survival (Weibull and others)', group: 'Time to event',
    description: 'Smooth survival curves of a chosen shape (Weibull, exponential, log-normal, log-logistic): median survival, time ratios and which shape fits best.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['survival'],
    defaults: { dist: 'weibull', ciLevel: 0.95 },
  },
  {
    type: 'lda', label: 'Discriminant analysis (LDA)', group: 'Many variables',
    description: 'Linear discriminant analysis: the combinations of variables that best separate the groups, and how well they classify each row.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'factor', label: 'Factor analysis', group: 'Many variables',
    description: 'Exploratory factor analysis: loadings, communalities and a rotation, with the Kaiser-Meyer-Olkin measure and Bartlett\'s test.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { method: 'ml', rotation: 'varimax' },
  },
  {
    type: 'srh', label: 'Scheirer-Ray-Hare test (nonparametric two-way)', group: 'Two factors (grouped)',
    description: 'A rank-based two-way ANOVA: both factors and their interaction, without assuming Gaussian values. Simpler and less powerful than the aligned rank transform.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['grouped'],
    defaults: { alpha: 0.05 },
  },
  {
    type: 'schild', label: 'Schild analysis (antagonist pA2)', group: 'Curves and relationships (XY)',
    description: 'Agonist dose-response curves without and with several concentrations of an antagonist (X = log agonist). Finds the dose ratios, the Schild slope and pA2.',
    minSets: 3, maxSets: 999, rawOnly: false, tables: ['xy'],
    defaults: { concs: '', unit: 'm', ciLevel: 0.95 },
  },
  {
    type: 'bayesT', label: 'Bayesian t test (Bayes factor)', group: 'Compare groups (column)',
    description: 'How strongly do the data favour a difference, or no difference? A Bayes factor for two groups, paired data or one group against a value, with the classical t test beside it.',
    minSets: 1, maxSets: 2, rawOnly: true, tables: ['column'],
    defaults: { test: 'unpaired', prior: 0.7071, hypothetical: 0 },
  },
  {
    type: 'bayesAnova', label: 'Bayesian one-way ANOVA (Bayes factor)', group: 'Compare groups (column)',
    description: 'Evidence for or against a difference among three or more group means, as a Bayes factor, with the ordinary ANOVA beside it.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['column'],
    defaults: {},
  },
  {
    type: 'robustReg', label: 'Robust linear regression', group: 'Curves and relationships (XY)',
    description: 'A straight line that outlying points cannot drag: Huber, Tukey biweight or Hampel weighting, compared with least squares.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['xy'],
    defaults: { norm: 'huber', ciLevel: 0.95 },
  },
  {
    type: 'rmst', label: 'Restricted mean survival time', group: 'Time to event',
    description: 'The average event-free time up to a time limit, per group, and the difference and ratio between two groups. Useful when hazards are not proportional.',
    minSets: 1, maxSets: 999, rawOnly: false, tables: ['survival'],
    defaults: { tau: '', ciLevel: 0.95 },
  },
  {
    type: 'rmcorr', label: 'Repeated-measures correlation', group: 'Many variables',
    description: 'Do two measures go up and down together within subjects? A correlation that uses every repeated measurement without treating them as independent.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'qpcr', label: 'qPCR relative expression (ΔΔCt)', group: 'Many variables',
    description: 'Fold change of a target gene against a control group, normalized to one or more reference genes, by ΔΔCt or with amplification efficiencies.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { effTarget: 100, effRef: 100, ciLevel: 0.95 },
  },
  {
    type: 'meta', label: 'Meta-analysis', group: 'Many variables',
    description: 'Pool one estimate per study (with its SE or CI): fixed or random effects, heterogeneity (Q, I², tau²), a prediction interval, Egger\'s test and a forest plot.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { model: 'random', tau2: 'reml', measure: 'difference', input: 'se', ciLevel: 0.95 },
  },
  {
    type: 'metareg', label: 'Meta-regression and subgroups', group: 'Many variables',
    description: 'Why the studies disagree: fit the study estimates on one or more study features (a mixed-effects meta-regression with REML), see how much of the between-study variance they explain, and compare pooled effects between subgroups.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { measure: 'difference', tau2: 'reml', knapp: true, ciLevel: 0.95 },
  },
  {
    type: 'surveydesign', label: 'Survey with strata and clusters', group: 'Many variables',
    description: 'Averages, totals and shares from a survey that sampled whole places inside layers: design-based standard errors by Taylor linearisation, the design effect, the effective sample size, and groups compared as subpopulations.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { statistic: 'mean', ciLevel: 0.95 },
  },
  {
    type: 'recurrent', label: 'Events that happen more than once', group: 'Many variables',
    description: 'Repeated events per person (admissions, flare-ups, relapses): the mean cumulative function, and an Andersen-Gill rate ratio whose standard error is grouped by person.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'multistate', label: 'Several states (well, ill, recovered)', group: 'Many variables',
    description: 'People moving between states over time: every move counted, where people are at each time by Aalen-Johansen, and how long they spend in each state.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'cmprisk', label: 'Competing risks (cumulative incidence)', group: 'Many variables',
    description: 'Cumulative incidence of one event when other events end follow-up (Aalen-Johansen), with a Gray-type test between groups.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { cause: 1, ciLevel: 0.95, permutations: 2000 },
  },
  {
    type: 'poisson', label: 'Poisson regression', group: 'Many variables',
    description: 'Model counts (or rates, with an exposure) from several variables: count or rate ratios with CIs, forest plot, deviance and overdispersion.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'kappa', label: "Cohen's kappa (agreement of two raters)", group: 'Agreement and reliability',
    description: 'Agreement between two raters beyond chance, unweighted or weighted, from two rating columns or a square contingency table.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar', 'contingency'],
    defaults: { weights: 'none', ciLevel: 0.95 },
  },
  {
    type: 'fleiss', label: "Fleiss' kappa (three or more raters)", group: 'Agreement and reliability',
    description: 'Agreement among several raters who sort subjects into categories, overall and for each category.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'icc', label: 'Intraclass correlation (ICC)', group: 'Agreement and reliability',
    description: 'Reliability of repeated or multi-rater measurements: all six Shrout-Fleiss ICCs with CIs and F tests.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar', 'column'],
    defaults: { model: 'ICC2', ciLevel: 0.95 },
  },
  {
    type: 'cronbach', label: "Cronbach's alpha", group: 'Agreement and reliability',
    description: 'Internal consistency of a scale, with item-total correlations and alpha if each item were deleted.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar', 'column'],
    defaults: { ciLevel: 0.95 },
  },
  {
    type: 'multifactor', label: 'Multifactor ANOVA', group: 'Many variables',
    description: 'ANOVA with any number of grouping variables (text columns) and their interactions, type III sums of squares, effect sizes and comparisons.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { interactions: 'all', compare: 'none', alpha: 0.05 },
  },
  {
    type: 'kmeans', label: 'K-means clustering', group: 'Clustering analyses',
    description: 'Split the rows into K groups of similar cases, for a range of K, with WCSS and silhouette scores.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar', 'column'],
    defaults: { scale: 'standardize', kMin: 1, kMax: 8, starts: 25, seed: 53273 },
  },
  {
    type: 'hclust', label: 'Hierarchical clustering', group: 'Clustering analyses',
    description: 'A tree (dendrogram) of the rows, joining the most similar first. Cophenetic correlation and cluster membership.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar', 'column'],
    defaults: { scale: 'standardize', distance: 'euclidean', linkage: 'average', clusters: 3 },
  },
  {
    type: 'extract', label: 'Reshape columns', group: 'Many variables',
    description: 'Keep some variables, in the order you choose, and only the rows that meet a condition. Makes a new table.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'selectTransform', label: 'Pick and transform columns', group: 'Many variables',
    description: 'Make new variables: log, square root, Z score of one variable, or the sum, difference, product or ratio of two.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { keep: true },
  },
  {
    type: 'obsexp', label: 'Observed vs expected counts', group: 'Shares of a total',
    description: 'Chi-square goodness of fit or a binomial test of observed counts against expected counts or percentages.',
    minSets: 1, maxSets: 1, rawOnly: true, tables: ['parts', 'column', 'contingency'],
    defaults: { as: 'counts', test: 'chi2', expected: [] },
  },
  {
    type: 'function', label: 'Plot a function', group: 'Generate curve',
    description: 'Draw any equation Y = f(X) over a range of X. Makes a table and a graph.',
    minSets: 0, maxSets: 999, rawOnly: false, tables: ['column', 'xy', 'grouped', 'contingency', 'survival', 'parts', 'nested', 'multivar'],
    defaults: { equation: 'Y = A*exp(-K*X)', params: { A: 100, K: 0.3 }, xFrom: 0, xTo: 10, points: 101 },
  },
  {
    type: 'simXY', label: 'Simulate XY data', group: 'Simulate data',
    description: 'Y values from an equation plus random error, with replicates.',
    minSets: 0, maxSets: 999, rawOnly: false, tables: ['column', 'xy', 'grouped', 'contingency', 'survival', 'parts', 'nested', 'multivar'],
    defaults: { equation: 'Y = A*exp(-K*X)', params: { A: 100, K: 0.3 }, xFrom: 0, xTo: 10, points: 11, replicates: 3, error: 'gaussian', sd: 5, seed: 12345 },
  },
  {
    type: 'simColumn', label: 'Simulate column data', group: 'Simulate data',
    description: 'Random values for groups with the mean, SD and N you choose (Gaussian or lognormal).',
    minSets: 0, maxSets: 999, rawOnly: false, tables: ['column', 'xy', 'grouped', 'contingency', 'survival', 'parts', 'nested', 'multivar'],
    defaults: { distribution: 'gaussian', seed: 12345 },
  },
  {
    type: 'montecarlo', label: 'Monte Carlo analysis', group: 'Simulate data',
    description: 'Simulate data many times, analyze each simulated data set and tabulate the results: power and the spread of the estimate.',
    minSets: 0, maxSets: 999, rawOnly: false, tables: ['column', 'xy', 'grouped', 'contingency', 'survival', 'parts', 'nested', 'multivar'],
    defaults: { test: 'ttest', simulations: 1000, alpha: 0.05, seed: 12345 },
  },
  {
    type: 'shelflife', label: 'Stability and shelf life', group: 'Many variables',
    description: 'A line through each batch over time, pooled where the batches behave alike, and the time at which the confidence bound of the line reaches the specification limit.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { limit: 95, upperLimit: false, confidence: 0.95, poolAlpha: 0.25 },
  },
  {
    type: 'bioeq', label: 'Bioequivalence (crossover or parallel)', group: 'Study planning',
    description: 'The ratio of two formulations on the log scale, with the 90% confidence interval that the decision rests on, the within-subject CV and the number of subjects a study would need.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { design: 'crossover', alpha: 0.05, lower: 80, upper: 125, power: 0.8, equalVar: true },
  },
  {
    type: 'validation', label: 'Method validation: linearity, recovery and precision', group: 'Many variables',
    description: 'Samples of known content measured by the method: whether the response is a straight line, how much of what was put in comes back, how far a repeat moves within a run and between runs, and the uncertainty of a reported result.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { confidence: 0.95 },
  },
  {
    type: 'gagerr', label: 'Gage R&R: is the measuring good enough?', group: 'Many variables',
    description: 'Each part measured more than once by each operator: how much of the spread is the parts really differing, and how much is the measuring itself.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { interactionAlpha: 0.25 },
  },
  {
    type: 'survey', label: 'Questionnaire: how the questions behave', group: 'Agreement and reliability',
    description: 'One column per question, one row per person. Cronbach\'s alpha and McDonald\'s omega, each question\'s item-rest correlation, loading and discrimination, the share who gave each answer, and a diverging chart of the scale.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: {},
  },
  {
    type: 'rates', label: 'Rates: counts with the time or population behind them', group: 'Many variables',
    description: 'Cases paired with person-time or population: rates with exact intervals, rate ratios between groups, rates standardised so groups of different make-up can be compared, and a scan for stretches where the count ran high.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { per: 1000, ciLevel: 0.95 },
  },
  {
    type: 'weighted', label: 'Weighted analysis: when some rows stand for more', group: 'Many variables',
    description: 'A value column and a weight column. Frequency weights count a row as that many identical observations; sampling weights say how many people in a population the row stands for, and keep the error bars honest about the real sample size. Weighted mean with its interval, each group, the groups compared, and a weighted line, each beside the unweighted answer.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { weights: 'sampling', ciLevel: 0.95 },
  },
  {
    type: 'irt', label: 'A test, question by question (item response theory)', group: 'Agreement and reliability',
    description: 'Right and wrong answers, one column per question and one row per person. Places the questions and the people on one scale: how hard each question is, how well it separates people, whether it behaves as it should, how exactly the test measures at each level, and each person\'s ability with its error. Rasch and two-parameter models, compared.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { model: 'rasch' },
  },
  {
    type: 'netmeta', label: 'Several treatments at once (network meta-analysis)', group: 'Many variables',
    description: 'One row per comparison from the published trials: the two treatments, the effect of the second against the first and its standard error. Direct and indirect evidence are put together, every treatment is placed against a reference, every pair is given in a league table, the treatments are ranked, and the two kinds of evidence are checked against each other.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { model: 'random', measure: 'difference', smallerBetter: true, ciLevel: 0.95 },
  },
  {
    type: 'circular', label: 'Angles, bearings and times of day', group: 'Many variables',
    description: 'Readings that run round a circle, where 359 and 1 are close together: the mean direction with its interval, how tightly they cluster, whether there is a preferred direction (Rayleigh), whether it is the one expected, and whether groups point the same way. Drawn as a rose diagram.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { unit: 'degrees', bins: 16, ciLevel: 0.95 },
  },
  {
    type: 'growth', label: 'Growth curves: lag, rate and ceiling', group: 'Many variables',
    description: 'Fits a whole growth curve (logistic, Gompertz or Richards) to readings over time: how long nothing happens, how fast it grows at its fastest, the doubling time, and where it levels off. Cultures are compared parameter by parameter.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { model: 'auto', logged: false, ciLevel: 0.95 },
  },
  {
    type: 'diagnostic', label: 'How good a diagnostic test is', group: 'Many variables',
    description: 'One column for the true answer and one for the test. Sensitivity and specificity with exact intervals, likelihood ratios, what a result means at any prevalence, how many patients the next study needs, and a second test compared on the same patients.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { ciLevel: 0.95, precision: 5 },
  },
  {
    type: 'penalized', label: 'Choose predictors with a penalty (lasso, ridge, elastic net)', group: 'Many variables',
    description: 'With many columns and few rows, ordinary regression fits the noise. A penalty holds the coefficients back, and the lasso holds the useless ones at zero, so the fit also says which columns matter. The strength is chosen by cross-validation.',
    minSets: 3, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { alpha: 1, folds: 10, choose: 'oneSe', seed: 1, steps: 40 },
  },
  {
    type: 'modelcheck', label: 'Check a model on data it has not seen', group: 'Many variables',
    description: 'Cross-validation: fit on most of the rows, predict the rest, and repeat until every row has been predicted by a model that never saw it. Accuracy, a confusion matrix, a ROC curve and whether the chances it gives are honest.',
    minSets: 2, maxSets: 999, rawOnly: true, tables: ['multivar'],
    defaults: { model: 'auto', folds: 5, repeats: 1, seed: 1, cutoff: 0.5, bins: 10, trees: 200, depth: 4, minLeaf: 5 },
  },
  {
    type: 'acf', label: 'Memory in a series (autocorrelation)', group: 'Readings in order',
    description: 'How much each reading still looks like the ones before it, lag by lag, with the Ljung-Box test for memory in the series as a whole.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['column', 'xy', 'multivar'],
    defaults: { column: 0, lags: 0 },
  },
  {
    type: 'decompose', label: 'Trend and season in a series', group: 'Readings in order',
    description: 'Split a series into the trend it follows, the shape that repeats every season, and what is left over.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['column', 'xy', 'multivar'],
    defaults: { column: 0, period: 12, kind: 'additive' },
  },
  {
    type: 'changepoint', label: 'Where a series changed', group: 'Readings in order',
    description: 'Find the points where the series moved to a new level, splitting again inside each stretch while each split is worth more than chance.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['column', 'xy', 'multivar'],
    defaults: { column: 0, alpha: 0.05, minSegment: 3 },
  },
  {
    type: 'forecast', label: 'Where a series is heading (forecast)', group: 'Readings in order',
    description: 'Exponential smoothing with a level, a slope and an optional season, carried forward a few steps with an interval that widens as it goes.',
    minSets: 1, maxSets: 999, rawOnly: true, tables: ['column', 'xy', 'multivar'],
    defaults: { column: 0, horizon: 6, period: 12, seasonal: false, level: 0.95 },
  },
  {
    type: 'interim', label: 'Interim looks: when a study may stop', group: 'Study planning',
    description: 'How far from zero the result has to be at each interim look for the study to stop early, so that the overall false-positive rate is still the one you chose.',
    minSets: 0, maxSets: 999, rawOnly: false, tables: ['column', 'xy', 'grouped', 'contingency', 'survival', 'parts', 'nested', 'multivar'],
    defaults: { looks: 4, alpha: 0.05, spending: 'obf' },
  },
  {
    type: 'pilotn', label: 'Sample size from a pilot', group: 'Study planning',
    description: 'What the pilot suggests the full study needs, with the uncertainty of the pilot\'s own spread allowed for.',
    minSets: 2, maxSets: 2, rawOnly: true, tables: ['column'],
    defaults: { power: 0.8, alpha: 0.05, sdConfidence: 0.8 },
  },
  {
    type: 'ni', label: 'Non-inferiority or equivalence (proportions)', group: 'Counts and proportions',
    description: 'Not whether two proportions differ, but whether the difference is small enough not to matter: the score interval against a margin you set beforehand.',
    minSets: 2, maxSets: 2, rawOnly: false, tables: ['contingency'],
    defaults: { measure: 'difference', margin: -0.1, goal: 'noninferiority', ciLevel: 0.95, higherIsBetter: true },
  },
  {
    type: 'nicurve', label: 'Two curves within a margin', group: 'Curves and relationships (XY)',
    description: 'Fit both curves, take one parameter of each, and judge the difference against a margin: equivalence or non-inferiority for dose-response work.',
    minSets: 2, maxSets: 2, rawOnly: false, tables: ['xy'],
    defaults: { model: 'logAgonist4', parameter: 'LogEC50', margin: 0.5, goal: 'equivalence', ciLevel: 0.95 },
  },
  {
    type: 'sim2x2', label: 'Simulate 2x2 contingency table', group: 'Simulate data',
    description: 'Random counts for two groups with the chance of the outcome you choose.',
    minSets: 0, maxSets: 999, rawOnly: false, tables: ['column', 'xy', 'grouped', 'contingency', 'survival', 'parts', 'nested', 'multivar'],
    defaults: { n1: 50, p1: 0.3, n2: 50, p2: 0.5, seed: 12345 },
  },
  {
    type: 'ttest.unpaired',
    label: 't test, unpaired (two groups)',
    group: 'Compare groups (column)',
    description: 'Compare the means of two separate groups. Welch or equal-SD versions.',
    minSets: 2,
    maxSets: 2,
    rawOnly: false,
    defaults: { welch: true, tails: 2, ciLevel: 0.95, direction: 'BminusA' },
    hidden: true,
  },
];

export const COMING_LATER: string[] = [];

export function appliesTo(def: AnalysisDef, table: DataTable): boolean {
  return (def.tables ?? ['column']).includes(table.kind);
}

export function analysisDef(type: string): AnalysisDef {
  const d = ANALYSES.find((a) => a.type === type);
  if (!d) throw new Error(`Unknown analysis ${type}`);
  return d;
}

const TTEST_NAMES: Record<string, string> = {
  unpaired: 'Unpaired t test',
  welch: "Welch's t test",
  mannWhitney: 'Mann-Whitney test',
  ks: 'Kolmogorov-Smirnov test',
  paired: 'Paired t test',
  ratioPaired: 'Ratio paired t test',
  wilcoxon: 'Wilcoxon test',
};

const ANOVA_NAMES: Record<string, string> = {
  ordinary: 'One-way ANOVA',
  welch: 'Welch ANOVA',
  brownForsythe: 'Brown-Forsythe ANOVA',
  rm: 'Repeated measures ANOVA',
  mixed: 'Mixed-effects model',
  kruskal: 'Kruskal-Wallis',
  friedman: 'Friedman test',
};

export function analysisName(type: AnalysisType, table: DataTable, params: Record<string, unknown> = {}): string {
  switch (type) {
    case 'batchSummary':
      return `Summary: ${String(params.label ?? 'analysis')} of ${Number((params.ids as unknown[] | undefined)?.length ?? 0)} tables`;
    case 'descriptive':
      return `Descriptive statistics of ${table.name}`;
    case 'normality':
      return `Normality tests of ${table.name}`;
    case 'outliers':
      return `Outliers in ${table.name}`;
    case 'tost':
      return `Equivalence test of ${table.name}`;
    case 'ancova':
      return `ANCOVA of ${table.name}`;
    case 'bootstrap':
      return `Bootstrap CIs of ${table.name}`;
    case 'permutation':
      return `Permutation test of ${table.name}`;
    case 'art':
      return `ART ANOVA of ${table.name}`;
    case 'meta':
      return `Meta-analysis of ${table.name}`;
    case 'metareg':
      return `Meta-regression of ${table.name}`;
    case 'surveydesign':
      return `Survey estimate of ${table.name}`;
    case 'recurrent':
      return `Repeated events in ${table.name}`;
    case 'multistate':
      return `States over time in ${table.name}`;
    case 'glm':
      return `GLM of ${table.name}`;
    case 'lmm':
      return `Mixed model of ${table.name}`;
    case 'gee':
      return `GEE of ${table.name}`;
    case 'finegray':
      return `Fine-Gray regression of ${table.name}`;
    case 'quantreg':
      return `Quantile regression of ${table.name}`;
    case 'mice':
      return `Multiple imputation regression of ${table.name}`;
    case 'passingBablok':
      return `Passing-Bablok of ${table.name}`;
    case 'srh':
      return `Scheirer-Ray-Hare of ${table.name}`;
    case 'manova':
      return `MANOVA of ${table.name}`;
    case 'ordinal':
      return `Ordinal regression of ${table.name}`;
    case 'multinom':
      return `Multinomial regression of ${table.name}`;
    case 'clogit':
      return `Matched case-control of ${table.name}`;
    case 'hiercurve':
      return `Curves per subject in ${table.name}`;
    case 'refint':
      return `Reference interval of ${table.name}`;
    case 'did':
      return `Difference in differences in ${table.name}`;
    case 'its':
      return `Interrupted time series in ${table.name}`;
    case 'dca':
      return `Is it worth using? ${table.name}`;
    case 'pathmodel':
      return `Path model of ${table.name}`;
    case 'diversity':
      return `Diversity in ${table.name}`;
    case 'mixture':
      return `Hidden subgroups in ${table.name}`;
    case 'latentclass':
      return `Latent classes in ${table.name}`;
    case 'pls':
      return `PLS regression of ${table.name}`;
    case 'capability':
      return `Tolerance and capability of ${table.name}`;
    case 'trend':
      return `Dose trend in ${table.name}`;
    case 'escalation':
      return `Dose escalation from ${table.name}`;
    case 'plateeffect':
      return `Plate position in ${table.name}`;
    case 'sem':
      return `Factor model of ${table.name}`;
    case 'flexsurv':
      return `Flexible survival curve of ${table.name}`;
    case 'iv':
      return `Instrumental variables in ${table.name}`;
    case 'crt':
      return `Cluster trial in ${table.name}`;
    case 'dta':
      return `Pooled test accuracy from ${table.name}`;
    case 'composition':
      return `Parts of a whole in ${table.name}`;
    case 'predictcalc':
      return `Prediction calculator for ${table.name}`;
    case 'rdd':
      return `Jump at a cutoff in ${table.name}`;
    case 'frailty':
      return `Clustered survival in ${table.name}`;
    case 'zeroinfl':
      return `Zero-inflated regression of ${table.name}`;
    case 'mediation':
      return `Mediation of ${table.name}`;
    case 'elisa':
      return `Standard curve of ${table.name}`;
    case 'blot':
      return `Band ratios of ${table.name}`;
    case 'protein':
      return `Protein assay of ${table.name}`;
    case 'viability':
      return `IC50 of ${table.name}`;
    case 'kinetics':
      return `Kinetics of ${table.name}`;
    case 'timecourse':
      return `Time course of ${table.name}`;
    case 'particles':
      return `Particle counts of ${table.name}`;
    case 'pk':
      return `Pharmacokinetics of ${table.name}`;
    case 'lod':
      return `Detection limits of ${table.name}`;
    case 'qc':
      return `Control chart of ${table.name}`;
    case 'f2':
      return `Profile similarity of ${table.name}`;
    case 'combo':
      return `Drug combination of ${table.name}`;
    case 'clonogenic':
      return `Colony formation of ${table.name}`;
    case 'scratch':
      return `Wound healing of ${table.name}`;
    case 'emmeans':
      return `Adjusted means of ${table.name}`;
    case 'cochranq':
      return `Cochran's Q of ${table.name}`;
    case 'mh':
      return `Mantel-Haenszel of ${table.name}`;
    case 'glmm':
      return `Mixed ${params.family === 'poisson' ? 'Poisson' : 'logistic'} regression of ${table.name}`;
    case 'partialcorr':
      return `Partial correlation of ${table.name}`;
    case 'modelcomp':
      return `Model comparison of ${table.name}`;
    case 'tvcox':
      return `Time-varying Cox of ${table.name}`;
    case 'landmark':
      return `Landmark analysis of ${table.name}`;
    case 'tdroc':
      return `Marker over time of ${table.name}`;
    case 'shelflife':
      return `Shelf life of ${table.name}`;
    case 'bioeq':
      return `Bioequivalence of ${table.name}`;
    case 'survey':
      return `Questionnaire: ${table.name}`;
    case 'rates':
      return `Rates in ${table.name}`;
    case 'netmeta':
      return `Several treatments at once: ${table.name}`;
    case 'irt':
      return `Question by question: ${table.name}`;
    case 'weighted':
      return `Weighted analysis of ${table.name}`;
    case 'pspline':
      return `Flexible curve for ${table.name}`;
    case 'circular':
      return `Directions in ${table.name}`;
    case 'growth':
      return `Growth curves in ${table.name}`;
    case 'diagnostic':
      return `Diagnostic test in ${table.name}`;
    case 'penalized':
      return `Chosen predictors in ${table.name}`;
    case 'modelcheck':
      return `Model check of ${table.name}`;
    case 'acf':
      return `Memory in ${table.name}`;
    case 'decompose':
      return `Trend and season in ${table.name}`;
    case 'changepoint':
      return `Changes in ${table.name}`;
    case 'forecast':
      return `Forecast of ${table.name}`;
    case 'validation':
      return `Method validation of ${table.name}`;
    case 'gagerr':
      return `Gage R&R of ${table.name}`;
    case 'interim':
      return 'Interim looks';
    case 'pilotn':
      return `Sample size from ${table.name}`;
    case 'ni':
      return `Non-inferiority of ${table.name}`;
    case 'nicurve':
      return `Curves within a margin of ${table.name}`;
    case 'propensity':
      return `Matched groups of ${table.name}`;
    case 'mmrm':
      return `Repeated visits of ${table.name}`;
    case 'bmd':
      return `Benchmark dose of ${table.name}`;
    case 'batchfix':
      return `Batch correction of ${table.name}`;
    case 'tree':
      return `Decision tree of ${table.name}`;
    case 'forest':
      return `Random forest of ${table.name}`;
    case 'parsurv':
      return `Parametric survival of ${table.name}`;
    case 'lda':
      return `Discriminant analysis of ${table.name}`;
    case 'factor':
      return `Factor analysis of ${table.name}`;
    case 'schild':
      return `Schild analysis of ${table.name}`;
    case 'bayesT':
      return `Bayesian t test of ${table.name}`;
    case 'bayesAnova':
      return `Bayesian ANOVA of ${table.name}`;
    case 'robustReg':
      return `Robust regression of ${table.name}`;
    case 'rmst':
      return `RMST of ${table.name}`;
    case 'rmcorr':
      return `rm correlation of ${table.name}`;
    case 'qpcr':
      return `ΔΔCt of ${table.name}`;
    case 'rocCompare':
      return `Two ROC curves of ${table.name}`;
    case 'cmprisk':
      return `Competing risks of ${table.name}`;
    case 'onesample':
      return `${params.test === 'wilcoxon' ? 'Wilcoxon signed rank test' : 'One sample t test'} of ${table.name}`;
    case 'ttest':
      return `${TTEST_NAMES[String(params.test ?? 'welch')] ?? 't test'} of ${table.name}`;
    case 'anova1':
      return `${ANOVA_NAMES[String(params.test ?? 'ordinary')] ?? 'ANOVA'} of ${table.name}`;
    case 'anova2':
      return `${params.matching === 'stacked' || params.matching === 'rows' ? (params.fit === 'mixed' ? 'Mixed-effects model' : 'RM two-way ANOVA') : 'Two-way ANOVA'} of ${table.name}`;
    case 'multit':
      return `Multiple t tests of ${table.name}`;
    case 'linreg':
      return `Linear regression of ${table.name}`;
    case 'nonlin':
      return `Nonlinear fit of ${table.name}`;
    case 'contingency':
      return `${params.test === 'chi2' || params.test === 'chi2yates' ? 'Chi-square' : "Contingency"} of ${table.name}`;
    case 'survival':
      return `Survival of ${table.name}`;
    case 'fraction':
      return `Fraction of total of ${table.name}`;
    case 'roc':
      return `ROC of ${table.name}`;
    case 'blandAltman':
      return `Bland-Altman of ${table.name}`;
    case 'correlation':
      return `${params.method === 'spearman' ? 'Spearman correlation' : 'Correlation'} of ${table.name}`;
    case 'nestedt':
      return `Nested t test of ${table.name}`;
    case 'nested1':
      return `Nested one-way ANOVA of ${table.name}`;
    case 'corrMatrix':
      return `Correlation matrix of ${table.name}`;
    case 'mlr':
      return `Multiple regression of ${table.name}`;
    case 'pca':
      return `PCA of ${table.name}`;
    case 'transform':
      return `Transform of ${table.name}`;
    case 'transformConc':
      return `Transform X of ${table.name}`;
    case 'normalize':
      return `Normalize of ${table.name}`;
    case 'prune':
      return `Prune of ${table.name}`;
    case 'baseline':
      return `Remove baseline of ${table.name}`;
    case 'transpose':
      return `Transpose of ${table.name}`;
    case 'auc':
      return `Area under curve of ${table.name}`;
    case 'smooth':
      return `${({ smooth: 'Smooth', d1: 'Derivative', d2: 'Second derivative', integral: 'Integral' } as Record<string, string>)[String(params.what ?? 'smooth')] ?? 'Smooth'} of ${table.name}`;
    case 'spline':
      return `${params.method === 'lowess' ? 'LOWESS' : 'Spline'} of ${table.name}`;
    case 'deming':
      return `Deming regression of ${table.name}`;
    case 'logistic':
      return `Logistic regression of ${table.name}`;
    case 'rowStats':
      return `Row statistics of ${table.name}`;
    case 'freq':
      return `Frequency distribution of ${table.name}`;
    case 'pstack':
      return `P value stack of ${table.name}`;
    case 'anova3':
      return `Three-way ANOVA of ${table.name}`;
    case 'cox':
      return `Cox regression of ${table.name}`;
    case 'mlogistic':
      return `Multiple logistic regression of ${table.name}`;
    case 'poisson':
      return `Poisson regression of ${table.name}`;
    case 'kappa':
      return `Kappa of ${table.name}`;
    case 'fleiss':
      return `Fleiss' kappa of ${table.name}`;
    case 'icc':
      return `ICC of ${table.name}`;
    case 'cronbach':
      return `Cronbach's alpha of ${table.name}`;
    case 'multifactor':
      return `Multifactor ANOVA of ${table.name}`;
    case 'kmeans':
      return `K-means clustering of ${table.name}`;
    case 'hclust':
      return `Hierarchical clustering of ${table.name}`;
    case 'extract':
      return `Extract of ${table.name}`;
    case 'selectTransform':
      return `Transformed variables of ${table.name}`;
    case 'obsexp':
      return `Observed vs expected of ${table.name}`;
    case 'function':
      return 'Plot of a function';
    case 'simXY':
      return 'Simulated XY data';
    case 'simColumn':
      return 'Simulated column data';
    case 'sim2x2':
      return 'Simulated 2x2 table';
    case 'montecarlo':
      return 'Monte Carlo analysis';
    case 'mvNonlin':
      return `Nonlinear regression of ${table.name}`;
    case 'mvSurvival':
      return `Survival analysis of ${table.name}`;
    default:
      return `t test of ${table.name}`;
  }
}

/** Projects from version 0.1 used a separate unpaired t test type. */
export function migrateAnalysis(a: { type: string; params: Record<string, unknown> }) {
  if (a.type === 'ttest.unpaired') {
    a.type = 'ttest';
    a.params = { ...a.params, test: a.params.welch === false ? 'unpaired' : 'welch' };
  }
}

/** One entry of the Analyze Data tree. Entries without a type are shown greyed: they come in a later version. */
export interface AnalyzeItem {
  label: string;
  type?: AnalysisType;
  /** Settings this entry starts with (0.26), such as the Welch or Kruskal-Wallis form of one-way ANOVA. */
  params?: Record<string, unknown>;
}
export interface AnalyzeGroup {
  label: string;
  /** The table kind whose analyses this group lists, so it can be picked first. */
  kind?: DataTable['kind'];
  items: AnalyzeItem[];
}


/** The Analyze Data tree: groups and items in the order the dialog shows them. */
export const ANALYZE_TREE: AnalyzeGroup[] = [
  {
    label: 'Data tools',
    items: [{ label: 'Transform', type: 'transform' }, { label: 'Transform X values', type: 'transformConc' }, { label: 'Normalize', type: 'normalize' }, { label: 'Thin out rows', type: 'prune' }, { label: 'Subtract baseline or combine columns', type: 'baseline' }, { label: 'Transpose X and Y', type: 'transpose' }, { label: 'Percent of total', type: 'fraction' }],
  },
  {
    label: 'Curves and relationships (XY)',
    kind: 'xy',
    items: [
      { label: 'Curve fitting (nonlinear regression)', type: 'nonlin' },
      { label: 'Two curves within a margin', type: 'nicurve' },
      { label: 'Linear regression', type: 'linreg' },
      { label: 'Robust linear regression', type: 'robustReg' },
      { label: 'Schild analysis (antagonist pA2)', type: 'schild' },
      { label: 'Logistic regression (one X)', type: 'logistic' },
      { label: 'Spline or LOWESS fit', type: 'spline' },
      { label: 'Smooth, derivative or integral', type: 'smooth' },
      { label: 'Flexible curve, with no equation', type: 'pspline' },
      { label: 'Area under curve', type: 'auc' },
      { label: 'Deming regression (errors in X and Y)', type: 'deming' },
      { label: 'Statistics for each row', type: 'rowStats' },
      { label: 'Correlation', type: 'correlation' },
      { label: 'Standard curve: read unknowns', type: 'linreg' },
    ],
  },
  {
    label: 'Compare groups (column)',
    kind: 'column',
    items: [
      { label: 'Two groups: t tests, Mann-Whitney or Wilcoxon', type: 'ttest' },
      { label: 'One-way ANOVA (three or more groups)', type: 'anova1', params: { test: 'ordinary', posttest: 'tukey' } },
      { label: "Welch's ANOVA (groups with unequal spread)", type: 'anova1', params: { test: 'welch', posttest: 'gamesHowell' } },
      { label: 'Repeated measures one-way ANOVA', type: 'anova1', params: { test: 'rm', posttest: 'tukey' } },
      { label: 'Kruskal-Wallis test (nonparametric)', type: 'anova1', params: { test: 'kruskal', posttest: 'dunn' } },
      { label: 'Friedman test (nonparametric, matched)', type: 'anova1', params: { test: 'friedman', posttest: 'dunn' } },
      { label: 'Bayesian t test (Bayes factor)', type: 'bayesT' },
      { label: 'Bayesian one-way ANOVA (Bayes factor)', type: 'bayesAnova' },
      { label: 'Compare with a hypothetical value', type: 'onesample' },
      { label: 'Equivalence test (TOST)', type: 'tost' },
      { label: 'Permutation test', type: 'permutation' },
      { label: 'Bootstrap confidence intervals', type: 'bootstrap' },
      { label: 'Descriptive statistics', type: 'descriptive' },
      { label: 'Test for normality', type: 'normality' },
      { label: 'Frequency distribution', type: 'freq' },
      { label: 'Intraclass correlation (ICC)', type: 'icc' },
      { label: "Cronbach's alpha", type: 'cronbach' },
      { label: 'ROC curve', type: 'roc' },
      { label: 'Compare two ROC curves', type: 'rocCompare' },
      { label: 'Bland-Altman method comparison', type: 'blandAltman' },
      { label: 'Passing-Bablok method comparison', type: 'passingBablok' },
      { label: 'Find outliers', type: 'outliers' },
      { label: 'Adjust a list of P values', type: 'pstack' },
    ],
  },
  {
    label: 'Two factors (grouped)',
    kind: 'grouped',
    items: [{ label: 'Two-way ANOVA', type: 'anova2' }, { label: 'Aligned rank transform ANOVA (nonparametric)', type: 'art' }, { label: 'Scheirer-Ray-Hare test (nonparametric)', type: 'srh' }, { label: 'Three-way ANOVA', type: 'anova3' }, { label: 'Statistics for each row', type: 'rowStats' }, { label: 'Multiple t tests, one per row', type: 'multit' }],
  },
  {
    label: 'Counts and proportions',
    kind: 'contingency',
    items: [{ label: "Chi-square or Fisher's exact test", type: 'contingency' }, { label: 'Non-inferiority or equivalence (proportions)', type: 'ni' }, { label: "Cohen's kappa (agreement)", type: 'kappa' }, { label: 'Statistics for each row', type: 'rowStats' }, { label: 'Percent of total', type: 'fraction' }],
  },
  {
    label: 'Time to event',
    kind: 'survival',
    items: [{ label: 'Kaplan-Meier survival', type: 'survival' }, { label: 'Restricted mean survival time', type: 'rmst' }, { label: 'Parametric survival (Weibull and others)', type: 'parsurv' }, { label: 'Cox proportional hazards regression', type: 'cox' }],
  },
  {
    label: 'Shares of a total',
    kind: 'parts',
    items: [{ label: 'Percent of total', type: 'fraction' }, { label: 'Observed vs expected counts', type: 'obsexp' }],
  },
  {
    label: 'Many variables',
    kind: 'multivar',
    items: [
      { label: 'Reshape columns', type: 'extract' },
      { label: 'Pick and transform columns', type: 'selectTransform' },
      { label: 'Descriptive statistics', type: 'descriptive' },
      { label: 'Find outliers', type: 'outliers' },
      { label: 'Two groups: t tests, Mann-Whitney or Wilcoxon', type: 'ttest' },
      { label: 'Multifactor ANOVA', type: 'multifactor' },
      { label: 'ANCOVA (analysis of covariance)', type: 'ancova' },
      { label: 'Correlation matrix', type: 'corrMatrix' },
      { label: 'Curve fit of one variable', type: 'mvNonlin' },
      { label: 'Multiple linear regression', type: 'mlr' },
      { label: 'Multiple logistic regression', type: 'mlogistic' },
      { label: 'Ordinal logistic regression', type: 'ordinal' },
      { label: 'Multinomial logistic regression (unordered choices)', type: 'multinom' },
      { label: 'Matched case-control (conditional logistic)', type: 'clogit' },
      { label: 'One dose-response curve per subject, fitted together', type: 'hiercurve' },
      { label: 'Reference interval (the normal range)', type: 'refint' },
      { label: 'Before and after, with a control group', type: 'did' },
      { label: 'Is the test worth using? (decision curve)', type: 'dca' },
      { label: 'Poisson regression', type: 'poisson' },
      { label: 'Zero-inflated count regression', type: 'zeroinfl' },
      { label: 'Generalized linear model (GLM)', type: 'glm' },
      { label: 'MANOVA (several outcomes)', type: 'manova' },
      { label: 'Mediation analysis', type: 'mediation' },
      { label: 'Path model (several mediators)', type: 'pathmodel' },
      { label: 'Parts of a whole (compositional data)', type: 'composition' },
      { label: 'Prediction calculator', type: 'predictcalc' },
      { label: 'Pooling studies of a diagnostic test', type: 'dta' },
      { label: 'Trial that randomised clusters', type: 'crt' },
      { label: 'Instrumental variables (two-stage least squares)', type: 'iv' },
      { label: 'Jump at a cutoff (regression discontinuity)', type: 'rdd' },
      { label: 'Flexible survival curve (splines)', type: 'flexsurv' },
      { label: 'Survival in clusters (shared frailty)', type: 'frailty' },
      { label: 'Factors you cannot measure (structural equation model)', type: 'sem' },
      { label: 'Communities and diversity', type: 'diversity' },
      { label: 'Hidden subgroups in numbers (finite mixture)', type: 'mixture' },
      { label: 'Hidden subgroups in answers (latent class)', type: 'latentclass' },
      { label: 'Many correlated predictors (PLS regression)', type: 'pls' },
      { label: 'Where future results will fall (tolerance and capability)', type: 'capability' },
      { label: 'Dose trend and the lowest effective dose', type: 'trend' },
      { label: 'Compare regression models (AICc table)', type: 'modelcomp' },
      { label: 'Mixed-effects logistic or Poisson regression', type: 'glmm' },
      { label: 'Partial correlation', type: 'partialcorr' },
      { label: 'Repeated visits with missing readings (MMRM)', type: 'mmrm' },
      { label: 'Groups that were not randomised (propensity score)', type: 'propensity' },
      { label: 'Stability and shelf life', type: 'shelflife' },
      { label: 'Is it the treatment, or where the well sits?', type: 'plateeffect' },
      { label: 'Bioequivalence (crossover or parallel)', type: 'bioeq' },
      { label: 'Rates: counts with the time or population behind them', type: 'rates' },
      { label: 'Several treatments at once (network meta-analysis)', type: 'netmeta' },
      { label: 'Weighted analysis: when some rows stand for more', type: 'weighted' },
      { label: 'Angles, bearings and times of day', type: 'circular' },
      { label: 'Growth curves: lag, rate and ceiling', type: 'growth' },
      { label: 'How good a diagnostic test is', type: 'diagnostic' },
      { label: 'Choose predictors with a penalty (lasso, ridge, elastic net)', type: 'penalized' },
      { label: 'Check a model on data it has not seen', type: 'modelcheck' },
      { label: 'Method validation: linearity, recovery and precision', type: 'validation' },
      { label: 'Gage R&R: is the measuring good enough?', type: 'gagerr' },
      { label: 'Cox model with a covariate that changes (time-varying)', type: 'tvcox' },
      { label: 'Landmark survival analysis', type: 'landmark' },
      { label: 'Time-dependent ROC (a marker against survival)', type: 'tdroc' },
      { label: 'Benchmark dose and no-effect dose', type: 'bmd' },
      { label: 'Batch (plate or day) correction', type: 'batchfix' },
      { label: 'Decision tree you can read', type: 'tree' },
      { label: 'Random forest (many trees)', type: 'forest' },
      { label: 'Adjusted means and contrasts', type: 'emmeans' },
      { label: "Cochran's Q (several yes/no answers)", type: 'cochranq' },
      { label: 'Mantel-Haenszel (stratified 2×2 tables)', type: 'mh' },
      { label: 'Linear mixed model (random slopes)', type: 'lmm' },
      { label: 'Generalized estimating equations (GEE)', type: 'gee' },
      { label: 'Quantile regression', type: 'quantreg' },
      { label: 'Multiple imputation (MICE) regression', type: 'mice' },
      { label: 'Repeated-measures correlation', type: 'rmcorr' },
      { label: 'Meta-analysis', type: 'meta' },
      { label: 'Meta-regression and subgroups', type: 'metareg' },
      { label: 'Survey with strata and clusters', type: 'surveydesign' },
      { label: 'Events that happen more than once', type: 'recurrent' },
      { label: 'Several states (well, ill, recovered)', type: 'multistate' },
      { label: 'Compare two ROC curves (paired)', type: 'rocCompare' },
      { label: 'Competing risks (cumulative incidence)', type: 'cmprisk' },
      { label: 'Fine-Gray competing risks regression', type: 'finegray' },
      { label: "Cohen's kappa", type: 'kappa' },
      { label: "Fleiss' kappa", type: 'fleiss' },
      { label: 'Intraclass correlation (ICC)', type: 'icc' },
      { label: "Cronbach's alpha", type: 'cronbach' },
      { label: 'Questionnaire: how the questions behave', type: 'survey' },
      { label: 'A test, question by question (item response theory)', type: 'irt' },
      { label: 'Kaplan-Meier survival', type: 'mvSurvival' },
      { label: 'Cox proportional hazards regression', type: 'cox' },
      { label: 'Principal Component Analysis (PCA)', type: 'pca' },
      { label: 'Factor analysis', type: 'factor' },
      { label: 'Discriminant analysis (LDA)', type: 'lda' },
      { label: 'Hierarchical clustering', type: 'hclust' },
      { label: 'K-means clustering', type: 'kmeans' },
    ],
  },
  { label: 'Clustering analyses', items: [{ label: 'Hierarchical clustering', type: 'hclust' }, { label: 'K-means clustering', type: 'kmeans' }] },
  {
    label: 'Nested data',
    kind: 'nested',
    items: [
      { label: 'Nested t test', type: 'nestedt' },
      { label: 'Nested one-way ANOVA', type: 'nested1' },
      { label: 'Descriptive statistics', type: 'descriptive' },
      { label: 'Test for normality', type: 'normality' },
      { label: 'Compare with a hypothetical value', type: 'onesample' },
      { label: 'Find outliers', type: 'outliers' },
    ],
  },
  { label: 'Curves from equations', items: [{ label: 'Plot a function', type: 'function' }] },
  {
    label: 'Readings in order',
    items: [
      { label: 'Memory in a series (autocorrelation)', type: 'acf' },
      { label: 'Trend and season in a series', type: 'decompose' },
      { label: 'Where a series changed', type: 'changepoint' },
      { label: 'Where a series is heading (forecast)', type: 'forecast' },
      { label: 'One series, before and after a change', type: 'its' },
    ],
  },
  { label: 'Study planning', items: [{ label: 'Interim looks: when a study may stop', type: 'interim' }, { label: 'Sample size from a pilot', type: 'pilotn' }, { label: 'Dose escalation: 3 + 3 against CRM', type: 'escalation' }] },
  { label: 'Simulate data', items: [{ label: 'Simulate XY data', type: 'simXY' }, { label: 'Simulate column data', type: 'simColumn' }, { label: 'Simulate 2x2 contingency table', type: 'sim2x2' }, { label: 'Monte Carlo analysis', type: 'montecarlo' }] },
  {
    label: 'Lab assays',
    items: [
      { label: 'Standard curve assay (ELISA)', type: 'elisa' },
      { label: 'Western blot band ratios', type: 'blot' },
      { label: 'Protein assay (Bradford or BCA)', type: 'protein' },
      { label: 'Cell viability and IC50', type: 'viability' },
      { label: 'Enzyme kinetics (Michaelis-Menten, inhibition)', type: 'kinetics' },
      { label: 'Time course (change from baseline, AUC, peak)', type: 'timecourse' },
      { label: 'Particle counts per image (ImageJ)', type: 'particles' },
      { label: 'Drug combination synergy', type: 'combo' },
      { label: 'Pharmacokinetics (no model)', type: 'pk' },
      { label: 'Detection and quantification limits', type: 'lod' },
      { label: 'Quality control chart (Levey-Jennings)', type: 'qc' },
      { label: 'Release profile similarity (f2)', type: 'f2' },
      { label: 'Colony formation (clonogenic assay)', type: 'clonogenic' },
      { label: 'Wound healing (scratch assay)', type: 'scratch' },
      { label: 'qPCR relative expression (ΔΔCt)', type: 'qpcr' },
    ],
  },
];

const RECENT_KEY = 'gs.recentAnalyses';

export function recentAnalyses(): AnalyzeItem[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as AnalyzeItem[];
    return list.filter((i) => i && i.type && ANALYSES.some((a) => a.type === i.type)).slice(0, 8);
  } catch {
    return [];
  }
}

export function noteAnalysisUsed(item: AnalyzeItem) {
  const list = [item, ...recentAnalyses().filter((i) => i.label !== item.label)].slice(0, 8);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* storage full or blocked */
  }
}
