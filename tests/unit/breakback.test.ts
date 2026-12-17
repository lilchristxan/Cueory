import { describe, expect, it } from 'vitest';
import { canGoBack, isEdgeSwipeBack } from '../../src/scripts/breakback';

const origin = 'https://cueory.app';
describe('canGoBack', () => {
  it('goes back for a same-site referrer with history', () => {
    expect(canGoBack({ historyLength: 2, referrer: `${origin}/course`, origin })).toBe(true);
    expect(canGoBack({ historyLength: 3, referrer: `${origin}`, origin })).toBe(true);
  });
  it('does not for direct opens, other sites or look-alike origins', () => {
    expect(canGoBack({ historyLength: 1, referrer: `${origin}/x`, origin })).toBe(false);
    expect(canGoBack({ historyLength: 4, referrer: '', origin })).toBe(false);
    expect(canGoBack({ historyLength: 4, referrer: 'https://example.com/', origin })).toBe(false);
    expect(canGoBack({ historyLength: 4, referrer: `${origin}.evil.com/`, origin })).toBe(false);
  });
});
describe('isEdgeSwipeBack', () => {
  it('accepts a mostly horizontal swipe right from the left edge', () => {
    expect(isEdgeSwipeBack({ x: 5, y: 300 }, { x: 120, y: 330 })).toBe(true);
    expect(isEdgeSwipeBack({ x: 24, y: 300 }, { x: 89, y: 300 })).toBe(true);
  });
  it('rejects short, vertical, leftward or non-edge swipes', () => {
    expect(isEdgeSwipeBack({ x: 5, y: 300 }, { x: 69, y: 300 })).toBe(false);
    expect(isEdgeSwipeBack({ x: 5, y: 300 }, { x: 120, y: 420 })).toBe(false);
    expect(isEdgeSwipeBack({ x: 200, y: 300 }, { x: 5, y: 300 })).toBe(false);
    expect(isEdgeSwipeBack({ x: 25, y: 300 }, { x: 200, y: 300 })).toBe(false);
  });
});
