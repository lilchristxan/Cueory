import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { markPanelsSeen } from './clock';
import { sizeOf } from './projects';

/**
 * The practice quiz builder (/practice-quiz). Nothing is saved: a quiz lives in the open tab, so every test starts from a
 * fresh page. Questions here are neutral kitchen and study-skills examples, never clinical facts.
 */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

test.beforeEach(async ({ page }) => {
  await markPanelsSeen(page);
  // Headless Chromium does not open a print dialog; count the calls instead.
  await page.addInitScript(() => {
    (window as unknown as { __printed: number }).__printed = 0;
    window.print = () => {
      (window as unknown as { __printed: number }).__printed += 1;
    };
  });
});

async function open(page: Page, path = '/practice-quiz') {
  await page.goto(path);
  await expect(page.locator('.pq-app')).toBeVisible();
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
}

const csv = (rows: string[][]) =>
  `question,option 1,option 2,option 3,option 4,correct,explanation\n${rows.map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(',')).join('\n')}\n`;

const kitchen = csv([
  ['Which tool beats eggs?', 'Whisk', 'Ladle', 'Tongs', 'Peeler', '1', 'A whisk adds air as it mixes.'],
  ['Which tools can drain water?', 'Colander', 'Spatula', 'Strainer', 'Zester', '1;3', 'Both have holes that let water through.'],
  ['Which tool flips food?', 'Spatula', 'Whisk', 'Colander', 'Zester', '1', ''],
]);

async function importCsv(page: Page, text: string) {
  await page.getByRole('button', { name: 'Import' }).click();
  await page.getByRole('tab', { name: 'File' }).click();
  await page.getByLabel('Choose a file to import').setInputFiles({ name: 'quiz.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
}

/** An answer row while taking the quiz (the hidden print sheet has the same words). */
const option = (page: Page, text: string) => page.locator('label.pq-option', { hasText: text });

/** In the open dialog or menu, both by day and by evening: no axe violations, 44 px targets, nothing scrolling sideways. */
async function expectAccessible(page: Page, role: 'dialog' | 'menu', label: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(result.violations.map((v) => `${label}, ${colorScheme}, ${v.id}: ${v.nodes.length}`)).toEqual([]);
  }
  const small = await page.getByRole(role).locator('button, a[href], input, textarea').evaluateAll((els) =>
    els.map((el) => ({ name: el.getAttribute('aria-label') || el.id || el.textContent, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.width < 44 || box.height < 44))
      .map(({ name, box }) => `${name}: ${box.width} x ${box.height}`));
  expect(small, `${label}: targets under 44 px`).toEqual([]);
  const sideways = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('[role="dialog"], [role="dialog"] *')].filter((el) => el.clientWidth > 0 && (el === document.documentElement || /auto|scroll/.test(getComputedStyle(el).overflowX)) && el.scrollWidth > el.clientWidth).map((el) => el.className));
  expect(sideways, `${label}: sideways scroll`).toEqual([]);
}

async function importKitchen(page: Page) {
  await importCsv(page, kitchen);
  await page.getByRole('button', { name: 'Import 3 questions' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('signed out: a blank quiz with Take quiz and Sign in to save, and nothing in storage', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Practice quiz' })).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Question', exact: true })).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: /^Choice [A-Z]$/ })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Take quiz' })).toBeVisible();
  const save = page.getByRole('link', { name: 'Sign in to save' });
  await expect(save).toBeVisible();
  await expect(save).toHaveAttribute('href', /(signin|signup)/);
  await expect(page.getByRole('button', { name: /^Save/ })).toHaveCount(0);

  const snapshot = () =>
    page.evaluate(() => JSON.stringify([Object.entries(localStorage).sort(), Object.entries(sessionStorage).sort(), document.cookie]));
  const before = await snapshot();
  await page.getByRole('textbox', { name: 'Title' }).fill('Kitchen basics');
  await importKitchen(page);
  await page.getByRole('button', { name: 'Take quiz' }).click();
  await option(page, 'Whisk').click();
  await page.getByRole('button', { name: 'Check' }).click();
  expect(await snapshot()).toBe(before);
  const stored = await page.evaluate(async () => {
    const names = (await indexedDB.databases?.()) ?? [];
    return names.map((db) => db.name);
  });
  expect(stored.filter((name) => /quiz/i.test(name ?? ''))).toEqual([]);
});

test('signed in (preview): Save is not offered as working and Save and practice starts the quiz', async ({ page }) => {
  await open(page, '/practice-quiz?preview=1');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Sign in to save' })).toHaveCount(0);
  await importKitchen(page);
  await page.getByRole('button', { name: 'Save and practice' }).click();
  await expect(page.getByText('Question 1 of 3')).toBeVisible();
});

test('builds a quiz by keyboard: type, tick with Space, add a choice with Enter, move with the arrows', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Title' }).focus();
  await page.keyboard.type('Study habits');
  const question = page.getByRole('textbox', { name: 'Question', exact: true }).first();
  await question.focus();
  await page.keyboard.type('Which habit helps you remember?');
  const a = page.getByRole('textbox', { name: 'Choice A' });
  await a.focus();
  await page.keyboard.type('Spaced practice');
  await page.keyboard.press('Tab'); // Remove choice A
  await page.keyboard.press('Tab'); // Mark choice B as correct
  await expect(page.getByRole('checkbox', { name: 'Mark choice B as correct' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.type('Cramming');
  // Enter in the last choice adds another one and moves into it.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Choice C' })).toBeFocused();
  await page.keyboard.type('Rereading once');
  await page.getByRole('checkbox', { name: 'Mark choice A as correct' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('checkbox', { name: 'Mark choice A as correct' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Correct', { exact: true })).toHaveCount(1);

  await page.getByRole('button', { name: 'Add question' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).nth(1)).toBeFocused();
  await page.keyboard.type('Second question');

  // Reorder from the handle with the arrow keys; focus stays on the handle.
  const handles = page.getByRole('button', { name: 'Drag to reorder' });
  await handles.nth(1).focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).first()).toHaveValue('Second question');
  await expect(page.getByTestId('pq-live')).toHaveText('Question moved to position 1 of 2.');
  await expect(page.getByRole('button', { name: 'Drag to reorder' }).first()).toBeFocused();
  // Alt + arrow from inside a question moves it back.
  await page.getByRole('textbox', { name: 'Question', exact: true }).first().focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).first()).toHaveValue('Which habit helps you remember?');
  // The moved card's node is reinserted in the page; focus stays in the field that moved with it.
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).nth(1)).toHaveValue('Second question');
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).nth(1)).toBeFocused();
  // The same for the handle going down.
  await page.getByRole('button', { name: 'Drag to reorder' }).nth(1).focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).nth(1)).toHaveValue('Second question');
  await expect(page.getByRole('button', { name: 'Drag to reorder' }).nth(1)).toBeFocused();
});

test('a late frame never pulls focus from the control a student has moved to', async ({ page }) => {
  // Hold animation frames, as a slow phone does, and let them go once the student has moved on.
  await page.addInitScript(() => {
    const real = window.requestAnimationFrame.bind(window);
    const held: FrameRequestCallback[] = [];
    const w = window as unknown as { holdFrames: boolean; releaseFrames: () => void };
    w.holdFrames = false;
    window.requestAnimationFrame = (callback) => (w.holdFrames ? -held.push(callback) : real(callback));
    w.releaseFrames = () => { w.holdFrames = false; for (const callback of held.splice(0)) callback(performance.now()); };
  });
  await open(page);
  await page.evaluate(() => { (window as unknown as { holdFrames: boolean }).holdFrames = true; });
  await page.getByRole('button', { name: 'Add question' }).click();
  await expect(page.getByRole('button', { name: 'Delete question' })).toHaveCount(2);
  const down = page.getByRole('button', { name: 'Move down' }).first();
  await down.focus();
  await page.evaluate(() => (window as unknown as { releaseFrames: () => void }).releaseFrames());
  await expect(down).toBeFocused();
});

test('Alt + arrow on the drag handle moves the question once', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Question', exact: true }).first().fill('First question');
  await page.getByRole('button', { name: 'Add question' }).click();
  const second = page.getByRole('textbox', { name: 'Question', exact: true }).nth(1);
  await expect(second).toBeFocused();
  await second.fill('Second question');
  await page.getByRole('button', { name: 'Drag to reorder' }).first().focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(second).toHaveValue('First question');
  await expect(page.getByRole('button', { name: 'Drag to reorder' }).nth(1)).toBeFocused();
});

test('dragging a card by its handle moves it across several cards, down and then up, and lets go on release', async ({ page }) => {
  await open(page);
  await importKitchen(page);
  const questions = page.getByRole('textbox', { name: 'Question', exact: true });
  await expect(questions).toHaveCount(3);
  const order = () => questions.evaluateAll((fields) => fields.map((field) => (field as HTMLTextAreaElement).value));
  // Make the window tall enough for every card, at this project's width, so each point of the drag is on screen.
  const width = page.viewportSize()?.width ?? 1440;
  const bottom = await page.getByRole('button', { name: 'Add question' }).evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
  await page.setViewportSize({ width, height: Math.ceil(bottom) + 40 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const cards = page.locator('.pq-card');
  const handles = page.getByRole('button', { name: 'Drag to reorder' });

  // Press the handle of one card, move in small steps to the middle of another card, and let go.
  const drag = async (handle: number, card: number) => {
    const from = await handles.nth(handle).boundingBox();
    const to = await cards.nth(card).boundingBox();
    if (!from || !to) throw new Error('A card is not on screen.');
    const x = from.x + from.width / 2;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, to.y + to.height / 2, { steps: 24 });
    await page.mouse.up();
  };

  // Down past two cards: the first question ends up last.
  await drag(0, 2);
  await expect.poll(order).toEqual(['Which tools can drain water?', 'Which tool flips food?', 'Which tool beats eggs?']);
  await expect(page.locator('.pq-card[data-dragging]')).toHaveCount(0);
  await expect(page.getByTestId('pq-live')).toHaveText('Question moved to position 3 of 3.');

  // Up past two cards: the same question goes back to the top.
  await drag(2, 0);
  await expect.poll(order).toEqual(['Which tool beats eggs?', 'Which tools can drain water?', 'Which tool flips food?']);
  await expect(page.locator('.pq-card[data-dragging]')).toHaveCount(0);
  await expect(page.getByTestId('pq-live')).toHaveText('Question moved to position 1 of 3.');
});

test('buttons add, move and delete questions and choices, with limits shown as disabled', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: 'Remove choice A' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('button', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('button', { name: 'Move down' })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Add choice' }).click();
  await expect(page.getByRole('textbox', { name: 'Choice C' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Remove choice A' })).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Remove choice C' }).click();
  await expect(page.getByRole('textbox', { name: /^Choice [A-Z]$/ })).toHaveCount(2);
  await expect(page.getByRole('textbox', { name: 'Choice B' })).toBeFocused();
  for (let i = 0; i < 6; i += 1) await page.getByRole('button', { name: 'Add choice' }).click();
  await expect(page.getByRole('textbox', { name: /^Choice [A-Z]$/ })).toHaveCount(8);
  await expect(page.getByRole('button', { name: 'Add choice' })).toHaveAttribute('aria-disabled', 'true');

  await page.getByRole('button', { name: 'Add question' }).click();
  await expect(page.getByRole('button', { name: 'Delete question' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Move down' }).first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: /^Choice [A-Z]$/ })).toHaveCount(10);
  // The card moved with focus on its Move down button: focus stays on that button, now in the second card.
  await expect(page.getByRole('button', { name: 'Move down' }).nth(1)).toBeFocused();
  await page.getByRole('button', { name: 'Delete question' }).first().click();
  await expect(page.getByRole('button', { name: 'Delete question' })).toHaveCount(1);
  // Deleting the last one leaves a fresh blank question rather than an empty page.
  await page.getByRole('button', { name: 'Delete question' }).click();
  await expect(page.getByRole('textbox', { name: 'Question', exact: true })).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: /^Choice [A-Z]$/ })).toHaveCount(2);
});

test('the type follows the ticks: one is a radio group for the student, two or more are checkboxes', async ({ page }) => {
  await open(page);
  await importKitchen(page);
  await expect(page.getByRole('button', { name: /type|select all|one answer/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Take quiz' }).click();
  // Question 1 has one correct choice.
  const options = page.getByTestId('pq-options');
  await expect(options).toHaveAttribute('data-type', 'single');
  await expect(options).toHaveAttribute('role', 'radiogroup');
  await expect(page.getByRole('radio')).toHaveCount(4);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(options.getByText('Select one answer')).toBeAttached();
  await option(page, 'Whisk').click();
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByRole('button', { name: 'Next question' }).click();
  // Question 2 has two.
  await expect(page.getByTestId('pq-options')).toHaveAttribute('data-type', 'multiple');
  await expect(page.getByRole('checkbox')).toHaveCount(4);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByTestId('pq-options').getByText('Select all that apply')).toBeAttached();
});

test('Check needs an answer, marks right and wrong with words and icons, and gives the explanation', async ({ page }) => {
  await open(page);
  await importKitchen(page);
  await page.getByRole('button', { name: 'Take quiz' }).click();
  const check = page.getByRole('button', { name: 'Check' });
  await expect(check).toHaveAttribute('aria-disabled', 'true');
  await check.click({ force: true });
  await expect(page.getByTestId('pq-feedback')).toHaveCount(0);
  await option(page, 'Ladle').click();
  await check.click();
  const feedback = page.getByTestId('pq-feedback');
  await expect(feedback).toContainText('Not quite.');
  await expect(feedback).toContainText('A whisk adds air as it mixes.');
  const marked = page.locator('.pq-option');
  await expect(marked.filter({ hasText: 'Whisk' })).toContainText('Correct');
  await expect(marked.filter({ hasText: 'Ladle' })).toContainText('Your answer');
  await expect(marked.filter({ hasText: 'Tongs' })).not.toContainText(/Correct|Your answer|Missed|Not correct/);
  // Words and an icon, not colour alone.
  await expect(marked.filter({ hasText: 'Whisk' }).locator('svg')).toHaveCount(1);
  // Locked after checking.
  await option(page, 'Tongs').click({ force: true });
  await expect(marked.filter({ hasText: 'Tongs' })).not.toContainText('Your answer');
});

test('scores whole questions, shows "2 of 3 correct" for a near miss, and retakes', async ({ page }) => {
  await open(page);
  await importKitchen(page);
  await page.getByRole('button', { name: 'Take quiz' }).click();
  // 1 right
  await option(page, 'Whisk').click();
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByTestId('pq-feedback')).toContainText('Correct.');
  await page.getByRole('button', { name: 'Next question' }).click();
  // 2 near miss: Colander and Zester, not Strainer
  await option(page, 'Colander').click();
  await option(page, 'Zester').click();
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByTestId('pq-feedback')).toContainText('Not quite. 1 of 2 correct.');
  const rows = page.locator('.pq-option');
  await expect(rows.filter({ hasText: 'Strainer' })).toContainText('Missed');
  await expect(rows.filter({ hasText: 'Zester' })).toContainText('Not correct');
  await page.getByRole('button', { name: 'Next question' }).click();
  // 3 right, last button says See results
  await option(page, 'Spatula').click();
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByRole('button', { name: 'See results' }).click();
  await expect(page.getByTestId('pq-score')).toHaveText('2 of 3');
  await expect(page.getByRole('progressbar', { name: 'Score, 67 percent' })).toBeVisible();
  await expect(page.getByText('67%')).toBeVisible();
  await page.getByRole('button', { name: 'Retake' }).click();
  await expect(page.getByText('Question 1 of 3')).toBeVisible();
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
});

test('the next question starts at the top of the screen, even after scrolling down to Next question', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 420 });
  await open(page);
  await importKitchen(page);
  await page.getByRole('button', { name: 'Take quiz' }).click();
  await option(page, 'Whisk').click();
  await page.getByRole('button', { name: 'Check' }).click();
  const main = page.locator('.pq-main');
  await main.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  expect(await main.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Next question' }).click();
  const heading = page.getByRole('heading', { level: 1, name: 'Which tools can drain water?' });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  expect(await main.evaluate((element) => element.scrollTop)).toBe(0);
});

test('Edit quiz on the results screen moves focus into the first question', async ({ page }) => {
  await open(page);
  await importKitchen(page);
  await page.getByRole('button', { name: 'Take quiz' }).click();
  for (const pick of [['Whisk'], ['Colander', 'Strainer'], ['Spatula']]) {
    for (const name of pick) await option(page, name).click();
    await page.getByRole('button', { name: 'Check' }).click();
    await page.getByRole('button', { name: /Next question|See results/ }).click();
  }
  await expect(page.getByTestId('pq-score')).toHaveText('3 of 3');
  await page.getByRole('button', { name: 'Edit quiz' }).click();
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).first()).toBeFocused();
});

test('keyboard while taking: number keys choose, Enter checks and moves on', async ({ page }) => {
  await open(page);
  await importKitchen(page);
  await page.getByRole('button', { name: 'Take quiz' }).click();
  await page.keyboard.press('1');
  await expect(page.getByRole('radio', { name: /Whisk/ })).toBeChecked();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pq-feedback')).toContainText('Correct.');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Question 2 of 3')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
});

test('Edit quiz and the back arrow return to the builder with the quiz intact', async ({ page }, info) => {
  await open(page);
  await importKitchen(page);
  // In the builder the back arrow goes home; while taking the quiz it goes back to editing.
  await expect(page.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
  await page.getByRole('button', { name: 'Take quiz' }).click();
  if (sizeOf(info) === 'desktop') await page.getByRole('button', { name: 'Edit quiz' }).click();
  else await page.getByRole('button', { name: 'Back to editing' }).click();
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).first()).toHaveValue('Which tool beats eggs?');
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).first()).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Question', exact: true })).toHaveCount(3);
});

test('Take quiz on an unfinished question says what is missing and moves to it', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Question', exact: true }).fill('Only a question');
  await page.getByRole('textbox', { name: 'Choice A' }).fill('One');
  await page.getByRole('textbox', { name: 'Choice B' }).fill('Two');
  await page.getByRole('button', { name: 'Take quiz' }).click();
  await expect(page.getByTestId('pq-problem')).toHaveText('Question 1 needs a correct choice ticked.');
  await expect(page.getByRole('checkbox', { name: 'Mark choice A as correct' })).toBeFocused();
  await page.getByRole('checkbox', { name: 'Mark choice B as correct' }).click();
  await expect(page.getByTestId('pq-problem')).toHaveCount(0);
  await page.getByRole('button', { name: 'Take quiz' }).click();
  await expect(page.getByText('Question 1 of 1')).toBeVisible();
});

test('CSV: export has the documented columns and imports back, quotes and commas included', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Title' }).fill('Quiz, "with" quotes');
  const tricky = csv([
    ['Which is "best", and why?', 'Yes, always', 'He said "no"', 'Maybe', '', '2;3', 'Because, "quotes".'],
    ['Pick one', 'First', 'Second', '', '', '1', ''],
  ]);
  await importCsv(page, tricky);
  await page.getByRole('button', { name: 'Import 2 questions' }).click();
  await page.getByRole('button', { name: 'More actions' }).click();
  const menu = page.getByRole('menu', { name: 'More actions' });
  await expect(menu.getByRole('menuitem')).toHaveText(['CSV', 'Print']);
  const [download] = await Promise.all([page.waitForEvent('download'), menu.getByRole('menuitem', { name: 'CSV' }).click()]);
  expect(download.suggestedFilename()).toBe('quiz-with-quotes.csv');
  await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
  const text = readFileSync((await download.path())!, 'utf8');
  const lines = text.trim().split('\r\n');
  expect(lines[0]).toBe('question,option 1,option 2,option 3,correct,explanation');
  expect(lines[1]).toBe('"Which is ""best"", and why?","Yes, always","He said ""no""",Maybe,2;3,"Because, ""quotes""."');
  expect(lines[2]).toBe('Pick one,First,Second,,1,');
  await expect(page.getByRole('menu')).toHaveCount(0);

  // Tab closes the menu and carries on from More actions, rather than dropping focus to the top of the page.
  await page.getByRole('button', { name: 'More actions' }).press('Enter');
  await expect(page.getByRole('menuitem', { name: 'CSV' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('menu')).toHaveCount(0);
  // The next stop after More actions (the logo link, or the title field where the browser skips links on Tab).
  const afterMore = await page.evaluate(() => {
    const more = document.querySelector('[aria-label="More actions"][aria-haspopup="menu"]');
    const active = document.activeElement;
    return Boolean(more && active && active !== document.body && more.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(afterMore).toBe(true);

  // Import the exported file into a fresh page: same questions, same ticks.
  await open(page);
  await importCsv(page, text);
  await expect(page.getByTestId('pq-import-count')).toHaveText('2 of 2 questions');
  await page.getByRole('button', { name: 'Import 2 questions' }).click();
  await expect(page.getByRole('textbox', { name: 'Question', exact: true }).first()).toHaveValue('Which is "best", and why?');
  await expect(page.getByRole('textbox', { name: 'Choice B' }).first()).toHaveValue('He said "no"');
  await expect(page.getByRole('checkbox', { name: 'Mark choice B as correct' }).first()).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('checkbox', { name: 'Mark choice C as correct' }).first()).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('checkbox', { name: 'Mark choice A as correct' }).first()).toHaveAttribute('aria-checked', 'false');
  // The blank question a new page starts with is replaced, not kept above the import.
  await expect(page.getByRole('textbox', { name: 'Question', exact: true })).toHaveCount(2);
});

test('import previews what will and will not come in, from a pasted list or a file', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Import' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import questions' });
  await expect(dialog.getByRole('button', { name: 'Import questions' })).toHaveAttribute('aria-disabled', 'true');
  await dialog.getByRole('textbox', { name: 'Paste your questions' }).fill('Which tool beats eggs?\n*Whisk\nLadle\n\nWhich tool flips food?\nSpatula\nTongs');
  await expect(page.getByTestId('pq-import-count')).toHaveText('1 of 2 questions');
  await expect(dialog.getByText('Not imported: no correct answer.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Import 1 question' }).click();
  await expect(page.getByRole('textbox', { name: 'Question', exact: true })).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: 'Question', exact: true })).toHaveValue('Which tool beats eggs?');

  await importCsv(page, 'a,b\n1,2\n');
  await expect(page.getByRole('alert').filter({ hasText: 'question' })).toContainText('The first row needs a "question" column.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeFocused();

  // Choosing a file from the focused "Choose file" button swaps the drop zone for the preview; focus moves to the preview.
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const fileDialog = page.getByRole('dialog', { name: 'Import questions' });
  await fileDialog.getByRole('tab', { name: 'File' }).click();
  await fileDialog.getByRole('button', { name: 'Choose file', exact: true }).focus();
  await page.getByLabel('Choose a file to import').setInputFiles({ name: 'quiz.csv', mimeType: 'text/csv', buffer: Buffer.from(kitchen) });
  await expect(page.getByTestId('pq-import-count')).toHaveText('3 of 3 questions');
  await expect(fileDialog.getByRole('list', { name: 'Questions to import' })).toBeFocused();
  // "Choose another file" clears the preview and leaves focus on "Choose file", inside the dialog.
  await fileDialog.getByRole('button', { name: 'Choose another file' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('pq-import-count')).toHaveCount(0);
  await expect(fileDialog.getByRole('button', { name: 'Choose file', exact: true })).toBeFocused();
});

test('the print dialog offers the three options and prints the worksheet with the answer key last', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Title' }).fill('Kitchen basics');
  await importKitchen(page);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Print' }).click();
  const dialog = page.getByRole('dialog', { name: 'Print' });
  await expect(dialog.getByRole('checkbox')).toHaveText(['Answer key on the last page', 'Shuffle questions', 'Name and date lines']);
  await expect(dialog.getByRole('checkbox', { name: 'Answer key on the last page' })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.getByRole('checkbox', { name: 'Shuffle questions' })).toHaveAttribute('aria-checked', 'false');
  await expect(dialog.getByRole('checkbox', { name: 'Name and date lines' })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: 'Print', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);

  // On screen the sheet is hidden. In print it is the only thing shown, and the key is its last page.
  await expect(page.getByTestId('pq-sheet')).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  const sheet = page.getByTestId('pq-sheet');
  await expect(sheet).toBeVisible();
  await expect(page.locator('.pq-bar')).toBeHidden();
  await expect(page.locator('.pq-main')).toBeHidden();
  const parts = await sheet.locator('> section').evaluateAll((sections) => sections.map((section) => (section as HTMLElement).dataset.testid));
  expect(parts).toEqual(['pq-sheet-questions', 'pq-sheet-key']);
  await expect(page.getByTestId('pq-sheet-key')).toHaveCSS('break-before', 'page');
  await expect(page.getByTestId('pq-sheet-questions')).not.toHaveCSS('break-before', 'page');
  await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(sheet).toHaveCSS('color', 'rgb(0, 0, 0)');
  await expect(page.locator('.pq-sheet-fill')).toContainText('Name');
  // A one-answer question has round boxes and a select-all question has square ones.
  const radii = await sheet.locator('.pq-sheet-choices').evaluateAll((lists) => lists.map((list) => getComputedStyle(list.querySelector('.pq-sheet-box')!).borderRadius));
  expect(radii[0]).toBe('50%');
  expect(radii[1]).not.toBe('50%');
  const key = await page.getByTestId('pq-sheet-key').locator('.pq-sheet-key-row').allInnerTexts();
  expect(key.map((row) => row.replace(/\s+/g, ' ').trim())).toEqual(['1 A Whisk', '2 A, C Colander, Strainer', '3 A Spatula']);
});

test('the printed pages: questions first, then the answer key on page 2; options turn the key and the lines off', async ({ page, browserName }, info) => {
  test.skip(sizeOf(info) !== 'desktop', 'the paper layout does not depend on the window');
  await open(page);
  await page.getByRole('textbox', { name: 'Title' }).fill('Kitchen basics');
  await importKitchen(page);
  // page.pdf exists only in Chromium (Playwright: "PDF generation is only supported for Headless Chromium"), so the
  // printed page count is read there. Every engine checks the page break that puts the key on its own page.
  const printPages = async (expected: number) => {
    if (browserName !== 'chromium') return;
    const pdf = await page.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true });
    expect((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(expected);
  };
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('pq-sheet-key')).toHaveCount(1);
  expect(await page.getByTestId('pq-sheet-key').evaluate((el) => getComputedStyle(el).breakBefore)).toBe('page');
  await printPages(2);
  await page.emulateMedia({ media: 'screen' });

  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Print' }).click();
  const dialog = page.getByRole('dialog', { name: 'Print' });
  await dialog.getByRole('checkbox', { name: 'Answer key on the last page' }).click();
  await dialog.getByRole('checkbox', { name: 'Name and date lines' }).click();
  await dialog.getByRole('button', { name: 'Print', exact: true }).click();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('pq-sheet-key')).toHaveCount(0);
  await expect(page.locator('.pq-sheet-fill')).toHaveCount(0);
  await printPages(1);
});

test('shuffled print keeps the key in step with the questions', async ({ page }) => {
  await open(page);
  const many = csv(Array.from({ length: 12 }, (_, i) => [`Question number ${i + 1}`, `Right ${i + 1}`, 'Wrong', '', '', '1', '']));
  await importCsv(page, many);
  await page.getByRole('button', { name: 'Import 12 questions' }).click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Print' }).click();
  const dialog = page.getByRole('dialog', { name: 'Print' });
  await dialog.getByRole('checkbox', { name: 'Shuffle questions' }).click();
  await dialog.getByRole('button', { name: 'Print', exact: true }).click();
  await page.emulateMedia({ media: 'print' });
  const asked = await page.locator('.pq-sheet-q').allInnerTexts();
  const keyed = await page.locator('.pq-sheet-key-row').allInnerTexts();
  expect(asked).toHaveLength(12);
  expect(keyed).toHaveLength(12);
  // Every printed question number lines up with the key row of the same number, and its answer is that question's.
  const sorted = [...asked.map((text) => Number(/Question number (\d+)/.exec(text)![1]))].sort((a, b) => a - b);
  expect(sorted).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
  asked.forEach((text, i) => {
    const original = /Question number (\d+)/.exec(text)![1];
    expect(keyed[i]!.replace(/\s+/g, ' ')).toContain(`Right ${original}`);
  });
});

test('the keyboard shortcuts button opens a dialog that Escape closes', async ({ page }) => {
  await open(page);
  const button = page.getByRole('button', { name: 'Keyboard shortcuts' });
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toContainText('Alt + Up or Down');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('while taking a quiz, number keys and Enter never answer the question behind an open dialog', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'The shortcuts button is on wider screens.');
  await open(page);
  await importKitchen(page);
  await page.getByRole('button', { name: 'Take quiz' }).click();
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  // Clicking plain text in the dialog leaves the focus on the page itself.
  await dialog.getByRole('heading', { name: 'Keyboard shortcuts' }).click();
  await page.keyboard.press('1');
  await page.keyboard.press('Enter');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Check' })).toBeVisible();
  // With the dialog closed the keys work again.
  await page.locator('.pq-take-question').focus();
  await page.keyboard.press('1');
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
});

test('a picture can be added to a question and removed', async ({ page }) => {
  await open(page);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=', 'base64');
  await page.locator('input[type=file][aria-label="Image file for question 1"]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByRole('img', { name: 'Image for question 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove image' }).click();
  await expect(page.getByRole('img', { name: 'Image for question 1' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add image to question' })).toBeFocused();
  await page.locator('input[type=file][aria-label="Image file for question 1"]').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(page.getByRole('alert')).toContainText('Use a PNG, JPEG, WebP or GIF picture.');
});

test('no horizontal scroll, and the layout follows the window', async ({ page }, info) => {
  await open(page);
  await importKitchen(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  if (sizeOf(info) === 'phone') {
    await expect(page.locator('.pq-bottom-bar')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(0);
  } else {
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Practice quiz');
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('New quiz');
    await expect(page.locator('.pq-bottom-bar')).toHaveCount(0);
  }
  const bar = await page.locator('.pq-logo img.logo-day, .pq-logo img.logo-evening').first().evaluate((img) => (img as HTMLImageElement).currentSrc);
  expect(bar).toContain('/brand/v1/emblem-');
});

test('has no accessibility violations in the builder, the dialogs, taking the quiz and the score', async ({ page }) => {
  test.slow(); // nine full axe scans in one test
  const scan = async (label: string) => {
    const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(result.violations.map((v) => `${label} ${v.id}: ${v.nodes.length}`)).toEqual([]);
  };
  await open(page);
  await scan('builder');
  await importKitchen(page);
  await scan('builder with questions');
  await page.getByRole('button', { name: 'Import' }).click();
  await scan('import paste');
  await page.getByRole('tab', { name: 'File' }).click();
  await scan('import file');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More actions' }).click();
  await scan('menu');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Print' }).click();
  await scan('print dialog');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
  await page.getByRole('button', { name: 'Take quiz' }).click();
  await scan('taking');
  await option(page, 'Whisk').click();
  await page.getByRole('button', { name: 'Check' }).click();
  await scan('checked');
  await page.getByRole('button', { name: 'Next question' }).click();
  await option(page, 'Colander').click();
  await page.getByRole('button', { name: 'Check' }).click();
  await scan('checked, select all');
  await page.getByRole('button', { name: 'Next question' }).click();
  await option(page, 'Spatula').click();
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByRole('button', { name: 'See results' }).click();
  await scan('score');
});

test('dialogs trap Tab and return focus to the control that opened them', async ({ page }) => {
  await open(page);
  const opener = page.getByRole('button', { name: 'Import', exact: true });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Import questions' });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true);
  }
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(opener).toBeFocused();
});

test('the import and print dialogs keep Tab inside and close with Escape, also after a click on a blank part of them', async ({ page }) => {
  await open(page);
  await importKitchen(page);
  const importButton = page.getByRole('button', { name: 'Import', exact: true });
  const more = page.getByRole('button', { name: 'More actions' });
  const openers = [
    { name: 'Import questions', opener: importButton, show: () => importButton.press('Enter') },
    { name: 'Print', opener: more, show: async () => { await more.press('Enter'); await page.getByRole('menuitem', { name: 'Print' }).press('Enter'); } },
  ];
  for (const { name, opener, show } of openers) {
    await show();
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog.locator(':focus')).toHaveCount(1);
    for (const [key, landsOn] of [['Tab', dialog.getByRole('button', { name: 'Close' })], ['Shift+Tab', dialog.locator('.pq-button-primary')]] as const) {
      // The heading takes no focus, so the click leaves focus on the page behind.
      await dialog.getByRole('heading', { name }).click();
      await page.keyboard.press(key);
      await expect(landsOn).toBeFocused();
      for (let i = 0; i < 7; i += 1) {
        await page.keyboard.press(key);
        const ring = await dialog.locator(':focus').evaluate((el) => getComputedStyle(el).outlineStyle);
        expect(ring, 'focus is visible').toBe('solid');
      }
    }
    await dialog.getByRole('heading', { name }).click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  }
});

/**
 * With `dialog` open and focus lost by a click on its heading: the break note (a stand-in for the real one, which waits half an
 * hour) and the break ideas it opens keep their own keys, and one Escape closes one thing.
 */
async function expectNoteKeepsItsKeys(page: Page, dialog: Locator) {
  await page.evaluate(() => {
    const note = document.createElement('div');
    note.dataset.gloveNote = '';
    note.innerHTML = '<a href="/breaks">note link</a><button type="button">note close</button>';
    const ideas = document.createElement('dialog');
    ideas.id = 'ideas';
    ideas.innerHTML = '<button type="button">ideas close</button><button type="button">ideas next</button>';
    document.body.append(note, ideas);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) note.remove();
    });
  });
  const noteClose = page.getByRole('button', { name: 'note close' });
  await noteClose.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('link', { name: 'note link' })).toBeFocused();
  await dialog.getByRole('heading').first().click();
  await page.evaluate(() => (document.querySelector('#ideas') as HTMLDialogElement).showModal());
  await expect(page.getByRole('button', { name: 'ideas close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'ideas next' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#ideas')).not.toHaveAttribute('open');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('heading').first().click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(noteClose).toBeVisible();
}

test('a dialog leaves the keys of a break note on top of it alone', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expectNoteKeepsItsKeys(page, page.getByRole('dialog', { name: 'Import questions' }));
});

test('import: a file problem is announced and tied to Choose file, and the number found is announced', async ({ page }) => {
  // Kept on for the whole test: switching it on just before each press can be too late to catch the file picker.
  page.on('filechooser', () => {});
  await open(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import questions' });
  await dialog.getByRole('tab', { name: 'Paste' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('tab', { name: 'File' })).toBeFocused();
  await page.keyboard.press('Tab');
  const choose = dialog.getByRole('button', { name: 'Choose file', exact: true });
  await expect(choose).toBeFocused();
  for (const [name, text, message] of [
    ['quiz.pdf', 'x', 'Use a .csv, .tsv or .txt file.'],
    ['quiz.csv', 'question,option 1,option 2,correct\n', 'This file has no questions.'],
    ['quiz.csv', 'a,b\n1,2\n', 'The first row needs a "question" column.'],
  ] as const) {
    const picker = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await picker).setFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
    await expect(dialog.getByRole('alert')).toHaveText(message);
    await expect(choose).toHaveAccessibleDescription(message);
    await expect(choose).toBeFocused();
  }
  await page.getByLabel('Choose a file to import').setInputFiles({ name: 'quiz.csv', mimeType: 'text/csv', buffer: Buffer.from(kitchen) });
  await expect(dialog.getByRole('status')).toHaveText('3 of 3 questions');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Import 3 questions' }).press('Enter');
  await expect(page.getByTestId('pq-live')).toHaveText('3 questions imported.');
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeFocused();
});

test('the export menu, the print dialog and the import dialog, with an error too, are accessible and big enough to tap', async ({ page }) => {
  test.slow(); // twelve axe scans in one test
  await open(page);
  await importKitchen(page);
  await page.getByRole('button', { name: 'More actions' }).press('Enter');
  await expectAccessible(page, 'menu', 'export menu');
  await page.getByRole('menuitem', { name: 'Print' }).click();
  await expectAccessible(page, 'dialog', 'print');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('textbox', { name: 'Paste your questions' }).fill('Which tool beats eggs?\n*Whisk\nLadle\n\nWhich tool flips food?\nSpatula\nTongs');
  await expectAccessible(page, 'dialog', 'paste with a skipped question');
  await page.getByRole('tab', { name: 'File' }).click();
  await expectAccessible(page, 'dialog', 'file');
  const file = page.getByLabel('Choose a file to import');
  await file.setInputFiles({ name: 'quiz.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') });
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expectAccessible(page, 'dialog', 'file error');
  await file.setInputFiles({ name: 'quiz.csv', mimeType: 'text/csv', buffer: Buffer.from(kitchen) });
  await expect(page.getByTestId('pq-import-count')).toBeVisible();
  await expectAccessible(page, 'dialog', 'file preview');
});

test('the home page vial now says practice quiz and links to the builder, with the same picture', async ({ page }) => {
  await page.goto('/');
  const vial = page.locator('[data-platter-vial][data-name="practice quiz"]');
  await expect(vial).toHaveCount(1);
  await expect(vial).toHaveAttribute('data-href', '/practice-quiz');
  await expect(vial.locator('.platter-name')).toHaveText('practice quiz');
  await expect(vial.locator('img.platter-img')).toHaveAttribute('src', '/vials/v2/vial-learn-mode.webp');
  await expect(page.locator('[data-platter-vial][data-name="learn"]')).toHaveCount(0);
});
