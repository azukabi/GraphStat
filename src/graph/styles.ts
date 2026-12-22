// Graph style presets (0.15): a graph's look saved under a name and applied to other graphs.
// A style holds fonts, text sizes, frame, gridlines, axis appearance and data set formats.
// It never holds data, titles, axis ranges or size. Saved styles live in localStorage.
import type { Axis, DataSetFormat, Graph } from '../model/types';

export interface GraphStyle {
  id: string;
  name: string;
  builtIn?: boolean;
  /** Graph-level keys. A saved style resets keys it does not hold to their defaults. */
  graph: Partial<Graph>;
  /** Applied to the X, left Y and right Y axes. */
  axis: Partial<Axis>;
  /** Formats by data set position, repeated when the graph has more data sets. */
  formats?: Partial<DataSetFormat>[];
  /** Applied to every data set after `formats`. */
  all?: Partial<DataSetFormat>;
}

export const STYLE_GRAPH_KEYS: (keyof Graph)[] = [
  'font', 'titleSize', 'titleBold', 'titleItalic', 'colorScheme',
  'frame', 'gridY', 'axisColor', 'axisWidth', 'plotBg', 'pageBg', 'majorGrid', 'minorGrid', 'gridColor', 'gridWidth', 'gridPattern',
];
export const STYLE_AXIS_KEYS: (keyof Axis)[] = [
  'fontSize', 'titleSize', 'titleBold', 'titleItalic', 'numberBold', 'tickDirection', 'tickLength', 'labelAngle',
];
const FORMAT_SKIP: (keyof DataSetFormat)[] = ['legendText', 'legend'];

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const OKABE_ITO = ['#0072B2', '#E69F00', '#009E73', '#D55E00', '#CC79A7', '#56B4E9', '#F0E442', '#000000'];
const GREYS = ['#ffffff', '#bdbdbd', '#636363', '#000000'];

const palette = (colors: string[], fill: (c: string) => Partial<DataSetFormat> = (c) => ({ color: c, barFill: c, barBorder: c })) => colors.map(fill);

export const BUILT_IN_STYLES: GraphStyle[] = [
  {
    id: 'bw-journal',
    name: 'Journal, black and white',
    builtIn: true,
    graph: { font: 'Arial', titleSize: 12, titleBold: true, frame: 'axes', gridY: false, majorGrid: 'none', minorGrid: 'none', axisColor: '#000000', axisWidth: 1, plotBg: '#ffffff', pageBg: '#ffffff' },
    axis: { fontSize: 9, titleSize: 10, titleBold: false, tickDirection: 'out', tickLength: 'short', labelAngle: 0 },
    formats: palette(GREYS, (c) => ({ color: '#000000', barFill: c, barBorder: '#000000', symbolFill: c === '#ffffff' ? 'hollow' : 'solid' })),
    all: { errorColor: '#000000', errorWidth: 1, barBorderWidth: 1, lineWidth: 1, symbolSize: 6, errorCap: 4, barOpacity: 1, symbolBorderColor: '#000000' },
  },
  {
    id: 'color-journal',
    name: 'Journal, color (safe for color blindness)',
    builtIn: true,
    graph: { font: 'Arial', titleSize: 12, titleBold: true, frame: 'axes', gridY: false, majorGrid: 'none', minorGrid: 'none', axisColor: '#000000', axisWidth: 1, plotBg: '#ffffff', pageBg: '#ffffff' },
    axis: { fontSize: 9, titleSize: 10, titleBold: false, tickDirection: 'out', tickLength: 'short', labelAngle: 0 },
    formats: palette(OKABE_ITO),
    all: { errorColor: '#000000', errorWidth: 1, barBorderWidth: 1, lineWidth: 1.25, symbolSize: 6, errorCap: 4, barOpacity: 1 },
  },
  {
    id: 'presentation',
    name: 'Presentation (large text, thick lines)',
    builtIn: true,
    graph: { font: 'Arial', titleSize: 22, titleBold: true, frame: 'axes', gridY: false, majorGrid: 'none', minorGrid: 'none', axisColor: '#000000', axisWidth: 2.5, plotBg: '#ffffff', pageBg: '#ffffff' },
    axis: { fontSize: 16, titleSize: 18, titleBold: true, tickDirection: 'out', tickLength: 'long', labelAngle: 0 },
    formats: palette(['#1f5fa8', '#d1495b', '#2a9d5c', '#edae49']),
    all: { errorColor: '#222222', errorWidth: 2.5, barBorderWidth: 2.5, lineWidth: 3, symbolSize: 11, errorCap: 8, barOpacity: 1 },
  },
  {
    id: 'minimal',
    name: 'Minimal with light gridlines',
    builtIn: true,
    graph: { font: 'Helvetica', titleSize: 14, titleBold: false, frame: 'offset', gridY: true, majorGrid: 'y', minorGrid: 'none', gridColor: '#e3e3e3', gridWidth: 1, axisColor: '#555555', axisWidth: 1, plotBg: '#ffffff', pageBg: '#ffffff' },
    axis: { fontSize: 11, titleSize: 12, titleBold: false, tickDirection: 'out', tickLength: 'short', labelAngle: 0 },
    formats: palette(['#4c72b0', '#dd8452', '#55a868', '#c44e52', '#8172b3']),
    all: { errorColor: '#555555', errorWidth: 1.25, barBorderWidth: 0, lineWidth: 1.5, symbolSize: 7, errorCap: 0, barOpacity: 0.85 },
  },
];

const KEY = 'gs.graphStyles';

export function userStyles(): GraphStyle[] {
  try {
    const v = localStorage.getItem(KEY);
    return v ? (JSON.parse(v) as GraphStyle[]) : [];
  } catch {
    return [];
  }
}

function writeUserStyles(list: GraphStyle[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function allStyles(): GraphStyle[] {
  return [...BUILT_IN_STYLES, ...userStyles()];
}

/** Capture the look of a graph as a style. */
export function styleFromGraph(g: Graph, name: string): GraphStyle {
  const graph: Partial<Graph> = {};
  for (const k of STYLE_GRAPH_KEYS) if (g[k] !== undefined) (graph as Record<string, unknown>)[k] = clone(g[k]);
  const axis: Partial<Axis> = {};
  for (const k of STYLE_AXIS_KEYS) if (g.y[k] !== undefined) (axis as Record<string, unknown>)[k] = clone(g.y[k]);
  const formats = g.dataSetIds
    .map((id) => g.formats[id])
    .filter(Boolean)
    .map((f) => {
      const c = clone(f) as Partial<DataSetFormat>;
      for (const k of FORMAT_SKIP) delete c[k];
      return c;
    });
  return { id: `u${Date.now().toString(36)}`, name, graph, axis, formats };
}

/** Save a style; a style with the same name is replaced. */
export function saveStyle(s: GraphStyle) {
  const list = userStyles().filter((x) => x.name.toLowerCase() !== s.name.toLowerCase());
  list.push(s);
  writeUserStyles(list);
}

export function deleteStyle(id: string) {
  writeUserStyles(userStyles().filter((x) => x.id !== id));
}

/** Apply a style to a graph (works on immer drafts). */
export function applyStyle(g: Graph, s: GraphStyle) {
  const full = !s.builtIn;
  const gr = g as unknown as Record<string, unknown>;
  for (const k of STYLE_GRAPH_KEYS) {
    const v = (s.graph as Record<string, unknown>)[k];
    if (v !== undefined) gr[k] = clone(v);
    else if (full && k !== 'colorScheme') delete gr[k];
  }
  for (const a of [g.x, g.y, g.y2]) {
    if (!a) continue;
    const ar = a as unknown as Record<string, unknown>;
    for (const k of STYLE_AXIS_KEYS) {
      const v = (s.axis as Record<string, unknown>)[k];
      if (v !== undefined) ar[k] = clone(v);
    }
  }
  g.dataSetIds.forEach((id, i) => {
    const f = g.formats[id];
    if (!f) return;
    const src = s.formats?.length ? s.formats[i % s.formats.length] : undefined;
    const keep = { legendText: f.legendText, legend: f.legend };
    g.formats[id] = { ...f, ...(src ? clone(src) : {}), ...(s.all ? clone(s.all) : {}), ...keep } as DataSetFormat;
    if (keep.legendText === undefined) delete g.formats[id].legendText;
    if (keep.legend === undefined) delete g.formats[id].legend;
  });
}
