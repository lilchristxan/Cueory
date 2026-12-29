/**
 * Press and hold: keeps calling `step` while a pointer stays down on a control, so a held arrow keeps the anatomy view
 * moving without tapping again (Christian, 2026-11-28). Plain logic with the timers passed in, so it can be unit tested.
 *
 * A short press does nothing here: the button's own click handles it. Once the hold has started repeating, `held()` is
 * true until the next press begins, so the click that follows the release can be ignored instead of adding one more step.
 *
 * The rate is fixed by the clock, not by how often the browser runs the timer: each repeat is told how many
 * milliseconds have passed since the last one (`elapsedMs`), so a throttled or busy engine turns the view by the same
 * amount per second as a fast one, in fewer, larger steps. Once `stop` has run, no further step is delivered.
 */
export interface HoldTimers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (id: unknown) => void;
  /** Milliseconds on any steady clock; defaults to `Date.now`. */
  now?: () => number;
}

/** How long a press must last before it counts as a hold, and how often a hold repeats. */
export const HOLD_DELAY_MS = 350;
export const HOLD_EVERY_MS = 50;

/** The longest gap one repeat may cover, so a tab that was frozen does not fling the view on its return. */
export const HOLD_MAX_GAP_MS = 1000;

export interface HoldRepeat {
  /** `step` receives the milliseconds since the previous repeat (the first counts from the moment the hold began repeating). */
  start: (step: (elapsedMs: number) => void) => void;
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
  let live = 0;
  const now = timers.now ?? (() => Date.now());
  const stop = () => {
    live += 1; // a repeat already queued by the engine finds its press over and does nothing
    if (wait !== null) timers.clearTimeout(wait);
    if (loop !== null) timers.clearInterval(loop);
    wait = null;
    loop = null;
  };
  return {
    start(step) {
      stop();
      const mine = live;
      repeated = false;
      wait = timers.setTimeout(() => {
        wait = null;
        if (mine !== live) return;
        let last = now();
        loop = timers.setInterval(() => {
          if (mine !== live) return;
          const at = now();
          const gap = Math.min(HOLD_MAX_GAP_MS, Math.max(0, at - last));
          last = at;
          repeated = true;
          step(gap);
        }, every);
      }, delay);
    },
    stop,
    held: () => repeated,
    acceptsClick: (detail) => detail === 0 || !repeated,
  };
}
