import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { site } from '../../src/config/site';

test.describe('advertise with us (/advertise)', () => {
  test('loads with one h1, honest copy and an email link to the configured contact address', async ({ page }) => {
    await page.goto('/advertise');
    await expect(page).toHaveTitle(/advertise with us/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1, name: 'advertise with us' })).toBeVisible();

    const main = page.locator('main');
    await expect(main.getByText('reviewed by hand')).toBeVisible();
    await expect(main.getByText('medical or clinical claims')).toBeVisible();
    await expect(main.getByText('we do not use ad networks or cross-site trackers.')).toBeVisible();

    const cta = main.getByRole('link', { name: 'email us about advertising' });
    await expect(cta).toHaveAttribute(
      'href',
      `mailto:${site.contactEmail}?subject=${encodeURIComponent('advertising on cueory')}`,
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('is reachable from the footer', async ({ page }) => {
    await page.goto('/support');
    const chevron = page.locator('[data-footer-toggle]');
    if ((await chevron.getAttribute('aria-expanded')) === 'false') await chevron.click();
    await page.locator('footer').getByRole('link', { name: 'advertise with us', exact: true }).click();
    await expect(page).toHaveURL(/\/advertise$/);
    await expect(page.getByRole('heading', { level: 1, name: 'advertise with us' })).toBeVisible();
  });

  test('passes the accessibility checks', async ({ page }) => {
    await page.goto('/advertise');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
  });
});

test.describe('advertise with us in the top bar about menu (wide screens)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the about dropdown links to it', async ({ page }) => {
    await page.goto('/support');
    await page.locator('[data-about-menu] summary').click();
    await page.locator('[data-about-menu]').getByRole('link', { name: 'advertise with us', exact: true }).click();
    await expect(page).toHaveURL(/\/advertise$/);
    await expect(page.getByRole('heading', { level: 1, name: 'advertise with us' })).toBeVisible();
  });
});
