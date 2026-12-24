// 0.33: write out an analysis as an R script, so the same numbers can be checked in R.
//
// The script carries the data as a data frame, so it runs on its own with nothing to import, and
// then the nearest R equivalent of the analysis. Where R needs a package the line says which one.

import type { Analysis, DataSet, DataTable, Project } from './types';
import { isExcluded, subTitles } from './table';

/** A name R will accept: letters, digits and dots, never starting with a digit. */
export function rName(title: string, used: Set<string> = new Set()): string {
  let base = (title || 'V').replace(/[^A-Za-z0-9._]+/g, '.').replace(/^\.+/, '');
  if (!base || /^[0-9._]/.test(base)) base = `V.${base}`;
  base = base.replace(/\.+$/, '') || 'V';
  let out = base;
  let k = 2;
  while (used.has(out)) out = `${base}.${k++}`;
  used.add(out);
  return out;
}

const rNum = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? 'NA' : String(v));
const rStr = (v: string | null | undefined) => (v === null || v === undefined ? 'NA' : `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);

function wrap(name: string, cells: string[]): string {
  const body = cells.join(', ');
  if (body.length <= 100) return `  ${name} = c(${body}),`;
  const lines: string[] = [];
  let cur = '    ';
  for (const c of cells) {
    if (cur.length + c.length > 100) {
      lines.push(cur.trimEnd());
      cur = '    ';
    }
    cur += `${c}, `;
  }
  lines.push(cur.replace(/, $/, ''));
  return `  ${name} = c(\n${lines.join('\n')}\n  ),`;
}

/** The table as a long data frame when it has groups, or a wide one for XY and many-variables tables. */
export function dataFrameCode(table: DataTable): { code: string; columns: string[]; long: boolean } {
  const used = new Set<string>(['df', 'fit', 'res']);
  const nSub = Math.max(1, ...table.dataSets.map((d) => d.sub.length));
  const wide = table.kind === 'xy' || table.kind === 'multivar' || table.kind === 'survival' || nSub > 1 === false;
  const lines: string[] = ['df <- data.frame('];
  const columns: string[] = [];
  const long = table.kind === 'column' || table.kind === 'grouped' || table.kind === 'nested';
  if (long) {
    // One row per value: a column of numbers and a column of group names, which is what R wants.
    const values: string[] = [];
    const groups: string[] = [];
    const reps: string[] = [];
    table.dataSets.forEach((ds) => {
      ds.sub.forEach((col, s) => {
        col.forEach((v, r) => {
          if (v === null || v === undefined || isExcluded(ds, s, r)) return;
          values.push(rNum(v));
          groups.push(rStr(ds.title));
          reps.push(String(s + 1));
        });
      });
    });
    const vn = rName('Value', used);
    const gn = rName('Group', used);
    lines.push(wrap(vn, values));
    lines.push(wrap(gn, groups));
    columns.push(vn, gn);
    if (nSub > 1) {
      const rn = rName('Replicate', used);
      lines.push(wrap(rn, reps));
      columns.push(rn);
    }
  } else {
    if (table.kind === 'xy' || table.kind === 'survival') {
      const xn = rName(table.xTitle ?? 'X', used);
      lines.push(wrap(xn, (table.x ?? []).slice(0, table.rowCount).map(rNum)));
      columns.push(xn);
    }
    table.dataSets.forEach((ds: DataSet) => {
      const titles = subTitles(table.yFormat, table.replicates ?? 1);
      ds.sub.forEach((col, s) => {
        const name = rName(nSub > 1 ? `${ds.title} ${titles[s] ?? s + 1}` : ds.title, used);
        const text = ds.text;
        const cells = Array.from({ length: table.rowCount }, (_, r) => {
          if (isExcluded(ds, s, r)) return 'NA';
          const t = text && s === 0 ? text[r] : null;
          if (t !== null && t !== undefined && t !== '') return rStr(t);
          return rNum(col[r]);
        });
        lines.push(wrap(name, cells));
        columns.push(name);
      });
    });
  }
  const code = `${lines.join('\n').replace(/,$/, '')}\n, stringsAsFactors = FALSE)`;
  return { code: wide || long ? code : code, columns, long };
}

/** The lines of R that run the analysis itself. */
export function analysisCode(type: string, columns: string[], long: boolean, params: Record<string, unknown> = {}): string[] {
  const v = columns[0] ?? 'Value';
  const g = long ? columns[1] ?? 'Group' : columns[1] ?? 'X';
  const second = columns[1] ?? 'Y';
  switch (type) {
    case 'descriptive':
      return ['summary(df)', 'sapply(Filter(is.numeric, df), function(x) c(n = sum(!is.na(x)), mean = mean(x, na.rm = TRUE), sd = sd(x, na.rm = TRUE)))'];
    case 'ttest.unpaired':
      return long ? [`t.test(${v} ~ ${g}, data = df, var.equal = ${params.welch === false ? 'TRUE' : 'FALSE'})`] : [`t.test(df$${v}, df$${second})`];
    case 'ttest':
      return long ? [`t.test(${v} ~ ${g}, data = df, paired = TRUE)`] : [`t.test(df$${v}, df$${second}, paired = TRUE)`];
    case 'onesample':
      return [`t.test(df$${v}, mu = ${Number(params.mu ?? 0)})`];
    case 'anova1':
      return [`fit <- aov(${v} ~ ${g}, data = df)`, 'summary(fit)', 'TukeyHSD(fit)'];
    case 'anova2':
      return [`fit <- aov(${v} ~ ${g} * ${columns[2] ?? 'Replicate'}, data = df)`, 'summary(fit)'];
    case 'srh':
    case 'multit':
      return [`kruskal.test(${v} ~ ${g}, data = df)`, `pairwise.wilcox.test(df$${v}, df$${g}, p.adjust.method = "holm")`];
    case 'normality':
      return [`shapiro.test(df$${v})`, `qqnorm(df$${v}); qqline(df$${v})`];
    case 'outliers':
      return [`boxplot.stats(df$${v})$out`];
    case 'linreg':
      return [`fit <- lm(${second} ~ ${v}, data = df)`, 'summary(fit)', 'confint(fit)', 'plot(fit)'];
    case 'mlr':
      return [`fit <- lm(${columns[columns.length - 1]} ~ ., data = df)`, 'summary(fit)', 'confint(fit)'];
    case 'correlation':
      return [`cor.test(df$${v}, df$${second}, method = "${params.spearman ? 'spearman' : 'pearson'}")`];
    case 'corrMatrix':
      return ['round(cor(Filter(is.numeric, df), use = "pairwise.complete.obs"), 3)'];
    case 'logistic':
    case 'mlogistic':
      return [`fit <- glm(${columns[columns.length - 1]} ~ ., data = df, family = binomial)`, 'summary(fit)', 'exp(cbind(OR = coef(fit), confint(fit)))'];
    case 'poisson':
      return [`fit <- glm(${columns[columns.length - 1]} ~ ., data = df, family = poisson)`, 'summary(fit)', 'exp(cbind(RR = coef(fit), confint(fit)))'];
    case 'survival':
    case 'mvSurvival':
      return ['library(survival)', `fit <- survfit(Surv(${v}, ${second}) ~ 1, data = df)`, 'summary(fit)', 'plot(fit)'];
    case 'cox':
    case 'tvcox':
      return ['library(survival)', `fit <- coxph(Surv(${v}, ${second}) ~ ., data = df)`, 'summary(fit)', 'cox.zph(fit)'];
    case 'contingency':
      return ['tab <- as.matrix(df[sapply(df, is.numeric)])', 'chisq.test(tab)', 'fisher.test(tab)'];
    case 'roc':
      return ['library(pROC)', `roc(df$${g}, df$${v}, ci = TRUE)`];
    case 'blandAltman':
      return [`d <- df$${v} - df$${second}`, `m <- (df$${v} + df$${second}) / 2`, 'c(bias = mean(d, na.rm = TRUE), lower = mean(d, na.rm = TRUE) - 1.96 * sd(d, na.rm = TRUE), upper = mean(d, na.rm = TRUE) + 1.96 * sd(d, na.rm = TRUE))', 'plot(m, d)'];
    case 'nonlin':
    case 'mvNonlin':
      return [`fit <- nls(${second} ~ bottom + (top - bottom) / (1 + 10^((logEC50 - log10(${v})) * hill)), data = df,`,
              '           start = list(bottom = min(df[[2]], na.rm = TRUE), top = max(df[[2]], na.rm = TRUE), logEC50 = 0, hill = 1))',
              'summary(fit)', 'confint(fit)'];
    case 'kmeans':
      return [`set.seed(1)`, `fit <- kmeans(scale(Filter(is.numeric, df)), centers = ${Number(params.k ?? 3)})`, 'fit$centers', 'table(fit$cluster)'];
    case 'hclust':
      return ['d <- dist(scale(Filter(is.numeric, df)))', 'fit <- hclust(d, method = "ward.D2")', 'plot(fit)'];
    case 'pca':
      return ['fit <- prcomp(Filter(is.numeric, df), scale. = TRUE)', 'summary(fit)', 'fit$rotation', 'biplot(fit)'];
    case 'lmm':
    case 'glmm':
      return ['library(lme4)', `fit <- lmer(${v} ~ ${g} + (1 | ${columns[2] ?? 'Subject'}), data = df)`, 'summary(fit)', 'confint(fit)'];
    case 'gee':
      return ['library(geepack)', `fit <- geeglm(${v} ~ ${g}, id = ${columns[2] ?? 'Subject'}, data = df, corstr = "exchangeable")`, 'summary(fit)'];
    case 'meta':
      return ['library(meta)', `fit <- metagen(TE = df$${v}, seTE = df$${second}, sm = "SMD")`, 'summary(fit)', 'forest(fit)'];
    case 'metareg':
      return ['library(metafor)', `fit <- rma(yi = df$${v}, sei = df$${second}, mods = ~ df[[3]], method = "REML")`, 'summary(fit)'];
    case 'mediation':
    case 'pathmodel':
      return ['library(lavaan)', 'model <- "', '  # one line per arrow, for example:', `  ${columns[1] ?? 'M'} ~ a * ${columns[0] ?? 'X'}`,
              `  ${columns[columns.length - 1] ?? 'Y'} ~ b * ${columns[1] ?? 'M'} + c * ${columns[0] ?? 'X'}`, '  indirect := a * b', '  total := c + a * b', '"',
              'fit <- sem(model, data = df, se = "bootstrap", bootstrap = 2000)', 'summary(fit, ci = TRUE)'];
    case 'did':
      return ['library(sandwich); library(lmtest)',
              `fit <- lm(${v} ~ ${g} * after, data = transform(df, after = as.numeric(df[[3]] >= ${Number(params.start ?? 0)})))`,
              'coeftest(fit, vcov = vcovCL, cluster = ~ df[[4]])'];
    case 'its':
      return ['library(sandwich); library(lmtest)',
              `start <- ${Number(params.start ?? 0)}`,
              `fit <- lm(${second} ~ I(${v} - start) + I(${v} >= start) + I(pmax(${v} - start, 0)), data = df)`,
              'coeftest(fit, vcov = NeweyWest(fit))'];
    case 'dca':
      return ['library(dcurves)', `dca(${columns[0]} ~ ${columns[1]}, data = df, thresholds = seq(0.01, 0.5, by = 0.01))`];
    case 'refint':
      return ['library(referenceIntervals)', `refLimit(df$${v}, RI = "n")`];
    case 'clogit':
      return ['library(survival)', `clogit(${columns[1]} ~ ${columns[2]} + strata(${columns[0]}), data = df)`];
    case 'multinom':
      return ['library(nnet)', `fit <- multinom(${columns[0]} ~ ., data = df)`, 'summary(fit)', 'exp(coef(fit))'];
    case 'quantreg':
      return ['library(quantreg)', `summary(rq(${second} ~ ${v}, tau = 0.5, data = df))`];
    case 'kappa':
    case 'fleiss':
      return ['library(irr)', 'kappam.fleiss(df)'];
    case 'icc':
      return ['library(irr)', 'icc(Filter(is.numeric, df), model = "twoway", type = "agreement")'];
    case 'cronbach':
      return ['library(psych)', 'alpha(Filter(is.numeric, df))'];
    case 'acf':
      return [`acf(df$${second}, main = "")`, `Box.test(df$${second}, lag = 10, type = "Ljung-Box")`];
    case 'decompose':
      return [`s <- ts(df$${second}, frequency = ${Number(params.period ?? 12)})`, 'plot(stl(s, s.window = "periodic"))'];
    case 'forecast':
      return ['library(forecast)', `s <- ts(df$${second}, frequency = ${Number(params.period ?? 12)})`, 'plot(forecast(ets(s)))'];
    default:
      return [`# Graph stat's "${type}" has no one-line equivalent in base R.`,
              '# The data frame above is ready; fit the model you want from here.'];
  }
}

/** The whole script for one analysis. */
export function rScript(project: Project, analysis: Analysis, table: DataTable): string {
  const { code, columns, long } = dataFrameCode(table);
  const body = analysisCode(analysis.type, columns, long, (analysis.params ?? {}) as Record<string, unknown>);
  const when = new Date().toISOString().slice(0, 10);
  return [
    `# ${analysis.name}`,
    `# From the Graph stat project "${project.title || 'Untitled'}", table "${table.name}", written ${when}.`,
    '# The numbers are in this file, so the script runs on its own.',
    '# R and Graph stat do not always use the same default settings, so small differences are normal.',
    '',
    code,
    '',
    ...body,
    '',
  ].join('\n');
}

export function rFileName(analysis: Analysis): string {
  const base = (analysis.name || 'analysis').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return `${base || 'analysis'}.R`;
}
