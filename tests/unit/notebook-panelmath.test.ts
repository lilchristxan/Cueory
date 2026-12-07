import { describe, expect, it } from 'vitest';
import { clampWidth, defaultWidth, limits, percent, widthFromKey, widthFromPointer } from '../../src/islands/notebook/panelmath';

describe('notes panel width maths', () => {
  it('limits are a quarter and three quarters of a wide window', () => {
    expect(limits(1440)).toEqual({ min: 360, max: 1080 });
  });
  it('keeps a writable floor on a tablet', () => {
    expect(limits(768)).toEqual({ min: 280, max: 576 });
  });
  it('clamps both ways and survives bad numbers', () => {
    expect(clampWidth(10, 1440)).toBe(360);
    expect(clampWidth(5000, 1440)).toBe(1080);
    expect(clampWidth(Number.NaN, 1440)).toBe(360);
  });
  it('default is inside the limits', () => {
    expect(defaultWidth(1440)).toBe(576);
    expect(defaultWidth(768)).toBe(307);
  });
  it('dragging the left edge sets the width to the distance from the right edge', () => {
    expect(widthFromPointer(720, 1440)).toBe(720);
    expect(widthFromPointer(1400, 1440)).toBe(360);
    expect(widthFromPointer(10, 1440)).toBe(1080);
  });
  it('reports a whole percentage', () => {
    expect(percent(720, 1440)).toBe(50);
    expect(percent(1080, 1440)).toBe(75);
  });
  it('arrow keys step by two percent, Home and End jump, other keys are ignored', () => {
    expect(widthFromKey('ArrowLeft', 576, 1440)).toBe(605);
    expect(widthFromKey('ArrowRight', 576, 1440)).toBe(547);
    expect(widthFromKey('ArrowLeft', 1080, 1440)).toBe(1080);
    expect(widthFromKey('Home', 576, 1440)).toBe(360);
    expect(widthFromKey('End', 576, 1440)).toBe(1080);
    expect(widthFromKey('a', 576, 1440)).toBeNull();
  });
});
