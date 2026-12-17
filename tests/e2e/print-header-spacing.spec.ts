import { expect, test } from '@playwright/test';
import { markPanelsSeen } from './clock';

/**
 * The printed header of every game's paper sheet (Christian, 2026-12-01): the wordmark is centred on the page and the
 * game's icon sits to its left with clear space between, never overlapping (piccline's wordmark was scaled up by the
 * screen CSS and ran over its icon in Safari's print). One shared header (PrintSheetPage), so one test covers every game.
 */
const games = [
  { path: '/play/piccline', icon: true },
  { path: '/play/wordpill', icon: true },
  { path: '/play/sudoku', icon: false },
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch { /* storage blocked */ }
  });
  await markPanelsSeen(page);
});

/** True once the image's current source has finished decoding; false if a source change aborted the decode. */
const decodedNow = (img: HTMLImageElement) =>
  img.decode().then(
    () => img.complete && img.naturalWidth > 0,
    () => false,
  );

for (const game of games) {
  test(`${game.path}: the printed icon never touches the wordmark, which is centred (US Letter)`, async ({ page }) => {
    await page.setViewportSize({ width: 816, height: 1056 });
    await page.goto(game.path);
    await page.emulateMedia({ media: 'print' });
    for (const n of [1, 2]) {
      const sheetPage = page.getByTestId(`sheet-page-${n}`);
      const brand = page.getByTestId(`sheet-page-${n}-brand`);
      const mark = brand.locator('img.sheet-wordmark');
      await expect(mark).toBeVisible();
      // Switching to print media can swap the image's source; decode() then rejects with "Aborted by source change"
      // (Safari and Firefox). Wait until the image's current source has decoded.
      await expect.poll(() => mark.evaluate(decodedNow)).toBe(true);
      const m = (await mark.boundingBox())!;
      const p = (await sheetPage.boundingBox())!;
      // The wordmark is centred on the page.
      expect(Math.abs(m.x + m.width / 2 - (p.x + p.width / 2))).toBeLessThanOrEqual(2);
      // The wordmark is drawn at its own size: no scale that would push it over its neighbour.
      expect(await mark.evaluate((img) => getComputedStyle(img).scale)).toMatch(/^(none|1)$/);
      if (!game.icon) { await expect(brand.locator('img.sheet-icon')).toHaveCount(0); continue; }
      const icon = brand.locator('img.sheet-icon');
      await expect.poll(() => icon.evaluate(decodedNow)).toBe(true);
      const i = (await icon.boundingBox())!;
      const gap = await brand.evaluate((el) => {
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--sheet-logo-gap)';
        el.append(probe);
        const px = probe.getBoundingClientRect().width;
        probe.remove();
        return px;
      });
      expect(gap).toBeGreaterThan(8);
      // The icon is to the left of the wordmark, with at least the token's space between them, and they share no area.
      expect(i.x + i.width).toBeLessThanOrEqual(m.x - gap + 1);
      expect(i.x).toBeGreaterThanOrEqual(p.x);
    }
  });
}
