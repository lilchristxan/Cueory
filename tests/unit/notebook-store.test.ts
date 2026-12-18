import { describe, expect, it } from 'vitest';
import {
  createNotebookStore, NotebookSaveError, pagesFromRows, saveClipArgs, savePageArgs, type NotebookClient,
} from '../../src/islands/notebook/notebookstore';
import { LAB_COURSE_ID, mergeStored, newId, withoutDeleted, type NotebookPage } from '../../src/islands/notebook/pages';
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
      return options.rpc ? options.rpc(fn, args) : { data: null, error: null };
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
          gt: (_column: string, value: string) => { after = value; return query; },
          range: async (from: number, to: number) => {
            const rows = ((options.tables ?? {})[table] ?? []) as Array<{ id: string }>;
            const sorted = [...rows].sort((a, b) => (a.id < b.id ? -1 : 1)).filter((row) => after === null || row.id > after);
            return { data: sorted.slice(from, to + 1), error: null };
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
