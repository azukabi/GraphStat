// 0.31: ready-made looks for a graph. The paper look is the default; the glass and translucent
// ones are for slides and talks, where a graph sits on a coloured background and is seen from the
// back of a room.
import type { DataSetFormat, Graph } from '../model/types';

export interface GraphStyle {
  id: string;
  label: string;
  note: string;
  /** Meant for a screen rather than a printed page. */
  slides?: boolean;
}

export const GRAPH_STYLES: GraphStyle[] = [
  { id: 'paper', label: 'Paper', note: 'Solid fills, black axes, white page: the look a journal expects.' },
  { id: 'glassLight', label: 'Frosted glass, light', note: 'A pale panel behind the data and see-through fills, on a white page.', slides: true },
  { id: 'glassDark', label: 'Frosted glass, dark', note: 'A dark slide with a lit panel and bright see-through fills.', slides: true },
  { id: 'clearLight', label: 'See-through, light', note: 'See-through fills with a crisp edge and no panel.', slides: true },
  { id: 'talkDark', label: 'For a talk, dark', note: 'Dark page, large type and thick lines, readable from the back of a room.', slides: true },
  { id: 'talkLight', label: 'For a talk, light', note: 'White page, large type and thick lines.', slides: true },
];

const bigText = (g: Graph, title: number, axis: number, axisTitle: number) => {
  g.titleSize = title;
  g.x = { ...g.x, fontSize: axis, titleSize: axisTitle };
  g.y = { ...g.y, fontSize: axis, titleSize: axisTitle };
  if (g.y2) g.y2 = { ...g.y2, fontSize: axis, titleSize: axisTitle };
};

const eachSet = (g: Graph, f: (fmt: DataSetFormat) => void) => {
  for (const id of Object.keys(g.formats)) f(g.formats[id]);
};

/** Big type runs the group names into each other; past three groups they go on a slant. */
const slantIfCrowded = (g: Graph) => {
  if (g.dataSetIds.length >= 4) g.x = { ...g.x, labelAngle: 45 };
};

/** Put one of the looks on a graph. Nothing about the data or the analysis changes. */
export function applyGraphStyle(g: Graph, id: string): void {
  g.styleId = id;
  switch (id) {
    case 'paper':
      g.x = { ...g.x, labelAngle: 0 };
      g.glass = undefined;
      g.pageBg = '#ffffff';
      g.plotBg = '#ffffff';
      g.axisColor = '#222222';
      g.textColor = undefined;
      g.axisWidth = 1;
      bigText(g, 16, 12, 13);
      eachSet(g, (f) => {
        f.barOpacity = 1;
        f.barBorderWidth = 1;
        f.barBorder = '#333333';
        f.symbolFill = 'solid';
        f.errorColor = '#333333';
        f.symbolSize = Math.min(f.symbolSize, 7);
        f.lineWidth = Math.max(1, Math.min(2, f.lineWidth));
      });
      return;
    case 'glassLight':
      g.pageBg = '#eef2f7';
      g.plotBg = '#ffffff';
      g.axisColor = '#2a3340';
      g.textColor = '#1d2430';
      g.glass = { on: true, tint: '#ffffff', opacity: 0.55, radius: 14, shadow: true, border: '#ffffff' };
      bigText(g, 18, 13, 14);
      eachSet(g, (f) => {
        f.barOpacity = 0.6;
        f.barBorderWidth = 1.2;
        f.barBorder = '#ffffff';
        f.errorColor = '#55606e';
        f.lineWidth = Math.max(2, f.lineWidth);
      });
      return;
    case 'glassDark':
      slantIfCrowded(g);
      g.pageBg = '#101624';
      g.plotBg = '#101624';
      g.axisColor = '#cdd7e6';
      g.textColor = '#f2f6ff';
      g.gridColor = '#2a3446';
      g.glass = { on: true, tint: '#8fb4ff', opacity: 0.14, radius: 16, shadow: true, border: '#7f9ad0' };
      bigText(g, 20, 14, 15);
      eachSet(g, (f) => {
        f.barOpacity = 0.55;
        f.barBorderWidth = 1.5;
        f.barBorder = '#e8eeff';
        f.errorColor = '#e8eeff';
        f.lineWidth = Math.max(2.5, f.lineWidth);
      });
      return;
    case 'clearLight':
      g.glass = undefined;
      g.pageBg = '#ffffff';
      g.plotBg = '#ffffff';
      g.axisColor = '#2a3340';
      g.textColor = '#1d2430';
      bigText(g, 18, 13, 14);
      eachSet(g, (f) => {
        f.barOpacity = 0.45;
        f.barBorderWidth = 1.5;
        f.barBorder = f.color;
        f.errorColor = '#333333';
        f.symbolFill = 'solid';
      });
      return;
    case 'talkDark':
      slantIfCrowded(g);
      g.glass = undefined;
      g.pageBg = '#111318';
      g.plotBg = '#111318';
      g.axisColor = '#e6ebf2';
      g.textColor = '#ffffff';
      g.gridColor = '#2c313b';
      g.axisWidth = 1.6;
      bigText(g, 24, 17, 19);
      eachSet(g, (f) => {
        f.barOpacity = 0.95;
        f.barBorderWidth = 0;
        f.errorColor = '#e6ebf2';
        f.symbolSize = Math.max(f.symbolSize, 9);
        f.lineWidth = Math.max(3, f.lineWidth);
      });
      return;
    case 'talkLight':
      slantIfCrowded(g);
      g.glass = undefined;
      g.pageBg = '#ffffff';
      g.plotBg = '#ffffff';
      g.axisColor = '#111111';
      g.textColor = '#111111';
      g.axisWidth = 1.6;
      bigText(g, 24, 17, 19);
      eachSet(g, (f) => {
        f.barOpacity = 1;
        f.barBorderWidth = 0;
        f.errorColor = '#111111';
        f.symbolSize = Math.max(f.symbolSize, 9);
        f.lineWidth = Math.max(3, f.lineWidth);
      });
      return;
    default:
      return;
  }
}

/** Why this look may not survive the printer, in one sentence, or nothing if it will. */
export function printWarning(g: Graph): string | null {
  const dark = (hex?: string) => {
    if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return false;
    const n = parseInt(hex.slice(1), 16);
    return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 90;
  };
  const faint = Object.values(g.formats).some((f) => (f.barOpacity ?? 1) < 0.35);
  if (dark(g.pageBg)) return 'A dark page is right for a slide, and heavy on a printer. Use "Paper" for the version you submit.';
  if (g.glass?.on && (g.glass.opacity ?? 1) < 0.2) return 'The panel is very faint; on paper it will be hard to see. It is made for a screen.';
  if (faint) return 'Some fills are under 35% solid, which can look washed out in print. Raise them, or use "Paper" for the submitted figure.';
  return null;
}
