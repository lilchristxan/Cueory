import { expect, test } from '@playwright/test';

test('the Organizer read-aloud button speaks its sample title and instructions on device', async ({ page }) => {
  await page.addInitScript(() => {
    const record = window as Window & { __spokenText?: string };
    record.__spokenText = '';
    class LocalUtterance {
      text: string;
      lang = '';
      rate = 1;
      voice?: SpeechSynthesisVoice;
      onend?: () => void;
      onerror?: () => void;
      constructor(text: string) { this.text = text; }
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: LocalUtterance });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        getVoices: () => [{ name: 'Local sample voice', lang: 'en-US', localService: true, default: true }],
        speak: (utterance: LocalUtterance) => { record.__spokenText = utterance.text; },
        cancel() {},
        resume() {},
        addEventListener() {},
        removeEventListener() {},
        speaking: false,
        pending: false,
        paused: false,
      },
    });
  });

  await page.goto('/learn/study-skills/organizer');
  const board = page.getByTestId('organizer');
  const title = (await board.locator('h2').textContent())!.trim();
  const readAloud = board.getByRole('button', { name: 'read aloud', exact: true });
  await expect(readAloud).toBeVisible();
  await readAloud.click();
  await expect(readAloud).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => (window as Window & { __spokenText?: string }).__spokenText)).toBe(
    `${title}. pick an item, then a group or the tray. check when you are ready.`,
  );
  await readAloud.click();
  await expect(readAloud).toHaveAttribute('aria-pressed', 'false');
});
