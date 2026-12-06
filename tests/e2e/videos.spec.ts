import { expect, test } from '@playwright/test';

test.describe('videos page', () => {
  test('lists social links and filters sections', async ({ page }) => {
    await page.goto('/videos');
    await expect(page.getByRole('heading', { level: 1, name: 'Videos' })).toBeVisible();
    const social = page.getByRole('region', { name: 'Social' });
    await expect(social.getByRole('link')).toHaveCount(3);
    for (const link of await social.getByRole('link').all()) {
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', /noopener/);
    }
    await page.getByRole('button', { name: 'Lessons' }).click();
    await expect(social).toBeHidden();
    await page.getByRole('button', { name: 'All' }).click();
    await expect(social).toBeVisible();
    expect(await page.locator('iframe').count()).toBe(0);
  });
});
