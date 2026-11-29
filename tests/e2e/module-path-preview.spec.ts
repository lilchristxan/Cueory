import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

type Item = { prompt: string; choices: string[]; answer: number };
const sample = JSON.parse(readFileSync('content/samples/preview/picnic-module.json', 'utf8')) as { items: Item[] };
const rightChoice = (prompt: string): string => {
  const item = sample.items.find((candidate) => candidate.prompt === prompt)!;
  return item.choices[item.answer]!;
};

test.describe('module path preview', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('walks the labeled sample to the ready stage with real answers, keyboard first, and passes axe', async ({ page }) => {
    await page.goto('/preview/module-path');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByText('sample', { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId('current-stage')).toHaveText('stage: input');

    // Keyboard: Tab to the first button and press Enter.
    const watched = page.getByRole('button', { name: 'mark the sample video as watched' });
    await watched.focus();
    await expect(watched).toBeFocused();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'mark the sample reading as read' }).click();
    await expect(page.getByTestId('current-stage')).toHaveText('stage: practice');

    let guard = 0;
    while (!(await page.getByTestId('current-stage').innerText()).includes('ready') && guard++ < 80) {
      const prompt = await page.locator('[data-testid="sample-item"] legend').innerText();
      const choice = page.getByTestId('choice').filter({ hasText: rightChoice(prompt) }).first();
      const box = await choice.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      await choice.click();
    }
    await expect(page.getByTestId('current-stage')).toHaveText('stage: ready');
    await expect(page.getByTestId('next-words')).toContainText('ready for the practice test');
    await expect(page.getByTestId('moments')).toContainText('Set finished');
    await expect(page.getByTestId('levels-spot')).toContainText('sufficient');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations).toEqual([]);

    // The optional deeper stage and the exam can be reached from ready.
    await page.getByRole('button', { name: 'go deeper first (optional)' }).click();
    await expect(page.getByTestId('current-stage')).toHaveText('stage: going deeper');
  });
});
