import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeyValueStorage } from '../../src/scripts/storage';

const hooks = vi.hoisted(() => ({
  effects: [] as (() => void | (() => void))[],
  setSaved: vi.fn(),
}));

vi.mock('react', () => ({
  useEffect: (effect: () => void | (() => void)) => { hooks.effects.push(effect); },
  useLayoutEffect: () => undefined,
  useRef: (initial: unknown) => ({ current: initial }),
  useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, hooks.setSaved],
}));

import GameStatsPanel from '../../src/islands/GameStatsPanel';
import { STATS_STORAGE_KEY } from '../../src/islands/gameresults';

function memoryStorage(): KeyValueStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const cleanups: (() => void)[] = [];
let storage: KeyValueStorage;
let docTarget: EventTarget & { visibilityState: DocumentVisibilityState };

function mountPanel() {
  GameStatsPanel({ games: ['vialo'] });
  for (const effect of hooks.effects.splice(0)) {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-01T12:00:00'));
  storage = memoryStorage();
  docTarget = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: storage }));
  vi.stubGlobal('document', docTarget);
  hooks.setSaved.mockClear();
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  hooks.effects.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('GameStatsPanel visibilitychange refresh', () => {
  it('re-reads stats from storage when the tab becomes visible again', () => {
    storage.setItem(
      STATS_STORAGE_KEY,
      JSON.stringify({ version: 1, results: [{ game: 'vialo', day: '2026-11-01', solved: true, tries: 1 }] }),
    );
    mountPanel();
    hooks.setSaved.mockClear();

    // Another tab forgets all stats while this tab is hidden.
    storage.removeItem(STATS_STORAGE_KEY);
    docTarget.visibilityState = 'hidden';
    docTarget.dispatchEvent(new Event('visibilitychange'));
    expect(hooks.setSaved).not.toHaveBeenCalled();

    // Returning to the tab re-reads storage even without a storage event.
    docTarget.visibilityState = 'visible';
    docTarget.dispatchEvent(new Event('visibilitychange'));
    expect(hooks.setSaved).toHaveBeenCalledWith({ on: true, stats: [] });
  });
});
