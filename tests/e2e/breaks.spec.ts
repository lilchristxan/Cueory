import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import data from '../../content/breaks/ideas.json' with { type: 'json' };

const spin = (page: Page) => page.getByRole('button', { name: 'Spin', exact: true });
const expectedIdeas = data.ideas.map(idea => idea.text);

async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeEnabled();
  for (let step = 0; step < 40; step++) {
    if (await target.evaluate(element => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

test('the page is full screen: only the back button, the drum and Spin', async ({ page }) => {
  await page.goto('/breaks');
  await expect(page).toHaveTitle('break ideas · cueory');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  await expect(page.locator('main')).not.toHaveAttribute('data-pagefind-body');
  await expect(page.locator('header, footer')).toHaveCount(0);
  await expect(page.getByText("we're still building")).toHaveCount(0);
  await expect(page.getByText('sample ideas')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'all the ideas' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Back', exact: true })).toHaveAttribute('href', '/');
  await expect(spin(page)).toBeVisible();
});

for (const width of [320, 390, 820, 1440]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`${width}px ${colorScheme}: readable cards, touch targets and axe after spinning`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/breaks');
      await expect(spin(page)).toBeEnabled();
      await spin(page).click();
      await expect(page.getByTestId('break-drum-live')).not.toHaveText('', { timeout: 8000 });
      await expect(page.locator('.brk-panel')).toHaveCount(20);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const control of [spin(page), page.getByRole('link', { name: 'Back', exact: true })]) {
        const box = await control.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(await control.evaluate(element => getComputedStyle(element).transitionDuration.split(',')
          .every(value => parseFloat(value) <= 0.01))).toBe(true);
      }
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations).toEqual([]);
    });
  }
}

test('the drum holds every idea before JavaScript and Spin stays disabled', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await page.goto('/breaks');
    await expect(page.locator('.brk-panel')).toHaveText(expectedIdeas);
    await expect(spin(page)).toBeDisabled();
  } finally {
    await context.close();
  }
});

test('Back returns to the page the student came from, or goes to home when opened directly', async ({ page }) => {
  await page.goto('/privacy');
  await page.evaluate(() => { const a = document.createElement('a'); a.href = '/breaks'; a.id = 'to-breaks'; a.textContent = 'x'; document.body.append(a); });
  await page.locator('#to-breaks').click();
  await expect(page).toHaveURL(/\/breaks$/);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/privacy$/);

  await page.goto('/about');
  await page.goto('/breaks', { waitUntil: 'domcontentloaded' });
  const direct = await page.context().newPage();
  await direct.goto('/breaks');
  await direct.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(direct).toHaveURL(/\/$/);
});
