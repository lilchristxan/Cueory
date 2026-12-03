import { describe, expect, it } from 'vitest';
import { TwoFingerScroll } from '../../src/lib/math-board/twofinger';

describe('two-finger scroll', () => {
  it('one finger draws and never scrolls', () => {
    const t = new TwoFingerScroll();
    expect(t.down(1, 100, 100)).toEqual({ kind: 'draw' });
    expect(t.move(1, 100, 160)).toBe(0);
    expect(t.active).toBe(false);
  });
  it('the second finger starts a scroll, and the pair moving up scrolls the page down by their average', () => {
    const t = new TwoFingerScroll();
    t.down(1, 100, 300);
    expect(t.down(2, 160, 300)).toEqual({ kind: 'start-scroll' });
    expect(t.active).toBe(true);
    // both fingers move up 40: each reports half of the average step, together 40 of scroll
    const total = t.move(1, 100, 260) + t.move(2, 160, 260);
    expect(total).toBe(40);
  });
  it('scrolling lasts until both fingers lift, and a third finger is ignored', () => {
    const t = new TwoFingerScroll();
    t.down(1, 0, 0); t.down(2, 10, 0);
    expect(t.down(3, 20, 0)).toEqual({ kind: 'ignore' });
    t.up(1);
    expect(t.active).toBe(true);
    expect(t.move(2, 10, -20)).toBe(20); // the one finger left carries the scroll
    t.up(2); t.up(3);
    expect(t.active).toBe(false);
    expect(t.down(4, 0, 0)).toEqual({ kind: 'draw' });
  });
  it('a finger that is not tracked moves nothing', () => {
    expect(new TwoFingerScroll().move(9, 0, 50)).toBe(0);
  });
  it('reset forgets every finger, so a scroll never carries over to the next question', () => {
    const t = new TwoFingerScroll();
    t.down(1, 0, 0); t.down(2, 10, 0);
    expect(t.active).toBe(true);
    t.reset();
    expect(t.active).toBe(false);
    expect(t.count).toBe(0);
    expect(t.down(3, 0, 0)).toEqual({ kind: 'draw' });
  });
  it('a finger the browser took away (lost capture) ends the scroll once the last one is gone', () => {
    const t = new TwoFingerScroll();
    t.down(1, 0, 0); t.down(2, 10, 0);
    t.up(1); t.up(2);
    expect(t.active).toBe(false);
  });
});
