import { expect, test } from '@playwright/test';

// Lockdown on the sample pre-test. Full screen is stubbed because headless Chromium may refuse it.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* blocked */ }
    let el: Element | null = null;
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    Object.defineProperty(document, 'fullscreenElement', { get: () => el, configurable: true });
    Element.prototype.requestFullscreen = async function () { el = this; document.dispatchEvent(new Event('fullscreenchange')); };
    Document.prototype.exitFullscreen = async function () { el = null; document.dispatchEvent(new Event('fullscreenchange')); };
  });
});

test('lockdown: toggle with the keyboard, leave, return, and see the count on the results', async ({ page }) => {
  await page.goto('/preview/pre-test');
  const lock = page.getByRole('button', { name: 'Lockdown' });
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await expect(lock).toHaveText('');
  await lock.focus();
  await page.keyboard.press('Enter');
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-lockdown', '');
  await expect(page.getByRole('banner')).toBeHidden();

  await page.getByRole('button', { name: 'Take the pre-test' }).click();
  await expect(page.getByTestId('pretest-question')).toBeVisible();

  // Esc leaves full screen: the test is covered.
  await page.evaluate(() => document.exitFullscreen());
  const back = page.getByRole('button', { name: 'Return to the test' });
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(back).toBeHidden();
  await expect(page.evaluate(() => document.fullscreenElement !== null)).resolves.toBe(true);

  // Copy is blocked while the test is open.
  const blocked = await page.evaluate(() => {
    const event = new Event('copy', { cancelable: true, bubbles: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(blocked).toBe(true);

  // A second trip away, by the window losing focus.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(back).toBeVisible();
  await back.click();

  for (let guard = 0; guard < 40 && !(await page.getByTestId('pretest-results').isVisible()); guard++) {
    await page.locator('input[type=radio]').first().check();
    await page.getByRole('button', { name: /^(Next|See results)$/ }).click();
  }
  await expect(page.getByTestId('lockdown-exits')).toHaveText('Left the test 2 times');
});

test('no Lockdown line on results when it was never used', async ({ page }) => {
  await page.goto('/preview/pre-test');
  await page.getByRole('button', { name: 'Take the pre-test' }).click();
  for (let guard = 0; guard < 40 && !(await page.getByTestId('pretest-results').isVisible()); guard++) {
    await page.locator('input[type=radio]').first().check();
    await page.getByRole('button', { name: /^(Next|See results)$/ }).click();
  }
  await expect(page.getByTestId('lockdown-exits')).toHaveCount(0);
});
