import { describe, expect, it } from 'vitest';
import { placeLabels, textWidth } from './labelPlace';

describe('point label placement', () => {
  it('keeps labels apart when points crowd together', () => {
    const reqs = Array.from({ length: 12 }, (_, i) => ({ x: 100 + (i % 4) * 3, y: 100 + Math.floor(i / 4) * 3, text: `Gene ${i + 1}`, priority: 12 - i }));
    const out = placeLabels(reqs, { width: 400, height: 300 });
    expect(out.length).toBeGreaterThan(6);
    const boxes = out.map((l) => {
      const w = textWidth(l.text, 10);
      const x0 = l.anchor === 'start' ? l.x : l.anchor === 'end' ? l.x - w : l.x - w / 2;
      return { x0, x1: x0 + w, y0: l.y - 10, y1: l.y };
    });
    for (let a = 0; a < boxes.length; a++)
      for (let b = a + 1; b < boxes.length; b++) {
        const A = boxes[a];
        const B = boxes[b];
        expect(A.x0 < B.x1 && B.x0 < A.x1 && A.y0 < B.y1 && B.y0 < A.y1).toBe(false);
      }
    // The most important label is placed first, next to its point.
    expect(out[0].text).toBe('Gene 1');
    expect(out[0].leader).toBeUndefined();
  });
  it('stays inside the plot', () => {
    const out = placeLabels([{ x: 398, y: 2, text: 'Corner label' }], { width: 400, height: 300 });
    expect(out[0].anchor).toBe('end');
  });
});
