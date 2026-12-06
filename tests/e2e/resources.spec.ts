import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { site } from '../../src/config/site';

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
      localStorage.removeItem('cueory-theme');
    } catch {
      // The page must also work when storage is unavailable.
    }
  });
});

test('is a coming-soon page, hidden from search and the sitemap', async ({ page, request }) => {
  const response = await page.goto('/resources');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle('resources · cueory');
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', /\bnoindex\b/);
  await expect(page.locator('main[data-pagefind-body]')).toHaveCount(0);
  await expect(page.locator('header a[href="/resources"]:not(dialog *), footer a[href="/resources"]')).toHaveCount(0);

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).not.toContain('/resources');

  await expect(page.getByRole('heading', { level: 1, name: 'resources.' })).toBeVisible();
  await expect(page.getByTestId('resources-soon')).toHaveText('resources are coming soon.');
  await expect(page.locator('[data-placeholder]')).toHaveCount(0);
});

test('asks visitors to support development, linking to the configured Ko-fi page', async ({ page }) => {
  await page.goto('/resources');
  const line = page.locator('main').getByTestId('support-line');
  await expect(line).toContainText("we're still building. please support (opens in a new tab) our development.");
  const link = line.getByRole('link', { name: /^support/ });
  await expect(link).toHaveAttribute('href', site.tipPageUrl);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /\bnoopener\b/);
});

test('the home explore tile named resources opens it', async ({ page }) => {
  await page.goto('/');
  const tile = page.getByTestId('explore-resources');
  await expect(tile).toHaveAttribute('href', '/resources');
  await expect(tile).toContainText('resources');
});

for (const theme of ['light', 'dark'] as const) {
  test('has no axe violations, small targets or sideways overflow in ' + theme + ' mode', async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    const response = await page.goto('/resources');
    expect(response?.status()).toBe(200);
    expect([390, 820, 1440]).toContain(page.viewportSize()?.width);
    await page.evaluate(() => document.fonts.ready.then(() => true));

    for (const control of await page.locator('main a').all()) {
      const box = await control.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    const accessibility = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(accessibility.violations.map((violation) => violation.id + ': ' + violation.help)).toEqual([]);
  });
}
