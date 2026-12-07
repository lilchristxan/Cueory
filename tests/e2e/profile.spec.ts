import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`)).toEqual([]);
}

test.describe('/profile signed-out redirect', () => {
  test('redirects signed-out visitors to /signin?next=%2Fprofile', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/signin\?next=%2Fprofile$/);
    expect(errors).toEqual([]);
  });
});

let fixtureCode: string;
let fixtureCssLinks: string[] = [];

test.beforeAll(async () => {
  const html = readFileSync('dist/profile.html', 'utf8');
  fixtureCssLinks = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+\.css)"/g)].map((m) => m[1]!);
  if (fixtureCssLinks.length === 0) {
    fixtureCssLinks = [...html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map((m) => m[1]!);
  }
  if (fixtureCssLinks.length === 0) throw new Error('Production stylesheets not found in dist/profile.html. Run npm run build.');

  const result = await build({
    stdin: {
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import ProfilePage from './src/islands/ProfilePage.tsx';
        const params = new URLSearchParams(location.search);
        const signedIn = params.get('signedIn') !== '0';
        let savedDate = params.get('examDate') || null;
        let savedCourse = params.get('course') || 'fundamentals';
        window.profileRedirects = [];
        const adapters = {
          session: async () => signedIn ? { signedIn: true, userId: '00000001-0000-4000-8000-000000000000', email: 'christian@example.com' } : { signedIn: false },
          readDisplayName: async () => params.get('name') ?? 'christian',
          examPlansDb: () => ({
            accountId: '00000001-0000-4000-8000-000000000000',
            accountCheck: async () => ({ status: 'signed-in', userId: '00000001-0000-4000-8000-000000000000' }),
            list: async () => ({ data: savedDate ? [{ course: savedCourse, exam_date: savedDate }] : [], error: null }),
            update: async (course, date) => { savedCourse = course; savedDate = date; return { data: [{ course }], error: null }; },
            insert: async (row) => { savedCourse = row.course; savedDate = row.exam_date; return { error: null }; },
            remove: async () => { savedDate = null; return { error: null }; },
          }),
          redirect: (url) => { window.profileRedirects.push(url); },
        };
        const decks = [{ id: 'deck-a', title: 'Deck A', cardIds: ['c1', 'c2', 'c3'] }];
        createRoot(document.getElementById('root')).render(React.createElement(ProfilePage, { decks, adapters }));
      `,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    format: 'esm',
    define: { 'import.meta.env': '{}' },
  });
  fixtureCode = result.outputFiles[0]!.text;
});

async function mountFixture(page: Page, query = '') {
  await page.route(/\/profile-fixture(\?.*)?$/, (route) => {
    const links = fixtureCssLinks.map((href) => `<link rel="stylesheet" href="${href}">`).join('');
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>profile · cueory</title>${links}</head><body><main id="main"><div id="root"></div></main><script type="module" src="/profile-fixture.js"></script></body></html>`,
    });
  });
  await page.route('**/profile-fixture.js', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: fixtureCode }),
  );
  await page.goto(`/profile-fixture${query}`);
}

test.describe('/profile signed-in view', () => {
  test('renders empty states, disabled camera buttons, and no nursing school placeholder', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await mountFixture(page);

    await expect(page.getByTestId('profile-display-name')).toHaveText('christian');
    await expect(page.getByTestId('profile-avatar-initial')).toHaveText('c');
    await expect(page.locator('body')).not.toContainText('nursing school');

    const coverCam = page.getByTestId('profile-cover-camera');
    const avatarCam = page.getByTestId('profile-avatar-camera');
    await expect(coverCam).toBeDisabled();
    await expect(avatarCam).toBeDisabled();
    await expect(coverCam).toHaveAttribute('aria-label', /available soon/);
    await expect(avatarCam).toHaveAttribute('aria-label', /available soon/);

    const coverBox = await coverCam.boundingBox();
    const avatarBox = await avatarCam.boundingBox();
    expect(coverBox!.width).toBeGreaterThanOrEqual(44);
    expect(coverBox!.height).toBeGreaterThanOrEqual(44);
    expect(avatarBox!.width).toBeGreaterThanOrEqual(44);
    expect(avatarBox!.height).toBeGreaterThanOrEqual(44);

    await expect(page.getByTestId('profile-study-days-count')).toHaveText('0 of the last 30 days');
    await expect(page.locator('[data-testid="profile-study-days-grid"] .profile-day-cell')).toHaveCount(30);
    await expect(page.locator('[data-testid="profile-study-days-grid"] [data-today="true"]')).toHaveCount(1);

    await expect(page.getByTestId('profile-countdown-status')).toHaveText('no date yet');
    await expect(page.getByTestId('profile-countdown-days')).toHaveText('–');
    await expect(page.getByTestId('profile-countdown-hours')).toHaveText('–');
    await expect(page.getByTestId('profile-countdown-minutes')).toHaveText('–');

    await expect(page.getByTestId('profile-mastery-course')).toHaveText('Fundamentals');
    await expect(page.getByTestId('profile-mastery-percent')).toContainText('0%');

    await expect(page.getByTestId('profile-stat-day-streak')).toHaveText('0');
    await expect(page.getByTestId('profile-stat-cards-known')).toHaveText('0');
    await expect(page.getByTestId('profile-stat-best-streak')).toHaveText('0');
    await expect(page.getByTestId('profile-stat-games-played')).toHaveText('0');

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await axe(page);
    expect(errors).toEqual([]);
  });

  test('opens the exam-date control from add a date and updates countdown + device stats', async ({ page }) => {
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    await page.addInitScript(() => {
      localStorage.setItem('cueory-progress', JSON.stringify({
        version: 1,
        onboarding: { course: 'med-surg-1', examDate: null, done: true },
        decks: { 'deck-a': { know: ['c1', 'c2'], learning: [], starred: [] } },
      }));
    });
    await mountFixture(page);

    await expect(page.getByTestId('profile-mastery-course')).toHaveText('Med-Surg I');
    await expect(page.getByTestId('profile-stat-cards-known')).toHaveText('2');

    await page.getByTestId('profile-add-date').click();
    await page.getByLabel('exam date').fill(future);
    await page.getByRole('button', { name: 'save date' }).click();

    await expect(page.getByTestId('profile-countdown-status')).not.toHaveText('no date yet');
    await expect(page.getByTestId('profile-countdown-days')).not.toHaveText('–');
    await axe(page);
  });

  test('matches desktop (400px banner) and phone (240px banner) layout proportions with no overflow', async ({ page }) => {
    await mountFixture(page);
    await expect(page.getByTestId('profile-display-name')).toBeVisible();
    const width = page.viewportSize()?.width ?? 1440;
    const bannerHeight = await page.locator('.profile-banner').evaluate((el) => el.getBoundingClientRect().height);
    if (width >= 640) {
      expect(bannerHeight).toBeCloseTo(400, 0);
    } else {
      expect(bannerHeight).toBeCloseTo(240, 0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
