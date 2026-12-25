import { autoYTitle } from '../model/units';
import { prefs } from '../model/prefs';
import type { Axis, DataSetFormat, DataTable, Graph } from '../model/types';
import { newId } from '../model/ids';
import { schemeById } from './schemes';

/** A Y axis whose title follows the column titles and their units (0.24). */
function autoAxis(table: DataTable): Axis {
  const t = autoYTitle(table);
  return { ...defaultAxis(t), autoTitle: t };
}

export function defaultAxis(title: string): Axis {
  return {
    title,
    scale: 'linear',
    min: null,
    max: null,
    tick: null,
    minorTicks: 0,
    decimals: null,
    tickDirection: 'out',
    fontSize: 12,
    titleSize: 14,
    labelAngle: 0,
  };
}

export function formatFor(index: number, schemeId: string): DataSetFormat {
  const s = schemeById(schemeId);
  const color = s.colors[index % s.colors.length];
  return {
    color,
    symbolShape: 'circle',
    symbolSize: 7,
    symbolFill: 'solid',
    showSymbols: true,
    barFill: s.id === 'mono' ? '#ffffff' : color,
    barOpacity: s.id === 'mono' ? 1 : s.barOpacity,
    barBorder: color,
    barBorderWidth: 1.5,
    errorColor: s.id === 'solid' || s.id === 'pastel' ? '#222222' : color,
    errorWidth: 1.5,
    errorCap: 6,
    errorDirection: 'both',
    lineWidth: 2,
  };
}

export function applyScheme(graph: Graph, schemeId: string) {
  graph.colorScheme = schemeId;
  if (graph.pie?.colors) graph.pie.colors = undefined;
  graph.dataSetIds.forEach((id, i) => {
    const old = graph.formats[id];
    const f = formatFor(i, schemeId);
    graph.formats[id] = old ? { ...old, color: f.color, barFill: f.barFill, barOpacity: f.barOpacity, barBorder: f.barBorder, errorColor: f.errorColor } : f;
  });
}

export function makeGraph(table: DataTable): Graph {
  const g = baseGraph(table);
  const d = graphDefault(familyOf(table));
  const raw = table.yFormat === 'raw';
  const def = d ? graphTypesFor(table).find((t) => t.id === d.type) : undefined;
  if (d && def && (raw || !def.rawOnly)) {
    applyGraphType(g, d.type);
    g.whiskers = d.whiskers;
    if (raw || ['mean', 'none'].includes(d.center)) {
      g.center = d.center;
      g.error = d.error;
    }
  }
  // Thousands of values per column (0.18): a violin shows their distribution; a scatter of them is a solid block.
  if (table.kind === 'column' && raw && ['scatter', 'scatterBar', 'aligned'].includes(g.type) && table.dataSets.some((ds) => (ds.sub[0]?.length ?? 0) > 5000)) {
    applyGraphType(g, 'violin');
    g.center = 'median';
  }
  // Three or more groups (0.19): each has its own colour, so show a legend of colour and group name.
  if ((table.kind === 'column' || table.kind === 'nested') && table.dataSets.length >= 3 && g.showLegend === undefined) {
    g.showLegend = true;
    g.legendPlace = 'right';
  }
  // Preferences: font, size, color scheme and title of new graphs.
  const pr = prefs();
  g.font = pr.font || g.font;
  g.showTitle = pr.showTitle;
  if (pr.graphScale && pr.graphScale !== 1) {
    g.plotHeight = Math.round(g.plotHeight * pr.graphScale);
    g.columnWidth = Math.round(g.columnWidth * pr.graphScale);
    if (g.plotWidth) g.plotWidth = Math.round(g.plotWidth * pr.graphScale);
  }
  if (pr.colorScheme && pr.colorScheme !== g.colorScheme) applyScheme(g, pr.colorScheme);
  // Dates on the X column (0.27): the X axis counts days, so its ticks are days, months or years.
  if (table.xDates) {
    g.x.dates = true;
    if (table.dateFormat) g.x.dateFormat = table.dateFormat;
    g.x.labelAngle = 45;
  }
  return g;
}

function baseGraph(table: DataTable): Graph {
  return { ...baseGraph0(table), schema: 5 };
}

function baseGraph0(table: DataTable): Graph {
  const schemeId = 'vivid';
  const formats: Graph['formats'] = {};
  table.dataSets.forEach((ds, i) => (formats[ds.id] = formatFor(i, schemeId)));
  const summary = table.yFormat !== 'raw';
  if (table.kind === 'survival') {
    return {
      id: newId(),
      name: table.name,
      tableId: table.id,
      type: 'survival',
      center: 'mean',
      error: 'none',
      whiskers: 'tukey',
      dataSetIds: table.dataSets.map((d) => d.id),
      formats,
      title: table.name,
      titleSize: 16,
      showTitle: true,
      x: defaultAxis(table.xTitle ?? 'Days'),
      y: defaultAxis('Percent survival'),
      frame: 'axes',
      gridY: false,
      font: 'Arial',
      plotHeight: 260,
      plotWidth: 360,
      columnWidth: 70,
      colorScheme: schemeId,
      survPercent: true,
      censorMarks: true,
    };
  }
  if (table.kind === 'parts') {
    return {
      id: newId(),
      name: table.name,
      tableId: table.id,
      type: 'pie',
      center: 'mean',
      error: 'none',
      whiskers: 'tukey',
      dataSetIds: table.dataSets.map((d) => d.id),
      formats,
      title: table.name,
      titleSize: 16,
      showTitle: true,
      x: defaultAxis(''),
      y: defaultAxis('Percent'),
      frame: 'axes',
      gridY: false,
      font: 'Arial',
      plotHeight: 240,
      columnWidth: 40,
      colorScheme: schemeId,
      pie: { labels: 'percent', hole: 50, start: 0, border: '#ffffff', borderWidth: 1.5 },
    };
  }
  if (table.kind === 'contingency') {
    return {
      id: newId(),
      name: table.name,
      tableId: table.id,
      type: 'groupedBar',
      center: 'mean',
      error: 'none',
      whiskers: 'tukey',
      dataSetIds: table.dataSets.map((d) => d.id),
      formats,
      title: table.name,
      titleSize: 16,
      showTitle: true,
      x: defaultAxis(''),
      y: defaultAxis('Number of subjects'),
      frame: 'axes',
      gridY: false,
      font: 'Arial',
      plotHeight: 260,
      columnWidth: 30,
      colorScheme: schemeId,
    };
  }
  if (table.kind === 'grouped') {
    return {
      id: newId(),
      name: table.name,
      tableId: table.id,
      type: 'groupedBar',
      center: 'mean',
      error: 'sd',
      whiskers: 'tukey',
      dataSetIds: table.dataSets.map((d) => d.id),
      formats,
      title: table.name,
      titleSize: 16,
      showTitle: true,
      x: defaultAxis(''),
      y: autoAxis(table),
      frame: 'axes',
      gridY: false,
      font: 'Arial',
      plotHeight: 260,
      columnWidth: 26,
      colorScheme: schemeId,
    };
  }
  if (table.kind === 'xy') {
    return {
      id: newId(),
      name: table.name,
      tableId: table.id,
      type: 'xy',
      center: 'mean',
      error: 'sd',
      whiskers: 'tukey',
      dataSetIds: table.dataSets.map((d) => d.id),
      formats,
      title: table.name,
      titleSize: 16,
      showTitle: true,
      x: defaultAxis(table.xTitle ?? 'X'),
      y: autoAxis(table),
      frame: 'axes',
      gridY: false,
      font: 'Arial',
      plotHeight: 260,
      plotWidth: 360,
      columnWidth: 70,
      colorScheme: schemeId,
      xyPoints: !summary && (table.replicates ?? 1) > 1 ? 'mean' : 'each',
      showFits: true,
    };
  }
  return {
    id: newId(),
    name: table.name,
    tableId: table.id,
    type: table.kind === 'nested' ? 'nestedScatter' : summary ? 'bar' : 'scatter',
    center: 'mean',
    error: table.kind === 'nested' ? 'sem' : 'sd',
    whiskers: 'tukey',
    dataSetIds: table.dataSets.map((d) => d.id),
    formats,
    title: table.name,
    titleSize: 16,
    showTitle: true,
    x: { ...defaultAxis(''), labelAngle: table.kind === 'multivar' ? 45 : 0 },
    y: autoAxis(table),
    frame: 'axes',
    gridY: false,
    font: 'Arial',
    plotHeight: 260,
    columnWidth: table.kind === 'nested' ? 30 + 18 * (table.replicates ?? 3) : 70,
    colorScheme: schemeId,
  };
}

export type GraphFamily = 'column' | 'xy' | 'grouped' | 'contingency' | 'survival' | 'parts' | 'nested';

export interface GraphTypeDef {
  id: Graph['type'];
  label: string;
  rawOnly: boolean;
}

export interface GraphTab {
  id: string;
  label: string;
  types: GraphTypeDef[];
  /** Which list the Plot box shows for types on this tab. */
  plot: 'center' | 'centerError' | 'whiskers' | 'violin' | 'floating' | 'xy' | 'heat' | 'none';
}

const RADAR_GROUPED_TAB: GraphTab = { id: 'radar', label: 'Radar', plot: 'center', types: [{ id: 'radar', label: 'Radar chart (each data set a shape, each row a spoke)', rawOnly: false }] };

/** Graph types by family and tab, as shown in Change Graph Type. */
export const GRAPH_CATALOG: Record<GraphFamily, { label: string; tabs: GraphTab[] }> = {
  column: {
    label: 'Column',
    tabs: [
      {
        id: 'individual',
        label: 'Individual values',
        plot: 'center',
        types: [
          { id: 'scatter', label: 'Scatter dot plot', rawOnly: true },
          { id: 'scatterBar', label: 'Scatter dot plot with bar', rawOnly: true },
          { id: 'aligned', label: 'Aligned dot plot', rawOnly: true },
          { id: 'beforeAfter', label: 'Before-after', rawOnly: true },
          { id: 'slope', label: 'Slope chart (each change coloured up or down, mean in bold)', rawOnly: true },
          { id: 'dumbbell', label: 'Dumbbell plot (a line from the first column to the last, one row per subject)', rawOnly: true },
          { id: 'lollipop', label: 'Lollipop chart (a stick to a dot)', rawOnly: false },
          { id: 'stackedDots', label: 'Stacked dot plot', rawOnly: true },
        ],
      },
      {
        id: 'box',
        label: 'Box and violin',
        plot: 'whiskers',
        types: [
          { id: 'floating', label: 'Floating bars (min to max)', rawOnly: true },
          { id: 'box', label: 'Box and whiskers', rawOnly: true },
          { id: 'violin', label: 'Violin plot', rawOnly: true },
          { id: 'raincloud', label: 'Raincloud plot (half violin, box and points)', rawOnly: true },
          { id: 'ridgeline', label: 'Ridgeline plot (stacked distributions)', rawOnly: true },
        ],
      },
      {
        id: 'waterfall',
        label: 'Waterfall',
        plot: 'none',
        types: [{ id: 'waterfall', label: 'Waterfall plot (every value as a bar, sorted)', rawOnly: true }],
      },
      {
        id: 'estimation',
        label: 'Estimation',
        plot: 'none',
        types: [{ id: 'estimationMulti', label: 'Estimation plot: every value, and each group’s difference from the first with its bootstrap 95% CI', rawOnly: true }],
      },
      {
        id: 'meanError',
        label: 'Mean/median & error',
        plot: 'centerError',
        types: [
          { id: 'bar', label: 'Bars with error bars', rawOnly: false },
          { id: 'meanPoints', label: 'Points with error bars', rawOnly: false },
          { id: 'meanLine', label: 'Points connected, with error bars', rawOnly: false },
        ],
      },
    ],
  },
  xy: {
    label: 'XY',
    tabs: [
      {
        id: 'xy',
        label: 'XY',
        plot: 'xy',
        types: [
          { id: 'xy', label: 'Points only', rawOnly: false },
          { id: 'xyLine', label: 'Points & connecting line', rawOnly: false },
          { id: 'xyLineOnly', label: 'Connecting line only', rawOnly: false },
          { id: 'xySpikes', label: 'Spikes', rawOnly: false },
          { id: 'xyArea', label: 'Area fill', rawOnly: false },
          { id: 'stackedArea', label: 'Stacked area (each data set piled on the one before)', rawOnly: false },
          { id: 'xyBand', label: 'Mean with a shaded 95% CI band', rawOnly: true },
          { id: 'xySpaghetti', label: 'Spaghetti: each replicate (subject) as a thin line, the mean in bold', rawOnly: true },
          { id: 'xyMarginal', label: 'Points with histograms along the X and Y axes', rawOnly: false },
        ],
      },
    ],
  },
  grouped: {
    label: 'Grouped',
    tabs: [
      {
        id: 'individual',
        label: 'Individual values',
        plot: 'center',
        types: [
          { id: 'groupedScatter', label: 'Interleaved scatter', rawOnly: true },
          { id: 'groupedScatterBar', label: 'Interleaved scatter with bars', rawOnly: true },
        ],
      },
      {
        id: 'summary',
        label: 'Summary data',
        plot: 'centerError',
        types: [
          { id: 'groupedBar', label: 'Interleaved bars', rawOnly: false },
          { id: 'separatedBar', label: 'Separated bars', rawOnly: false },
          { id: 'stackedBar', label: 'Stacked bars', rawOnly: false },
          { id: 'mosaic', label: 'Mosaic (every tile\u2019s area is its count)', rawOnly: false },
          { id: 'groupedLine', label: 'Points connected across rows', rawOnly: false },
        ],
      },
      { id: 'heat', label: 'Heat Map', plot: 'heat', types: [{ id: 'heatmap', label: 'Heat map', rawOnly: false }] },
      { id: 'box', label: 'Box and violin', plot: 'whiskers', types: [{ id: 'groupedBox', label: 'Box and whiskers', rawOnly: true }] },
      RADAR_GROUPED_TAB,
    ],
  },
  contingency: {
    label: 'Contingency',
    tabs: [
      {
        id: 'counts',
        label: 'Counts',
        plot: 'none',
        types: [
          { id: 'groupedBar', label: 'Interleaved bars', rawOnly: false },
          { id: 'separatedBar', label: 'Separated bars', rawOnly: false },
          { id: 'stackedBar', label: 'Stacked bars', rawOnly: false },
          { id: 'mosaic', label: 'Mosaic (every tile\u2019s area is its count)', rawOnly: false },
        ],
      },
      { id: 'heat', label: 'Heat Map', plot: 'heat', types: [{ id: 'heatmap', label: 'Heat map', rawOnly: false }] },
    ],
  },
  parts: {
    label: 'Parts of a total',
    tabs: [
      {
        id: 'parts',
        label: 'Parts of a total',
        plot: 'none',
        types: [
          { id: 'pie', label: 'Pie chart', rawOnly: false },
          { id: 'donut', label: 'Donut chart', rawOnly: false },
          { id: 'partsBar', label: 'Stacked bar (100%)', rawOnly: false },
          { id: 'treemap', label: 'Treemap (one rectangle per part)', rawOnly: false },
          { id: 'waffle', label: 'Waffle (a hundred squares)', rawOnly: false },
        ],
      },
    ],
  },
  survival: {
    label: 'Survival',
    tabs: [
      {
        id: 'survival',
        label: 'Survival curves',
        plot: 'none',
        types: [
          { id: 'survival', label: 'Staircase, ticks at censored times', rawOnly: false },
          { id: 'survivalCI', label: 'Staircase with 95% confidence band', rawOnly: false },
          { id: 'survivalPoints', label: 'Staircase with a symbol at each subject', rawOnly: false },
        ],
      },
    ],
  },
  nested: {
    label: 'Nested',
    tabs: [
      {
        id: 'nested',
        label: 'Nested',
        plot: 'center',
        types: [
          { id: 'nestedScatter', label: 'Scatter, subjects side by side', rawOnly: true },
          { id: 'nestedMeans', label: 'Scatter of subject means', rawOnly: true },
          { id: 'scatter', label: 'Scatter, all values pooled', rawOnly: true },
          { id: 'scatterBar', label: 'Scatter with bar, pooled', rawOnly: true },
          { id: 'bar', label: 'Bar, mean of all values', rawOnly: true },
          { id: 'box', label: 'Box and whiskers, pooled', rawOnly: true },
        ],
      },
    ],
  },
};

/** Other graph families. They need their own kinds of data table, which come in a later version. */
export const OTHER_FAMILIES: string[] = [];

export function familyOf(table: DataTable): GraphFamily {
  // A multiple variables table is graphed like a column table: one column per variable.
  return table.kind === 'multivar' ? 'column' : table.kind;
}

/** Bubble plots, offered for multiple variables tables on top of the column graphs. */
export const BUBBLE_TAB: GraphTab = { id: 'bubble', label: 'Bubble', plot: 'none', types: [{ id: 'bubble', label: 'Bubble plot', rawOnly: true }] };
export const PANELS_TAB: GraphTab = { id: 'panels', label: 'Panels', plot: 'none', types: [{ id: 'panels', label: 'Panels split by a column', rawOnly: true }] };
export const HEAT_TAB: GraphTab = { id: 'heat', label: 'Heat Map', plot: 'heat', types: [{ id: 'heatmap', label: 'Heat map', rawOnly: false }] };
export const FOREST_TAB: GraphTab = { id: 'forest', label: 'Forest', plot: 'none', types: [{ id: 'forest', label: 'Forest plot', rawOnly: true }] };
export const SETS_TAB: GraphTab = { id: 'sets', label: 'Sets', plot: 'none', types: [{ id: 'venn', label: 'Venn diagram (2 or 3 sets)', rawOnly: true }, { id: 'upset', label: 'UpSet plot (any number of sets)', rawOnly: true }] };
export const RADAR_TAB: GraphTab = { id: 'radar', label: 'Radar', plot: 'none', types: [{ id: 'radar', label: 'Radar chart (each row a shape, each column a spoke)', rawOnly: true }] };
export const SUPER_TAB: GraphTab = { id: 'superplot', label: 'SuperPlot', plot: 'none', types: [{ id: 'superplot', label: 'SuperPlot (cells coloured by experiment, experiment means on top)', rawOnly: true }] };
export const FLOW_TAB: GraphTab = { id: 'flow', label: 'Flow', plot: 'none', types: [{ id: 'flow', label: 'Flow between groups (a ribbon for every move from one column to the next)', rawOnly: true }] };
export const SURFACE_TAB: GraphTab = {
  id: 'surface',
  label: 'Contour and surface',
  plot: 'none',
  types: [
    { id: 'contour', label: 'Contour plot (two positions and a value, drawn as bands and lines)', rawOnly: true },
    { id: 'surface', label: 'Surface plot (the same field, turned and tilted)', rawOnly: true },
  ],
};
export const THREE_TAB: GraphTab = {
  id: 'three',
  label: 'Three columns',
  plot: 'none',
  types: [
    { id: 'ternary', label: 'Ternary plot (three parts of a whole, inside a triangle)', rawOnly: true },
    { id: 'scatter3d', label: '3D scatter (three measurements, turned and tilted: for exploring, not for a figure)', rawOnly: true },
  ],
};
export const MATRIX_TAB: GraphTab = { id: 'matrix', label: 'Scatterplot matrix', plot: 'none', types: [{ id: 'scatterMatrix', label: 'Scatterplot matrix', rawOnly: true }] };

/** The Change Graph Type tabs for a table. */
export function catalogFor(table: DataTable): { label: string; tabs: GraphTab[] } {
  const cat = GRAPH_CATALOG[familyOf(table)];
  return table.kind === 'multivar' ? { label: 'Multiple variables', tabs: [...cat.tabs, BUBBLE_TAB, MATRIX_TAB, PANELS_TAB, HEAT_TAB, FOREST_TAB, SETS_TAB, RADAR_TAB, SUPER_TAB, FLOW_TAB, SURFACE_TAB, THREE_TAB] } : cat;
}

export function tabOfType(family: GraphFamily, type: Graph['type']): GraphTab {
  if (type === 'bubble') return BUBBLE_TAB;
  if (type === 'scatterMatrix') return MATRIX_TAB;
  if (type === 'panels') return PANELS_TAB;
  if (type === 'forest') return FOREST_TAB;
  if (type === 'superplot') return SUPER_TAB;
  if (type === 'flow') return FLOW_TAB;
  if (type === 'contour' || type === 'surface') return SURFACE_TAB;
  if (type === 'ternary' || type === 'scatter3d') return THREE_TAB;
  if (type === 'venn' || type === 'upset') return SETS_TAB;
  if (type === 'radar') return family === 'grouped' ? RADAR_GROUPED_TAB : RADAR_TAB;
  if (type === 'heatmap' && family !== 'grouped' && family !== 'contingency') return HEAT_TAB;
  const tabs = GRAPH_CATALOG[family].tabs;
  return tabs.find((t) => t.types.some((x) => x.id === type)) ?? tabs[0];
}

export function graphTypesFor(table: DataTable): GraphTypeDef[] {
  return catalogFor(table).tabs.flatMap((t) => t.types);
}

export function typeLabel(type: Graph['type']): string {
  if (type === 'bubble') return 'Bubble plot';
  if (type === 'scatterMatrix') return 'Scatterplot matrix';
  if (type === 'panels') return 'Panels split by a column';
  if (type === 'forest') return 'Forest plot';
  if (type === 'venn') return 'Venn diagram';
  if (type === 'upset') return 'UpSet plot';
  if (type === 'flow') return 'Flow between groups';
  if (type === 'contour') return 'Contour plot';
  if (type === 'surface') return 'Surface plot';
  if (type === 'ternary') return 'Ternary plot';
  if (type === 'scatter3d') return '3D scatter';
  if (type === 'stackedArea') return 'Stacked area';
  if (type === 'radar') return 'Radar chart';
  if (type === 'mosaic') return 'Mosaic plot';
  if (type === 'treemap') return 'Treemap';
  if (type === 'waffle') return 'Waffle chart';
  for (const f of Object.values(GRAPH_CATALOG)) for (const t of f.tabs) for (const x of t.types) if (x.id === type) return x.label;
  return type;
}

/** Apply a graph type to a graph: per-data-set settings that belong to the type are reset. */
export function applyGraphType(g: Graph, type: Graph['type']) {
  // A bubble plot names its axes after the variables it plots, until the titles are typed over.
  if (type === 'bubble' && g.type !== 'bubble') {
    g.x = { ...g.x, title: '', labelAngle: 0 };
    g.y = { ...g.y, title: '' };
  }
  g.type = type;
  const xy: Partial<Record<Graph['type'], { showSymbols: boolean; showLine: boolean; showBars: boolean; showArea: boolean }>> = {
    xy: { showSymbols: true, showLine: false, showBars: false, showArea: false },
    xyLine: { showSymbols: true, showLine: true, showBars: false, showArea: false },
    xyLineOnly: { showSymbols: false, showLine: true, showBars: false, showArea: false },
    xySpikes: { showSymbols: false, showLine: false, showBars: true, showArea: false },
    xyArea: { showSymbols: false, showLine: true, showBars: false, showArea: true },
    xyBand: { showSymbols: false, showLine: true, showBars: false, showArea: false },
    xySpaghetti: { showSymbols: false, showLine: true, showBars: false, showArea: false },
    xyMarginal: { showSymbols: true, showLine: false, showBars: false, showArea: false },
  };
  // Mean with a CI band (0.19): the error is the 95% CI, drawn as a band.
  if (type === 'xyBand') g.error = 'ci95';
  // Marginal histograms describe every value, so the plot shows every replicate too.
  if (type === 'xyMarginal') g.xyPoints = 'each';
  for (const id of Object.keys(g.formats)) {
    const f = g.formats[id];
    const preset = xy[type];
    if (preset) {
      Object.assign(f, preset);
      if (type === 'xyBand') {
        f.errorStyle = 'band';
        f.showErrorBars = true;
      } else if (type === 'xySpaghetti') f.showErrorBars = false;
      else if (f.errorStyle === 'band' && g.type !== 'xyBand') delete f.errorStyle;
    }
    else {
      delete f.showBars;
      delete f.showLine;
      delete f.showArea;
      // Box plots, violins and floating bars start without the individual points.
      f.showSymbols = !['box', 'violin', 'floating', 'groupedBox', 'heatmap'].includes(type);
    }
  }
}

// ----- "Set as default" in Change Graph Type -----
interface GraphDefault {
  type: Graph['type'];
  center: Graph['center'];
  error: Graph['error'];
  whiskers: Graph['whiskers'];
}

export function saveGraphDefault(family: GraphFamily, g: Graph) {
  try {
    localStorage.setItem(`gs.defaultGraph.${family}`, JSON.stringify({ type: g.type, center: g.center, error: g.error, whiskers: g.whiskers }));
  } catch {
    /* storage unavailable */
  }
}

export function graphDefault(family: GraphFamily): GraphDefault | null {
  try {
    const v = localStorage.getItem(`gs.defaultGraph.${family}`);
    return v ? (JSON.parse(v) as GraphDefault) : null;
  } catch {
    return null;
  }
}

export const ERROR_LABELS: Record<Graph['error'], string> = {
  none: 'No error bar',
  sd: 'SD',
  sem: 'SEM',
  ci95: '95% CI',
  range: 'Range',
  iqr: 'Interquartile range',
  gsd: 'Geometric SD',
  medci: '95% CI of median',
};
