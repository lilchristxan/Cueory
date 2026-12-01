import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';

const FIREFOX_ROUNDING_PX = 0.01;

const headings = [
  'we know nursing school is hard.',
  'about the founder',
  'our mission',
  'how we make our lessons',
  "what's coming",
  'help keep cueory accessible.',
  'more pages',
] as const;

async function tabTo(page: Page, target: Locator, label: string) {
  for (let attempts = 0; attempts < 24; attempts++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => document.activeElement === element)) return;
  }
  throw new Error(`Keyboard focus did not reach ${label}`);
}

async function expectKeyboardFocusRing(target: Locator) {
  const focus = await target.evaluate((element) => {
    const style = getComputedStyle(element);
    return { kind: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
  });
  expect(focus.kind).not.toBe('none');
  expect(focus.width).toBeGreaterThanOrEqual(1);
}

test.describe('about page', () => {
  test('shows the design sections with the founder statement', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('main h1')).toHaveCount(1);
    await expect(page.locator('main h1, main h2')).toHaveText([...headings]);
    await expect(page.locator('main section')).toHaveCount(6);

    const paragraphs = page.locator('main p');
    await expect(paragraphs).toHaveCount(11);
    await expect(page.locator('[data-placeholder]')).toHaveCount(0);
    const founder = page.getByTestId('founder-statement');
    await expect(founder.getByRole('heading', { level: 2, name: 'about the founder' })).toBeVisible();
    await expect(founder.locator('p')).toHaveCount(8);
    await expect(founder.locator('p').first()).toContainText("Hi, my name is Christian, I'm a Christian (Catholic), and I try my best to do Christian things!");
    await expect(founder.locator('p').nth(6)).toContainText("If you'd like to help, you can support our mission on Ko-fi (opens in a new tab), or write to us about how we can work together and do better.");
    await expect(founder.locator('p').nth(7)).toHaveText(/^Respectfully,\s*Christian$/);
    const kofi = founder.getByRole('link', { name: 'support our mission on Ko-fi (opens in a new tab)' });
    await expect(kofi).toHaveAttribute('href', 'https://ko-fi.com/cueory');
    await expect(kofi).toHaveAttribute('target', '_blank');
    await expect(kofi).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(founder.getByRole('link', { name: 'write to us' })).toHaveAttribute('href', '/message');
    await expect(page.locator('main p').filter({ hasText: 'To make studying for nursing school simpler' })).toHaveCount(1);
    await expect(page.locator('main p').filter({ hasText: 'Mental Health I and Med Math are next' })).toHaveCount(1);

    await expect(page.locator('main section').nth(2).locator('li')).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    await expect(page.getByRole('link', { name: 'join the mailing list' })).toHaveAttribute('href', '/#signup');
    await expect(page.getByRole('link', { name: 'support on Ko-fi (opens in a new tab)' })).toHaveAttribute('href', 'https://ko-fi.com/cueory');
    await expect(page.getByRole('link', { name: 'support on Ko-fi (opens in a new tab)' })).toHaveAttribute('target', '_blank');
  });

  test('page calls to action receive natural keyboard focus and activate safely', async ({ page, context }) => {
    const signup = page.getByRole('link', { name: 'join the mailing list' });
    // This test owns the page CTAs, not either once-only launch panel that can take focus after navigation.
    await markPanelsSeen(page);
    await page.goto('/about');
    await tabTo(page, signup, 'join the mailing list');
    await expect(signup).toBeFocused();
    // A keyboard round trip establishes :focus-visible across Chromium's page-load focus state.
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(signup).toBeFocused();
    await expectKeyboardFocusRing(signup);
    await Promise.all([
      page.waitForURL(/\/#signup$/),
      page.keyboard.press('Enter'),
    ]);

    // The outbound destination is intercepted so this keyboard check never contacts Ko-fi.
    await context.route('https://ko-fi.com/cueory', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<title>intercepted Ko-fi destination</title>',
    }));
    try {
      await page.goto('/about');
      const support = page.getByRole('link', { name: 'support on Ko-fi (opens in a new tab)' });
      await tabTo(page, support, 'support on Ko-fi');
      await expect(support).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(support).toBeFocused();
      await expectKeyboardFocusRing(support);

      const popupPromise = page.waitForEvent('popup');
      await page.keyboard.press('Enter');
      const popup = await popupPromise;
      await popup.waitForLoadState('domcontentloaded');
      expect(popup.url()).toBe('https://ko-fi.com/cueory');
      await expect(popup).toHaveTitle('intercepted Ko-fi destination');
    } finally {
      await context.unroute('https://ko-fi.com/cueory');
    }
  });

  for (const width of [320, 375, 390]) {
    test(`${width}px phone: the headline stays for screen readers and the page fits the screen`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/about');

      // On a phone the island fills the space above the first panel, so the headline is kept for screen readers only.
      await expect(page.getByRole('heading', { level: 1, name: 'we know nursing school is hard.' })).toBeAttached();
      const toggle = page.locator('[data-lagoon-toggle]');
      const credit = page.getByTestId('lagoon-credit');
      await expect(credit).toBeVisible();
      for (const part of [credit, toggle]) {
        const box = await part.evaluate((element) => element.getBoundingClientRect().toJSON());
        if (box.width === 0) continue; // the button stays hidden until the film plays
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }

  test('the lagoon film starts by itself, and its button pauses and restarts it', async ({ page }) => {
    await markPanelsSeen(page);
    await page.goto('/about');
    const video = page.locator('[data-lagoon-video]');
    const toggle = page.locator('[data-lagoon-toggle]');
    await expect(video).toHaveAttribute('poster', '/images/about/lagoon-poster.webp');
    await expect(video).toHaveJSProperty('muted', true);
    // The film starts a few seconds after the page has loaded (LAGOON_START_DELAY_MS), so the page's own files come first.
    await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentSrc), { timeout: 15_000 }).toContain('/images/about/lagoon.mp4');
    // Browsers without the film's codec keep the still picture and never show the button; nothing more to check there.
    const plays = await video.evaluate((element: HTMLVideoElement) => element.canPlayType('video/mp4; codecs="avc1.640032"') !== '');
    test.skip(!plays, 'this browser build cannot play H.264');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAccessibleName('pause the background animation');
    await toggle.click();
    await expect(video).toHaveJSProperty('paused', true);
    await expect(toggle).toHaveAccessibleName('play the background animation');
    await toggle.click();
    await expect(video).toHaveJSProperty('paused', false);
  });

  test('reduced motion: the lagoon stays a still picture with no button', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/about');
    const video = page.locator('[data-lagoon-video]');
    await expect(video).toHaveAttribute('poster', '/images/about/lagoon-poster.webp');
    await expect(page.getByTestId('founder-statement')).toBeVisible();
    expect(await video.evaluate((element: HTMLVideoElement) => element.currentSrc)).toBe('');
    await expect(page.locator('[data-lagoon-toggle]')).toBeHidden();
  });

  for (const viewport of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'tablet', width: 820, height: 1180 },
    { name: 'desktop', width: 1440, height: 900 },
  ]) {
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`${viewport.name} ${colorScheme}: accessible, readable and without sideways scroll`, async ({ page, browserName }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.emulateMedia({ colorScheme });
        await page.goto('/about');

        const headline = page.getByRole('heading', { level: 1, name: 'we know nursing school is hard.' });
        // Phones keep the headline for screen readers only (the island fills that space); wider screens draw it.
        if (viewport.width >= 640) await expect(headline).toBeVisible();
        else await expect(headline).toBeAttached();
        await expect(page.locator('main .veil')).toHaveCount(6);

        const headingFont = await page.locator('main h1').evaluate((element) => getComputedStyle(element).fontFamily);
        const bodyFont = await page.locator('main p').first().evaluate((element) => getComputedStyle(element).fontFamily);
        expect(headingFont).toContain('Bodoni Moda');
        expect(bodyFont).toContain('Lato');

        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        // Links inside the founder's sentences are inline text links (WCAG 2.5.8 inline exception): they are exempt from the 44 px target size.
        // The photo credit's links are inline text links too.
        for (const link of await page.locator('main [data-testid="founder-statement"] p a, main [data-testid="lagoon-credit"] a').all()) {
          // Inline links are exempt from the target-size minimum; they must not rely on colour alone, so they stay underlined.
          expect(await link.evaluate((element) => getComputedStyle(element).textDecorationLine)).toContain('underline');
        }
        for (const link of await page.locator('main a:not([data-testid="founder-statement"] p a):not([data-testid="lagoon-credit"] a)').all()) {
          const bounds = await link.boundingBox();
          // Firefox reports a 44 px box as 43.9998 px when it sits on a fractional offset (same allowance as learn-library.spec.ts).
          const minimum = browserName === 'firefox' ? 44 - FIREFOX_ROUNDING_PX : 44;
          expect(bounds?.height ?? 0).toBeGreaterThanOrEqual(minimum);
          expect(bounds?.width ?? 0).toBeGreaterThanOrEqual(minimum);
        }

        const result = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(result.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
      });
    }
  }
});
