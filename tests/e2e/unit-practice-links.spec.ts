import { expect, test } from '@playwright/test';
import { practiceLinksForUnit } from '../../src/lessons/bank-crosswalk';
import { loadCourseCurriculum } from '../../src/lessons/curriculum-v4-load';

const units = loadCourseCurriculum().units;

for (const [name, size] of [['phone', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }], ['desktop', { width: 1440, height: 900 }]] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`unit cards list practice question links (${name}, ${scheme})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/learn');
      for (const unit of units) {
        const card = page.locator(`main [data-unit-id="${unit.id}"]`);
        const toggle = card.getByRole('button', { name: `Topics of ${unit.title}` });
        if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
        const links = card.getByTestId('unit-practice').getByRole('link');
        const expected = practiceLinksForUnit(unit);
        await expect(links).toHaveCount(expected.length);
        await expect(links.first()).toHaveAttribute('href', expected[0]!.href);
        for (const box of await links.all()) {
          await box.scrollIntoViewIfNeeded();
          const rect = await box.boundingBox();
          expect(rect!.height).toBeGreaterThanOrEqual(43.9);
        }
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
}

test('a practice link opens the questions page, with the coming-soon state when nothing is published', async ({ page }) => {
  await page.goto('/learn/questions?concept=m00-l01');
  await expect(page.getByRole('heading', { level: 1, name: 'questions' })).toBeVisible();
  await expect(page.locator('main')).toContainText(/coming soon|open soon|sign in|loading|not available/i);
});
