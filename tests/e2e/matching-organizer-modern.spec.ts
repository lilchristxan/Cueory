import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

const sizes = [
  { width: 320, height: 720 },
  { width: 820, height: 1180 },
  { width: 1440, height: 900 },
] as const;

test.beforeEach(async ({ page }) => {
  // The once-per-visit welcome panel has its own tests; avoid interrupting study controls here.
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* blocked storage */ }
  });
});

async function checkAccessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function expect44pxTarget(control: Locator) {
  const box = await control.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
}

/**
 * Fake time that stands still from before the page loads, so the first countdown is full and only the test moves it.
 * Jumping a running clock forward instead ends an attempt and starts the next, and "5 seconds left" is on screen for
 * both: a slow browser can pass that check on the old attempt, then start the new one after the clock has moved again.
 */
async function standStill(page: Page) {
  const start = new Date('2026-12-07T09:00:00');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
}

async function openOrganizerWithFiveSecondTachyyy(page: Page) {
  await standStill(page);
  await page.addInitScript(() => localStorage.setItem('cueory.tachyyy-mode', '{"on":true,"seconds":5}'));
  await page.goto('/learn/study-skills/organizer');
  await expect(page.getByTestId('organizer')).toBeVisible();
  await expect(page.getByTestId('tachyyy-clock')).toBeVisible();
}

test('matching has accessible cards, progress and a complete keyboard flow at three sizes', async ({ page }) => {
  for (const size of sizes) {
    await page.setViewportSize(size);
    await page.goto('/learn/study-skills/matching');
    const terms = page.getByRole('region', { name: 'Terms' });
    const meanings = page.getByRole('region', { name: 'Meanings' });
    const progress = page.getByRole('progressbar', { name: 'Matching progress' });
    await expect(progress).toHaveAttribute('aria-valuemin', '0');
    await expect(progress).toHaveAttribute('aria-valuemax', '3');
    await expect(progress).toHaveAttribute('aria-valuenow', '0');
    await expect44pxTarget(terms.getByRole('button').first());
    await expect44pxTarget(meanings.getByRole('button').first());

    for (let n = 1; n <= 3; n++) {
      const term = terms.getByRole('button', { name: new RegExp(`^Placeholder card ${n}, front\\.`) });
      const meaning = meanings.getByRole('button', { name: new RegExp(`^Placeholder card ${n}, back\\.`) });
      await term.focus();
      await page.keyboard.press('Enter');
      await expect(term).toHaveAttribute('aria-pressed', 'true');
      await expect(term).toContainText('Selected');
      await meaning.focus();
      await page.keyboard.press('Enter');
      await expect(meaning).toBeFocused();
      await expect(meaning).toHaveAttribute('aria-disabled', 'true');
      await expect(meaning).toContainText('Matched');
      await expect(progress).toHaveAttribute('aria-valuenow', String(n));
      await expect(progress).toHaveAttribute('aria-valuetext', `${n} of 3 matched`);
      const fraction = await progress.locator('.progress-fill').evaluate((element) => Number.parseFloat((element as HTMLElement).style.getPropertyValue('--progress')));
      expect(fraction).toBeCloseTo(n / 3);
    }

    await expect(page.getByText('All 3 matched.')).toBeVisible();
    await checkAccessible(page);
    const playAgain = page.getByRole('button', { name: 'Play again' });
    await expect44pxTarget(playAgain);
    await playAgain.focus();
    await page.keyboard.press('Enter');
    await expect(progress).toHaveAttribute('aria-valuenow', '0');
  }
});

test('organizer completes entirely by keyboard with progress and announcements at three sizes', async ({ page }) => {
  for (const size of sizes) {
    await page.setViewportSize(size);
    await page.goto('/learn/study-skills/organizer');
    const board = page.getByTestId('organizer');
    const live = board.getByTestId('organizer-live');
    const progress = board.getByRole('progressbar', { name: 'Organizer progress' });
    const item = (text: string) => board.getByRole('button', { name: new RegExp(`^${text}(?:\\s|$)`) });
    const group = (text: string) => board.getByRole('button', { name: text, exact: true });
    await expect(progress).toHaveAttribute('aria-valuemax', '8');
    await expect(progress).toHaveAttribute('aria-valuenow', '0');

    // Enter + Enter moves focus to the first destination, then back to the placed item.
    await item('apple').focus();
    await page.keyboard.press('Enter');
    await expect(item('apple')).toHaveAttribute('aria-pressed', 'true');
    await expect(item('apple')).toContainText('Selected');
    await expect(group('1. fruit')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(item('apple')).toBeFocused();
    await expect(live).toHaveText('apple moved to fruit.');

    await item('pear').focus();
    await page.keyboard.press('1');
    await expect(item('pear')).toBeFocused();

    for (const [name, key] of [
      ['plum', '1'], ['carrot', '2'], ['spinach', '2'],
      ['onion', '2'], ['rice', '3'], ['oats', '3'],
    ] as const) {
      await item(name).focus();
      await page.keyboard.press(key);
    }

    const checkButton = board.getByRole('button', { name: 'check' });
    await checkButton.focus();
    await page.keyboard.press('Enter');
    await expect(live).toHaveText('8 right, 0 back in the tray to try again.');
    await expect(board.getByTestId('organizer-result')).toContainText('All 8 sorted in 1 try.');
    await expect(board.getByTestId('organizer-result')).toBeFocused();
    await expect(progress).toHaveAttribute('aria-valuenow', '8');
    await expect(progress).toHaveAttribute('aria-valuetext', '8 of 8 sorted correctly');
    await expect(progress.locator('.progress-fill')).toHaveAttribute('style', /--progress: 1/);
    await checkAccessible(page);
    const again = board.getByRole('button', { name: 'Sort again' });
    await again.focus();
    await page.keyboard.press('Enter');
    await expect(progress).toHaveAttribute('aria-valuenow', '0');
    await expect(board.getByRole('list', { name: 'tray' }).getByRole('button')).toHaveCount(8);
  }
});

test('organizer retains the touch-friendly pick and destination controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/study-skills/organizer');
  const board = page.getByTestId('organizer');
  const carrot = board.getByRole('button', { name: /^carrot(?:\s|$)/ });
  await carrot.click();
  await expect(carrot).toHaveAttribute('aria-pressed', 'true');
  await board.getByRole('button', { name: '2. vegetable', exact: true }).click();
  await expect(board.getByTestId('organizer-live')).toHaveText('carrot moved to vegetable.');
  await expect(board.getByRole('list', { name: 'vegetable' }).getByRole('button', { name: /^carrot/ })).toBeVisible();
  await checkAccessible(page);
});

test('organizer timeout restarts the clock when no items were placed', async ({ page }) => {
  await openOrganizerWithFiveSecondTachyyy(page);
  const remaining = page.getByTestId('tachyyy-remaining');
  await expect(remaining).toHaveText('5 seconds left');

  await page.clock.runFor(5500);
  await expect(remaining).toHaveText('5 seconds left');
  await page.clock.runFor(4000);
  await expect(remaining).toHaveText('1 second left');
  await expect(page.getByTestId('organizer-live')).toHaveText('place at least one item, then check.');
});

test('organizer timeout checks placed items and restarts the clock', async ({ page }) => {
  await openOrganizerWithFiveSecondTachyyy(page);
  const board = page.getByTestId('organizer');
  await board.getByRole('button', { name: /^apple(?:\s|$)/ }).click();
  await board.getByRole('button', { name: '2. vegetable', exact: true }).click();

  await page.clock.runFor(5500);
  await expect(board.getByTestId('organizer-live')).toHaveText('0 right, 1 back in the tray to try again.');
  await expect(board.getByRole('list', { name: 'tray' }).getByRole('button', { name: /^apple(?:\s|$)/ })).toBeVisible();
  await expect(page.getByTestId('tachyyy-remaining')).toHaveText('5 seconds left');
});

test('organizer start over from the resume prompt starts a full Tachyyy countdown', async ({ page }) => {
  await standStill(page);
  await page.addInitScript(() => {
    localStorage.setItem('cueory.tachyyy-mode', '{"on":true,"seconds":5}');
    localStorage.setItem('cueory-resume', JSON.stringify({
      tool: 'organizer', page: '/learn/study-skills/organizer', module: 'study-skills-01',
      step: 'checks-1', itemIndex: 1, totalItems: 8, answers: { apple: 'fruit' },
      phase: 'working', timer: null, version: 1, savedAt: Date.now(),
    }));
  });
  await page.goto('/learn/study-skills/organizer');
  await expect(page.getByRole('button', { name: 'start over' })).toBeVisible();
  const remaining = page.getByTestId('tachyyy-remaining');
  await expect(remaining).toHaveText('5 seconds left');
  await page.clock.runFor(4000);
  await expect(remaining).toHaveText('1 second left');
  await page.getByRole('button', { name: 'start over' }).click();
  await expect(remaining).toHaveText('5 seconds left');
  await page.clock.runFor(4000);
  await expect(remaining).toHaveText('1 second left');
});

test('organizer Tachyyy settings fit the phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/study-skills/organizer');
  await page.getByTestId('tachyyy-chip').click();

  const panel = page.getByTestId('tachyyy-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'more time' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'what tachyyy mode does' })).toBeVisible();
  const bounds = await panel.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, width: rect.width, viewport: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth };
  });
  const buttons = await panel.getByRole('button').evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
  }));
  expect(bounds.width).toBe(288);
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(bounds.viewport);
  expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.viewport);
  expect(buttons).toHaveLength(3);
  for (const button of buttons) {
    expect(button.left).toBeGreaterThanOrEqual(0);
    expect(button.right).toBeLessThanOrEqual(bounds.viewport);
    expect(button.top).toBeGreaterThanOrEqual(0);
    expect(button.bottom).toBeLessThanOrEqual(844);
  }
});

async function recordFeedback(page: Page) {
  await page.addInitScript(() => {
    const original = Element.prototype.animate;
    const record = window as Window & { __cueoryFeedback?: Animation[] };
    record.__cueoryFeedback = [];
    Element.prototype.animate = function (frames, options) {
      const animation = original.call(this, frames, options);
      if (this instanceof HTMLButtonElement) {
        // Keep the effect running until the test changes the motion preference.
        animation.pause();
        record.__cueoryFeedback!.push(animation);
      }
      return animation;
    };
  });
}

async function correctFeedback(page: Page, mode: 'matching' | 'organizer') {
  if (mode === 'matching') {
    await page.getByRole('region', { name: 'Terms' }).getByRole('button', { name: 'Placeholder card 1, front.' }).click();
    await page.getByRole('region', { name: 'Meanings' }).getByRole('button', { name: /^Placeholder card 1, back\./ }).click();
    await expect(page.getByText('Matched: Placeholder card 1, front.')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Matching progress' })).toHaveAttribute('aria-valuenow', '1');
  } else {
    const board = page.getByTestId('organizer');
    await board.getByRole('button', { name: /^apple(?:\s|$)/ }).click();
    await board.getByRole('button', { name: '1. fruit', exact: true }).click();
    await board.getByRole('button', { name: 'Check', exact: true }).click();
    await expect(board.getByRole('progressbar', { name: 'Organizer progress' })).toHaveAttribute('aria-valuenow', '1');
    await expect(board.getByTestId('organizer-live')).toContainText('1 right');
  }
}

for (const mode of ['matching', 'organizer'] as const) {
  test(`${mode}: reduced motion gives immediate feedback without Web Animations`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await recordFeedback(page);
    await page.goto('/learn/study-skills/' + mode);
    await correctFeedback(page, mode);
    // Flush the post-render effect before checking that no animation was requested.
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const count = await page.evaluate(() => (window as Window & { __cueoryFeedback?: Animation[] }).__cueoryFeedback?.length);
    expect(count).toBe(0);
  });

  test(`${mode}: enabling reduced motion cancels feedback already in progress`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await recordFeedback(page);
    await page.goto('/learn/study-skills/' + mode);
    await correctFeedback(page, mode);
    await expect.poll(() => page.evaluate(() => (window as Window & { __cueoryFeedback?: Animation[] }).__cueoryFeedback?.length)).toBe(mode === 'matching' ? 2 : 1);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(() => page.evaluate(() => (window as Window & { __cueoryFeedback?: Animation[] }).__cueoryFeedback?.map((animation) => animation.playState))).toEqual(mode === 'matching' ? ['idle', 'idle'] : ['idle']);
  });
}

test('organizer keeps keyboard focus on the board after a check that turns the check button off', async ({ page }) => {
  await page.goto('/learn/study-skills/organizer');
  const board = page.getByTestId('organizer');
  const item = (text: string) => board.getByRole('button', { name: new RegExp(`^${text}(?:\\s|$)`) });
  const checkButton = board.getByRole('button', { name: 'check' });

  // A wrong placement goes back to the tray and focus lands on it, not on the page body.
  await item('apple').focus();
  await page.keyboard.press('2');
  await item('pear').focus();
  await page.keyboard.press('1');
  await expect(checkButton).toBeEnabled();
  await checkButton.focus();
  await page.keyboard.press('Enter');
  await expect(board.getByTestId('organizer-live')).toHaveText('1 right, 1 back in the tray to try again.');
  await expect(checkButton).toBeDisabled();
  await expect(item('apple')).toBeFocused();
  await expect(item('apple')).toContainText('Back in the tray to try again');

  // All placed items right but others still waiting: focus goes to the first item left in the tray.
  await item('apple').focus();
  await page.keyboard.press('1');
  await checkButton.focus();
  await page.keyboard.press('Enter');
  await expect(board.getByTestId('organizer-live')).toHaveText('1 right, 0 back in the tray to try again.');
  await expect(board.getByRole('list', { name: 'tray' }).getByRole('button').first()).toBeFocused();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
});
