import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Plain "<" back buttons (Christian, 2026-12-01): every back control is a bare chevron with no circle, border or
 * fill, a 44 px target, an accessible name and a visible keyboard focus ring. The projects supply phone and desktop.
 */
const samples = JSON.parse(readFileSync('content/samples/math-practice.json', 'utf8')) as {
  pages: Array<{ module: string; activity: string }>;
};
const practice = samples.pages[0]!;

const pages: Array<{ route: string; back: string; name: RegExp; board?: boolean }> = [
  { route: '/play/wordpill', back: '[data-testid="all-games-link"]', name: /^all games$/ },
  { route: '/learn/study-skills/learn-mode', back: '[data-testid="learn-back"]', name: /^Back to the lesson$/ },
  { route: '/learn/medsurg/m00', back: 'main header a[href="/learn"]', name: /^back to the course library$/i },
  { route: '/learn/math/lesson-map', back: '.mc-top-left a.mc-ibtn', name: /^Back to the course$/ },
  { route: `/learn/math/${practice.module}/practice/${practice.activity}`, back: '.mb-top-l a.mb-btn', name: /^Back to the module$/, board: true },
];

async function ready(page: Page) {
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
}

for (const { route, back, name } of pages) {
  test(`${route}: the back control is a plain chevron`, async ({ page }) => {
    await page.goto(route);
    await ready(page);
    // A game's first-visit help dialog holds focus (it is a modal <dialog>, so the page behind it is inert and focus()
    // does nothing) until it is dismissed. It opens one render after hydration, later than a single isVisible() look in
    // WebKit, so on a game page wait for it to appear before moving on instead of sampling once.
    const gotIt = page.getByRole('button', { name: 'got it' });
    if (route.startsWith('/play/')) await gotIt.waitFor({ state: 'visible', timeout: 10_000 });
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
    await expect(gotIt).toBeHidden();
    const control = page.locator(back).first();
    await expect(control).toBeVisible();
    await expect(control).toHaveAccessibleName(name);
    await expect(control.locator('svg')).toHaveCount(1);

    const look = await control.evaluate((el) => {
      const cs = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return {
        borders: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
        background: cs.backgroundColor,
        backgroundImage: cs.backgroundImage,
        shadow: cs.boxShadow,
        width: box.width,
        height: box.height,
        text: (el.textContent ?? '').trim(),
      };
    });
    expect(look.borders).toEqual(['0px', '0px', '0px', '0px']);
    expect(look.background).toBe('rgba(0, 0, 0, 0)');
    expect(look.backgroundImage).toBe('none');
    expect(look.shadow).toBe('none');
    expect(look.width).toBeGreaterThanOrEqual(43.5);
    expect(look.height).toBeGreaterThanOrEqual(43.5);
    expect(look.text).toBe('');

    // A keyboard visitor sees a focus ring.
    // Late page work (the game's help dialog, its print hint, hydration) can move focus once just after load on a slow
    // machine, so ask for focus again until it holds instead of assuming one call sticks.
    await page.keyboard.press('Tab');
    await expect(async () => {
      await control.focus();
      await expect(control).toBeFocused({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    const ring = await control.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
    });
    expect(ring.style).not.toBe('none');
    expect(ring.width).toBeGreaterThanOrEqual(2);
  });
}
