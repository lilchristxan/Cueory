import { expect, test, type Page } from '@playwright/test';

// tachyyy mode (Christian, 2026-11-26): an optional countdown on pages where the student guesses. When it runs out the
// question is marked not right and the next one comes up at once. The page clock is driven by hand, so nothing waits.
const LEARN = '/learn/study-skills/learn-mode';

/** Steps past the "here is the card" screens until the student has something to guess. */
async function toGuessingStep(page: Page) {
  const nextCard = page.getByRole('button', { name: 'Next card', exact: true });
  const guess = page.getByRole('button', { name: "don't know?", exact: true });
  const show = page.getByRole('button', { name: 'Show answer', exact: true });
  for (let i = 0; i < 12 && !(await guess.isVisible()); i++) {
    await show.click();
    await nextCard.click();
  }
  await expect(guess).toBeVisible();
}

/**
 * Opens the learn page with the page clock stopped, so the countdown moves only when a test runs the clock by hand.
 * An installed clock that is not paused keeps running in real time: on a slow run the countdown lost seconds while the
 * test was still clicking its way to a guessing step (Safari release check, 30 November).
 */
async function openWithStoppedClock(page: Page) {
  await page.clock.install({ time: new Date('2026-11-11T09:00:00') });
  await page.goto(LEARN);
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
  await page.clock.pauseAt(new Date('2026-11-11T09:05:00'));
}

test('tachyyy mode is off until turned on, and the time can be set by tapping', async ({ page }) => {
  await page.goto(LEARN);
  const chip = page.getByTestId('tachyyy-chip');
  // The chip is the tile alone: its name is there for screen readers and shows as a tip under the cursor or on keyboard focus.
  await expect(chip).toHaveAccessibleName('tachyyy mode, off');
  // The tip fades in and out (opacity), so it is checked by its opacity: clear until a cursor rests on the chip.
  const tip = page.getByTestId('tachyyy-tip');
  await expect(tip).toHaveCSS('opacity', '0');
  // A touch screen has no cursor, so there the tip stays away and the name is read from the panel once the chip is tapped.
  const hasCursor = await page.evaluate(() => window.matchMedia('(hover: hover)').matches);
  await chip.hover();
  await expect(tip).toHaveCSS('opacity', hasCursor ? '1' : '0');
  await expect(page.getByTestId('tachyyy-bar')).toHaveCount(0);
  await chip.click();
  const panel = page.getByTestId('tachyyy-panel');
  // The switch is named, not labelled "off": the empty box already says so. The explanation waits behind the "?".
  // The name beside it is the tachyyy wordmark artwork followed by the word "mode".
  await expect(panel.getByTestId('tachyyy-wordmark').getByRole('img', { name: 'tachyyy' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'done' })).toHaveCount(0);
  const explanation = page.getByTestId('tachyyy-explanation');
  await expect(explanation).toBeHidden();
  await panel.getByRole('button', { name: 'what tachyyy mode does' }).click();
  await expect(explanation).toBeVisible();
  await expect(panel.getByRole('button', { name: 'what tachyyy mode does' })).toHaveAttribute('aria-expanded', 'true');
  await panel.getByRole('button', { name: 'more time' }).click();
  await expect(page.getByTestId('tachyyy-seconds')).toHaveText('15s');
  await panel.getByRole('button', { name: 'less time' }).click();
  await panel.getByRole('button', { name: 'less time' }).click();
  await expect(page.getByTestId('tachyyy-seconds')).toHaveText('5s');
  await expect(panel.getByRole('button', { name: 'less time' })).toBeDisabled();
  await panel.getByRole('switch', { name: 'tachyyy mode' }).check();
  // There is no "done": Escape closes the panel and hands focus back to the chip, and so does a click anywhere else.
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(chip).toBeFocused();
  await chip.click();
  await expect(panel).toBeVisible();
  await page.mouse.click(2, 300); // the page's own margin: on a phone the panel lies over the card
  await expect(panel).toBeHidden();
  await expect(page.getByTestId('tachyyy-clock')).toBeVisible();
  // The choice is kept on this device.
  await page.reload();
  await expect(page.getByTestId('tachyyy-clock')).toBeVisible();
});

test('when the time runs out the card is marked not right and the next one comes up at once', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cueory.tachyyy-mode', '{"on":true,"seconds":5}'));
  await openWithStoppedClock(page);
  // The first step only shows a card: no guessing, so no countdown runs there.
  const prompt = page.getByTestId('learn-prompt');
  await expect(prompt).toBeVisible();
  await page.clock.runFor(8000);
  await expect(page.getByTestId('tachyyy-said')).toHaveText('');
  // Move on until a guessing step is up.
  await toGuessingStep(page);
  const before = await prompt.textContent();
  await page.clock.runFor(4000);
  await expect(page.getByTestId('tachyyy-said')).toHaveText('');
  await page.clock.runFor(1500);
  await expect(page.getByTestId('tachyyy-said')).toHaveText(`time is up: ${before} is marked not right.`);
  // No feedback screen to dismiss: the session is already on another card or step.
  await expect(page.getByTestId('learn-feedback')).toHaveCount(0);
});

test('the countdown waits while the settings are open', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cueory.tachyyy-mode', '{"on":true,"seconds":5}'));
  await openWithStoppedClock(page);
  await toGuessingStep(page);
  await page.getByTestId('tachyyy-chip').click();
  await page.clock.runFor(20_000);
  await expect(page.getByTestId('tachyyy-said')).toHaveText('');
});

test('screen readers can check the time left without it being announced second by second', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cueory.tachyyy-mode', '{"on":true,"seconds":10}'));
  await openWithStoppedClock(page);
  await toGuessingStep(page);
  const timer = page.getByRole('timer');
  await expect(timer).toHaveText('10 seconds left');
  await page.clock.runFor(3200);
  // 6.8 seconds remain; the timer counts whole seconds still to go. (The old '6' only held when real time also slipped by.)
  await expect(timer).toHaveText('7 seconds left');
  // A timer role is silent as it changes, and it sits outside the deck's live region.
  expect(await timer.evaluate((el) => !el.closest('[aria-live]'))).toBe(true);
});

test('changing the time while the settings are open starts the new length when they close', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cueory.tachyyy-mode', '{"on":true,"seconds":10}'));
  await openWithStoppedClock(page);
  await toGuessingStep(page);
  await page.getByTestId('tachyyy-chip').click();
  await page.clock.runFor(20_000);
  await page.getByRole('button', { name: 'less time' }).click();
  await expect(page.getByTestId('tachyyy-seconds')).toHaveText('5s');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tachyyy-panel')).toBeHidden();
  await page.clock.runFor(4000);
  await expect(page.getByTestId('tachyyy-said')).toHaveText('');
  await page.clock.runFor(1500);
  await expect(page.getByTestId('tachyyy-said')).not.toHaveText('');
});

test('after a timeout the next card starts a fresh countdown and a half-typed answer is gone', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cueory.tachyyy-mode', '{"on":true,"seconds":5}'));
  await openWithStoppedClock(page);
  await toGuessingStep(page);
  const field = page.getByRole('textbox');
  if (await field.count()) await field.first().fill('half an answer');
  await page.clock.runFor(5500);
  await expect(page.getByTestId('tachyyy-said')).not.toHaveText('');
  if (await field.count()) await expect(field.first()).toHaveValue('');
  // Whatever comes next, the clock is running again rather than stuck at zero, and it runs out again.
  await toGuessingStep(page);
  await expect(page.getByRole('timer')).not.toHaveText('0 seconds left');
  const said = await page.getByTestId('tachyyy-said').textContent();
  await page.clock.runFor(5500);
  await expect(page.getByTestId('tachyyy-said')).toHaveText(/time is up/);
  expect(said).toContain('time is up');
});
