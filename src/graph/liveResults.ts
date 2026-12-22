// Results tables pasted on a graph that follow their analysis: when the data change and the
// analysis runs again, the text on the graph changes with it.
import { useStore } from '../model/store';
import { formatResult } from '../model/format';
import type { Drawing } from '../model/types';

/** The lines of an analysis's first results table, as pasted on a graph. */
export function resultLines(analysisId: string, maxRows = 14): string[] | undefined {
  const s = useStore.getState();
  const a = s.project.analyses[analysisId];
  const res = s.results[analysisId]?.result;
  if (!a || !res) return undefined;
  const tab = res.tabs.find((x) => !x.chart) ?? res.tabs[0];
  if (!tab) return undefined;
  return [
    a.name,
    ...tab.rows
      .filter((r) => !r.section && r.cells.some((c) => c !== null && c !== ''))
      .slice(0, maxRows)
      .map((r) => `${r.label}  ${r.cells.map((c, i) => formatResult(r, c, i)).filter(Boolean).join('  ')}${r.stars ? ` ${r.stars}` : ''}`),
  ];
}

/** The text a text box shows: its own, or for a live results table the analysis's current results. */
export function drawingText(d: Drawing): string {
  if (d.live) {
    const lines = resultLines(d.live.analysisId, d.live.rows ?? 14);
    if (lines) return lines.join('\n');
    if (!useStore.getState().project.analyses[d.live.analysisId]) return `${d.text ?? ''}\n(the analysis was deleted)`;
  }
  return withConstants(d.text ?? '');
}

/** Replace {name} with the value of an info sheet constant of that name (0.13). Unknown names stay as typed. */
export function withConstants(text: string): string {
  if (!text.includes('{')) return text;
  const infos = Object.values(useStore.getState().project.infos ?? {});
  if (!infos.length) return text;
  const map = new Map<string, string>();
  for (const i of infos) for (const c of i.constants) if (c.name.trim()) map.set(c.name.trim().toLowerCase(), c.value);
  return text.replace(/\{([^{}\n]{1,40})\}/g, (m, k: string) => map.get(k.trim().toLowerCase()) ?? m);
}
