import type { Page } from '@playwright/test';

/**
 * On a phone (below 640 px) the board's redo, zoom, clear and tachyyy buttons are in the dock's "More tools" popover.
 * Call this before using one of them: it opens the popover where it exists and is closed, and does nothing on wider screens.
 */
export async function openMoreTools(page: Page) {
  const button = page.getByTestId('more-tools');
  if ((await button.isVisible()) && (await button.getAttribute('aria-expanded')) === 'false') await button.click();
}
