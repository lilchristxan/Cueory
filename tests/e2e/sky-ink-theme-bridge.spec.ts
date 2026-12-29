import { expect, test, type Page } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('cueory-promo-seen', String(Date.now()));
    localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    localStorage.removeItem('cueory-theme');
  });
});

async function openPicker(page: Page) {
  const toggle = page.locator('[data-footer-toggle]');
  await toggle.scrollIntoViewIfNeeded();
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  const picker = page.locator('[data-theme-picker]');
  await expect(picker).toBeVisible();
  return picker;
}

async function recordSkyChoices(page: Page) {
  await page.locator('html').evaluate((root) => {
    const element = root as HTMLElement;
    element.dataset.testSkyChoices = '';
    element.addEventListener('cueory:sky-theme-change', (event) => {
      element.dataset.testSkyChoices = (element.dataset.testSkyChoices ?? '') + (event as CustomEvent<string>).detail + ',';
    });
  });
}

test('home footer changes notify the clock after the ordinary preference and preserve sky chrome', async ({ page }) => {
  await page.goto('/');
  const root = page.locator('html');
  await recordSkyChoices(page);
  // Exercise active ink before W14's real mount lands; its clock can replace
  // this value on a live integration build.
  await root.evaluate((element) => {
    (element as HTMLElement).dataset.skyInk = 'light';
  });
  const picker = await openPicker(page);
  await picker.getByRole('radio', { name: 'dark', exact: true }).check();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(root).toHaveAttribute('data-test-sky-choices', 'dark,');
  await picker.getByRole('radio', { name: 'follow device', exact: true }).check();
  await expect(root).not.toHaveAttribute('data-theme');
  await expect(root).toHaveAttribute('data-test-sky-choices', 'dark,device,');
  await expect.poll(() => page.evaluate(() => {
    const color = getComputedStyle(document.documentElement).getPropertyValue('--color-page').trim();
    const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    return metas.length > 0 && metas.every((meta) => meta.content === color);
  })).toBe(true);
});

test('study route retains the ordinary theme picker without the home sky bridge', async ({ page }) => {
  await page.goto('/learn/study-skills');
  const root = page.locator('html');
  await recordSkyChoices(page);
  const picker = await openPicker(page);
  await picker.getByRole('radio', { name: 'dark', exact: true }).check();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await picker.getByRole('radio', { name: 'follow device', exact: true }).check();
  await expect(root).not.toHaveAttribute('data-theme');
  await expect(root).toHaveAttribute('data-test-sky-choices', '');
  await expect(root).not.toHaveAttribute('data-sky-ink');
});
