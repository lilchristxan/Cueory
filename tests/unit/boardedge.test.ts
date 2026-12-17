import { describe, expect, it } from 'vitest';
import { shouldCancelTouchStart, startsInEdgeZone } from '../../src/islands/boardedge';

describe('edge swipe guard', () => {
  it('cancels a touch that starts within the edge zone on either side', () => {
    expect(startsInEdgeZone(5, 390, 24, null)).toBe(true);
    expect(startsInEdgeZone(380, 390, 24, null)).toBe(true);
  });
  it('leaves a touch away from the edges alone, so the board and the page work as usual', () => {
    expect(startsInEdgeZone(100, 390, 24, null)).toBe(false);
    expect(startsInEdgeZone(195, 390, 24, null)).toBe(false);
  });
  it('never cancels a two-finger touch, so the two-finger scroll still works from the edge', () => {
    expect(shouldCancelTouchStart(1, 4, 390, 24, null)).toBe(true);
    expect(shouldCancelTouchStart(2, 4, 390, 24, null)).toBe(false);
  });
});
