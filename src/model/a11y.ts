// 0.31: the pieces of the keyboard and screen-reader pass that can be reasoned about on their own:
// colour contrast, a sentence that describes a graph out loud, and the order of a focus trap.
import type { DataTable, Graph } from './types';
import { typeLabel } from '../graph/defaults';

function channel(v: number) {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** A colour as r, g, b. Accepts #rgb, #rrggbb and rgb(...); anything else comes back as null. */
export function rgb(colour: string | undefined | null): [number, number, number] | null {
  if (!colour) return null;
  const c = colour.trim().toLowerCase();
  if (c === 'none' || c === 'transparent') return null;
  const named: Record<string, [number, number, number]> = { white: [255, 255, 255], black: [0, 0, 0] };
  if (named[c]) return named[c];
  const hex = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const h = hex[1];
    const full = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
  }
  const m = c.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const parts = m[1].split(',').map((x) => parseFloat(x));
    if (parts.length >= 3 && parts.every((v) => Number.isFinite(v))) return [parts[0], parts[1], parts[2]];
  }
  return null;
}

export function luminance(colour: string): number | null {
  const c = rgb(colour);
  if (!c) return null;
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
}

/** The WCAG contrast ratio, 1 (invisible) to 21 (black on white). */
export function contrast(a: string, b: string): number | null {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === null || lb === null) return null;
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** WCAG AA: 4.5 for ordinary text, 3 for text at 18pt or bold at 14pt. */
export function readable(fg: string, bg: string, fontPt: number, bold = false): boolean {
  const r = contrast(fg, bg);
  if (r === null) return true;
  const large = fontPt >= 18 || (bold && fontPt >= 14);
  return r >= (large ? 3 : 4.5);
}

/** What a screen reader should say about a graph that it cannot see. */
export function graphDescription(graph: Graph, table: DataTable | undefined): string {
  const bits: string[] = [];
  bits.push(graph.showTitle && graph.title ? `${graph.title}.` : `${graph.name}.`);
  bits.push(`A ${typeLabel(graph.type).toLowerCase()}`);
  if (table) {
    const sets = table.dataSets.length;
    bits.push(`of ${sets} data ${sets === 1 ? 'set' : 'sets'} from ${table.name}`);
    const named = table.dataSets.slice(0, 6).map((d) => d.title).filter(Boolean);
    if (named.length) bits.push(`(${named.join(', ')}${table.dataSets.length > named.length ? ', and more' : ''})`);
  }
  const x = graph.x?.title;
  const y = graph.y?.title;
  if (x || y) bits.push(`with ${[y ? `${y} up the side` : '', x ? `${x} along the bottom` : ''].filter(Boolean).join(' and ')}`);
  return `${bits.join(' ')}. The numbers behind it are in the data table.`;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Everything inside a container that the Tab key can reach, in order. */
export function focusables(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/** Where Tab (or Shift+Tab) should land when it would otherwise leave the dialog. */
export function wrapFocus(list: HTMLElement[], current: Element | null, back: boolean): HTMLElement | null {
  if (!list.length) return null;
  const i = list.indexOf(current as HTMLElement);
  if (back) return i <= 0 ? list[list.length - 1] : null;
  return i === list.length - 1 || i === -1 ? list[0] : null;
}
