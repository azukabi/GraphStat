// 0.28: ready-made starting points. A template makes the data table with its column titles, the
// analysis and the graph, all empty: typing or pasting the numbers fills everything in at once.
// The titles are plain examples, invented for this app; nothing here is taken from anywhere else.
import type { AnalysisType, DataTable, Id, Project } from './types';
import { makeMultivarTable, makeTable, makeXYTable, makeSurvivalTable } from './table';
import { makeGraph } from '../graph/defaults';
import { analysisName } from './analyses';
import { newId } from './ids';

export interface StartTemplate {
  id: string;
  name: string;
  what: string;
  /** What the person types in, said plainly, so the template is obvious before it is picked. */
  youType: string;
  build: () => { table: DataTable; analysis?: { type: AnalysisType; params?: Record<string, unknown> } };
}

export const START_TEMPLATES: StartTemplate[] = [
  {
    id: 'twoGroups',
    name: 'Two groups compared',
    what: 'A column table of two groups, a t test and a graph of every value with the mean.',
    youType: 'One column of readings for each group.',
    build: () => ({
      table: makeTable('Two groups', 'raw', [
        { title: 'Control', values: [[]] },
        { title: 'Treated', values: [[]] },
      ]),
      analysis: { type: 'ttest' },
    }),
  },
  {
    id: 'severalGroups',
    name: 'Several groups compared',
    what: 'A column table of three groups, a one-way ANOVA with comparisons against the control, and a graph.',
    youType: 'One column of readings for each group.',
    build: () => ({
      table: makeTable('Groups', 'raw', [
        { title: 'Control', values: [[]] },
        { title: 'Treatment A', values: [[]] },
        { title: 'Treatment B', values: [[]] },
      ]),
      analysis: { type: 'anova1', params: { posthoc: 'dunnett' } },
    }),
  },
  {
    id: 'doseResponse',
    name: 'Dose-response curve',
    what: 'An XY table with triplicates, a curve fit and a graph with the fitted curve.',
    youType: 'The log of the concentration in X, and the response in each replicate.',
    build: () => ({
      table: makeXYTable('Dose-response', 'raw', 3, [], [
        { title: 'Response', values: [[], [], []] },
      ], 'log[Concentration], M'),
      analysis: { type: 'nonlin' },
    }),
  },
  {
    id: 'timeCourse',
    name: 'Measurements over time',
    what: 'An XY table of two groups over time, with the means joined and error bars.',
    youType: 'The time in X, and one column for each group.',
    build: () => ({
      table: makeXYTable('Time course', 'raw', 3, [], [
        { title: 'Control', values: [[], [], []] },
        { title: 'Treated', values: [[], [], []] },
      ], 'Time (h)'),
    }),
  },
  {
    id: 'survival',
    name: 'Survival study',
    what: 'A survival table of two groups, a Kaplan-Meier analysis with the logrank test, and the curves.',
    youType: 'The time for each subject, and 1 where the event happened or 0 where it did not.',
    build: () => ({
      table: makeSurvivalTable('Survival', null, 'Days', 2),
      analysis: { type: 'survival' },
    }),
  },
  {
    id: 'calibration',
    name: 'Standard curve and unknowns',
    what: 'A long table laid out for the standard curve helper: blanks, standards and samples in rows.',
    youType: 'One row for each well: what it is, its concentration where it is a standard, and the reading.',
    build: () => ({
      table: makeMultivarTable('Standard curve', [
        { title: 'Type', values: [] },
        { title: 'Sample', values: [] },
        { title: 'Group', values: [] },
        { title: 'Concentration', values: [] },
        { title: 'Dilution', values: [] },
        { title: 'Reading', values: [] },
      ]),
    }),
  },
  {
    id: 'qc',
    name: 'Daily quality control',
    what: 'A long table for control readings, with the Levey-Jennings chart and the run rules.',
    youType: 'One row for each reading: the run or the day, which control level it is, and the value.',
    build: () => ({
      table: makeMultivarTable('Quality control', [
        { title: 'Run', values: [] },
        { title: 'Level', values: [] },
        { title: 'Value', values: [] },
      ]),
      analysis: { type: 'qc' },
    }),
  },
  {
    id: 'regression',
    name: 'One outcome, several predictors',
    what: 'A long table for a multiple regression: the outcome and the variables that may explain it.',
    youType: 'One row for each subject, the outcome in the first column.',
    build: () => ({
      table: makeMultivarTable('Records', [
        { title: 'Outcome', values: [] },
        { title: 'Age', values: [] },
        { title: 'Group', values: [] },
        { title: 'Baseline', values: [] },
      ]),
      analysis: { type: 'mlr' },
    }),
  },
];

/** A whole project made from a template: the table, its graph, and the analysis where it has one. */
export function projectFromTemplate(t: StartTemplate): Project {
  const { table, analysis } = t.build();
  const p: Project = { formatVersion: 1, id: newId(), title: t.name, tables: {}, analyses: {}, graphs: {}, order: [] };
  p.tables[table.id] = table;
  p.order.push(table.id);
  if (analysis) {
    const id: Id = newId();
    p.analyses[id] = {
      id,
      name: analysisName(analysis.type, table),
      type: analysis.type,
      tableId: table.id,
      dataSetIds: table.dataSets.map((d) => d.id),
      params: analysis.params ?? {},
    };
    p.order.push(id);
  }
  const g = makeGraph(table);
  p.graphs[g.id] = g;
  p.order.push(g.id);
  return p;
}
