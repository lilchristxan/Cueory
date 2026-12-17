import { describe, expect, it } from 'vitest';
import {
  SYRINGE_LEN, SYRINGE_MAX, SYRINGE_X0, checkSyringe, clampV, nudgeFromKey, plungerX, readingText, syringeHint, syringeLabels, syringeTicks,
} from '../../src/lib/math-board/syringe';

describe('syringe', () => {
  it('has 101 marks and 10 labels, 0.5 in the middle', () => {
    expect(syringeTicks()).toHaveLength(101);
    const labels = syringeLabels();
    expect(labels).toHaveLength(10);
    expect(labels[4]!.text).toBe('0.5');
    expect(labels[9]!.text).toBe('1.0');
  });
  it('long marks every tenth, medium every half tenth', () => {
    const t = syringeTicks();
    expect(t[10]!.len).toBeGreaterThan(t[5]!.len);
    expect(t[5]!.len).toBeGreaterThan(t[1]!.len);
  });
  it('maps readings to the drawing and clamps', () => {
    expect(plungerX(0)).toBe(SYRINGE_X0);
    expect(plungerX(SYRINGE_MAX)).toBe(SYRINGE_X0 + SYRINGE_LEN);
    expect(clampV(-4)).toBe(0);
    expect(clampV(140)).toBe(100);
    expect(readingText(30)).toBe('0.30');
  });
  it('judges only after a check was asked for', () => {
    expect(checkSyringe(30, 50, false)).toBe('idle');
    expect(checkSyringe(30, 50, true)).toBe('less');
    expect(checkSyringe(60, 50, true)).toBe('more');
    expect(checkSyringe(50, 50, true)).toBe('right');
    expect(syringeHint('less')).toMatch(/less/);
    expect(syringeHint('more')).toMatch(/more/);
    expect(syringeHint('right')).toBe('');
  });
  it('arrow keys nudge a hundredth, Shift a tenth, never past the ends', () => {
    expect(nudgeFromKey(50, 'ArrowRight')).toBe(51);
    expect(nudgeFromKey(50, 'ArrowLeft')).toBe(49);
    expect(nudgeFromKey(50, 'ArrowRight', true)).toBe(60);
    expect(nudgeFromKey(100, 'ArrowRight')).toBe(100);
    expect(nudgeFromKey(0, 'ArrowLeft')).toBe(0);
    expect(nudgeFromKey(50, 'Home')).toBe(0);
    expect(nudgeFromKey(50, 'End')).toBe(100);
    expect(nudgeFromKey(50, 'a')).toBeNull();
  });
});
