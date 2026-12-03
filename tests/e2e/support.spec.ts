import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { site } from '../../src/config/site';

// The approved "four ways to help" design (Christian, 2026-11-30).
const ways = [
  { id: 'way-give', label: 'give', title: 'support on Ko-fi', alt: 'green glove friend in a surgical cap, hugging a syringe', width: 616 },
  { id: 'way-partner', label: 'partner', title: 'advertise with us', alt: 'blue glove friend in a bright bandana, hugging a blood tube and a pen', width: 570 },
  { id: 'way-share', label: 'share', title: 'tell a classmate', alt: 'periwinkle glove friend with heart cheeks, hugging a roll of gauze', width: 428 },
  { id: 'way-improve', label: 'improve', title: 'send us an idea', alt: 'pink glove friend in a white cap, holding a pen', width: 561 },
];

async function quiet(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* storage denied */ }
  });
}

test.describe('supporting our mission (/support)', () => {
  test.beforeEach(async ({ page }) => {
    await quiet(page);
    // Nothing leaves the test machine.
    await page.context().route('https://ko-fi.com/**', (route) => route.abort());
  });

  test('shows the heading lines, four cards with their gloves, the mission and the thanks', async ({ page }) => {
    await page.goto('/support');
    await expect(page).toHaveTitle(/supporting our mission/);
    await expect(page.getByRole('heading', { level: 1, name: 'supporting our mission' })).toBeVisible();
    await expect(page.getByText('four ways to help', { exact: true })).toBeVisible();
    // The mission is said once, in the mission panel below the cards: the line under the heading was a repeat of it.
    await expect(page.getByText('making nursing school simpler for more nursing students.')).toHaveCount(0);

    const cards = page.locator('[data-support-cards] article');
    await expect(cards).toHaveCount(4);
    for (const [index, way] of ways.entries()) {
      const card = cards.nth(index);
      await expect(card.getByText(way.label, { exact: true })).toBeVisible();
      await expect(card.getByRole('heading', { level: 2, name: way.title })).toBeVisible();
      const glove = card.getByRole('img', { name: way.alt });
      await expect(glove).toHaveAttribute('loading', 'lazy');
      await expect(glove).toHaveAttribute('decoding', 'async');
      await expect(glove).toHaveAttribute('width', String(way.width));
      await expect(glove).toHaveAttribute('height', '1000');
      await glove.scrollIntoViewIfNeeded();
      await expect.poll(() => glove.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(way.width);
    }

    await expect(page.getByRole('heading', { level: 2, name: 'our mission' })).toBeVisible();
    await expect(page.getByText('to make studying for nursing school simpler, and to give nursing students the materials they need to succeed and become great nurses at an affordable price.')).toBeVisible();
    await expect(page.getByText('thank you for helping nursing students.')).toBeVisible();
    expect(await page.locator('main').innerText()).not.toMatch(/\btips?\b/i);
  });

  test('gives each card its link: Ko-fi in a new tab, email us, message page', async ({ page }) => {
    await page.goto('/support');
    const cards = page.locator('[data-support-cards] article');

    const kofi = cards.nth(0).getByRole('link', { name: 'support our mission (opens in a new tab)' });
    await expect(kofi).toHaveAttribute('href', site.tipPageUrl);
    await expect(kofi).toHaveAttribute('target', '_blank');
    await expect(kofi).toHaveAttribute('rel', 'noopener noreferrer');
    // The site's own cue for a link that opens a new tab: the arrow after the words.
    expect(await kofi.evaluate((el) => getComputedStyle(el, '::after').content)).toContain('\u2197');

    const mail = cards.nth(1).getByRole('link', { name: 'email us about advertising' });
    await expect(mail).toHaveText('email us');
    await expect(mail).toHaveAttribute('href', `mailto:${site.contactEmail}?subject=advertising%20with%20cueory`);
    await expect(cards.nth(1)).toHaveAttribute('id', 'advertise');
    await expect(cards.nth(1).getByRole('heading', { level: 2, name: 'advertise with us' }).getByRole('link')).toHaveCount(0);
    await expect(page.locator('main').getByText(site.contactEmail)).toHaveCount(0);
    await expect(cards.nth(3).getByRole('link', { name: 'write to us' })).toHaveAttribute('href', '/message');
  });

  test('share button uses the share sheet when the browser has one', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { __shared: unknown[] }).__shared = [];
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: (data: unknown) => { (window as unknown as { __shared: unknown[] }).__shared.push(data); return Promise.resolve(); },
      });
    });
    await page.goto('/support');
    await page.getByRole('button', { name: 'share cueory' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared)).toEqual([{ title: 'cueory', url: site.url }]);
    await expect(page.locator('[data-share-status]')).toHaveText('');
  });

  test('share button copies the address and says "link copied" when there is no share sheet', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      (window as unknown as { __copied: string[] }).__copied = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: (text: string) => { (window as unknown as { __copied: string[] }).__copied.push(text); return Promise.resolve(); } },
      });
    });
    await page.goto('/support');
    const status = page.locator('[data-share-status]');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await page.getByRole('button', { name: 'share cueory' }).click();
    await expect(status).toHaveText('link copied');
    expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual([site.url]);
  });

  test('passes the accessibility checks', async ({ page }) => {
    await page.goto('/support');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`targets, focus, reduced motion, no sideways scroll and axe at ${colorScheme} palette`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/support');

      const controls = page.locator('[data-support-cards] a[href]:not(h2 a), [data-support-cards] button');
      await expect(controls).toHaveCount(4);
      for (const control of await controls.all()) {
        const box = (await control.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
        await control.focus();
        await expect(control).toBeFocused();
        await expect(control).toHaveCSS('outline-style', 'solid');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    });
  }
});
