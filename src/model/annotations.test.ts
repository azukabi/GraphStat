import { beforeEach, describe, expect, it } from 'vitest';
import { addAnnotationTo, annotationSummary, deleteAnnotation, loadAnnotations, renameAnnotation, saveAnnotation } from './annotations';
import type { Drawing, Graph } from './types';

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

const text = (id: string, t: string): Drawing => ({ id, kind: 'text', x: 10, y: 20, text: t, color: '#000' });
const arrow: Drawing = { id: 'd2', kind: 'arrow', x: 5, y: 5, x2: 40, y2: 60, color: '#d00' };

describe('saved annotations', () => {
  beforeEach(() => {
    (globalThis as unknown as { localStorage: Storage }).localStorage = fakeStorage();
  });

  it('saves a set and reads it back', () => {
    saveAnnotation('Significance', [text('d1', '*'), arrow]);
    const list = loadAnnotations();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('Significance');
    expect(list[0].drawings).toHaveLength(2);
  });

  it('saving the same name again replaces it', () => {
    saveAnnotation('Note', [text('d1', 'first')]);
    saveAnnotation('Note', [text('d1', 'second')]);
    const list = loadAnnotations();
    expect(list).toHaveLength(1);
    expect(list[0].drawings[0].text).toBe('second');
  });

  it('drops a copy onto a graph without reusing ids', () => {
    saveAnnotation('Note', [text('d1', 'hello'), arrow]);
    const g = { drawings: [text('keep', 'already here')] } as unknown as Graph;
    const added = addAnnotationTo(g, loadAnnotations()[0], 12, 8);
    expect(g.drawings).toHaveLength(3);
    expect(added[0].id).not.toBe('d1');
    expect(added[0].x).toBe(22);
    expect(added[1].x2).toBe(52);
    expect(added[1].y2).toBe(68);
  });

  it('renames and deletes', () => {
    saveAnnotation('One', [text('d1', 'x')]);
    const id = loadAnnotations()[0].id;
    expect(renameAnnotation(id, 'Two')[0].name).toBe('Two');
    expect(deleteAnnotation(id)).toHaveLength(0);
  });

  it('describes what a set holds', () => {
    saveAnnotation('Mix', [text('d1', 'P < 0.05'), arrow]);
    expect(annotationSummary(loadAnnotations()[0])).toContain('1 text');
    expect(annotationSummary(loadAnnotations()[0])).toContain('P < 0.05');
  });

  it('an empty name or no drawings saves nothing', () => {
    saveAnnotation('  ', [text('d1', 'x')]);
    saveAnnotation('Empty', []);
    expect(loadAnnotations()).toHaveLength(0);
  });
});
