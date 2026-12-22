// Colour maps for heat maps. Viridis, Magma, Inferno and Plasma are the
// open matplotlib colour maps (CC0), sampled at nine stops.
export const HEAT_MAPS: { id: string; label: string; stops: string[] }[] = [
  { id: 'viridis', label: 'Viridis', stops: ['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30', '#fde725'] },
  { id: 'magma', label: 'Magma', stops: ['#000004', '#1c1044', '#4f127b', '#812581', '#b5367a', '#e55964', '#fb8761', '#fec287', '#fcfdbf'] },
  { id: 'inferno', label: 'Inferno', stops: ['#000004', '#1f0c48', '#550f6d', '#88226a', '#ba3655', '#e35933', '#f98e09', '#f9cb35', '#fcffa4'] },
  { id: 'plasma', label: 'Plasma', stops: ['#0d0887', '#46039f', '#7201a8', '#9c179e', '#bd3786', '#d8576b', '#ed7953', '#fb9f3a', '#f0f921'] },
  { id: 'blueRed', label: 'Blue - white - red', stops: ['#2166ac', '#4393c3', '#92c5de', '#d1e5f0', '#f7f7f7', '#fddbc7', '#f4a582', '#d6604d', '#b2182b'] },
  { id: 'gray', label: 'Grayscale', stops: ['#000000', '#202020', '#404040', '#606060', '#808080', '#a0a0a0', '#c0c0c0', '#e0e0e0', '#ffffff'] },
];

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Colour at t (0 to 1) along a colour map. */
export function heatColor(mapId: string, t: number): string {
  const stops = (HEAT_MAPS.find((m) => m.id === mapId) ?? HEAT_MAPS[0]).stops;
  const u = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(u));
  const f = u - i;
  const a = hex(stops[i]);
  const b = hex(stops[i + 1]);
  const m = a.map((v, k) => Math.round(v + (b[k] - v) * f));
  return `#${m.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
