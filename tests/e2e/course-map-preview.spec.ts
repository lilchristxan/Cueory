import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const route = '/preview/course-map';

test('course map preview: units, scenarios, keyboard and accessibility', async ({ page }) => {
  test.slow();
  await page.goto(route);
  await expect(page.getByRole('heading', { level: 1, name: 'Med-surg I course map' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  await expect(page.getByTestId('sample-banner')).toHaveText('Sample progress. Real progress saves once accounts store it.');
  const root = page.getByTestId('course-map-preview');
  await expect(page.locator('astro-island').filter({ has: root })).not.toHaveAttribute('ssr', '');
  await expect(root.getByText('nothing is locked')).toHaveCount(0);
  await expect(root.getByText('or start any of these')).toHaveCount(0);
  await expect(root.getByTestId('unit')).toHaveCount(19);

  const title = root.getByTestId('next-title');
  const seen = new Set<string>([(await title.textContent()) ?? '']);
  for (const name of ['Midway with a review due', 'Most of unit 1 done']) {
    const button = root.getByRole('button', { name, exact: true });
    const bounds = await button.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    seen.add((await title.textContent()) ?? '');
  }
  expect(seen.size).toBe(3);

  // The current unit is open; the other units fold behind one arrow button.
  const toggle = root.getByRole('button', { name: 'Other units' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const bounds = await toggle.boundingBox();
  expect(bounds?.height).toBeGreaterThanOrEqual(44);
  await expect(root.getByTestId('unit').first().getByTestId('lesson').first()).toBeVisible();
  await expect(root.getByTestId('unit').nth(1)).toBeHidden();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const second = root.getByTestId('unit').nth(1);
  await expect(second).toBeVisible();
  await second.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(second.locator('details')).toHaveAttribute('open', '');
  await expect(second.getByTestId('lesson').first()).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});
