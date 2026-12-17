import { describe, expect, it } from 'vitest';
import { clampPanTarget } from '../../src/islands/anatomypan';

const center = { x: 0, y: 1, z: 0 };

describe('clampPanTarget', () => {
  it('leaves a target inside the allowed ball alone', () => {
    expect(clampPanTarget({ x: 0, y: 1.5, z: 0 }, center, 1)).toEqual({ x: 0, y: 1.5, z: 0 });
    expect(clampPanTarget(center, center, 1)).toEqual(center);
  });

  it('pulls a target that went too far up back to the edge, on the same line', () => {
    const c = clampPanTarget({ x: 0, y: 6, z: 0 }, center, 2);
    expect(c.x).toBeCloseTo(0);
    expect(c.y).toBeCloseTo(3);
    expect(c.z).toBeCloseTo(0);
  });

  it('keeps the direction of a diagonal pan', () => {
    const c = clampPanTarget({ x: 30, y: 1, z: 40 }, center, 5);
    expect(c.x).toBeCloseTo(3);
    expect(c.z).toBeCloseTo(4);
    expect(Math.hypot(c.x - center.x, c.y - center.y, c.z - center.z)).toBeCloseTo(5);
  });

  it('allows no pan at all for a zero or negative radius, and survives bad numbers', () => {
    expect(clampPanTarget({ x: 3, y: 1, z: 0 }, center, 0)).toEqual(center);
    expect(clampPanTarget({ x: 3, y: 1, z: 0 }, center, -2)).toEqual(center);
    const bad = clampPanTarget({ x: Number.NaN, y: 1, z: 0 }, center, 1);
    expect(Number.isNaN(bad.x)).toBe(true);
  });
});
