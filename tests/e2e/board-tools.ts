import type { Page } from '@playwright/test';

/**
 * On a phone (below 640 px) the board's redo, zoom, clear and tachyyy buttons are in the dock's "More tools" popover.
 * Call this before using one of them: it opens the popover where it exists and is closed, and does nothing on wider screens.
 */
export async function openMoreTools(page: Page) {
  const button = page.getByTestId('more-tools');
  if ((await button.isVisible()) && (await button.getAttribute('aria-expanded')) === 'false') await button.click();
}

/** True where the top bar's eye and tachyyy buttons live in the phone "More" menu (the buttons themselves are hidden). */
async function inPhoneMenu(page: Page) {
  return (await page.getByTestId('practice-more').isVisible()) && !(await page.getByTestId('focus').first().isVisible());
}

/** Hide or show the board tools: the eye button, or the phone "More" menu's item. */
export async function toggleTools(page: Page) {
  if (await inPhoneMenu(page)) {
    await page.getByTestId('practice-more').click();
    await page.getByTestId('practice-more-focus').click();
  } else {
    await page.getByTestId('focus').click();
  }
}

/** Turn the tachyyy stopwatch on or off: its button, or the phone "More" menu's item. */
export async function toggleRace(page: Page) {
  if (await inPhoneMenu(page)) {
    await page.getByTestId('practice-more').click();
    await page.getByTestId('practice-more-race').click();
  } else {
    await page.getByTestId('tachyyy-button').click();
  }
}
