import { describe, expect, it } from 'vitest';
import { isOffScreen } from '../../src/islands/boardfocus';

const box = (top: number, bottom: number) => ({ top, bottom, width: 84, height: bottom - top });

describe('isOffScreen', () => {
  it('is false for a field inside the window, even under a fixed bar', () => {
    expect(isOffScreen(box(398, 446), 844)).toBe(false);
    expect(isOffScreen(box(800, 848), 844)).toBe(false);
  });
  it('is true for a field wholly below or above the window', () => {
    expect(isOffScreen(box(1232, 1280), 844)).toBe(true);
    expect(isOffScreen(box(844, 892), 844)).toBe(true);
    expect(isOffScreen(box(-60, 0), 844)).toBe(true);
  });
  it('ignores a control with no size (hidden)', () => {
    expect(isOffScreen({ top: 2000, bottom: 2000, width: 0, height: 0 }, 844)).toBe(false);
  });
});
