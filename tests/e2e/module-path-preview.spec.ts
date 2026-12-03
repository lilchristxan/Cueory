import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('module path preview', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('steps through the labeled sample to complete, keyboard first, and passes axe', async ({ page }) => {
    await page.goto('/preview/module-path');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByText('Sample', { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId('current-stage')).toHaveText('stage: input');
    await expect(page.getByRole('button', { name: 'back' })).toBeDisabled();

    // Keyboard: focus next and press Enter.
    const next = page.getByRole('button', { name: 'next' });
    await next.focus();
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('did')).toContainText('video');
    // Pressing next with the keyboard leaves focus on next, so the next press needs no Shift+Tab, and the change is announced.
    await expect(next).toBeFocused();
    await expect(page.getByTestId('step-announcement')).toContainText('step 2 of');
    await page.keyboard.press('Enter');
    await expect(next).toBeFocused();
    await expect(page.getByTestId('step-announcement')).toContainText('step 3 of');
    await page.getByRole('button', { name: 'back' }).click();
    await page.getByRole('button', { name: 'back' }).click();
    await next.focus();
    await page.keyboard.press('Enter');
    const box = await next.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);

    const stages = new Set<string>();
    let guard = 0;
    while (await next.isEnabled() && guard++ < 400) {
      stages.add(await page.getByTestId('current-stage').innerText());
      if ((await page.getByTestId('current-stage').innerText()).includes('ready')) {
        await expect(page.getByTestId('next-words')).toContainText('ready for the practice test');
        await expect(page.getByTestId('moments')).toContainText('Set finished');
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(results.violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      }
      await next.click();
    }
    await expect(page.getByTestId('current-stage')).toHaveText('stage: complete');
    expect([...stages].some((s) => s.includes('going deeper'))).toBe(true);
    await page.getByRole('button', { name: 'start over' }).click();
    await expect(page.getByTestId('current-stage')).toHaveText('stage: input');
  });
});
