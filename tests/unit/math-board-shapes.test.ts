import { describe, expect, it } from 'vitest';
import { LINE_STYLES, MIN_SHAPE, SHAPE_KINDS, constrainEnd, isTinyShape, shapeOutline, shapePath } from '../../src/lib/math-board/shapes';

describe('shapes', () => {
  it('names the five shapes and the three line styles in the order of the bar', () => {
    expect(SHAPE_KINDS).toEqual(['line', 'arrow', 'rectangle', 'circle', 'triangle']);
    expect(LINE_STYLES).toEqual(['solid', 'dashed', 'dotted']);
  });
  it('a line is its two points', () => {
    expect(shapePath('line', [10, 20], [50, 60])).toBe('M10 20L50 60');
    expect(shapeOutline('line', [10, 20], [50, 60])).toEqual([[10, 20], [50, 60]]);
  });
  it('an arrow adds a two-barb head at the end point', () => {
    const d = shapePath('arrow', [0, 0], [100, 0]);
    expect(d.startsWith('M0 0L100 0M')).toBe(true);
    const outline = shapeOutline('arrow', [0, 0], [100, 0]);
    expect(outline).toHaveLength(5);
    // The barbs lie behind the tip, one above and one below the line.
    expect(outline[2]![0]).toBeLessThan(100);
    expect(outline[2]![1] * outline[4]![1]).toBeLessThan(0);
  });
  it('a rectangle is the same whichever corner the drag starts from', () => {
    expect(shapePath('rectangle', [50, 60], [10, 20])).toBe(shapePath('rectangle', [10, 20], [50, 60]));
    expect(shapeOutline('rectangle', [10, 20], [50, 60])).toHaveLength(5);
  });
  it('a triangle has its point at the top middle of the box', () => {
    expect(shapeOutline('triangle', [0, 0], [100, 80])[0]).toEqual([50, 0]);
  });
  it('a circle is an ellipse inside the box, and its outline stays inside it', () => {
    const o = shapeOutline('circle', [0, 0], [100, 60]);
    expect(Math.min(...o.map((p) => p[0]))).toBeCloseTo(0, 0);
    expect(Math.max(...o.map((p) => p[1]))).toBeCloseTo(60, 0);
    expect(shapePath('circle', [0, 0], [100, 60])).toContain('A50 30');
  });
  it('a tap is too small to be a shape', () => {
    expect(isTinyShape([10, 10], [10 + MIN_SHAPE - 1, 12])).toBe(true);
    expect(isTinyShape([10, 10], [10 + MIN_SHAPE, 10])).toBe(false);
  });
  it('shift snaps a line to 45 degrees and makes the others regular', () => {
    const [x, y] = constrainEnd('line', [0, 0], [100, 12]);
    expect(x).toBeGreaterThan(95);
    expect(y).toBeCloseTo(0, 0);
    expect(constrainEnd('rectangle', [0, 0], [100, 40])).toEqual([100, 100]);
    expect(constrainEnd('circle', [0, 0], [-30, 80])).toEqual([-80, 80]);
  });
});
