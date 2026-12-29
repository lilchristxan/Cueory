import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHoldRepeat, HOLD_DELAY_MS, HOLD_EVERY_MS, HOLD_MAX_GAP_MS } from '../../src/islands/holdrepeat';

const timers = {
  setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clearTimeout: (id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>),
  setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
  clearInterval: (id: unknown) => clearInterval(id as ReturnType<typeof setInterval>),
};

describe('press and hold on an anatomy arrow', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('does nothing for a short press, so the click alone moves the view once', () => {
    const step = vi.fn();
    const hold = createHoldRepeat(timers);
    hold.start(step);
    vi.advanceTimersByTime(HOLD_DELAY_MS - 1);
    hold.stop();
    vi.advanceTimersByTime(1000);
    expect(step).not.toHaveBeenCalled();
    expect(hold.held()).toBe(false);
  });

  it('keeps stepping while the press lasts, and stops at release', () => {
    const step = vi.fn();
    const hold = createHoldRepeat(timers);
    hold.start(step);
    vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_EVERY_MS * 5);
    expect(step).toHaveBeenCalledTimes(5);
    expect(hold.held()).toBe(true);
    hold.stop();
    vi.advanceTimersByTime(1000);
    expect(step).toHaveBeenCalledTimes(5);
  });

  it('forgets the last hold when a new press begins', () => {
    const hold = createHoldRepeat(timers);
    hold.start(() => {});
    vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_EVERY_MS);
    hold.stop();
    expect(hold.held()).toBe(true);
    hold.start(() => {});
    expect(hold.held()).toBe(false);
    hold.stop();
  });

  it('suppresses only the trailing pointer click after a repeated hold, not keyboard activation', () => {
    const hold = createHoldRepeat(timers);
    expect(hold.acceptsClick(0)).toBe(true);
    expect(hold.acceptsClick(1)).toBe(true);
    hold.start(() => {});
    vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_EVERY_MS);
    hold.stop();
    expect(hold.held()).toBe(true);
    expect(hold.acceptsClick(1)).toBe(false);
    expect(hold.acceptsClick(2)).toBe(false);
    expect(hold.acceptsClick(0)).toBe(true);
    expect(hold.acceptsClick(0)).toBe(true);
    expect(hold.held()).toBe(true);
    hold.start(() => {});
    hold.stop();
    expect(hold.acceptsClick(1)).toBe(true);
  });

  it('a second press replaces the first: only one loop ever runs', () => {
    const first = vi.fn();
    const second = vi.fn();
    const hold = createHoldRepeat(timers);
    hold.start(first);
    hold.start(second);
    vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_EVERY_MS * 3);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(3);
    hold.stop();
  });
});

describe('the hold turns at a fixed rate, whatever the timer cadence', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reports the real time between repeats, so a late timer still covers the same distance', () => {
    const gaps: number[] = [];
    const hold = createHoldRepeat(timers);
    hold.start((elapsedMs) => gaps.push(elapsedMs));
    vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_EVERY_MS * 2);
    expect(gaps).toEqual([HOLD_EVERY_MS, HOLD_EVERY_MS]);
    // The engine stalls: the clock runs on, the interval fires once, late.
    const slowTimers = { ...timers, now: () => Date.now() };
    const late: number[] = [];
    const slow = createHoldRepeat({ ...slowTimers, setInterval: (fn, ms) => setInterval(() => { vi.setSystemTime(Date.now() + 200); fn(); }, ms) });
    slow.start((elapsedMs) => late.push(elapsedMs));
    vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_EVERY_MS);
    expect(late[0]).toBe(HOLD_EVERY_MS + 200);
    hold.stop();
    slow.stop();
  });

  it('never delivers a repeat after stop, even one the engine already queued', () => {
    const step = vi.fn();
    let queued: (() => void) | null = null;
    const hold = createHoldRepeat({ ...timers, setInterval: (fn) => { queued = fn; return 1; }, clearInterval: () => {} });
    hold.start(step);
    vi.advanceTimersByTime(HOLD_DELAY_MS);
    hold.stop();
    queued!();
    expect(step).not.toHaveBeenCalled();
  });

  it('caps one repeat so a frozen tab does not fling the view', () => {
    const gaps: number[] = [];
    const hold = createHoldRepeat({ ...timers, setInterval: (fn, ms) => setInterval(() => { vi.setSystemTime(Date.now() + 60_000); fn(); }, ms) });
    hold.start((elapsedMs) => gaps.push(elapsedMs));
    vi.advanceTimersByTime(HOLD_DELAY_MS + HOLD_EVERY_MS);
    expect(gaps[0]).toBe(HOLD_MAX_GAP_MS);
    hold.stop();
  });
});
