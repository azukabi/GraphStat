// Color schemes for data sets. Every scheme is Graph stat's own selection,
// apart from Okabe-Ito and Viridis, which are published open palettes.

export interface Scheme {
  id: string;
  name: string;
  colors: string[];
  barOpacity: number;
  hollow?: boolean;
}

const BASE: Scheme[] = [
  // Bright, saturated colours with a deep navy: the default since 0.23.
  { id: 'vivid', name: 'Vivid (default)', colors: ['#0057ff', '#ff1e56', '#00b37e', '#ff8a00', '#8a2be2', '#00b4d8', '#e6007e', '#1b1b3a'], barOpacity: 0.8 },
  { id: 'deep', name: 'Deep', colors: ['#0b2a6f', '#9b0d2a', '#00524a', '#4b0f73', '#b34700', '#0b5d7a', '#7a0a45', '#1f1f1f'], barOpacity: 0.85 },
  { id: 'boldContrast', name: 'Bold contrast (dark and bright)', colors: ['#10216b', '#ff3d00', '#00897b', '#ffc400', '#6a1b9a', '#00b0ff', '#c51162', '#212121'], barOpacity: 0.85 },
  { id: 'harbor', name: 'Harbor (soft)', colors: ['#2c6bb3', '#d0473f', '#1b998b', '#e3a33b', '#6b4fa0', '#5c8a3c', '#a1583a', '#cf5f9c'], barOpacity: 0.3 },
  { id: 'mono', name: 'Black and White', colors: ['#000000'], barOpacity: 0, hollow: false },
  { id: 'gray', name: 'Grayscale', colors: ['#222222', '#666666', '#999999', '#444444', '#bbbbbb', '#777777', '#333333', '#aaaaaa'], barOpacity: 0.35 },
  { id: 'colors', name: 'Colors', colors: ['#1f4fd8', '#e0262b', '#1f9e3a', '#8e2bb5', '#f08a00', '#00a2c7', '#c2185b', '#6d6d6d'], barOpacity: 0.35 },
  { id: 'light', name: 'Light', colors: ['#7eb6e9', '#f29b9b', '#93d6a6', '#c9a7e3', '#f7c58a', '#8fd8e3', '#e9a3c4', '#bdbdbd'], barOpacity: 0.75 },
  { id: 'dark', name: 'Dark', colors: ['#16325c', '#7a1c1c', '#1d5232', '#4a1f66', '#7a4300', '#0d5866', '#6b0f38', '#333333'], barOpacity: 0.45 },
  { id: 'solid', name: 'Solid bars', colors: ['#3a7bd5', '#e4572e', '#29a36a', '#f3a712', '#7d5ba6', '#3fa7d6', '#a63d40', '#6b8f71'], barOpacity: 1 },
  { id: 'pastel', name: 'Pastel', colors: ['#8fb8de', '#f4a6a6', '#9fd8cb', '#f9d58c', '#c3b1e1', '#b5d99c', '#f7c59f', '#e6a8d7'], barOpacity: 0.8 },
  { id: 'okabe', name: 'Colorblind safe 1 (Okabe-Ito)', colors: ['#0072b2', '#e69f00', '#009e73', '#cc79a7', '#56b4e9', '#d55e00', '#f0e442', '#000000'], barOpacity: 0.35 },
  { id: 'tolBright', name: 'Colorblind safe 2 (Tol bright)', colors: ['#4477aa', '#ee6677', '#228833', '#ccbb44', '#66ccee', '#aa3377', '#bbbbbb'], barOpacity: 0.4 },
  { id: 'tolMuted', name: 'Colorblind safe 3 (Tol muted)', colors: ['#332288', '#88ccee', '#44aa99', '#117733', '#999933', '#ddcc77', '#cc6677', '#882255', '#aa4499'], barOpacity: 0.4 },
  { id: 'viridis', name: 'Viridis', colors: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725', '#31688e', '#35b779', '#90d743'], barOpacity: 0.45 },
  { id: 'magma', name: 'Magma', colors: ['#000004', '#3b0f70', '#8c2981', '#de4968', '#fe9f6d', '#fcfdbf'], barOpacity: 0.45 },
  { id: 'inferno', name: 'Inferno', colors: ['#000004', '#420a68', '#932667', '#dd513a', '#fca50a', '#fcffa4'], barOpacity: 0.45 },
  { id: 'plasma', name: 'Plasma', colors: ['#0d0887', '#6a00a8', '#b12a90', '#e16462', '#fca636', '#f0f921'], barOpacity: 0.45 },
];

/** Every colour scheme, with semi-transparent versions of the coloured ones. */
export const SCHEMES: Scheme[] = [
  ...BASE,
  ...BASE.filter((s) => ['vivid', 'colors', 'viridis', 'magma', 'inferno', 'plasma', 'okabe'].includes(s.id)).map((s) => ({ ...s, id: `${s.id}-semi`, name: `${s.name.replace(/ \(.*\)$/, '')} (semi-transparent)`, colors: s.colors.map((c) => c + 'b3'), barOpacity: 0.25 })),
];

export function schemeById(id: string): Scheme {
  return SCHEMES.find((s) => s.id === id) || userSchemes().find((s) => s.id === id) || SCHEMES[0];
}

// Schemes the user defines from a graph's colours, and the recently used ones.
// Kept on this computer (local storage), like the original's own schemes.
const USER_KEY = 'gs.userSchemes';
const RECENT_KEY = 'gs.recentSchemes';

function readJson<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null');
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

export function userSchemes(): Scheme[] {
  if (typeof localStorage === 'undefined') return [];
  const list = readJson<Scheme[]>(USER_KEY, []);
  return Array.isArray(list) ? list.filter((s) => s && typeof s.id === 'string' && Array.isArray(s.colors) && s.colors.length > 0) : [];
}

export function saveUserScheme(name: string, colors: string[], barOpacity: number): Scheme {
  const list = userSchemes();
  const existing = list.find((s) => s.name === name);
  const scheme: Scheme = { id: existing?.id ?? `user-${Date.now().toString(36)}`, name, colors, barOpacity };
  localStorage.setItem(USER_KEY, JSON.stringify(existing ? list.map((s) => (s.id === scheme.id ? scheme : s)) : [...list, scheme]));
  return scheme;
}

export function deleteUserScheme(id: string) {
  localStorage.setItem(USER_KEY, JSON.stringify(userSchemes().filter((s) => s.id !== id)));
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentSchemeIds().filter((x) => x !== id)));
}

export function recentSchemeIds(): string[] {
  if (typeof localStorage === 'undefined') return [];
  const v = readJson<string[]>(RECENT_KEY, []);
  return Array.isArray(v) ? v : [];
}

export function noteSchemeUsed(id: string) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentSchemeIds().filter((x) => x !== id)].slice(0, 4)));
}

/** Built-in schemes followed by the user's own. */
export function allSchemes(): Scheme[] {
  return [...SCHEMES, ...userSchemes()];
}
