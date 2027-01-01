// Preferences (0.13): defaults for new graphs, how results are shown, and autosave. Kept in localStorage.

export interface Prefs {
  /** Font of new graphs. */
  font: string;
  /** Size of new graphs, as a factor of the built-in size. */
  graphScale: number;
  /** Color scheme id of new graphs ('' = the built-in one). */
  colorScheme: string;
  /** Show the title on new graphs. */
  showTitle: boolean;
  /** Significant digits in results tables. */
  digits: number;
  /** Decimal places of P values (smaller P values show as <0.0001 or <0.001). */
  pDecimals: 3 | 4;
  /** Seconds between autosaves; 0 = off. */
  autosaveSec: number;
  /** Show "How to read these results" notes on results sheets (0.15). */
  explain: boolean;
  /** Light, dark or as the computer is set (0.17). Graphs stay white. */
  theme: 'light' | 'dark' | 'system';
}

export const DEFAULT_PREFS: Prefs = { font: 'Arial', graphScale: 1, colorScheme: '', showTitle: true, digits: 4, pDecimals: 4, autosaveSec: 30, explain: true, theme: 'light' };

const KEY = 'gs.prefs';
let cache: Prefs | null = null;

export function prefs(): Prefs {
  if (cache) return cache;
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    cache = { ...DEFAULT_PREFS, ...(v ? (JSON.parse(v) as Partial<Prefs>) : {}) };
  } catch {
    cache = { ...DEFAULT_PREFS };
  }
  return cache;
}

const listeners = new Set<() => void>();
export function onPrefs(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setPrefs(p: Partial<Prefs>) {
  cache = { ...prefs(), ...p };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* storage unavailable */
  }
  listeners.forEach((f) => f());
}

/** Put the chosen theme on the page, and follow the computer when the choice is 'system'. */
export function applyTheme() {
  if (typeof document === 'undefined') return;
  const t = prefs().theme;
  const mq = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null;
  document.documentElement.dataset.theme = t === 'dark' || (t === 'system' && mq?.matches) ? 'dark' : 'light';
}
let themeWired = false;
export function startTheme() {
  applyTheme();
  if (themeWired) return;
  themeWired = true;
  onPrefs(applyTheme);
  if (typeof matchMedia !== 'undefined') matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
}
