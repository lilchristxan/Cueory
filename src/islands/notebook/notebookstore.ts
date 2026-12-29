import type { JSONContent } from '@tiptap/core';
import { getSupabase } from '../supabaseclient';
import { isNetworkError } from './autosave';
import { fitsOnPage } from './docsize';
import { startLoadRetry, type LoadRetryOptions } from './loadretry';
import { copyTitle, type Conflict } from './accountpages';
import { cleanText, type Clip } from './clips';
import { courseName, courses, LAB_COURSE_ID, newId, untitled, type NotebookPage } from './pages';

/**
 * The one place the notebook keeps pages (docs/proposals/notebook-clips.md, approved 2026-12-18).
 *
 * - Signed in: pages are kept with the student's account. `savePage` sends one page to `save_page` and `saveClip`
 *   records where a saved clip came from with `save_clip` (supabase/migrations/20261218090000_notebooks_pages_clips.sql).
 *   Both are security invoker functions, so row-level security decides every row. `loadPages` reads the student's own
 *   notebooks and pages back. `persists` is true once that read has worked for the student signed in now.
 * - Signed out: nothing is kept anywhere (no database, no local storage, no file); a page lives in the open tab until the
 *   student downloads it. `savePage` does nothing and `persists` stays false, so the editor warns before the tab closes.
 *
 * A failed save rejects with a NotebookSaveError, so the caller can tell the student and try again; nothing about the
 * database's own error text reaches the page. Saves of one page run one after another, in the order they were asked
 * for, and a save identical to the last one that worked is not sent again.
 *
 * Every save names the revision it was made from (the one last read or saved here). When the account's page has moved on
 * since, the database refuses it (NB409): the store reads the account's version, hands it to `onConflict` so the notebook
 * keeps both, and the save fails with 'conflict', which autosave does not try again.
 *
 * RPC: https://supabase.com/docs/reference/javascript/rpc. Reads: https://supabase.com/docs/reference/javascript/select
 */
export interface NotebookStore {
  /** True once pages are really kept somewhere. */
  readonly persists: boolean;
  /** Called after a page changes while a student is signed in. */
  savePage(page: NotebookPage): Promise<void>;
  /** Called when a page is renamed, moved, trashed or restored; the same seam, so one place changes later. */
  loadPages(): Promise<NotebookPage[]>;
}

/** Why a save failed, in words a student can act on. */
export type NotebookSaveReason = 'offline' | 'signedOut' | 'full' | 'refused' | 'accountChanged' | 'conflict';

export class NotebookSaveError extends Error {
  /** `refused` is true when the save was certainly not written; otherwise its answer may only have been lost. */
  constructor(readonly reason: NotebookSaveReason, readonly refused = false) {
    super(
      reason === 'signedOut' ? 'Sign in again to save your notes.'
        : reason === 'full' ? 'Your notebook is full. Delete pages you no longer need, then try again.'
        : reason === 'refused' ? "This page couldn't be saved."
        : reason === 'conflict' ? 'This page was changed somewhere else.'
        : reason === 'accountChanged' ? "You're signed in to a different account now. Reload the page to open its notebook."
        : "Your notes couldn't be saved. Check your connection and try again.",
    );
    this.name = 'NotebookSaveError';
  }
}

interface Reply {
  data: unknown;
  error: unknown;
}

interface NotebookQuery {
  in(column: string, values: string[]): PromiseLike<Reply>;
  order(column: string, options: { ascending: boolean }): NotebookQuery;
  gt(column: string, value: string): NotebookQuery;
  range(from: number, to: number): PromiseLike<Reply>;
}

/** The parts of the shared Supabase client the store uses. */
export interface NotebookClient {
  auth: { getSession(): Promise<{ data: { session: { user: { id: string } } | null }; error: unknown }> };
  rpc(fn: 'save_page' | 'save_clip', args: Record<string, unknown>): PromiseLike<Reply>;
  from(table: 'notebooks' | 'pages'): {
    select(columns: string): NotebookQuery;
    delete(): { in(column: string, values: string[]): PromiseLike<Reply> };
  };
}

/** The database's caps (20261218090000_notebooks_pages_clips.sql). */
export const NOTEBOOK_LIMITS = { notebooks: 50, pages: 2000, titleLength: 200, sourceTitleLength: 200, sourcePathLength: 200, imagePathLength: 500 } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** A path on this site, as the database checks it (the same rule as a report's page). */
const SITE_PATH = /^\/[A-Za-z0-9._~/%:@!$&'()*+,;=-]*$/;
// Postgres's [[:cntrl:]] in UTF-8: C0 controls, DEL and the C1 controls.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
const READ_PAGE = 500;
const NOTEBOOK_COLUMNS = 'id,kind,course_id';
const PAGE_COLUMNS = 'id,notebook_id,parent_id,title,doc,trashed_at,created_at,revision';
const EMPTY_DOC: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };

function plainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sitePath(value: string, max: number): string | null {
  return value.length <= max && SITE_PATH.test(value) && !value.startsWith('//') ? value : null;
}

function oneLine(value: string, max: number): string {
  return value.replace(CONTROL, ' ').slice(0, max);
}

function reasonFor(error: unknown): NotebookSaveReason {
  const code = plainObject(error) && typeof error.code === 'string' ? error.code : '';
  if (code === '28000' || code === '42501' || code === 'PGRST301' || code === 'PGRST303') return 'signedOut';
  if (code === '54000') return 'full';
  if (code === 'NB409') return 'conflict';
  if (code === '22023' || code === '23514' || code === '23503' || code === '22P02') return 'refused';
  // No answer from the server at all is the connection; any other answer (a server error) is not.
  const message = plainObject(error) && typeof error.message === 'string' ? error.message : '';
  return !message || isNetworkError(error) ? 'offline' : 'refused';
}

/** Did save_page itself refuse this save? Any other failure (a lost answer, a gateway, a timeout) may hide a save that worked. */
function wasRefused(error: unknown): boolean {
  return plainObject(error) && ['54000', 'NB409', '22023', '23514', '23503', '22P02'].includes(String(error.code));
}

function revisionOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw new Error('invalid notebook revision');
  return value;
}

/** The notebook a page's course id names: a course notebook, or the anatomy lab's. */
function notebookFor(courseId: string): { notebook_kind: 'course' | 'lab'; course_id: string | null; notebook_title: string } | null {
  if (courseId === LAB_COURSE_ID) return { notebook_kind: 'lab', course_id: null, notebook_title: courseName(LAB_COURSE_ID) };
  if (!courses.some((course) => course.id === courseId)) return null;
  return { notebook_kind: 'course', course_id: courseId, notebook_title: courseName(courseId) };
}

/** save_page's arguments for one page, or null when the page can't be kept as it is. */
export function savePageArgs(page: NotebookPage): Record<string, unknown> | null {
  const notebook = notebookFor(page.courseId);
  if (!notebook || !UUID.test(page.id) || (page.parentId !== null && !UUID.test(page.parentId))) return null;
  const doc = page.doc ?? EMPTY_DOC;
  // The database refuses a page over 1 MB (docsize.ts), so it is not sent.
  if (!plainObject(doc) || !fitsOnPage(doc)) return null;
  return {
    id: page.id.toLowerCase(),
    ...notebook,
    parent_id: page.parentId ? page.parentId.toLowerCase() : null,
    title: oneLine(page.title, NOTEBOOK_LIMITS.titleLength),
    doc,
    trashed: page.trashed,
  };
}

/** save_clip's arguments for a clip on a page, or null when there is nothing that may be kept. */
export function saveClipArgs(pageId: string, clip: Clip, origin: string): Record<string, unknown> | null {
  if (!UUID.test(pageId)) return null;
  const sourcePath = sitePath(clip.sourcePath.split(/[?#]/)[0] ?? '', NOTEBOOK_LIMITS.sourcePathLength) ?? '/';
  const sourceTitle = oneLine(clip.sourceTitle.trim() || sourcePath, NOTEBOOK_LIMITS.sourceTitleLength);
  const base = { page_id: pageId.toLowerCase(), source_path: sourcePath, source_title: sourceTitle };
  if (clip.kind === 'text') {
    const text = cleanText(clip.text);
    return text ? { ...base, kind: 'text', text_content: text, image_path: null } : null;
  }
  try {
    const url = new URL(clip.src, origin);
    if (url.origin !== origin) return null;
    const path = sitePath(url.pathname, NOTEBOOK_LIMITS.imagePathLength);
    return path ? { ...base, kind: 'image', text_content: null, image_path: path } : null;
  } catch {
    return null;
  }
}

function text(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') throw new Error('invalid notebook row');
  return value;
}

/** Every row of one of the student's tables, read by id in pages (keyset), refusing more than the cap. */
async function readAll(client: NotebookClient, table: 'notebooks' | 'pages', columns: string, cap: number): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let cursor: string | null = null;
  for (;;) {
    let query = client.from(table).select(columns).order('id', { ascending: true });
    if (cursor !== null) query = query.gt('id', cursor);
    const reply = await query.range(0, READ_PAGE - 1);
    if (!reply || reply.error != null) throw new NotebookSaveError(reasonFor(reply?.error));
    if (!Array.isArray(reply.data)) throw new Error('notebook read failed');
    for (const entry of reply.data as unknown[]) {
      if (!plainObject(entry)) throw new Error('invalid notebook row');
      const id = text(entry, 'id');
      if (!UUID.test(id) || (cursor !== null && id <= cursor)) throw new Error('invalid notebook row');
      cursor = id;
      rows.push(entry);
    }
    if (rows.length > cap) throw new Error('too many notebook rows');
    if (reply.data.length < READ_PAGE) return rows;
  }
}

/** The student's own pages as the editor holds them, oldest first. Pages in a notebook the editor can't show are left out. */
export function pagesFromRows(notebookRows: Record<string, unknown>[], pageRows: Record<string, unknown>[]): NotebookPage[] {
  const courseOf = new Map<string, string>();
  for (const row of notebookRows) {
    const kind = text(row, 'kind');
    if (kind === 'lab') courseOf.set(text(row, 'id'), LAB_COURSE_ID);
    else if (kind === 'course') {
      const courseId = text(row, 'course_id');
      if (courses.some((course) => course.id === courseId)) courseOf.set(text(row, 'id'), courseId);
    }
  }
  const kept = pageRows
    .filter((row) => courseOf.has(text(row, 'notebook_id')))
    .map((row) => {
      const doc = row.doc;
      const parentId = row.parent_id;
      if (!plainObject(doc) || (parentId !== null && typeof parentId !== 'string')) throw new Error('invalid notebook row');
      return {
        createdAt: text(row, 'created_at'),
        page: {
          id: text(row, 'id'),
          title: text(row, 'title'),
          courseId: courseOf.get(text(row, 'notebook_id'))!,
          parentId: parentId as string | null,
          doc: doc as JSONContent,
          trashed: row.trashed_at !== null && row.trashed_at !== undefined,
        } satisfies NotebookPage,
      };
    })
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.page.id < b.page.id ? -1 : 1))
    .map((entry) => entry.page);
  const ids = new Set(kept.map((page) => page.id));
  return kept.map((page) => (page.parentId && !ids.has(page.parentId) ? { ...page, parentId: null } : page));
}

/** What the notebook should tell the student about the account (AccountNotices.tsx shows it). */
export interface StoreProblems {
  /** Someone else is signed in now: nothing is written until the page is reloaded with their notebook. */
  accountChanged: boolean;
  /** Pages deleted for good that the account still holds, while deleting them keeps failing. */
  deletes: 'offline' | 'error' | null;
  /** The last page whose newer version in the account was kept, with this tab's version saved as a copy. */
  conflict: { title: string; copy: string; deleted: boolean } | null;
}

export interface NotebookStoreOptions {
  /** The shared lazy client (`getSupabase`), or a fake in tests. */
  getClient: () => Promise<NotebookClient | null>;
  /** How failed deletes are tried again (loadretry.ts); tests pass quick delays and a fake window. */
  retry?: Pick<LoadRetryOptions<void>, 'delaysMs' | 'slowMs' | 'isOnline' | 'target' | 'setTimer' | 'clearTimer'>;
  /** This site's origin, for checking that a clipped picture is ours. */
  origin?: () => string;
}

export type AccountNotebookStore = NotebookStore & {
  /** Records where a saved clip came from, after the page it landed on is saved. */
  saveClip(page: NotebookPage, clip: Clip): Promise<void>;
  /**
   * Deletes pages for good (from the Trash), after every save still on its way. Their child pages and clips go with
   * them (on delete cascade). A delete that fails stays waiting and is tried again until it works; the promise settles
   * with the first try.
   */
  deletePages(ids: readonly string[]): Promise<void>;
  /** True while a write (a page, a clip or a delete) is still on its way or waiting to be tried again. */
  hasPending(): boolean;
  /** Called when a save is refused because the account's page is newer, before that save fails. It must keep both versions. */
  onConflict(listener: (conflict: Conflict) => void): void;
  /** Calls `listener` now and whenever StoreProblems change. Returns the function that stops it. */
  onProblems(listener: (problems: StoreProblems) => void): () => void;
};

export function createNotebookStore({ getClient, origin = () => window.location.origin, retry }: NotebookStoreOptions): AccountNotebookStore {
  /**
   * Whose notebook was read on this page. From then on every write is for that account only: with nobody signed in it
   * fails ('signedOut'), and with someone else signed in (another tab switched accounts) it fails ('accountChanged') until
   * the page is reloaded with their notebook, so one student's pages never go into another's account.
   */
  let owner: string | null = null;
  /** The account captured before the first successful read, so retries cannot adopt another student's notebook. */
  let pendingOwner: string | null = null;
  /** Ids of the owner's pages deleted for good that the account may still hold. */
  const pendingDeletes = new Set<string>();
  let deleteRun: Promise<void> | null = null;
  let problems: StoreProblems = { accountChanged: false, deletes: null, conflict: null };
  const problemListeners = new Set<(problems: StoreProblems) => void>();
  const setProblems = (patch: Partial<StoreProblems>) => {
    const next = { ...problems, ...patch };
    if (next.accountChanged === problems.accountChanged && next.deletes === problems.deletes && next.conflict === problems.conflict) return;
    problems = next;
    problemListeners.forEach((listener) => listener(problems));
  };
  const lastSent = new Map<string, string>();
  /** The account's revision of each page, as last read or saved here. */
  const revisions = new Map<string, number>();
  /** Saves whose answer was lost: they may be written, so each is sent again before anything newer. */
  const unanswered = new Map<string, { body: string; args: Record<string, unknown> }>();
  /** How many conflicts each page has had: a save asked for before one never goes out after it. */
  const conflicts = new Map<string, number>();
  let conflictListener: ((conflict: Conflict) => void) | null = null;
  const queues = new Map<string, Promise<void>>();
  /** Clips waiting for their page's first save (autosave saves the page a moment later). */
  const waitingClips = new Map<string, Record<string, unknown>[]>();
  /** Pages deleted for good: a save that was still waiting for them is dropped instead of bringing them back. */
  const deleted = new Set<string>();

  /**
   * The signed-in student for a write. Nobody signed in is a quiet no-op only while no account's notebook was ever read
   * here (signed-out use); after that it fails, so autosave keeps the page and tells the student.
   */
  async function writer(): Promise<{ client: NotebookClient; userId: string } | null> {
    const who = await signedIn();
    const boundOwner = owner ?? pendingOwner;
    if (boundOwner !== null && !who) throw new NotebookSaveError('signedOut');
    if (boundOwner !== null && who && who.userId !== boundOwner) {
      setProblems({ accountChanged: true });
      throw new NotebookSaveError('accountChanged');
    }
    return who;
  }

  /**
   * A write may wait behind another one, and the tab's sign-in can change meanwhile (another tab switched accounts). Asked
   * again right before each request goes out, so what one student asked for is never sent as someone else.
   */
  async function stillSignedIn(userId: string): Promise<void> {
    const now = await writer();
    if (!now) throw new NotebookSaveError('signedOut');
    if (now.userId !== userId) {
      setProblems({ accountChanged: true });
      throw new NotebookSaveError('accountChanged');
    }
  }

  /** The client and the signed-in student, or null when nobody is signed in (or accounts are off). */
  async function signedIn(): Promise<{ client: NotebookClient; userId: string } | null> {
    let client: NotebookClient | null;
    try {
      client = await getClient();
    } catch {
      throw new NotebookSaveError('offline');
    }
    if (!client) return null;
    const { data, error } = await client.auth.getSession().catch(() => ({ data: { session: null }, error: true }));
    if (error) throw new NotebookSaveError('offline');
    const userId = data?.session?.user?.id;
    if (typeof userId !== 'string' || !userId) return null;
    return { client, userId };
  }

  /** One page's saves run one after another; a failure does not stop the next one. */
  function queue(key: string, task: () => Promise<void>): Promise<void> {
    const next = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(task);
    queues.set(key, next);
    const settle = () => {
      if (queues.get(key) === next) queues.delete(key);
    };
    next.then(settle, settle);
    return next;
  }

  async function call(client: NotebookClient, fn: 'save_page' | 'save_clip', args: Record<string, unknown>): Promise<unknown> {
    let reply: Reply;
    try {
      reply = await client.rpc(fn, args);
    } catch {
      throw new NotebookSaveError('offline');
    }
    if (!reply || reply.error != null) throw new NotebookSaveError(reasonFor(reply?.error), wasRefused(reply?.error));
    return reply.data;
  }

  /** Sends one version of a page from the revision known here, and keeps the revision it became. */
  async function sendPage(client: NotebookClient, key: string, body: string, args: Record<string, unknown>): Promise<void> {
    try {
      const saved = await call(client, 'save_page', { ...args, base_revision: revisions.get(key) ?? null });
      revisions.set(key, revisionOf(saved));
    } catch (error) {
      if (error instanceof NotebookSaveError && error.refused) unanswered.delete(key);
      else unanswered.set(key, { body, args });
      throw error instanceof NotebookSaveError ? error : new NotebookSaveError('refused');
    }
    unanswered.delete(key);
    lastSent.set(key, body);
  }

  /** Reads the account's version of a refused page and hands both versions to the notebook. */
  async function resolveConflict(who: { client: NotebookClient; userId: string }, key: string, page: NotebookPage): Promise<void> {
    if (!conflictListener) return;
    const id = page.id.toLowerCase();
    const parentId = page.parentId?.toLowerCase() ?? null;
    let reply: Reply;
    try {
      reply = await who.client.from('pages').select(PAGE_COLUMNS).in('id', parentId ? [id, parentId] : [id]);
    } catch {
      throw new NotebookSaveError('offline');
    }
    if (!reply || reply.error != null) throw new NotebookSaveError(reasonFor(reply?.error));
    const rows = (Array.isArray(reply.data) ? reply.data : []).filter(plainObject);
    const row = rows.find((entry) => entry.id === id);
    let account: NotebookPage | null = null;
    if (row) {
      const read = pagesFromRows(await readAll(who.client, 'notebooks', NOTEBOOK_COLUMNS, NOTEBOOK_LIMITS.notebooks), [row])[0];
      if (!read) throw new NotebookSaveError('refused');
      // A parent this tab has never read can't be shown here, so the page shows at the top level, as pagesFromRows does.
      const parent = typeof row.parent_id === 'string' && revisions.has(`${who.userId}:${row.parent_id}`) ? row.parent_id : null;
      account = { ...read, parentId: parent };
      revisions.set(key, revisionOf(row.revision));
      lastSent.set(key, JSON.stringify(savePageArgs(account)));
    } else {
      revisions.delete(key);
      lastSent.delete(key);
    }
    conflicts.set(key, (conflicts.get(key) ?? 0) + 1);
    const copyId = newId();
    // Clips still waiting are in this tab's version, so their records follow the copy. Each gets a new name: one whose answer
    // was lost may already be kept with the account's page, and a name is never moved to another page.
    const clips = waitingClips.get(key);
    if (clips) {
      waitingClips.delete(key);
      waitingClips.set(`${who.userId}:${copyId}`, clips.map((clip) => ({ ...clip, id: newId(), page_id: copyId })));
    }
    conflictListener({ id: page.id, copyId, account, parentId: rows.some((entry) => entry.id === parentId) ? page.parentId : null });
    setProblems({ conflict: { title: page.title.trim() || untitled, copy: copyTitle(page.title), deleted: !account } });
  }

  /** One try at deleting every waiting page, after every save still on its way. */
  async function removeWaiting(): Promise<void> {
    const who = await writer();
    if (!who) throw new NotebookSaveError('signedOut');
    // A save still on its way could otherwise bring a deleted page back, or keep a child page under it.
    await Promise.allSettled([...queues.values()]);
    const wanted = [...pendingDeletes];
    for (let start = 0; start < wanted.length; start += 100) {
      const chunk = wanted.slice(start, start + 100);
      await stillSignedIn(who.userId);
      let reply: Reply;
      try {
        reply = await who.client.from('pages').delete().in('id', chunk);
      } catch {
        throw new NotebookSaveError('offline');
      }
      if (!reply || reply.error != null) throw new NotebookSaveError(reasonFor(reply?.error));
      for (const value of chunk) {
        pendingDeletes.delete(value);
        lastSent.delete(`${who.userId}:${value}`);
        revisions.delete(`${who.userId}:${value}`);
      }
    }
  }

  /** Sends a saved page's waiting clips in order; each leaves the list only once it is written. */
  async function sendClips(who: { client: NotebookClient; userId: string }, key: string): Promise<void> {
    const clips = waitingClips.get(key);
    while (clips?.length) {
      await stillSignedIn(who.userId);
      await call(who.client, 'save_clip', clips[0]!);
      clips.shift();
    }
    if (waitingClips.get(key) === clips && !clips?.length) waitingClips.delete(key);
  }

  /** One try at everything still waiting: the deletes, then the clips of pages that are saved. */
  async function sendPending(): Promise<void> {
    await removeWaiting();
    const who = await writer();
    if (!who) throw new NotebookSaveError('signedOut');
    for (const key of [...waitingClips.keys()]) {
      if (key.startsWith(`${who.userId}:`) && lastSent.has(key)) await queue(key, () => sendClips(who, key));
    }
  }

  const waiting = () => pendingDeletes.size > 0 || [...waitingClips.entries()].some(([key, clips]) => clips.length > 0 && lastSent.has(key));

  /**
   * Sends every waiting delete and clip, and keeps trying (loadretry.ts: growing delays, and at once when back online)
   * until they are written. The returned promise settles with the first try.
   */
  function runPending(): Promise<void> {
    if (deleteRun) return deleteRun;
    // Settled once, by the first try; the box keeps TypeScript from narrowing it to null.
    const box: { settle: { resolve: () => void; reject: (error: unknown) => void } | null } = { settle: null };
    const first = new Promise<void>((resolve, reject) => {
      box.settle = { resolve, reject };
    });
    deleteRun = first;
    first.catch(() => undefined);
    startLoadRetry({
      ...retry,
      load: sendPending,
      onLoaded: () => {
        deleteRun = null;
        setProblems({ deletes: null });
        box.settle?.resolve();
        box.settle = null;
        if (waiting()) runPending().catch(() => undefined);
      },
      onState: (state) => {
        if (state.status !== 'failed') return;
        setProblems({ deletes: pendingDeletes.size ? state.reason : null });
        box.settle?.reject(new NotebookSaveError(state.reason === 'offline' ? 'offline' : 'refused'));
        box.settle = null;
      },
    });
    return first;
  }

  return {
    get persists() {
      return owner !== null;
    },

    async savePage(page) {
      const who = await writer();
      if (!who) return;
      const args = savePageArgs(page);
      if (!args) throw new NotebookSaveError('refused');
      const key = `${who.userId}:${args.id as string}`;
      const body = JSON.stringify(args);
      const before = conflicts.get(key);
      return queue(key, async () => {
        if (deleted.has(key)) return;
        if (conflicts.get(key) !== before) throw new NotebookSaveError('conflict');
        await stillSignedIn(who.userId);
        try {
          const lost = unanswered.get(key);
          if (lost && lost.body !== body) {
            await sendPage(who.client, key, lost.body, lost.args).catch((error: unknown) => {
              // Refused for what it held, so it was never written: the newer version goes on by itself.
              if (!(error instanceof NotebookSaveError && error.refused) || error.reason === 'conflict') throw error;
            });
          }
          if (unanswered.has(key) || lastSent.get(key) !== body) await sendPage(who.client, key, body, args);
        } catch (error) {
          if (error instanceof NotebookSaveError && error.reason === 'conflict') await resolveConflict(who, key, page);
          throw error;
        }
        // The page is there now, so the clips saved onto it can say where they came from. A clip that fails stays waiting
        // and is tried again on its own (runPending); the page itself is saved either way.
        await sendClips(who, key).catch(() => {
          runPending().catch(() => undefined);
        });
      });
    },

    async loadPages() {
      const who = await signedIn();
      if (!who) return [];
      if (owner === null) {
        if (pendingOwner === null) pendingOwner = who.userId;
        else if (pendingOwner !== who.userId) {
          setProblems({ accountChanged: true });
          throw new NotebookSaveError('accountChanged');
        }
      }
      try {
        const notebookRows = await readAll(who.client, 'notebooks', NOTEBOOK_COLUMNS, NOTEBOOK_LIMITS.notebooks);
        const pageRows = await readAll(who.client, 'pages', PAGE_COLUMNS, NOTEBOOK_LIMITS.pages);
        const read = new Map(pageRows.map((row) => [text(row, 'id'), revisionOf(row.revision)]));
        const pages = pagesFromRows(notebookRows, pageRows);
        for (const page of pages) {
          const args = savePageArgs(page);
          const key = `${who.userId}:${page.id}`;
          if (args) lastSent.set(key, JSON.stringify(args));
          revisions.set(key, read.get(page.id)!);
          unanswered.delete(key);
        }
        owner = who.userId;
        pendingOwner = null;
        setProblems({ accountChanged: false });
        return pages;
      } catch (error) {
        throw error instanceof NotebookSaveError ? error : new NotebookSaveError('refused');
      }
    },

    async saveClip(page, clip) {
      const who = await writer();
      if (!who) return;
      const made = saveClipArgs(page.id, clip, origin());
      if (!made) return;
      // The clip is named here, once: sending it again after a lost answer is the same clip, stored once (save_clip).
      const args = { id: newId(), ...made };
      const key = `${who.userId}:${page.id.toLowerCase()}`;
      if (deleted.has(key)) return;
      // Every clip waits until it is written. A page that has never been saved gets its clips right after its first save;
      // otherwise they go now, after any save of the page still on its way. A clip that fails is tried again (runPending).
      // Add to the list a send may be draining right now, never replace it, so this clip is sent too.
      const list = waitingClips.get(key);
      if (list) list.push(args);
      else waitingClips.set(key, [args]);
      if (!lastSent.has(key)) return;
      return queue(key, () => sendClips(who, key)).catch(() => runPending());
    },

    async deletePages(ids) {
      const who = await writer();
      if (!who) return;
      const wanted = [...new Set(ids.map((value) => value.toLowerCase()))].filter((value) => UUID.test(value));
      if (!wanted.length) return;
      for (const value of wanted) {
        deleted.add(`${who.userId}:${value}`);
        waitingClips.delete(`${who.userId}:${value}`);
        pendingDeletes.add(value);
      }
      return runPending();
    },

    hasPending() {
      return pendingDeletes.size > 0 || queues.size > 0 || [...waitingClips.values()].some((clips) => clips.length > 0);
    },

    onConflict(listener) {
      conflictListener = listener;
    },

    onProblems(listener) {
      problemListeners.add(listener);
      listener(problems);
      return () => {
        problemListeners.delete(listener);
      };
    },
  };
}

/**
 * A store for one open notebook. Each has its own, never a shared one: the revision a save is made from is the one that
 * notebook read, so a side panel and a notebook open together never write over each other.
 */
export function openNotebookStore(): AccountNotebookStore {
  return createNotebookStore({ getClient: async () => (await getSupabase()) as unknown as NotebookClient | null });
}
