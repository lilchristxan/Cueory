/**
 * Two-finger scroll over the writing area. The pad uses touch-action: none so one finger always draws; a second finger
 * turns the gesture into a page scroll instead. Pure logic (no DOM): the view feeds it touch pointers and scrolls by what
 * it returns. No momentum.
 */
export type TwoFingerEvent = { kind: 'draw' } | { kind: 'start-scroll' } | { kind: 'ignore' };

export class TwoFingerScroll {
  private pts = new Map<number, { x: number; y: number }>();
  private scrolling = false;

  /** Touches currently down on the pad. */
  get count(): number { return this.pts.size; }
  /** True from the second finger down until every finger is up. */
  get active(): boolean { return this.scrolling; }

  /** A touch went down. The first finger draws; the second starts a scroll (the caller drops the stroke); a late third is ignored. */
  down(id: number, x: number, y: number): TwoFingerEvent {
    if (this.scrolling && this.pts.size >= 2) return { kind: 'ignore' };
    this.pts.set(id, { x, y });
    if (this.scrolling) return { kind: 'ignore' };
    if (this.pts.size >= 2) { this.scrolling = true; return { kind: 'start-scroll' }; }
    return { kind: 'draw' };
  }

  /** A touch moved. While scrolling, returns the vertical page scroll (positive = scroll down) from the average finger movement; otherwise 0. */
  move(id: number, x: number, y: number): number {
    const p = this.pts.get(id);
    if (!p) return 0;
    const dy = y - p.y;
    p.y = y;
    p.x = x;
    if (!this.scrolling) return 0;
    // The average over the fingers: each finger's own move is a share of the average movement.
    return -dy / this.pts.size;
  }

  /** Forget every finger (a new question opened, or the browser took the pointers away). */
  reset(): void {
    this.pts.clear();
    this.scrolling = false;
  }

  up(id: number): void {
    this.pts.delete(id);
    if (this.pts.size === 0) this.scrolling = false;
  }
}
