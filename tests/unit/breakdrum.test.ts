import { describe, expect, it } from 'vitest';
import { indexAtAngle, landingAngle, panelStep, pickIndex, radiusInPanels } from '../../src/islands/breakdrum';

const fixed = (value: number) => (array: Uint32Array) => { array[0] = value; return array; };

describe('break drum math', () => {
  it('picks within range and rejects the biased tail', () => {
    expect(pickIndex(20, fixed(0))).toBe(0);
    expect(pickIndex(20, fixed(19 * Math.floor(0x100000000 / 20)))).toBe(19);
    let calls = 0;
    const biased = (array: Uint32Array) => { array[0] = calls++ === 0 ? 0xffffffff : Math.floor(0x100000000 / 3) + 7; return array; };
    expect(pickIndex(3, biased)).toBe(1);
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
