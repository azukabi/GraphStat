// Built-in help pages (0.23), written for Graph stat. Lines starting with "- " are list items.
export interface HelpPage {
  id: string;
  title: string;
  body: string[];
  /** Examples of the sample data gallery (0.24) that the page offers to open. */
  tryIt?: string[];
}

export const HELP_PAGES: HelpPage[] = [
  {
    id: 'start',
    title: 'Getting started',
    body: [
      'A Graph stat project holds data tables, results, graphs, figure pages and notes. Everything that uses a table updates when you change its values.',
      '- Make a table: File > New Data Table, or the + button in the Sheets group of the toolbar.',
      '- Analyze it: the Analyze button in the Stats group. The results appear as a new sheet under Results.',
      '- Graph it: every new table gets a graph. Double-click any part of a graph to format it.',
      '- Save: File > Save keeps everything in one .gstat file.',
      'Ctrl+K (Cmd+K on a Mac) opens command search: type a few letters of any menu command, analysis or sheet.',
    ],
  },
  {
    id: 'tables',
    title: 'Kinds of data table',
    body: [
      'Pick the table that matches how the experiment was done. The kind decides which analyses and graphs are offered.',
      '- Column: one column per group, values down the column. For t tests, one-way ANOVA and descriptive statistics.',
      '- XY: one X column (such as dose or time) and Y columns, with replicates side by side. For regression and curve fitting.',
      '- Grouped: rows are one factor and columns the other. For two-way ANOVA.',
      '- Multiple variables: one row per subject, one column per variable, text allowed. For regression models, PCA, clustering and more.',
      '- Survival: X is time, each group column holds 1 for an event and 0 for censored.',
      '- Contingency: counts of subjects in each combination of row and column. For chi-square, Fisher and McNemar.',
      '- Nested: subcolumns are subjects within groups. For nested t tests and ANOVA.',
      '- Parts of a total: values that add up to a whole. For pie and stacked bar graphs.',
    ],
    tryIt: ['twoGroups', 'xyDose', 'grDiet', 'mvPlants'],
  },
  {
    id: 'enter',
    title: 'Entering, pasting and cleaning data',
    body: [
      'Type into the grid, or paste from a spreadsheet. Data > Paste with Preview (Ctrl+Shift+V) shows how pasted text will be split before a table is made, and handles commas used as decimal points.',
      'File > Import Data reads CSV, Excel, SPSS, Stata, SAS, OpenDocument and Prism data files.',
      'Data > Cleaning Steps makes a cleaned copy of a table: replace codes such as -99 with blanks, exclude values out of range or far from the rest, transform and round. Save the steps as a recipe to use again.',
      'Right-click a cell to exclude it. Excluded values stay in the table in blue italics and are left out of analyses and graphs.',
    ],
  },
  {
    id: 'choose',
    title: 'Choosing a test',
    body: [
      'Analyze > Which Test? asks what you measured, how many groups there are and whether the values are paired, then suggests tests.',
      '- Two groups of measurements: unpaired t test (or Welch if the spreads differ), Mann-Whitney if the values are skewed. Paired values: paired t test or Wilcoxon.',
      '- Three or more groups: one-way ANOVA with multiple comparisons, or Kruskal-Wallis.',
      '- Two factors: two-way ANOVA; aligned rank transform or Scheirer-Ray-Hare for skewed values.',
      '- Counts in categories: chi-square or Fisher exact test; McNemar for paired yes/no answers.',
      '- Time to an event: Kaplan-Meier with the log-rank test; Cox or parametric models to adjust for other variables.',
      'Each result has a "Check this analysis" panel. When a check finds a problem, such as skewed data, a button switches to a fitting test.',
    ],
    tryIt: ['twoGroups', 'threeGroups', 'grDiet', 'ctVaccine', 'svTwo'],
  },
  {
    id: 'anova1',
    title: 'One-way ANOVA and its relatives',
    body: [
      'Use these when one factor splits your values into three or more groups, such as treatments or doses. Put each group in its own column of a Column table, then Analyze Data > Compare groups.',
      '- One-way ANOVA: different subjects in each group, values roughly normal with similar spread. Tukey compares every pair; Dunnett compares each group with a control.',
      "- Welch's ANOVA: the same, but the spread differs between groups. Games-Howell compares the pairs.",
      '- Repeated measures one-way ANOVA: the same subject in every column, one subject per row.',
      '- Kruskal-Wallis test: skewed values or ranks, different subjects; Dunn compares the pairs.',
      '- Friedman test: skewed values or scores, the same subject in every column.',
      'Each example below opens a table and the matching test, ready to run.',
    ],
    tryIt: ['fourGroups', 'doseControl', 'unequalSpread', 'rmThree', 'skewedCounts', 'panelScores'],
  },
  {
    id: 'pvalues',
    title: 'P values and confidence intervals',
    body: [
      'A P value is the chance of seeing a difference at least this large if there were truly no difference. A small P value is evidence against "no difference"; it does not measure how big or important the effect is.',
      'A 95% confidence interval gives a range of effect sizes consistent with the data. Report it with the P value: a wide interval means the effect is not known precisely.',
      'When you make many comparisons, some small P values happen by chance. Use the multiple comparison corrections offered with ANOVA, or adjust a list of P values (Analyze > Adjust a list of P values).',
      'Bayes factors (Bayesian t test and ANOVA) weigh the evidence for a difference against the evidence for none.',
    ],
    tryIt: ['twoGroups', 'grGenes'],
  },
  {
    id: 'curves',
    title: 'Curve fitting',
    body: [
      'Curve fitting (nonlinear regression) is on XY tables. Choose a model, such as the 4-parameter dose-response curve, or type your own equation.',
      'Parameters can be fixed, limited or shared between data sets. Compare two models with the F test or AICc to see whether the extra parameters are needed.',
      'For dose-response curves, "Also report EC/IC values" adds values such as EC10 and EC90 next to EC50.',
      'Interpolate: list X or Y values to read off the fitted curve, for example to read unknowns from a standard curve.',
    ],
    tryIt: ['xyDose', 'xyLine'],
  },
  {
    id: 'graphs',
    title: 'Graphs and colours',
    body: [
      'Double-click a data set, axis or title to format it. Change Graph Type switches between scatter, bar, box, violin, ridgeline and many more.',
      'Colour schemes are in the Graph group of the toolbar. Vivid is the default: bright, strong colours with a deep navy. Deep and Bold contrast are darker. View > Colour-blind Check shows the graph as people with colour blindness see it.',
      'Significance brackets come from the analysis: Pairwise comparisons in the Graph group draws them, and can add Cohen\'s d or the difference beside the stars.',
      'Venn and UpSet diagrams are in the Sets tab of Change Graph Type for multiple variables tables: each column is one set.',
    ],
    tryIt: ['threeGroups', 'mvSets'],
  },
  {
    id: 'elisa',
    title: 'ELISA and other standard curve assays',
    body: [
      'Analyze > Lab Assistants > ELISA takes you from plate readings to concentrations and a group graph in one window.',
      '- Paste the readings of each plate, or load the plate reader\'s Excel or CSV file. Several plates can share one layout.',
      '- Mark the wells: choose Standard, Sample or Blank, drag across wells on the plate, then Apply. Standards can be a dilution series (top concentration and fold) or a typed list. Samples get a name, a group and a dilution factor.',
      '- Save the layout to use it again with the next plate.',
      'Graph stat subtracts the blank, fits a 4PL, 5PL or straight-line standard curve (with 1/Y² weighting if you want it), back-calculates each standard, reads each sample off the curve and multiplies it by its dilution. Samples outside the standards are flagged, not guessed.',
      'It then makes a table and graph of the concentration in each group, with a t test or ANOVA and its stars on the graph.',
    ],
    tryIt: ['mvElisa'],
  },
  {
    id: 'figures',
    title: 'Figure pages',
    body: [
      'Insert > Layout makes a page for several graphs. Choose a journal size (single, 1.5 or double column) or a whole page.',
      '- Arrange graphs: fill the page in a grid.',
      '- A B C: add panel letters, in the style the journal asks for.',
      '- Match Axes: give every graph the same axis range, so panels can be compared by eye.',
      'The page warns when its smallest text will be under 6 pt in print. Export the page at 300 to 1200 dpi.',
    ],
  },
  {
    id: 'records',
    title: 'Versions, change log and scripts',
    body: [
      'File > Project Versions saves a named snapshot of the whole project inside the file. Compare with Now lists what changed since; Restore brings it back (the current state is saved first).',
      'View > Data Change Log lists every change to a data table with its date and time. Undo does not erase it, and it can be exported as CSV.',
      'File > Export Analysis as Python Script saves a folder with the data, the settings and Graph stat\'s own statistics code. Anyone with Python can run it and get the same numbers.',
    ],
  },
  {
    id: 'cli',
    title: 'Command-line export',
    body: [
      'Graph stat can export a saved project without opening its window, for scripts and pipelines:',
      '- graph-stat --export project.gstat --out folder --format csv,png --dpi 600',
      'Every data table is written as CSV and every graph as an image. Formats: csv, png, svg, pdf, tif, jpg.',
    ],
  },
  {
    id: 'keys',
    title: 'Keyboard',
    body: [
      'In a data table, the arrow keys, Tab and Enter move between cells; type to replace a value; F2 edits it; Delete clears the selection. Shift with arrow keys selects a range.',
      'Ctrl+C and Ctrl+V copy and paste cells. Ctrl+Z undoes and Ctrl+Y redoes.',
      'In dialogs, Tab moves between fields, Enter presses OK and Escape cancels.',
      'View > Keyboard Shortcuts lists every shortcut and lets you change them.',
    ],
  },
];
