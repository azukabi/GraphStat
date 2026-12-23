import { describe, expect, it } from 'vitest';
import { describePlates, findKinetic, findPlates, kineticColumns, wellColumns } from './plateRead';

function grid(text: string) {
  return text.trim().split('\n').map((l) => l.split(',').map((c) => c.trim()));
}

const PLATE = `
Software,Reader export
Date,2026-03-04
Plate 1
,1,2,3,4
A,0.102,0.980,1.455,0.101
B,0.105,0.975,1.460,0.099
C,0.103,0.990,1.449,0.102
`;

describe('plate reader files', () => {
  it('finds a plate under its header lines', () => {
    const p = findPlates(grid(PLATE));
    expect(p).toHaveLength(1);
    expect(p[0].name).toBe('Plate 1');
    expect(p[0].rows).toEqual(['A', 'B', 'C']);
    expect(p[0].cols).toEqual([1, 2, 3, 4]);
    expect(p[0].values[1][2]).toBeCloseTo(1.46, 6);
  });

  it('turns wells into one row each', () => {
    const cols = wellColumns(findPlates(grid(PLATE)));
    expect(cols.map((c) => c.title)).toEqual(['Well', 'Row', 'Column', 'Reading']);
    expect(cols[0].values).toHaveLength(12);
    expect(cols[0].values[5]).toBe('B2');
    expect(cols[3].values[5]).toBeCloseTo(0.975, 6);
  });

  it('keeps two plates apart and names the Plate column', () => {
    const two = grid(`
Read 450
,1,2,3
A,0.10,0.20,0.30
B,0.11,0.21,0.31
Read 620
,1,2,3
A,0.01,0.02,0.03
B,0.011,0.021,0.031
`);
    const p = findPlates(two);
    expect(p).toHaveLength(2);
    expect(p.map((x) => x.name)).toEqual(['Read 450', 'Read 620']);
    const cols = wellColumns(p);
    expect(cols[0].title).toBe('Plate');
    expect(cols[0].values[0]).toBe('Read 450');
    expect(cols[0].values[6]).toBe('Read 620');
  });

  it('reads a block with no header line, and blanks what the reader could not read', () => {
    const p = findPlates(grid(`
A,0.10,0.20,OVRFLW
B,0.11,0.21,0.31
`));
    expect(p).toHaveLength(1);
    expect(p[0].cols).toEqual([1, 2, 3]);
    expect(p[0].values[0][2]).toBeNull();
  });

  it('finds a reading over time and gives it as three columns', () => {
    const k = findKinetic(grid(`
Kinetic read
Time,A1,A2,A3
0:00,0.10,0.12,0.11
0:30,0.20,0.23,0.21
1:00,0.31,0.35,0.30
`));
    expect(k).not.toBeNull();
    expect(k!.wells).toEqual(['A1', 'A2', 'A3']);
    expect(k!.times).toEqual([0, 30, 60]);
    const cols = kineticColumns(k!);
    expect(cols.map((c) => c.title)).toEqual(['Time', 'Well', 'Reading']);
    expect(cols[1].values[4]).toBe('A2');
    expect(cols[2].values[4]).toBeCloseTo(0.23, 6);
  });

  it('says plainly what it found', () => {
    expect(describePlates(findPlates(grid(PLATE)), null)).toBe('A plate of 3 × 4 wells.');
    expect(describePlates([], null)).toBe('');
  });

  it('leaves an ordinary table alone', () => {
    const p = findPlates(grid(`
Dose,Control,Treated
1,10,20
2,12,24
3,14,27
`));
    expect(p).toHaveLength(0);
    expect(findKinetic(grid(`
Dose,Control,Treated
1,10,20
2,12,24
`))).toBeNull();
  });
});
