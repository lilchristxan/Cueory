import { describe, expect, it } from 'vitest';
import { clampPos, defaultPos, freeHeight, DOCK_MARGIN, moveByKey, STEP, STEP_BIG } from '../../src/lib/math-board/calcdock';

const vp = { w: 390, h: 844 };
const size = { w: 252, h: 400 };

describe('calculator dock', () => {
  it('clamps every edge so the whole panel stays on screen', () => {
    expect(clampPos({ x: -50, y: -50 }, size, vp)).toEqual({ x: DOCK_MARGIN, y: DOCK_MARGIN });
    expect(clampPos({ x: 999, y: 999 }, size, vp)).toEqual({ x: 390 - 252 - DOCK_MARGIN, y: 844 - 400 - DOCK_MARGIN });
    expect(clampPos({ x: 100, y: 200 }, size, vp)).toEqual({ x: 100, y: 200 });
  });
  it('a panel wider than the window sticks to the margin instead of going negative', () => {
    expect(clampPos({ x: 50, y: 50 }, { w: 500, h: 900 }, vp)).toEqual({ x: DOCK_MARGIN, y: DOCK_MARGIN });
  });
  it('arrow keys move by a step and Shift by a bigger one', () => {
    const p = { x: 60, y: 200 };
    expect(moveByKey(p, 'ArrowLeft', false, size, vp)).toEqual({ x: 60 - STEP, y: 200 });
    expect(moveByKey(p, 'ArrowDown', false, size, vp)).toEqual({ x: 60, y: 200 + STEP });
    expect(moveByKey(p, 'ArrowUp', true, size, vp)).toEqual({ x: 60, y: 200 - STEP_BIG });
    expect(moveByKey(p, 'ArrowRight', true, size, vp)).toEqual({ x: 60 + STEP_BIG, y: 200 });
  });
  it('keyboard moves cannot leave the window, and other keys do nothing', () => {
    expect(moveByKey({ x: DOCK_MARGIN, y: DOCK_MARGIN }, 'ArrowLeft', true, size, vp)).toEqual({ x: DOCK_MARGIN, y: DOCK_MARGIN });
    expect(moveByKey({ x: 130, y: 436 }, 'ArrowDown', true, size, vp)).toEqual({ x: 130, y: 436 });
    expect(moveByKey({ x: 1, y: 1 }, 'a', false, size, vp)).toBeNull();
  });
  it('opens in the lower right, inside the window, resting on the tools measured under it', () => {
    const d = defaultPos(size, vp, { top: 0, bottom: 62 });
    expect(d.x).toBe(390 - 252 - 12);
    expect(d.y + size.h).toBe(844 - 62 - DOCK_MARGIN);
    expect(defaultPos(size, { w: 1440, h: 900 })).toEqual({ x: 1440 - 252 - 12, y: 900 - 400 - DOCK_MARGIN });
  });
  it('knows how much height is free between the header and the tools', () => {
    expect(freeHeight({ w: 844, h: 390 }, { top: 56, bottom: 56 })).toBe(390 - 56 - 56 - 2 * DOCK_MARGIN);
    expect(freeHeight({ w: 100, h: 50 }, { top: 40, bottom: 40 })).toBe(0);
  });
  it('on a phone it rests just above the bottom dock and stays between the header and the dock', () => {
    const inset = { top: 56, bottom: 56 };
    const d = defaultPos(size, vp, inset);
    expect(d.y + size.h).toBe(844 - 56 - DOCK_MARGIN);
    expect(clampPos({ x: 0, y: 5000 }, size, vp, DOCK_MARGIN, inset).y + size.h).toBe(844 - 56 - DOCK_MARGIN);
    expect(clampPos({ x: 0, y: -5000 }, size, vp, DOCK_MARGIN, inset).y).toBe(56 + DOCK_MARGIN);
    expect(moveByKey({ x: 60, y: 56 + DOCK_MARGIN }, 'ArrowUp', true, size, vp, inset)).toEqual({ x: 60, y: 56 + DOCK_MARGIN });
    const short = { w: 252, h: 110 };
    expect(defaultPos(short, vp, inset).y + short.h).toBe(844 - 56 - DOCK_MARGIN);
  });
});
