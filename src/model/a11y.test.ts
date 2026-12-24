import { describe, expect, it } from 'vitest';
import { contrast, graphDescription, luminance, readable, rgb, wrapFocus } from './a11y';
import { makeTable } from './table';
import { makeGraph } from '../graph/defaults';

describe('colour contrast', () => {
  it('reads the colours people actually write', () => {
    expect(rgb('#fff')).toEqual([255, 255, 255]);
    expect(rgb('#2563EB')).toEqual([37, 99, 235]);
    expect(rgb('rgb(10, 20, 30)')).toEqual([10, 20, 30]);
    expect(rgb('none')).toBeNull();
  });

  it('puts black on white at the top of the scale', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
    expect(luminance('#ffffff')).toBeCloseTo(1, 5);
  });

  it('knows that pale grey on white fails, and that bigger text is allowed less', () => {
    expect(readable('#aaaaaa', '#ffffff', 10)).toBe(false);
    expect(readable('#767676', '#ffffff', 10)).toBe(true);
    expect(readable('#949494', '#ffffff', 10)).toBe(false);
    expect(readable('#949494', '#ffffff', 20)).toBe(true);
  });

  it('says nothing about a colour it cannot read', () => {
    expect(contrast('url(#grad)', '#fff')).toBeNull();
    expect(readable('url(#grad)', '#fff', 8)).toBe(true);
  });
});

describe('what a screen reader is told', () => {
  it('describes the graph, its data and its axes', () => {
    const t = makeTable('Wound closure', 'raw', [
      { title: 'Control', values: [[1, 2, 3]] },
      { title: 'Treated', values: [[4, 5, 6]] },
    ]);
    const g = makeGraph(t);
    g.y = { ...g.y, title: 'Closure (%)' };
    const said = graphDescription(g, t);
    expect(said).toContain('Wound closure');
    expect(said).toContain('2 data sets');
    expect(said).toContain('Control, Treated');
    expect(said).toContain('Closure (%) up the side');
  });
});

describe('a dialog keeps the keyboard inside it', () => {
  const list = ['a', 'b', 'c'] as unknown as HTMLElement[];
  it('sends Tab from the last control back to the first', () => {
    expect(wrapFocus(list, list[2], false)).toBe(list[0]);
    expect(wrapFocus(list, list[1], false)).toBeNull();
  });
  it('sends Shift+Tab from the first control to the last', () => {
    expect(wrapFocus(list, list[0], true)).toBe(list[2]);
    expect(wrapFocus(list, list[1], true)).toBeNull();
  });
  it('does nothing when there is nothing to focus', () => {
    expect(wrapFocus([], null, false)).toBeNull();
  });
});
