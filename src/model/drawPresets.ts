import type { Drawing } from './types';

/** A drawing tool: what a drag on the graph adds. */
export interface DrawPreset {
  label: string;
  group: 'shapes' | 'elbows' | 'lines' | 'labeled' | 'text';
  kind: Drawing['kind'];
  props?: Partial<Drawing>;
  /** Keep the drag square (circle, square). */
  square?: boolean;
  /** Keep the main line horizontal or vertical (brackets). */
  orient?: 'h' | 'v';
}

const LABEL = '****';

const lineSet = (prefix: string, group: DrawPreset['group'], extra: Partial<Drawing>): Record<string, DrawPreset> => ({
  [`${prefix}line`]: { label: 'Line', group, kind: 'line', props: { ...extra } },
  [`${prefix}arrow`]: { label: 'Arrow', group, kind: 'line', props: { heads: 'end', ...extra } },
  [`${prefix}arrow2`]: { label: 'Double arrow', group, kind: 'line', props: { heads: 'both', ...extra } },
  [`${prefix}caps`]: { label: 'Line with end caps', group, kind: 'bracket', props: { bracket: 'caps', ...extra }, orient: 'h' },
  [`${prefix}bracketUp`]: { label: 'Bracket, open at the top', group, kind: 'bracket', props: { bracket: 'side', side: -1, ...extra }, orient: 'h' },
  [`${prefix}ticks`]: { label: 'Line with ticks', group, kind: 'bracket', props: { bracket: 'ticks', side: 1, ...extra }, orient: 'h' },
  [`${prefix}step`]: { label: 'Step line', group, kind: 'elbow', props: { route: 'hvh', ...extra } },
  [`${prefix}bracketRight`]: { label: 'Bracket ]', group, kind: 'bracket', props: { bracket: 'side', side: 1, ...extra }, orient: 'v' },
  [`${prefix}bracketLeft`]: { label: 'Bracket [', group, kind: 'bracket', props: { bracket: 'side', side: -1, ...extra }, orient: 'v' },
  [`${prefix}bracketDown`]: { label: 'Bracket, open at the bottom', group, kind: 'bracket', props: { bracket: 'side', side: 1, ...extra }, orient: 'h' },
  [`${prefix}bracketUp2`]: { label: 'Bracket, open at the top (long)', group, kind: 'bracket', props: { bracket: 'side', side: -1, tick: 16, ...extra }, orient: 'h' },
});

export const DRAW_PRESETS: Record<string, DrawPreset> = {
  text: { label: 'Text', group: 'text', kind: 'text' },
  textBox: { label: 'Text in a box', group: 'text', kind: 'text', props: { box: true, boxFill: '#ffffff' } },
  circle: { label: 'Circle', group: 'shapes', kind: 'ellipse', square: true },
  ellipse: { label: 'Ellipse', group: 'shapes', kind: 'ellipse' },
  arc: { label: 'Arc', group: 'shapes', kind: 'arc' },
  square: { label: 'Square', group: 'shapes', kind: 'rect', square: true },
  rect: { label: 'Rectangle', group: 'shapes', kind: 'rect' },
  roundRect: { label: 'Rounded rectangle', group: 'shapes', kind: 'rect', props: { radius: 10 } },
  elbowHV: { label: 'Corner line, across then down', group: 'elbows', kind: 'elbow', props: { route: 'hv' } },
  elbowVH: { label: 'Corner line, down then across', group: 'elbows', kind: 'elbow', props: { route: 'vh' } },
  elbowArrowUp: { label: 'Corner arrow, across then up or down', group: 'elbows', kind: 'elbow', props: { route: 'hv', heads: 'end' } },
  elbowArrowRight: { label: 'Corner arrow, down then across', group: 'elbows', kind: 'elbow', props: { route: 'vh', heads: 'end' } },
  elbowArrow2: { label: 'Corner arrow, both ends', group: 'elbows', kind: 'elbow', props: { route: 'hv', heads: 'both' } },
  ...lineSet('', 'lines', {}),
  ...lineSet('t.', 'labeled', { label: LABEL }),
};
// The plain line and arrow keep their old tool names, so 'line' and 'arrow' are listed above.

export type DrawToolId = keyof typeof DRAW_PRESETS;

/** Standard strings offered for lines and brackets with text. */
export const LABEL_CHOICES = ['*', '**', '***', '****', 'ns', 'P < 0.05', 'P < 0.01', 'P < 0.001', 'P < 0.0001'];

/** Greek letters and symbols for the Special characters menu. */
export const SPECIAL_CHARS = 'αβγδεζηθικλμνξοπρστυφχψω ΑΒΓΔΕΘΛΞΠΣΦΨΩ ±×÷≈≠≤≥∞°µ‰√∑∏∫∂∆∇→←↑↓↔⇒§¶†‡•…′″‰℃Å²³¹½¼¾'.replace(/ /g, '');

/** Which defaults a drawing kind uses: text, lines, or shapes and pictures. */
function defaultsKey(kind: Drawing['kind']): 'text' | 'line' | 'shape' {
  return kind === 'text' ? 'text' : kind === 'line' || kind === 'arrow' || kind === 'elbow' || kind === 'bracket' ? 'line' : 'shape';
}

const DEFAULT_PROPS: Record<'text' | 'line' | 'shape', (keyof Drawing)[]> = {
  text: ['font', 'fontSize', 'color', 'bold', 'italic', 'underline', 'box', 'boxFill', 'boxWidth', 'lineHeight', 'align'],
  line: ['color', 'width', 'pattern', 'headStyle', 'headSize', 'labelSize'],
  shape: ['color', 'width', 'pattern', 'fill', 'radius'],
};

function readDefaults(): Record<string, Partial<Drawing>> {
  try {
    return JSON.parse(localStorage.getItem('gs.drawDefaults') ?? '{}');
  } catch {
    return {};
  }
}

/** The look the user set as the default for new objects of this kind ("Set as default for new objects"). */
export function drawDefaults(kind: Drawing['kind']): Partial<Drawing> {
  if (typeof localStorage === 'undefined') return {};
  return readDefaults()[defaultsKey(kind)] ?? {};
}

export function setDrawDefaults(d: Drawing | null, kind: Drawing['kind']) {
  const all = readDefaults();
  const key = defaultsKey(kind);
  if (!d) delete all[key];
  else {
    const pick: Partial<Drawing> = {};
    for (const k of DEFAULT_PROPS[key]) if (d[k] !== undefined) (pick as Record<string, unknown>)[k] = d[k];
    all[key] = pick;
  }
  localStorage.setItem('gs.drawDefaults', JSON.stringify(all));
}
