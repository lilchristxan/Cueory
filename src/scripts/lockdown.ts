/**
 * Lockdown for practice tests: the closest honest version of a locked browser a web page can offer. It is opt-in, goes
 * full screen, hides the site's own header and links, blocks copy, cut, paste and the right-click menu, and counts each
 * time the student leaves the test (leaving full screen, switching tabs, the window losing focus). Nothing is stored.
 * Pure state here so it can be unit tested; the React parts are in src/islands/Lockdown.tsx.
 */
export interface LockdownState {
  on: boolean;
  /** True while the student is away: the test is covered and any timer should be paused. */
  away: boolean;
  /** How many times they left. Kept after Lockdown is switched off so the results can still show it. */
  exits: number;
  /** True once Lockdown has been switched on in this sitting. */
  used: boolean;
}

export const LOCKDOWN_START: LockdownState = Object.freeze({ on: false, away: false, exits: 0, used: false });

export type LockdownAction = 'on' | 'off' | 'left' | 'return' | 'restart';

export function lockdownReduce(state: LockdownState, action: LockdownAction): LockdownState {
  switch (action) {
    case 'on': return { ...state, on: true, away: false, used: true };
    case 'off': return { ...state, on: false, away: false };
    // Each time away counts once: more leave signals while already away (blur then fullscreenchange) add nothing.
    case 'left': return state.on && !state.away ? { ...state, away: true, exits: state.exits + 1 } : state;
    case 'return': return state.away ? { ...state, away: false } : state;
    // A new sitting starts the count again but keeps Lockdown as the student left it.
    case 'restart': return { ...state, away: false, exits: 0 };
  }
}

/** The results line, or undefined when Lockdown was never used. */
export function exitsLine(state: LockdownState): string | undefined {
  return state.used ? `Left the test ${state.exits} ${state.exits === 1 ? 'time' : 'times'}` : undefined;
}

/** Events that stop copying out of the test. Selection is left alone so screen readers can read the questions. */
export const BLOCKED_EVENTS = ['copy', 'cut', 'paste', 'contextmenu'] as const;

/** Starts leave detection; `onLeave` is called for each signal and the caller's reducer ignores repeats. Returns the stop function. */
export function watchLeaving(onLeave: () => void, win: Window = window, doc: Document = document): () => void {
  const hidden = () => { if (doc.visibilityState === 'hidden') onLeave(); };
  const fullscreen = () => { if (doc.fullscreenEnabled && !doc.fullscreenElement) onLeave(); };
  win.addEventListener('blur', onLeave);
  doc.addEventListener('visibilitychange', hidden);
  doc.addEventListener('fullscreenchange', fullscreen);
  return () => {
    win.removeEventListener('blur', onLeave);
    doc.removeEventListener('visibilitychange', hidden);
    doc.removeEventListener('fullscreenchange', fullscreen);
  };
}

/** Stops the blocked events everywhere on the page while Lockdown is on. Returns the stop function. */
export function blockCopying(doc: Document = document): () => void {
  const stop = (event: Event) => event.preventDefault();
  for (const name of BLOCKED_EVENTS) doc.addEventListener(name, stop);
  return () => { for (const name of BLOCKED_EVENTS) doc.removeEventListener(name, stop); };
}
