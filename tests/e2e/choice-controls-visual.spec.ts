import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

const surfaces = [
  { name: 'questions', route: '/learn/study-skills/questions', choices: '[data-testid=question-surface] fieldset', crossOut: 'cross-out' },
  { name: 'fill-in', route: '/learn/study-skills/fill-in', choices: '[role=radiogroup]', crossOut: 'cross-out' },
  { name: 'math-quiz', route: '/learn/math/math-refresh/practice/quiz', choices: '[data-testid=choices]', crossOut: 'strike-1' },
  { name: 'math-safety', route: '/learn/math/math-refresh/practice/is-this-safe', choices: '[data-testid=choices]', crossOut: 'strike-1' },
] as const;

for (const { name, route, choices, crossOut } of surfaces) {
  for (const [theme, colorScheme] of [['light', 'light'], ['evening', 'dark']] as const) {
    test(`${name} keeps its crossed-out choice in ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(route);
      await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
      const group = page.locator(choices);
      const strike = group.getByTestId(crossOut).first();
      await expect(strike).toHaveAttribute('aria-pressed', 'false');
      await strike.press('Shift+Digit1');
      await expect(strike).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Tab');
      await expect(name === 'questions' ? page.getByTestId('question-surface') : group).toHaveScreenshot(`${name}-${theme}-crossed-out.png`);
      await strike.click();
      await expect(strike).toHaveAttribute('aria-pressed', 'false');
    });
  }
}
