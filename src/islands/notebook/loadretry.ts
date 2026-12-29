import { isNetworkError, AUTOSAVE_RETRY_DELAYS_MS, AUTOSAVE_SLOW_RETRY_MS } from './autosave';

/**
 * Reading a signed-in student's notebook, tried again until it works: plain code with no React, so it is unit tested.
 *
 * A failed read says why (the connection, or something else), then tries again with the same growing delays autosave uses,
 * then every 30 seconds, and at once when the browser comes back online. Saving stays off until a read has worked, so the
 * pages kept with the account are never written over by a tab that could not read them.
 */
export type LoadState = { status: 'loading' } | { status: 'loaded' } | { status: 'failed'; reason: 'offline' | 'error' };

export interface LoadRetryOptions<T> {
  load: () => Promise<T>;
  onLoaded: (value: T) => void;
  onState: (state: LoadState) => void;
  delaysMs?: readonly number[];
  slowMs?: number;
  isOnline?: () => boolean;
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** Starts reading. The returned function stops it (no more tries, no more calls). */
export function startLoadRetry<T>(options: LoadRetryOptions<T>): () => void {
  const delays = options.delaysMs ?? AUTOSAVE_RETRY_DELAYS_MS;
  const slowMs = options.slowMs ?? AUTOSAVE_SLOW_RETRY_MS;
  const isOnline = options.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const target = options.target === undefined ? (typeof window === 'undefined' ? null : window) : options.target;
  let failures = 0;
  let timer: unknown;
  let busy = false;
  let done = false;

  const attempt = async () => {
    if (busy || done) return;
    busy = true;
    clearTimer(timer);
    timer = undefined;
    try {
      const value = await options.load();
      if (done) return;
      done = true;
      target?.removeEventListener('online', online);
      options.onState({ status: 'loaded' });
      options.onLoaded(value);
    } catch (error) {
      if (done) return;
      failures += 1;
      const offline = !isOnline() || isNetworkError(error);
      options.onState({ status: 'failed', reason: offline ? 'offline' : 'error' });
      timer = setTimer(() => void attempt(), delays[failures - 1] ?? slowMs);
    } finally {
      busy = false;
    }
  };
  const online = () => void attempt();

  target?.addEventListener('online', online);
  options.onState({ status: 'loading' });
  void attempt();
  return () => {
    done = true;
    clearTimer(timer);
    target?.removeEventListener('online', online);
  };
}
