import { expect, test, type Page } from '@playwright/test';

// The page behind the open site menu must not move, and closing the menu must restore the same scroll offset.
// A real drawer link must work, including when it is pointed at a same-page fragment in the test fixture.

async function prepare(page: Page, path: string) {
  // The once-only promo panel (D-59) and sign-up pop-up would sit over the page, so they count as already shown.
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* optional storage */ }
  });
  // `goto` waits for the load event, and the menu's module script has run by then. "Network idle" is not a sign of
  // readiness: one slow request anywhere on the page held it past the 30-second limit on CI.
  await page.goto(path);
  // A late font would move the text these tests measure.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

test.describe('site menu and the page behind it', () => {
  test('the page stays visually fixed during a scroll attempt and returns to the same spot on close', async ({ page }) => {
    await prepare(page, '/privacy');
    await page.evaluate(() => window.scrollTo(0, 300));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    const before = await page.evaluate(() => window.scrollY);
    const marker = page.locator('#main');
    const beforeTop = await marker.evaluate((el) => el.getBoundingClientRect().top);
    const displacement = async () => Math.abs(await marker.evaluate((el) => el.getBoundingClientRect().top) - beforeTop);

    // The top bar can be hidden while scrolled down; a normal click would first scroll it into view.
    const opener = page.locator('[data-menu-open]').first();
    await expect(opener).not.toHaveClass(/\binvisible\b/);
    await opener.dispatchEvent('click');
    const dialog = page.locator('#site-menu');
    await expect(dialog).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('position', 'fixed');
    await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
    await expect.poll(displacement).toBeLessThanOrEqual(1);

    // Repeated activation must not replace the original scroll snapshot with the locked page's offset.
    await opener.dispatchEvent('click');
    await page.evaluate(async (y) => {
      window.scrollTo(0, y + 300);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }, before);
    await expect.poll(displacement).toBeLessThanOrEqual(1);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('body')).not.toHaveCSS('position', 'fixed');
    await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
    await expect.poll(displacement).toBeLessThanOrEqual(1);
  });

  test('a real drawer link navigates to its destination', async ({ page }) => {
    await prepare(page, '/privacy');
    await page.locator('[data-menu-open]:visible').first().click();
    const dialog = page.locator('#site-menu');
    await expect(dialog).toBeVisible();
    const link = dialog.locator('nav a[href="/play"]');
    await expect(link).toHaveCount(1);
    await link.click();
    await expect(page).toHaveURL(/\/play\/?$/);
    await expect(dialog).toBeHidden();
    await expect(page.locator('body')).not.toHaveCSS('position', 'fixed');
  });

  test('a same-page fragment scrolls after the lock is released', async ({ page }) => {
    await prepare(page, '/privacy');
    await page.evaluate(() => window.scrollTo(0, 0));
    const target = page.locator('#main h2').last();
    await expect(target).not.toBeInViewport();
    await target.evaluate((el) => { el.id = 'menu-scroll-test-target'; });

    await page.locator('[data-menu-open]:visible').first().click();
    const dialog = page.locator('#site-menu');
    await expect(dialog).toBeVisible();
    await expect(page.locator('body')).toHaveCSS('position', 'fixed');
    await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
    const link = dialog.locator('nav a[href="/play"]');
    await expect(link).toHaveCount(1);
    // Only the destination changes; use the real, already-wired drawer anchor to exercise its click handler.
    // The link is marked first: once its href changes it no longer matches the locator that found it.
    await link.evaluate((el) => { el.setAttribute('data-scroll-test-link', ''); el.setAttribute('href', '#menu-scroll-test-target'); });
    await dialog.locator('[data-scroll-test-link]').click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/#menu-scroll-test-target$/);
    await expect(page.locator('body')).not.toHaveCSS('position', 'fixed');
    await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(target).toBeInViewport();
  });
});
