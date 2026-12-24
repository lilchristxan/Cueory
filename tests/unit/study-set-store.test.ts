import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studySetStore } from '../../src/study-set/store';
import type { StudySet } from '../../src/study-set/types';

const T = '2026-12-18T17:00:00Z';
const makeSet = (): StudySet => ({
  format: 'cueory-study-set', version: 1, id: 'set-store-test', title: 'Bees', description: '', language: 'en',
  created: T, updated: T, author: { name: '', origin: 'user' }, sample: false,
  scope: { course: 'fundamentals', module: '', objectives: [] }, tags: [], sources: [], assets: [],
  items: [
    { id: 'cloze-1', kind: 'cloze', status: 'draft', tags: [], sourceIds: [], created: T, updated: T, text: 'Bees make [[honey]].', distractors: ['wax'] },
    { id: 'note-1', kind: 'note', status: 'draft', tags: [], sourceIds: [], created: T, updated: T, title: 'Bees', courseId: 'fundamentals', doc: { type: 'doc', content: [] } },
  ],
});

describe('studySetStore keeps nothing', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says so, so pages warn before closing', () => {
    expect(studySetStore.persists).toBe(false);
  });

  it('touches no browser storage and no network', async () => {
    const touched: string[] = [];
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches', 'document', 'navigator', 'fetch', 'XMLHttpRequest', 'WebSocket']) {
      const note = () => {
        touched.push(name);
        return undefined;
      };
      vi.stubGlobal(name, new Proxy(function () {}, { get: note, set: () => { note(); return true; }, apply: note, construct: () => { note(); return {}; } }));
    }
    // Loaded again under the stubs, so work done on import would be caught too.
    vi.resetModules();
    const { studySetStore: fresh } = await import('../../src/study-set/store');
    await expect(fresh.save(makeSet())).resolves.toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 0));
    vi.unstubAllGlobals();
    expect(touched).toEqual([]);
  });

  it('leaves the set it is given unchanged', async () => {
    const set = makeSet();
    await studySetStore.save(set);
    expect(set).toEqual(makeSet());
  });

  it('holds on to neither the set nor a copy of it', async () => {
    // A copy cannot be made without reading the set.
    let reads = 0;
    const watched = new Proxy(makeSet(), {
      get: (target, key) => { reads += 1; return Reflect.get(target, key); },
      ownKeys: (target) => { reads += 1; return Reflect.ownKeys(target); },
    });
    await studySetStore.save(watched);
    expect(reads).toBe(0);

    // A set the store still pointed to could not be garbage collected.
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const saved = await (async () => {
      const set = makeSet();
      await studySetStore.save(set);
      return new WeakRef(set);
    })();
    await vi.waitFor(() => {
      collect();
      // Compared as true or false: a failed check on the set itself would hold on to it.
      expect(saved.deref() === undefined).toBe(true);
    });
  });
});
