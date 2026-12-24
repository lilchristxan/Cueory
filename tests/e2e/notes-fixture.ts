import { test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { markPanelsSeen } from './clock';

/**
 * A fixture page that runs the real notes script (src/scripts/notesdock.ts) with the real shared client, a stored session and a
 * little study content. The real study pages in the build are always signed out (the build has no account settings).
 */
const PROJECT = 'https://abcdefghijklmnopqrst.supabase.co';
const FAKE_KEY = 'sb_publishable_example_not_a_real_key';
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

let files: Record<string, { text: string; type: string }> = {};
let css = '';

export function useNotesFixture() {
  test.beforeAll(async () => {
  const html = readFileSync('dist/learn/study-skills/cards.html', 'utf8');
  css = [...html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map((match) => `<link rel="stylesheet" href="${match[1]}">`).join('');
  const result = await build({
    stdin: { contents: "import { startNotesDock } from './src/scripts/notesdock.ts'; void startNotesDock();", resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, write: false, format: 'esm', splitting: true, outdir: 'out', platform: 'browser', jsx: 'automatic', logLevel: 'silent',
    resolveExtensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
    // The practice quiz's template, which Vite reads with "?raw".
    loader: { '.csv': 'text' },
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env.PUBLIC_SUPABASE_URL': JSON.stringify(PROJECT),
      'import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(FAKE_KEY),
    },
  });
  files = {};
  for (const file of result.outputFiles) {
    const name = file.path.split('/').pop()!;
    files[name] = { text: file.text, type: name.endsWith('.css') ? 'text/css' : 'application/javascript' };
  }
  });
}

/** The database calls the notebook made (save_page, save_clip), with what it sent. */
export interface NotebookCall { fn: string; args: Record<string, unknown> }

/**
 * Opens the fixture page. Signed in, the notebook reads its pages from a made-up database (`notebook`, empty by default)
 * and every save is recorded in the returned list instead of going anywhere.
 */
export async function openFixture(
  page: Page,
  options: {
    signedIn: boolean;
    notebook?: { notebooks?: unknown[]; pages?: unknown[] };
    /** Holds the account notebook's download (accountnotebook.ts) until this settles. */
    holdStore?: Promise<void>;
    /** The pages read still holds the rows deleted a moment before, as a read that raced the delete would. */
    staleDeletes?: boolean;
    /** How many reads of the pages fail (a server error) before they work. */
    failReads?: number;
    /** Holds the reads of the pages until this settles. */
    holdReads?: Promise<void>;
    /** Another tab saved this title and text into a kept page after this one read it: the next save from here is refused. */
    changedElsewhere?: { id: string; title: string; doc: unknown };
    /** How many deletes fail (a server error) before they work. */
    failDeletes?: number;
  },
): Promise<NotebookCall[]> {
  const calls: NotebookCall[] = [];
  await markPanelsSeen(page);
  await page.route(`${PROJECT}/rest/v1/**`, async (route) => {
    const url = new URL(route.request().url());
    const name = url.pathname.split('/').pop()!;
    if (route.request().method() === 'DELETE') {
      const ids = (/^in\.\((.*)\)$/.exec(url.searchParams.get('id') ?? '')?.[1] ?? '').split(',').map((id) => id.replace(/"/g, '')).filter(Boolean);
      calls.push({ fn: `delete:${name}`, args: { ids } });
      if ((options.failDeletes ?? 0) >= calls.filter((call) => call.fn === `delete:${name}`).length) {
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"unavailable"}' });
      }
      return route.fulfill({ status: 204, body: '' });
    }
    if (name === 'pages') {
      calls.push({ fn: 'read:pages', args: {} });
      if (options.holdReads) await options.holdReads;
      if ((options.failReads ?? 0) > calls.filter((call) => call.fn === 'read:pages').length - 1) {
        return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"unavailable"}' });
      }
    }
    if (url.pathname.includes('/rpc/')) {
      const args = route.request().postDataJSON() as Record<string, unknown>;
      calls.push({ fn: name, args });
      if (name === 'save_page') {
        const base = (args.base_revision as number | null) ?? 0;
        if (options.changedElsewhere?.id === args.id && base < 2) {
          return route.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"NB409","message":"this page was changed somewhere else"}' });
        }
        return route.fulfill({ contentType: 'application/json', body: String(base + 1) });
      }
      return route.fulfill({ contentType: 'application/json', body: name === 'save_clip' ? JSON.stringify(uuid(77)) : 'null' });
    }
    let rows = (name === 'notebooks' ? options.notebook?.notebooks : name === 'pages' ? options.notebook?.pages : undefined) ?? [];
    if (options.staleDeletes) {
      const notebookId = uuid(70);
      const gone = calls.filter((call) => call.fn === 'delete:pages').flatMap((call) => call.args.ids as string[]);
      if (name === 'notebooks') rows = [...rows, { id: notebookId, kind: 'course', course_id: 'fundamentals' }];
      if (name === 'pages') {
        rows = [...rows, ...gone.map((id) => ({
          id, notebook_id: notebookId, parent_id: null, title: 'Deleted for good', trashed_at: '2026-12-01T00:00:00Z',
          doc: { type: 'doc' }, created_at: '2026-12-01T00:00:00Z',
        }))];
      }
    }
    if (name === 'pages') rows = rows.map((row) => ({ revision: 1, ...(row as object) }));
    const wanted = url.searchParams.get('id');
    if (wanted?.startsWith('in.')) {
      const other = options.changedElsewhere;
      rows = (rows as Array<{ id: string }>).filter((row) => wanted.includes(row.id)).map((row) => (row.id === other?.id ? { ...row, ...other, revision: 2 } : row));
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(rows) });
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(wanted ? [] : rows) });
  });
  await page.route('**/__notes/*', async (route) => {
    const name = route.request().url().split('/').pop()!;
    if (options.holdStore && name.startsWith('accountnotebook')) await options.holdStore;
    const file = files[name];
    return file ? route.fulfill({ contentType: file.type, body: file.text }) : route.fulfill({ status: 404, body: '' });
  });
  const sheets = Object.keys(files).filter((name) => name.endsWith('.css')).map((name) => `<link rel="stylesheet" href="/__notes/${name}">`).join('');
  const entry = Object.keys(files).find((name) => name.endsWith('.js') && /^stdin/.test(name)) ?? Object.keys(files).find((name) => name.endsWith('.js') && !name.startsWith('chunk'))!;
  await page.route('**/__notes-fixture', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>notes fixture · cueory</title>${css}${sheets}</head>
    <body><header data-study-bar class="flex items-center justify-between px-gutter"><span>cards</span><div><a href="/learn" aria-label="close">x</a></div></header>
    <main id="main"><h1>Lesson one</h1><p id="para">Heart rate is measured in beats per minute.</p><p><img id="pic" src="/brand/v1/emblem-light-96.png" alt="Emblem" width="96" height="96"></p></main>
    <aside id="notes-panel" class="notes-panel" aria-label="Notes" tabindex="-1" hidden data-sign-in="/signin"></aside>
    <script type="module" src="/__notes/${entry}"></script></body></html>` }));
  if (options.signedIn) {
    const session = {
      access_token: 'fixture-access-token-not-real', refresh_token: 'fixture-refresh-token-not-real', token_type: 'bearer',
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uuid(42), aud: 'authenticated', role: 'authenticated', email: 'student@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-11-01T00:00:00Z' },
    };
    await page.addInitScript((value) => localStorage.setItem('cueory-auth', value), JSON.stringify(session));
  }
  await page.goto('/__notes-fixture');
  return calls;
}

