import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

const surfaces = [
  { name: 'questions', route: '/learn/study-skills/questions', box: '[data-testid=question-surface]' },
  { name: 'math-quiz', route: '/learn/math/math-refresh/practice/quiz', box: '.mb-card' },
] as const;

for (const { name, route, box } of surfaces) {
  for (const [theme, colorScheme] of [['light', 'light'], ['evening', 'dark']] as const) {
    test(`${name} keeps its question layout in ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      // Use a predictable device-local voice so both layouts draw their read-aloud button.
      await page.addInitScript(() => {
        Object.defineProperty(window, 'speechSynthesis', {
          value: new class extends EventTarget {
            getVoices() {
              return [{ name: 'Sample English', lang: 'en-US', localService: true, default: true }];
            }
            speak() {}
            cancel() {}
          }(),
        });
      });
      await page.goto(route);
      await expect(page.getByTestId('board-paper')).toBeAttached();
      await expect(page.getByTestId('read-aloud')).toBeVisible();
      await expect(page.locator(box)).toHaveScreenshot(`${name}-${theme}.png`);
    });
  }
}

for (const [theme, colorScheme] of [['light', 'light'], ['evening', 'dark']] as const) {
  test(`page action row keeps its layout in ${theme}`, async ({ page, browserName }) => {
    // The whole-question pictures above already hold this row in every browser; this close-up proves the move changed nothing.
    test.skip(browserName !== 'chromium', 'the questions pictures cover this row in WebKit and Firefox');
    await page.emulateMedia({ colorScheme });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'speechSynthesis', {
        value: new class extends EventTarget {
          getVoices() {
            return [{ name: 'Sample English', lang: 'en-US', localService: true, default: true }];
          }
          speak() {}
          cancel() {}
        }(),
      });
    });
    await page.goto('/learn/study-skills/questions');
    const actions = page.getByTestId('question-actions');
    await expect(actions.getByTestId('read-aloud')).toBeVisible();
    await expect(actions).toHaveScreenshot(`page-actions-${theme}.png`);
  });
}
