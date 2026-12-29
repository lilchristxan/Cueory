import { describe, expect, it } from 'vitest';
import { startLoadRetry, type LoadState } from '../../src/islands/notebook/loadretry';
import { NotebookSaveError } from '../../src/islands/notebook/notebookstore';

/** A made-up clock and window: timers run only when the test says so. */
function harness(results: Array<() => Promise<string>>, online = true) {
  const timers: Array<{ run: () => void; ms: number }> = [];
  const listeners = new Set<() => void>();
  const states: LoadState[] = [];
  const loaded: string[] = [];
  let calls = 0;
  const stop = startLoadRetry({
    load: () => { calls += 1; return results.shift()!(); },
    onLoaded: (value) => loaded.push(value),
    onState: (state) => states.push(state),
    delaysMs: [10, 20],
    slowMs: 99,
    isOnline: () => online,
    target: {
      addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    } as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>,
    setTimer: (run, ms) => { timers.push({ run, ms }); return timers.length; },
    clearTimer: () => undefined,
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { timers, listeners, states, loaded, stop, settle, calls: () => calls };
}

describe('reading the account notebook', () => {
  it('says the read failed, tries again with growing delays, and loads once it works', async () => {
    const h = harness([
      () => Promise.reject(new NotebookSaveError('refused')),
      () => Promise.reject(new NotebookSaveError('refused')),
      () => Promise.reject(new NotebookSaveError('refused')),
      () => Promise.resolve('pages'),
    ]);
    await h.settle();
    expect(h.states.at(-1)).toEqual({ status: 'failed', reason: 'error' });
    expect(h.timers.map((timer) => timer.ms)).toEqual([10]);
    h.timers[0]!.run(); await h.settle();
    h.timers[1]!.run(); await h.settle();
    expect(h.timers.map((timer) => timer.ms)).toEqual([10, 20, 99]);
    expect(h.loaded).toEqual([]);
    h.timers[2]!.run(); await h.settle();
    expect(h.loaded).toEqual(['pages']);
    expect(h.states.at(-1)).toEqual({ status: 'loaded' });
    expect(h.listeners.size).toBe(0);
  });

  it('calls a connection failure offline and tries again as soon as the browser is back online', async () => {
    const h = harness([() => Promise.reject(new NotebookSaveError('offline')), () => Promise.resolve('pages')]);
    await h.settle();
    expect(h.states.at(-1)).toEqual({ status: 'failed', reason: 'offline' });
    [...h.listeners].forEach((listener) => listener());
    await h.settle();
    expect(h.loaded).toEqual(['pages']);
  });

  it('stops for good when asked', async () => {
    const h = harness([() => Promise.reject(new Error('x')), () => Promise.resolve('pages')]);
    await h.settle();
    h.stop();
    h.timers[0]!.run(); await h.settle();
    expect(h.calls()).toBe(1);
    expect(h.loaded).toEqual([]);
  });
});
