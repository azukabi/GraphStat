// "How to read these results" (0.15): a few plain sentences under a results sheet's title.
import type { Analysis } from './types';
import { pValue, sig4 } from './format';

type V = Record<string, unknown>;
const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const P = (p: number) => (p < 0.0001 ? 'P < 0.0001' : `P = ${pValue(p)}`);

function verdict(p: number | null, alpha: number, what: string, none: string): string | null {
  if (p === null) return null;
  return p < alpha
    ? `${P(p)}, below ${alpha}: ${what}. If there were truly no difference, results this far apart would happen less than ${(alpha * 100).toFixed(0)}% of the time.`
    : `${P(p)}, not below ${alpha}: ${none}. This does not prove there is no difference; it may be too small to detect with this much data.`;
}

export function interpret(a: Analysis, values: V | undefined): string[] {
  if (!values) return [];
  const alpha = Number(a.params.alpha ?? 0.05) || 0.05;
  const out: (string | null)[] = [];
  const p = n(values.p);
  switch (a.type) {
    case 'ttest':
    case 'ttest.unpaired': {
      out.push(verdict(p, alpha, 'the two groups differ more than chance alone would easily explain', 'the data do not show a clear difference between the two groups'));
      const d = n(values.diff) ?? n(values.meanDiff);
      const lo = n(values.ciLow);
      const hi = n(values.ciHigh);
      if (d !== null && lo !== null && hi !== null)
        out.push(`The difference is ${sig4(d)}. The 95% confidence interval, ${sig4(lo)} to ${sig4(hi)}, is the range of differences the data are consistent with${lo > 0 || hi < 0 ? '; it does not include zero' : '; it includes zero'}.`);
      out.push('See the Estimation plot tab for the difference drawn beside the data.');
      break;
    }
    case 'kappa':
    case 'fleiss': {
      const k = n(values.kappa);
      if (k !== null)
        out.push(`Kappa is ${sig4(k)}: 1 is perfect agreement and 0 is no more agreement than chance. Roughly, above 0.6 is substantial and above 0.8 almost perfect.`);
      if (p !== null) out.push(`${P(p)} tests only whether agreement beats chance, which is a low bar. Judge the size of kappa itself.`);
      break;
    }
    case 'icc': {
      const pick = String(a.params.model ?? 'ICC2');
      const v = (values.icc as Record<string, number> | undefined)?.[pick];
      if (typeof v === 'number')
        out.push(`${pick} is ${sig4(v)}. Below 0.5 is poor reliability, 0.5 to 0.75 moderate, 0.75 to 0.9 good, and above 0.9 excellent (Koo and Li). Use the lower end of the confidence interval for this judgment, as the interval is often wide.`);
      out.push('Single-rater ICCs describe one measurement; average ICCs describe the mean of all raters, and are higher.');
      break;
    }
    case 'cronbach': {
      const al = n(values.alpha);
      if (al !== null) out.push(`Alpha is ${sig4(al)}. Above 0.7 is usually taken as acceptable for a scale; above 0.95 may mean some items repeat each other. See the Items tab for items that lower alpha.`);
      break;
    }
    case 'poisson':
      out.push(verdict(p, alpha, 'the predictors together explain the counts better than chance', 'the predictors together do not clearly explain the counts'));
      if (n(values.dispersion) !== null && (n(values.dispersion) as number) > 1.5)
        out.push(`The dispersion is ${sig4(n(values.dispersion) as number)}, well above 1: the counts vary more than a Poisson model expects, so the CIs and P values are too narrow and small.`);
      out.push('Each ratio says how many times higher the count (or rate) is per unit of the predictor, or versus the reference level.');
      break;
    case 'bootstrap': {
      const d = n(values.diff);
      const lo = n(values.diffLo);
      const hi = n(values.diffHi);
      out.push('Each interval comes from resampling the data many times; it does not assume a Gaussian distribution.');
      if (d !== null && lo !== null && hi !== null)
        out.push(`The difference is ${sig4(d)}, with a bootstrap interval of ${sig4(lo)} to ${sig4(hi)}${lo > 0 || hi < 0 ? ', which does not include zero' : ', which includes zero'}.`);
      break;
    }
    case 'permutation':
      out.push(verdict(p, alpha, 'the groups differ more than shuffling the labels would easily produce', 'shuffling the labels often produces a difference this large'));
      out.push(values.exact ? 'Every possible rearrangement was counted, so the P value is exact.' : 'The P value comes from random rearrangements; with the same seed it is the same every time.');
      break;
    case 'art': {
      const v = values as Record<string, { p?: number }>;
      const pi = n(v.inter?.p);
      if (pi !== null)
        out.push(pi < alpha ? `The interaction is significant (${P(pi)}): the effect of one factor depends on the other, so read the main effects with care.` : `The interaction is not significant (${P(pi)}).`);
      const pr = n(v.row?.p);
      const pc = n(v.col?.p);
      if (pr !== null) out.push(`Row factor: ${P(pr)}. Column factor (data sets): ${pc !== null ? P(pc) : 'not tested'}.`);
      out.push('The aligned rank transform tests each effect on ranks, so it is not swayed by skew or outliers. It tests whether the distributions differ, not the means themselves.');
      break;
    }
    case 'meta': {
      const pooled = n(values.pooled);
      const p = n(values.p);
      const i2 = n(values.I2);
      if (pooled !== null && p !== null) out.push(`The pooled estimate is ${pooled.toPrecision(3)} (${n(values.lo)?.toPrecision(3)} to ${n(values.hi)?.toPrecision(3)}), ${P(p)}.`);
      if (i2 !== null) out.push(i2 >= 0.75 ? `I² is ${(100 * i2).toFixed(0)}%: considerable heterogeneity, so the studies disagree more than chance explains. Look at the prediction interval and at why the studies differ.` : i2 >= 0.4 ? `I² is ${(100 * i2).toFixed(0)}%: moderate heterogeneity between the studies.` : `I² is ${(100 * i2).toFixed(0)}%: little heterogeneity between the studies.`);
      if ((n(values.k) ?? 0) < 5) out.push('With fewer than five studies, the between-study variance (tau²) is estimated very roughly.');
      break;
    }
    case 'metareg': {
      const r2 = n(values.r2);
      const pm = n(values.pMods);
      if (pm !== null) out.push(pm < alpha
        ? `The study features explain part of why the studies disagree (${P(pm)}).`
        : `The study features do not explain why the studies disagree (${P(pm)}).`);
      if (r2 !== null) out.push(r2 >= 99 ? 'They account for essentially all of the between-study variance: once they are allowed for, the studies agree.' : `They account for about ${r2.toFixed(0)}% of the between-study variance; the rest is still unexplained.`);
      out.push('Study features are observed, not assigned, so a link here points to something worth studying, not to a cause. With few studies a meta-regression is easily over-fitted: ten studies per feature is the usual rule.');
      break;
    }
    case 'multinom': {
      const p = n(values.p);
      const acc = n(values.accuracy);
      const base = n(values.baseline);
      const refName = typeof values.reference === 'string' ? values.reference : 'the reference';
      if (p !== null) out.push(p < alpha ? `The predictors together tell the choices apart (${P(p)}).` : `The predictors together do not tell the choices apart (${P(p)}).`);
      out.push(`Every odds ratio compares one choice with ${refName}: above 1 means that predictor makes that choice more likely than ${refName}.`);
      if (acc !== null && base !== null) out.push(acc > base ? `It puts ${acc.toFixed(0)}% of the rows in the right group, against ${base.toFixed(0)}% for always guessing the commonest choice.` : `It gets ${acc.toFixed(0)}% right, no better than always guessing the commonest choice (${base.toFixed(0)}%).`);
      break;
    }
    case 'clogit': {
      const p = n(values.p);
      const sets = n(values.sets);
      const dropped = n(values.dropped);
      if (p !== null) out.push(p < alpha ? `Inside the matched sets, what you compared is linked to being a case (${P(p)}).` : `Inside the matched sets, no link to being a case was found (${P(p)}).`);
      out.push('Each odds ratio is the odds of being the case in the set, for a one-unit difference. Anything the sets were matched on has no odds ratio here, because it cancels out.');
      if (dropped) out.push(`${dropped} set${dropped === 1 ? ' was' : 's were'} left out for holding no case or no control; ${sets ?? 0} set${sets === 1 ? '' : 's'} carried the estimate.`);
      break;
    }
    case 'hiercurve': {
      const ec = n(values.ec50);
      const fold = n(values.foldSpread);
      const subs = n(values.subjects);
      const out_ = n(values.left_out);
      if (ec !== null) out.push(`The population EC50 is ${ec.toPrecision(3)}, from ${subs ?? 0} subjects fitted together.`);
      if (fold !== null) out.push(fold > 1.5 ? `Subjects differ a lot: the middle half of them spans roughly a ${fold.toFixed(1)}-fold range of EC50. Report the spread, not only the average curve.` : `Subjects agree well: the spread between them is about ${fold.toFixed(2)}-fold.`);
      if (out_) out.push(`${out_} subject${out_ === 1 ? ' was' : 's were'} left out because its own curve could not be fitted at all; the rest still carry the population curve.`);
      break;
    }
    case 'refint': {
      const lo = n(values.low);
      const hi = n(values.high);
      const nn = n(values.n);
      const cover = n(values.coverage);
      if (lo !== null && hi !== null) out.push(`The reference interval is ${lo.toPrecision(4)} to ${hi.toPrecision(4)}: ${cover !== null ? (100 * cover).toFixed(0) : '95'}% of healthy results fall inside it, so one result in twenty from a healthy person falls outside.`);
      if (nn !== null && nn < 120) out.push(`With ${nn} results the ends are not firm. Laboratory guidance asks for 120 before quoting a rank-based interval; look at the confidence interval of each end before using these as cut-offs.`);
      break;
    }
    case 'did': {
      const d = n(values.did);
      const pv = n(values.p);
      if (d !== null) out.push(`After the change, ${values.treated ?? 'the treated group'} moved ${Math.abs(d).toPrecision(4)} ${d > 0 ? 'more' : 'less'} than ${values.control ?? 'the control group'} over the same stretch of time.`);
      if (pv !== null) out.push(pv < 0.05
        ? 'That gap is larger than the wobble in the data, so something did change.'
        : 'That gap is no larger than the wobble in the data, so this does not show a change.');
      out.push('This rests on the two groups having been moving in step before the change. Look at the "Before the change" tab before you believe the number.');
      break;
    }
    case 'its': {
      const j = n(values.jump);
      const sc = n(values.slopeChange);
      if (j !== null) out.push(`At the change the series ${j > 0 ? 'jumped up' : 'dropped'} by ${Math.abs(j).toPrecision(4)}.`);
      if (sc !== null) out.push(Math.abs(sc) > 0 ? `Afterwards its slope changed by ${sc.toPrecision(4)} per unit of time, so the series took a different path, not just a different starting point.` : '');
      break;
    }
    case 'dca': {
      const at = n(values.threshold);
      if (values.best) out.push(`At a threshold of ${at ?? 0.2}, the best strategy here is: ${values.best}.`);
      const pv = n(values.prevalence);
      if (pv !== null) out.push(`The event happened to ${(100 * pv).toFixed(1)}% of these people, so below that threshold treating everybody already beats treating nobody.`);
      out.push('Net benefit only answers the question at the threshold you choose. Choose it from what acting costs and what missing a case costs, not from the graph.');
      break;
    }
    case 'pathmodel': {
      const d = n(values.direct);
      const ind = n(values.indirect);
      const tot = n(values.total);
      if (d !== null && ind !== null && tot !== null && tot !== 0) {
        out.push(`Altogether ${values.x ?? 'X'} moves ${values.y ?? 'the outcome'} by ${tot.toPrecision(4)}: ${d.toPrecision(3)} straight there and ${ind.toPrecision(3)} through the mediators, which is ${(100 * ind / tot).toFixed(0)}% of the total.`);
      }
      out.push('Each route is a product of coefficients, so a route is only as believable as the weakest arrow in it. Read the "What it assumes" tab before quoting these.');
      break;
    }
    case 'diversity': {
      const k = n(values.kinds);
      const s = n(values.samples);
      if (k !== null && s !== null) out.push(`${s} samples, ${k} kinds counted. Richness counts the kinds; Shannon and Simpson also take in how evenly they are spread.`);
      out.push('Compare richness between samples only once the rarefaction curves have levelled off, because a sample counted twice as deeply will almost always show more kinds.');
      break;
    }
    case 'mixture':
    case 'latentclass': {
      const k = n(values.groups ?? values.classes);
      const c = n(values.clarity);
      if (k !== null) out.push(k <= 1
        ? 'One group fits best, so nothing here says the rows fall into kinds.'
        : `${k} groups fit better than one, by BIC.`);
      if (c !== null && k !== null && k > 1) out.push(c > 0.8
        ? 'The groups are well separated: almost every row belongs plainly to one of them.'
        : 'The groups overlap a good deal, so treat the labels as a working split rather than a finding.');
      out.push('Groups found this way are a description of these rows. Before building on them, check that they still appear in fresh data.');
      break;
    }
    case 'pls': {
      const k = n(values.components);
      const q = n(values.q2);
      if (k !== null && q !== null) out.push(q > 0
        ? `${k} component${k === 1 ? '' : 's'} through ${values.predictors ?? 'the'} predictors explain ${(100 * q).toFixed(0)}% of the outcome in rows the fit had not seen.`
        : 'Even the best model predicts no better than the plain average, so these predictors do not carry the outcome.');
      out.push('Q² is the honest number here, not R². Judge a predictor by its importance score, and remember that correlated predictors share the credit.');
      break;
    }
    case 'capability': {
      const lo = n(values.low);
      const hi = n(values.high);
      if (lo !== null && hi !== null) out.push(`Future results should fall between ${lo.toPrecision(4)} and ${hi.toPrecision(4)}. This is where the results land, not where the average sits, so it is much wider than a confidence interval.`);
      const cpk = n(values.cpk);
      if (cpk !== null) out.push(cpk >= 1.33
        ? `Cpk is ${cpk.toFixed(2)}, comfortably above the usual bar of 1.33.`
        : `Cpk is ${cpk.toFixed(2)}, below the usual bar of 1.33: either the spread is too wide or the average is not centred between the limits.`);
      break;
    }
    case 'trend': {
      const pv = n(values.p);
      if (pv !== null) out.push(pv < 0.05
        ? `The response moves steadily ${values.direction === 'down' ? 'down' : 'up'} with the dose (Jonckheere-Terpstra).`
        : 'Nothing here says the response moves steadily with the dose.');
      out.push(values.loel
        ? `The lowest dose with an effect is ${values.loel}; ${values.noel} is the highest dose without one.`
        : 'Even the highest dose does not differ from the control, so no lowest effective dose can be named.');
      break;
    }
    case 'escalation': {
      const crm = n(values.crmRight);
      const three = n(values.threeRight);
      if (crm !== null && three !== null) out.push(`Against the chances of harm you assumed, the CRM recommends ${values.best} in ${crm.toFixed(0)}% of trials and 3 + 3 in ${three.toFixed(0)}%.`);
      out.push('These numbers hold only for the chances you typed. Try a second, less favourable set before settling on a design: a rule that wins under one assumption can lose under another.');
      break;
    }
    case 'predictcalc': {
      const pv = n(values.predicted);
      const lo = n(values.lowCI);
      const hi = n(values.highCI);
      if (pv !== null && lo !== null && hi !== null) {
        const unit = values.family === 'logistic' ? '%' : '';
        out.push(`At the values you set the model predicts ${pv.toPrecision(4)}${unit}, and the data are consistent with anything from ${lo.toPrecision(4)}${unit} to ${hi.toPrecision(4)}${unit}.`);
      }
      out.push('A prediction is only as good as the model behind it: check the second tab before quoting the number.');
      break;
    }
    case 'composition': {
      const gp = n(values.groupP);
      if (gp !== null) out.push(gp < 0.05 ? 'The groups differ in make-up, judged on the ratios between the parts.' : 'Nothing here says the groups differ in make-up.');
      out.push('Everything here is worked out from ratios between parts, so it does not change if the totals do.');
      break;
    }
    case 'dta': {
      const se = n(values.sens);
      const sp = n(values.spec);
      const lp = n(values.lrPos);
      const ln = n(values.lrNeg);
      if (se !== null && sp !== null) out.push(`Pooled across the studies, the test finds ${se.toFixed(0)}% of those with the condition and clears ${sp.toFixed(0)}% of those without.`);
      if (lp !== null && ln !== null && lp < 10 && ln > 0.1) out.push('Neither likelihood ratio is decisive on its own, so the test belongs beside other evidence.');
      break;
    }
    case 'crt': {
      const icc = n(values.icc);
      const de = n(values.designEffect);
      const cp = n(values.clusterP);
      const np_ = n(values.naiveP);
      if (icc !== null && de !== null) out.push(`Subjects in a cluster are alike (ICC ${icc.toPrecision(2)}), so the trial is worth about ${(100 / de).toFixed(0)}% of its size.`);
      if (cp !== null && np_ !== null && np_ < 0.05 && cp >= 0.05) out.push('Ignoring the clusters would have called this significant; allowing for them, it is not.');
      break;
    }
    case 'iv': {
      const iv = n(values.iv);
      const ols = n(values.ols);
      const f = n(values.firstF);
      if (iv !== null && ols !== null) out.push(`The instrument puts the effect at ${iv.toPrecision(3)}, against ${ols.toPrecision(3)} from the plain regression.`);
      if (f !== null && f < 10) out.push('The instrument is weak (first-stage F below 10), so treat this as a hint rather than an answer.');
      break;
    }
    case 'rdd': {
      const j = n(values.jump);
      const pv = n(values.jumpP);
      if (j !== null && pv !== null) out.push(pv < 0.05
        ? `The outcome jumps by ${j.toPrecision(3)} at the cutoff, which is the effect for people right at it.`
        : 'No jump worth reporting at the cutoff.');
      const fake = n(values.fakeJumps);
      if (fake !== null && fake > 0) out.push('Some pretend cutoffs jump too, so the real one is not as special as it looks.');
      break;
    }
    case 'flexsurv': {
      const k = n(values.knots);
      if (k !== null) out.push(k > 0
        ? `The curve needed ${k} interior ${k === 1 ? 'knot' : 'knots'}, so its shape is not one a Weibull could hold.`
        : 'A plain Weibull curve fitted as well as anything more flexible.');
      break;
    }
    case 'frailty': {
      const v = n(values.frailty);
      const pv = n(values.frailtyP);
      if (v !== null && pv !== null) out.push(pv < 0.05
        ? `The clusters differ (frailty variance ${v.toPrecision(3)}, P = ${pv < 0.0001 ? '< 0.0001' : pv.toPrecision(2)}), so ignoring them would make the intervals too narrow.`
        : 'Nothing here says the clusters differ.');
      break;
    }
    case 'sem': {
      const cfi = n(values.cfi);
      const rmsea = n(values.rmsea);
      const srmr = n(values.srmr);
      if (cfi !== null && rmsea !== null && srmr !== null) {
        out.push(cfi >= 0.95 && rmsea <= 0.06 && srmr <= 0.08
          ? `The model fits the data well (CFI ${cfi.toFixed(3)}, RMSEA ${rmsea.toFixed(3)}, SRMR ${srmr.toFixed(3)}).`
          : `The model fits poorly (CFI ${cfi.toFixed(3)}, RMSEA ${rmsea.toFixed(3)}, SRMR ${srmr.toFixed(3)}); read the misfit table before the arrows.`);
      }
      out.push('Loadings and paths are standardised, so each one is on the scale of a correlation.');
      break;
    }
    case 'plateeffect': {
      const d = n(values.edgeDiff);
      const pe = n(values.edgeP);
      if (d !== null && pe !== null) out.push(pe < 0.05
        ? `The outer ring reads ${Math.abs(d).toPrecision(3)} ${d > 0 ? 'higher' : 'lower'} than the wells inside it.`
        : 'The outer ring reads much like the wells inside it.');
      const mp = n(values.moranP);
      if (mp !== null && mp < 0.05) out.push('Neighbouring wells agree more than wells far apart, so position is doing some of the work. Compare the groups with the row and column in the model.');
      break;
    }
    case 'surveydesign': {
      const deff = n(values.deff);
      const neff = n(values.neff);
      const df = n(values.df);
      if (deff !== null) out.push(deff > 1.1
        ? `The design effect is ${deff.toFixed(2)}: the clustering makes this survey worth about ${neff !== null ? neff.toFixed(0) : '?'} independent rows, so the interval is ${Math.sqrt(deff).toFixed(1)} times as wide as a simple random sample would give.`
        : `The design effect is ${deff.toFixed(2)}: the design costs almost nothing in precision here.`);
      if (df !== null && df < 10) out.push(`With ${df} degrees of freedom (clusters minus strata) the interval rests on few clusters. More clusters, rather than more people in each, is what narrows it.`);
      break;
    }
    case 'recurrent': {
      const people = n(values.people);
      const ev = n(values.events);
      const mcf = n(values.mcf);
      if (people !== null && ev !== null) out.push(`${ev} events in ${people} people. By the end an average person has had about ${mcf !== null ? mcf.toFixed(2) : '?'} of them.`);
      out.push("Because one person can have several events, the rate ratio's standard error is grouped by person. Counting each event as a separate person would make the interval far too narrow.");
      break;
    }
    case 'multistate': {
      const st = n(values.states);
      const mv = n(values.moves);
      if (st !== null && mv !== null) out.push(`${mv} moves between ${st} states. The curves show the chance of being in each state at each time, which always add up to one.`);
      out.push('People still being followed are counted properly up to the time they were last seen, so the late part of each curve rests on fewer people and wobbles more.');
      break;
    }
    case 'glm': {
      const p = n(values.p);
      if (p !== null) out.push(p < alpha ? `The predictors together explain the outcome better than no predictors (${P(p)}).` : `The predictors together do not explain the outcome better than no predictors (${P(p)}).`);
      out.push('Each coefficient is the change in the linked mean (for a log link, the log of a ratio) per unit of that predictor, with the other predictors held fixed.');
      break;
    }
    case 'lmm': {
      const lr = n(values.lr_p);
      out.push('Each fixed effect is the average change in the outcome per unit of that predictor, across subjects, with the other predictors held fixed.');
      if (lr !== null) out.push(lr < alpha ? `Subjects differ in their slopes (${P(lr)}): keep the random slope.` : `There is no clear evidence that subjects differ in their slopes (${P(lr)}); a model with random intercepts only may be enough.`);
      break;
    }
    case 'gee':
      out.push('GEE coefficients describe the average subject in the population. The robust standard errors stay valid even if the working correlation is not exactly right.');
      break;
    case 'finegray':
      out.push('A subdistribution hazard ratio above 1 means the predictor raises the cumulative incidence of the event of interest, taking the competing events into account.');
      break;
    case 'quantreg':
      out.push('Each coefficient is the change in that quantile of the outcome (for 0.5, the median) per unit of the predictor. Different coefficients at different quantiles mean the predictor affects the spread, not only the center.');
      break;
    case 'passingBablok': {
      const ci = values.slope_ci as (number | null)[] | undefined;
      const ici = values.intercept_ci as (number | null)[] | undefined;
      if (ci && ici && ci[0] !== null && ci[1] !== null && ici[0] !== null && ici[1] !== null) {
        const prop = !(ci[0] <= 1 && 1 <= ci[1]);
        const cons = !(ici[0] <= 0 && 0 <= ici[1]);
        out.push(!prop && !cons ? 'The two methods agree: the slope CI includes 1 and the intercept CI includes 0.' : `The methods differ${prop ? ' proportionally (slope CI excludes 1)' : ''}${prop && cons ? ' and' : ''}${cons ? ' by a constant amount (intercept CI excludes 0)' : ''}.`);
      }
      const pl = n(values.p_linear);
      if (pl !== null && pl < 0.05) out.push('The cusum test suggests the relation is not linear, so the Passing-Bablok line may not describe it well.');
      break;
    }
    case 'bayesT':
    case 'bayesAnova': {
      const bf = n(values.bf10);
      if (bf !== null) {
        const b = bf >= 1 ? bf : 1 / bf;
        const word = b < 3 ? 'only anecdotal' : b < 10 ? 'moderate' : b < 30 ? 'strong' : b < 100 ? 'very strong' : 'extreme';
        out.push(`BF10 = ${bf.toPrecision(3)}: the data are ${b.toPrecision(3)} times more likely ${bf >= 1 ? 'if the groups differ than if they do not' : 'if the groups do not differ than if they do'}. That is ${word} evidence.`);
      }
      out.push('Unlike a P value, a Bayes factor can also show evidence that there is no difference.');
      break;
    }
    case 'robustReg':
      out.push('Points far from the line get less weight, so the robust slope describes the bulk of the data. If it differs much from the least-squares slope, a few points are driving the ordinary fit.');
      break;
    case 'rmst': {
      const p = n(values.p);
      if (p !== null) out.push(p < alpha ? `The average event-free time up to the time limit differs between the first two groups (${P(p)}).` : `There is no clear difference in average event-free time up to the time limit between the first two groups (${P(p)}).`);
      out.push('RMST is the area under the survival curve up to the time limit: the mean time without the event within that window.');
      break;
    }
    case 'rmcorr': {
      const p = n(values.p);
      if (p !== null) out.push(p < alpha ? `Within subjects, the two measures change together (${P(p)}).` : `Within subjects, there is no clear association between the two measures (${P(p)}).`);
      out.push('Differences between subjects are set aside: this asks whether, when one measure goes up in a subject, the other tends to go up (or down) too.');
      break;
    }
    case 'qpcr':
      out.push('Fold change above 1 means more of the target transcript than in the control group, after normalizing to the reference gene(s). Statistics are done on ΔCt (a log2 scale), so CIs of fold changes are not symmetric.');
      break;
    case 'mice':
      out.push('The pooled coefficients combine the analyses of every imputed data set (Rubin\'s rules). A large fraction of missing information means the missing values add much uncertainty to that coefficient.');
      break;
    case 'rocCompare': {
      const p = n(values.p);
      const a = n(values.A);
      const b = n(values.B);
      if (p !== null && a !== null && b !== null) out.push(p < alpha ? `The areas differ (${a.toFixed(3)} vs ${b.toFixed(3)}, ${P(p)}): one test discriminates better.` : `The areas do not differ significantly (${a.toFixed(3)} vs ${b.toFixed(3)}, ${P(p)}).`);
      break;
    }
    case 'cmprisk': {
      const p = n(values.p);
      if (p !== null) out.push(p < alpha ? `The cumulative incidence differs between the groups (permutation ${P(p)}).` : `The cumulative incidence does not differ significantly between the groups (permutation ${P(p)}).`);
      out.push('Cumulative incidence accounts for the competing events. One minus Kaplan-Meier would overstate the risk, because it treats competing events as if those subjects could still have the event.');
      break;
    }
    case 'tost': {
      const lo = n(values.ciLow);
      const hi = n(values.ciHigh);
      if (p !== null)
        out.push(
          values.equivalent
            ? `${P(p)}: the groups are equivalent. The whole confidence interval${lo !== null && hi !== null ? ` (${sig4(lo)} to ${sig4(hi)})` : ''} lies inside the margins you set, so any difference is smaller than one that matters.`
            : `${P(p)}: equivalence is not shown. The confidence interval${lo !== null && hi !== null ? ` (${sig4(lo)} to ${sig4(hi)})` : ''} reaches past a margin. That is not proof of a difference either; check the t test row below.`,
        );
      out.push('Equivalence depends entirely on the margins. Choose them before looking at the data, from what difference would matter in practice.');
      break;
    }
    case 'ancova': {
      out.push(verdict(p, alpha, 'the groups differ after adjusting for the covariates', 'the adjusted group means do not clearly differ'));
      const ps = n(values.pSlopes);
      if (ps !== null)
        out.push(ps < 0.05 ? `The slopes differ between groups (${P(ps)}). ANCOVA assumes parallel slopes, so the adjusted means depend on the covariate value: interpret them with care.` : 'The slopes look parallel, as ANCOVA assumes.');
      out.push('The Adjusted means tab gives each group mean as if every group had the same covariate values (their overall means).');
      break;
    }
    case 'anova1': {
      const test = String(a.params.test ?? 'ordinary');
      out.push(verdict(p, alpha, 'at least one group mean differs from the others', 'the data do not show that the group means differ'));
      if (test === 'mixed') out.push('A mixed-effects model was used, so subjects with a missing value still count.');
      const comps = (values.comparisons as { p: number | null }[] | undefined) ?? [];
      const sig = comps.filter((c) => c.p !== null && c.p < alpha).length;
      if (comps.length) out.push(`Multiple comparisons: ${sig} of ${comps.length} pairs differ (adjusted P below ${alpha}). The adjusted P values already account for making several comparisons.`);
      break;
    }
    case 'anova2': {
      const eff = (values.effects as { name: string; p: number }[] | undefined) ?? (['inter', 'row', 'col'] as const).filter((k) => values[k]).map((k) => ({ name: { inter: 'Interaction', row: 'Row factor', col: 'Column factor' }[k], p: (values[k] as { p: number }).p }));
      const inter = eff.find((e) => /x|Interaction/.test(e.name)) ?? (values.inter ? { name: 'Interaction', p: (values.inter as { p: number }).p } : undefined);
      if (inter) out.push(inter.p < alpha ? `Interaction ${P(inter.p)}: the effect of one factor depends on the level of the other. Interpret the main effects with care.` : `Interaction ${P(inter.p)}: no clear sign that the effect of one factor depends on the other.`);
      for (const e of eff) if (e !== inter && e.p !== undefined) out.push(`${e.name}: ${P(e.p)}${e.p < alpha ? ', a clear effect.' : ', no clear effect.'}`);
      break;
    }
    case 'nonlin': {
      const fits = (values.fits as ({ r2: number | null; params: Record<string, number> } | null)[] | undefined) ?? [];
      const ok = fits.filter((f) => f);
      if (ok.length) out.push(`The curve was fit to ${ok.length} data set${ok.length > 1 ? 's' : ''}. R squared (${ok.map((f) => sig4(f!.r2)).join(', ')}) is the fraction of the scatter the curve explains; it says nothing about whether the model is the right one.`);
      out.push('Check the runs test (a small P means the curve misses the data systematically) and the confidence intervals: a very wide interval means the data do not pin that parameter down.');
      if ((values.outliers as unknown[] | undefined)?.length) out.push(`${(values.outliers as unknown[]).length} outlier(s) were removed by ROUT before the final fit; see the Outliers tab.`);
      break;
    }
    case 'linreg':
      out.push('The slope is how much Y changes for each unit of X. The P value tests whether the slope differs from zero (a flat line).');
      out.push('R squared is the fraction of the variation in Y that the line explains.');
      break;
    case 'correlation':
      out.push('r runs from -1 to 1: near 0 means no linear relationship, near ±1 a tight one. The P value tests whether r differs from 0. Correlation does not show cause.');
      break;
    case 'contingency':
      if (values.test === 'mcnemar') {
        out.push(verdict(p, alpha, 'the proportion of positive results changed between the two measurements', 'the data do not show a change between the two measurements'));
        out.push("McNemar's test only uses the pairs whose two results differ.");
        break;
      }
      out.push(verdict(p, alpha, 'the outcome is associated with the group', 'the data do not show an association between group and outcome'));
      if (n(values.cramerV) !== null) {
        const v = n(values.cramerV)!;
        out.push(`Cramér's V = ${v.toFixed(2)}: a ${v < 0.1 ? 'negligible' : v < 0.3 ? 'weak' : v < 0.5 ? 'moderate' : 'strong'} association (0 = none, 1 = complete).`);
      }
      break;
    case 'srh': {
      const v = values as Record<string, { p?: number }>;
      const pi = n(v.inter?.p);
      if (pi !== null) out.push(pi < alpha ? `The interaction is significant (${P(pi)}): the effect of one factor depends on the other.` : `The interaction is not significant (${P(pi)}).`);
      const pr = n(v.row?.p);
      const pc = n(v.col?.p);
      if (pr !== null) out.push(`Row factor: ${P(pr)}. Column factor (data sets): ${pc !== null ? P(pc) : 'not tested'}.`);
      out.push('This test uses ranks, so it is not thrown off by skewed values or outliers, but it has less power than ANOVA when the values are Gaussian.');
      break;
    }
    case 'manova': {
      const pp = n(values.p);
      out.push(verdict(pp, alpha, 'the groups differ on the outcomes taken together (Pillai\'s trace)', 'the data do not show that the groups differ on the outcomes taken together'));
      out.push("Pillai's trace holds up best when the groups have unequal spread. The one-way ANOVA of each outcome shows which outcomes drive the difference.");
      break;
    }
    case 'ordinal':
      out.push(verdict(n(values.p), alpha, 'the predictors together are related to the outcome', 'the data do not show that the predictors are related to the outcome'));
      out.push('An odds ratio above 1 means higher values of that predictor (or that group) go with higher categories of the outcome. The model assumes the effect is the same at every cut point.');
      break;
    case 'zeroinfl': {
      const a = n(values.aic);
      const b = n(values.aicPlain);
      if (a !== null && b !== null) out.push(a < b - 2 ? `The zero-inflated model fits better than the plain one (AIC ${a.toFixed(1)} against ${b.toFixed(1)}).` : `The zero-inflated model does not fit clearly better than the plain one (AIC ${a.toFixed(1)} against ${b.toFixed(1)}); the simpler model may be enough.`);
      out.push('Rate ratios describe the counts of those who can have events; odds ratios describe who is an extra zero.');
      break;
    }
    case 'mediation': {
      const lo = n(values.lo);
      const hi = n(values.hi);
      const ind = n(values.indirect);
      if (lo !== null && hi !== null && ind !== null) out.push(lo > 0 || hi < 0 ? `The indirect effect (${ind.toPrecision(3)}) has an interval that leaves out 0: the data are consistent with X acting through the mediator.` : `The interval of the indirect effect includes 0: the data do not show mediation.`);
      out.push('Mediation is a causal claim: it needs the order X, then mediator, then outcome to make sense, and no unmeasured cause shared by the mediator and the outcome.');
      break;
    }
    case 'cochranq': {
      const p_ = n(values.p);
      if (p_ !== null) out.push(p_ < 0.05 ? `The proportion of yes differs between the columns (P ${p_ < 0.0001 ? '< 0.0001' : `= ${p_.toPrecision(2)}`}). The Pairwise comparisons tab shows which pairs differ.` : `The proportions of yes do not differ clearly between the columns (P = ${p_.toPrecision(2)}).`);
      break;
    }
    case 'mh': {
      const or = n(values.or);
      const crude = n(values.crude);
      const p_ = n(values.p);
      const bd = n(values.bdP);
      if (or !== null && p_ !== null) out.push(`Allowing for the strata, the odds of the outcome are ${or.toPrecision(3)} times as high with the exposure (P ${p_ < 0.0001 ? '< 0.0001' : `= ${p_.toPrecision(2)}`}).`);
      if (or !== null && crude !== null && Math.abs(Math.log(or / crude)) > Math.log(1.1)) out.push(`The crude odds ratio, ignoring the strata, is ${crude.toPrecision(3)}: the strata change the answer by more than 10%, so they matter (confounding).`);
      if (bd !== null && bd < 0.05) out.push('The Breslow-Day test says the odds ratio is not the same in every stratum: look at the Each stratum tab before relying on the pooled value.');
      break;
    }
    case 'glmm': {
      const lr = n(values.lrP);
      out.push(values.family === 'poisson' ? 'A rate ratio above 1 means more events per unit of the predictor, for a typical subject.' : 'An odds ratio above 1 means higher odds of the outcome per unit of the predictor, for a typical subject (not averaged over subjects, which GEE gives).');
      if (lr !== null) out.push(lr < 0.05 ? 'Subjects differ in their baseline: the random intercepts are needed.' : 'Subjects hardly differ in their baseline; an ordinary regression would give similar answers.');
      break;
    }
    case 'partialcorr': {
      const r = n(values.partial);
      const r0 = n(values.r0);
      if (r !== null && r0 !== null) out.push(`The correlation is ${r0.toFixed(3)} on its own and ${r.toFixed(3)} after taking out the control variables.${Math.abs(r) < Math.abs(r0) - 0.1 ? ' Part of the link between the two runs through the variables you controlled for.' : ''}`);
      break;
    }
    case 'bioeq': {
      const ratio = n(values.ratio);
      const lo = n(values.lo);
      const hi = n(values.hi);
      const cv = n(values.cv);
      if (ratio !== null && lo !== null && hi !== null) {
        out.push(`${values.test} gives ${ratio.toFixed(1)}% of ${values.reference}, with 90% confidence between ${lo.toFixed(1)}% and ${hi.toFixed(1)}%.`);
        out.push(values.equivalent
          ? 'That interval lies inside the accepted limits, so the two count as equivalent.'
          : 'That interval goes outside the accepted limits, so the two do not count as equivalent on this data.');
      }
      if (cv !== null) out.push(`The ${values.design === 'parallel' ? 'CV' : 'within-subject CV'} is ${cv.toFixed(1)}%, which is what the size of the next study turns on.`);
      out.push('The interval, not the ratio on its own, is what decides: a ratio near 100% with a wide interval is not a pass.');
      break;
    }
    case 'survey': {
      const a = n(values.alpha);
      const om = n(values.omega);
      if (a !== null) out.push(`The ${values.items} questions hang together ${a < 0.6 ? 'poorly' : a < 0.7 ? 'only loosely' : a < 0.8 ? 'acceptably' : a < 0.9 ? 'well' : 'very closely'}: alpha ${a.toFixed(3)}${om !== null ? `, omega ${om.toFixed(3)}` : ''}, from ${values.people} people.`);
      if (a !== null && a > 0.95) out.push('An alpha above 0.95 often means some questions are near-duplicates, so the scale could be shortened.');
      if (values.weakest) out.push(`${values.weakest} agrees least with the rest; see its item-rest correlation and what alpha would be without it.`);
      break;
    }
    case 'pspline': {
      const sets = Array.isArray(values.sets) ? values.sets as Record<string, unknown>[] : [];
      const first = sets[0];
      if (first) {
        const edf = n(first.edf);
        out.push(`The curve for ${first.title} uses about ${edf !== null ? edf.toFixed(1) : '?'} effective parameters: that is how far it was allowed to bend before the cross-validation stopped it.`);
        const pk = n(first.peak);
        const half = n(first.half);
        if (pk !== null) out.push(`It is highest at X = ${pk.toPrecision(4)}${half !== null ? `, and halfway up at X = ${half.toPrecision(4)}` : ''}.`);
      }
      const bendy = Array.isArray(values.bendy) ? values.bendy : [];
      out.push(bendy.length
        ? `${bendy.join(', ')} really ${bendy.length === 1 ? 'does' : 'do'} bend: a straight line does not describe ${bendy.length === 1 ? 'it' : 'them'}.`
        : 'A straight line would have done as well, so the bend in the curve is not worth reading into.');
      out.push('There is no equation and no parameter here to carry to another experiment. Use a named model if you need one.');
      break;
    }
    case 'weighted': {
      const m = n(values.mean);
      const plain = n(values.plainMean);
      const shift = n(values.shift);
      if (m !== null) out.push(`The weighted mean is ${m.toPrecision(4)}${plain !== null ? `, against ${plain.toPrecision(4)} with every row counted once` : ''}.`);
      if (shift !== null && plain !== null && plain !== 0)
        out.push(Math.abs(shift / plain) > 0.02
          ? 'The weights move the answer enough to matter, so the weighted figure is the one to quote.'
          : 'The weights barely move the answer, which says the sample was close to the population already.');
      out.push(values.kind === 'frequency'
        ? 'These are frequency weights, so the sample counts as the weights added up and the error bars shrink with them.'
        : 'These are sampling weights, so the error bars are worked out from the rows actually collected, not from the population they stand for.');
      const eff = n(values.effective);
      if (eff !== null && values.rows && eff < 0.5 * Number(values.rows))
        out.push(`Only ${eff.toPrecision(3)} rows' worth of information is left once the weights are counted (out of ${values.rows}), so a few rows carry the estimate.`);
      const bp = n(values.biggestDiffP);
      if (values.biggestDiff && bp !== null)
        out.push(bp < 0.05
          ? `${values.biggestDiff} is the clearest difference between the weighted group means (P = ${bp < 1e-4 ? '< 0.0001' : bp.toPrecision(3)}).`
          : 'No pair of groups differs more than chance would explain once the weights are counted.');
      const sl = n(values.slope);
      if (sl !== null) out.push(`The weighted line has a slope of ${sl.toPrecision(4)}.`);
      break;
    }
    case 'irt': {
      const rel = n(values.reliability);
      out.push(`${values.items} questions were placed on one scale with ${values.people} people, under ${values.model === 'rasch' ? 'the Rasch model' : 'a two-parameter model'}.`);
      if (values.easiest && values.hardest) out.push(`${values.easiest} is the easiest question and ${values.hardest} the hardest; the curves show where each one tells the two kinds of candidate apart.`);
      const at = n(values.bestAt);
      if (at !== null) out.push(`The test measures most exactly around an ability of ${at.toFixed(2)}, so candidates far from there are measured less precisely.`);
      if (rel !== null) out.push(rel > 0.8 ? `It separates people well (reliability ${rel.toFixed(2)}).` : rel > 0.6 ? `It separates people fairly (reliability ${rel.toFixed(2)}); more questions would sharpen it.` : `It separates people poorly (reliability ${rel.toFixed(2)}): the scores are close to the measurement error.`);
      const mis = Array.isArray(values.misfit) ? values.misfit : [];
      if (mis.length) out.push(`${mis.join(', ')} ${mis.length === 1 ? 'does not behave' : 'do not behave'} as the model says (fit above 1.3), which usually means the question is measuring something else.`);
      const lp = n(values.lrP);
      if (lp !== null)
        out.push(lp < 0.05
          ? 'Letting each question separate people in its own way fits better than the Rasch model, so the two-parameter results are the ones to report.'
          : 'The Rasch model fits as well as the two-parameter one, so the simpler results can be reported.');
      const drop = Array.isArray(values.droppedItems) ? values.droppedItems : [];
      if (drop.length) out.push(`${drop.join(', ')} told nothing apart (everyone answered the same way) and ${drop.length === 1 ? 'was' : 'were'} left out.`);
      break;
    }
    case 'netmeta': {
      const treats = Array.isArray(values.treatments) ? values.treatments.length : 0;
      if (treats) out.push(`${treats} treatments were placed on one scale against ${values.reference}, using the direct comparisons and the indirect ones that run through a shared treatment.`);
      const scores = (values.pscore ?? {}) as Record<string, number | null>;
      if (values.best) out.push(`${values.best} comes out on top (P-score ${n(scores[String(values.best)])?.toFixed(2) ?? '-'}), which is a ranking, not proof that it beats each of the others.`);
      const tau = n(values.tau2);
      if (tau !== null) out.push(tau > 0 ? `The studies do not all tell the same story (tau² = ${tau.toPrecision(3)}), so the intervals are widened to allow for it.` : 'The studies agree closely enough that no extra spread was needed.');
      const ip = n(values.inconsistencyP);
      if (ip !== null)
        out.push(ip < 0.05
          ? `The direct and indirect evidence disagree (P = ${ip < 1e-4 ? '< 0.0001' : ip.toPrecision(3)}), so the ranking should not be trusted until that is explained${values.worstPair ? `; look first at ${values.worstPair}` : ''}.`
          : 'Direct and indirect evidence point the same way, which is what a network needs before its ranking means anything.');
      out.push('Multi-arm studies are entered as separate pairs here, so their comparisons are treated as independent.');
      break;
    }
    case 'rates': {
      const rate = n(values.rate);
      const per = n(values.per) ?? 1000;
      if (rate !== null) out.push(`The first group had ${values.cases} cases, a rate of ${rate.toPrecision(3)} per ${per.toLocaleString()} of person-time.`);
      const rr = n(values.rateRatio);
      const rp = n(values.rateRatioP);
      if (rr !== null && rp !== null)
        out.push(rp < 0.05
          ? `Its rate is ${rr > 1 ? `${rr.toPrecision(3)} times the` : `${(1 / rr).toPrecision(3)} times lower than the`} reference group's, and that difference is real (P = ${rp < 1e-4 ? '< 0.0001' : rp.toPrecision(3)}).`
          : `Its rate is ${rr.toPrecision(3)} times the reference group's, which chance could explain (P = ${rp.toPrecision(3)}).`);
      if (values.standardised) out.push('The standardised tab compares the groups as if they had the same make-up, which is the comparison to quote when the groups differ in age or sex.');
      const flagged = n(values.flagged);
      if (flagged !== null) out.push(flagged ? `${flagged} stretch${flagged === 1 ? '' : 'es'} of the record ran higher than the rest would lead you to expect.` : 'No stretch of the record ran higher than chance would explain.');
      break;
    }
    case 'circular': {
      const mean = n(values.mean);
      const R = n(values.R);
      const p = n(values.p);
      const unit = values.unit === 'hours' ? 'hours' : values.unit === 'days' ? 'days' : values.unit === 'radians' ? 'radians' : 'degrees';
      if (mean !== null) out.push(`The readings point towards ${mean.toPrecision(4)} ${unit} on average.`);
      if (R !== null) out.push(`They cluster ${R > 0.8 ? 'tightly' : R > 0.5 ? 'fairly tightly' : R > 0.25 ? 'loosely' : 'hardly at all'} around it (R = ${R.toFixed(3)}, where 1 is all in one spot and 0 is spread right round).`);
      if (p !== null) out.push(p < 0.05 ? `There is a real preferred direction (Rayleigh P = ${p < 1e-4 ? '< 0.0001' : p.toPrecision(3)}).` : `There is no evidence of a preferred direction (Rayleigh P = ${p.toPrecision(3)}); the readings could be spread evenly.`);
      const cp = n(values.compareP);
      if (cp !== null) out.push(cp < 0.05 ? `The groups point in different directions (P = ${cp < 1e-4 ? '< 0.0001' : cp.toPrecision(3)}).` : `The groups could all point the same way (P = ${cp.toPrecision(3)}).`);
      break;
    }
    case 'growth': {
      const lag = n(values.lag);
      const rate = n(values.rate);
      const dbl = n(values.doubling);
      const cap = n(values.capacity);
      const many = (n(values.cultures) ?? 1) > 1;
      if (lag !== null && rate !== null)
        out.push(`${many ? 'The first culture' : 'The culture'} sat still for about ${lag.toPrecision(3)} and then grew at up to ${rate.toPrecision(3)} a unit of time${dbl !== null && Number.isFinite(dbl) ? `, a doubling time of ${dbl.toPrecision(3)}` : ''}.`);
      if (cap !== null) out.push(`It levelled off at about ${cap.toPrecision(3)}.`);
      out.push(`The ${values.model} curve fitted best of the three, and every reading was used, not only the straight part.`);
      if (many) out.push('The last tab asks whether the cultures could share one rate, one lag or one ceiling.');
      break;
    }
    case 'diagnostic': {
      const se = n(values.sensitivity);
      const sp = n(values.specificity);
      if (se !== null && sp !== null) out.push(`The test finds ${(se * 100).toFixed(1)}% of the people who have the disease and clears ${(sp * 100).toFixed(1)}% of those who do not.`);
      const ppv = n(values.ppv);
      const prev = n(values.prevalence);
      if (ppv !== null && prev !== null) out.push(`${(prev * 100).toFixed(1)}% of these patients had the disease, so a positive result here meant disease ${(ppv * 100).toFixed(1)}% of the time.`);
      const at = n(values.atPrevalence);
      const ppvAt = n(values.ppvAt);
      if (at !== null && ppvAt !== null && prev !== null && Math.abs(at - prev) > 0.001)
        out.push(`Where the disease runs at ${(at * 100).toFixed(2)}%, the same test would be right about a positive result only ${(ppvAt * 100).toFixed(1)}% of the time.`);
      const lr = n(values.lrPlus);
      if (lr !== null) out.push(`A positive result is ${lr.toPrecision(3)} times as likely in someone with the disease as in someone without it${lr > 10 ? ', which is strong evidence' : lr > 5 ? ', which is useful' : ', which shifts the odds only a little'}.`);
      if (n(values.sensitivity2) !== null) out.push('The last tab compares the two tests on the patients they disagree about, which is where the information is.');
      break;
    }
    case 'penalized': {
      const kept = n(values.kept);
      const offered = n(values.offered);
      const names = Array.isArray(values.keptNames) ? (values.keptNames as string[]) : [];
      if (kept !== null && offered !== null)
        out.push(
          kept === 0
            ? `The penalty held every one of the ${offered} predictors at zero: none of them earns its place.`
            : `${kept} of the ${offered} predictors were kept${names.length ? `: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ' and others' : ''}` : ''}.`,
        );
      const ex = n(values.explained);
      if (ex !== null) out.push(`The fit explains ${(ex * 100).toFixed(1)}% of what there is to explain, at a penalty of ${(n(values.lambda) ?? 0).toPrecision(3)}.`);
      out.push('The coefficients are pulled towards zero on purpose, so they are smaller than an ordinary fit would give; read them as a ranking rather than as unbiased effects.');
      break;
    }
    case 'modelcheck': {
      const auc = n(values.auc);
      const acc = n(values.accuracy);
      const r2 = n(values.r2);
      if (auc !== null) out.push(`On rows it had not seen, the model separates ${values.positive} from the rest with an area under the ROC curve of ${auc.toFixed(3)}${auc > 0.8 ? ', which is strong' : auc > 0.7 ? ', which is fair' : ', which is weak'}.`);
      if (acc !== null && auc === null) out.push(`It calls ${acc.toFixed(1)}% of the held-out rows correctly.`);
      if (r2 !== null) out.push(`It explains ${(r2 * 100).toFixed(1)}% of the spread in rows it had not seen; the typical miss is ${(n(values.rmse) ?? 0).toPrecision(3)}.`);
      out.push(`These come from ${values.folds}-fold cross-validation${(n(values.repeats) ?? 1) > 1 ? `, repeated ${values.repeats} times` : ''}, so they are not flattered by the model having seen the answers.`);
      if (n(values.predicted)) out.push(`${values.predicted} row${n(values.predicted) === 1 ? '' : 's'} with no answer yet have been filled in on the last tab.`);
      break;
    }
    case 'acf': {
      const first = (values.acf as (number | null)[] | undefined)?.[0];
      const p0 = n(values.p);
      const band = n(values.band);
      if (typeof first === 'number' && band !== null) out.push(`One step apart, readings correlate ${first.toFixed(2)}; anything beyond ±${band.toFixed(2)} is more than chance.`);
      if (p0 !== null) out.push(p0 < 0.05
        ? 'The series carries memory, so treating the readings as independent would overstate how much you know.'
        : 'There is no memory worth speaking of: the readings behave like independent draws.');
      break;
    }
    case 'decompose': {
      const ts = n(values.trendStrength);
      const ss = n(values.seasonStrength);
      if (ts !== null && ss !== null) {
        out.push(`The trend accounts for ${(ts * 100).toFixed(0)}% of the movement and the season for ${(ss * 100).toFixed(0)}%, on a scale where 100% would be all of it.`);
        out.push(ss > 0.6 ? `The season of ${values.period} readings is the clearer of the two.` : 'The season is weak here, so the shape that repeats is not worth leaning on.');
      }
      break;
    }
    case 'changepoint': {
      const count = n(values.count);
      const where = (values.changes as (number | null)[] | undefined) ?? [];
      if (count === 0) out.push('The series stays at one level throughout: no change beat what the best of many splits would manage by chance.');
      else if (count !== null) out.push(`The series changed level ${count === 1 ? 'once' : `${count} times`}, at ${where.map((w) => (typeof w === 'number' ? String(w) : '?')).join(', ')}.`);
      break;
    }
    case 'forecast': {
      const f = (values.forecast as (number | null)[] | undefined) ?? [];
      const lo = (values.lo as (number | null)[] | undefined) ?? [];
      const hi = (values.hi as (number | null)[] | undefined) ?? [];
      const mape = n(values.mape);
      if (typeof f[0] === 'number') out.push(`The next reading is put at ${(f[0] as number).toPrecision(4)}${typeof lo[0] === 'number' && typeof hi[0] === 'number' ? `, between ${(lo[0] as number).toPrecision(4)} and ${(hi[0] as number).toPrecision(4)}` : ''}.`);
      if (mape !== null && Number.isFinite(mape)) out.push(`On the readings it has already seen, it misses by about ${mape.toFixed(1)}%.`);
      out.push('The interval covers the usual wobble, not the pattern itself changing, so treat a long forecast with care.');
      break;
    }
    case 'validation': {
      const slope = n(values.slope);
      const rec = n(values.recovery);
      const cv = n(values.repeatCV);
      const exp = n(values.expanded);
      const lof = n(values.lackOfFit);
      if (slope !== null) out.push(`The response rises by ${slope.toPrecision(4)} for each unit put in, with R² of ${(n(values.r2) ?? 0).toFixed(4)}.`);
      if (lof !== null) out.push(lof < 0.05
        ? `A straight line does not follow the data over this range (lack of fit P = ${lof.toPrecision(2)}): shorten the range or fit a curve.`
        : 'There is no sign of a curve: a straight line follows the data over this range.');
      if (rec !== null) out.push(`On average ${rec.toFixed(1)}% of what was put in comes back.`);
      if (cv !== null && exp !== null) out.push(`A repeat moves by about ${cv.toFixed(1)}%, and a reported result carries an expanded uncertainty of ${exp.toFixed(1)}% (k = 2).`);
      break;
    }
    case 'gagerr': {
      const rr = n(values.rr);
      const ndc = n(values.ndc);
      if (rr !== null) out.push(`The measuring system accounts for ${rr.toFixed(1)}% of the spread seen in this study, which is ${values.verdict}.`);
      if (ndc !== null) out.push(ndc >= 5
        ? `It can tell ${ndc} distinct groups of parts apart, which is enough to rank them.`
        : `It can tell only ${ndc} distinct group${ndc === 1 ? '' : 's'} of parts apart, so most of what you see is the measuring, not the parts.`);
      out.push('Repeatability is the same operator measuring again; reproducibility is the difference between operators.');
      break;
    }
    case 'shelflife': {
      const life = n(values.shelfLife);
      const batches = (values.batches as { name: string; life: number | null }[] | undefined) ?? [];
      out.push(life === null
        ? 'The measurement does not reach the limit inside the times searched, so no shelf life can be set from this data.'
        : `The shelf life is ${life.toPrecision(3)}: the point at which the confidence bound of the line meets the limit of ${values.limit}.`);
      out.push(values.pooled
        ? 'The batches behave alike, so one line was fitted to all of them.'
        : `The batches are not alike enough to pool, so the shortest, ${values.worst}, decides.`);
      if (batches.length > 1) out.push(`By batch: ${batches.map((b) => `${b.name} ${b.life === null ? 'no crossing' : b.life.toPrecision(3)}`).join(', ')}.`);
      out.push('The bound, not the line itself, is what sets the date, because the line is estimated from a few batches.');
      break;
    }
    case 'interim': {
      const b = (values.boundaries as (number | null)[] | undefined) ?? [];
      if (b.length) out.push(`With ${b.length} looks, the first needs Z of ${b[0]?.toFixed(2)} and the last ${b[b.length - 1]?.toFixed(2)}; a single test would need 1.96.`);
      out.push(values.stopAt ? `Look ${values.stopAt} crosses its boundary, so the study may stop there.` : 'No look given crosses its boundary, so the study carries on.');
      out.push('A study stopped early at the first crossing tends to overstate the effect, so the estimate from such a study should be read with that in mind.');
      break;
    }
    case 'pilotn': {
      const d = n(values.d);
      if (d !== null) out.push(`The pilot gives a standardised effect of ${d.toFixed(2)}.`);
      out.push(`Per group, the full study needs about ${values.n} on the pilot's own numbers, ${values.nSafe} once the uncertainty of the pilot's spread is allowed for, and ${values.nShrunk} if the real effect is four fifths of the pilot's.`);
      out.push('A pilot is too small to pin down either the effect or the spread, so the larger numbers are the safer plan.');
      break;
    }
    case 'ni':
    case 'nicurve': {
      const lo = n(values.lo);
      const hi = n(values.hi);
      const est = n(values.estimate ?? values.diff);
      if (est !== null && lo !== null && hi !== null) out.push(`The estimate is ${est.toPrecision(3)} (${lo.toPrecision(3)} to ${hi.toPrecision(3)}), against a margin of ${values.margin}.`);
      if (typeof values.verdict === 'string') out.push(values.verdict);
      out.push('A margin decides what counts as close enough, so it has to be set before the study from what would be an acceptable loss.');
      break;
    }
    case 'tvcox': {
      const terms = (values.terms as string[] | undefined) ?? [];
      const hrs = (values.hr as (number | null)[] | undefined) ?? [];
      const ps = (values.p as (number | null)[] | undefined) ?? [];
      out.push(`${values.rows ?? ''} periods of follow-up${values.subjects ? ` from ${values.subjects} subjects` : ''} carried ${values.events ?? ''} events.`);
      terms.forEach((t, i) => {
        const h = hrs[i];
        const pv = ps[i];
        if (typeof h === 'number') {
          out.push(`${t}: hazard ratio ${h.toPrecision(3)}${typeof pv === 'number' ? `, P = ${pv < 0.0001 ? '< 0.0001' : pv.toPrecision(3)}` : ''}. ${h < 1 ? 'The hazard is lower while this holds.' : 'The hazard is higher while this holds.'}`);
        }
      });
      out.push('A covariate that changes counts only from the moment it changes, so time spent before the change is credited to the state the subject was in then.');
      break;
    }
    case 'landmark': {
      const levels = (values.levels as string[] | undefined) ?? [];
      const p = n(values.p);
      out.push(`The clock was restarted at ${values.landmark}. ${values.kept} subjects were still being followed then and ${values.dropped} were not, so those ${values.dropped} take no part.`);
      if (p !== null && levels.length === 2) {
        const hr = n(values.hr);
        out.push(p < 0.05 ? `From the landmark, ${levels[1]} and ${levels[0]} differ (P = ${p < 0.0001 ? '< 0.0001' : p.toPrecision(3)}${hr !== null ? `, hazard ratio ${hr.toPrecision(3)}` : ''}).` : `From the landmark the two groups do not clearly differ (P = ${p.toPrecision(3)}).`);
      }
      out.push('Splitting by a status reached during follow-up without a landmark would have flattered that status, because reaching it takes time that only the longer survivors have.');
      break;
    }
    case 'tdroc': {
      const aucs = (values.auc as { time: number; auc: number | null }[] | undefined) ?? [];
      const best = values.best as { time?: number; auc?: number | null } | undefined;
      if (aucs.length) out.push(`The area under the curve is ${aucs.map((a) => `${a.auc === null ? '?' : a.auc.toFixed(3)} by ${a.time}`).join(', ')}.`);
      if (best && typeof best.auc === 'number') {
        out.push(best.auc > 0.7 ? `The marker separates the two groups best at ${best.time}, where the area is ${best.auc.toFixed(3)}: a clear signal.` : best.auc > 0.6 ? `The marker carries some information (best area ${best.auc.toFixed(3)}), but not enough to decide on its own.` : 'The marker is close to no better than a coin at these times.');
      }
      out.push('Subjects whose follow-up ended before the time asked about are allowed for by weighting, not dropped.');
      break;
    }
    case 'propensity': {
      const bad0 = Number(values.badBefore ?? 0);
      const bad1 = Number(values.badAfter ?? 0);
      const matched = values.method === 'match';
      out.push(
        `The two groups started out different in ${bad0} of the background variable${bad0 === 1 ? '' : 's'} you gave. After ${matched ? 'matching' : 'weighting'}, ${bad1 === 0 ? 'none is still out of balance' : `${bad1} ${bad1 === 1 ? 'is' : 'are'} still out of balance`}.`,
      );
      if (matched && Number(values.unmatched ?? 0) > 0) {
        out.push(`${values.unmatched} treated row${Number(values.unmatched) === 1 ? '' : 's'} had no comparable control and had to be dropped, so the answer is about the treated rows that could be matched.`);
      }
      const eff = values.effect as { diff?: number | null; lo?: number | null; hi?: number | null; p?: number | null } | undefined;
      if (eff && typeof eff.diff === 'number') {
        out.push(
          `In the balanced sample the ${values.treated} group is ${Math.abs(eff.diff).toPrecision(3)} ${eff.diff >= 0 ? 'above' : 'below'} ${values.control}` +
            (typeof eff.lo === 'number' && typeof eff.hi === 'number' ? ` (95% CI ${eff.lo.toPrecision(3)} to ${eff.hi.toPrecision(3)})` : '') +
            `${typeof eff.p === 'number' ? `, P = ${eff.p < 0.0001 ? '< 0.0001' : eff.p.toPrecision(3)}` : ''}.`,
        );
      }
      out.push('Balance can only be reached in the variables you measured. A difference that is really caused by something you did not record is still there afterwards, so this is not the same as a randomised trial.');
      break;
    }
    case 'mmrm': {
      const miss = Number(values.missing ?? 0);
      const comps = (values.comparisons as { group: string; time: string; diff: number | null; p: number | null }[] | undefined) ?? [];
      const hits = comps.filter((c) => c.p !== null && c.p < 0.05);
      out.push(`${values.subjects ?? ''} subjects were followed over ${((values.times as string[]) ?? []).length} visits${miss ? `, with ${miss} reading${miss === 1 ? '' : 's'} missing` : ''}. No value was filled in: each subject contributes the visits it has.`);
      if (comps.length) out.push(hits.length ? `The groups differ at ${hits.map((c) => `${c.time} (${c.group})`).join(', ')}.` : 'No visit shows a clear difference between the groups.');
      break;
    }
    case 'pk': {
      const names = (values.subjects as string[] | undefined) ?? [];
      const pk = (values.pk as Record<string, Record<string, number | null>> | undefined) ?? {};
      const halves = names.map((s) => pk[s]?.halfLife).filter((v): v is number => typeof v === 'number');
      const extrap = names.map((s) => pk[s]?.extrap).filter((v): v is number => typeof v === 'number');
      if (halves.length) out.push(`The half-life is ${halves.length === 1 ? halves[0].toPrecision(3) : `${Math.min(...halves).toPrecision(3)} to ${Math.max(...halves).toPrecision(3)}`} across ${names.length} subject${names.length === 1 ? '' : 's'}, taken from the straight part of the tail on a log scale.`);
      const far = extrap.filter((v) => v > 20);
      if (far.length) out.push(`${far.length} subject${far.length === 1 ? ' has' : 's have'} more than a fifth of the area extrapolated past the last sample, so the AUC to infinity rests heavily on the tail. Sampling for longer would firm it up.`);
      break;
    }
    case 'lod': {
      const lod = n(values.lod);
      const loq = n(values.loq);
      if (lod !== null && loq !== null) out.push(`Anything below ${lod.toPrecision(3)} cannot be told from a blank, and below ${loq.toPrecision(3)} the number is too uncertain to report as a measurement. Report results under the lower figure as "not detected" and between the two as "below the limit of quantification".`);
      break;
    }
    case 'qc': {
      const levels = (values.levels as Record<string, { flagged?: number; cv?: number | null; n?: number }> | undefined) ?? {};
      for (const [name, v] of Object.entries(levels)) {
        const cv = n(v.cv);
        out.push(`${name}: ${v.n ?? 0} readings, CV ${cv === null ? '—' : `${cv.toFixed(2)}%`}, ${v.flagged ? `${v.flagged} breaking a rule` : 'none breaking a rule'}.`);
      }
      if (Object.values(levels).some((v) => (v.flagged ?? 0) > 0)) out.push('A reading that breaks a rule is a reason to look at the run, not by itself proof that the method is wrong: 1-2s goes off by chance about one time in twenty.');
      break;
    }
    case 'f2': {
      const f2 = n(values.f2);
      if (f2 !== null) out.push(`f2 is ${f2.toFixed(1)}. Fifty or more is taken as alike; the further above fifty, the closer the two profiles are. f2 says nothing about which batch releases faster, so look at the table as well.`);
      break;
    }
    case 'tree': {
      const task = String(values.task ?? 'class');
      const imp = (values.importance as { name: string; share: number | null }[] | undefined) ?? [];
      const top = imp.filter((i) => (i.share ?? 0) >= 5).slice(0, 3).map((i) => i.name);
      if (task === 'class') {
        const cv = n(values.cvAccuracy);
        const fit = n(values.accuracy);
        if (fit !== null) out.push(`The tree puts ${fit.toFixed(1)}% of the rows it learned from in the right group${cv !== null ? `, and ${cv.toFixed(1)}% of rows it had not seen` : ''}. The second figure is the honest one: a deep tree can learn the rows it was given almost perfectly and still do poorly on new ones.`);
      } else {
        const r2 = n(values.r2);
        const cv = n(values.cvR2);
        if (r2 !== null) out.push(`The tree explains ${(r2 * 100).toFixed(1)}% of the spread in the rows it learned from${cv !== null ? `, and ${(cv * 100).toFixed(1)}% of rows it had not seen` : ''}.`);
      }
      if (top.length) out.push(`It leaned mostly on ${top.join(', ')}. A tree reads as rules, so follow the branches from the top to see what it does with a row.`);
      const preds = (values.predictions as unknown[] | undefined) ?? [];
      if (preds.length) out.push(`${preds.length} row${preds.length === 1 ? ' has' : 's have'} no value yet, and the tree's guess for ${preds.length === 1 ? 'it is' : 'them is'} in the last tab.`);
      break;
    }
    case 'forest': {
      const task = String(values.task ?? 'class');
      const imp = (values.importance as { name: string; share: number | null }[] | undefined) ?? [];
      const top = imp.slice(0, 3).map((i) => i.name);
      if (task === 'class') {
        const oob = n(values.oobAccuracy);
        const base = n(values.baseline);
        if (oob !== null) out.push(`Scored only on rows each tree had not seen, the forest is right ${oob.toFixed(1)}% of the time${base !== null ? `, against ${base.toFixed(1)}% for always naming the commonest group` : ''}.`);
      } else {
        const r2 = n(values.oobR2);
        if (r2 !== null) out.push(`Scored only on rows each tree had not seen, the forest explains ${(r2 * 100).toFixed(1)}% of the spread.`);
      }
      if (top.length) out.push(`${top.join(', ')} carried the most weight. A forest usually predicts better than one tree, but it cannot be read as a set of rules, so use the single tree when you need to explain the decision.`);
      break;
    }
    case 'bmd': {
      const bmd = n(values.bmd);
      const bmdl = n(values.bmdl);
      const noel = n(values.noel);
      if (bmd !== null) out.push(`The benchmark dose is ${bmd.toPrecision(3)}${bmdl !== null ? `, and the lower confidence limit is ${bmdl.toPrecision(3)}` : ''}. The lower limit is the figure usually carried forward, because it allows for the uncertainty in the curve.`);
      if (noel !== null) out.push(`The highest dose tested that does not differ from the control is ${noel}. That figure can only be a dose you used, so it moves with the doses and the number of animals or wells; the benchmark dose uses the whole curve.`);
      break;
    }
    case 'batchfix': {
      const share = n(values.share);
      const pr = n(values.pRaw);
      const pa = n(values.pAdj);
      if (share !== null) out.push(`The batch accounts for about ${share.toFixed(0)}% of the spread in the readings.`);
      if (pr !== null && pa !== null) out.push(`Comparing the groups gives P = ${pr.toPrecision(3)} on the readings as they are and P = ${pa.toPrecision(3)} once the batch is taken out.${pa < pr / 2 ? ' The batch was hiding part of the difference.' : ''}`);
      out.push('The corrected values are in the results, ready to graph; keep the raw readings as well.');
      break;
    }
    case 'modelcomp':
      out.push(`The model with the lowest AICc is ${String(values.best ?? '')}. Models within 2 AICc units of it are about as well supported; Akaike weights give the chance each one is the best of those compared.`);
      break;
    case 'blot': {
      const t = values.test as { p: number | null; kind: string } | null | undefined;
      out.push(`Each lane's target band was divided by its loading control band, then by the mean of the ${String(values.control ?? 'control')} lanes on the same blot, so ${String(values.control ?? 'control')} averages 1.`);
      if (t && typeof t.p === 'number') out.push(t.p < 0.05 ? `The groups differ (P ${t.p < 0.0001 ? '< 0.0001' : `= ${t.p.toPrecision(2)}`}); see the comparisons for which groups differ from the control.` : `The groups do not differ clearly (P = ${t.p.toPrecision(2)}). Blots often need more biological repeats than lanes suggest.`);
      for (const nt of (values.notes as string[] | undefined) ?? []) out.push(nt);
      break;
    }
    case 'viability': {
      const ic = (values.ic50 as Record<string, number | null> | undefined) ?? {};
      const names = Object.keys(ic);
      if (names.length) out.push(`IC50: ${names.map((k) => `${k} ${typeof ic[k] === 'number' ? (ic[k] as number).toPrecision(3) : '–'}`).join(', ')}. The IC50 is the concentration halfway between the curve's top and bottom.`);
      const t = values.test as { p: number | null } | null | undefined;
      if (t && typeof t.p === 'number') out.push(t.p < 0.05 ? `The IC50s differ (P ${t.p < 0.0001 ? '< 0.0001' : `= ${t.p.toPrecision(2)}`}, extra sum-of-squares F test).` : `The data don't show that the IC50s differ (P = ${t.p.toPrecision(2)}).`);
      out.push('Check the Note column: an IC50 outside the tested doses is a guess from the curve, not a measurement.');
      break;
    }
    case 'kinetics': {
      const pr = (values.params as Record<string, number | null> | undefined) ?? {};
      const best = String(values.best ?? 'mm');
      if (best === 'mm') out.push(`Vmax ${typeof pr.Vmax === 'number' ? pr.Vmax.toPrecision(3) : '–'} and Km ${typeof pr.Km === 'number' ? pr.Km.toPrecision(3) : '–'}: Km is the substrate concentration that gives half of Vmax.`);
      else out.push(`${best.charAt(0).toUpperCase() + best.slice(1)} inhibition fits best by AICc (see the Akaike weights for how sure that is). Ki is the inhibitor concentration that halves the enzyme's affinity or capacity.`);
      out.push('The double-reciprocal plot is only for looking at the pattern; the values come from fitting the rates directly.');
      break;
    }
    case 'emmeans': {
      const cs = (values.contrasts as { name: string; p: number | null }[] | undefined) ?? [];
      const sig = cs.filter((c) => typeof c.p === 'number' && c.p < 0.05);
      out.push(`Adjusted means are what each ${String(values.focus ?? 'group')} would average if the groups were alike in everything else in the model.${values.mixed ? ' Repeated readings of a subject share that subject\'s own level (random intercept).' : ''}`);
      out.push(sig.length ? `${sig.length} of ${cs.length} contrasts differ after adjusting P for multiple comparisons: ${sig.slice(0, 4).map((c) => c.name).join('; ')}${sig.length > 4 ? '…' : ''}.` : `None of the ${cs.length} contrasts differs clearly after adjusting P for multiple comparisons.`);
      break;
    }
    case 'timecourse': {
      const t = values.test as { p: number | null } | null | undefined;
      out.push(`Each subject's readings were turned into ${values.mode === 'percent' ? 'percent change' : values.mode === 'none' ? 'plain readings' : 'change'} from its own baseline; the area under that curve sums the whole response, the peak gives its size and the time of the peak its speed.`);
      if (t && typeof t.p === 'number') out.push(t.p < 0.05 ? `The groups differ in area under the curve (P ${t.p < 0.0001 ? '< 0.0001' : `= ${t.p.toPrecision(2)}`}).` : `The groups don't differ clearly in area under the curve (P = ${t.p.toPrecision(2)}).`);
      break;
    }
    case 'combo': {
      const v = values as { bliss?: number | null; ci?: number | null; verdict?: string; best?: { a: number; b: number; score: number } | null; names?: string[] };
      const n = v.names ?? ['the first drug', 'the second drug'];
      if (typeof v.bliss === 'number')
        out.push(
          v.bliss >= 10
            ? `Together, ${n[0]} and ${n[1]} kill more cells than their separate effects predict (Bliss score ${v.bliss.toFixed(1)}): that is synergy.`
            : v.bliss <= -10
              ? `Together, ${n[0]} and ${n[1]} do less than their separate effects predict (Bliss score ${v.bliss.toFixed(1)}): that is antagonism.`
              : `The two drugs simply add up (Bliss score ${v.bliss.toFixed(1)}, between −10 and 10).`,
        );
      if (typeof v.ci === 'number') out.push(`The Loewe combination index is ${v.ci.toFixed(2)}; below 1 means less drug is needed together than apart.`);
      if (v.best) out.push(`The strongest spot is ${v.best.a} of ${n[0]} with ${v.best.b} of ${n[1]}.`);
      out.push('Bliss, HSA, Loewe and ZIP ask different questions, so they can disagree. Report the one your field uses and say which it is.');
      break;
    }
    case 'clonogenic': {
      const f = (values.fits as Record<string, { sf2?: number | null; d10?: number | null } | null> | undefined) ?? {};
      for (const [g, v] of Object.entries(f)) if (v && typeof v.sf2 === 'number') out.push(`${g}: ${(v.sf2 * 100).toFixed(1)}% of the cells still form colonies after 2 units of dose${typeof v.d10 === 'number' ? `, and ${v.d10.toFixed(2)} leaves 10%` : ''}.`);
      out.push('Surviving fractions are worked out against the untreated plates of the same experiment, so plating efficiency does not blur the curve.');
      break;
    }
    case 'scratch': {
      const t = values.test as { p: number | null } | null | undefined;
      out.push("Each well is measured against its own wound at time 0, so wounds of different size can still be compared.");
      if (t && typeof t.p === 'number') out.push(t.p < 0.05 ? `The groups close at different speeds (P ${t.p < 0.0001 ? '< 0.0001' : `= ${t.p.toPrecision(2)}`}).` : `The groups close at much the same speed (P = ${t.p.toPrecision(2)}).`);
      out.push('Wells, not images, are the repeats here, so N is the number of wells.');
      break;
    }
    case 'particles': {
      const t = values.test as { p: number | null } | null | undefined;
      out.push(values.mode === 'summary' ? 'Each row was read as one image with its particle count.' : 'Each row was read as one particle and counted per image (the part of Label before ":" names the image).');
      if (t && typeof t.p === 'number') out.push(t.p < 0.05 ? `The groups differ in particles per image (P ${t.p < 0.0001 ? '< 0.0001' : `= ${t.p.toPrecision(2)}`}).` : `The groups don't differ clearly in particles per image (P = ${t.p.toPrecision(2)}).`);
      out.push('Images, not particles, are the repeats here, so N is the number of images.');
      break;
    }
    case 'protein': {
      const samples = (values.samples as { volume: number | null; note: string }[] | undefined) ?? [];
      const bad = samples.filter((x) => x.note).length;
      out.push(`The standard curve fits with R² ${typeof values.r2 === 'number' ? values.r2.toFixed(4) : '–'}. The last columns give the µL of each sample, and of buffer, for ${String(values.targetUg)} µg in a ${String(values.laneVolume)} µL lane.`);
      if (bad) out.push(`${bad} sample${bad === 1 ? ' has' : 's have'} a note: outside the standards, or too dilute to fit the lane. Dilute less, or concentrate, and measure again.`);
      break;
    }
    case 'elisa': {
      const samples = (values.samples as { conc: number | null; note: string }[] | undefined) ?? [];
      const out_ = samples.filter((x) => x.conc === null).length;
      const r2 = Object.values((values.r2 as Record<string, number | null>) ?? {}).filter((v): v is number => typeof v === 'number');
      if (r2.length) out.push(`The standard curve${r2.length > 1 ? 's fit' : ' fits'} with R² ${r2.map((v) => v.toFixed(4)).join(', ')}. Check the Standards tab: back-calculated standards between 80% and 120% recovery show the curve reads concentrations well.`);
      out.push(`${samples.length - out_} of ${samples.length} samples fall within the standards and got a concentration${out_ ? `; ${out_} fell outside and are flagged instead of guessed. Dilute or concentrate those and run them again` : ''}.`);
      const t = values.test as { p: number | null; kind: string } | null | undefined;
      if (t && typeof t.p === 'number') out.push(t.p < 0.05 ? `The groups differ (P ${t.p < 0.0001 ? '< 0.0001' : `= ${t.p.toPrecision(2)}`}, ${t.kind === 't' ? "Welch's t test" : 'one-way ANOVA'}).` : `The groups do not differ clearly (P = ${t.p.toPrecision(2)}).`);
      break;
    }
    case 'parsurv':
      out.push(`The ${String(values.best ?? '')} shape has the lowest AIC of the four.`.replace('loglogistic', 'log-logistic').replace('lognormal', 'log-normal'));
      out.push('A time ratio of 2 means that group takes twice as long to reach the same share of events.');
      break;
    case 'lda': {
      const a = n(values.accuracy);
      const c = n(values.accuracyLoo);
      if (a !== null && c !== null) out.push(`${(a * 100).toFixed(0)}% of rows are sorted into their own group, ${(c * 100).toFixed(0)}% when each row is left out of the fit (the fairer figure).`);
      out.push(verdict(n(values.p), alpha, 'the variables separate the groups', 'the data do not show that the variables separate the groups'));
      break;
    }
    case 'factor': {
      const k = n(values.kmo);
      if (k !== null) out.push(k >= 0.6 ? `KMO = ${k.toFixed(2)}: the variables share enough to look for factors.` : `KMO = ${k.toFixed(2)} is low: the variables may not share enough for factor analysis.`);
      out.push('Loadings above about 0.4 show which variables belong to each factor. Name each factor from what its variables have in common.');
      break;
    }
    case 'schild': {
      const s = n(values.slope);
      const pa2 = n(values.pA2);
      if (pa2 !== null) out.push(`pA2 = ${pa2.toFixed(2)}: the antagonist concentration that doubles the agonist EC50 is 10^-${pa2.toFixed(2)} M.`);
      if (s !== null) out.push(Math.abs(s - 1) < 0.2 ? 'The Schild slope is close to 1, as expected for a competitive antagonist; then pA2 estimates pKB.' : 'The Schild slope is far from 1, so the antagonism may not be simple and competitive; treat pA2 as descriptive.');
      break;
    }
    case 'survival':
      out.push(verdict(n(values.logrankP), alpha, 'the survival curves differ', 'the data do not show that the survival curves differ'));
      out.push('The hazard ratio compares the rate of events; 1 means no difference.');
      break;
    case 'normality':
      out.push('A small P value means the values are unlikely to come from a Gaussian distribution. With small samples these tests have little power, and with very large samples they flag trivial departures.');
      break;
    case 'descriptive':
      out.push('SD describes the scatter of the values; SEM and the confidence interval describe how precisely the mean is known.');
      break;
    default:
      if (p !== null) out.push(verdict(p, alpha, 'the result is unlikely to be due to chance alone', 'the data do not show a clear effect'));
  }
  return out.filter((s): s is string => !!s);
}
