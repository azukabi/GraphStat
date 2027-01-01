// 0.34: the Learn panel. Guided lessons that drive the real app and tick each step off as it is done.
import type { Analysis, DataTable, Graph, Project } from './types';

export type LessonCheck = (p: Project) => boolean;

export type LessonStep = {
  /** What to do, in one or two sentences. */
  say: string;
  /** The command the "Do it for me" button runs, when the step has one. */
  cmd?: string;
  /** What the button says. */
  cmdLabel?: string;
  /** A nudge shown under the step. */
  hint?: string;
  /** True once the step is done. */
  check: LessonCheck;
};

export type Lesson = {
  id: string;
  title: string;
  minutes: number;
  about: string;
  /** What the reader should be able to do at the end. */
  learns: string;
  steps: LessonStep[];
};

const tables = (p: Project) => Object.values(p.tables) as DataTable[];
const analyses = (p: Project) => Object.values(p.analyses) as Analysis[];
const graphs = (p: Project) => Object.values(p.graphs) as Graph[];
const hasAnalysis = (p: Project, ...types: string[]) => analyses(p).some((a) => types.includes(a.type));
const tableOfKind = (p: Project, kind: string) => tables(p).some((t) => t.kind === kind);
const anyRows = (t: DataTable) => t.dataSets.some((d) => d.sub.some((c) => c.some((v) => typeof v === 'number')));

export const LESSONS: Lesson[] = [
  {
    id: 'first',
    title: 'Your first table, test and graph',
    minutes: 6,
    about: 'The whole shape of the program in six minutes: data in a table, a test over it, and a graph that stays in step with both.',
    learns: 'Make a table, run a test, read the answer, and see the graph change when a number changes.',
    steps: [
      { say: 'Make a Column table. Column tables hold one group per column, which is what most comparisons need.', cmd: 'insert.table', cmdLabel: 'Open New Table', check: (p) => tableOfKind(p, 'column'), hint: 'Choose "Column", then "Start with sample data" if you would rather not type.' },
      { say: 'Type a few numbers into the first two columns, or open a sample table. Five or six numbers in each is plenty.', check: (p) => tables(p).some((t) => t.kind === 'column' && anyRows(t)) },
      { say: 'Run a t test on those two columns: Analyze, then "Compare two groups".', cmd: 'analyze.new', cmdLabel: 'Open Analyze', check: (p) => hasAnalysis(p, 'ttest', 'ttest.unpaired', 'onesample') },
      { say: 'Look at the results sheet. The P value sits near the top, with the difference between the means above it. The difference is the finding; the P value only says how surely it is not nothing.', check: (p) => hasAnalysis(p, 'ttest', 'ttest.unpaired', 'onesample') },
      { say: 'Click the graph in the list on the left. It was made with the table. Change a number in the table and watch both the graph and the P value follow.', check: (p) => graphs(p).length > 0 },
    ],
  },
  {
    id: 'twogroups',
    title: 'Compare two groups properly',
    minutes: 7,
    about: 'Which of the t tests fits, what paired really means, and how to say the answer.',
    learns: 'Choose between paired and unpaired, equal and unequal spread, and a rank test.',
    steps: [
      { say: 'Open the sample "Two groups: enzyme activity" from the gallery, or any Column table with two columns of numbers.', cmd: 'help.samples', cmdLabel: 'Open the gallery', check: (p) => tables(p).some((t) => t.kind === 'column' && anyRows(t)) },
      { say: 'Run Analyze > Compare two groups. Leave it unpaired: the two columns are different subjects.', cmd: 'analyze.new', cmdLabel: 'Open Analyze', check: (p) => hasAnalysis(p, 'ttest', 'ttest.unpaired') },
      { say: 'Open Parameters again and turn on Welch\u2019s correction. It costs nothing when the spreads match and saves you when they do not.', cmd: 'analyze.params', cmdLabel: 'Open Parameters', check: (p) => hasAnalysis(p, 'ttest', 'ttest.unpaired') },
      { say: 'Now run the nonparametric test on the same columns and compare the two P values. When they disagree, it is the shape of the data talking.', check: (p) => hasAnalysis(p, 'ttest', 'ttest.unpaired') },
      { say: 'Write the answer as the difference with its 95% interval, then the P value. "12.4 mmHg lower (95% CI 4.1 to 20.7), P = 0.004" says more than "P < 0.05" ever will.', check: () => true },
    ],
  },
  {
    id: 'anova',
    title: 'More than two groups',
    minutes: 8,
    about: 'One-way ANOVA, and which pairs to compare afterwards without fooling yourself.',
    learns: 'Run an ANOVA, pick a multiple comparisons test, and read the pairwise table.',
    steps: [
      { say: 'Make or open a Column table with three or more columns of numbers.', cmd: 'insert.table', cmdLabel: 'Open New Table', check: (p) => tables(p).some((t) => t.kind === 'column' && t.dataSets.filter((d) => d.sub.some((c) => c.some((v) => typeof v === 'number'))).length >= 3) },
      { say: 'Run Analyze > Compare more than two groups. One test over every group at once, not a t test for every pair.', cmd: 'analyze.new', cmdLabel: 'Open Analyze', check: (p) => hasAnalysis(p, 'anova1', 'anova2', 'srh') },
      { say: 'In the dialog, choose the comparisons you planned: every pair, or every group against one control. Choosing afterwards, by what looks promising, is how false findings are made.', check: (p) => hasAnalysis(p, 'anova1', 'anova2', 'srh') },
      { say: 'Read the pairwise table: the adjusted P value and the confidence interval of each difference. The ANOVA P value alone tells you only that something differs.', check: (p) => hasAnalysis(p, 'anova1', 'anova2', 'srh') },
      { say: 'Put significance brackets on the graph: select the graph, then Change > Pairwise Comparisons.', check: (p) => graphs(p).length > 0 },
    ],
  },
  {
    id: 'curve',
    title: 'Fit a dose-response curve',
    minutes: 8,
    about: 'A four-parameter curve, what each parameter means, and whether two curves really differ.',
    learns: 'Fit a sigmoid curve, read the EC50 with its interval, and compare two curves.',
    steps: [
      { say: 'Open an XY table with dose on X and response on Y. The sample gallery has one ready.', cmd: 'help.samples', cmdLabel: 'Open the gallery', check: (p) => tableOfKind(p, 'xy') },
      { say: 'Run Analyze > Dose-response curve. Log of the dose on X, response on Y, four parameters.', cmd: 'analyze.new', cmdLabel: 'Open Analyze', check: (p) => hasAnalysis(p, 'nonlin', 'schild', 'elisa') },
      { say: 'Read the four numbers: bottom, top, EC50 and slope. The EC50 is the dose halfway up, and its confidence interval matters more than the figure itself.', check: (p) => hasAnalysis(p, 'nonlin', 'schild', 'elisa') },
      { say: 'Check the fit before you believe it: look at the curve through the points, and at R\u00b2 in the table. A curve that misses the top plateau gives an EC50 you cannot trust.', check: () => true },
      { say: 'With two curves, let the EC50 differ or hold it shared, and let the F test say whether the difference is real.', check: (p) => hasAnalysis(p, 'nonlin', 'schild', 'elisa') },
    ],
  },
  {
    id: 'regression',
    title: 'Correlation and regression',
    minutes: 6,
    about: 'When a line is the answer, and when a correlation is all you may claim.',
    learns: 'Fit a line, read the slope with its interval, and tell correlation from regression.',
    steps: [
      { say: 'Open or make an XY table with a pair of numbers for each subject.', cmd: 'insert.table', cmdLabel: 'Open New Table', check: (p) => tableOfKind(p, 'xy') },
      { say: 'Run Analyze > Linear regression. The slope says how much Y changes per unit of X, which is usually the question.', cmd: 'analyze.new', cmdLabel: 'Open Analyze', check: (p) => hasAnalysis(p, 'linreg', 'correlation', 'deming', 'passingBablok') },
      { say: 'Now run Correlation on the same columns. r says how tightly the points follow a line, and nothing about how steep it is.', check: (p) => hasAnalysis(p, 'correlation') },
      { say: 'Turn on the confidence band in Format Graph. Two bands that overlap at the ends of the range are telling you where the line is guesswork.', check: (p) => graphs(p).length > 0 },
      { say: 'Only fit a line through X values you chose or measured well. If X carries its own error, use Deming regression instead.', check: () => true },
    ],
  },
  {
    id: 'paired',
    title: 'The same subject measured twice',
    minutes: 6,
    about: 'Paired tests, repeated measures, and why pairing is worth so much.',
    learns: 'Lay out paired data, run a paired test, and graph the pairs.',
    steps: [
      { say: 'Put before in the first column and after in the second, one subject per row. The row is the pair, so the order of rows matters.', cmd: 'insert.table', cmdLabel: 'Open New Table', check: (p) => tables(p).some((t) => t.kind === 'column' && anyRows(t)) },
      { say: 'Run Compare two groups and tick "paired". It tests the changes, not the two averages, which is far more sensitive.', cmd: 'analyze.new', cmdLabel: 'Open Analyze', check: (p) => hasAnalysis(p, 'ttest', 'ttest.unpaired') },
      { say: 'Draw it as a before-and-after graph so each subject is a line: Change > Graph Type, then "Before and after".', check: (p) => graphs(p).length > 0 },
      { say: 'With three or more visits, use repeated measures ANOVA or a mixed model, which keeps subjects with a missing visit instead of dropping them.', check: () => true },
    ],
  },
  {
    id: 'import',
    title: 'Bring in your own data',
    minutes: 6,
    about: 'Files from a plate reader, a spreadsheet or another program, and how to tidy what arrives.',
    learns: 'Import a file, choose what each column is, and tidy long data into a table.',
    steps: [
      { say: 'Use File > Import Data and pick a CSV, Excel, text or plate-reader file. Prism files are imported as data only.', cmd: 'file.import', cmdLabel: 'Open Import', check: (p) => tables(p).length > 0 },
      { say: 'In the import dialog, say which row holds the headings and which column holds the group names. The preview changes as you choose.', check: (p) => tables(p).length > 0 },
      { say: 'If your data arrived in one long column with a group label beside it, use Data Tools > Group and Summarise or Reshape to spread it out.', cmd: 'data.summarise', cmdLabel: 'Open Group and Summarise', check: (p) => tables(p).length > 0 },
      { say: 'Check what came in: Data Tools > Data Checks finds blanks, repeats and values that cannot be right.', check: () => true },
    ],
  },
  {
    id: 'journal',
    title: 'A graph a journal will take',
    minutes: 9,
    about: 'Size, fonts, axes, error bars and the file to send.',
    learns: 'Format a graph to a column width, choose what the error bars show, and export it at the right size.',
    steps: [
      { say: 'Select a graph, then open Format Graph. Set the size in millimetres to the journal\u2019s single-column width, usually 85 mm.', check: (p) => graphs(p).length > 0 },
      { say: 'Say what the error bars show, in the graph and in the legend: SD for spread, SEM for the precision of the mean, or a 95% interval.', check: (p) => graphs(p).length > 0 },
      { say: 'Open Format Axes and set the range and the ticks yourself. An axis that starts away from zero needs to say so.', check: (p) => graphs(p).length > 0 },
      { say: 'Run Project Check. It looks for text too small to read at print size, axes that fail contrast, and graphs with no units.', cmd: 'view.check', cmdLabel: 'Run Project Check', check: () => true },
      { say: 'Export as PDF or TIFF at 300 dpi or more. Export, not a screenshot: a screenshot cannot be resized without going soft.', check: () => true },
    ],
  },
  {
    id: 'survival',
    title: 'Survival curves',
    minutes: 7,
    about: 'Time to an event, censoring, and the logrank test.',
    learns: 'Lay out survival data, read the median survival, and compare two groups.',
    steps: [
      { say: 'Make a Survival table. Each subject gets a time, and 1 for the event or 0 if they were still well when you last saw them.', cmd: 'insert.table', cmdLabel: 'Open New Table', check: (p) => tableOfKind(p, 'survival') },
      { say: 'A 0 is not a missing value: it says the subject was followed that long without the event, and the curve uses that.', check: (p) => tableOfKind(p, 'survival') },
      { say: 'Run Analyze > Survival curve. Read the median survival of each group and the hazard ratio between them.', cmd: 'analyze.new', cmdLabel: 'Open Analyze', check: (p) => hasAnalysis(p, 'survival', 'cox', 'parsurv') },
      { say: 'Show the numbers at risk under the graph. A curve that drops at the far right where three subjects are left is noise, not a finding.', check: (p) => graphs(p).length > 0 },
    ],
  },
  {
    id: 'checks',
    title: 'Check the data before you trust the test',
    minutes: 7,
    about: 'Normality, equal spread, outliers, and what to do when an assumption fails.',
    learns: 'Run the checks, read them honestly, and choose a test that survives the answer.',
    steps: [
      { say: 'Run Analyze > Column statistics on your groups, with the normality tests turned on.', cmd: 'analyze.new', cmdLabel: 'Open Analyze', check: (p) => hasAnalysis(p, 'descriptive', 'normality', 'outliers') },
      { say: 'A normality test on eight numbers can pass almost anything, so look at the graph as well as the P value.', check: () => true },
      { say: 'If the spreads differ, use Welch\u2019s correction rather than dropping to a rank test straight away.', check: () => true },
      { say: 'Found a far-out value? Run the outlier test, then decide before you look at the result: leave it in, or leave it out and say so in the methods. Never both ways round.', check: () => true },
      { say: 'If the numbers are multiplicative, such as concentrations or titres, work on their logs. That often fixes the spread and the shape at once.', check: () => true },
    ],
  },
  {
    id: 'organise',
    title: 'Keep a project tidy',
    minutes: 5,
    about: 'Sheets, notes, figure pages and saved versions.',
    learns: 'Name and tag sheets, write down what you did, and keep a version you can return to.',
    steps: [
      { say: 'Rename a sheet to what it is, not "Data 1". Double-click its name in the list on the left.', check: (p) => Object.keys(p.tables).length + Object.keys(p.analyses).length > 0 },
      { say: 'Write a note on the sheet, through Insert > Note, saying why that analysis was run. Six months later it is the only record.', check: (p) => Object.keys(p.notes ?? {}).length > 0 },
      { say: 'Put the finished graphs on a figure page: Insert > Layout, then drag the graphs on.', cmd: 'insert.layout', cmdLabel: 'Add a layout', check: (p) => Object.keys(p.layouts ?? {}).length > 0 },
      { say: 'Save a version before a big change: File > Versions. It lives inside the project file, so there is nothing to keep track of.', check: (p) => (p.versions ?? []).length > 0 },
    ],
  },
  {
    id: 'predict',
    title: 'Predict a value for someone new',
    minutes: 6,
    about: 'Fit a model to what you have, then ask it what it expects for the values you care about.',
    learns: 'Fit a model, read a prediction with its interval, and print a table of predictions to take with you.',
    steps: [
      { say: 'Open the sample "Walking distance, dose and time" from the gallery, or any Many-variables table with an outcome and a few columns to predict from.', cmd: 'help.samples', cmdLabel: 'Open the gallery', check: (p) => tableOfKind(p, 'multivar') },
      { say: 'Run Analyze > Prediction calculator. Pick what you want to predict, say what kind of outcome it is, and tick the columns to predict from.', cmd: 'analyze.new', cmdLabel: 'Open Analyze', check: (p) => hasAnalysis(p, 'predictcalc') },
      { say: 'Type the values you care about. Anything you leave blank is held at its average in the data, which is a choice worth making on purpose.', cmd: 'analyze.params', cmdLabel: 'Open Parameters', check: (p) => hasAnalysis(p, 'predictcalc') },
      { say: 'Read the two intervals apart. The first says where the average sits for people like this; the second, wider one says where a single new reading is likely to fall.', check: (p) => hasAnalysis(p, 'predictcalc') },
      { say: 'Open "The model behind it" before you quote any number, then "A table to print" for the values you will use again.', check: (p) => hasAnalysis(p, 'predictcalc') },
    ],
  },
  {
    id: 'partsgraph',
    title: 'Show parts of a whole',
    minutes: 5,
    about: 'When a pie is the wrong answer, and what to draw instead.',
    learns: 'Choose between a pie, a treemap, a waffle and a mosaic, and know what each one is good at.',
    steps: [
      { say: 'Open the sample "How a working week is spent", or any Parts of a total table.', cmd: 'help.samples', cmdLabel: 'Open the gallery', check: (p) => tableOfKind(p, 'parts') },
      { say: 'Look at the graph it made. Open Change Graph Type and try a waffle: a hundred squares that a reader can count, rather than angles they have to judge.', cmd: 'change.graphType', cmdLabel: 'Open Change Graph Type', check: (p) => graphs(p).some((g) => ['waffle', 'treemap', 'pie', 'donut', 'partsBar'].includes(g.type)) },
      { say: 'Now try a treemap. With many small parts it keeps every label readable where a pie turns into slivers.', check: (p) => graphs(p).some((g) => ['waffle', 'treemap'].includes(g.type)) },
      { say: 'For counts in two directions, open a Contingency table instead and draw a mosaic: every tile\u2019s area is its count, and the colour says how far it sits from what independence would give.', check: (p) => graphs(p).some((g) => g.type === 'mosaic') || tableOfKind(p, 'contingency') },
      { say: 'Whatever you draw, put the total somewhere on the figure. Percentages without the number behind them are the commonest trap in this kind of graph.', check: () => true },
    ],
  },
  {
    id: 'report',
    title: 'Get the results out',
    minutes: 6,
    about: 'Reports, tables for a journal, and a write-up you can edit.',
    learns: 'Export a report, build a results table, and draft the methods and results text.',
    steps: [
      { say: 'Run an analysis if you have not yet, then open File > Draft Write-up. It writes the methods and results in plain sentences you can edit.', cmd: 'file.writeup', cmdLabel: 'Open Draft Write-up', check: (p) => analyses(p).length > 0 },
      { say: 'Use File > Table for a Journal to turn a results sheet into a table, and copy it straight into Word or LaTeX.', cmd: 'file.journalTable', cmdLabel: 'Open Table for a Journal', check: (p) => analyses(p).length > 0 },
      { say: 'For the whole project, File > Report makes one document of the tables, results and graphs, as PDF, Word or a web page.', check: () => true },
      { say: 'Say in the methods which test you ran, whether it was one or two tailed, what the error bars show, and what n counted. Those four sentences answer most reviewers.', check: () => true },
    ],
  },
];

export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

/** How far through a lesson the project already is: every step whose check passes. */
export function doneSteps(lesson: Lesson, p: Project): boolean[] {
  return lesson.steps.map((s) => {
    try {
      return s.check(p);
    } catch {
      return false;
    }
  });
}

const KEY = 'gs.lessonsDone';

export function finishedLessons(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function markFinished(id: string) {
  const list = finishedLessons();
  if (!list.includes(id)) localStorage.setItem(KEY, JSON.stringify([...list, id]));
}

export function forgetProgress() {
  localStorage.removeItem(KEY);
}

/** The printable quick start sheet, as a whole HTML page. */
export function quickStartHtml(): string {
  const rows = LESSONS.map((l) => `<tr><td><b>${l.title}</b><br><span class="m">${l.learns}</span></td><td class="r">${l.minutes} min</td></tr>`).join('');
  const steps = [
    ['1. Put the data in a table', 'Column for groups, XY for curves, Grouped for two factors, Survival for time to an event, Multiple variables for one row per subject.'],
    ['2. Analyze', 'The Analyze button in the Stats group. Not sure which test? Analyze &gt; Which Test? asks a few questions.'],
    ['3. Read the answer', 'The difference with its 95% interval first, the P value second. The interval says how big the effect might be; the P value only says it is probably not nothing.'],
    ['4. Graph', 'A graph is made with every table. Change > Graph Type for another kind, Format Graph for the look, Format Axes for the scales.'],
    ['5. Send it out', 'Export as PDF or TIFF at print size. File &gt; Report for the whole project, File &gt; Draft Write-up for the words.'],
  ].map(([h, t]) => `<tr><td><b>${h}</b></td><td>${t}</td></tr>`).join('');
  const keys = [
    ['Ctrl / Cmd + K', 'Find any command by name'],
    ['F1', 'Help pages'],
    ['Ctrl / Cmd + Z', 'Undo, as far back as you like'],
    ['Ctrl / Cmd + S', 'Save the project'],
    ['Tab and Enter', 'Move across and down the data table'],
    ['Ctrl / Cmd + E', 'Exclude the selected values from the analysis, keeping them in the table'],
  ].map(([k, t]) => `<tr><td class="k">${k}</td><td>${t}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>GraphStat quick start</title><style>
@page { size: A4; margin: 14mm; }
body { font: 10.5pt/1.45 Arial, Helvetica, sans-serif; color: #111; }
h1 { font-size: 20pt; margin: 0 0 2mm; }
h2 { font-size: 12pt; margin: 6mm 0 1.5mm; border-bottom: 1px solid #999; padding-bottom: 1mm; }
p.lead { margin: 0 0 4mm; color: #333; }
table { width: 100%; border-collapse: collapse; }
td { vertical-align: top; padding: 1.2mm 2mm 1.2mm 0; border-bottom: 1px solid #e3e3e3; }
td.r { text-align: right; white-space: nowrap; color: #444; }
td.k { white-space: nowrap; font-weight: bold; width: 42mm; }
span.m { color: #555; }
.foot { margin-top: 6mm; color: #666; font-size: 9pt; }
</style></head><body>
<h1>GraphStat quick start</h1>
<p class="lead">Everything in a project is linked: change a number and every result and graph made from it works itself out again. Nothing needs to be run twice.</p>
<h2>Five steps, every time</h2><table>${steps}</table>
<h2>Keys worth knowing</h2><table>${keys}</table>
<h2>The lessons in the Learn panel</h2><table>${rows}</table>
<p class="foot">Help &gt; Learn opens the lessons, which drive the program itself and tick each step off as you do it. Every analysis dialog has a "Show me how" panel with a worked example.</p>
</body></html>`;
}
