/**
 * Press and hold: keeps calling `step` while a pointer stays down on a control, so a held arrow keeps the anatomy view
 * moving without tapping again (Christian, 2026-11-28). Plain logic with the timers passed in, so it can be unit tested.
 *
 * A short press does nothing here: the button's own click handles it. Once the hold has started repeating, `held()` is
 * true until the next press begins, so the click that follows the release can be ignored instead of adding one more step.
 */
export interface HoldTimers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
}

/** How long a press must last before it counts as a hold, and how often a hold repeats. */
export const HOLD_DELAY_MS = 350;
export const HOLD_EVERY_MS = 50;

export interface HoldRepeat {
  start: (step: () => void) => void;
  stop: () => void;
  /** True when the press that just ended (or is under way) repeated at least once. */
  held: () => boolean;
  /** Keyboard and assistive-technology activations (detail 0) are not the trailing pointer click. */
  acceptsClick: (detail: number) => boolean;
}

export function createHoldRepeat(timers: HoldTimers, delay = HOLD_DELAY_MS, every = HOLD_EVERY_MS): HoldRepeat {
  let wait: unknown = null;
  let loop: unknown = null;
  let repeated = false;
  const stop = () => {
    if (wait !== null) timers.clearTimeout(wait);
    if (loop !== null) timers.clearInterval(loop);
    wait = null;
    loop = null;
  };
  return {
    start(step) {
      stop();
      repeated = false;
      wait = timers.setTimeout(() => {
        wait = null;
        loop = timers.setInterval(() => {
          repeated = true;
          step();
        }, every);
      }, delay);
    },
    stop,
    held: () => repeated,
    acceptsClick: (detail) => detail === 0 || !repeated,
  };
}
