import { expect, test } from '@playwright/test';

// /support at 320px wide with 32px root text, in Light and Evening: the page never scrolls sideways, every card's glove
// and words stay inside the screen (the words drop below the glove), and each button keeps its words inside it.

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`support at 320px with 32px text (${colorScheme})`, () => {
    test.use({ viewport: { width: 320, height: 700 }, colorScheme });

    test('fits without sideways scroll and keeps controls on screen', async ({ page }) => {
      await page.goto('/support');
      await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px', 'important'));
      await page.waitForLoadState('networkidle');
      await expect(page.locator('html')).toHaveCSS('font-size', '32px');

      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

      const cards = page.locator('[data-support-cards] article');
      await expect(cards).toHaveCount(4);
      for (const card of await cards.all()) {
        const glove = (await card.locator('img').boundingBox())!;
        const words = (await card.locator('h2').boundingBox())!;
        expect(glove.x).toBeGreaterThanOrEqual(0);
        expect(glove.x + glove.width).toBeLessThanOrEqual(320);
        expect(words.x).toBeGreaterThanOrEqual(0);
        expect(words.x + words.width).toBeLessThanOrEqual(320);
        // The words drop below the glove instead of squeezing beside it.
        expect(words.y).toBeGreaterThanOrEqual(glove.y + glove.height - 1);
      }

      const controls = page.locator('[data-support-cards] .support-action');
      await expect(controls).toHaveCount(4);
      for (const control of await controls.all()) {
        await control.scrollIntoViewIfNeeded();
        const box = (await control.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
        expect(box.height).toBeGreaterThanOrEqual(44);
        const textInside = await control.evaluate((element) => {
          // Only the words a sighted visitor sees: the screen-reader-only "(opens in a new tab)" sits off to the side.
          const outer = element.getBoundingClientRect();
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement?.closest('.sr-only')) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const inside = [...range.getClientRects()].every((rect) => rect.left >= outer.left - 0.5 && rect.right <= outer.right + 0.5);
            if (!inside) return false;
          }
          return true;
        });
        expect(textInside).toBe(true);
      }
    });
  });
}
