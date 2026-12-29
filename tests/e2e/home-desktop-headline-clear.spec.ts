import { expect, test, type Page } from '@playwright/test';
import { isDesktopOfEachEngine } from './projects';

// On a desktop the home headline sits above the glowing ring behind the figurines, with no word crossing the ring's top
// arc. Phone and tablet layouts are untouched: their boxes stay where they were before the headline was lifted.

test.use({ isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

const GAP = 8; // px between the headline's line box and the ring's outer top edge, at the least

async function boxes(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* blocked storage */ }
  });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const rect = (selector: string) => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return { top: Math.round(box.top), bottom: Math.round(box.bottom) };
    };
    // The ring is painted in the halo's box between 93% and 97% of its radius, so its outer top edge is 3% of the radius below the box's top.
    const halo = document.querySelector('.stage-halo')!.getBoundingClientRect();
    return { h1: rect('#hero-heading'), actions: rect('.stage-actions'), scene: rect('.stage-scene'), haloTop: Math.round(halo.top), ringTop: halo.top + halo.width / 2 * 0.03, header: Math.round(document.querySelector('header')?.getBoundingClientRect().bottom ?? 0) };
  });
}

for (const [width, height] of [[1280, 800], [1440, 900], [1536, 864], [1920, 1080]] as const) {
  test(`desktop ${width}x${height}: the headline clears the halo ring`, async ({ page }, testInfo) => {
    test.skip(!isDesktopOfEachEngine(testInfo), 'the measurements run once per browser engine');
    const found = await boxes(page, width, height);
    expect(found.h1.bottom + GAP).toBeLessThanOrEqual(found.ringTop);
    expect(found.h1.top).toBeGreaterThan(0);
    // The button sits inside the ring, under the headline.
    expect(found.actions.top).toBeGreaterThanOrEqual(found.h1.bottom);
  });
}

// Measured on staging before the headline was lifted (Light, fonts loaded).
const unchanged = [
  { width: 390, height: 844, h1: { top: 117, bottom: 207 }, actions: { top: 229, bottom: 274 }, scene: { top: 290, bottom: 745 }, haloTop: 302 },
  { width: 820, height: 1180, h1: { top: 121, bottom: 161 }, actions: { top: 211, bottom: 256 }, scene: { top: 294, bottom: 614 }, haloTop: 175 },
] as const;

for (const expected of unchanged) {
  test(`${expected.width}px wide: the home hero boxes have not moved`, async ({ page }, testInfo) => {
    test.skip(!isDesktopOfEachEngine(testInfo), 'the measurements run once per browser engine');
    const found = await boxes(page, expected.width, expected.height);
    for (const key of ['h1', 'actions', 'scene'] as const) {
      expect(Math.abs(found[key].top - expected[key].top), `${key} top`).toBeLessThanOrEqual(1);
      expect(Math.abs(found[key].bottom - expected[key].bottom), `${key} bottom`).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(found.haloTop - expected.haloTop)).toBeLessThanOrEqual(1);
  });
}
