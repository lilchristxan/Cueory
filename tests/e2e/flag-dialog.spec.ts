import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Request } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

// task-flag/dialog-context: the flag dialog. The real FlagMount, the real shared client module and the real supabase-js, built with accounts on for a
// made-up project. The session is seeded in local storage, and the project's address is answered by page.route, so
// nothing leaves the browser. The fixture is intercepted by Playwright, never written into dist or shipped.
const PROJECT = 'https://abcdefghijklmnopqrst.supabase.co';
const KEY = 'sb_publishable_fixture_not_a_real_key';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const ITEM_ID = '22222222-2222-4222-8222-222222222222';
const VERSION_ID = '33333333-3333-4333-8333-333333333333';
const REPORT_ID = '11111111-1111-4111-8111-111111111111';
const PAGE_PATH = '/learn/study-skills/questions';

let fixtureCode: string;
let fixtureCss: string;
test.beforeAll(async () => {
  const html = readFileSync('dist/index.html', 'utf8');
  fixtureCss = html.match(/<link[^>]+href="([^"]+\.css)"/)?.[1] ?? '';
  if (!fixtureCss) throw new Error('The production stylesheet was not found. Run npm run build.');
  const result = await build({
    stdin: { contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import FlagMount from './src/islands/FlagMount.tsx';
      import { setFlagItem } from './src/islands/flagitem.ts';
      window.__setFlagItem = setFlagItem;
      const params = new URLSearchParams(location.search);
      const item = params.has('item') ? { itemId: '${ITEM_ID}', itemVersionId: '${VERSION_ID}' } : {};
      createRoot(document.getElementById('fixture')).render(<FlagMount page="${PAGE_PATH}" variant="icon" {...item} />);
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    resolveExtensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env': JSON.stringify({ PUBLIC_SUPABASE_URL: PROJECT, PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY }),
    },
  });
  fixtureCode = result.outputFiles[0]!.text;
});

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

type Reply = { status: number; body: unknown };
/** Opens the fixture, optionally signed in, and answers the made-up project's submit_flag with `reply` (by call number). */
async function fixture(page: Page, options: { signedIn: boolean; query?: string; reply?: (call: number) => Reply }) {
  const rpcCalls: Request[] = [];
  const otherCalls: string[] = [];
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const accessToken = `${base64url({ alg: 'HS256', typ: 'JWT' })}.${base64url({ sub: USER_ID, role: 'authenticated', exp })}.fixture`;
  if (options.signedIn) {
    await page.addInitScript(([token, user, expiresAt]) => {
      localStorage.setItem('cueory-auth', JSON.stringify({
        access_token: token, token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, refresh_token: 'fixture-refresh',
        user: { id: user, aud: 'authenticated', role: 'authenticated', email: 'student@example.test', app_metadata: {}, user_metadata: {} },
      }));
    }, [accessToken, USER_ID, exp] as const);
  }
  await page.route(`${PROJECT}/**`, async route => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'POST' && url.pathname === '/rest/v1/rpc/submit_flag_with_context') {
      rpcCalls.push(route.request());
      const reply = options.reply?.(rpcCalls.length) ?? { status: 200, body: REPORT_ID };
      await route.fulfill({ status: reply.status, contentType: 'application/json', body: JSON.stringify(reply.body) });
    } else {
      otherCalls.push(`${route.request().method()} ${url.pathname}`);
      await route.abort();
    }
  });
  await page.route('**/__flag-fixture.js', route => route.fulfill({ contentType: 'application/javascript', body: fixtureCode }));
  await page.route('**/__flag-fixture?*', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>flag component test</title><link rel="stylesheet" href="${fixtureCss}"></head>
    <body><main class="mx-auto max-w-110 p-6 pt-section font-body leading-relaxed"><h1>flag component test</h1>
    <div id="fixture" class="mt-section pt-section"></div></main><script src="/__flag-fixture.js"></script></body></html>` }));
  await page.goto(`/__flag-fixture?${options.query ?? 'x=1'}`);
  return { rpcCalls, otherCalls, accessToken };
}

const flagButton = (page: Page) => page.getByRole('button', { name: 'flag or comment', exact: true });
const dialog = (page: Page) => page.getByTestId('flag-dialog');
const axe = (page: Page) => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
const SHOTS = process.env.FLAG_SHOTS;

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('the flag dialog', () => {
  test('opens a modal dialog over a dimmed page, with the focus in the textbox, an X at the top right and a send icon at the bottom right', async ({ page }) => {
    await fixture(page, { signedIn: true });
    await flagButton(page).click();
    await expect(dialog(page)).toBeVisible();
    expect(await dialog(page).evaluate(el => el.matches(':modal'))).toBe(true);
    await expect(page.getByLabel('Your comment (optional)')).toBeFocused();

    // The page behind is dimmed: the backdrop has a visible, partly transparent colour that comes from the palette tokens.
    const backdrop = await dialog(page).evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor);
    expect(backdrop).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);

    const box = (await dialog(page).boundingBox())!;
    const close = page.getByRole('button', { name: 'Close', exact: true });
    const send = page.getByRole('button', { name: 'Send', exact: true });
    const closeBox = (await close.boundingBox())!, sendBox = (await send.boundingBox())!;
    expect(closeBox.width).toBeGreaterThanOrEqual(44); expect(closeBox.height).toBeGreaterThanOrEqual(44);
    expect(sendBox.width).toBeGreaterThanOrEqual(44); expect(sendBox.height).toBeGreaterThanOrEqual(44);
    // X: top right corner. Send: bottom right corner.
    expect(closeBox.x + closeBox.width).toBeGreaterThan(box.x + box.width - 24);
    expect(closeBox.y).toBeLessThan(box.y + 24);
    expect(sendBox.x + sendBox.width).toBeGreaterThan(box.x + box.width - 24);
    expect(sendBox.y + sendBox.height).toBeGreaterThan(box.y + box.height - 24);
    // The dialog is inside the screen and nothing scrolls sideways.
    const view = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(view.width);
    expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(view.height);
    expect(await noSidewaysScroll(page)).toBe(true);
    // Nothing to send yet: the icon is off until a reason is chosen.
    await expect(send).toBeDisabled();
    await page.getByRole('radio', { name: 'A typo' }).check();
    await expect(send).toBeEnabled();
  });

  test('the X closes without sending and the focus goes back to the flag button', async ({ page }) => {
    const { rpcCalls } = await fixture(page, { signedIn: true });
    await flagButton(page).click();
    await page.getByLabel('Your comment (optional)').fill('half written');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(flagButton(page)).toBeFocused();
    await expect(flagButton(page)).toHaveAttribute('aria-expanded', 'false');
    expect(rpcCalls).toHaveLength(0);
  });

  test('a tap on the dimmed area closes without sending, but a drag that starts inside the dialog does not', async ({ page }) => {
    const { rpcCalls } = await fixture(page, { signedIn: true });
    await flagButton(page).click();
    await expect(dialog(page)).toBeVisible();
    const box = (await dialog(page).boundingBox())!;
    const view = page.viewportSize()!;
    const outside = { x: box.x > 4 ? box.x / 2 : (box.x + box.width + view.width) / 2, y: view.height - 4 };
    // Press inside the textbox, release on the dimmed area (a text selection dragged out): stays open.
    const field = page.getByLabel('Your comment (optional)');
    const fieldBox = (await field.boundingBox())!;
    await page.mouse.move(fieldBox.x + 10, fieldBox.y + 10);
    await page.mouse.down();
    await page.mouse.move(outside.x, outside.y);
    await page.mouse.up();
    await expect(dialog(page)).toBeVisible();
    // A real tap outside closes it, and the focus goes back to the flag button.
    await page.mouse.click(outside.x, outside.y);
    await expect(dialog(page)).toHaveCount(0);
    await expect(flagButton(page)).toBeFocused();
    await expect(flagButton(page)).toHaveAttribute('aria-expanded', 'false');
    expect(rpcCalls).toHaveLength(0);
  });

  test('Escape closes without sending and the focus goes back to the flag button', async ({ page }) => {
    const { rpcCalls } = await fixture(page, { signedIn: true });
    await flagButton(page).click();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(flagButton(page)).toBeFocused();
    expect(rpcCalls).toHaveLength(0);
  });

  test('Tab and Shift+Tab stay inside the dialog', async ({ page }) => {
    await fixture(page, { signedIn: true });
    await flagButton(page).click();
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true);
    }
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press('Shift+Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true);
    }
  });

  test('"What we send" is collapsed, then lists exactly the fields with their actual values', async ({ page }) => {
    await fixture(page, { signedIn: true, query: 'item=1' });
    await flagButton(page).click();
    const list = page.getByTestId('flag-what-we-send');
    await expect(list).toBeHidden();
    await page.getByText('What we send', { exact: true }).click();
    await expect(list).toBeVisible();
    for (const label of ['Page address', 'App version', 'Time sent', 'Browser', 'Operating system', 'Device type', 'Window size', 'Screen size',
      'Pixel ratio', 'Theme', 'Reduced motion', 'Text size', 'Language', 'Online', 'Signed in']) {
      await expect(list.locator('dt', { hasText: new RegExp(`^${label}$`) })).toHaveCount(1);
    }
    const view = page.viewportSize()!;
    await expect(list.locator('dd', { hasText: `${view.width}x${view.height} px` }).first()).toBeVisible();
    // The listed address is the page without its query.
    await expect(page.getByTestId('flag-page-url')).toHaveText(new URL('/__flag-fixture', page.url()).href);
    await expect(list).toContainText('no location, page text or email');
    expect(await noSidewaysScroll(page)).toBe(true);
  });

  test('sending posts the exact page address and the device details, says thanks, then closes', async ({ page }) => {
    // A sign-in return in the address: the query and the fragment must never reach the report.
    const { rpcCalls } = await fixture(page, { signedIn: true, query: 'code=pkce-secret&item=1#access_token=top-secret&refresh_token=r' });
    await flagButton(page).click();
    await page.getByRole('radio', { name: 'Something confusing' }).check();
    await page.getByLabel('Your comment (optional)').fill('the second choice reads oddly');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByTestId('flag-visible-result')).toHaveText('Thanks, we got it.');
    await expect(page.getByTestId('flag-result')).toHaveText('Thanks, we got it.');
    await expect(dialog(page)).toHaveCount(0);
    await expect(flagButton(page)).toBeFocused();

    expect(rpcCalls).toHaveLength(1);
    const body = rpcCalls[0]!.postDataJSON();
    expect(body.page_url).toBe(new URL('/__flag-fixture', page.url()).href);
    expect(JSON.stringify(body)).not.toMatch(/pkce-secret|top-secret|access_token|refresh_token/);
    const view = page.viewportSize()!;
    expect(body.context).toMatchObject({
      viewport: `${view.width}x${view.height}`, online: true, signed_in: true, reduced_motion: false, root_font_px: 16,
      language: expect.any(String), browser: expect.any(String), os: expect.any(String), theme: expect.stringMatching(/^(light|evening) \((device|chosen)\)$/),
      device: expect.stringMatching(/^(phone|tablet|desktop)$/), sent_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/),
    });
    expect(Object.keys(body.context).sort()).toEqual(['app', 'browser', 'device', 'dpr', 'language', 'online', 'os', 'reduced_motion', 'root_font_px',
      'screen', 'sent_at', 'signed_in', 'theme', 'viewport']);
    expect(JSON.stringify(body.context)).not.toMatch(/student@example|44444444|@/);
  });

  test('a failed send keeps the text, shows an error and can be retried', async ({ page }) => {
    const { rpcCalls } = await fixture(page, {
      signedIn: true,
      reply: call => call === 1 ? { status: 500, body: { code: 'XX000', message: 'private detail' } } : { status: 200, body: REPORT_ID },
    });
    await flagButton(page).click();
    await page.getByRole('radio', { name: 'A typo' }).check();
    await page.getByLabel('Your comment (optional)').fill('keep this text');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText("It didn't send. Please try again.");
    await expect(page.getByLabel('Your comment (optional)')).toHaveValue('keep this text');
    await expect(page.locator('body')).not.toContainText('private detail');
    await expect(dialog(page)).toBeVisible();
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByTestId('flag-result')).toHaveText('Thanks, we got it.');
    expect(rpcCalls).toHaveLength(2);
  });

  test('"other" needs a comment before the send icon turns on', async ({ page }) => {
    await fixture(page, { signedIn: true });
    await flagButton(page).click();
    await page.getByRole('radio', { name: 'Something else' }).check();
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
    await page.getByLabel('Your comment (required)').fill('something');
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  });

  test('signed out: the dialog offers the email, names the page, has the X and no send icon', async ({ page }) => {
    const { rpcCalls } = await fixture(page, { signedIn: false });
    await flagButton(page).click();
    await expect(dialog(page)).toContainText('Email us at');
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toHaveCount(0);
    const href = (await dialog(page).getByRole('link', { name: 'hello@cueory.app' }).getAttribute('href'))!;
    expect(decodeURIComponent(href)).toContain(`page: ${new URL('/__flag-fixture', page.url()).href}`);
    await page.keyboard.press('Escape');
    await expect(flagButton(page)).toBeFocused();
    expect(rpcCalls).toEqual([]);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe passes with the dialog open and "What we send" expanded in ${scheme === 'light' ? 'Light' : 'Evening'}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await fixture(page, { signedIn: true, query: 'item=1' });
      await flagButton(page).click();
      await page.getByRole('radio', { name: 'A typo' }).check();
      expect((await axe(page)).violations.map(v => `${v.id}: ${v.help}`)).toEqual([]);
      await page.getByText('What we send', { exact: true }).click();
      expect((await axe(page)).violations.map(v => `${v.id}: ${v.help}`)).toEqual([]);
      expect(await noSidewaysScroll(page)).toBe(true);
      const backdrop = await dialog(page).evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor);
      expect(backdrop).toMatch(/^rgba\(\d+, \d+, \d+, 0\.\d+\)$/);
      if (SHOTS && page.viewportSize()!.width === 390) await page.screenshot({ path: `${SHOTS}/dialog-${scheme === 'light' ? 'light' : 'evening'}-what-we-send.png` });
    });

    test(`the open dialog fits the screen in ${scheme === 'light' ? 'Light' : 'Evening'} at 200% text`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await fixture(page, { signedIn: true, query: 'item=1' });
      await page.evaluate(() => { document.documentElement.style.fontSize = '32px'; });
      await flagButton(page).click();
      const box = (await dialog(page).boundingBox())!;
      const view = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(view.width);
      expect(box.y + box.height).toBeLessThanOrEqual(view.height);
      expect(await noSidewaysScroll(page)).toBe(true);
      // The send icon stays reachable inside the dialog even when the content scrolls.
      await page.getByRole('radio', { name: 'A typo' }).check();
      await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeInViewport();
    });

    test(`screenshot: the open dialog in ${scheme === 'light' ? 'Light' : 'Evening'}`, async ({ page }) => {
      test.skip(!SHOTS || page.viewportSize()!.width !== 390, 'set FLAG_SHOTS to save phone screenshots');
      await page.emulateMedia({ colorScheme: scheme });
      await fixture(page, { signedIn: true, query: 'item=1' });
      await flagButton(page).click();
      await page.getByRole('radio', { name: 'Something confusing' }).check();
      await page.getByLabel('Your comment (optional)').fill('The second choice reads oddly on my phone.');
      await page.screenshot({ path: `${SHOTS}/dialog-${scheme === 'light' ? 'light' : 'evening'}.png` });
    });
  }
});
