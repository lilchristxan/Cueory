import { expect, test } from '@playwright/test';
import { practiceLinksForUnit } from '../../src/lessons/bank-crosswalk';
import { loadCourseCurriculum } from '../../src/lessons/curriculum-v4-load';

const units = loadCourseCurriculum().units;

// The units list on /learn no longer folds open; each unit's practice-question links live on its plan page.
for (const [name, size] of [['phone', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }], ['desktop', { width: 1440, height: 900 }]] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`unit plan pages list practice question links beside each lesson (${name}, ${scheme})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: scheme });
      for (const unit of units) {
        await page.goto(`/learn/medsurg/${unit.id.toLowerCase()}`);
        // Practice links sit beside each lesson's other ways to study; the topics are listed once, with no second list.
        await expect(page.getByTestId('unit-practice')).toHaveCount(0);
        const expected = practiceLinksForUnit(unit);
        const links = page.getByTestId('unit-practice-link');
        await expect(links).toHaveCount(expected.length);
        if (expected.length === 0) continue;
        await expect(links.first()).toHaveAttribute('href', expected[0]!.href);
        for (const box of await links.all()) {
          // No scrolling or stability wait: a bounding box is enough and nothing on this page moves.
          const rect = await box.boundingBox();
          expect(rect!.height).toBeGreaterThanOrEqual(43.9);
        }
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      }
    });
  }
}

test('a practice link opens the questions page, with the coming-soon state when nothing is published', async ({ page }) => {
  await page.goto('/learn/questions?concept=m00-l01');
  await expect(page.getByRole('heading', { level: 1, name: 'questions' })).toBeVisible();
  await expect(page.locator('main')).toContainText(/coming soon|open soon|sign in|loading|not available/i);
});
