import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// D-pending: the living sky sits behind the course library only. The cards stay on solid panels, so text keeps full
// contrast; the sky takes the same reduced-motion and fallback behaviour as the home page.

async function openCourses(page: Page) {
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* optional storage */ }
  });
  await page.goto('/courses');
  await expect(page.locator('body[data-living-sky]')).toHaveCount(1);
  // The mount marks the sky active once its modules have loaded and the still sky is applied.
  await expect(page.locator('[data-sky-background]')).toHaveAttribute('data-sky-active', '');
}

test.describe('courses sky', () => {
  test('the sky is mounted with a still fallback or a canvas', async ({ page }) => {
    await openCourses(page);
    const sky = page.locator('[data-sky-background]');
    await expect(sky).toHaveAttribute('aria-hidden', 'true');
    await expect(sky).toHaveCSS('position', 'fixed');
    await expect(sky).toHaveCSS('pointer-events', 'none');
    // The still sky always carries a phase; the canvas, when WebGL starts, sits on top of it.
    await expect(sky).toHaveAttribute('data-sky-fallback', /^(night|astronomical|nautical|dawn|sunrise|day|sunset|dusk)$/);
    expect(await sky.locator('canvas').count()).toBeLessThanOrEqual(1);
  });

  test('other study and library pages stay plain', async ({ page }) => {
    for (const path of ['/learn', '/about', '/privacy']) {
      await page.goto(path);
      await expect(page.locator('[data-sky-background]')).toHaveCount(0);
      await expect(page.locator('body[data-living-sky]')).toHaveCount(0);
    }
  });

  test('cards are solid panels, not see-through', async ({ page }) => {
    await openCourses(page);
    const alphas = await page.locator('[data-course-id]').evaluateAll((cards) =>
      cards.map((card) => {
        const color = getComputedStyle(card).backgroundColor;
        const match = color.match(/rgba?\(([^)]+)\)/);
        const parts = match ? match[1].split(/[ ,/]+/).filter(Boolean) : [];
        return parts.length > 3 ? Number(parts[3]) : 1;
      }),
    );
    expect(alphas.length).toBeGreaterThan(0);
    for (const alpha of alphas) expect(alpha).toBe(1);
  });

  test('the heading block is backed so it reads on any sky', async ({ page }) => {
    await openCourses(page);
    const backing = await page.locator('.courses-intro').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(backing).toMatch(/rgba\(\d+, \d+, \d+, 0\.9\)/);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe finds no contrast or structure problems (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openCourses(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(results.violations).toEqual([]);
    });
  }

  test('a footer theme pick still applies on the sky', async ({ page }) => {
    await openCourses(page);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('[data-sky-background]')).toHaveAttribute('data-sky-active', '');
  });
});

test.describe('courses sky, reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('shows the still sky and never starts a canvas', async ({ page }) => {
    await openCourses(page);
    const sky = page.locator('[data-sky-background]');
    await expect(sky).toHaveAttribute('data-sky-fallback', /.+/);
    await expect(sky.locator('canvas')).toHaveCount(0);
    expect(await sky.evaluate((el) => getComputedStyle(el).backgroundImage)).not.toBe('none');
  });
});

test.describe('courses sky, save data', () => {
  test('no canvas when the browser asks to save data', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', { value: Object.assign(new EventTarget(), { saveData: true }), configurable: true });
    });
    await openCourses(page);
    await expect(page.locator('[data-sky-background] canvas')).toHaveCount(0);
  });
});

test.describe('courses sky at 320px with large text', () => {
  test.use({ viewport: { width: 320, height: 700 } });

  for (const scheme of ['light', 'dark'] as const) {
    test(`fits without sideways scrolling (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await openCourses(page);
      await page.evaluate(() => document.documentElement.style.setProperty('font-size', '32px', 'important'));
      await expect(page.locator('html')).toHaveCSS('font-size', '32px');
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const outside = await page.evaluate(() => [...document.querySelectorAll('.courses-intro, [data-course-id]')]
        .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5)
        .map((el) => el.className));
      expect(outside).toEqual([]);
      // The heading is one word on one line: it never breaks inside "Courses".
      const lines = await page.locator('#courses-heading').evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      });
      expect(lines).toBe(1);
      // The heading and link stay inside their backing panel, so no word sits on the bare sky.
      const spill = await page.evaluate(() => {
        const panel = document.querySelector('.courses-intro')!.getBoundingClientRect();
        return [...document.querySelectorAll('.courses-intro > *')]
          .filter((el) => { const r = el.getBoundingClientRect(); return r.left < panel.left - 0.5 || r.right > panel.right + 0.5; })
          .map((el) => el.tagName);
      });
      expect(spill).toEqual([]);
    });
  }
});
