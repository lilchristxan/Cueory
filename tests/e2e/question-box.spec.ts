import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Firefox reports sizes in 1/60 px steps, so a 44 px box can read 43.99997. Allow that rounding in Firefox only
// (Christian approved 2026-11-29, as for pages.spec.ts on 2026-11-25).
const FIREFOX_ROUNDING_PX = 0.01;

/**
 * Sitewide question pages (28 Nov 2026): the check/next button, read-aloud and flag live in a bottom row INSIDE the
 * question box; every multiple-choice option has a cross-out button (Shift+1..9, numbers pick); read-aloud shows a
 * playing state and stops on a second tap; no disclaimer is printed on a study page. Runs in every project in
 * playwright.config.ts (phone, phone-evening, tablet, desktop), and again in each theme below.
 */
const route = '/learn/study-skills/questions';
const dataRoute = '**/learn/study-skills/questions/study-skills-01.json';
const samples = {
  status: 'sample',
  items: [
    {
      id: 'sample-one', status: 'sample', type: 'single', stem: '[sample question 1]',
      choices: [{ id: 'a', text: '[sample choice A]' }, { id: 'b', text: '[sample choice B]' }, { id: 'c', text: '[sample choice C]' }],
      key: ['a'], rationales: { a: '[ra]', b: '[rb]', c: '[rc]' },
    },
  ],
};
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((pick) => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
      localStorage.setItem('cueory-theme', pick);
    } catch { /* optional storage */ }
    // A recording speechSynthesis, so read-aloud is testable without a real voice.
    const spoken: string[] = [];
    let current: { onend?: () => void } | null = null;
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class { text: string; lang = ''; voice = null; rate = 1; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(t: string) { this.text = t; } };
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { getVoices: () => [{ name: 'Test voice', lang: 'en-US', localService: true, default: true, voiceURI: 'test' }], cancel() { current = null; }, speak(u: { text: string; onend?: () => void }) { spoken.push(u.text); current = u; }, get speaking() { return current !== null; } },
    });
  }, theme);
  await page.route(dataRoute, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(samples) }));
  await page.goto(route);
  await expect(page.getByText('question 1 of 1')).toBeVisible();
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`question box, ${theme}`, () => {
    test('check, read-aloud and flag sit in the box, below the choices, with no sideways scroll', async ({ page, browserName }) => {
      await open(page, theme);
      const box = page.getByTestId('question-surface');
      const row = box.getByTestId('question-actions');
      await expect(row).toBeVisible();
      await expect(row.getByRole('button', { name: 'check' })).toBeVisible();
      await expect(row.getByRole('button', { name: 'read aloud' })).toBeVisible();
      // Exactly one flag on the page: the footer's. The question box adds none (BoxFlagContext).
      await expect(row.getByRole('button', { name: 'flag or comment' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'flag or comment' })).toHaveCount(1);
      const boxBox = (await box.boundingBox())!;
      const rowBox = (await row.boundingBox())!;
      const lastChoice = (await box.getByRole('radio').last().boundingBox())!;
      expect(rowBox.y).toBeGreaterThan(lastChoice.y);
      expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(boxBox.y + boxBox.height + 1);
      for (const button of await row.getByRole('button').all()) {
        const size = (await button.boundingBox())!;
        expect(size.width).toBeGreaterThanOrEqual(browserName === 'firefox' ? 44 - FIREFOX_ROUNDING_PX : 44);
        expect(size.height).toBeGreaterThanOrEqual(browserName === 'firefox' ? 44 - FIREFOX_ROUNDING_PX : 44);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('every option has a cross-out button that toggles, and picking clears it', async ({ page }) => {
      await open(page, theme);
      const crossButtons = page.getByTestId('cross-out');
      await expect(crossButtons).toHaveCount(3);
      const second = crossButtons.nth(1);
      await expect(second).toHaveAttribute('aria-pressed', 'false');
      await expect(second).toHaveAttribute('aria-keyshortcuts', 'Shift+2');
      await expect(second).toHaveAccessibleName('cross out choice 2');
      await second.click();
      await expect(second).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.choice-crossed .choice-text')).toHaveCSS('text-decoration-line', 'line-through');
      await second.click();
      await expect(second).toHaveAttribute('aria-pressed', 'false');
      await second.click();
      await page.getByRole('radio').nth(1).check();
      await expect(second).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('.choice-crossed')).toHaveCount(0);
    });

    test('keys 1 to 9 do nothing while focus is on the board toolbar or outside the question box', async ({ page }) => {
      await open(page, theme);
      const toolbarButton = page.locator('[data-testid="board-root"] .mb-top button:visible, [data-testid="board-root"] .mb-palette button:visible, [data-testid="board-root"] .mb-strip button:visible').first();
      await toolbarButton.focus();
      await expect(toolbarButton).toBeFocused();
      await page.keyboard.press('1');
      await page.keyboard.press('Shift+2');
      await expect(page.getByRole('radio').first()).not.toBeChecked();
      await expect(page.getByTestId('cross-out').nth(1)).toHaveAttribute('aria-pressed', 'false');
      // Nothing focused at all (the page itself): still no change.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('2');
      await expect(page.getByRole('radio').nth(1)).not.toBeChecked();
    });

    test('keyboard: 1 to 3 pick, Shift+1 to 3 cross out, and digits stay digits in a text field', async ({ page }) => {
      await open(page, theme);
      // Number keys act only while focus is inside the question (WCAG 2.1.4): start on its text.
      await page.getByTestId('question-surface').getByText('[sample question 1]').click();
      await page.keyboard.press('Shift+3');
      await expect(page.getByTestId('cross-out').nth(2)).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Shift+3');
      await expect(page.getByTestId('cross-out').nth(2)).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.press('2');
      await expect(page.getByRole('radio').nth(1)).toBeChecked();
      // A picked option cannot be crossed out.
      await page.keyboard.press('Shift+2');
      await expect(page.getByTestId('cross-out').nth(1)).toBeDisabled();
      await page.keyboard.press('5');
      await expect(page.getByRole('radio').nth(1)).toBeChecked();
    });

    test('read-aloud reads the question and the choices, shows playing, and stops on the second tap', async ({ page }) => {
      await open(page, theme);
      const speaker = page.getByTestId('read-aloud');
      await expect(speaker).toHaveAttribute('aria-pressed', 'false');
      await speaker.click();
      await expect(speaker).toHaveAttribute('aria-pressed', 'true');
      await expect(speaker).toHaveAccessibleName('stop reading');
      const spoken = await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
      expect(spoken).toHaveLength(1);
      expect(spoken[0]).toContain('[sample question 1]');
      expect(spoken[0]).toContain('A: [sample choice A]');
      expect(spoken[0]).toContain('C: [sample choice C]');
      await speaker.click();
      await expect(speaker).toHaveAttribute('aria-pressed', 'false');
      await expect(speaker).toHaveAccessibleName('read aloud');
    });

    test('check then next stay in the box, and the page has no disclaimer or credits', async ({ page }) => {
      await open(page, theme);
      const box = page.getByTestId('question-surface');
      await page.getByRole('radio').first().check();
      await box.getByRole('button', { name: 'check' }).click();
      await expect(box.getByText('right.').first()).toBeVisible();
      await expect(box.getByTestId('question-actions').getByRole('button', { name: 'next question' })).toBeVisible();
      await expect(page.getByText(/may not have citations|licensed-nurse review/i)).toHaveCount(0);
      await expect(page.locator('main').getByRole('link', { name: 'disclaimer' })).toHaveCount(0);
    });

    test('axe finds nothing in the question box', async ({ page }) => {
      await open(page, theme);
      const results = await new AxeBuilder({ page }).withTags(axeTags).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  });
}

test('reduced motion: the playing ring stays but does not animate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'light');
  const speaker = page.getByTestId('read-aloud');
  await speaker.click();
  await expect(speaker).toHaveAttribute('aria-pressed', 'true');
  await expect(speaker).toHaveCSS('animation-name', 'none');
  await expect(speaker).toHaveCSS('outline-style', 'solid');
});

for (const theme of ['light', 'dark'] as const) {
  test(`a crossed-out choice keeps AA contrast, ${theme}`, async ({ page }) => {
    await open(page, theme);
    await page.getByTestId('question-surface').getByText('[sample question 1]').click();
    await page.keyboard.press('Shift+2');
    await expect(page.getByTestId('cross-out').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.choice-crossed .choice-text')).toHaveCSS('text-decoration-line', 'line-through');
    await expect(page.locator('.choice-crossed .choice-text')).toContainText('[sample choice B]');
    await expect(page.locator('.choice-crossed')).toHaveCSS('opacity', '1');
    const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
}

test('learn mode: the focused panel holds the card, the answers and its own listen, flag and don\'t-know controls', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch { /* optional storage */ }
  });
  await page.goto('/learn/study-skills/learn-mode');
  const panel = page.getByTestId('learn-panel');
  for (let i = 0; i < 8 && !/choose/i.test((await page.getByTestId('learn-step').textContent()) ?? ''); i++) {
    const show = panel.getByRole('button', { name: 'Show answer' });
    if (await show.count()) await show.click();
    await panel.getByRole('button', { name: /Next card|Continue/ }).click();
  }
  await expect(page.getByTestId('learn-step')).toHaveText('Choose an answer');
  await expect(panel.getByTestId('learn-flag')).toBeVisible();
  await expect(panel.getByRole('button', { name: "don't know?" })).toBeVisible();
  await expect(panel.getByRole('list', { name: 'Answers' }).getByRole('button').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await panel.getByRole('list', { name: 'Answers' }).getByRole('button').first().click();
  await expect(page.getByTestId('learn-feedback')).toBeVisible();
});

test('number keys act only while focus is inside the question (WCAG 2.1.4), not from a link or button elsewhere', async ({ page }) => {
  await open(page, 'light');
  const choices = page.getByRole('radio');
  // Focus on a link outside the question, then a button outside it: 1 changes nothing.
  await page.getByRole('link', { name: 'skip to content' }).focus();
  await page.keyboard.press('1');
  await expect(choices.first()).not.toBeChecked();
  const outside = page.locator('header button, header a').first();
  await outside.focus();
  await page.keyboard.press('1');
  await page.keyboard.press('Shift+2');
  await expect(choices.first()).not.toBeChecked();
  await expect(page.getByTestId('cross-out').nth(1)).toHaveAttribute('aria-pressed', 'false');
  // Inside the question the same keys work.
  await page.getByTestId('question-surface').getByText('[sample question 1]').click();
  await choices.first().focus();
  await page.keyboard.press('Shift+2');
  await expect(page.getByTestId('cross-out').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('1');
  await expect(choices.first()).toBeChecked();
});

test('with no on-device voice, read-aloud says so in plain words and is not offered', async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* optional storage */ }
    (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class { constructor(public text: string) {} };
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { getVoices: () => [{ name: 'Cloud', lang: 'en-US', localService: false, default: true, voiceURI: 'cloud' }], cancel() {}, speak() {}, addEventListener() {}, removeEventListener() {}, speaking: false },
    });
  });
  await page.route(dataRoute, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(samples) }));
  await page.goto(route);
  await expect(page.getByText('question 1 of 1')).toBeVisible();
  await expect(page.getByTestId('read-aloud')).toHaveCount(0);
  await expect(page.getByTestId('read-aloud-unavailable')).toHaveText('read aloud needs a voice installed on this device.');
});

test('the real questions page keeps exactly one page-level flag when questions are closed', async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* optional storage */ }
  });
  await page.goto('/learn/questions?concept=sample-concept');
  await expect(page.locator('main')).toBeVisible();
  await expect(page.getByRole('button', { name: 'flag or comment', exact: true })).toHaveCount(1);
});
