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
  const more = page.getByRole('button', { name: 'settings', exact: true });
  if ((await more.getAttribute('aria-expanded')) === 'false') await more.click();
  // Opening a lab puts focus on the 3D view; the clicks above moved it, so put it back for the test that follows.
  await page.locator('canvas').first().focus();
}

/** The body systems tree opens collapsed (only the organ systems show): open the current system and all its groups. */
export async function expandBodySystem(page: Page): Promise<void> {
  const current = page.locator('.lab-level-1 button[aria-pressed="true"]').first();
  if ((await current.count()) > 0 && (await current.isVisible()) && (await current.getAttribute('aria-expanded')) === 'false') await current.click();
  const openAll = page.getByTestId('anatomy-fold-all');
  // The button stays disabled until the model is ready. Tests that open the panels while a model is still pending or
  // has failed must not wait for it, so only press it when it can be pressed now.
  if ((await openAll.count()) > 0 && (await openAll.isVisible()) && (await openAll.isEnabled())) {
    if ((await openAll.innerText()).includes('open all')) await openAll.dispatchEvent('click');
  }
}

/**
 * The search box lives behind the round search button and closes when it loses focus. This is the same locator, except
 * that fill, focus and press open the search first, the way a student would.
 */
export function searchField(page: Page) {
  const field = page.getByRole('searchbox', { name: 'find a structure' });
  const open = async () => {
    if (!(await field.isVisible())) await page.getByRole('button', { name: 'search', exact: true }).click();
  };
  return new Proxy(field, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      if (prop === 'fill' || prop === 'focus' || prop === 'press') {
        return async (...args: unknown[]) => {
          await open();
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** For tests that opened the panels while the model was still pending or failed: once it is ready, open the groups. */
export async function expandBodySystemWhenReady(page: Page): Promise<void> {
  await expect(page.getByTestId('anatomy-fold-all')).toBeEnabled({ timeout: 25_000 });
  await expandBodySystem(page);
}
