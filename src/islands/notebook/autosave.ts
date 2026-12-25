import { exportPagesJson } from './io';
import type { NotebookPage } from './pages';

/**
 * Autosave for the notebook: plain code with no React, so it is unit tested with a fake store.
 *
 * Every changed page is saved a moment after the last change (debounce), one request per page at a time. A page that has
 * not been saved yet stays in memory, whole, until a save succeeds, so a failure never loses an edit. When the browser
 * is offline the save waits for the "online" event; any other error is retried with a growing delay, and only after the
 * retries run out is the student told. The student is told once per outage, however long it lasts.
 *
 * It works through the NotebookStore seam only (notebookstore.ts), and only when that store really keeps pages.
 */
export type SaveState = 'saved' | 'saving' | 'unsaved' | 'failed';
/** What the header icon shows: Saved, Saving or Not saved (a save has failed and is waiting for the connection or a retry). */
export type SaveStatus = 'saved' | 'saving' | 'unsaved';
export type OutageReason = 'offline' | 'error';

export interface AutosaveStore {
  readonly persists: boolean;
  savePage(page: NotebookPage): Promise<void>;
}

export interface AutosaveSnapshot {
  readonly status: SaveStatus;
  /** Why the "Couldn't save your notes" pop-up is open, or null while it is closed (never shown, or already dismissed). */
  readonly notice: OutageReason | null;
  /** Pages that are not saved yet. */
  readonly unsavedIds: readonly string[];
}

export interface AutosaveOptions {
  store: AutosaveStore;
  /** Quiet time after the last change before saving. */
  debounceMs?: number;
  /** Wait before each retry after an error that is not about the connection; when the list runs out, the student is told. */
  retryDelaysMs?: readonly number[];
  /** How often a failed page tries again in the background once the student has been told. */
  slowRetryMs?: number;
  isOnline?: () => boolean;
}

export interface Autosave {
  /** Call with the page as it is now, after every change to it. */
  change(page: NotebookPage): void;
  /** Tries every unsaved page right now (the connection came back). */
  flushNow(): void;
  /** The student chose "Keep editing": the pop-up stays closed for the rest of this outage. */
  dismiss(): void;
  hasUnsaved(): boolean;
  /** Listens for the browser's "online" event until the returned function is called. */
  start(target?: Pick<Window, 'addEventListener' | 'removeEventListener'>): () => void;
  dispose(): void;
  subscribe(listener: () => void): () => void;
  snapshot(): AutosaveSnapshot;
}

export const AUTOSAVE_DEBOUNCE_MS = 1000;
export const AUTOSAVE_RETRY_DELAYS_MS: readonly number[] = [1000, 3000, 9000];
export const AUTOSAVE_SLOW_RETRY_MS = 30_000;

const NETWORK_MESSAGE = /failed to fetch|networkerror|network request failed|network error|load failed|err_internet|err_network|offline/i;

/** A failed fetch (no connection, dropped connection) rather than an answer from the server. */
export function isNetworkError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return typeof error === 'string' && NETWORK_MESSAGE.test(error);
  // The account store's own answer (NotebookSaveError in notebookstore.ts): 'offline' is the connection; anything else
  // ('full', 'signedOut', 'refused') is an error the student is told about after the retries.
  const reason = (error as { reason?: unknown }).reason;
  if (typeof reason === 'string') return reason === 'offline';
  const { name, message } = error as { name?: unknown; message?: unknown };
  return NETWORK_MESSAGE.test(`${typeof name === 'string' ? name : ''} ${typeof message === 'string' ? message : ''}`);
}

interface Entry {
  page: NotebookPage;
  /** Counts changes; a save that finishes for an older number leaves the page unsaved. */
  version: number;
  sentVersion: number;
  state: SaveState;
  attempts: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

export function createAutosave(options: AutosaveOptions): Autosave {
  const { store } = options;
  const debounceMs = options.debounceMs ?? AUTOSAVE_DEBOUNCE_MS;
  const retryDelays = options.retryDelaysMs ?? AUTOSAVE_RETRY_DELAYS_MS;
  const slowRetryMs = options.slowRetryMs ?? AUTOSAVE_SLOW_RETRY_MS;
  const isOnline = options.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);

  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();
  let outage: { reason: OutageReason; dismissed: boolean } | null = null;
  let disposed = false;
  let current: AutosaveSnapshot = { status: 'saved', notice: null, unsavedIds: [] };

  const compute = (): AutosaveSnapshot => {
    const all = [...entries.values()];
    const anyFailed = all.some((entry) => entry.state === 'failed');
    const status: SaveStatus = anyFailed ? 'unsaved' : all.length > 0 ? 'saving' : 'saved';
    const notice = outage && !outage.dismissed ? outage.reason : null;
    const unsavedIds = all.map((entry) => entry.page.id);
    const same =
      current.status === status &&
      current.notice === notice &&
      current.unsavedIds.length === unsavedIds.length &&
      current.unsavedIds.every((id, index) => id === unsavedIds[index]);
    return same ? current : { status, notice, unsavedIds };
  };

  const emit = () => {
    const next = compute();
    if (next === current) return;
    current = next;
    listeners.forEach((listener) => listener());
  };

  const schedule = (entry: Entry, delay: number) => {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => void attempt(entry), delay);
  };

  const raise = (reason: OutageReason) => {
    if (outage) outage.reason = reason;
    else outage = { reason, dismissed: false };
  };

  const finished = (entry: Entry) => {
    entries.delete(entry.page.id);
    if (entries.size === 0) outage = null;
    // A child can only be stored after its parent's first save succeeds. Its timer may have fired while
    // the parent was pending, so wake it here rather than letting a missing-parent write reach the store.
    for (const child of entries.values()) {
      if (child.page.parentId === entry.page.id && child.state !== 'saving') schedule(child, 0);
    }
  };

  const onFailure = (entry: Entry, error: unknown) => {
    const offline = !isOnline() || isNetworkError(error);
    if (offline) {
      entry.state = 'failed';
      raise('offline');
      // A browser that says it is online but cannot reach the server still tries again in the background.
      if (isOnline()) schedule(entry, slowRetryMs);
      return;
    }
    entry.attempts += 1;
    const delay = retryDelays[entry.attempts - 1];
    if (delay !== undefined) {
      entry.state = 'unsaved';
      schedule(entry, delay);
      return;
    }
    entry.state = 'failed';
    raise('error');
    schedule(entry, slowRetryMs);
  };

  async function attempt(entry: Entry): Promise<void> {
    entry.timer = undefined;
    if (disposed || entry.state === 'saving' || entries.get(entry.page.id) !== entry) return;
    if (entry.page.parentId && entries.has(entry.page.parentId)) return;
    if (!isOnline()) {
      onFailure(entry, new Error('offline'));
      emit();
      return;
    }
    entry.state = 'saving';
    entry.sentVersion = entry.version;
    emit();
    try {
      await store.savePage(entry.page);
    } catch (error) {
      if (disposed) return;
      onFailure(entry, error);
      emit();
      return;
    }
    if (disposed) return;
    if (entry.version !== entry.sentVersion) {
      // Edited while the save was on its way: save the newer text too.
      entry.state = 'unsaved';
      entry.attempts = 0;
      schedule(entry, debounceMs);
    } else {
      finished(entry);
    }
    emit();
  }

  const change = (page: NotebookPage) => {
    if (disposed || !store.persists) return;
    const known = entries.get(page.id);
    const entry: Entry = known ?? { page, version: 0, sentVersion: 0, state: 'unsaved', attempts: 0, timer: undefined };
    entry.page = page;
    entry.version += 1;
    // `attempts` counts failures in a row and is not reset here: steady typing must not hide a save that keeps failing.
    entries.set(page.id, entry);
    // A save already on its way schedules the follow-up itself when it finishes, and a failed page keeps saying so (and keeps
    // its retry timer) until a save is really attempted again: the connection came back, or the next retry is due.
    if (entry.state !== 'saving' && entry.state !== 'failed') {
      entry.state = 'unsaved';
      schedule(entry, debounceMs);
    }
    emit();
  };

  const flushNow = () => {
    for (const entry of [...entries.values()]) {
      if (entry.state === 'saving') continue;
      clearTimeout(entry.timer);
      void attempt(entry);
    }
  };

  return {
    change,
    flushNow,
    dismiss() {
      if (!outage || outage.dismissed) return;
      outage.dismissed = true;
      emit();
    },
    hasUnsaved: () => entries.size > 0,
    start(target = window) {
      disposed = false;
      const online = () => flushNow();
      target.addEventListener('online', online);
      return () => target.removeEventListener('online', online);
    },
    dispose() {
      disposed = true;
      entries.forEach((entry) => clearTimeout(entry.timer));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => current,
  };
}

/**
 * The file "Download a copy" saves (named like Export all's): the pages that are not saved yet, or the whole notebook when
 * none of them can be exported. It is the same JSON backup that Export all writes and Import reads.
 */
export function backupForDownload(pages: readonly NotebookPage[], unsavedIds: readonly string[], now = new Date()): { text: string; filename: string } {
  const unsaved = new Set(unsavedIds);
  const pending = pages.filter((page) => unsaved.has(page.id) && !page.trashed);
  if (pending.length > 0) return { text: exportPagesJson(pending, now), filename: 'cueory-notebook.json' };
  return { text: exportPagesJson(pages, now), filename: 'cueory-notebook.json' };
}

/**
 * Test builds only. A Playwright test puts a store on `window.__cueoryNotebookStore` before the page loads, and the
 * editor uses it in place of the real one. It is read only when the build allows previews (the same switch as the
 * editor's no-account mode: staging, previews and local builds, never the live site) and the address says ?preview=1.
 */
export function injectedStore(previewAllowed: boolean): AutosaveStore | null {
  if (!previewAllowed || typeof window === 'undefined') return null;
  if (new URLSearchParams(window.location.search).get('preview') !== '1') return null;
  const candidate = (window as unknown as { __cueoryNotebookStore?: { savePage?: unknown } }).__cueoryNotebookStore;
  if (!candidate || typeof candidate.savePage !== 'function') return null;
  const save = candidate.savePage as (page: NotebookPage) => Promise<void>;
  return { persists: true, savePage: (page) => save.call(candidate, page) };
}
