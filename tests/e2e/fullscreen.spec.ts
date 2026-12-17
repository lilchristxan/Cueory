import { expect, test, type Page } from '@playwright/test';

// The study bars' full-screen icon button. Chromium may refuse real full screen headless, so the API is stubbed.
const PAGES = ['/learn/study-skills/learn-mode', '/learn/study-skills/cards', '/notebook?preview=1',
  '/learn/study-skills/fill-in', '/learn/study-skills/matching', '/learn/study-skills/organizer', '/learn/study-skills/questions',
  '/learn/medsurg/m00', '/learn/math/oral-meds/practice/step-builder'];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* blocked */ }
    let el: Element | null = null;
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    Object.defineProperty(document, 'fullscreenElement', { get: () => el, configurable: true });
    Element.prototype.requestFullscreen = async function () { el = this; document.dispatchEvent(new Event('fullscreenchange')); };
    Document.prototype.exitFullscreen = async () => { el = null; document.dispatchEvent(new Event('fullscreenchange')); };
  });
});

async function button(page: Page) {
  const b = page.getByRole('button', { name: 'Full screen', exact: true });
  await expect(b).toBeVisible();
  return b;
}

for (const url of PAGES) {
  test(`full screen button on ${url}`, async ({ page }) => {
    await page.goto(url);
    if (url.includes('/practice/') && page.viewportSize()!.width < 640) {
      // The phone practice bar keeps at most three controls (practice-declutter.spec.ts), so full screen lives in the More menu there.
      await expect(page.getByTestId('fullscreen-toggle')).toBeHidden();
      await page.getByTestId('practice-more').click();
      const item = page.getByTestId('practice-more-fullscreen');
      await expect(item).toBeVisible();
      await expect(item).toHaveAccessibleName('Full screen');
      await expect(item).toHaveAttribute('aria-pressed', 'false');
      await item.click();
      await page.getByTestId('practice-more').click();
      await expect(page.getByTestId('practice-more-fullscreen')).toHaveAccessibleName('Exit full screen');
      await expect(page.getByTestId('practice-more-fullscreen')).toHaveAttribute('aria-pressed', 'true');
      return;
    }
    const b = await button(page);
    await expect(b).toHaveAttribute('aria-pressed', 'false');
    await expect(b).toHaveText('');
    await b.focus();
    await page.keyboard.press('Enter');
    const on = page.getByRole('button', { name: 'Exit full screen' });
    await expect(on).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => document.exitFullscreen()); // what Esc does
    await expect(page.getByRole('button', { name: 'Full screen' })).toHaveAttribute('aria-pressed', 'false');
  });
}

test('hidden where full screen is unsupported', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false, configurable: true }));
  await page.goto('/learn/study-skills/cards');
  await expect(page.getByTestId('cards-bar')).toBeVisible();
  await expect(page.getByTestId('fullscreen-toggle')).toBeHidden();
});
