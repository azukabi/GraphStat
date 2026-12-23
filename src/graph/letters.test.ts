import { describe, expect, it } from 'vitest';
import { compactLetters } from './stars';

describe('compact letter display', () => {
  it('no differences: one letter for all', () => {
    expect(compactLetters(3, [], [1, 2, 3])).toEqual(['a', 'a', 'a']);
  });
  it('every pair differs: one letter each, highest mean first', () => {
    expect(compactLetters(3, [[0, 1], [0, 2], [1, 2]], [1, 3, 2])).toEqual(['c', 'a', 'b']);
  });
  it('a chain: ends differ, the middle shares with both', () => {
    expect(compactLetters(3, [[0, 2]], [3, 2, 1])).toEqual(['a', 'ab', 'b']);
  });
});
