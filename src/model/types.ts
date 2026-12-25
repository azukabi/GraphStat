// GraphStat project model (stage 1: Column tables, two analyses, column graphs).

export type Id = string;

/** How Y values are entered: raw replicates, or a summary (mean with SD, SEM or %CV, with or without N,
 * mean with plus and minus error values, or mean with upper and lower limits). */
export type YFormat = 'raw' | 'meanSDN' | 'meanSEMN' | 'meanCVN' | 'meanSD' | 'meanSEM' | 'meanCV' | 'meanErr' | 'meanLimits';

import type { RowFilter } from './filters';

export interface DataSet {
  id: Id;
  title: string;
  /** Column-major values: sub[subcolumn][row]. null = blank. */
  sub: (number | null)[][];
  /** Multiple variables tables: text typed into a cell (a category such as "Male"). The number in sub is then null. */
  text?: (string | null)[];
  /** Excluded cells as "subcolumn:row" keys. Kept in the table, ignored by analyses and graphs. */
  excluded: string[];
  /** A formula column (0.19): its values are computed from the other columns after every edit. */
  formula?: string;
  /** Allowed range (0.24): values outside it are flagged by Check Data and tinted in the grid. */
  range?: { min: number | null; max: number | null };
  /** Dates (0.27): the numbers are days since 1 January 1970, shown and typed as dates. */
  dates?: boolean;
  /** Rules the column must keep (0.32): no blanks, no repeats, only these words. */
  rules?: import('./rules').ColumnRules;
}

export interface DataTable {
  id: Id;
  name: string;
  /** contingency: counts, rows = groups and data sets = outcomes. survival: X = time, each data set holds 1 (event) or 0 (censored). */
  kind: 'column' | 'xy' | 'grouped' | 'contingency' | 'survival' | 'parts' | 'nested' | 'multivar';
  yFormat: YFormat;
  /** XY tables: the X value of each row (null = blank) and its title. XY and grouped tables: how many replicates per data set. */
  x?: (number | null)[];
  xTitle?: string;
  /** XY tables (0.14): an error value for each X, drawn as horizontal error bars. Absent = no X error column. */
  xErr?: (number | null)[];
  /** A data file this table re-imports when the file changes (0.15). */
  link?: { path: string; sheet: string; plan: { titlesInFirstRow: boolean; rowTitlesInFirstColumn: boolean; decimalComma: boolean }; updated?: number };
  replicates?: number;
  rowCount: number;
  /** XY and survival tables (0.27): the X column holds dates. */
  xDates?: boolean;
  /** How a typed date is read when the day and the month could be either way round (0.27). */
  dateOrder?: 'dmy' | 'mdy' | 'ymd';
  /** How dates in this table are written in the grid (0.27). */
  dateFormat?: string;
  /** Show live column statistics under the grid (0.17). */
  showStats?: boolean;
  /** Colour the cells by their value (0.33). */
  tint?: import('./cellTint').TintOptions;
  rowTitles: (string | null)[];
  dataSets: DataSet[];
}

export type AnalysisType = 'descriptive' | 'ttest.unpaired' | 'ttest' | 'onesample' | 'anova1' | 'normality' | 'outliers' | 'linreg' | 'correlation' | 'nonlin' | 'anova2' | 'multit' | 'contingency' | 'survival' | 'fraction' | 'roc' | 'blandAltman' | 'nestedt' | 'nested1' | 'corrMatrix' | 'mlr' | 'pca'
  | 'transform' | 'transformConc' | 'normalize' | 'prune' | 'baseline' | 'transpose'
  | 'auc' | 'smooth' | 'spline' | 'deming' | 'logistic' | 'rowStats' | 'freq' | 'pstack' | 'anova3'
  | 'cox' | 'mlogistic' | 'multifactor' | 'kmeans' | 'hclust' | 'extract' | 'selectTransform' | 'obsexp' | 'function' | 'simXY' | 'simColumn' | 'sim2x2' | 'montecarlo' | 'mvNonlin' | 'mvSurvival'
  | 'tost' | 'ancova'
  | 'poisson' | 'kappa' | 'fleiss' | 'icc' | 'cronbach'
  | 'bootstrap' | 'permutation' | 'art'
  | 'meta' | 'metareg' | 'surveydesign' | 'multinom' | 'clogit' | 'hiercurve' | 'refint' | 'did' | 'its' | 'dca' | 'pathmodel' | 'diversity' | 'mixture' | 'latentclass' | 'pls' | 'capability' | 'trend' | 'escalation' | 'plateeffect' | 'sem' | 'flexsurv' | 'frailty' | 'iv' | 'rdd' | 'crt' | 'dta' | 'composition' | 'predictcalc' | 'recurrent' | 'multistate' | 'glm' | 'rocCompare' | 'cmprisk'
  | 'lmm' | 'gee' | 'finegray' | 'quantreg' | 'passingBablok' | 'mice'
  | 'bayesT' | 'bayesAnova' | 'robustReg' | 'rmst' | 'rmcorr' | 'qpcr'
  | 'srh' | 'schild'
  | 'manova' | 'ordinal' | 'zeroinfl' | 'mediation' | 'parsurv' | 'lda' | 'factor'
  | 'elisa' | 'cochranq' | 'mh' | 'glmm' | 'partialcorr' | 'modelcomp'
  | 'mmrm' | 'bmd' | 'batchfix'
  | 'tree' | 'forest'
  // 0.28
  | 'pk' | 'lod' | 'qc' | 'f2'
  | 'propensity' | 'tvcox' | 'landmark' | 'tdroc'
  | 'interim' | 'pilotn' | 'ni' | 'nicurve' | 'shelflife'
  // 0.29
  | 'bioeq' | 'validation' | 'gagerr'
  | 'acf' | 'decompose' | 'changepoint' | 'forecast' | 'modelcheck' | 'survey' | 'penalized' | 'diagnostic' | 'growth' | 'circular' | 'rates' | 'netmeta' | 'irt' | 'weighted' | 'pspline'
  | 'blot' | 'protein' | 'viability' | 'kinetics' | 'timecourse' | 'particles' | 'emmeans'
  // 0.26
  | 'combo' | 'clonogenic' | 'scratch'
  // the combined summary of one analysis run on several tables (0.16)
  | 'batchSummary';

export interface Analysis {
  id: Id;
  name: string;
  type: AnalysisType;
  tableId: Id;
  dataSetIds: Id[];
  params: Record<string, unknown>;
  /** Only the rows this rule keeps are analysed (0.31). The table itself is untouched. */
  filter?: RowFilter;
}

export type ColumnGraphType =
  // column family
  | 'scatter' | 'scatterBar' | 'aligned' | 'beforeAfter' | 'bar' | 'meanPoints' | 'meanLine' | 'box' | 'violin' | 'floating'
  // 0.18
  | 'raincloud' | 'stackedDots' | 'waterfall'
  // 0.19
  | 'estimationMulti' | 'xySpaghetti' | 'xyBand' | 'xyMarginal'
  // 0.20
  | 'heatmap' | 'forest'
  // 0.23
  | 'ridgeline' | 'venn' | 'upset'
  // 0.24
  | 'slope' | 'radar'
  // 0.25
  | 'superplot'
  // 0.27
  | 'dumbbell' | 'lollipop' | 'flow'
  // 0.28
  | 'contour' | 'surface' | 'stackedArea'
  | 'ternary' | 'scatter3d'
  // XY family
  | 'xy' | 'xyLine' | 'xyLineOnly' | 'xySpikes' | 'xyArea'
  // survival family
  | 'survival' | 'survivalCI' | 'survivalPoints'
  // parts of whole family
  | 'pie' | 'donut' | 'partsBar' | 'treemap' | 'waffle'
  | 'mosaic'
  // nested family
  | 'nestedScatter' | 'nestedMeans'
  // grouped family
  | 'groupedBar' | 'groupedScatter' | 'groupedScatterBar' | 'stackedBar' | 'separatedBar' | 'groupedLine' | 'groupedBox' | 'heatmap'
  // multiple variables (0.14, 0.16)
  | 'bubble' | 'scatterMatrix' | 'panels';
export type Center = 'mean' | 'median' | 'geomean' | 'none';
/** gsd = geometric SD factor (with a geometric mean); medci = 95% CI of the median. */
export type ErrorKind = 'none' | 'sd' | 'sem' | 'ci95' | 'range' | 'iqr' | 'gsd' | 'medci';
export type SymbolShape = 'circle' | 'square' | 'triangle' | 'diamond' | 'triangleDown' | 'cross' | 'plus';
export type LinePattern = 'solid' | 'dash' | 'dot' | 'dashDot' | 'longDash';
export type FillPattern = 'none' | 'hatch' | 'backHatch' | 'crossHatch' | 'horizontal' | 'vertical' | 'dots';

export interface PointFormat {
  color?: string;
  /** A label drawn beside this one point (0.28: written by picking points on the graph). */
  label?: string;
  symbolShape?: SymbolShape;
  symbolSize?: number;
}

export interface DataSetFormat {
  color: string; // main color, hex
  symbolShape: SymbolShape;
  symbolSize: number; // px diameter
  symbolFill: 'solid' | 'hollow';
  showSymbols: boolean;
  barFill: string; // hex
  barOpacity: number; // 0-1
  barBorder: string;
  barBorderWidth: number;
  errorColor: string;
  errorWidth: number;
  errorCap: number; // cap half-width in px, 0 = none
  errorDirection: 'both' | 'up' | 'down';
  /** XY graphs (0.18): draw the error as a shaded band around the line instead of bars. */
  errorStyle?: 'bars' | 'band';
  lineWidth: number; // mean/median line, connecting line
  // Added in 0.5. Missing = the graph type's default.
  symbolBorderColor?: string;
  symbolBorderWidth?: number;
  showBars?: boolean;
  showErrorBars?: boolean;
  showLine?: boolean;
  lineColor?: string;
  linePattern?: LinePattern;
  showArea?: boolean;
  areaColor?: string;
  areaOpacity?: number;
  barPattern?: FillPattern;
  legend?: boolean;
  labelPoints?: boolean;
  /** Legend text typed by the user. Missing = the data set (column) title. */
  legendText?: string;
  /** Plot this data set against the right Y axis. */
  rightAxis?: boolean;
  /** XY connecting line: straight or a staircase, and whether it starts at the origin (0.11). */
  lineStyle?: 'straight' | 'stair';
  lineFromOrigin?: boolean;
}

export interface Axis {
  title: string;
  /** The last title made from the column titles (0.24). While title equals it, it follows the column titles. */
  autoTitle?: string;
  scale: 'linear' | 'log10' | 'log2' | 'ln';
  min: number | null; // null = auto
  max: number | null;
  tick: number | null; // major tick interval, null = auto
  minorTicks: number; // between majors
  decimals: number | null; // null = auto
  tickDirection: 'out' | 'in' | 'cross' | 'none';
  fontSize: number;
  titleSize: number;
  labelAngle: 0 | 45 | 90;
  // Added in 0.5.
  direction?: 'standard' | 'reverse' | 'none';
  tickLength?: 'short' | 'normal' | 'long' | 'veryLong';
  numbering?: 'auto' | 'none';
  numberFormat?: 'decimal' | 'scientific' | 'power10' | 'antilog';
  thousands?: 'none' | 'comma' | 'space' | 'period';
  prefix?: string;
  suffix?: string;
  titleBold?: boolean;
  titleItalic?: boolean;
  numberBold?: boolean;
  extraTicks?: ExtraTick[];
  /** Dates (0.27): the values are days since 1 January 1970; ticks fall on days, months or years. */
  dates?: boolean;
  /** How a date tick is written; 'auto' or missing picks the format that suits the spacing. */
  dateFormat?: string;
  // Added in 0.14: a break in a linear axis. Values from `from` to `to` are left out;
  // the first segment takes `at` percent of the axis length.
  gap?: { from: number; to: number; at: number } | null;
}

export interface ExtraTick {
  at: number;
  tick: boolean;
  line: boolean;
  text: string;
}

export interface Annotations {
  show: 'none' | 'value' | 'n';
  decimals: number | null;
  fontSize: number;
  color: string;
}

export interface IdentityLine {
  show: boolean;
  color: string;
  width: number;
  pattern: LinePattern;
}

export interface Graph {
  id: Id;
  name: string;
  tableId: Id;
  type: ColumnGraphType;
  center: Center;
  error: ErrorKind;
  whiskers: 'tukey' | 'minmax' | 'minmaxAll' | 'p10p90' | 'p5p95' | 'p2p98' | 'p1p99';
  violinExtent?: 'truncated' | 'extended';
  dataSetIds: Id[]; // which data sets are on the graph, in order
  formats: Record<Id, DataSetFormat>;
  title: string;
  titleSize: number;
  showTitle: boolean;
  x: Axis;
  y: Axis;
  /** axes = X and Y axes only; offset = axes pulled apart; box = plain frame; mirrored = frame with ticks on all sides; none = hide both axes. */
  frame: 'axes' | 'offset' | 'box' | 'mirrored' | 'none';
  gridY: boolean;
  font: string;
  plotHeight: number; // px
  columnWidth: number; // px per data set
  colorScheme: string;
  /** Significance brackets taken from an analysis of the same table. */
  stars?: StarOptions;
  /** XY graphs: plot every replicate or the mean with error bars; draw fitted curves. */
  xyPoints?: 'mean' | 'each';
  showFits?: boolean;
  plotWidth?: number; // XY graphs: px
  // Added in 0.5. Missing = the default shown in Format Graph and Format Axes.
  axisColor?: string;
  axisWidth?: number;
  plotBg?: string;
  pageBg?: string;
  hideAxes?: 'none' | 'x' | 'y';
  majorGrid?: 'none' | 'x' | 'y' | 'xy';
  minorGrid?: 'none' | 'x' | 'y' | 'xy';
  gridColor?: string;
  gridWidth?: number;
  gridPattern?: LinePattern;
  baseline?: 'auto' | 'value' | 'hide';
  baselineAt?: number;
  barWidthPct?: number;
  scatterLayout?: 'standard' | 'classic' | 'expanded';
  annotations?: Annotations;
  missing?: 'gap' | 'connect';
  identityLine?: IdentityLine;
  showLegend?: boolean;
  /** Column graphs (0.26): "n = …" under each group's label. */
  showN?: boolean;
  /** Dumbbell and lollipop (0.27): the order of the rows. */
  sortRows?: 'table' | 'value' | 'change';
  /** XY graphs (0.27): shade the confidence and prediction bands of fitted curves. */
  fitBands?: 'none' | 'confidence' | 'prediction' | 'both';
  /** XY graphs (0.29): shade the area between two data sets' lines. */
  fillBetween?: { a: Id; b: Id; color?: string; opacity?: number };
  /** Ternary plot and 3D scatter (0.31): which columns, and how the 3D view is turned. */
  three?: { a?: number; b?: number; c?: number; group?: number; rotate?: number; tilt?: number; size?: number; showGrid?: boolean };
  /** Glass and translucent styling for slides (0.31). */
  glass?: { on: boolean; tint: string; opacity: number; radius: number; shadow: boolean; border: string };
  /** Colour of the graph title and legend text (0.31); the axes use axisColor. */
  textColor?: string;
  /** The style preset last applied (0.31), so the dialog can show it. */
  styleId?: string;
  /** Only the rows this rule keeps are drawn (0.31). */
  filter?: RowFilter;
  /** An inset panel on an XY graph (0.30): the same data over a small range, drawn in a corner. */
  inset?: { show: boolean; xMin: number; xMax: number; yMin: number; yMax: number; x: number; y: number; w: number; h: number; frame?: boolean; mark?: boolean };
  /** XY graphs (0.27): a smoothed trend line through each data set, with a confidence band. */
  smooth?: { on: boolean; span: number; band: boolean; level: number };
  /** Where the legend goes: at the right of the plot (default) or centred below the graph (0.19). */
  legendPlace?: 'right' | 'bottom';
  heatColors?: string;
  titleBold?: boolean;
  titleItalic?: boolean;
  /** Right Y axis, used when a data set is plotted on it. */
  y2?: Axis;
  /** Horizontal bars and columns (column and grouped graphs). */
  direction?: 'vertical' | 'horizontal';
  /** Text, lines and shapes drawn on the graph. */
  drawings?: Drawing[];
  /** Printed page orientation (0.12). Missing = portrait. */
  pageOrientation?: 'portrait' | 'landscape';
  /** Guide lines on the graph page, in px from its top left (editor only, not printed or exported). */
  guides?: { x: number[]; y: number[] };
  /** Bubble plots (0.14): which variables (data set positions) give X, Y, bubble size and colour. */
  bubble?: { x: number; y: number; size: number | null; color: number | null; maxSize?: number; colorLow?: string; colorHigh?: string };
  /** Other data tables whose data sets this graph also plots (dragged onto it from the navigator, 0.12). */
  extraTables?: Id[];
  /** How far the legend was dragged from its usual place, in px (0.11). */
  legendPos?: { dx: number; dy: number };
  /** Survival graphs: Y as percent (default) or fraction, and tick marks at censored times (default on). */
  survPercent?: boolean;
  /** Pie and donut charts: what each slice is labelled with, the hole size (% of the radius), the angle of the first slice and the slice border. */
  /** Individual formatting of single points, keyed "dataSetId:row" (Format This Point). */
  pointFormats?: Record<string, PointFormat>;
  pie?: { labels: 'none' | 'percent' | 'value' | 'category' | 'categoryPercent'; hole: number; start: number; border: string; borderWidth: number; colors?: (string | null)[];
    /** Per row: distance a slice is pulled out from the centre, in % of the radius. */
    explode?: (number | null)[];
    /** Per row: slice not drawn (it keeps its share of the circle). */
    hidden?: (boolean | null)[];
    /** Border between slices; border/borderWidth is the outer border. */
    innerBorder?: string;
    innerBorderWidth?: number;
    showTotal?: boolean;
    totalPrefix?: string;
    totalSuffix?: string;
    /** Pie of pies (0.26): the small slices are added together into one slice of the main pie,
     * and broken out into a second chart beside it. */
    ofPie?: { on: boolean; mode: 'smallest' | 'under' | 'rows'; count: number; under: number; rows?: number[]; shape: 'pie' | 'bar'; label: string; gap: number };
  };
  censorMarks?: boolean;
  /** Survival graphs (0.17): a number-at-risk table under the X axis, and cumulative incidence (1 - survival, rising) instead of survival. */
  atRisk?: boolean;
  /** Column graphs (0.17): points beside the bar instead of on it. */
  pointsBeside?: boolean;
  /** Multiple variables tables (0.17): one scatter panel per level of a text column. */
  panels?: { by?: string; x?: string; y?: string };
  cumInc?: boolean;
  /** Waterfall graphs (0.18): dashed reference lines at these Y values (such as 20 and -30). */
  waterfallLines?: number[];
  /** Heat map graphs (0.20): colour map, value labels and optional scaling of each row or column to z scores. */
  heat?: { map?: string; values?: boolean; scale?: 'none' | 'row' | 'column'; cell?: number; cluster?: 'none' | 'rows' | 'columns' | 'both' };
  /** Forest plot graphs (0.20) from a multiple variables table: the label, estimate and limit columns (data set positions). */
  /** SuperPlot (0.25): column indexes of the condition, experiment and value, and options. */
  superplot?: { condition: number; experiment: number; value: number; link: boolean; test: boolean };
  forest?: { label: number | null; est: number; lo: number; hi: number; log?: boolean; ref?: number };
  /** Contour and surface plots (0.28): which columns hold the two positions and the value, and how the plot is drawn. */
  surface?: {
    x?: number;
    y?: number;
    value?: number;
    map?: string;
    levels?: number;
    filled?: boolean;
    labels?: boolean;
    rotate?: number;
    tilt?: number;
    height?: number;
    mesh?: boolean;
  };
  /** 5 for graphs made by version 0.5 or later. */
  schema?: number;
}

export interface Drawing {
  id: string;
  kind: 'text' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'arc' | 'elbow' | 'bracket' | 'image';
  /** Position in px from the top left of the graph. Lines go from (x, y) to (x2, y2); shapes fill (x, y, x2, y2). */
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  text?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color: string;
  fill?: string;
  width?: number;
  pattern?: LinePattern;
  align?: 'start' | 'middle' | 'end';
  // Added in 0.9.
  /** Arrow heads of a line or corner line. 'arrow' drawings have one at the end. */
  heads?: 'none' | 'end' | 'start' | 'both';
  headSize?: number;
  headStyle?: 'filled' | 'open' | 'line';
  /** Corner lines: across then down, down then across, or a step. */
  route?: 'hv' | 'vh' | 'hvh';
  /** Brackets: ticks on one side, end caps across the line, or short ticks. */
  bracket?: 'side' | 'caps' | 'ticks';
  side?: 1 | -1;
  tick?: number;
  /** Text in the middle of a line or bracket. */
  label?: string;
  labelSize?: number;
  /** Rounded corners of a rectangle. */
  radius?: number;
  /** Rotation in degrees, for text and pictures. */
  rotate?: number;
  /** A border and background around text. */
  box?: boolean;
  boxFill?: string;
  boxWidth?: number;
  /** A picture, as a data URL. */
  src?: string;
  /** Locked objects cannot be moved or resized. */
  locked?: boolean;
  /** Text: its own font, superscript or subscript, and line spacing. */
  font?: string;
  script?: 'super' | 'sub';
  lineHeight?: number;
  // Added in 0.11.
  /** Text: wrap lines at this width in px. */
  wrap?: number;
  /** Pictures: the part cut off each side, as fractions of the picture (0 to 0.9). */
  crop?: { l: number; t: number; r: number; b: number };
  /** Objects with the same group id select and move together. */
  group?: string;
  /** Text: a live results table that shows an analysis's current results (0.12). */
  live?: { analysisId: string; rows?: number };
  /** Pictures: another graph of the project, drawn live as an inset (0.17). */
  inset?: string;
}

export interface StarOptions {
  analysisId: Id | null;
  show: 'significant' | 'all';
  /** letters (0.26): a, b, ab above the groups instead of brackets; groups sharing a letter do not differ. */
  label: 'stars' | 'p' | 'letters';
  fontSize: number;
  // Added in 0.5 (Pairwise Comparison Brackets).
  prefix?: 'P=' | 'p=' | 'P ' | 'none';
  threshold?: number | null; // only comparisons with P at or below this; null = all
  style?: 'bracket' | 'line' | 'lineTicks';
  lineWidth?: number;
  color?: string;
  distance?: number; // px between data and bracket
  hidden?: string[]; // "i:j" comparisons turned off on the Comparisons on Graph tab
  decimals?: number | null;
  /** Effect size written after the stars or P value (0.22): Cohen's d, or the difference between means. */
  effect?: 'none' | 'd' | 'diff';
  /** Brackets dragged by hand (0.30), by "dataSetA|dataSetB": px away from where they were placed. */
  moved?: Record<string, { dx: number; dy: number }>;
}

/** One thing placed on a layout page, in px (96 per inch) from the page's top left. */
export interface LayoutItem {
  id: string;
  kind: 'graph' | 'text' | 'image';
  graphId?: Id;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  fontSize?: number;
  bold?: boolean;
  align?: 'start' | 'middle' | 'end';
  src?: string;
  /** Graphs: a border drawn around the graph's box. */
  border?: boolean;
  /** Graphs: a panel letter (A, B, C…) drawn at the top left. */
  label?: string;
}

/** A layout page: several graphs, text and pictures arranged on one printed page (0.13). */
export interface Layout {
  id: Id;
  name: string;
  orientation: 'portrait' | 'landscape';
  items: LayoutItem[];
  /** Font and size of panel letters. */
  labelSize?: number;
  /** Page background. */
  background?: string;
  /** Paper (0.22): a printed page, or a figure as wide as one or two journal columns. */
  paper?: 'letter' | 'a4' | 'col1' | 'col15' | 'col2';
  /** Height of a column-width figure, in mm. */
  heightMm?: number;
  /** How the panel letters look (0.22). */
  letterStyle?: 'upper' | 'lower' | 'paren' | 'upperParen';
  /** Panel letters follow the graphs as they are added, moved or removed (0.25). */
  autoLetters?: boolean;
  /** Resolution used when the page is exported as a picture. */
  dpi?: number;
  /** One legend for the whole page instead of one in each panel (0.29). */
  sharedLegend?: boolean;
  /** Font size of the shared legend. */
  legendSize?: number;
}

/** An info sheet: notes and named constants kept with the project (0.13). */
export interface InfoSheet {
  id: Id;
  name: string;
  notes: string;
  constants: { name: string; value: string }[];
}

/** A script sheet (0.32): the user's own Python, run in the app's engine against one table. */
export interface ScriptSheet {
  id: Id;
  name: string;
  code: string;
  tableId?: Id;
  lastRun?: number;
}

export interface Project {
  formatVersion: 1;
  id: Id;
  title: string;
  tables: Record<Id, DataTable>;
  analyses: Record<Id, Analysis>;
  graphs: Record<Id, Graph>;
  /** Added in 0.13; missing in older files. */
  layouts?: Record<Id, Layout>;
  infos?: Record<Id, InfoSheet>;
  /** Script sheets (0.32). */
  scripts?: Record<Id, ScriptSheet>;
  /** Notes on any sheet, by sheet id (0.14). */
  notes?: Record<Id, string>;
  /** Colour tags on sheets, by sheet id (0.27). */
  tags?: Record<Id, string>;
  order: Id[]; // Navigator order of every sheet
  /** Named snapshots of the whole project, kept inside the file (0.22). data = the project as JSON, without versions. */
  versions?: ProjectVersion[];
  /** Data change log (0.23): every change to a data table, with the time. Kept in the file; undo does not erase it. */
  audit?: AuditEntry[];
  /** Figure and table numbering (0.31). Off until it is turned on. */
  numbering?: Partial<import('./numbering').NumberingSettings>;
}

export interface AuditEntry {
  at: number;
  what: string;
  tables: string[];
}

export interface ProjectVersion {
  id: Id;
  name: string;
  at: number;
  data: string;
}

export type SheetKind = 'table' | 'analysis' | 'graph' | 'layout' | 'info' | 'script';

export interface ResultCellObj {
  [k: string]: number | string | null;
}
export type ResultCell = number | string | null | ResultCellObj;
export interface ResultRow {
  label: string;
  cells: ResultCell[];
  fmt?: CellFmt;
  /** A format for each cell, for tables with mixed columns. */
  fmts?: CellFmt[];
  indent?: number;
  section?: boolean;
  /** Star summary of the P value in this row (0.24), shown beside it. */
  stars?: string;
}
export type CellFmt = 'sig4' | 'int' | 'pct' | 'p' | 'text' | 'tdf' | 'pm' | 'ci' | 'fdf' | 'df' | 'chidf';

export interface ResultTab {
  title: string;
  columns: string[];
  rows: ResultRow[];
  /** A chart drawn from the result's values instead of a table. */
  chart?: 'volcano' | 'roc' | 'blandAltman' | 'corrMatrix' | 'actualPredicted' | 'scree' | 'biplot' | { kind: string; [k: string]: unknown };
}
export interface AnalysisResult {
  tabs: ResultTab[];
  values?: { comparisons?: { i: number; j: number; p: number | null }[]; [k: string]: unknown };
}
