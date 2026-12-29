import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { studyModes } from '../../src/config/modes';
import { contentCatalog } from '../lessonroutes';
import { SHOWN_HUB_ORDER } from '../../src/lessons/catalog';

const modeOrder = ['cards', 'learn', 'organizer', 'fill-in', 'label-it', 'questions'] as const;
const oldLinkLabels: Record<(typeof modeOrder)[number], string> = {
  cards: 'Practice this lesson with cards',
  learn: "Learn this lesson's cards in learn mode",
  organizer: 'Sort ideas into groups with the organizer',
  'fill-in': 'Recall the missing word with fill-in',
  'label-it': "Uncover a diagram's labels with label it",
  questions: 'Practice questions with rationales',
};
// Each tile's destination before the hub was redesigned. These are the sample lesson's own pages, not the home-page vial
// links: the learn vial on the home page now opens the practice quiz builder (Christian, 2026-12-06).
const existingDestinations: Record<(typeof modeOrder)[number], string> = {
  cards: '/learn/study-skills/cards',
  learn: '/learn/study-skills/learn-mode',
  organizer: '/learn/study-skills/organizer',
  'fill-in': '/learn/study-skills/fill-in',
  'label-it': '/learn/study-skills/label-it',
  questions: '/learn/study-skills/questions',
};

test('the hub uses six canonical modes and preserves every existing destination', async ({ page }) => {
  const response = await page.goto('/learn/study-skills');
  expect(response?.status()).toBe(200);
  await expect(page.locator('main header p').first()).toHaveText('how to study for nursing school · lesson 1');
  const grid = page.getByTestId('mode-grid');
  const tiles = grid.locator('[data-mode-tile]');
  await expect(tiles).toHaveCount(modeOrder.length);
  expect(await tiles.evaluateAll((items) => items.map((item) => item.getAttribute('data-mode-tile')))).toEqual([...modeOrder]);

  for (const id of modeOrder) {
    const mode = studyModes.find((item) => item.id === id);
    expect(mode?.link?.href).toBeTruthy();
    const tile = grid.locator('[data-mode-tile="' + id + '"]');
    await expect(tile.getByRole('heading', { level: 3 })).toHaveText(mode!.name.charAt(0).toUpperCase() + mode!.name.slice(1));
    // The mode's line waits behind the ⓘ beside its name (Christian, 2026-11-02).
    await expect(tile.locator('p')).toHaveCount(0);
    const info = tile.getByRole('button', { name: `more about ${mode!.name}` });
    await expect(info).toHaveAttribute('aria-expanded', 'false');
    await expect(tile.locator('[data-infotip-panel]')).toBeHidden();
    await expect(tile.locator('[data-infotip-panel]')).toHaveText(mode!.text.charAt(0).toUpperCase() + mode!.text.slice(1));
    await expect(tile.locator('.mode-art svg[aria-hidden="true"]')).toHaveCount(1);
    const link = tile.getByRole('link', { name: oldLinkLabels[id] });
    await expect(link).toHaveAttribute('href', existingDestinations[id]);
    const target = await page.request.get(existingDestinations[id]);
    expect(target.status()).toBe(200);
  }
});

test('the on-screen sentence reader is gone while it is redesigned; the printed page keeps the lesson', async ({ page }) => {
  // Christian, 1 Dec 2026: remove "read the lesson" and "next sentence" until the reader is redesigned.
  await page.goto('/learn/study-skills');
  await expect(page.locator('main h1')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 2, name: 'read the lesson' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'next sentence' })).toHaveCount(0);
  await expect(page.getByText('sentence 1 of')).toHaveCount(0);
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('print-lesson-reader')).toBeVisible();
  await expect(page.locator('main iframe')).toHaveCount(0);
});

test('keyboard navigation follows the visual order of the six modes', async ({ page }) => {
  await page.goto('/learn/study-skills');
  const links = page.getByTestId('mode-grid').getByRole('link');
  await expect(links).toHaveCount(modeOrder.length);
  await links.first().focus();
  for (let index = 0; index < modeOrder.length; index++) {
    await expect(links.nth(index)).toBeFocused();
    await expect(links.nth(index)).toContainText(oldLinkLabels[modeOrder[index]]!);
    if (index + 1 < modeOrder.length) {
      // Each tile's ⓘ, beside its name, comes before its link.
      await page.keyboard.press('Tab');
      const next = studyModes.find((mode) => mode.id === modeOrder[index + 1])!;
      await expect(page.getByRole('button', { name: `more about ${next.name}` })).toBeFocused();
      await page.keyboard.press('Tab');
    }
  }
});

test('the grid fits phone, tablet and desktop, with no sideways scroll and axe clean', async ({ page }) => {
  await page.goto('/learn/study-skills');
  const grid = page.getByTestId('mode-grid');
  for (const { width, height, columns } of [
    { width: 320, height: 640, columns: 2 },
    { width: 390, height: 844, columns: 2 },
    { width: 820, height: 1180, columns: 3 },
    { width: 1440, height: 900, columns: 4 },
  ]) {
    await page.setViewportSize({ width, height });
    const actual = await grid.evaluate((element) =>
      getComputedStyle(element).gridTemplateColumns.split(/\s+/).filter(Boolean).length);
    expect(actual).toBe(columns);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const link of await grid.getByRole('link').all()) {
      const bounds = await link.boundingBox();
      expect(bounds?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(result.violations.map((v) => v.id + ': ' + v.help)).toEqual([]);
  }
});

test('reduced motion does not move hovered mode tiles', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/learn/study-skills');
  const first = page.getByTestId('mode-grid').locator('[data-mode-tile]').first();
  await first.hover();
  expect(await first.evaluate((element) => getComputedStyle(element).translate)).toBe('none');
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('all mode links are still available (the on-screen reader is gone while it is redesigned)', async ({ page }) => {
    await page.goto('/learn/study-skills');
    await expect(page.getByTestId('mode-grid').getByRole('link')).toHaveCount(modeOrder.length);
    await expect(page.locator('main noscript ol li')).toHaveCount(0);
  });
});


test('learn mode navigation uses lowercase interface wording', async ({ page }) => {
  await page.goto('/learn/study-skills/learn-mode');
  await expect(page.getByText('how to study for nursing school · lesson 1', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'learn mode' })).toBeVisible();
  await expect(page.getByText('how to study for nursing school · lesson 1 · learn mode')).toHaveCount(0);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content', 'Learn mode for lesson 1 of how to study for nursing school.',
  );
});

// Check all visible lesson hubs, so newly approved content gets the same no-dead-links coverage.
for (const lesson of contentCatalog().lessons) {
  test(lesson.href + ' shows only real lesson-mode links', async ({ page }) => {
    const response = await page.goto(lesson.href);
    expect(response?.status()).toBe(200);
    const tiles = page.getByTestId('mode-grid').locator('[data-mode-tile]');
    await expect(tiles).toHaveCount(SHOWN_HUB_ORDER.length);
    for (const id of SHOWN_HUB_ORDER) {
      const tile = page.getByTestId('mode-grid').locator('[data-mode-tile="' + id + '"]');
      const available = lesson.modes.find((mode) => mode.id === id);
      if (available) {
        await expect(tile).toHaveAttribute('data-mode-status', 'available');
        await expect(tile.getByRole('link')).toHaveAttribute('href', available.href);
        expect((await page.request.get(available.href)).status(), available.href).toBe(200);
        await expect(tile.getByText('coming soon')).toHaveCount(0);
      } else {
        await expect(tile).toHaveAttribute('data-mode-status', 'coming-soon');
        await expect(tile.getByRole('link')).toHaveCount(0);
        await expect(tile.getByText('coming soon', { exact: true })).toBeVisible();
        await expect(tile.getByRole('heading', { level: 3 })).toBeVisible();
        const info = tile.getByRole('button', { name: /^More about / });
        await info.focus();
        await expect(info).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(info).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(info).toHaveAttribute('aria-expanded', 'false');
      }
    }
  });
}

for (const theme of ['light', 'dark'] as const) {
  test('lesson modes are accessible in ' + theme + ' at phone, tablet and desktop sizes', async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/learn/study-skills');
      await expect(page.getByTestId('mode-grid').locator('[data-mode-tile]')).toHaveCount(SHOWN_HUB_ORDER.length);
      expect(await page.evaluate(() =>
        document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => v.id + ': ' + v.help), theme + ' ' + width).toEqual([]);
    }
  });
}
