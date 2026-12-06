import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { markPanelsSeen } from './clock';
import { sizeOf } from './projects';
import { undersizedTargets } from './tap-target-rules';

/**
 * The Notes side panel (study pages, tablet and up, signed-in students only). The real study pages in the build are always
 * signed out (the build has no account settings), so the signed-out checks run on a real page and the signed-in checks run
 * the real script and the real shared client in a fixture page, with a stored session, as unit-pretest.spec.ts does.
 */
const CARDS = '/learn/study-skills/cards';
const PROJECT = 'https://abcdefghijklmnopqrst.supabase.co';
const FAKE_KEY = 'sb_publishable_example_not_a_real_key';
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

let files: Record<string, { text: string; type: string }> = {};
let css = '';

test.beforeAll(async () => {
  const html = readFileSync('dist/learn/study-skills/cards.html', 'utf8');
  css = [...html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map((match) => `<link rel="stylesheet" href="${match[1]}">`).join('');
  const result = await build({
    stdin: { contents: "import { startNotesDock } from './src/scripts/notesdock.ts'; void startNotesDock();", resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, write: false, format: 'esm', splitting: true, outdir: 'out', platform: 'browser', jsx: 'automatic', logLevel: 'silent',
    resolveExtensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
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

async function openFixture(page: Page, options: { signedIn: boolean }) {
  await markPanelsSeen(page);
  await page.route('**/__notes/*', (route) => {
    const file = files[route.request().url().split('/').pop()!];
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
}

const notesButton = (page: Page) => page.getByRole('button', { name: 'Notes', exact: true });
const panel = (page: Page) => page.locator('#notes-panel');

test('signed out (real study page): no Notes button, no panel, and the browser menu is left alone', async ({ page }) => {
  await markPanelsSeen(page);
  await page.goto(CARDS);
  await page.waitForLoadState('networkidle');
  await expect(notesButton(page)).toHaveCount(0);
  await expect(page.locator('#notes-panel')).toHaveCount(0);
  const prevented = await page.evaluate(() => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    document.querySelector('main')!.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await expect(page.locator('.notes-menu')).toHaveCount(0);
});

test('signed out (fixture): nothing is created and nothing is written to storage', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await openFixture(page, { signedIn: false });
  await page.waitForLoadState('networkidle');
  await expect(notesButton(page)).toHaveCount(0);
  const stores = await page.evaluate(async () => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), cookie: document.cookie, idb: (await indexedDB.databases?.())?.map((d) => d.name) ?? [] }));
  expect(stores.local.filter((key) => !key.startsWith('cueory-promo') && !key.startsWith('cueory-signup') && !key.startsWith('cueory-game'))).toEqual([]);
  expect(stores.session).toEqual([]);
  expect(stores.cookie).toBe('');
  expect(stores.idb).toEqual([]);
});

test('signed in: opens beside the page, closes, and the page reflows instead of sitting under it', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await openFixture(page, { signedIn: true });
  await expect(notesButton(page)).toBeVisible();
  await expect(panel(page)).toBeHidden();
  const before = (await page.locator('main').boundingBox())!;
  await notesButton(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator('.nb-prose')).toBeVisible();
  await expect(notesButton(page)).toHaveAttribute('aria-expanded', 'true');
  const box = (await panel(page).boundingBox())!;
  const main = (await page.locator('main').boundingBox())!;
  expect(main.x + main.width).toBeLessThanOrEqual(box.x + 1);
  expect(main.width).toBeLessThan(before.width);
  await page.getByRole('button', { name: 'Close notes' }).click();
  await expect(panel(page)).toBeHidden();
  await expect(notesButton(page)).toBeFocused();
  expect(Math.round((await page.locator('main').boundingBox())!.width)).toBe(Math.round(before.width));
});

test('signed in: the handle resizes with the keyboard between about 25% and 75%', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await openFixture(page, { signedIn: true });
  await notesButton(page).click();
  const handle = page.getByRole('separator', { name: 'Resize notes' });
  await expect(handle).toHaveAttribute('aria-valuemax', '75');
  const start = Number(await handle.getAttribute('aria-valuenow'));
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  expect(Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThan(start);
  await page.keyboard.press('End');
  await expect(handle).toHaveAttribute('aria-valuenow', '75');
  expect(Math.abs((await panel(page).boundingBox())!.width - page.viewportSize()!.width * 0.75)).toBeLessThan(2);
  await page.keyboard.press('Home');
  expect(Number(await handle.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(Number(await handle.getAttribute('aria-valuemin')) + 1);
});

test('signed in: dragging the handle changes the width', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'desktop' || info.project.use.hasTouch === true, 'needs a mouse');
  await openFixture(page, { signedIn: true });
  await notesButton(page).click();
  const handle = page.getByRole('separator', { name: 'Resize notes' });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, 300);
  await page.mouse.down();
  await page.mouse.move(page.viewportSize()!.width * 0.5, 300, { steps: 5 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute('aria-valuenow', '50');
});

test('signed in: no axe violations and every control is a full-size tap target', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await openFixture(page, { signedIn: true });
  await notesButton(page).click();
  await expect(panel(page).locator('.nb-prose')).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`)).toEqual([]);
  expect(await undersizedTargets(page, '#notes-panel button, #notes-panel a[href], #notes-panel [tabindex]:not([tabindex="-1"]), .notes-button')).toEqual([]);
});
