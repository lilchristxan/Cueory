import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import data from '../../content/breaks/ideas.json' with { type: 'json' };
import { SIGNUP_POPUP_STORAGE_KEY } from '../../src/scripts/signuppopup';
import { VISIT_STORAGE_KEY } from '../../src/islands/stickynotekeys';
import { keepSkyStill } from './clock';

// The glove note's "break idea" link opens the drum over the current page instead of leaving it (src/scripts/breakoverlay.ts).
const MINUTE = 60 * 1000;
const START = Date.parse('2026-11-24T12:00:00Z');
const texts = data.ideas.map(idea => idea.text);
const note = (page: Page) => page.getByTestId('glove-note');
const overlay = (page: Page) => page.getByTestId('break-overlay');
const live = (page: Page) => overlay(page).getByTestId('break-drum-live');

test.use({ serviceWorkers: 'block' });

/** Opens a page (the home page unless told), does what `first` says on it, remembers a focused link, and jumps 30 minutes so the glove note shows. */
async function withNote(page: Page, path = '/', first?: () => Promise<void>): Promise<string> {
  await keepSkyStill(page);
  await page.clock.install({ time: new Date(START) });
  await page.addInitScript((key) => {
    try {
      if (sessionStorage.getItem('test-seeded')) return;
      sessionStorage.setItem('test-seeded', '1');
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem(key, String(Date.now()));
    } catch {
      // The page also works without storage.
    }
  }, SIGNUP_POPUP_STORAGE_KEY);
  await page.goto(path);
  await page.waitForFunction((key) => sessionStorage.getItem(key) !== null, VISIT_STORAGE_KEY);
  await first?.();
  const before = page.locator('main a[href]').first();
  await before.focus();
  const href = (await before.getAttribute('href'))!;
  await page.clock.fastForward(31 * MINUTE);
  for (let step = 0; step < 32 && !(await note(page).count()); step += 1) {
    await page.clock.runFor(2_000);
    await page.waitForTimeout(250);
  }
  await expect(note(page)).toBeVisible();
  return href;
}

const openOverlay = async (page: Page) => {
  await note(page).getByRole('link').click();
  await expect(overlay(page)).toBeVisible();
};

test('break idea opens the drum over the page, spins by itself and Escape returns focus', async ({ page }) => {
  const href = await withNote(page);
  const url = page.url();
  await openOverlay(page);
  expect(page.url()).toBe(url);
  await expect(page.getByTestId('break-drum')).toHaveAttribute('data-spinning', 'true');
  await page.clock.runFor(6_000);
  await expect(live(page)).not.toHaveText('');
  const shown = (await live(page).textContent())!.replace('your break idea: ', '');
  expect(texts).toContain(shown);
  await page.keyboard.press('Escape');
  await expect(overlay(page)).toHaveCount(0);
  expect(page.url()).toBe(url);
  await expect(page.locator(`main a[href="${href}"]`).first()).toBeFocused();
});

test('the X and a backdrop click close it, and spin again works', async ({ page }) => {
  await withNote(page);
  await openOverlay(page);
  await page.clock.runFor(6_000);
  await expect(live(page)).not.toHaveText('');
  await overlay(page).getByRole('button', { name: 'Spin', exact: true }).click();
  await page.clock.runFor(6_000);
  await expect(live(page)).not.toHaveText('');
  await overlay(page).getByRole('button', { name: 'Close' }).click();
  await expect(overlay(page)).toHaveCount(0);
});

test('a click on the dimmed edge closes it', async ({ page }) => {
  await withNote(page);
  await openOverlay(page);
  await overlay(page).click({ position: { x: 2, y: 2 } });
  await expect(overlay(page)).toHaveCount(0);
});

test('while the drum is open, keys never act on the Label it card behind it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withNote(page, '/learn/study-skills/label-it', () => page.getByRole('button', { name: 'Study', exact: true }).click());
  const review = page.getByTestId('review');
  await openOverlay(page);
  // A click on the drum's plain text leaves the focus on the page itself, not in the dialog.
  await overlay(page).locator('.brk-viewport').click();
  await page.keyboard.press('Enter');
  await page.keyboard.press(' ');
  await expect(review).toHaveAttribute('data-side', 'front');
  await page.keyboard.press('Escape');
  await expect(overlay(page)).toHaveCount(0);
  // With the drum closed the keys work again.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(' ');
  await expect(review).toHaveAttribute('data-side', 'back');
  await expect(page.getByTestId('review-count')).toContainText('1 of 4');
});

test('reduced motion shows the idea at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withNote(page);
  await openOverlay(page);
  await expect(live(page)).not.toHaveText('');
  await expect(page.getByTestId('break-drum')).toHaveAttribute('data-spinning', 'false');
});

test('the open dialog has no accessibility violations', async ({ page }) => {
  await withNote(page);
  await openOverlay(page);
  await page.clock.runFor(6_000);
  await expect(live(page)).not.toHaveText('');
  const results = await new AxeBuilder({ page }).include('[data-testid="break-overlay"]').analyze();
  expect(results.violations).toEqual([]);
});

test('the link keeps its /breaks address for other ways of following it', async ({ page }) => {
  await withNote(page);
  await expect(note(page).getByRole('link')).toHaveAttribute('href', '/breaks');
});
