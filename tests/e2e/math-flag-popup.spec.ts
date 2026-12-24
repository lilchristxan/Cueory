import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * The flag on the math pages opens the same shared flag dialog the study pages use (the footer's FlagMount), and no
 * page holds a mailto link before it is opened. The send path itself is the shared one, covered by flag-dialog.spec.ts
 * and flag-send.spec.ts.
 */
const practice = JSON.parse(readFileSync('content/samples/math-practice.json', 'utf8')) as { pages: Array<{ module: string; activity: string }> };
const cases = JSON.parse(readFileSync('content/samples/math-cases.json', 'utf8')) as { cases: Array<{ id: string; module: string }> };

const routes = [
  ...practice.pages.map((p) => `/learn/math/${p.module}/practice/${p.activity}`),
  ...cases.cases.slice(0, 3).map((c) => `/learn/math/${c.module}/case/${c.id}`),
  '/learn/math/pretest',
];
const footerOnly = ['/learn/math', '/learn/math/oral-meds', '/learn/math/lesson-map', '/learn/math/card', '/learn/math/credits', '/learn/math/worksheet'];

async function ready(page: Page, route: string) {
  await page.goto(route);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
}

for (const route of routes) {
  test(`${route}: the question flag opens the shared flag dialog`, async ({ page }) => {
    await ready(page, route);
    await expect(page.locator('a[href^="mailto:"][href*="flag"]')).toHaveCount(0);
    const opener = page.locator('[data-game-flag]');
    await expect(opener).toHaveCount(1);
    await expect(opener).toHaveAccessibleName('Flag this question');
    await opener.click();
    const dialog = page.getByTestId('flag-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Flag or comment' })).toBeVisible();
    await expect(opener).toHaveAttribute('aria-expanded', 'true');
    // Focus is trapped: Tab (and Shift+Tab) never leaves the dialog.
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(opener).toHaveAttribute('aria-expanded', 'false');
  });
}

for (const route of footerOnly) {
  test(`${route}: the footer flag opens the shared dialog and the page has no flag mailto link`, async ({ page }) => {
    await ready(page, route);
    await expect(page.locator('a[href^="mailto:"][href*="flag"]')).toHaveCount(0);
    const trigger = page.locator('#footer-flag').getByRole('button', { name: 'flag or comment', exact: true });
    await trigger.click();
    await expect(page.getByTestId('flag-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('flag-dialog')).toHaveCount(0);
  });
}
