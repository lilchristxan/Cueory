import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const route = '/preview/course-map';

test('course map preview: units, scenarios, keyboard and accessibility', async ({ page }) => {
  test.slow();
  await page.goto(route);
  await expect(page.getByRole('heading', { level: 1, name: 'the med-surg i course map — sample progress' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
  await expect(page.getByTestId('sample-banner')).toHaveText('preview with sample progress — real progress saves once accounts store it');
  const root = page.getByTestId('course-map-preview');
  await expect(page.locator('astro-island').filter({ has: root })).not.toHaveAttribute('ssr', '');
  await expect(page.getByTestId('open-note')).toHaveText('sample: these lessons are treated as open for this preview');
  await expect(root.getByText('the order is a recommendation — nothing is locked')).toBeVisible();
  await expect(root.getByTestId('unit')).toHaveCount(19);

  const title = root.getByTestId('next-title');
  const seen = new Set<string>([(await title.textContent()) ?? '']);
  for (const name of ['midway with a review due', 'most of unit 1 done']) {
    const button = root.getByRole('button', { name, exact: true });
    const bounds = await button.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    seen.add((await title.textContent()) ?? '');
  }
  expect(seen.size).toBe(3);

  const summary = root.getByTestId('unit').nth(1).locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(root.getByTestId('unit').nth(1).locator('details')).toHaveAttribute('open', '');
  await expect(root.getByTestId('unit').nth(1).getByTestId('lesson').first()).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
});
