import { expect, type Page } from '@playwright/test';

/**
 * The lab keeps its side panels and the "more" drawer closed below the desktop width, and the "more" drawer closed at
 * every width. Tests that use what is inside them open them first, the way a student would: with the buttons.
 * Safe to call when the lab did not open (the 3D-unavailable text route): it then does nothing.
 */
export async function openLabPanels(page: Page): Promise<void> {
  const stage = page.getByTestId('anatomy-stage');
  await stage.or(page.getByRole('alert')).first().waitFor({ timeout: 20_000 });
  if ((await stage.count()) === 0) return;
  const dock = page.getByRole('group', { name: 'panels' });
  for (const name of ['controls', 'body systems']) {
    const button = dock.getByRole('button', { name, exact: true });
    if ((await button.isVisible()) && (await button.getAttribute('aria-expanded')) === 'false') await button.click();
  }
  await expandBodySystem(page);
  const more = page.getByRole('button', { name: 'more', exact: true });
  if ((await more.getAttribute('aria-expanded')) === 'false') await more.click();
  // Opening a lab puts focus on the 3D view; the clicks above moved it, so put it back for the test that follows.
  await page.locator('canvas').first().focus();
}

/** The body systems tree opens collapsed (only the organ systems show): open the current system and all its groups. */
export async function expandBodySystem(page: Page): Promise<void> {
  const current = page.locator('.lab-level-1 button[aria-pressed="true"]').first();
  if ((await current.count()) > 0 && (await current.isVisible()) && (await current.getAttribute('aria-expanded')) === 'false') await current.click();
  const openAll = page.getByTestId('anatomy-fold-all');
  if ((await openAll.count()) > 0 && (await openAll.isVisible())) {
    // The button waits for the model (it is disabled until then).
    await expect(openAll).toBeEnabled({ timeout: 25_000 });
    if ((await openAll.innerText()).includes('open all')) await openAll.dispatchEvent('click');
  }
}
