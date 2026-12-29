import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTOSAVE_DEBOUNCE_MS,
  createAutosave,
  isNetworkError,
  type AutosaveStore,
} from '../../src/islands/notebook/autosave';
import { backupForDownload } from '../../src/islands/notebook/backup';
import { injectedStore } from '../../src/islands/notebook/teststore';
import { importNotebookJson } from '../../src/islands/notebook/io';
import type { NotebookPage } from '../../src/islands/notebook/pages';

const page = (id: string, text = '', extra: Partial<NotebookPage> = {}): NotebookPage => ({
  id,
  title: `Page ${id}`,
  courseId: 'fundamentals',
  parentId: null,
  trashed: false,
  doc: { type: 'doc', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] },
  ...extra,
});

/** A store that keeps what it is given, and fails on command. */
function fakeStore() {
  const saved = new Map<string, NotebookPage>();
  const calls: string[] = [];
  const control = { failWith: null as unknown };
  const store: AutosaveStore = {
    persists: true,
    async savePage(next) {
      calls.push(next.id);
      if (control.failWith) throw control.failWith;
      saved.set(next.id, next);
    },
  };
  return { store, saved, calls, control };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe('notebook autosave', () => {
  let online = true;
  beforeEach(() => {
    vi.useFakeTimers();
    online = true;
  });
  afterEach(() => vi.useRealTimers());

  const make = (store: AutosaveStore) => createAutosave({ store, isOnline: () => online });

  it('lets go of a page whose newer version was kept, even with more typed since, and tells nobody it failed', async () => {
    const { store, calls, control } = fakeStore();
    control.failWith = { reason: 'conflict' };
    const autosave = make(store);
    autosave.change(page('a', 'mine'));
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    autosave.change(page('a', 'mine too'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toEqual(['a']);
    expect(autosave.snapshot()).toEqual({ status: 'saved', notice: null, unsavedIds: [] });
  });

  it('does nothing while the store keeps nothing yet', async () => {
    const { store, calls } = fakeStore();
    const autosave = make({ ...store, persists: false, savePage: store.savePage });
    autosave.change(page('a', 'hello'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toEqual([]);
    expect(autosave.snapshot().status).toBe('saved');
    expect(autosave.hasUnsaved()).toBe(false);
  });

  it('waits for a quiet second, then saves the newest text once', async () => {
    const { store, saved, calls } = fakeStore();
    const autosave = make(store);
    autosave.change(page('a', 'h'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS - 100);
    autosave.change(page('a', 'hello'));
    expect(autosave.snapshot().status).toBe('saving');
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS - 100);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toEqual(['a']);
    expect(saved.get('a')?.doc?.content?.[0]?.content?.[0]?.text).toBe('hello');
    expect(autosave.snapshot()).toMatchObject({ status: 'saved', notice: null, unsavedIds: [] });
    expect(autosave.hasUnsaved()).toBe(false);
  });

  it('saves an edit made while a save is on its way', async () => {
    const gate: { release: () => void } = { release: () => {} };
    const saved: string[] = [];
    const store: AutosaveStore = {
      persists: true,
      savePage: (next) =>
        new Promise<void>((resolve) => {
          gate.release = () => {
            saved.push(next.doc?.content?.[0]?.content?.[0]?.text ?? '');
            resolve();
          };
        }),
    };
    const autosave = make(store);
    autosave.change(page('a', 'one'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    autosave.change(page('a', 'two'));
    gate.release();
    await settle();
    expect(autosave.hasUnsaved()).toBe(true);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    gate.release();
    await settle();
    expect(saved).toEqual(['one', 'two']);
    expect(autosave.hasUnsaved()).toBe(false);
  });

  it('saves an unsaved parent successfully before its child', async () => {
    let finishParent: (() => void) | undefined;
    const calls: string[] = [];
    let parentSaved = false;
    const store: AutosaveStore = {
      persists: true,
      async savePage(next) {
        calls.push(next.id);
        if (next.parentId) {
          expect(parentSaved).toBe(true);
          return;
        }
        await new Promise<void>((resolve) => { finishParent = resolve; });
        parentSaved = true;
      },
    };
    const autosave = make(store);
    autosave.change(page('parent'));
    autosave.change(page('child', '', { parentId: 'parent' }));

    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(calls).toEqual(['parent']);
    finishParent?.();
    await settle();

    expect(calls).toEqual(['parent', 'child']);
    expect(autosave.hasUnsaved()).toBe(false);
  });

  it('offline: keeps the page, tells the student once, and saves when the connection returns', async () => {
    const { store, saved, calls } = fakeStore();
    const autosave = make(store);
    const target = new EventTarget();
    const stop = autosave.start(target);
    const seen: Array<string | null> = [];
    autosave.subscribe(() => seen.push(autosave.snapshot().notice));

    online = false;
    autosave.change(page('a', 'offline words'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(calls).toEqual([]);
    expect(autosave.snapshot()).toMatchObject({ status: 'unsaved', notice: 'offline', unsavedIds: ['a'] });

    autosave.dismiss();
    autosave.change(page('a', 'offline words, more'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS * 3);
    // Same outage: the pop-up stays closed.
    expect(autosave.snapshot().notice).toBeNull();
    expect(autosave.snapshot().status).toBe('unsaved');
    expect(autosave.hasUnsaved()).toBe(true);

    online = true;
    target.dispatchEvent(new Event('online'));
    await settle();
    expect(calls).toEqual(['a']);
    expect(saved.get('a')?.doc?.content?.[0]?.content?.[0]?.text).toBe('offline words, more');
    expect(autosave.snapshot()).toMatchObject({ status: 'saved', notice: null, unsavedIds: [] });
    expect(seen.filter((notice) => notice === 'offline').length).toBeGreaterThan(0);
    stop();
  });

  it('a new outage tells the student again after everything was saved', async () => {
    const { store } = fakeStore();
    const autosave = make(store);
    online = false;
    autosave.change(page('a', 'x'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(autosave.snapshot().notice).toBe('offline');
    autosave.dismiss();
    online = true;
    autosave.flushNow();
    await settle();
    expect(autosave.snapshot().status).toBe('saved');
    online = false;
    autosave.change(page('a', 'y'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(autosave.snapshot().notice).toBe('offline');
  });

  it('a network error counts as offline even when the browser says it is online', async () => {
    const { store, calls, control } = fakeStore();
    const autosave = make(store);
    control.failWith = new TypeError('Failed to fetch');
    autosave.change(page('a', 'x'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(calls).toEqual(['a']);
    expect(autosave.snapshot()).toMatchObject({ status: 'unsaved', notice: 'offline' });
    control.failWith = null;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(autosave.snapshot()).toMatchObject({ status: 'saved', notice: null });
  });

  it('an error: retries with growing waits, then tells the student once, and keeps trying', async () => {
    const { store, saved, calls, control } = fakeStore();
    const autosave = make(store);
    control.failWith = new Error('permission denied');
    autosave.change(page('a', 'keep me'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(calls).toHaveLength(1);
    expect(autosave.snapshot()).toMatchObject({ status: 'saving', notice: null });
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(3000);
    expect(calls).toHaveLength(3);
    expect(autosave.snapshot().notice).toBeNull();
    await vi.advanceTimersByTimeAsync(9000);
    expect(calls).toHaveLength(4);
    expect(autosave.snapshot()).toMatchObject({ status: 'unsaved', notice: 'error', unsavedIds: ['a'] });

    const notices: Array<string | null> = [];
    autosave.subscribe(() => notices.push(autosave.snapshot().notice));
    autosave.dismiss();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toHaveLength(5);
    expect(autosave.snapshot().notice).toBeNull();
    expect(notices.filter(Boolean)).toEqual([]);

    control.failWith = null;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(saved.get('a')).toBeDefined();
    expect(autosave.snapshot()).toMatchObject({ status: 'saved', notice: null, unsavedIds: [] });
  });

  it('steady typing does not hide an error that keeps failing', async () => {
    const { store, calls, control } = fakeStore();
    const autosave = make(store);
    control.failWith = new Error('boom');
    for (let second = 0; second < 30; second += 2) {
      autosave.change(page('a', `typing ${second}`));
      await vi.advanceTimersByTimeAsync(2000);
    }
    expect(calls.length).toBeGreaterThan(3);
    expect(autosave.snapshot()).toMatchObject({ status: 'unsaved', notice: 'error' });
    control.failWith = null;
    autosave.flushNow();
    await settle();
    expect(autosave.snapshot()).toMatchObject({ status: 'saved', notice: null });
  });

  it('a failed page stays Not saved while the student keeps typing, until a save is really attempted', async () => {
    const { store, saved, calls } = fakeStore();
    const autosave = make(store);
    const target = new EventTarget();
    autosave.start(target);
    online = false;
    autosave.change(page('a', 'start'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(autosave.snapshot().status).toBe('unsaved');
    for (let second = 0; second < 20; second += 2) {
      autosave.change(page('a', `typing ${second}`));
      expect(autosave.snapshot().status).toBe('unsaved');
      await vi.advanceTimersByTimeAsync(2000);
      expect(autosave.snapshot().status).toBe('unsaved');
    }
    expect(calls).toEqual([]);
    online = true;
    target.dispatchEvent(new Event('online'));
    expect(autosave.snapshot().status).toBe('saving');
    await settle();
    expect(autosave.snapshot()).toMatchObject({ status: 'saved', notice: null });
    expect(saved.get('a')?.doc?.content?.[0]?.content?.[0]?.text).toBe('typing 18');
  });

  it('an error that clears during the retries is never shown', async () => {
    const { store, control } = fakeStore();
    const autosave = make(store);
    control.failWith = new Error('boom');
    autosave.change(page('a', 'x'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    control.failWith = null;
    await vi.advanceTimersByTimeAsync(1000);
    expect(autosave.snapshot()).toMatchObject({ status: 'saved', notice: null });
  });

  it('keeps every page that is waiting, each with its latest text', async () => {
    const { store, control, saved } = fakeStore();
    const autosave = make(store);
    control.failWith = new Error('boom');
    autosave.change(page('a', 'one'));
    autosave.change(page('b', 'two'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 1000 + 3000 + 9000);
    expect(autosave.snapshot().unsavedIds).toEqual(['a', 'b']);
    control.failWith = null;
    autosave.flushNow();
    await settle();
    expect([...saved.keys()].sort()).toEqual(['a', 'b']);
    expect(autosave.hasUnsaved()).toBe(false);
  });

  it('classifies network errors', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError({ message: 'TypeError: Load failed' })).toBe(true);
    expect(isNetworkError(new Error('permission denied for table'))).toBe(false);
    expect(isNetworkError(undefined)).toBe(false);
  });
});

describe('the copy the student downloads', () => {
  const pages = [page('a', 'saved already'), page('b', 'waiting'), page('c', 'also waiting'), page('d', 'in the trash', { trashed: true })];

  it('holds the unsaved pages in the same file format Import reads', () => {
    const { text, filename } = backupForDownload(pages, ['b', 'c', 'd'], new Date('2026-12-18T10:00:00Z'));
    expect(filename).toBe('cueory-notebook.json');
    const backup = JSON.parse(text);
    expect(backup.version).toBe(1);
    expect(backup.exportedAt).toBe('2026-12-18T10:00:00.000Z');
    const imported = importNotebookJson(text);
    expect(imported.map((item) => item.title)).toEqual(['Page b', 'Page c']);
    expect(imported[0]!.doc).toEqual(pages[1]!.doc);
  });

  it('falls back to the whole notebook when no unsaved page can be exported', () => {
    const { text, filename } = backupForDownload(pages, ['d']);
    expect(filename).toBe('cueory-notebook.json');
    expect(importNotebookJson(text).map((item) => item.title)).toEqual(['Page a', 'Page b', 'Page c']);
  });
});

describe('the test-build store hook', () => {
  const store = { savePage: vi.fn(async () => {}) };
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const stubWindow = (search: string, hook?: unknown) =>
    vi.stubGlobal('window', { location: { search }, __cueoryNotebookStore: hook });

  it('is inert unless the build allows previews and the address asks for one', () => {
    stubWindow('?preview=1', store);
    expect(injectedStore(false)).toBeNull();
    stubWindow('', store);
    expect(injectedStore(true)).toBeNull();
    stubWindow('?preview=1');
    expect(injectedStore(true)).toBeNull();
    stubWindow('?preview=1', { savePage: 'no' });
    expect(injectedStore(true)).toBeNull();
  });

  it('hands back the injected store on a preview build', async () => {
    stubWindow('?preview=1', store);
    const injected = injectedStore(true);
    expect(injected?.persists).toBe(true);
    await injected!.savePage(page('a'));
    expect(store.savePage).toHaveBeenCalledTimes(1);
  });
});
