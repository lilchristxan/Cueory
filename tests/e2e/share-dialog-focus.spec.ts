import { expect, test } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { silenceGameSound } from './quiet-games';

// These tests are about the share card and the boards, not sound: start with game sound off (see quiet-games.ts).
test.beforeEach(async ({ page }) => { await silenceGameSound(page); });

// The shared share card must take focus in every engine (Safari's engine dropped it in CI): the focus target is
// focusable, focus lands when the card opens, and opening never waits for the stickers to be drawn.

async function solve(page: import('@playwright/test').Page) {
  await page.clock.install({ time: new Date('2026-11-01T15:00:00') });
  await markPanelsSeen(page);
  await page.goto('/play/wordpill');
  await expect(page.locator('astro-island[component-url*="VialoGame"]:not([ssr])')).toHaveCount(1); // hydrated: a guess typed earlier would be lost
  const field = page.getByLabel('your guess', { exact: true });
  await field.fill('grace');
  await field.press('Enter');
}

test('the card is a focusable target and takes focus when it opens', async ({ page }) => {
  await solve(page);
  const card = page.getByTestId('share-dialog');
  await expect(card).toBeFocused();
  await expect(card).toHaveAttribute('tabindex', '-1');
  await expect(card).toHaveAttribute('role', 'dialog');
  await expect(card).toHaveAttribute('aria-modal', 'true');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await page.getByTestId('vialo-share-open').click();
  await expect(card).toBeFocused();
});

test.describe('with the sticker art held back', () => {
  // The site's offline worker (register-sw.js) claims the page once it starts, and Playwright's page.route cannot see
  // requests the worker makes in WebKit and Firefox: the art then loaded anyway and the save button woke up (release
  // check, webkit-desktop, 1 Dec 2026). Without the worker every sticker request goes through the route below.
  test.use({ serviceWorkers: 'block' });

test('opening does not wait for the stickers: focus lands even when every sticker asset hangs', async ({ page }) => {
  // The sticker fetches the wordpill wordmark (stickerpaint.ts loadWordmark) and waits for it with the artwork, so a
  // fetch that never answers holds the drawing. The page's own <img> of the same file still loads, or the page would
  // never finish loading. (The old pattern matched the pre-rename vialo-* files, so nothing was held.)
  await page.route(/\/design\/games-v2\/assets\/wordpill-wordmark-/, async (route) => {
    if (route.request().resourceType() === 'fetch') return; // never answered
    await route.continue();
  });
  await solve(page);
  const card = page.getByTestId('share-dialog');
  await expect(card).toBeVisible();
  await expect(card).toBeFocused();
  await expect(page.getByTestId('share-dialog-save')).toBeDisabled();
});
});
