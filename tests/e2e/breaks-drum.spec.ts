import { expect, test } from '@playwright/test';
import data from '../../content/breaks/ideas.json' with { type: 'json' };

const texts = data.ideas.map(idea => idea.text);
const spin = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Spin', exact: true });

test('spin announces and shows one of the ideas', async ({ page }) => {
  await page.goto('/breaks');
  await expect(spin(page)).toBeEnabled();
  await spin(page).click();
  await expect(page.getByTestId('break-drum-live')).not.toHaveText('', { timeout: 8000 });
  const live = (await page.getByTestId('break-drum-live').textContent())!;
  const shown = live.replace('your break idea: ', '');
  expect(texts).toContain(shown);
  await expect(page.locator('.brk-panel[data-landed="true"]')).toHaveText(shown);
});

test('keyboard operates spin with a visible focus ring', async ({ page }) => {
  await page.goto('/breaks');
  await expect(spin(page)).toBeEnabled();
  await spin(page).focus();
  expect(await spin(page).evaluate(el => el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth) > 0)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('break-drum-live')).not.toHaveText('', { timeout: 8000 });
});

test('reduced motion jumps to the result without a spin', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/breaks');
  await expect(spin(page)).toBeEnabled();
  await spin(page).click();
  await expect(page.getByTestId('break-drum-live')).not.toHaveText('', { timeout: 1000 });
  await expect(page.getByTestId('break-drum')).toHaveAttribute('data-spinning', 'false');
});
