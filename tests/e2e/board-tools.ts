import { expect, type Page } from '@playwright/test';

/**
 * On a phone (below 640 px) the board's redo, zoom, clear and tachyyy buttons are in the dock's "More tools" popover.
 * Call this before using one of them: it opens the popover where it exists and is closed, and does nothing on wider screens.
 */
export async function openMoreTools(page: Page) {
  const button = page.getByTestId('more-tools');
  if ((await button.isVisible()) && (await button.getAttribute('aria-expanded')) === 'false') await button.click();
}

const isPhone = (page: Page) => page.viewportSize()!.width < 640;

/** Opens the phone "More" menu and waits for it to be open. */
async function openMenu(page: Page) {
  const more = page.getByTestId('practice-more');
  await more.click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  return page.getByTestId('practice-more-list');
}

/** Hide or show the board tools: the eye button, or on a phone the More menu's item (found by its accessible name). */
export async function toggleTools(page: Page) {
  if (isPhone(page)) {
    const list = await openMenu(page);
    await list.getByRole('button', { name: /^(Hide|Show) the tools$/ }).click();
    await expect(page.getByTestId('practice-more')).toHaveAttribute('aria-expanded', 'false');
  } else {
    await page.getByTestId('focus').click();
  }
}

/** Turn the tachyyy stopwatch on or off: its button, or on a phone the More menu's "Tachyyy mode" item. */
export async function toggleRace(page: Page) {
  if (isPhone(page)) {
    const list = await openMenu(page);
    await list.getByRole('button', { name: 'Tachyyy mode', exact: true }).click();
    await expect(page.getByTestId('practice-more')).toHaveAttribute('aria-expanded', 'false');
  } else {
    await page.getByTestId('tachyyy-button').click();
  }
}

/** Phone only: open the More menu, assert the named item is there (and its aria-pressed when given), then close it. */
export async function expectMenuItem(page: Page, name: string, pressed?: boolean) {
  const list = await openMenu(page);
  const item = list.getByRole('button', { name, exact: true });
  await expect(item).toBeVisible();
  if (pressed !== undefined) await expect(item).toHaveAttribute('aria-pressed', String(pressed));
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('practice-more')).toHaveAttribute('aria-expanded', 'false');
}

/** Opens the drawing tools bar (the round pencil button, or the dock's button on a tablet or phone) unless it is already open. */
export async function openTools(page: Page) {
  const bar = page.getByTestId('tools-bar');
  if (await bar.count()) return;
  // The board's layers load lazily: wait for whichever opener this screen shows (never test visibility before it is there).
  const opener = page.locator('[data-testid="tools-open"]:visible, [data-testid="tools-open-dock"]:visible').first();
  await opener.click();
  await expect(bar).toBeVisible();
}

/** Opens the bar and taps one of its tools: pen, hi, shape, select or eraser. */
export async function pickTool(page: Page, id: 'pen' | 'hi' | 'shape' | 'text' | 'select' | 'eraser') {
  await openTools(page);
  await page.getByTestId(`tool-${id}`).click();
}
