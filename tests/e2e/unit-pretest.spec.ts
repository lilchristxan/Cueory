import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync, mkdirSync } from 'node:fs';
import { markGameRulesSeen } from './clock';

test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

/**
 * Unit pre-test (/learn/pretest/<unit>). The built site has accounts off, so the page itself is checked for its closed
 * state. The signed-in flow runs the real island, the real shared client and the real supabase-js package in a fixture
 * page that Playwright serves (never written into dist). The project address is fake, the key is a labeled fake
 * publishable key, the session is a fake one, and every request to the project is answered by the routes below.
 * Questions are invented, labeled samples: no question-bank data, keys or rationales.
 */
const PROJECT = 'https://abcdefghijklmnopqrst.supabase.co';
const FAKE_KEY = 'sb_publishable_example_not_a_real_key';
const FAKE_TOKEN = 'fixture-access-token-not-real';
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
// M01's first three lessons (ids only; the titles below are invented). Lesson 3 has a single question: not enough evidence.
const lessons = [
  { id: 'm01-l01', title: 'sample lesson one (fixture)', slug: 'm01-l01', href: '/learn/medsurg/m01' },
  { id: 'm01-l02', title: 'sample lesson two (fixture)', slug: 'm01-l02', href: '/learn/medsurg/m01' },
  { id: 'm01-l03', title: 'sample lesson three (fixture)', slug: 'm01-l03', href: '/learn/questions?concept=m01-l03' },
];
const QUESTION_COUNTS: Record<string, number> = { 'm01-l01': 2, 'm01-l02': 3, 'm01-l03': 1 };

interface Seen { method: string; path: string; query: URLSearchParams; body: unknown }

function sampleRows(counts: Record<string, number>) {
  const concepts: Record<string, unknown>[] = [];
  const items: Record<string, unknown>[] = [];
  const versions: Record<string, unknown>[] = [];
  const choices: Record<string, unknown>[] = [];
  let n = 0;
  Object.entries(counts).forEach(([slug, count], index) => {
    const cid = uuid(1 + index);
    concepts.push({ id: cid, slug, title: `sample ${slug}`, published: true });
    for (let i = 0; i < count; i++) {
      n++;
      items.push({ id: uuid(100 + n), concept_id: cid, type: 'single' });
      versions.push({ id: uuid(500 + n), item_id: uuid(100 + n), version: 1, stem: `sample question ${n} (fixture)`, status: 'published' });
      for (const letter of ['a', 'b']) choices.push({ item_version_id: uuid(500 + n), choice_id: letter, text: `sample ${letter === 'a' ? 'first' : 'second'} choice ${n}` });
    }
  });
  return { concepts, items, item_versions: versions, item_choices: choices };
}

/** Answers the fake project's REST and RPC calls. In every sample question, choice "a" is right. */
async function mockProject(page: Page, counts = QUESTION_COUNTS) {
  const seen: Seen[] = [];
  const rows = sampleRows(counts) as Record<string, Record<string, unknown>[]>;
  await page.route(`${PROJECT}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const body = request.postData() ? JSON.parse(request.postData()!) : undefined;
    seen.push({ method: request.method(), path: url.pathname, query: url.searchParams, body });
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname === '/rest/v1/rpc/check_answer' && request.method() === 'POST') {
      const picked = (body as { picked: string[] }).picked;
      return route.fulfill({ status: 200, headers, body: JSON.stringify({
        correct: picked.length === 1 && picked[0] === 'a', key: ['a'],
        rationales: { a: 'sample rationale for the first choice.', b: 'sample rationale for the second choice.' },
        version_id: (body as { version_id: string }).version_id,
      }) });
    }
    const table = /^\/rest\/v1\/(\w+)$/.exec(url.pathname)?.[1];
    if (request.method() === 'GET' && table && table in rows) {
      const columns = (url.searchParams.get('select') ?? '').split(',');
      const filters = [...url.searchParams].filter(([name]) => !['select', 'order', 'offset', 'limit'].includes(name));
      const match = (row: Record<string, unknown>) => filters.every(([column, filter]) => {
        const value = String(row[column]);
        if (filter.startsWith('eq.')) return value === filter.slice(3);
        if (filter.startsWith('in.(') && filter.endsWith(')')) return filter.slice(4, -1).split(',').includes(value);
        return false;
      });
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 1000);
      const data = rows[table]!.filter(match).slice(offset, offset + limit)
        .map(row => Object.fromEntries(columns.map(column => [column, row[column]])));
      return route.fulfill({ status: 200, headers, body: JSON.stringify(data) });
    }
    return route.fulfill({ status: 404, headers, body: JSON.stringify({ message: 'not mocked' }) });
  });
  return seen;
}

let fixtureCode: string;
let fixtureCss: string;
test.beforeAll(async () => {
  const html = readFileSync('dist/learn/pretest/m01.html', 'utf8');
  fixtureCss = [...html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map((match) => match[1]!).join('"><link rel="stylesheet" href="');
  if (!fixtureCss) throw new Error('The production stylesheet was not found. Run npm run build.');
  const result = await build({
    stdin: { contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import UnitPretest from './src/islands/UnitPretest.tsx';
      const lessons = ${JSON.stringify(lessons)};
      createRoot(document.getElementById('fixture')).render(<UnitPretest unitTitle="sample unit (fixture)" unitHref="/learn/medsurg/m01" lessons={lessons} />);
    `, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic', logLevel: 'silent',
    resolveExtensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env.PUBLIC_SUPABASE_URL': JSON.stringify(PROJECT),
      'import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(FAKE_KEY),
    },
  });
  fixtureCode = result.outputFiles[0]!.text;
});

async function openFixture(page: Page, options: { signedIn: boolean }) {
  await page.route('**/__pretest-fixture.js', route => route.fulfill({ contentType: 'application/javascript', body: fixtureCode }));
  await page.route('**/__pretest-fixture', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>pre-test component test</title><link rel="stylesheet" href="${fixtureCss}"></head>
    <body><main class="mx-auto max-w-prose p-6 font-body leading-relaxed"><h1>pre-test component test</h1>
    <div id="fixture"></div></main><script src="/__pretest-fixture.js"></script></body></html>` }));
  if (options.signedIn) {
    const session = {
      access_token: FAKE_TOKEN, refresh_token: 'fixture-refresh-token-not-real', token_type: 'bearer',
      expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: uuid(42), aud: 'authenticated', role: 'authenticated', email: 'student@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-11-01T00:00:00Z' },
    };
    await page.addInitScript(value => localStorage.setItem('cueory-auth', value), JSON.stringify(session));
  }
  await page.goto('/__pretest-fixture');
}

const axe = async (page: Page) => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations.map(result => `${result.id}: ${result.help}`)).toEqual([]);
};
const noSidewaysScroll = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
};
const shots = process.env.PRETEST_SHOTS;
const shot = async (page: Page, name: string, project: string) => {
  if (shots && project === 'phone') { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/${name}.png` }); }
};

test.describe('unit pre-test as built (accounts off)', () => {
  test('the unit page has one pre-test button that opens a plain study screen', async ({ page }, info) => {
    await page.goto('/learn/medsurg/m01');
    const button = page.getByRole('link', { name: 'Take the pre-test' });
    await expect(button).toBeVisible();
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await shot(page, '1-unit-page-button', info.project.name);
    await noSidewaysScroll(page);
    await button.click();
    await expect(page).toHaveURL(/\/learn\/pretest\/m01$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Pre-test', exact: true })).toBeVisible();
    await expect(page.getByTestId('pretest-closed')).toContainText('Real questions open soon.');
    await expect(page.getByRole('navigation', { name: /main/i })).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    await page.getByRole('link', { name: 'Back to the unit' }).first().click();
    await expect(page).toHaveURL(/\/learn\/medsurg\/m01$/);
    await axe(page);
  });
  test('the pre-test page is accessible and does not scroll sideways', async ({ page }) => {
    await page.goto('/learn/pretest/m01');
    await expect(page.getByTestId('pretest-closed')).toBeVisible();
    await axe(page);
    await noSidewaysScroll(page);
  });
});

test.describe('unit pre-test with a fake project', () => {
  for (const [theme, colorScheme] of [['light', 'light'], ['evening', 'dark']] as const) {
    test(`pre-test board keeps its question layout in ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.addInitScript(() => {
        Math.random = () => 0.42;
        Object.defineProperty(window, 'speechSynthesis', {
          value: new class extends EventTarget {
            getVoices() { return [{ name: 'Sample English', lang: 'en-US', localService: true, default: true }]; }
            speak() {}
            cancel() {}
          }(),
        });
      });
      await mockProject(page);
      await openFixture(page, { signedIn: true });
      await expect(page.getByText('Question 1 of 4')).toBeVisible();
      await expect(page.getByTestId('question-surface')).toHaveScreenshot(`unit-pretest-question-${theme}.png`);
    });
  }

  test('signed in: draws 2 per lesson, checks only through check_answer, shows two lists and saves the result', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const seen = await mockProject(page);
    await openFixture(page, { signedIn: true });

    // Lesson 1 (2 questions) and lesson 2 (3 questions, 2 drawn); lesson 3 has one question, so it is not asked.
    await expect(page.getByTestId('pretest-intro')).toContainText('4 questions from 2 lessons');
    await expect(page.getByText('Question 1 of 4')).toBeVisible();
    await expect(page.getByTestId('board-root')).toHaveAttribute('data-surface', 'unit-pretest');
    await shot(page, '2-question', info.project.name);
    await axe(page);
    await noSidewaysScroll(page);

    const reads = seen.filter(request => request.method === 'GET');
    expect(new Set(reads.map(request => request.path))).toEqual(new Set(['/rest/v1/concepts', '/rest/v1/items', '/rest/v1/item_versions', '/rest/v1/item_choices']));
    expect(reads.filter(request => request.path === '/rest/v1/concepts').map(request => request.query.get('slug'))).toEqual(
      expect.arrayContaining(['eq.m01-l01', 'eq.m01-l02', 'eq.m01-l03']));
    expect(seen.some(request => /item_answers|rationale|is_correct/.test(request.path + request.query.toString()))).toBe(false);

    // Question 1: tap the right choice. Question 2: keyboard (digit shortcut, then Enter on check). Question 3: right. Question 4: wrong.
    const check = page.getByRole('button', { name: 'Check', exact: true });
    const next = page.getByRole('button', { name: 'Next question' });
    await page.getByLabel(/first choice/).check();
    await check.click();
    await expect(page.getByText('Right.', { exact: true }).first()).toBeVisible();
    await next.click();
    await page.keyboard.press('1');
    await expect(page.getByLabel(/first choice/)).toBeChecked();
    await check.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Right.', { exact: true }).first()).toBeVisible();
    await next.click();
    await page.getByLabel(/first choice/).check();
    await check.click();
    await next.click();
    await page.getByLabel(/second choice/).check();
    await check.click();
    // Wrong is said in words too, never by colour alone.
    await expect(page.getByText('Not quite.', { exact: true }).first()).toBeVisible();
    await next.click();

    const checks = seen.filter(request => request.path === '/rest/v1/rpc/check_answer');
    expect(checks).toHaveLength(4);
    for (const request of checks) expect(Object.keys(request.body as object).sort()).toEqual(['item_id', 'picked', 'version_id']);

    const results = page.getByTestId('pretest-results');
    await expect(results).toBeVisible();
    await expect(results.getByRole('heading', { name: 'Your pre-test result' })).toBeFocused();
    await expect(page.getByTestId('pretest-skip')).toContainText('sample lesson one (fixture)');
    await expect(page.getByTestId('pretest-skip')).toContainText('2 of 2 right');
    await expect(page.getByTestId('pretest-start')).toContainText('sample lesson two (fixture)');
    await expect(page.getByTestId('pretest-start')).toContainText('1 of 2 right');
    await expect(page.getByTestId('pretest-start')).toContainText('sample lesson three (fixture)');
    await expect(page.getByTestId('pretest-start')).toContainText('Not tested');
    await expect(page.getByTestId('pretest-saved')).toContainText('Saved on this device');
    await shot(page, '3-results', info.project.name);
    await axe(page);
    await noSidewaysScroll(page);

    // Only counts are saved, on this device.
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cueory-adaptive')!));
    expect(saved.pretests).toEqual([
      expect.objectContaining({ lesson: 'm01-l01', asked: 2, right: 2 }),
      expect.objectContaining({ lesson: 'm01-l02', asked: 2, right: 1 }),
    ]);
    expect(JSON.stringify(saved)).not.toMatch(/sample question|00000000-0000/);

    // The unit page then marks what can be skipped (still a link) and where to start.
    await page.goto('/learn/medsurg/m01');
    const first = page.locator('[data-lesson-id="m01-l01"]');
    await expect(first.getByText('Skip: mastered in the pre-test')).toBeVisible();
    // Skipping changes nothing about the lesson itself: an open lesson keeps its link.
    expect(await first.locator('a[href]').count()).toBe(await first.locator('a[href]:visible').count());
    await expect(page.locator('[data-lesson-id="m01-l02"]').getByText('Start here', { exact: true })).toBeVisible();
    await expect(page.locator('[data-lesson-id="m01-l03"] [data-pretest-badge]')).toBeHidden();
    await expect(page.getByRole('link', { name: 'Retake the pre-test' })).toBeVisible();
    await expect(page.locator('[data-pretest-summary]')).toContainText('1 lesson you can skip');
    await shot(page, '4-unit-page-after', info.project.name);
    await axe(page);
    await noSidewaysScroll(page);
    expect(errors).toEqual([]);
  });

  test('retake draws a fresh set and replaces the saved result', async ({ page }) => {
    await mockProject(page);
    await openFixture(page, { signedIn: true });
    const check = page.getByRole('button', { name: 'Check', exact: true });
    const next = page.getByRole('button', { name: 'Next question' });
    for (let i = 0; i < 4; i++) {
      await page.getByLabel(/second choice/).check();
      await check.click();
      await next.click();
    }
    await expect(page.getByTestId('pretest-skip-none')).toBeVisible();
    await expect(page.getByTestId('pretest-start')).toContainText('0 of 2 right');
    await page.getByRole('button', { name: 'Retake' }).click();
    await expect(page.getByText('Question 1 of 4')).toBeVisible();
    for (let i = 0; i < 4; i++) {
      await page.getByLabel(/first choice/).check();
      await check.click();
      await next.click();
    }
    await expect(page.getByTestId('pretest-start-none')).toHaveCount(0);
    await expect(page.getByTestId('pretest-skip')).toContainText('sample lesson two (fixture)');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cueory-adaptive')!));
    expect(saved.pretests.map((row: { lesson: string; right: number }) => [row.lesson, row.right])).toEqual([['m01-l01', 2], ['m01-l02', 2]]);
  });

  test('signed out: asks to sign in and reads no questions', async ({ page }) => {
    const seen = await mockProject(page);
    await openFixture(page, { signedIn: false });
    const status = page.getByTestId('pretest-signed-out');
    await expect(status).toBeVisible();
    await expect(status.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', /^\/signin\?next=/);
    expect(seen.filter(request => request.path.startsWith('/rest/v1/') && request.path !== '/rest/v1/rpc/log_study_events')).toEqual([]);
    await axe(page);
  });

  test('no questions: a friendly message and a way back', async ({ page }) => {
    await mockProject(page, { 'm01-l01': 1 });
    await openFixture(page, { signedIn: true });
    const empty = page.getByTestId('pretest-empty');
    await expect(empty).toContainText('There are not enough published questions');
    await expect(empty.getByRole('link', { name: 'Back to the unit' })).toHaveAttribute('href', '/learn/medsurg/m01');
    await axe(page);
  });
});
