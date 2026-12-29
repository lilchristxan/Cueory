import { expect, test } from '@playwright/test';

test.use({ reducedMotion: 'reduce' });

const speakers = [
  { name: 'cards', route: '/learn/study-skills/cards', id: 'speak-button' },
  { name: 'questions', route: '/learn/study-skills/questions', id: 'read-aloud' },
  { name: 'math', route: '/learn/math/math-refresh/practice/quiz', id: 'read-aloud' },
] as const;

for (const { name, route, id } of speakers) {
  for (const [theme, colorScheme] of [['light', 'light'], ['evening', 'dark']] as const) {
    test(`${name} keeps its read-aloud button in ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.addInitScript(() => {
        Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class {} });
        Object.defineProperty(window, 'speechSynthesis', {
          value: new class extends EventTarget {
            getVoices() {
              return [{ name: 'Sample English', lang: 'en-US', localService: true, default: true, voiceURI: 'sample' }];
            }
            speak() {}
            cancel() {}
          }(),
        });
      });
      await page.goto(route);
      const button = page.getByTestId(id);
      await expect(button).toBeVisible();
      const size = await button.boundingBox();
      expect(size?.width).toBeGreaterThanOrEqual(44);
      expect(size?.height).toBeGreaterThanOrEqual(44);
      await expect(button).toHaveScreenshot(`${name}-${theme}-idle.png`);
      await button.press('Enter');
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(button).toHaveScreenshot(`${name}-${theme}-playing.png`);
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'false');
    });
  }
}
