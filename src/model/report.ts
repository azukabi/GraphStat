// 0.18: a methods paragraph for each analysis, and an analysis checklist that warns when the
// data do not suit the test's assumptions. Both are built from the analysis settings and the data.
import type { Analysis, DataSet, DataTable } from './types';
import { analysisDef } from './analyses';
import { columnValues, isExcluded } from './table';

const pct = (v: unknown, d = 0.95) => `${Math.round(100 * (typeof v === 'number' ? v : d))}%`;
const tails = (v: unknown) => (Number(v ?? 2) === 1 ? 'one-tailed' : 'two-tailed');
const alpha = (p: Record<string, unknown>) => Number(p.alpha ?? 0.05) || 0.05;

const POSTTESTS: Record<string, string> = {
  tukey: "Tukey's multiple comparisons test",
  dunnett: "Dunnett's multiple comparisons test",
  sidak: "Šídák's multiple comparisons test",
  holm: 'the Holm-Šídák method',
  holmSidak: 'the Holm-Šídák method',
  bonferroni: 'the Bonferroni correction',
  fisher: "Fisher's LSD test (no correction for multiple comparisons)",
  gamesHowell: 'the Games-Howell test',
  dunn: "Dunn's multiple comparisons test",
  tamhane: "Tamhane's T2 test",
  dunnettT3: "Dunnett's T3 test",
  bky: 'the two-stage step-up method of Benjamini, Krieger and Yekutieli (false discovery rate)',
  bh: 'the Benjamini-Hochberg false discovery rate method',
};

const TTEST: Record<string, string> = {
  unpaired: "an unpaired two-sample t test",
  welch: "an unpaired t test with Welch's correction (not assuming equal SDs)",
  mannWhitney: 'a Mann-Whitney test',
  ks: 'a Kolmogorov-Smirnov test',
  paired: 'a paired t test',
  ratioPaired: 'a ratio paired t test (on the logarithms of the values)',
  wilcoxon: 'a Wilcoxon matched-pairs signed rank test',
};
const ANOVA1: Record<string, string> = {
  ordinary: 'an ordinary one-way ANOVA',
  welch: 'a Welch ANOVA',
  brownForsythe: 'a Brown-Forsythe ANOVA',
  rm: 'a repeated measures one-way ANOVA',
  mixed: 'a mixed-effects model (REML)',
  kruskal: 'a Kruskal-Wallis test',
  friedman: 'a Friedman test',
};

/** One paragraph, ready to paste into a paper's methods section. */
export function methodsParagraph(a: Analysis, table: DataTable | undefined, version: string): string {
  const p = a.params;
  const sets = table ? a.dataSetIds.map((id) => table.dataSets.find((d) => d.id === id)?.title).filter(Boolean) : [];
  const what = sets.length ? ` of ${sets.length === 1 ? sets[0] : `${sets.slice(0, -1).join(', ')} and ${sets[sets.length - 1]}`}` : '';
  const post = (key: unknown) => (key && key !== 'none' ? POSTTESTS[String(key)] ?? String(key) : '');
  const s: string[] = [];
  switch (a.type) {
    case 'ttest':
    case 'ttest.unpaired':
      s.push(`Groups were compared with ${TTEST[String(p.test ?? 'welch')] ?? 'a t test'} (${tails(p.tails)}), with ${pct(p.ciLevel)} confidence intervals for the difference.`);
      break;
    case 'anova1': {
      s.push(`Groups were compared with ${ANOVA1[String(p.test ?? 'ordinary')] ?? 'a one-way ANOVA'}.`);
      if ((p.test === 'rm' || p.test === 'mixed') && !p.sphericity) s.push(`Sphericity was not assumed; the ${p.correction === 'hf' ? 'Huynh-Feldt' : 'Geisser-Greenhouse'} correction was applied.`);
      const pt = post(p.posttest);
      if (pt) s.push(`${p.compare === 'control' ? 'Each group was compared with the control group' : 'Every pair of groups was compared'} using ${pt}.`);
      break;
    }
    case 'anova2': {
      const rm = p.matching === 'stacked' || p.matching === 'rows';
      s.push(`Data were analyzed with ${rm ? (p.fit === 'mixed' ? 'a two-way mixed-effects model (REML)' : 'a two-way repeated measures ANOVA') : 'an ordinary two-way ANOVA (type III sums of squares)'}${p.interaction === false ? ' without an interaction term' : ', including the interaction'}.`);
      const pt = post(p.posttest);
      if (pt) s.push(`Multiple comparisons used ${pt}.`);
      break;
    }
    case 'art':
      s.push('Because the residuals were not assumed to be Gaussian, the two factors and their interaction were tested with an aligned rank transform (ART) ANOVA (Wobbrock et al., 2011): for each effect the responses were aligned, ranked, and analyzed with a full factorial ANOVA.');
      break;
    case 'meta':
      s.push(`Study estimates were pooled with a ${p.model === 'fixed' ? 'fixed-effect (inverse variance)' : `random-effects model, with the between-study variance estimated by ${p.tau2 === 'dl' ? 'the DerSimonian-Laird method' : p.tau2 === 'pm' ? 'the Paule-Mandel method' : 'restricted maximum likelihood'}`}${p.measure === 'ratio' ? ', on the log scale' : ''}. Heterogeneity was summarized with Cochran's Q and I², and small-study effects with Egger's regression test.`);
      break;
    case 'metareg':
      s.push(`Differences between the study estimates were examined with a mixed-effects meta-regression: the estimates${p.measure === 'ratio' ? ', on the log scale,' : ''} were fitted on the study features by weighted least squares with weights 1 / (within-study variance + tau²), the residual between-study variance being estimated by ${p.tau2 === 'dl' ? 'the DerSimonian-Laird method' : p.tau2 === 'pm' ? 'the Paule-Mandel method' : 'restricted maximum likelihood'}. ${p.knapp === false ? 'Tests and intervals used the normal approximation.' : 'Tests and confidence intervals used the Knapp-Hartung adjustment.'} The share of the between-study variance explained is reported as R², and the subgroups were compared with a Q test between groups.`);
      break;
    case 'multinom':
      s.push(`An outcome with more than two unordered categories was modelled by multinomial logistic regression (maximum likelihood), with ${typeof p.reference === 'string' ? `"${p.reference}"` : 'the first category'} as the reference category. Odds ratios with ${Math.round(100 * Number(p.ciLevel ?? 0.95))}% confidence intervals are reported for each remaining category, and each predictor was also tested across all categories at once with a Wald test.`);
      break;
    case 'clogit':
      s.push(`Matched sets were analysed by conditional logistic regression, which conditions on the number of cases in each set so that the matching factors drop out of the likelihood. Odds ratios are reported with ${Math.round(100 * Number(p.ciLevel ?? 0.95))}% confidence intervals from the observed information, and the model was tested against the null by a likelihood ratio test. Sets containing only cases or only controls contribute nothing to the conditional likelihood and were excluded.`);
      break;
    case 'hiercurve':
      s.push('Dose-response curves were fitted for each subject with a four-parameter logistic model on log10 dose, and the subjects were then treated as one population: the population mean and the between-subject variance of each parameter were estimated by an EM algorithm (the global two-stage method), and each subject received its empirical Bayes (shrunken) estimate, so that subjects measured with less precision are drawn towards the population curve. Group comparisons used one EC50 per subject.');
      break;
    case 'refint':
      s.push(`A reference interval covering the central ${Math.round(100 * Number(p.coverage ?? 0.95))}% of the reference sample was estimated following standard laboratory guidance: a rank-based (nonparametric) interval where at least 120 results were available, a parametric interval (after a logarithmic transformation where that improved normality) for smaller samples, and the robust biweight method for samples below 40. ${Math.round(100 * Number(p.ciLevel ?? 0.9))}% confidence intervals are given for each limit, and partitioning into subgroups was judged by the criterion of Harris and Boyd.`);
      break;
    case 'did':
      s.push(`The effect of the change was estimated by difference in differences: the outcome was regressed on an indicator for the treated group, an indicator for the period after the change and their interaction, the interaction being the estimate of interest. Standard errors were clustered by unit where more than two units were present. Pre-change trends were compared between the groups as a check on the parallel-trends assumption.`);
      break;
    case 'its':
      s.push(`The series was analysed as an interrupted time series by segmented regression, with terms for time, a level change at the interruption and a change in slope after it. Standard errors were computed by the Newey-West method to allow for autocorrelation, and the counterfactual was obtained by extrapolating the pre-change segment.`);
      break;
    case 'dca':
      s.push(`The clinical usefulness of the predicted risks was assessed by decision curve analysis. Net benefit was computed across threshold probabilities from ${Number(p.lowThreshold ?? 0.01)} to ${Number(p.highThreshold ?? 0.5)} and compared with the strategies of treating all and treating none; the reduction in unnecessary interventions per 100 patients is reported at the stated threshold, with a bootstrap interval for the gain over treating all.`);
      break;
    case 'pathmodel':
      s.push(`A recursive path model was estimated by ordinary least squares, one equation per endogenous variable, with the mediators ordered as specified. Direct, specific indirect, total indirect and total effects were obtained as products and sums of the path coefficients, and ${Math.round(100 * Number(p.ciLevel ?? 0.95))}% percentile confidence intervals were obtained from ${Number(p.nboot ?? 2000)} nonparametric bootstrap resamples of complete cases.`);
      break;
    case 'diversity':
      s.push(`Alpha diversity was summarised per sample as observed richness, the Chao1 estimator, the Shannon and Simpson indices and Pielou's evenness, with analytical rarefaction curves to assess sampling depth. Between-sample dissimilarity used the ${String(p.distance ?? 'bray') === 'jaccard' ? 'Jaccard' : 'Bray-Curtis'} index, visualised by principal coordinates analysis, and differences between groups were tested by PERMANOVA with ${Number(p.reps ?? 999)} permutations, alongside a permutation test of multivariate dispersion.`);
      break;
    case 'mixture':
      s.push(`A finite Gaussian mixture was fitted by expectation-maximisation from ${Number(p.starts ?? 10)} random starts, with the number of components chosen by the Bayesian information criterion. Posterior probabilities of component membership are reported for every row, together with the normalised entropy as a measure of separation.`);
      break;
    case 'latentclass':
      s.push(`A latent class model was fitted by expectation-maximisation from ${Number(p.starts ?? 12)} random starts, with the number of classes chosen by the Bayesian information criterion. Item-response probabilities are reported for each class, with posterior class membership and the normalised entropy.`);
      break;
    case 'pls':
      s.push(`Partial least squares regression (PLS1, NIPALS) was fitted after centring and scaling each predictor. The number of components was chosen by ${Number(p.folds ?? 10) === 0 ? 'leave-one-out' : `${Number(p.folds ?? 10)}-fold`} cross-validation${p.oneSe === false ? '' : ', taking the simplest model within one standard error of the minimum'}, and performance is reported as the cross-validated R² (Q²). Variable importance in projection (VIP) scores are given for every predictor.`);
      break;
    case 'capability':
      s.push(`A ${Math.round(100 * Number(p.coverage ?? 0.99))}% / ${Math.round(100 * Number(p.confidence ?? 0.95))}% tolerance interval was computed using Howe's normal-theory factor, alongside a distribution-free interval from the order statistics where the sample size allowed. Process capability indices (Cp, Cpk, Pp, Ppk${p.target ? ', Cpm' : ''}) were computed against the stated specification limits, with the short-term standard deviation estimated from subgroup ranges and the long-term standard deviation from all observations.`);
      break;
    case 'trend':
      s.push(`A monotone dose-response was assumed. Trend across doses was tested by the Jonckheere-Terpstra test with a tie correction, group means were order-restricted by the pool-adjacent-violators algorithm, and the lowest effective dose was identified by a step-down Williams procedure from the highest dose, with P values obtained from ${Number(p.reps ?? 1999)} permutations of the observations across doses at a level of ${Number(p.alpha ?? 0.05)}.`);
      break;
    case 'escalation':
      s.push(`Operating characteristics of the 3 + 3 design and of a one-parameter continual reassessment method (power model, normal prior on the model parameter, no dose skipping, target toxicity ${Number(p.target ?? 0.25)}) were obtained from ${Number(p.sims ?? 1000)} simulated trials under the stated true toxicity probabilities, with cohorts of ${Number(p.cohort ?? 3)} and at most ${Number(p.mostPatients ?? 30)} patients for the CRM.`);
      break;
    case 'predictcalc': {
      const fam = String(p.family ?? 'linear');
      const how = fam === 'logistic' ? 'logistic regression' : fam === 'poisson' ? 'Poisson regression with a log link' : 'ordinary least squares';
      s.push(`Predictions were read off a model fitted by ${how} to the chosen columns, with ${Number(p.conf ?? 95)}% intervals. Categorical columns entered as indicator variables against their first level, and any value left blank was held at its average in the data.`);
      break;
    }
    case 'composition':
      s.push(`The data were treated as compositions: rows were closed to a constant sum, zeros replaced multiplicatively at ${Number(p.zeroFraction ?? 0.65)} of the smallest observed part, and the analysis carried out on centred log-ratios. Groups were compared by PERMANOVA on Aitchison distances with ${Number(p.reps ?? 999)} permutations, and individual parts by tests on their centred log-ratios with Benjamini-Hochberg q values.`);
      break;
    case 'dta':
      s.push('Sensitivity and specificity were pooled with a bivariate random-effects model on the logit scale, with within-study variances from the reported counts (half added to every cell of a study with an empty one) and the between-study covariance estimated by maximum likelihood. The summary ROC curve was derived from the fitted model over the range of specificities the studies covered.');
      break;
    case 'crt':
      s.push(`Clustering was quantified by the intraclass correlation from a one-way analysis of variance, with a design effect allowing for the mean and the coefficient of variation of the cluster sizes. The arms were compared at the cluster level (Welch's t test on cluster means), with a random-intercept mixed model, and by permuting the arm labels between clusters (${Number(p.reps ?? 1999)} permutations).`);
      break;
    case 'iv':
      s.push('The effect was estimated by two-stage least squares, with the instruments entered in the first stage alongside any covariates. Instrument strength was judged by the first-stage F for the excluded instruments, endogeneity by the Wu-Hausman test, and, where the model was over-identified, instrument validity by the Sargan test.');
      break;
    case 'rdd':
      s.push(`The effect at the cutoff was estimated by local linear regression on each side with a triangular kernel and a bandwidth of ${Number(p.bandwidth) > 0 ? Number(p.bandwidth) : 'that chosen automatically'}. Robustness was examined across bandwidths, at placebo cutoffs away from the threshold using only same-side observations, and by testing for bunching on one side of the cutoff.`);
      break;
    case 'flexsurv':
      s.push('Survival was modelled with restricted cubic splines for the log cumulative hazard (a Royston-Parmar flexible parametric model), with the number of interior knots chosen by AIC and knots placed at quantiles of the log event times. Hazard ratios were estimated on the proportional-hazards scale.');
      break;
    case 'frailty':
      s.push('Clustering was handled with a shared gamma frailty on a Weibull baseline hazard, the frailty integrated out in closed form. The frailty variance was tested against zero by a likelihood ratio test with a half chi-square on one degree of freedom, as the null lies on the boundary of the parameter space.');
      break;
    case 'sem':
      s.push('A structural equation model with latent factors was fitted by maximum likelihood to the covariance matrix, with each factor\u2019s variance fixed at 1 so that loadings are standardised and each item loading on one factor. Fit was judged by the model chi-square, CFI, TLI, RMSEA and SRMR, and local misfit by the standardised residual correlations.');
      break;
    case 'plateeffect':
      s.push(`Plate position effects were examined by comparing perimeter wells with interior wells (Welch's t test), by ring from the perimeter inwards, and by regressing the reading on row and column index. Spatial autocorrelation was quantified by Moran's I with rook adjacency and ${Number(p.reps ?? 999)} permutations, and treatment means were additionally estimated with row and column in the model.`);
      break;
    case 'surveydesign':
      s.push(`Estimates allowed for the survey design: ${p.statistic === 'total' ? 'population totals were estimated by the Horvitz-Thompson estimator' : p.statistic === 'proportion' ? 'shares were estimated by the Hajek (weighted) estimator' : 'means were estimated by the Hajek (weighted) estimator'}, with standard errors obtained by Taylor linearisation between primary sampling units within strata${''}. Degrees of freedom were taken as the number of clusters minus the number of strata, and groups were compared as subpopulations of the same design with a design-based Wald test. The design effect and effective sample size are reported alongside.`);
      break;
    case 'recurrent':
      s.push('Repeated events were summarized with the mean cumulative function (the Nelson-Aalen estimator for counts), with standard errors by the Lawless-Nadeau robust estimator. Rates were compared with an Andersen-Gill proportional rates model fitted to the counting process, with robust standard errors grouped by participant.');
      break;
    case 'multistate':
      s.push('Movement between states was described with the Aalen-Johansen estimator: transition hazards were estimated at each observed move from the number at risk in the state it left, and state occupancy probabilities were obtained as the product integral of those hazards. Time spent in each state is the area under its occupancy curve.');
      break;
    case 'glm':
      s.push(`A generalized linear model with a ${String(p.family ?? 'gaussian') === 'gaussian' ? 'Gaussian' : String(p.family) === 'negbin' ? 'negative binomial' : String(p.family) === 'invgauss' ? 'inverse Gaussian' : String(p.family)} distribution and ${String(p.link ?? 'its canonical')} link was fitted by maximum likelihood (iteratively reweighted least squares).`);
      break;
    case 'lmm':
      s.push(`A linear mixed-effects model with random intercepts${p.slope && p.slope !== 'none' ? ` and random slopes for ${String(p.slope)}` : ''} for each subject was fitted by ${p.method === 'ml' ? 'maximum likelihood' : 'restricted maximum likelihood (REML)'}.${p.slope && p.slope !== 'none' ? ' The random slope was tested with a likelihood ratio test against a 50:50 mixture of chi-square distributions with 1 and 2 degrees of freedom.' : ''}`);
      break;
    case 'gee':
      s.push(`Generalized estimating equations (Liang and Zeger, 1986) with a ${String(p.family ?? 'gaussian') === 'gaussian' ? 'Gaussian' : String(p.family)} distribution and ${String(p.corr ?? 'exchangeable') === 'ar1' ? 'first-order autoregressive' : String(p.corr ?? 'exchangeable')} working correlation were used, with robust (sandwich) standard errors.`);
      break;
    case 'finegray':
      s.push(`Subdistribution hazard ratios were estimated by Fine-Gray regression (Fine and Gray, 1999), with inverse probability of censoring weights from the Kaplan-Meier estimate of censoring and ${p.se === 'model' ? 'model-based' : 'robust (sandwich)'} standard errors.`);
      break;
    case 'quantreg':
      s.push(`Quantile regression (Koenker and Bassett, 1978) was fitted at quantile${((p.quantiles as number[] | undefined) ?? [0.5]).length > 1 ? 's' : ''} ${((p.quantiles as number[] | undefined) ?? [0.5]).join(', ')}, with standard errors from a kernel estimate of the sparsity.`);
      break;
    case 'passingBablok':
      s.push('The two methods were compared by Passing-Bablok regression (Passing and Bablok, 1983), with confidence intervals for the slope and intercept from the ranks of the pairwise slopes and linearity checked with the cusum test.');
      break;
    case 'manova':
      s.push("Groups were compared on several outcomes at once by one-way MANOVA, reporting Pillai's trace, Wilks' lambda, the Hotelling-Lawley trace and Roy's largest root, followed by one-way ANOVA of each outcome.");
      break;
    case 'ordinal':
      s.push(`An ordinal ${String(p.link ?? 'logit') === 'probit' ? 'probit' : 'logistic (proportional odds)'} regression was fitted by maximum likelihood.`);
      break;
    case 'zeroinfl':
      s.push(`A zero-inflated ${String(p.dist ?? 'poisson') === 'negbin' ? 'negative binomial' : 'Poisson'} regression (Lambert, 1992) was fitted by maximum likelihood, with a logistic model for the excess zeros, and compared with the model without zero inflation by AIC.`);
      break;
    case 'mediation':
      s.push(`Mediation was assessed with the product-of-coefficients method; the indirect effect was given a percentile bootstrap confidence interval from ${Number(p.nboot ?? 5000)} resamples (Preacher and Hayes, 2008), and the Sobel test is also reported.`);
      break;
    case 'cochranq':
      s.push("Proportions of yes/no answers in matched columns were compared with Cochran's Q test, followed by pairwise exact McNemar tests with Holm's correction.");
      break;
    case 'mh':
      s.push(`The association was tested within strata by the Cochran-Mantel-Haenszel test${p.correction === false ? '' : ' with continuity correction'}; the Mantel-Haenszel pooled odds ratio is given with the Robins-Breslow-Greenland confidence interval, and homogeneity of odds ratios was tested by the Breslow-Day test with Tarone's correction.`);
      break;
    case 'glmm':
      s.push(`A mixed-effects ${p.family === 'poisson' ? 'Poisson' : 'logistic'} regression with a random intercept for each subject was fitted by maximum likelihood using adaptive Gauss-Hermite quadrature (15 points); the random intercepts were tested by a likelihood ratio test against the fixed-effects model.`);
      break;
    case 'partialcorr':
      s.push(`${p.method === 'spearman' ? 'Spearman' : 'Pearson'} partial correlation was computed from the residuals of both variables on the control variables, with a t test and a Fisher z confidence interval.`);
      break;
    case 'bioeq':
      s.push(`Bioequivalence was assessed on log-transformed data. ${p.design === 'parallel' ? 'The two groups were compared by a t test on the log scale.' : 'A linear model with subject, period and formulation as fixed effects was fitted to the log-transformed measurements.'} The ratio of geometric means (test over reference) is given with its ${typeof p.alpha === 'number' ? (100 - 2 * p.alpha * 100).toFixed(0) : '90'}% confidence interval, judged against acceptance limits of ${typeof p.lower === 'number' ? p.lower : 80}% to ${typeof p.upper === 'number' ? p.upper : 125}%. The within-subject coefficient of variation was derived from the residual mean square, and the sample size for a future study was computed from it.`);
      break;
    case 'survey':
      s.push("Internal consistency of the item set was summarised by Cronbach's alpha and by McDonald's omega from a single-factor model fitted to the covariance matrix. For each item the corrected item-rest correlation, the alpha of the remaining items, the factor loading and the difference in mean score between the top and bottom 27% of respondents are reported, together with the percentage giving each response.");
      break;
    case 'pspline':
      s.push(`Responses were described by a penalised cubic B-spline (${typeof p.knots === 'number' ? p.knots : 10} interior knots at quantiles of X, second-difference penalty)${p.logX ? ' fitted against log10 of the dose' : ''}. The smoothing parameter was chosen by generalised cross-validation${typeof p.smooth === 'number' ? ' unless set by hand' : ''}, and the effective degrees of freedom are reported with the fit. The ${pct(p.ciLevel)} band comes from the covariance of the penalised fit. Curvature was tested against a straight line by an F test on the residual sums of squares. The fit is descriptive: no parameter from it is intended to be compared across experiments.`);
      break;
    case 'weighted':
      s.push(p.weights === 'frequency'
        ? `Observations were weighted by frequency: each row was treated as that many identical observations, so the effective sample size is the sum of the weights, and standard errors were computed accordingly. Weighted means are reported with ${pct(p.ciLevel)} confidence intervals alongside their unweighted counterparts, groups were compared by a Welch-type t test on the weighted means, and any line was fitted by weighted least squares.`
        : `Observations were weighted by their sampling weights. Means are Hájek (ratio) estimators and their standard errors were obtained by linearisation, so they reflect the number of units actually sampled rather than the population they represent; ${pct(p.ciLevel)} confidence intervals follow. Groups were compared by a Welch-type t test on the weighted means, any line was fitted by weighted least squares with a sandwich (robust) covariance, and the effective sample size is reported beside the nominal one.`);
      break;
    case 'irt':
      s.push(`Responses were scored as correct or incorrect and fitted by ${p.model === 'twopl' ? 'a two-parameter logistic item response model' : 'the Rasch model'} using marginal maximum likelihood with a 41-point Gauss-Hermite grid over a standard normal ability distribution. Item difficulties${p.model === 'twopl' ? ' and discriminations' : ''} are reported with standard errors from the expected information, together with infit and outfit mean squares. Person abilities are expected a posteriori estimates with their posterior standard deviations. The Rasch and two-parameter models were compared by likelihood ratio. Items answered the same way by everyone were excluded.`);
      break;
    case 'netmeta':
      s.push(`A network meta-analysis was carried out on the contrast-level data: every treatment was expressed against ${typeof p.reference === 'string' && p.reference ? p.reference : 'the reference treatment'} by generalised least squares${p.model === 'fixed' ? ' under a fixed-effect model' : ', with one common between-study variance estimated by the method of moments'}, and all pairwise contrasts were derived from the fitted parameters with ${pct(p.ciLevel)} confidence intervals. Treatments were ranked by P-score. Agreement between direct and indirect evidence was examined pair by pair, the indirect estimate being obtained from the network refitted without that pair's own studies, and for the network as a whole by splitting Q into within-design and between-design parts. Comparisons from multi-arm studies were treated as independent.`);
      break;
    case 'rates':
      s.push(`Incidence rates were calculated as cases divided by person-time and are reported per ${typeof p.per === 'number' ? p.per : 1000} with exact (Garwood) ${pct(p.ciLevel)} confidence intervals. Rate ratios were compared with an exact conditional binomial test. Where strata were given, directly standardised rates and standardised morbidity ratios were computed against the stated standard population. Stretches of consecutive periods were scanned against the overall rate with Poisson tail probabilities, adjusted for the number of windows examined.`);
      break;
    case 'circular':
      s.push(`Directional data were analysed on the circle. The mean direction and mean resultant length were computed from the unit vectors, with a ${pct(p.ciLevel)} confidence interval for the mean direction (Fisher) and the concentration estimated as the von Mises kappa. Departure from a uniform distribution was tested with the Rayleigh test${p.expected ? ', and against the expected direction with the V test' : ''}; groups were compared with the Watson-Williams test.`);
      break;
    case 'growth':
      s.push(`Growth curves were fitted by non-linear least squares${p.model === 'auto' ? ', choosing between logistic, Gompertz and Richards forms by AICc' : ''}, giving the lag, the maximum growth rate, the doubling time derived from it and the asymptote, each with a ${pct(p.ciLevel)} confidence interval. Cultures were compared by refitting with one parameter shared and testing the change in residual sum of squares with an F test.`);
      break;
    case 'diagnostic':
      s.push(`Test performance was summarised as sensitivity and specificity with exact (Clopper-Pearson) ${pct(p.ciLevel)} confidence intervals, together with positive and negative likelihood ratios, the diagnostic odds ratio, and predictive values at the prevalence of the sample and at a stated prevalence. Two tests measured on the same patients were compared with an exact McNemar test, separately among those with and without the condition.`);
      break;
    case 'penalized': {
      const a = typeof p.alpha === 'number' ? p.alpha : 1;
      const kind = a >= 0.999 ? 'Lasso (L1)' : a <= 0.001 ? 'Ridge (L2)' : `Elastic net (alpha = ${a})`;
      s.push(`${kind} penalised regression was fitted by coordinate descent on standardised predictors over a path of penalty strengths. The strength was chosen by ${typeof p.folds === 'number' ? p.folds : 10}-fold cross-validation, taking ${p.choose === 'min' ? 'the smallest cross-validated error' : 'the simplest fit whose error lay within one standard error of the smallest'}. Coefficients are reported on the scale of the original columns and are shrunk towards zero by the penalty.`);
      break;
    }
    case 'modelcheck':
      s.push(`Predictive performance was estimated by ${typeof p.folds === 'number' ? p.folds : 5}-fold cross-validation${typeof p.repeats === 'number' && p.repeats > 1 ? `, repeated ${p.repeats} times` : ''}: the model was refitted on each training split and used to predict the held-out rows. For a binary outcome, discrimination is reported as the area under the ROC curve with a confusion matrix at a cut-off of ${typeof p.cutoff === 'number' ? p.cutoff : 0.5}, and calibration by grouping the predicted probabilities and comparing them with the observed frequencies; for a measured outcome, held-out R squared, RMSE and MAE are reported.`);
      break;
    case 'acf':
      s.push('The autocorrelation and partial autocorrelation functions were computed on the series in order, with approximate ±1.96/√n limits, and serial dependence was tested by the Ljung-Box portmanteau statistic.');
      break;
    case 'decompose':
      s.push(`The series was decomposed into trend, seasonal and remainder components by a centred moving average of length ${typeof p.period === 'number' ? p.period : 12}${p.kind === 'multiplicative' ? ' on the log scale (multiplicative decomposition)' : ' (additive decomposition)'}, with seasonal indices taken as the mean detrended value at each position and centred to sum to zero. Trend and seasonal strength are reported as 1 minus the variance ratio of the remainder.`);
      break;
    case 'changepoint':
      s.push(`Changes in level were located by binary segmentation on the residual sum of squares, each candidate split tested by an F test with a Bonferroni-style correction for the number of positions searched at a level of ${typeof p.alpha === 'number' ? p.alpha : 0.05}, with segments of at least ${typeof p.minSegment === 'number' ? p.minSegment : 3} readings.`);
      break;
    case 'forecast':
      s.push(`The series was forecast by exponential smoothing with a level and a trend${p.seasonal ? ' and an additive season' : ''}, with the smoothing parameters chosen by minimising the one-step-ahead sum of squared errors. Prediction intervals were formed from the residual standard deviation, widening with the square root of the horizon, at a ${typeof p.level === 'number' ? (p.level * 100).toFixed(0) : '95'}% level.`);
      break;
    case 'validation':
      s.push(`Method performance was assessed by least-squares regression of the measured values on the nominal amounts, with ${typeof p.confidence === 'number' ? (p.confidence * 100).toFixed(0) : '95'}% confidence intervals for slope and intercept and a lack-of-fit test against pure error from the replicates. Recovery was computed at each level. Repeatability and intermediate precision were obtained from a one-way random-effects analysis of variance with run as the random factor, and combined with the bias into a standard uncertainty, expanded with a coverage factor of 2.`);
      break;
    case 'gagerr':
      s.push(`Measurement system capability was assessed by a two-factor analysis of variance with parts and operators crossed and replicate measurements, with the interaction pooled into error when its P value exceeded ${typeof p.interactionAlpha === 'number' ? p.interactionAlpha : 0.25}. Variance components for repeatability, reproducibility and part-to-part variation are reported as percentages of total variance and of total study variation, together with the number of distinct categories.`);
      break;
    case 'shelflife':
      s.push(`Stability data were analysed by linear regression of the measurement on time. Batches were tested for poolability by comparing slopes and then intercepts at the ${typeof p.poolAlpha === 'number' ? p.poolAlpha : 0.25} level, and pooled only where neither differed. The shelf life was taken as the time at which the one-sided ${typeof p.confidence === 'number' ? (p.confidence * 100).toFixed(0) : '95'}% confidence bound of the fitted line reaches the specification limit of ${p.limit}${p.upperLimit ? ' from below' : ''}; where the batches could not be pooled, the shortest batch was taken.`);
      break;
    case 'interim':
      s.push(`Group sequential boundaries were computed by the Lan-DeMets alpha spending approach with ${p.spending === 'pocock' ? 'a Pocock-like' : p.spending === 'linear' ? 'a linear' : p.spending === 'power3' ? 'a late (t cubed)' : "an O'Brien-Fleming-like"} spending function and an overall two-sided false-positive rate of ${typeof p.alpha === 'number' ? p.alpha : 0.05}; the boundary at each look was found by numerical integration of the joint distribution of the sequential statistics.`);
      break;
    case 'pilotn':
      s.push(`The sample size for the full study was computed from the pilot by the noncentral t distribution, for ${typeof p.power === 'number' ? (p.power * 100).toFixed(0) : '80'}% power at a two-sided alpha of ${typeof p.alpha === 'number' ? p.alpha : 0.05}. Because a pilot estimates the standard deviation imprecisely, the calculation was repeated on the upper confidence limit of the pilot's standard deviation and on four fifths of the pilot's effect.`);
      break;
    case 'ni':
      s.push(`${p.goal === 'equivalence' ? 'Equivalence' : 'Non-inferiority'} of the two proportions was judged by the score (Farrington-Manning) confidence interval for the ${p.measure === 'ratio' ? 'ratio' : 'difference'}, against a margin of ${p.margin} set in advance.`);
      break;
    case 'nicurve':
      s.push(`Both curves were fitted separately and ${typeof p.parameter === 'string' ? p.parameter : 'the chosen parameter'} was compared between them; ${p.goal === 'noninferiority' ? 'non-inferiority' : 'equivalence'} was judged by whether the confidence interval of the difference lay inside a margin of ${p.margin} set in advance.`);
      break;
    case 'tvcox':
      s.push('A Cox proportional hazards model was fitted to follow-up written as periods (start, stop, event), so that a covariate changing during follow-up contributes only from the time of the change. The partial likelihood was maximised by Newton-Raphson with Breslow\'s handling of tied event times, and hazard ratios are reported with Wald confidence intervals.');
      break;
    case 'landmark':
      s.push(`Survival was measured from a landmark at ${typeof p.landmark === 'number' ? p.landmark : 'the median event time'}. Subjects whose event or censoring came before the landmark were excluded, groups were defined by the status as it stood at the landmark, and the two groups were compared from that point by the Kaplan-Meier method with the logrank test.`);
      break;
    case 'tdroc':
      s.push('The ability of the marker to identify the subjects who had the event by each time was summarised by a time-dependent ROC curve of the cumulative/dynamic kind. Censoring before the time in question was allowed for by weighting each subject by the inverse of the Kaplan-Meier estimate of remaining under follow-up, and the area under each curve was obtained by the trapezoidal rule.');
      break;
    case 'propensity':
      s.push(
        `The chance of being in the treated group was modelled by logistic regression on the background variables. Rows were then ${p.method === 'weight' ? `weighted by the propensity score (${p.estimand === 'ate' ? 'inverse probability of treatment, averaged over everyone' : p.estimand === 'overlap' ? 'overlap weights' : 'weights towards the treated group'})` : `matched one to one on the logit of the score by nearest neighbour, within a caliper of ${typeof p.caliper === 'number' ? p.caliper : 0.2} standard deviations${p.replace ? ', controls reusable' : ' and without replacement'}`}. Balance was judged by the standardised difference of each variable before and after, taking 0.1 as the limit, and the outcome was compared in the balanced sample with a robust standard error.`,
      );
      break;
    case 'mmrm':
      s.push(`Readings were analysed with a mixed model for repeated measures: a mean for every group and visit, with the readings of each subject correlated through ${p.covariance === 'cs' ? 'a compound symmetry' : p.covariance === 'ar1' ? 'a first-order autoregressive' : 'an unstructured'} covariance matrix fitted by restricted maximum likelihood. Subjects with missing visits contributed the visits they had and no value was imputed; groups were compared at each visit with t tests on the model means.`);
      break;
    case 'bmd':
      s.push(`The benchmark dose was taken from ${p.kind === 'quantal' ? 'a log-logistic model with a background rate fitted by maximum likelihood, with the lower confidence limit from the profile likelihood' : 'an exponential dose-response model fitted by least squares, with confidence limits by the delta method'}, at a benchmark response of ${typeof p.bmr === 'number' ? p.bmr : 0.1}. The highest dose without a clear effect was found by comparing each dose with the control (${p.kind === 'quantal' ? "Fisher's exact test" : "Dunnett's test"}).`);
      break;
    case 'pk':
      s.push(`Pharmacokinetic parameters were derived without a compartment model: the area under the concentration-time curve by the ${p.trapezoid === 'linear' ? 'linear' : 'linear-up, logarithmic-down'} trapezoidal rule, the terminal rate constant by log-linear regression of the final points (chosen by adjusted R², at least ${typeof p.tailPoints === 'number' ? p.tailPoints : 3}), and the area extrapolated to infinity as the last measured concentration divided by that rate.`);
      break;
    case 'lod':
      s.push(`The limits of detection and quantification were taken as ${typeof p.kLod === 'number' ? p.kLod : 3.3} and ${typeof p.kLoq === 'number' ? p.kLoq : 10} times ${p.basis === 'blank' ? 'the standard deviation of the blank readings' : p.basis === 'intercept' ? 'the standard error of the intercept' : 'the residual standard deviation of the calibration line'}, divided by the slope of the calibration line.`);
      break;
    case 'qc':
      s.push(`Control readings were plotted against the mean and the 1, 2 and 3 SD limits, and judged by the run rules ${(Array.isArray(p.rules) ? (p.rules as string[]) : ['1-3s', '1-2s', '2-2s', 'R-4s', '4-1s', '10x']).join(', ')}.`);
      break;
    case 'f2':
      s.push('Profiles were compared by the similarity factor f2, using at most one time point at which both profiles exceeded 85% released; f2 of 50 or more was taken as similar.');
      break;
    case 'tree':
      s.push(`A classification and regression tree was grown by recursive binary splitting, choosing at each step the split that most reduced ${p.task === 'regress' ? 'the within-node variance' : 'the Gini impurity'}, to a maximum depth of ${typeof p.depth === 'number' ? p.depth : 3} with at least ${typeof p.minLeaf === 'number' ? p.minLeaf : 5} rows in a leaf${typeof p.folds === 'number' && p.folds >= 2 ? `; performance on unseen rows was estimated by ${p.folds}-fold cross-validation` : ''}.`);
      break;
    case 'forest':
      s.push(`A random forest of ${typeof p.trees === 'number' ? p.trees : 200} trees was grown, each on a bootstrap sample of the rows with a random subset of the columns considered at every split. Accuracy was measured on the out-of-bag rows, and the importance of each column is its share of the total reduction in impurity.`);
      break;
    case 'batchfix':
      s.push(`Batch effects were assessed by fitting the readings on the group and the batch together, and are reported as the share of the total sum of squares. Readings were corrected by ${p.method === 'control' ? 'dividing each one by the mean control reading of its own batch' : `shifting each batch to a common mean${p.log ? ' on a log scale' : ''}`}, and the groups were compared before and after the correction.`);
      break;
    case 'modelcomp':
      s.push('Candidate models with every combination of the predictors were fitted by maximum likelihood and ranked by the corrected Akaike information criterion (AICc), with Akaike weights and BIC.');
      break;
    case 'blot':
      s.push(`Band intensities were normalised to the loading control of each lane and expressed as fold change relative to the mean of the control lanes on the same blot; groups were compared ${p.log2 ? 'on log2 fold change ' : ''}by Welch's t test (two groups) or one-way ANOVA with Dunnett's test against the control.`);
      break;
    case 'viability':
      s.push(`Viability was expressed as percent of the untreated control after blank subtraction, and a four-parameter logistic curve on log concentration was fitted to each compound by least squares to estimate IC50 with a 95% confidence interval; IC50s were compared with an extra sum-of-squares F test.`);
      break;
    case 'kinetics':
      s.push('Rates were fitted to the Michaelis-Menten equation by nonlinear least squares; with an inhibitor, competitive, non-competitive, uncompetitive and mixed models were fitted to all rates together and compared by AICc.');
      break;
    case 'emmeans':
      s.push(`Estimated marginal (adjusted) means were computed from a ${p.subject ? 'linear mixed model with a random intercept for each subject, fitted by REML' : 'linear model fitted by least squares'}, averaging over other factors with covariates at their means; contrasts were tested with t tests and ${String(p.adjust ?? 'holm') === 'none' ? 'no' : String(p.adjust ?? 'holm').replace(/^./, (c) => c.toUpperCase())} adjustment for multiple comparisons.`);
      break;
    case 'timecourse':
      s.push("For each subject, readings were expressed relative to the subject's baseline, and the area under the curve (trapezoidal rule), the peak and the time of the peak were computed; groups were compared by Welch's t test or one-way ANOVA with Dunnett's test against the control.");
      break;
    case 'combo':
      s.push('Each well was turned into the fraction of the effect it reached against the untreated control, and the combinations were scored against Bliss independence, the highest single agent, Loewe additivity (as a combination index from four-parameter logistic curves of each drug alone) and ZIP.');
      break;
    case 'clonogenic':
      s.push(`Surviving fractions were worked out against the plating efficiency of the untreated plates of the same experiment, and ${p.model === 'linear' ? 'a single-hit' : 'a linear-quadratic'} curve was fitted to the log surviving fractions; curves were compared by an extra sum-of-squares F test.`);
      break;
    case 'scratch':
      s.push("Each well's wound was expressed as percent closed against its own measurement at time 0; the closure rate was the slope through the origin, and groups were compared by Welch's t test or one-way ANOVA with Dunnett's test against the control.");
      break;
    case 'particles':
      s.push('Particles from ImageJ Analyze Particles were counted per image, with mean particle size and total area; groups were compared on per-image values.');
      break;
    case 'protein':
      s.push(`Protein concentrations were read from a ${p.model === '4pl' ? 'four-parameter logistic' : p.model === '5pl' ? 'five-parameter logistic' : p.model === 'loglog' ? 'log-log' : 'straight-line'} standard curve fitted to blank-subtracted standards and corrected for dilution.`);
      break;
    case 'elisa': {
      const m: Record<string, string> = { '4pl': 'four-parameter logistic', '5pl': 'five-parameter logistic', linear: 'straight-line', loglog: 'log-log straight-line' };
      s.push(`Concentrations were read from a ${m[String(p.model ?? '4pl')] ?? 'four-parameter logistic'} standard curve${p.weighting === 'y2' ? ' weighted by 1/Y²' : ''}, fitted by least squares to the ${p.blank === false ? '' : 'blank-subtracted '}standards${p.scope === 'all' ? '' : ' of each plate'}, and multiplied by each sample's dilution factor; samples outside the range of the standards were not extrapolated.`);
      if (p.compare !== 'none') s.push("Groups were compared by Welch's t test (two groups) or one-way ANOVA with Tukey's comparisons (three or more).");
      break;
    }
    case 'parsurv':
      s.push(`A parametric accelerated failure time model with a ${String(p.dist ?? 'weibull').replace('lognormal', 'log-normal').replace('loglogistic', 'log-logistic')} distribution was fitted by maximum likelihood, and the distributions were compared by AIC.`);
      break;
    case 'lda':
      s.push('Groups were separated by linear discriminant analysis (Fisher), with classification accuracy checked by leave-one-out cross-validation.');
      break;
    case 'factor':
      s.push(`Exploratory factor analysis was performed by ${String(p.method ?? 'ml') === 'pa' ? 'principal axis factoring' : 'maximum likelihood'} with ${String(p.rotation ?? 'varimax') === 'none' ? 'no' : String(p.rotation ?? 'varimax')} rotation; sampling adequacy was checked with the Kaiser-Meyer-Olkin measure and Bartlett's test of sphericity.`);
      break;
    case 'srh':
      s.push('A Scheirer-Ray-Hare test (two-way ANOVA on ranks; Scheirer, Ray and Hare, 1976) was used.');
      break;
    case 'schild':
      s.push('Agonist concentration-response curves were fitted with a shared bottom, top and Hill slope; dose ratios were analysed by Schild regression of log(DR − 1) on log[antagonist] (Arunlakshana and Schild, 1959).');
      break;
    case 'bayesT':
      s.push(`A Bayesian t test (${String(p.test ?? 'unpaired') === 'paired' ? 'paired' : String(p.test) === 'oneSample' ? 'one-sample' : 'independent groups'}) was computed with a Cauchy prior of scale ${Number(p.prior ?? 0.7071).toPrecision(3)} on the standardized effect size (JZS Bayes factor; Rouder et al., 2009).`);
      break;
    case 'bayesAnova':
      s.push('A Bayes factor for the one-way design was computed from the BIC of the one-way and intercept-only models (unit-information prior; Wagenmakers, 2007).');
      break;
    case 'robustReg':
      s.push(`Robust linear regression by M-estimation with ${String(p.norm ?? 'huber') === 'tukey' ? "Tukey's biweight" : String(p.norm) === 'hampel' ? "Hampel's" : "Huber's"} weighting (iteratively reweighted least squares) was used.`);
      break;
    case 'rmst':
      s.push(`Restricted mean survival time${p.tau !== '' && p.tau !== undefined ? ` up to ${String(p.tau)}` : ''} was computed as the area under the Kaplan-Meier curve, with standard errors from the Greenwood-type formula; groups were compared by the difference and ratio of RMST.`);
      break;
    case 'rmcorr':
      s.push('The within-subject association was estimated by repeated-measures correlation (Bakdash and Marusich, 2017).');
      break;
    case 'qpcr':
      s.push(`Relative expression was calculated by the ${Number(p.effTarget ?? 100) === 100 && Number(p.effRef ?? 100) === 100 ? '2^-ΔΔCt method (Livak and Schmittgen, 2001)' : 'efficiency-corrected method (Pfaffl, 2001)'}, normalized to the reference gene(s) and expressed relative to the control group; groups were compared with unpaired t tests on ΔCt.`);
      break;
    case 'mice':
      s.push(`Missing values were imputed ${Number(p.imputations ?? 20)} times by multivariate imputation by chained equations (MICE, predictive mean matching; random seed ${String(p.seed ?? 1)}), each completed data set was analyzed by multiple linear regression, and the results were pooled with Rubin's rules.`);
      break;
    case 'rocCompare':
      s.push("The areas under two ROC curves were compared with DeLong's nonparametric method (DeLong, DeLong and Clarke-Pearson, 1988).");
      break;
    case 'cmprisk':
      s.push(`Cumulative incidence of the event of interest, with other events as competing risks, was estimated by the Aalen-Johansen method; groups were compared with a Gray-type test whose P value came from ${Number(p.permutations ?? 2000).toLocaleString('en-US')} permutations of the group labels.`);
      break;
    case 'bootstrap':
      s.push(`${pct(p.ciLevel)} confidence intervals for the ${String(p.statistic ?? 'mean') === 'sd' ? 'standard deviation' : String(p.statistic ?? 'mean') === 'trimmed' ? '20% trimmed mean' : String(p.statistic ?? 'mean')} were computed by ${p.method === 'percentile' ? 'percentile' : p.method === 'basic' ? 'basic' : 'bias-corrected and accelerated (BCa)'} bootstrap with ${Number(p.resamples ?? 10000).toLocaleString('en-US')} resamples (random seed ${String(p.seed ?? 18001)}).`);
      if (p.difference && p.difference !== 'none') s.push(`The difference between the two groups was bootstrapped ${p.difference === 'paired' ? 'by resampling matched pairs' : 'by resampling each group independently'}.`);
      break;
    case 'permutation':
      s.push(
        p.design === 'anova'
          ? `Groups were compared with a permutation test of the one-way ANOVA F statistic (${Number(p.permutations ?? 20000).toLocaleString('en-US')} random permutations unless every arrangement could be enumerated; seed ${String(p.seed ?? 18002)}).`
          : `Groups were compared with a ${p.design === 'paired' ? 'paired (sign-flip)' : 'two-sample'} permutation test of the difference in ${p.statistic === 'median' ? 'medians' : 'means'} (${p.tail === 'greater' || p.tail === 'less' ? 'one-tailed' : 'two-tailed'}; exact when every arrangement could be enumerated, otherwise ${Number(p.permutations ?? 20000).toLocaleString('en-US')} random permutations; seed ${String(p.seed ?? 18002)}).`,
      );
      break;
    case 'onesample':
      s.push(`Each column was compared with a hypothetical ${p.test === 'wilcoxon' ? 'median' : 'mean'} of ${String(p.hypothetical ?? 0)} using ${p.test === 'wilcoxon' ? 'a Wilcoxon signed rank test' : 'a one sample t test'} (${tails(p.tails)}).`);
      break;
    case 'tost':
      s.push(`Equivalence was assessed with two one-sided t tests (TOST) using margins of ${String(p.lower ?? -1)} and ${String(p.upper ?? 1)}, at alpha = ${alpha(p)}.`);
      break;
    case 'normality':
      s.push('Normality was assessed with the D\'Agostino-Pearson, Anderson-Darling, Shapiro-Wilk and Kolmogorov-Smirnov tests.');
      break;
    case 'outliers':
      s.push(p.method === 'rout' ? `Outliers were identified with the ROUT method (Q = ${String(p.Q ?? 1)}%).` : `Outliers were identified with ${p.method === 'iterGrubbs' ? 'the iterative' : 'a single'} Grubbs' test (alpha = ${alpha(p)}).`);
      break;
    case 'correlation':
      s.push(`Correlation was quantified with ${p.method === 'spearman' ? "Spearman's rank correlation" : "Pearson's correlation coefficient"} (${tails(p.tails)}), with ${pct(p.ciLevel)} confidence intervals.`);
      break;
    case 'linreg':
      s.push(`Data were fitted by simple linear regression${p.throughOrigin ? ' constrained through the origin' : ''}${p.compare ? '; slopes and intercepts were compared between data sets' : ''}.`);
      break;
    case 'nonlin':
      s.push(`Curves were fitted by nonlinear least-squares regression (model: ${String(p.model ?? 'dose-response')}), with ${pct(p.ciLevel)} ${p.ciMethod === 'asymptotic' ? 'asymptotic' : 'profile likelihood'} confidence intervals for the parameters.`);
      if (Array.isArray(p.shared) && p.shared.length) s.push(`${(p.shared as string[]).join(' and ')} ${p.shared.length === 1 ? 'was' : 'were'} shared across the data sets, so one value was fitted for all of them.`);
      if (Array.isArray(p.compareParams) && p.compareParams.length) {
        s.push(`Whether ${(p.compareParams as string[]).join(' and ')} differed between data sets was tested by an extra sum-of-squares F test against a fit that shares ${p.compareParams.length === 1 ? 'it' : 'them'}.`);
        if (p.comparePairs === 'first' || p.comparePairs === 'all') s.push(`The same test was then made for ${p.comparePairs === 'first' ? 'each data set against the first' : 'every pair of data sets'}, with P values adjusted by Holm's method.`);
      }
      break;
    case 'contingency':
      if (p.test === 'mcnemar') {
        s.push("Paired proportions were compared with McNemar's test (exact binomial P value when there were fewer than 25 discordant pairs).");
        break;
      }
      s.push(`Proportions were compared with ${p.test === 'chi2' ? 'a chi-square test' : p.test === 'fisher' ? "Fisher's exact test" : "Fisher's exact test (2×2 tables) or a chi-square test (larger tables)"} (${tails(p.tails)}).`);
      break;
    case 'survival':
      s.push(`Survival was estimated by the Kaplan-Meier method and curves were compared with the log-rank (Mantel-Cox) test; hazard ratios were estimated by the Mantel-Haenszel method${p.pairwise ? `, with pairwise comparisons corrected by ${p.pairwiseCorrection === 'bonferroni' ? 'Bonferroni' : p.pairwiseCorrection === 'none' ? 'no correction' : 'the Holm-Šídák method'}` : ''}.`);
      break;
    case 'kappa':
      s.push(`Agreement between two raters was quantified with ${p.weights === 'linear' ? 'linearly weighted' : p.weights === 'quadratic' ? 'quadratically weighted' : 'unweighted'} Cohen's kappa with ${pct(p.ciLevel)} confidence intervals.`);
      break;
    case 'icc':
      s.push(`Reliability was quantified with the intraclass correlation coefficient (${String(p.model ?? 'ICC2')}, Shrout and Fleiss) with ${pct(p.ciLevel)} confidence intervals.`);
      break;
    case 'cronbach':
      s.push(`Internal consistency was quantified with Cronbach's alpha, with a ${pct(p.ciLevel)} confidence interval (Feldt).`);
      break;
    case 'hclust':
      s.push(`Rows were clustered hierarchically (${String(p.linkage ?? 'average')} linkage, ${String(p.distance ?? 'euclidean')} distance) after ${p.scale === 'none' ? 'no scaling' : p.scale === 'center' ? 'centering' : 'standardizing'} each variable.`);
      break;
    case 'kmeans':
      s.push(`K-means clustering was run for ${String(p.kMin ?? 1)} to ${String(p.kMax ?? 8)} clusters (${String(p.starts ?? 25)} random starts each); the number of clusters was chosen by the silhouette score.`);
      break;
    default: {
      const label = analysisDef(a.type)?.label ?? a.type;
      s.push(`Data were analyzed with ${label.replace(/\s*\(.*\)$/, '').toLowerCase()}.`);
    }
  }
  const al = a.params.alpha;
  if (typeof al === 'number' && !['tost', 'outliers'].includes(a.type)) s.push(`P values below ${al} were considered significant.`);
  else if (['ttest', 'anova1', 'anova2', 'art', 'permutation', 'contingency', 'survival', 'correlation', 'onesample'].includes(a.type)) s.push('P values below 0.05 were considered significant.');
  const ex = table ? excludedCount(table, a.dataSetIds) : 0;
  if (ex) s.push(`${ex} value${ex === 1 ? ' was' : 's were'} excluded from the analysis.`);
  if (what) s.unshift(`Data${what.replace(/^ of/, ':')}.`);
  s.push(`Analyses were performed with GraphStat ${version}.`);
  return s.join(' ');
}

function excludedCount(table: DataTable, ids: string[]): number {
  let n = 0;
  for (const id of ids) {
    const ds = table.dataSets.find((d) => d.id === id);
    if (!ds) continue;
    ds.sub.forEach((col, k) => col.forEach((v, r) => v !== null && isExcluded(ds, k, r) && n++));
  }
  return n;
}

export interface Check {
  level: 'ok' | 'warn' | 'info';
  text: string;
  /** A one-click change of this analysis that avoids the problem (0.22). */
  fix?: { label: string; params?: Record<string, unknown>; cmd?: string };
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: number[]) => {
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1));
};
function skew(v: number[]) {
  if (v.length < 3) return 0;
  const m = mean(v);
  const s = sd(v) || 1;
  const n = v.length;
  return ((n / ((n - 1) * (n - 2))) * v.reduce((a, b) => a + ((b - m) / s) ** 3, 0));
}
function quart(sorted: number[], q: number) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  return sorted[lo] + (sorted[Math.min(sorted.length - 1, lo + 1)] - sorted[lo]) * (pos - lo);
}
function farOut(v: number[]) {
  if (v.length < 5) return 0;
  const s = [...v].sort((a, b) => a - b);
  const q1 = quart(s, 0.25);
  const q3 = quart(s, 0.75);
  const iqr = q3 - q1;
  return v.filter((x) => x < q1 - 3 * iqr || x > q3 + 3 * iqr).length;
}

/** Values of each chosen data set of a column-like table (all subcolumns of grouped tables pooled per data set). */
function groupsOf(table: DataTable, ids: string[]): { title: string; v: number[] }[] {
  return ids
    .map((id) => table.dataSets.find((d) => d.id === id))
    .filter((d): d is DataSet => !!d)
    .map((d) => ({ title: d.title, v: table.kind === 'grouped' ? d.sub.flatMap((col, k) => col.filter((x, r): x is number => typeof x === 'number' && !isExcluded(d, k, r))) : columnValues(d) }));
}

const PARAMETRIC = (a: Analysis) =>
  (a.type === 'ttest' && ['unpaired', 'welch', 'paired', 'ratioPaired'].includes(String(a.params.test ?? 'welch'))) ||
  (a.type === 'anova1' && ['ordinary', 'welch', 'brownForsythe', 'rm', 'mixed'].includes(String(a.params.test ?? 'ordinary'))) ||
  a.type === 'anova2' ||
  a.type === 'onesample' && a.params.test !== 'wilcoxon' ||
  a.type === 'tost';

/** The analysis checklist: each assumption the data can be checked against, with a plain verdict. */
export function analysisChecklist(a: Analysis, table: DataTable | undefined): Check[] {
  if (!table) return [];
  const out: Check[] = [];
  const raw = table.yFormat === 'raw';
  const columnLike = ['column', 'grouped', 'nested'].includes(table.kind);
  const groups = columnLike && raw ? groupsOf(table, a.dataSetIds) : [];
  const ex = excludedCount(table, a.dataSetIds);
  if (ex) out.push({ level: 'info', text: `${ex} excluded value${ex === 1 ? ' is' : 's are'} left out of this analysis (shown in blue italics in the table).` });
  if (groups.length) {
    const small = groups.filter((g) => g.v.length < 5);
    if (small.length) out.push({ level: 'warn', text: `Small samples: ${small.map((g) => `${g.title} (n = ${g.v.length})`).join(', ')}. With fewer than 5 values, tests of assumptions have little power and nonparametric tests cannot reach small P values.` });
    else out.push({ level: 'ok', text: `Every group has at least 5 values (smallest n = ${Math.min(...groups.map((g) => g.v.length))}).` });
    if (PARAMETRIC(a)) {
      const skewed = groups.filter((g) => g.v.length >= 8 && Math.abs(skew(g.v)) > 1);
      if (skewed.length) {
        const t = String(a.params.test ?? '');
        const fix =
          a.type === 'ttest'
            ? t === 'paired'
              ? { label: 'Use the Wilcoxon matched-pairs test', params: { test: 'wilcoxon' } }
              : t === 'unpaired' || t === 'welch' || t === ''
                ? { label: 'Use the Mann-Whitney test', params: { test: 'mannWhitney' } }
                : undefined
            : a.type === 'anova1'
              ? ['ordinary', 'welch', 'brownForsythe', ''].includes(t)
                ? { label: 'Use the Kruskal-Wallis test', params: { test: 'kruskal' } }
                : t === 'rm'
                  ? { label: 'Use the Friedman test', params: { test: 'friedman' } }
                  : undefined
              : a.type === 'anova2'
                ? { label: 'Run the aligned rank transform ANOVA', cmd: 'analyze.pick:art' }
                : undefined;
        out.push({ level: 'warn', text: `Skewed data: ${skewed.map((g) => `${g.title} (skewness ${skew(g.v).toFixed(2)})`).join(', ')}. This test assumes Gaussian data (or residuals). Consider a log transform, a nonparametric test, a permutation test or bootstrap intervals.`, fix });
      }
      else out.push({ level: 'ok', text: 'No group is strongly skewed (|skewness| below 1 where n ≥ 8). Run Normality and Lognormality Tests for a formal check.' });
      const pos = groups.filter((g) => g.v.length >= 2);
      if (pos.length >= 2) {
        const sds = pos.map((g) => sd(g.v)).filter((x) => x > 0);
        const ratio = sds.length >= 2 ? Math.max(...sds) / Math.min(...sds) : 1;
        const equalAssumed = (a.type === 'ttest' && a.params.test === 'unpaired') || (a.type === 'anova1' && (a.params.test ?? 'ordinary') === 'ordinary') || (a.type === 'anova2' && !['stacked', 'rows'].includes(String(a.params.matching)));
        if (ratio > 2 && equalAssumed)
          out.push({
            level: 'warn',
            text: `Unequal spread: the largest SD is ${ratio.toFixed(1)} times the smallest. This test assumes equal SDs; ${a.type === 'ttest' ? "Welch's t test" : a.type === 'anova1' ? 'Welch or Brown-Forsythe ANOVA' : 'a transform of the data'} does not.`,
            fix: a.type === 'ttest' ? { label: "Use Welch's t test", params: { test: 'welch' } } : a.type === 'anova1' ? { label: 'Use Welch ANOVA', params: { test: 'welch' } } : undefined,
          });
        else if (equalAssumed) out.push({ level: 'ok', text: `The SDs are similar (largest/smallest = ${ratio.toFixed(1)}).` });
      }
    }
    const far = groups.map((g) => ({ g, k: farOut(g.v) })).filter((x) => x.k);
    if (far.length) out.push({ level: 'warn', text: `Far-out values (beyond 3 × IQR from the quartiles) in ${far.map((x) => `${x.g.title} (${x.k})`).join(', ')}. Check them for entry errors, or run Identify Outliers.` });
    if ((a.type === 'ttest' && ['paired', 'ratioPaired', 'wilcoxon'].includes(String(a.params.test))) || (a.type === 'anova1' && ['rm', 'friedman', 'mixed'].includes(String(a.params.test)))) {
      const n = groups.map((g) => g.v.length);
      if (Math.min(...n) !== Math.max(...n)) out.push({ level: 'info', text: 'The groups have different numbers of values: rows with a missing value are left out of a matched analysis (a mixed-effects model keeps them).' });
      if (a.params.test === 'ratioPaired' && groups.some((g) => g.v.some((x) => x <= 0))) out.push({ level: 'warn', text: 'A ratio paired t test needs values above 0; zeros and negative values cannot be analyzed.' });
    }
    if ((a.type === 'ttest' && ['mannWhitney', 'wilcoxon'].includes(String(a.params.test))) || (a.type === 'anova1' && ['kruskal', 'friedman'].includes(String(a.params.test)))) {
      const all = groups.flatMap((g) => g.v);
      const ties = all.length - new Set(all).size;
      if (ties > all.length / 4) out.push({ level: 'info', text: `Many tied values (${ties}). Rank tests handle ties, but with many of them exact P values are not possible and the test loses power.` });
    }
    if (a.type === 'art' || a.type === 'anova2') {
      const cellN = table.dataSets.filter((d) => a.dataSetIds.includes(d.id)).flatMap((d) => Array.from({ length: table.rowCount }, (_, r) => d.sub.filter((col, k) => typeof col[r] === 'number' && !isExcluded(d, k, r)).length)).filter((n) => n > 0);
      if (cellN.length && Math.min(...cellN) !== Math.max(...cellN)) out.push({ level: 'info', text: `Unbalanced design: cells have ${Math.min(...cellN)} to ${Math.max(...cellN)} values. Type III sums of squares are used, but power is lower than with equal numbers.` });
    }
  }
  if (a.type === 'contingency' && table.kind === 'contingency') {
    const counts = table.dataSets.filter((d) => a.dataSetIds.includes(d.id)).map((d) => d.sub[0] ?? []);
    const rows = Math.max(0, ...counts.map((c) => c.length));
    const rs = Array.from({ length: rows }, (_, r) => counts.reduce((s, c) => s + (Number(c[r]) || 0), 0));
    const cs = counts.map((c) => c.reduce<number>((s, v) => s + (Number(v) || 0), 0));
    const N = cs.reduce((s, v) => s + v, 0);
    if (N > 0) {
      let low = 0;
      let cells = 0;
      rs.forEach((r) => cs.forEach((c) => r > 0 && c > 0 && (cells++, (r * c) / N < 5 && low++)));
      if (low) out.push({ level: rows === 2 && cs.length === 2 ? 'info' : 'warn', text: `${low} of ${cells} cells have an expected count below 5. ${rows === 2 && cs.length === 2 ? "Fisher's exact test is accurate here." : 'The chi-square approximation may be poor; combine categories if that makes sense.'}` });
      else out.push({ level: 'ok', text: 'Every expected count is at least 5, so the chi-square approximation is good.' });
    }
  }
  if (a.type === 'survival') out.push({ level: 'info', text: 'The log-rank test and the hazard ratio assume proportional hazards: curves that cross suggest this does not hold. Restricted mean survival time does not need that assumption.', fix: { label: 'Run restricted mean survival time', cmd: 'analyze.pick:rmst' } });
  if (a.type === 'bootstrap' && groups.some((g) => g.v.length < 15)) out.push({ level: 'warn', text: 'Bootstrap intervals are too narrow with fewer than about 15 values per group.' });
  if (!out.length) out.push({ level: 'info', text: 'No automatic checks apply to this analysis. Look at a graph of the data before relying on the results.' });
  return out;
}
