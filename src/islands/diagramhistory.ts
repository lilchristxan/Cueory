/** Undo and redo for the organizer: whole-diagram snapshots, newest last, capped so a long session stays small. */
export interface History<T> { past: T[]; present: T; future: T[]; key: string | null }

export const HISTORY_LIMIT = 100;
export const startHistory = <T,>(present: T): History<T> => ({ past: [], present, future: [], key: null });

/**
 * Record a new present. Commits that share a `merge` key in a row (arrow-key nudges, typing) replace each other
 * instead of piling up, so one Undo undoes the whole run. An unchanged value records nothing.
 */
export function commit<T>(h: History<T>, next: T, merge: string | null = null): History<T> {
  if (Object.is(next, h.present)) return h;
  if (merge !== null && merge === h.key) return { ...h, present: next, future: [] };
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [], key: merge };
}
export const canUndo = <T,>(h: History<T>) => h.past.length > 0;
export const canRedo = <T,>(h: History<T>) => h.future.length > 0;
export function undo<T>(h: History<T>): History<T> {
  if (!canUndo(h)) return h;
  const past = h.past.slice(0, -1);
  return { past, present: h.past[h.past.length - 1]!, future: [h.present, ...h.future], key: null };
}
export function redo<T>(h: History<T>): History<T> {
  if (!canRedo(h)) return h;
  const [next, ...future] = h.future;
  return { past: [...h.past, h.present], present: next!, future, key: null };
}
