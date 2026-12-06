import { describe, expect, it } from 'vitest';
import { indexAtAngle, landingAngle, panelStep, pickIndex, radiusInPanels } from '../../src/islands/breakdrum';

describe('break drum math', () => {
  it('picks within range', () => {
    expect(pickIndex(20, () => 0)).toBe(0);
    expect(pickIndex(20, () => 0.999)).toBe(19);
    expect(pickIndex(20, () => 1)).toBe(19);
    expect(pickIndex(0)).toBe(-1);
  });
  it('lands the chosen panel at the front, turning forward', () => {
    for (const [current, index, extra] of [[0, 0, 4], [100, 5, 4], [725, 19, 3], [90, 2, 0]] as const) {
      const next = landingAngle(current, index, 20, extra);
      expect(next).toBeGreaterThanOrEqual(current + extra * 360);
      expect(indexAtAngle(next, 20)).toBe(index);
    }
  });
  it('sizes the drum from the panel count', () => {
    expect(panelStep(10)).toBe(36);
    expect(radiusInPanels(20)).toBeCloseTo(3.157, 2);
  });
});
