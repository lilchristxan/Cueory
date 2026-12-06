import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';

const sample = async (page: Page) => (await page.request.get('/preview/pre-test/sample.json')).json() as Promise<{ items: { id: string; prompt: string; choices: string[]; answer: number }[] }>;

/** A tap on a touch device, a click elsewhere. */
async function tap(page: Page, target: Locator) {
  if (await page.evaluate(() => 'ontouchstart' in window)) await target.tap(); else await target.click();
}

/** Answers the question on screen: right or wrong, by keyboard or by tap. */
async function answer(page: Page, right: boolean, how: 'tap' | 'keys', items: Awaited<ReturnType<typeof sample>>['items']) {
  const prompt = (await page.getByTestId('pretest-question').locator('legend').innerText()).trim();
  const item = items.find((entry) => entry.prompt === prompt)!;
  const index = right ? item.answer : (item.answer + 1) % item.choices.length;
  const group = page.getByTestId('pretest-question');
  const radio = group.getByRole('radio').nth(index);
  if (how === 'tap') await tap(page, group.locator('label').nth(index));
  else { await group.getByRole('radio').first().focus(); for (let i = 0; i < index; i++) await page.keyboard.press('ArrowDown'); if (index === 0) await page.keyboard.press('Space'); }
  await expect(radio).toBeChecked();
}

for (const project of ['phone', 'desktop'] as const) {
  test.describe(`pre-test on ${project}`, () => {
    test.beforeEach(async ({ page }, info) => {
      test.skip(info.project.name !== project);
      await markPanelsSeen(page);
    });

    test('start, stop and resume, finish, results, bar, retake, axe', async ({ page }) => {
      const { items } = await sample(page);
      await page.goto('/preview/pre-test');
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.getByTestId('pretest-sample-note')).toBeVisible();
      await expect(page.getByTestId('pretest-entry')).toContainText('no timer');
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
      await page.getByRole('button', { name: 'Take the pre-test' }).click();
      await expect(page.getByTestId('pretest-count')).toHaveText('Question 1 of 16');
      await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);

      // Question 1 by keyboard, question 2 by tap; no right or wrong is shown while testing.
      await answer(page, true, 'keys', items);
      await page.keyboard.press('Tab'); // out of the radios
      await page.getByRole('button', { name: 'Next' }).press('Enter');
      await expect(page.getByTestId('pretest-count')).toHaveText('Question 2 of 16');
      await expect(page.getByText(/correct|incorrect|wrong/i)).toHaveCount(0);
      await answer(page, true, 'tap', items);
      for (const target of [page.getByRole('button', { name: 'Next' }), page.getByRole('button', { name: 'Stop for now' })]) {
        const box = (await target.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
      }
      await tap(page, page.getByRole('button', { name: 'Next' }));
      await page.getByRole('button', { name: 'Stop for now' }).click();
      await expect(page.getByTestId('pretest-stopped')).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem('cueory-adaptive'))).toBeNull();

      await page.reload();
      await expect(page.getByTestId('pretest-resume')).toHaveText('Saved: question 3 of 16.');
      await page.getByRole('button', { name: 'Continue the pre-test' }).click();
      await expect(page.getByTestId('pretest-count')).toHaveText('Question 3 of 16');

      // Finish: topic "spot" all right, topic "pack" with misses.
      const spot = new Set(items.filter((i) => i.id.includes('-spot-')).map((i) => i.prompt));
      for (let n = 3; n <= 16; n++) {
        const prompt = (await page.getByTestId('pretest-question').locator('legend').innerText()).trim();
        await answer(page, spot.has(prompt), 'tap', items);
        await tap(page, page.getByRole('button', { name: n === 16 ? 'See results' : 'Next' }));
      }
      const results = page.getByTestId('pretest-results');
      await expect(results).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
      await expect(results.locator('[data-verdict="solid"]')).toContainText('Already solid. You can skip this one.');
      await expect(results.locator('[data-verdict="learn"]')).toContainText('Worth learning');
      // Not colour alone: a word, a different mark and a different border style.
      await expect(results.locator('[data-verdict="solid"]')).toContainText('✓');
      await expect(results.locator('[data-verdict="learn"]')).toContainText('→');
      expect(await results.locator('[data-verdict="solid"]').evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid');
      expect(await results.locator('[data-verdict="learn"]').evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');
      await expect(page.getByTestId('pretest-primary')).toHaveText(/^Start with /);
      await expect(page.getByTestId('pretest-review-all')).toHaveText('Review everything anyway');
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
      for (const id of ['pretest-primary', 'pretest-review-all', 'pretest-retake']) {
        expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }

      // The answers are now ordinary adaptive events at the pre-test activity; the bar reads the same record.
      const saved = JSON.parse((await page.evaluate(() => localStorage.getItem('cueory-adaptive')))!);
      expect(saved.events).toHaveLength(16);
      expect(saved.events.every((e: { activity: string; course: string }) => e.activity === 'pretest' && e.course === 'sample-picnic')).toBe(true);
      await expect(page.getByTestId('unit-bar-text')).toHaveText('Shown so far in this unit: 0%');

      // Results survive a reload, then a retake starts a new sitting on questions not seen before.
      await page.reload();
      await expect(page.getByTestId('pretest-results')).toBeVisible();
      await page.getByTestId('pretest-retake').click();
      await expect(page.getByTestId('pretest-count')).toHaveText('Question 1 of 16');
    });

    test('fits at 320 wide and says so plainly when there are too few questions', async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto('/preview/pre-test');
      await page.getByRole('button', { name: 'Take the pre-test' }).click();
      await expect(page.getByTestId('pretest-count')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      await page.goto('/preview/pre-test?sample=thin');
      await expect(page.getByTestId('pretest-thin')).toContainText('Not enough questions yet for a pre-test here.');
      await expect(page.getByRole('button', { name: 'Take the pre-test' })).toHaveCount(0);
      expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    });
  });
}
