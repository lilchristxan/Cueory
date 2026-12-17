import { expect, test } from '@playwright/test';

// A campaign link shows the home page itself, so the page-visit statistics count it, and never jumps away.
test('a campaign link shows the home page and stays on its own address', async ({ page }) => {
  await page.goto('/');
  const homeHeading = await page.getByRole('heading', { level: 1 }).first().innerText();
  await page.goto('/from/tiktok');
  await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(homeHeading);
  await page.waitForTimeout(1000);
  await expect(page).toHaveURL(/\/from\/tiktok$/);
  await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(homeHeading);
});

test('a campaign link is noindex, canonical to the home page, and not in the sitemap', async ({ page, request }) => {
  await page.goto('/from/flyer');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /^https?:\/\/[^/]+\/$/);
  const sitemap = await request.get('/sitemap.xml');
  expect(await sitemap.text()).not.toContain('/from/');
});

test('a campaign link works without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/from/flyer');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/from\/flyer$/);
  await context.close();
});
