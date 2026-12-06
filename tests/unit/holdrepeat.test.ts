import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHoldRepeat, HOLD_DELAY_MS, HOLD_EVERY_MS } from '../../src/islands/holdrepeat';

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
