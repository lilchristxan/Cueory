import { describe, expect, it } from 'vitest';
import {
  createNotebookStore, NotebookSaveError, pagesFromRows, saveClipArgs, savePageArgs, type NotebookClient,
} from '../../src/islands/notebook/notebookstore';
import { copyTitle, keepBoth, mergeStored, withoutDeleted, type Conflict } from '../../src/islands/notebook/accountpages';
import { LAB_COURSE_ID, newId, type NotebookPage } from '../../src/islands/notebook/pages';
import { isNetworkError } from '../../src/islands/notebook/autosave';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const user = '00000000-0000-4000-8000-000000000042';
const when = '2026-12-18T08:00:00Z';
const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const page = (over: Partial<NotebookPage> = {}): NotebookPage => ({
  id: id(1), title: 'Vital signs', courseId: 'fundamentals', parentId: null,
  doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'pulse' }] }] }, trashed: false, ...over,
});

type Reply = { data: unknown; error: unknown };

/** A made-up client: records each call and answers from the given tables and replies. */
function fakeClient(options: {
  userId?: string | null;
  tables?: Record<string, unknown[]>;
  rpc?: (fn: string, args: Record<string, unknown>) => Reply | Promise<Reply>;
  remove?: () => Reply;
} = {}) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  let userId = options.userId === undefined ? user : options.userId;
  const client: NotebookClient = {
    auth: { getSession: async () => ({ data: { session: userId ? { user: { id: userId } } : null }, error: null }) },
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      const reply = options.rpc ? await options.rpc(fn, args) : { data: null, error: null };
      // save_page answers with the page's revision.
      return fn === 'save_page' && reply.error === null && reply.data === null ? { data: ((args.base_revision as number | null) ?? 0) + 1, error: null } : reply;
    },
    from: (table) => ({
      delete: () => ({
        in: async (column: string, values: string[]) => {
          calls.push({ fn: `delete:${table}`, args: { [column]: values } });
          return options.remove ? options.remove() : { data: null, error: null };
        },
      }),
      select: () => {
        let after: string | null = null;
        const query = {
          order: () => query,
          in: async (_column: string, values: string[]) => {
            const rows = ((options.tables ?? {})[table] ?? []) as Array<{ id: string }>;
            return { data: rows.filter((row) => values.includes(row.id)).map((row) => ({ revision: 1, ...row })), error: null };
          },
          gt: (_column: string, value: string) => { after = value; return query; },
          range: async (from: number, to: number) => {
            const rows = ((options.tables ?? {})[table] ?? []) as Array<{ id: string }>;
            const sorted = [...rows].sort((a, b) => (a.id < b.id ? -1 : 1)).filter((row) => after === null || row.id > after);
            return { data: sorted.slice(from, to + 1).map((row) => ({ revision: 1, ...row })), error: null };
          },
        };
        return query;
      },
    }),
  };
  return { client, calls, signIn: (next: string | null) => { userId = next; } };
}

const storeFor = (client: NotebookClient | null) => createNotebookStore({ getClient: async () => client, origin: () => 'https://cueory.app' });

describe('page ids', () => {
  it('are random version 4 UUIDs, so the database keeps a page under the id the browser gave it', () => {
    const ids = new Set(Array.from({ length: 50 }, newId));
    expect(ids.size).toBe(50);
    for (const value of ids) expect(value).toMatch(UUID);
  });
});

describe('savePageArgs', () => {
  it('names the course notebook, or the anatomy lab notebook', () => {
    expect(savePageArgs(page())).toMatchObject({ id: id(1), notebook_kind: 'course', course_id: 'fundamentals', notebook_title: 'Fundamentals', parent_id: null, trashed: false });
    expect(savePageArgs(page({ courseId: LAB_COURSE_ID }))).toMatchObject({ notebook_kind: 'lab', course_id: null, notebook_title: 'Saved from anatomy lab' });
  });

  it('sends an empty page as an empty document, and a title on one line within the limit', () => {
    const args = savePageArgs(page({ doc: null, title: `a\tb\n${'x'.repeat(300)}` }))!;
    expect(args.doc).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(args.title).toBe(`a b ${'x'.repeat(196)}`);
  });

  it('refuses a page it cannot keep', () => {
    expect(savePageArgs(page({ id: 'p1-abc' }))).toBeNull();
    expect(savePageArgs(page({ courseId: 'nursing-math' }))).toBeNull();
    expect(savePageArgs(page({ parentId: 'p2' }))).toBeNull();
  });
});

describe('saveClipArgs', () => {
  const base = { sourceTitle: 'Cards', sourcePath: '/learn/study-skills/cards' };
  it('keeps text, cleaned and capped at 5,000 characters', () => {
    expect(saveClipArgs(id(1), { kind: 'text', text: '  a  b ', ...base }, 'https://cueory.app')).toEqual({
      page_id: id(1), kind: 'text', text_content: 'a b', image_path: null, source_path: '/learn/study-skills/cards', source_title: 'Cards',
    });
    expect((saveClipArgs(id(1), { kind: 'text', text: 'x'.repeat(6000), ...base }, 'https://cueory.app')!.text_content as string).length).toBe(5000);
    expect(saveClipArgs(id(1), { kind: 'text', text: '   ', ...base }, 'https://cueory.app')).toBeNull();
  });

  it('keeps a picture only as a path on this site', () => {
    const image = (src: string) => saveClipArgs(id(1), { kind: 'image', src, alt: '', ...base }, 'https://cueory.app');
    expect(image('https://cueory.app/brand/v1/a.png?x=1')).toMatchObject({ kind: 'image', image_path: '/brand/v1/a.png', text_content: null });
    expect(image('/brand/v1/a.png')).toMatchObject({ image_path: '/brand/v1/a.png' });
    expect(image('https://evil.example/a.png')).toBeNull();
    expect(image('data:image/png;base64,AAAA')).toBeNull();
  });

  it('keeps the source as a path on this site with a title', () => {
    expect(saveClipArgs(id(1), { kind: 'text', text: 'x', sourceTitle: ' ', sourcePath: '/learn/a?q=1#b' }, 'https://cueory.app'))
      .toMatchObject({ source_path: '/learn/a', source_title: '/learn/a' });
    expect(saveClipArgs(id(1), { kind: 'text', text: 'x', sourceTitle: 'T', sourcePath: 'https://evil.example/' }, 'https://cueory.app'))
      .toMatchObject({ source_path: '/' });
  });
});

describe('pagesFromRows', () => {
  it('puts each page in its notebook, oldest first, and lifts a page whose parent is not shown', () => {
    const notebooks = [
      { id: id(10), kind: 'course', course_id: 'med-surg-1' },
      { id: id(11), kind: 'lab', course_id: null },
      { id: id(12), kind: 'custom', course_id: null },
    ];
    const rows = [
      { id: id(3), notebook_id: id(11), parent_id: null, title: 'Heart', doc: { type: 'doc' }, trashed_at: null, created_at: '2026-12-02T00:00:00Z' },
      { id: id(2), notebook_id: id(10), parent_id: null, title: 'Shock', doc: { type: 'doc' }, trashed_at: when, created_at: '2026-12-01T00:00:00Z' },
      { id: id(4), notebook_id: id(12), parent_id: null, title: 'Mine', doc: { type: 'doc' }, trashed_at: null, created_at: '2026-12-01T00:00:00Z' },
      { id: id(5), notebook_id: id(10), parent_id: id(9), title: 'Orphan', doc: { type: 'doc' }, trashed_at: null, created_at: '2026-12-03T00:00:00Z' },
    ];
    expect(pagesFromRows(notebooks, rows)).toEqual([
      { id: id(2), title: 'Shock', courseId: 'med-surg-1', parentId: null, doc: { type: 'doc' }, trashed: true },
      { id: id(3), title: 'Heart', courseId: LAB_COURSE_ID, parentId: null, doc: { type: 'doc' }, trashed: false },
      { id: id(5), title: 'Orphan', courseId: 'med-surg-1', parentId: null, doc: { type: 'doc' }, trashed: false },
    ]);
  });
});

describe('mergeStored', () => {
  it('replaces the blank page the tab opened with, and keeps anything already written', () => {
    const blank = page({ id: id(20), title: 'Untitled', doc: null });
    const written = page({ id: id(21) });
    const stored = [page({ id: id(1) })];
    expect(mergeStored([blank], stored)).toEqual(stored);
    expect(mergeStored([blank, written], stored)).toEqual([...stored, written]);
    expect(mergeStored([blank], [])).toEqual([blank]);
  });
});

describe('withoutDeleted', () => {
  it('leaves out pages deleted for good, and the pages under them, so a later read never brings them back', () => {
    const parent = page({ id: id(30) });
    const child = page({ id: id(31), parentId: id(30) });
    const other = page({ id: id(32) });
    expect(withoutDeleted([parent, child, other], new Set([id(30)]))).toEqual([other]);
    expect(withoutDeleted([parent, other], new Set())).toEqual([parent, other]);
  });
});

describe('a clip sent again', () => {
  it('is one row when every try names the same clip', async () => {
    // A made-up save_clip with the database's rule: an id it already has is the same clip, not a new row.
    const rows = new Map<string, Record<string, unknown>>();
    let lose = true;
    const fake = fakeClient({ rpc: (fn, args) => {
      if (fn === 'save_clip') {
        if (!rows.has(args.id as string)) rows.set(args.id as string, args);
        // The first answer is lost after the row was written.
        if (lose) { lose = false; return { data: null, error: { message: 'Failed to fetch' } }; }
        return { data: args.id, error: null };
      }
      return { data: null, error: null };
    } });
    const store = storeFor(fake.client);
    await store.savePage(page());
    await store.saveClip(page(), { kind: 'text', text: 'pulse', sourceTitle: 'Cards', sourcePath: '/learn' }).catch(() => undefined);
    for (let tick = 0; tick < 10; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.calls.filter((call) => call.fn === 'save_clip').length).toBe(2);
    expect(rows.size).toBe(1);
    expect(store.hasPending()).toBe(false);
  });

  it('gives each new clip its own id', async () => {
    const { client, calls } = fakeClient();
    const store = storeFor(client);
    await store.savePage(page());
    await store.saveClip(page(), { kind: 'text', text: 'one', sourceTitle: 'Cards', sourcePath: '/learn' });
    await store.saveClip(page(), { kind: 'text', text: 'two', sourceTitle: 'Cards', sourcePath: '/learn' });
    const ids = calls.filter((call) => call.fn === 'save_clip').map((call) => call.args.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('the store', () => {
  it('keeps nothing and calls nothing when signed out or when accounts are off', async () => {
    const { client, calls } = fakeClient({ userId: null });
    const store = storeFor(client);
    await store.savePage(page());
    await store.saveClip(page(), { kind: 'text', text: 'x', sourceTitle: 'T', sourcePath: '/learn' });
    expect(await store.loadPages()).toEqual([]);
    expect(store.persists).toBe(false);
    expect(calls).toEqual([]);
    const off = storeFor(null);
    await off.savePage(page());
    expect(await off.loadPages()).toEqual([]);
    expect(off.persists).toBe(false);
  });

  it('reads the student\'s pages back and then persists', async () => {
    const { client } = fakeClient({ tables: {
      notebooks: [{ id: id(10), kind: 'course', course_id: 'fundamentals' }],
      pages: Array.from({ length: 1200 }, (_, n) => ({
        id: id(100 + n), notebook_id: id(10), parent_id: null, title: `p${n}`, doc: { type: 'doc' }, trashed_at: null,
        created_at: new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString(),
      })),
    } });
    const store = storeFor(client);
    expect(store.persists).toBe(false);
    const pages = await store.loadPages();
    expect(pages).toHaveLength(1200);
    expect(pages[0]!.title).toBe('p0');
    expect(store.persists).toBe(true);
  });

  it('refuses to read more pages than the database allows', async () => {
    const { client } = fakeClient({ tables: { pages: Array.from({ length: 2001 }, (_, n) => ({ id: id(100 + n) })) } });
    const store = storeFor(client);
    await expect(store.loadPages()).rejects.toBeInstanceOf(NotebookSaveError);
    expect(store.persists).toBe(false);
  });

  it('saves a page through save_page, in order, and does not send the same page twice', async () => {
    const { client, calls } = fakeClient();
    const store = storeFor(client);
    await Promise.all([store.savePage(page()), store.savePage(page()), store.savePage(page({ title: 'Pulse' }))]);
    expect(calls.map((call) => [call.fn, call.args.title])).toEqual([['save_page', 'Vital signs'], ['save_page', 'Pulse']]);
  });

  it('records a clip after the page it landed on is saved', async () => {
    const order: string[] = [];
    let release!: () => void;
    const pageSaved = new Promise<void>((resolve) => { release = resolve; });
    const { client } = fakeClient({ rpc: async (fn) => {
      if (fn === 'save_page') await pageSaved;
      order.push(fn);
      return { data: null, error: null };
    } });
    const store = storeFor(client);
    const saving = store.savePage(page());
    const clipping = store.saveClip(page(), { kind: 'text', text: 'pulse', sourceTitle: 'Cards', sourcePath: '/learn' });
    release();
    await Promise.all([saving, clipping]);
    expect(order).toEqual(['save_page', 'save_clip']);
  });

  it('holds a clip saved before its page until autosave saves the page, and sends one on a saved page at once', async () => {
    const { client, calls } = fakeClient();
    const store = storeFor(client);
    const clip = { kind: 'text' as const, text: 'pulse', sourceTitle: 'Cards', sourcePath: '/learn' };
    await store.saveClip(page(), clip);
    expect(calls).toEqual([]);
    await store.savePage(page());
    expect(calls.map((call) => call.fn)).toEqual(['save_page', 'save_clip']);
    await store.saveClip(page(), clip);
    expect(calls.map((call) => call.fn)).toEqual(['save_page', 'save_clip', 'save_clip']);
  });

  it('keeps a clip on a saved page that fails to send, and sends it again until it is written', async () => {
    const offline: Reply = { data: null, error: { message: 'Failed to fetch' } };
    const replies: Reply[] = [{ data: null, error: null }, offline, offline, { data: null, error: null }];
    const timers: Array<() => void> = [];
    const fake = fakeClient({ rpc: () => replies.shift()! });
    const store = createNotebookStore({
      getClient: async () => fake.client, origin: () => 'https://cueory.app',
      retry: { target: null, isOnline: () => true, setTimer: (run) => { timers.push(run); return timers.length; }, clearTimer: () => undefined },
    });
    await store.savePage(page());
    await expect(store.saveClip(page(), { kind: 'text', text: 'pulse', sourceTitle: 'Cards', sourcePath: '/learn' })).rejects.toBeInstanceOf(NotebookSaveError);
    expect(store.hasPending()).toBe(true);
    expect(timers).toHaveLength(1);
    timers.shift()!();
    for (let tick = 0; tick < 10; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.calls.map((call) => call.fn)).toEqual(['save_page', 'save_clip', 'save_clip', 'save_clip']);
    expect(fake.calls[3]!.args.text_content).toBe('pulse');
    // Every try names the same clip, so the database keeps one row however many answers are lost (save_clip).
    expect(fake.calls[1]!.args.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(new Set(fake.calls.slice(1).map((call) => call.args.id)).size).toBe(1);
    expect(store.hasPending()).toBe(false);
  });

  it('sends a second clip saved while the first is still on its way, and stays pending until both are written', async () => {
    let release: (reply: Reply) => void = () => undefined;
    let held = false;
    const fake = fakeClient({
      rpc: (fn) => {
        if (fn === 'save_clip' && !held) {
          held = true;
          return new Promise<Reply>((resolve) => { release = resolve; });
        }
        return { data: null, error: null };
      },
    });
    const store = storeFor(fake.client);
    await store.savePage(page());
    const first = store.saveClip(page(), { kind: 'text', text: 'pulse', sourceTitle: 'Cards', sourcePath: '/learn' });
    for (let tick = 0; tick < 5; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
    const second = store.saveClip(page(), { kind: 'text', text: 'pressure', sourceTitle: 'Cards', sourcePath: '/learn' });
    for (let tick = 0; tick < 5; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.hasPending()).toBe(true);
    release({ data: null, error: null });
    await Promise.all([first, second]);
    for (let tick = 0; tick < 5; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
    const clips = fake.calls.filter((call) => call.fn === 'save_clip').map((call) => call.args.text_content);
    expect(new Set(clips)).toEqual(new Set(['pulse', 'pressure']));
    expect(store.hasPending()).toBe(false);
  });

  it('saves the page even when its waiting clip fails, and sends the clip again later', async () => {
    const offline: Reply = { data: null, error: { message: 'Failed to fetch' } };
    const replies: Reply[] = [{ data: null, error: null }, offline, offline, { data: null, error: null }];
    const timers: Array<() => void> = [];
    const fake = fakeClient({ rpc: () => replies.shift()! });
    const store = createNotebookStore({
      getClient: async () => fake.client, origin: () => 'https://cueory.app',
      retry: { target: null, isOnline: () => true, setTimer: (run) => { timers.push(run); return timers.length; }, clearTimer: () => undefined },
    });
    await store.saveClip(page(), { kind: 'text', text: 'pulse', sourceTitle: 'Cards', sourcePath: '/learn' });
    await expect(store.savePage(page())).resolves.toBeUndefined();
    for (let tick = 0; tick < 10; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.hasPending()).toBe(true);
    timers.shift()!();
    for (let tick = 0; tick < 10; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.calls.map((call) => call.fn)).toEqual(['save_page', 'save_clip', 'save_clip', 'save_clip']);
    expect(store.hasPending()).toBe(false);
  });

  it('drops a save that arrives after the page was deleted for good, so it does not come back', async () => {
    const { client, calls } = fakeClient();
    const store = storeFor(client);
    await store.deletePages([id(1)]);
    await store.savePage(page({ trashed: true }));
    expect(calls.map((call) => call.fn)).toEqual(['delete:pages']);
  });

  it('tells autosave which failures are the connection', () => {
    expect(isNetworkError(new NotebookSaveError('offline'))).toBe(true);
    for (const reason of ['full', 'signedOut', 'refused'] as const) expect(isNetworkError(new NotebookSaveError(reason))).toBe(false);
  });

  it('says why a save failed in plain words, without the database\'s text, and tries again next time', async () => {
    const replies: Reply[] = [
      { data: null, error: { code: '54000', message: 'private detail' } },
      { data: null, error: { code: '28000', message: 'private detail' } },
      { data: null, error: { message: 'Failed to fetch' } },
      { data: null, error: null },
    ];
    const { client, calls } = fakeClient({ rpc: () => replies.shift()! });
    const store = storeFor(client);
    const reasons: string[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      const error = await store.savePage(page()).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(NotebookSaveError);
      expect((error as Error).message).not.toContain('private');
      reasons.push((error as NotebookSaveError).reason);
    }
    expect(reasons).toEqual(['full', 'signedOut', 'offline']);
    await store.savePage(page());
    expect(calls).toHaveLength(4);
  });

  it('deletes pages for good after the saves still on their way, in chunks of 100', async () => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => { release = resolve; });
    const fake = fakeClient({ rpc: async () => { await slow; return { data: null, error: null }; } });
    const store = storeFor(fake.client);
    const saving = store.savePage(page());
    const ids = Array.from({ length: 150 }, (_, n) => id(200 + n));
    const deleting = store.deletePages([...ids, 'not-an-id']);
    for (let tick = 0; tick < 20; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
    // The save is on its way and the delete waits for it.
    expect(fake.calls.map((call) => call.fn)).toEqual(['save_page']);
    release();
    await Promise.all([saving, deleting]);
    expect(fake.calls.map((call) => call.fn)).toEqual(['save_page', 'delete:pages', 'delete:pages']);
    expect((fake.calls[1]!.args.id as string[]).length).toBe(100);
    expect((fake.calls[2]!.args.id as string[]).length).toBe(50);
  });

  it('deletes nothing when signed out', async () => {
    const { client, calls } = fakeClient({ userId: null });
    await storeFor(client).deletePages([id(1)]);
    expect(calls).toEqual([]);
  });

  it('fails a save with nobody signed in once an account notebook was read, so autosave keeps the page', async () => {
    const fake = fakeClient({ tables: { notebooks: [], pages: [] } });
    const store = storeFor(fake.client);
    await store.loadPages();
    fake.signIn(null);
    const error = await store.savePage(page()).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NotebookSaveError);
    expect((error as NotebookSaveError).reason).toBe('signedOut');
    await expect(store.deletePages([id(1)])).rejects.toBeInstanceOf(NotebookSaveError);
    expect(fake.calls).toEqual([]);
  });

  it('keeps the first account bound when its initial notebook read fails and a retry sees another account', async () => {
    const fake = fakeClient({ tables: { notebooks: [], pages: [] } });
    const originalFrom = fake.client.from;
    let failInitialRead = true;
    let readsStarted = 0;
    const client: NotebookClient = {
      ...fake.client,
      from: (table) => {
        readsStarted += 1;
        if (failInitialRead) {
          failInitialRead = false;
          throw new Error('offline');
        }
        return originalFrom(table);
      },
    };
    const store = storeFor(client);

    await expect(store.loadPages()).rejects.toMatchObject({ reason: 'refused' });
    fake.signIn('00000000-0000-4000-8000-000000000043');
    await expect(store.loadPages()).rejects.toMatchObject({ reason: 'accountChanged' });
    await expect(store.savePage(page())).rejects.toMatchObject({ reason: 'accountChanged' });
    expect(readsStarted).toBe(1);
    expect(fake.calls).toEqual([]);
    expect(store.persists).toBe(false);

    fake.signIn(user);
    await expect(store.loadPages()).resolves.toEqual([]);
    expect(store.persists).toBe(true);
  });

  it('never writes one student\'s pages into another account after a switch in another tab', async () => {
    const fake = fakeClient({ tables: { notebooks: [], pages: [] } });
    const store = storeFor(fake.client);
    const seen: boolean[] = [];
    store.onProblems((problems) => seen.push(problems.accountChanged));
    await store.loadPages();
    await store.savePage(page());
    fake.signIn('00000000-0000-4000-8000-000000000043');
    for (const write of [
      () => store.savePage(page({ title: 'Still the first student' })),
      () => store.saveClip(page(), { kind: 'text', text: 'x', sourceTitle: 'T', sourcePath: '/learn' }),
      () => store.deletePages([id(1)]),
    ]) {
      const error = await write().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(NotebookSaveError);
      expect((error as NotebookSaveError).reason).toBe('accountChanged');
    }
    expect(fake.calls.map((call) => call.fn)).toEqual(['save_page']);
    expect(store.persists).toBe(true);
    expect(seen).toEqual([false, true]);
    // Reading the new account's notebook (a reload) lets saving go on, into that account.
    await store.loadPages();
    await store.savePage(page({ title: 'Second student' }));
    expect(fake.calls.map((call) => call.fn)).toEqual(['save_page', 'save_page']);
    expect(seen).toEqual([false, true, false]);
  });

  it('sends nothing that was already waiting once another account signs in', async () => {
    const tick = async () => { for (let n = 0; n < 20; n++) await new Promise((resolve) => setTimeout(resolve, 0)); };
    for (const write of [
      (store: ReturnType<typeof storeFor>) => store.savePage(page({ title: 'Newer' })),
      (store: ReturnType<typeof storeFor>) => store.deletePages([id(2)]),
    ]) {
      let release!: () => void;
      const slow = new Promise<void>((resolve) => { release = resolve; });
      const fake = fakeClient({ tables: { notebooks: [], pages: [] }, rpc: async () => { await slow; return { data: null, error: null }; } });
      const store = createNotebookStore({ getClient: async () => fake.client, retry: { delaysMs: [], slowMs: 60_000, setTimer: () => 0 } });
      await store.loadPages();
      const first = store.savePage(page());
      const second = write(store).catch((caught: unknown) => caught);
      await tick();
      fake.signIn('00000000-0000-4000-8000-000000000043');
      release();
      await first;
      expect(await second).toBeInstanceOf(NotebookSaveError);
      expect(fake.calls.map((call) => call.fn)).toEqual(['save_page']);
      // The delete is still waiting, so leaving the page still warns.
      expect(store.hasPending()).toBe(write.toString().includes('deletePages'));
    }
  });

  it('keeps a failed delete waiting and tries it again until the account no longer holds the page', async () => {
    const replies: Reply[] = [{ data: null, error: { message: 'Failed to fetch' } }, { data: null, error: null }];
    const timers: Array<() => void> = [];
    const fake = fakeClient({ remove: () => replies.shift()! });
    const store = createNotebookStore({
      getClient: async () => fake.client, origin: () => 'https://cueory.app',
      retry: { target: null, isOnline: () => true, setTimer: (run) => { timers.push(run); return timers.length; }, clearTimer: () => undefined },
    });
    const seen: Array<string | null> = [];
    store.onProblems((problems) => seen.push(problems.deletes));
    await expect(store.deletePages([id(1)])).rejects.toBeInstanceOf(NotebookSaveError);
    expect(seen).toEqual([null, 'offline']);
    // The page stays deleted here: a late save is dropped while the account still holds it.
    await store.savePage(page());
    expect(fake.calls.map((call) => call.fn)).toEqual(['delete:pages']);
    timers.shift()!();
    for (let tick = 0; tick < 10; tick++) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.calls.map((call) => call.fn)).toEqual(['delete:pages', 'delete:pages']);
    expect(fake.calls[1]!.args.id).toEqual([id(1)]);
    expect(seen).toEqual([null, 'offline', null]);
  });
});

/** A made-up database with save_page's own rules (20261218090000_notebooks_pages_clips.sql), shared by several tabs. */
function accountWith(rows: Array<{ id: string; title: string; text: string; revision: number; parent_id?: string | null }>) {
  const docOf = (value: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }] });
  const notebooks = [{ id: id(10), kind: 'course', course_id: 'fundamentals' }];
  const pages = rows.map((row) => ({
    id: row.id, notebook_id: id(10), parent_id: row.parent_id ?? null, title: row.title, doc: docOf(row.text) as unknown,
    trashed_at: null as string | null, created_at: when, revision: row.revision,
  }));
  let lose = 0;
  const open = async () => {
    const fake = fakeClient({ tables: { notebooks, pages }, rpc: (fn, args) => {
      if (fn !== 'save_page') return { data: null, error: null };
      const row = pages.find((entry) => entry.id === args.id);
      const conflict = { data: null, error: { code: 'NB409', message: 'private detail' } };
      let revision = 1;
      if (!row) {
        if (args.base_revision !== null) return conflict;
        pages.push({ id: args.id as string, notebook_id: id(10), parent_id: args.parent_id as string | null, title: args.title as string,
          doc: args.doc, trashed_at: args.trashed ? when : null, created_at: when, revision });
      } else if (JSON.stringify([row.title, row.doc, row.parent_id, row.trashed_at !== null]) === JSON.stringify([args.title, args.doc, args.parent_id, args.trashed])) {
        revision = row.revision;
      } else {
        if (args.base_revision !== row.revision) return conflict;
        revision = row.revision + 1;
        Object.assign(row, { title: args.title, doc: args.doc, parent_id: args.parent_id, trashed_at: args.trashed ? when : null, revision });
      }
      if (lose > 0) {
        lose -= 1;
        return { data: null, error: { message: 'TypeError: Failed to fetch', code: '' } };
      }
      return { data: revision, error: null };
    } });
    const store = storeFor(fake.client);
    const seen: Conflict[] = [];
    store.onConflict((conflict) => seen.push(conflict));
    let list = await store.loadPages();
    return { store, seen, calls: fake.calls, get list() { return list; }, set list(next) { list = next; } };
  };
  return { open, pages, docOf, loseNext: (count: number) => { lose = count; } };
}
const textIn = (doc: unknown) => /"text":"([^"]*)"/.exec(JSON.stringify(doc))?.[1];
const reasonOf = (promise: Promise<unknown>) => promise.then(() => 'saved', (error: NotebookSaveError) => error.reason);

describe('a page changed in two places', () => {
  it('chains the revision through saves asked for one after another', async () => {
    const account = accountWith([{ id: id(1), title: 'Pulse', text: 'a', revision: 4 }]);
    const tab = await account.open();
    await Promise.all(['b', 'c', 'd'].map((value) => tab.store.savePage({ ...tab.list[0]!, doc: account.docOf(value) })));
    expect(tab.calls.map((call) => call.args.base_revision)).toEqual([4, 5, 6]);
    expect(account.pages).toHaveLength(1);
    expect(textIn(account.pages[0]!.doc)).toBe('d');
  });

  it('never writes an old tab over newer notes: both versions are kept, and the student is told', async () => {
    const account = accountWith([{ id: id(1), title: 'Pulse', text: 'old', revision: 1 }]);
    const [first, second] = [await account.open(), await account.open()];
    await first.store.savePage({ ...first.list[0]!, doc: account.docOf('newer') });
    const mine = { ...second.list[0]!, doc: account.docOf('mine') };
    const problems: unknown[] = [];
    second.store.onProblems((next) => problems.push(next.conflict));
    // A save already waiting behind the refused one is not sent from the account's new revision.
    expect(await Promise.all([reasonOf(second.store.savePage(mine)), reasonOf(second.store.savePage({ ...mine, doc: account.docOf('mine too') }))])).toEqual(['conflict', 'conflict']);
    expect(textIn(account.pages[0]!.doc)).toBe('newer');
    expect(second.seen).toHaveLength(1);
    expect(problems).toEqual([null, { title: 'Pulse', copy: 'Pulse (copy)', deleted: false }]);

    const both = keepBoth([{ ...mine, doc: account.docOf('mine too') }, page({ id: id(9) })], second.seen[0]!);
    expect(both.map((entry) => [entry.title, textIn(entry.doc)])).toEqual([['Pulse', 'newer'], ['Pulse (copy)', 'mine too'], ['Vital signs', 'pulse']]);
    await second.store.savePage(both[1]!);
    // The account's version is not sent again, and the next change to it goes on from its revision.
    await second.store.savePage(both[0]!);
    await second.store.savePage({ ...both[0]!, title: 'Pulse rate' });
    expect(account.pages.map((entry) => [entry.title, textIn(entry.doc), entry.revision])).toEqual([['Pulse rate', 'newer', 3], ['Pulse (copy)', 'mine too', 1]]);
  });

  it('keeps apart a side panel and a notebook open in the same tab', async () => {
    const account = accountWith([{ id: id(1), title: 'Pulse', text: 'old', revision: 1 }]);
    const [panel, notebook] = [await account.open(), await account.open()];
    await panel.store.savePage({ ...panel.list[0]!, doc: account.docOf('from the panel') });
    await panel.store.savePage({ ...panel.list[0]!, doc: account.docOf('from the panel again') });
    expect(await reasonOf(notebook.store.savePage({ ...notebook.list[0]!, doc: account.docOf('from the notebook') }))).toBe('conflict');
    expect(textIn(account.pages[0]!.doc)).toBe('from the panel again');
  });

  it('is not a conflict when only the answer to its own save was lost, even with more typed since', async () => {
    const account = accountWith([{ id: id(1), title: 'Pulse', text: 'a', revision: 1 }]);
    const tab = await account.open();
    account.loseNext(1);
    expect(await reasonOf(tab.store.savePage({ ...tab.list[0]!, doc: account.docOf('b') }))).toBe('offline');
    expect(await reasonOf(tab.store.savePage({ ...tab.list[0]!, doc: account.docOf('b') }))).toBe('saved');
    account.loseNext(1);
    expect(await reasonOf(tab.store.savePage({ ...tab.list[0]!, doc: account.docOf('bc') }))).toBe('offline');
    expect(await reasonOf(tab.store.savePage({ ...tab.list[0]!, doc: account.docOf('bcd') }))).toBe('saved');
    expect(tab.seen).toEqual([]);
    expect(account.pages.map((entry) => [textIn(entry.doc), entry.revision])).toEqual([['bcd', 4]]);
  });

  it('goes on with the newer text when the save before it was refused for what it held', async () => {
    const replies: Reply[] = [{ data: null, error: { message: 'Failed to fetch' } }, { data: null, error: { code: '23514', message: 'x' } }, { data: 1, error: null }];
    const fake = fakeClient({ rpc: () => replies.shift()! });
    const store = storeFor(fake.client);
    await reasonOf(store.savePage(page({ title: 'one' })));
    expect(await reasonOf(store.savePage(page({ title: 'two' })))).toBe('saved');
    expect(fake.calls.map((call) => call.args.title)).toEqual(['one', 'one', 'two']);
  });

  it('keeps this tab\'s text as a copy when the page was deleted somewhere else, with the pages under it', async () => {
    const account = accountWith([{ id: id(1), title: 'Pulse', text: 'a', revision: 1 }, { id: id(2), title: 'Under', text: 'u', revision: 1, parent_id: id(1) }]);
    const tab = await account.open();
    account.pages.splice(0);
    expect(await reasonOf(tab.store.savePage({ ...tab.list[0]!, doc: account.docOf('mine') }))).toBe('conflict');
    expect(account.pages).toEqual([]);
    const conflict = tab.seen[0]!;
    expect(conflict.account).toBeNull();
    const next = keepBoth(tab.list, conflict);
    expect(next.map((entry) => [entry.id, entry.title, entry.parentId])).toEqual([[conflict.copyId, 'Pulse (copy)', null], [id(2), 'Under', conflict.copyId]]);
  });

  it('puts the copy of a child page under the same parent', async () => {
    const account = accountWith([{ id: id(1), title: 'Pulse', text: 'a', revision: 1 }, { id: id(2), title: 'Under', text: 'u', revision: 1, parent_id: id(1) }]);
    const [first, second] = [await account.open(), await account.open()];
    const child = (list: NotebookPage[]) => list.find((entry) => entry.id === id(2))!;
    await first.store.savePage({ ...child(first.list), title: 'Under it' });
    await reasonOf(second.store.savePage({ ...child(second.list), title: 'Below' }));
    expect(keepBoth(second.list, second.seen[0]!).map((entry) => [entry.title, entry.parentId])).toEqual([['Pulse', null], ['Under it', id(1)], ['Under (copy)', id(1)]]);
  });

  it('tries again when the account\'s version could not be read, without losing anything', async () => {
    const account = accountWith([{ id: id(1), title: 'Pulse', text: 'a', revision: 1 }]);
    const fake = fakeClient({ rpc: () => ({ data: null, error: { code: 'NB409', message: 'x' } }) });
    const broken: NotebookClient = { ...fake.client, from: () => { throw new Error('offline'); } };
    const store = storeFor(broken);
    const seen: Conflict[] = [];
    store.onConflict((conflict) => seen.push(conflict));
    expect(await reasonOf(store.savePage(page({ doc: account.docOf('mine') })))).toBe('offline');
    expect(seen).toEqual([]);
  });

  it('moves the record of a clip still waiting onto the copy', async () => {
    const replies: Record<string, Reply> = { save_page: { data: null, error: { code: 'NB409', message: 'x' } } };
    const fake = fakeClient({ rpc: (fn) => replies[fn] ?? { data: null, error: null } });
    const store = storeFor(fake.client);
    let copyId = '';
    store.onConflict((conflict) => { copyId = conflict.copyId; });
    await store.saveClip(page(), { kind: 'text', text: 'pulse', sourceTitle: 'Cards', sourcePath: '/learn' });
    await reasonOf(store.savePage(page()));
    delete replies.save_page;
    await store.savePage(page({ id: copyId }));
    expect(fake.calls.at(-1)).toMatchObject({ fn: 'save_clip', args: { page_id: copyId, text_content: 'pulse' } });
  });

  it('gives a clip whose answer was lost a new name on the copy, because its old one may be kept with the account\'s page', async () => {
    const replies: Record<string, Reply> = {};
    const fake = fakeClient({ rpc: (fn) => replies[fn] ?? { data: null, error: null } });
    const store = storeFor(fake.client);
    let copyId = '';
    store.onConflict((conflict) => { copyId = conflict.copyId; });
    await store.savePage(page());
    replies.save_clip = { data: null, error: { message: 'Failed to fetch' } };
    await store.saveClip(page(), { kind: 'text', text: 'pulse', sourceTitle: 'Cards', sourcePath: '/learn' }).catch(() => undefined);
    const lost = fake.calls.filter((call) => call.fn === 'save_clip').at(-1)!.args as { id: string };
    replies.save_page = { data: null, error: { code: 'NB409', message: 'x' } };
    await reasonOf(store.savePage(page({ title: 'Changed' })));
    delete replies.save_page;
    delete replies.save_clip;
    await store.savePage(page({ id: copyId }));
    const sent = fake.calls.at(-1)!.args as { id: string; page_id: string };
    expect(sent.page_id).toBe(copyId);
    expect(sent.id).not.toBe(lost.id);
  });

  it('names a copy within the title limit', () => {
    expect(copyTitle(' ')).toBe('Untitled (copy)');
    expect(copyTitle('x'.repeat(120))).toBe(`${'x'.repeat(113)} (copy)`);
  });
});
