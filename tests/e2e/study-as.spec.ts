import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { VISIT_STORAGE_KEY } from '../../src/islands/stickynotekeys';
import { isDesktopOfEachEngine } from './projects';

/**
 * "Study this set as..." (docs/proposals/one-study-app.md, plan P10) from each builder. The set never leaves the page:
 * nothing in the address, no request that carries it, nothing in the browser's storage. Neutral words only.
 */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
const fruit: Array<[string, string]> = [['apple', 'fruit'], ['red', 'colour'], ['pear', 'fruit'], ['blue', 'colour']];
const capitals: Array<[string, string]> = [['France', 'Paris'], ['Japan', 'Tokyo'], ['Peru', 'Lima'], ['Kenya', 'Nairobi']];

const settled = (page: Page) => page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Study this set as' });
const summary = (page: Page) => page.getByTestId('study-as-summary');
const start = (page: Page) => dialog(page).getByRole('button', { name: 'Study', exact: true });

async function axe(page: Page) {
  // The dialog and the learn cards rise in; colours are measured once they are still.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((animation) => animation.finished)));
  const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
}

async function makeCards(page: Page, rows: Array<[string, string]>) {
  await page.goto('/cards');
  await settled(page);
  await page.getByRole('button', { name: 'New set' }).click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Neutral words');
  const cards = page.locator('[data-card-id]');
  while ((await cards.count()) < rows.length) await page.getByRole('button', { name: 'Add card' }).click();
  for (const [i, [front, back]] of rows.entries()) {
    await cards.nth(i).locator('[data-control="front"]').fill(front);
    await cards.nth(i).locator('[data-control="back"]').fill(back);
  }
}

async function openSwitcher(page: Page, menu: 'More actions' | 'More options' = 'More actions') {
  await page.getByRole('button', { name: menu }).click();
  await page.getByRole('menuitem', { name: 'Study this set as…' }).click();
  await expect(dialog(page)).toBeVisible();
}

async function pick(page: Page, mode: string) {
  await dialog(page).getByRole('radio', { name: mode, exact: true }).check();
}

test('each builder’s menu has its export entries and Study this set as', async ({ page }) => {
  page.on('dialog', (box) => void box.accept());
  const items = page.getByRole('menuitem');
  await makeCards(page, fruit);
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(items).toHaveText(['CSV', 'Print', 'Study this set as…']);
  await page.goto('/fill-in');
  await settled(page);
  const more = page.getByRole('button', { name: 'More options' });
  await more.click();
  await expect(items).toHaveText(['Print', 'Export CSV', 'Export study set', 'Import CSV or study set']);
  await page.keyboard.press('Escape');
  await page.locator('input[type="file"]').setInputFiles({ name: 'lines.csv', mimeType: 'text/csv', buffer: Buffer.from('The sky is [[blue]].\r\n') });
  await expect(page.locator('[data-line]')).toContainText('blue');
  await more.click();
  await expect(items).toHaveText(['Print', 'Export CSV', 'Export study set', 'Study this set as…', 'Import CSV or study set']);
});

test('cards open in every other tool, and the cards are as they were', async ({ page }) => {
  test.slow();
  await makeCards(page, fruit);
  await openSwitcher(page);
  await expect(dialog(page).getByRole('radio')).toHaveCount(4);
  await expect(dialog(page).getByText(/matching|label it/i)).toHaveCount(0);

  await pick(page, 'Learn');
  await expect(summary(page)).toHaveText('4 of 4 ready for Learn');
  await start(page).click();
  await expect(page.getByTestId('study-as-learn').getByTestId('learn-prompt')).toHaveText('apple');
  await axe(page);
  await page.getByRole('button', { name: 'Back to editing' }).click();
  await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();

  await openSwitcher(page);
  await pick(page, 'Fill-in');
  await expect(dialog(page).getByText('apple: [[fruit]]')).toBeVisible();
  await start(page).click();
  await page.getByTestId('study-as-fill-in').getByRole('textbox', { name: 'Blank 1' }).fill('fruit');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('study-as-fill-in')).toContainText('Correct');
  await axe(page);
  await page.getByRole('button', { name: 'Back to editing' }).click();

  await openSwitcher(page);
  await pick(page, 'Organizer');
  await expect(dialog(page).getByText('We made 1 organizer from 4. Review it.')).toBeVisible();
  await start(page).click();
  const board = page.getByTestId('organizer');
  await expect(board.getByRole('button', { name: '1. fruit' })).toBeVisible();
  await board.locator('[data-item]').first().focus();
  await page.keyboard.press('1');
  await board.getByRole('button', { name: 'Check' }).click();
  await axe(page);
  await page.getByRole('button', { name: 'Back to editing' }).click();

  const cards = page.locator('[data-card-id]');
  await expect(cards).toHaveCount(4);
  for (const [i, [front, back]] of fruit.entries()) {
    await expect(cards.nth(i).locator('[data-control="front"]')).toHaveValue(front);
    await expect(cards.nth(i).locator('[data-control="back"]')).toHaveValue(back);
  }
});

test('what was refused, too long and filled in is listed before studying, and what was filled in can be changed', async ({ page }) => {
  await makeCards(page, [...capitals, ['half', ''], ['long', 'word '.repeat(70).trim()]]);
  await openSwitcher(page);
  await pick(page, 'Practice quiz');
  await expect(summary(page)).toHaveText('4 of 6 ready for Practice quiz');
  await expect(dialog(page).getByRole('heading', { name: '1 cannot become a question and stays in your set' })).toBeVisible();
  await expect(dialog(page).getByRole('heading', { name: '1 is too long and stays in your set' })).toBeVisible();
  await expect(dialog(page).getByText('Limit: 300.')).toBeVisible();
  await expect(dialog(page).getByRole('heading', { name: 'We filled in 4. Review them.' })).toBeVisible();
  await axe(page);

  const edit = dialog(page).getByRole('button', { name: 'Edit what we filled in' }).first();
  await edit.click();
  const question = dialog(page).getByRole('textbox', { name: 'Question' });
  await expect(question).toBeFocused();
  await question.fill('');
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Part of it is empty.');
  await axe(page);
  await question.fill('Capital of France');
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(edit).toBeFocused();

  await start(page).click();
  const quiz = page.getByTestId('study-as-quiz');
  await expect(quiz.getByRole('heading', { level: 1 })).toHaveText('Capital of France');
  await expect(quiz.getByRole('heading', { level: 1 })).toBeFocused();
  await quiz.getByRole('radio', { name: /Paris/ }).check();
  await quiz.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByTestId('pq-feedback')).toContainText('Correct.');
  await axe(page);
  await page.getByRole('button', { name: 'Back to editing' }).click();
  await expect(page.locator('[data-card-id]').first().locator('[data-control="front"]')).toHaveValue('France');
});

test('a tool the set cannot open says why and does not start', async ({ page }) => {
  await makeCards(page, capitals.slice(0, 3));
  await openSwitcher(page);
  await pick(page, 'Organizer');
  await expect(summary(page)).toHaveText('0 of 3 ready for Organizer');
  await expect(dialog(page).getByText(/A sort needs 4 to 12 cards/).first()).toBeVisible();
  await expect(start(page)).toHaveAttribute('aria-disabled', 'true');
  await start(page).click({ force: true });
  await expect(dialog(page)).toBeVisible();
});

test('nothing of the set is stored, sent or put in the address', async ({ page }) => {
  const snapshot = () => page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
  const sent: string[] = [];
  page.on('request', (request) => sent.push(`${request.url()} ${request.postData() ?? ''}`));
  await makeCards(page, fruit);
  const before = await snapshot();
  const address = page.url();
  await openSwitcher(page);
  await pick(page, 'Organizer');
  await start(page).click();
  const board = page.getByTestId('organizer');
  // Place every item in the first group and check: two are right, which the lesson's own board would save.
  for (const word of ['apple', 'pear', 'red', 'blue']) {
    await board.getByRole('button', { name: word, exact: true }).focus();
    await page.keyboard.press('1');
  }
  await board.getByRole('button', { name: 'Check' }).click();
  await expect(board.getByText('2 of 4 sorted correctly').first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(await snapshot()).toBe(before);
  expect(page.url()).toBe(address);
  expect(sent.filter((line) => /apple|Neutral(%20| )words/i.test(line))).toEqual([]);
});

test('the dialog works by keyboard: Escape closes it, Tab stays inside, focus goes back', async ({ page }, info) => {
  test.skip(!isDesktopOfEachEngine(info), 'keyboard path: one run per engine');
  await makeCards(page, capitals);
  const more = page.getByRole('button', { name: 'More actions' });
  await more.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Study this set as…' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByRole('radio', { name: 'Learn' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(dialog(page).getByRole('radio', { name: 'Practice quiz' })).toBeChecked();
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(more).toBeFocused();
});

test('closing leaves no other tool’s stylesheet behind, so the builder prints as before', async ({ page }) => {
  await makeCards(page, fruit);
  const sheets = () => page.evaluate(() => [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((link) => link.href));
  const before = await sheets();
  await openSwitcher(page);
  await pick(page, 'Fill-in');
  await start(page).click();
  await expect(page.getByTestId('study-as-fill-in')).toBeVisible();
  expect((await sheets()).length).toBeGreaterThan(before.length);
  await page.getByRole('button', { name: 'Back to editing' }).click();
  expect(await sheets()).toEqual(before);
});

test('if the switcher cannot load, the set stays and a message says so', async ({ page }) => {
  await makeCards(page, fruit);
  await page.route(/\/_astro\/StudyAs\.[^/]+\.js/, (route) => route.abort());
  const said = new Promise<string>((resolve) => page.once('dialog', (box) => { resolve(box.message()); void box.accept(); }));
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Study this set as…' }).click();
  expect(await said).toContain('could not open');
  await expect(page.locator('[data-card-id]').first().locator('[data-control="front"]')).toHaveValue('apple');
});

test('a practice quiz opens as cards', async ({ page }) => {
  await page.goto('/practice-quiz');
  await settled(page);
  const question = page.getByRole('textbox', { name: /^Question/ }).first();
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Study this set as…' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await question.fill('Which one is a fruit?');
  const choices = page.getByRole('textbox', { name: /choice/i });
  await choices.nth(0).fill('apple');
  await choices.nth(1).fill('red');
  await page.getByRole('checkbox').first().click();
  await openSwitcher(page);
  await pick(page, 'Cards');
  await expect(summary(page)).toHaveText('1 of 1 ready for Cards');
  await start(page).click();
  await expect(page.getByTestId('flashcards-face')).toContainText('Which one is a fruit?');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByTestId('flashcards-face')).toContainText('apple');
  await axe(page);
  await page.getByRole('button', { name: 'Back to editing' }).click();
  await expect(question).toHaveValue('Which one is a fruit?');
});

test('a fill-in opens as cards, and a line with no blank is listed', async ({ page }) => {
  await page.goto('/fill-in');
  await settled(page);
  await page.locator('input[type="file"]').setInputFiles({ name: 'lines.csv', mimeType: 'text/csv', buffer: Buffer.from('The sky is [[blue]].\r\nA heading\r\n') });
  await expect(page.getByText('A heading')).toBeVisible();
  await openSwitcher(page, 'More options');
  await pick(page, 'Cards');
  await expect(summary(page)).toHaveText('1 of 2 ready for Cards');
  await expect(dialog(page).getByText('It has no blank.')).toBeVisible();
  await start(page).click();
  await expect(page.getByTestId('flashcards-face')).toContainText('The sky is ____.');
  await axe(page);
  await page.getByRole('button', { name: 'Back to editing' }).click();
  await expect(page.getByRole('button', { name: 'More options' })).toBeFocused();
  await expect(page.getByText('A heading')).toBeVisible();
});

test('two cards that ask the same never mark each other’s answer wrong', async ({ page }) => {
  await makeCards(page, [['A fruit', 'apple'], ['A fruit', 'pear'], ['a  fruit.', 'plum'], ['A colour', 'red'], ['A colour', 'blue'], ['A city', 'Lima']]);
  await openSwitcher(page);
  await pick(page, 'Practice quiz');
  await start(page).click();
  const quiz = page.getByTestId('study-as-quiz');
  for (const right of ['apple', 'pear', 'plum']) {
    await expect(quiz.getByRole('heading', { level: 1 })).toHaveText(/a\s+fruit/i);
    const texts = await quiz.locator('.pq-option-text').allTextContents();
    expect(texts.filter((text) => ['apple', 'pear', 'plum'].includes(text))).toEqual([right]);
    await quiz.getByRole('radio', { name: new RegExp(right) }).check();
    await quiz.getByRole('button', { name: 'Check' }).click();
    await expect(page.getByTestId('pq-feedback')).toContainText('Correct.');
    await quiz.getByRole('button', { name: 'Next question' }).click();
  }
});

test('answers that read the same make one organizer group', async ({ page }) => {
  await makeCards(page, [['apple', 'Fruit'], ['red', 'colour'], ['pear', 'fruit'], ['blue', 'colour']]);
  await openSwitcher(page);
  await pick(page, 'Organizer');
  await expect(dialog(page).getByRole('heading', { name: 'We made 1 organizer from 4. Review it.' })).toBeVisible();
  await start(page).click();
  const board = page.getByTestId('organizer');
  await expect(board.getByRole('button', { name: /^\d\. (fruit|colour)$/i })).toHaveText(['1. Fruit', '2. colour']);
});

test('changes are kept: Escape closes the form first, another tool keeps a draft, and studying keeps what was saved', async ({ page }) => {
  await makeCards(page, capitals);
  await openSwitcher(page);
  await pick(page, 'Fill-in');
  const edits = dialog(page).getByRole('button', { name: 'Edit what we filled in' });
  const line = dialog(page).getByRole('textbox', { name: /^Line/ });

  await edits.first().click();
  await page.keyboard.press('Escape');
  await expect(line).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
  await expect(edits.first()).toBeFocused();

  await edits.first().click();
  await line.fill('Capital of France: [[Paris]]');
  await start(page).click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Finish or cancel this edit first.');
  await expect(line).toBeFocused();
  await axe(page);
  await pick(page, 'Learn');
  await expect(line).toHaveCount(0);
  await pick(page, 'Fill-in');
  await expect(line).toHaveValue('Capital of France: [[Paris]]');

  // Closing the dialog keeps the draft too.
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await openSwitcher(page);
  await expect(line).toHaveValue('Capital of France: [[Paris]]');
  await dialog(page).getByRole('button', { name: 'Done' }).click();

  await start(page).click();
  await expect(page.getByTestId('study-as-fill-in')).toContainText('Capital of France');
  await page.getByRole('button', { name: 'Back to editing' }).click();
  await openSwitcher(page);
  await expect(dialog(page).getByText('Capital of France: [[Paris]]')).toBeVisible();
  await page.keyboard.press('Escape');

  // The card itself changed, so the old change is not put on it, and the dialog says so.
  await page.locator('[data-card-id]').first().locator('[data-control="front"]').fill('Paris is in');
  await openSwitcher(page);
  await expect(dialog(page).getByText('Paris is in: [[Paris]]')).toBeVisible();
  await expect(dialog(page).getByText('1 earlier change was left out because the set changed.')).toBeVisible();
  // Said once.
  await page.keyboard.press('Escape');
  await openSwitcher(page);
  await expect(dialog(page).getByText('Paris is in: [[Paris]]')).toBeVisible();
  await expect(dialog(page).getByText(/earlier change/)).toHaveCount(0);
});

test('Learn accepts every answer the fill-in accepts', async ({ page }) => {
  await page.goto('/fill-in');
  await settled(page);
  await page.locator('input[type="file"]').setInputFiles({ name: 'lines.csv', mimeType: 'text/csv', buffer: Buffer.from('Grass is [[green|verdant]].\r\n') });
  await expect(page.locator('[data-line]')).toContainText('green');
  await openSwitcher(page, 'More options');
  await expect(dialog(page).getByRole('radio')).toHaveCount(3);
  await expect(dialog(page).getByRole('radio', { name: 'Organizer' })).toHaveCount(0);
  await pick(page, 'Learn');
  await start(page).click();
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: 'Next card' }).click();
  await page.getByRole('textbox', { name: 'Your answer' }).fill('verdant');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('learn-feedback')).toContainText('Correct.');
});

test('printing from Learn on the quiz page prints the card, not a blank sheet', async ({ page }) => {
  await page.goto('/practice-quiz');
  await settled(page);
  await page.getByRole('textbox', { name: /^Question/ }).first().fill('Which one is a fruit?');
  const choices = page.getByRole('textbox', { name: /choice/i });
  await choices.nth(0).fill('apple');
  await choices.nth(1).fill('red');
  await page.getByRole('checkbox').first().click();
  await openSwitcher(page);
  await pick(page, 'Learn');
  await start(page).click();
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('learn-prompt')).toBeVisible();
});

test('the same problem twice is read out twice', async ({ page }) => {
  await makeCards(page, capitals);
  await openSwitcher(page);
  await pick(page, 'Fill-in');
  await dialog(page).getByRole('button', { name: 'Edit what we filled in' }).first().click();
  const alert = dialog(page).getByRole('alert');
  await dialog(page).getByRole('textbox', { name: /^Line/ }).fill('No blank');
  // A screen reader reads an alert when it appears, so each try has to make a new one.
  for (const [button, words] of [['Done', 'It has no blank.'], ['Study', 'Finish or cancel this edit first.']] as const) {
    await dialog(page).getByRole('button', { name: button, exact: true }).click();
    await expect(alert).toHaveText(words);
    await alert.evaluate((el) => el.setAttribute('data-first', ''));
    await dialog(page).getByRole('button', { name: button, exact: true }).click();
    await expect(dialog(page).locator('[role="alert"]:not([data-first])')).toHaveText(words);
  }
});

test('focus is never lost when a control goes away', async ({ page }) => {
  await makeCards(page, capitals);
  await openSwitcher(page);
  await pick(page, 'Fill-in');
  const edit = dialog(page).getByRole('button', { name: 'Edit what we filled in' }).nth(1);
  for (const button of ['Cancel', 'Done']) {
    await edit.press('Enter');
    await expect(dialog(page).getByRole('textbox', { name: /^Line/ })).toBeFocused();
    await dialog(page).locator('form').getByRole('button', { name: button }).press('Enter');
    await expect(edit).toBeFocused();
  }
  await start(page).press('Enter');
  await expect(page.getByTestId('study-as-fill-in').getByRole('textbox', { name: 'Blank 1' })).toBeFocused();
  await page.getByRole('button', { name: 'Back to editing' }).press('Enter');
  await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
  await openSwitcher(page);
  await pick(page, 'Learn');
  await start(page).press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Neutral words: Learn' })).toBeFocused();
});

test('the real break note shows over the dialog, closes with its own button, and leaves an open edit as it was', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-24T12:00:00Z') });
  await makeCards(page, capitals);
  await page.waitForFunction((key) => sessionStorage.getItem(key) !== null, VISIT_STORAGE_KEY);
  await openSwitcher(page);
  await pick(page, 'Fill-in');
  await dialog(page).getByRole('button', { name: 'Edit what we filled in' }).first().click();
  const line = dialog(page).getByRole('textbox', { name: /^Line/ });
  await line.fill('Capital of France: [[Paris]]');
  // The note waits while a text box has focus.
  await dialog(page).getByRole('radio', { name: 'Fill-in' }).focus();
  await page.clock.fastForward(31 * 60_000);
  const note = page.getByTestId('glove-note');
  await expect(async () => {
    await page.clock.runFor(1_000);
    await expect(note).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 20_000 });
  expect(await dialog(page).evaluate((el) => { const box = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(box.left + 8, box.top + 8)); })).toBe(false);
  await note.getByRole('button', { name: 'close glove note' }).click();
  await expect(note).toHaveCount(0);
  await expect(line).toHaveValue('Capital of France: [[Paris]]');
  // Focus may be back on the page, and Escape still closes one thing at a time.
  await page.keyboard.press('Escape');
  await expect(line).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
});

for (const [what, files] of [['its code', '**/StudyAs.*.js'], ['its styles', '**/study-as.*.css']] as const) {
  test(`while ${what} is slow, the switcher says it is opening and never opens over a student who is typing`, async ({ page }) => {
    await makeCards(page, capitals);
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(files, async (route) => {
      await held;
      await route.continue();
    });
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Study this set as…' }).click();
    const loading = page.getByTestId('study-as-loading');
    await expect(loading).toHaveText('Opening…');
    const front = page.locator('[data-control="front"]').first();
    await front.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' is');
    release();
    const ready = loading.getByRole('button', { name: 'Open study options' });
    await expect(ready).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await expect(front).toBeFocused();
    await page.keyboard.type(' home to');
    await expect(front).toHaveValue('France is home to');
    await axe(page);

    // It opens on the set as it is by then, not as it was when the menu was used.
    await ready.click();
    await expect(dialog(page)).toBeVisible();
    await expect(loading).toHaveCount(0);
    await pick(page, 'Fill-in');
    await expect(dialog(page).getByText('France is home to: [[Paris]]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
  });
}

test('a waiting "Open study options" goes away when the switcher is opened another way', async ({ page }) => {
  await makeCards(page, capitals);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/StudyAs.*.js', async (route) => {
    await held;
    await route.continue();
  });
  const wait = async () => {
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Study this set as…' }).click();
    await page.locator('[data-control="front"]').first().click();
    await page.keyboard.type('x');
  };
  await wait();
  release();
  const loading = page.getByTestId('study-as-loading');
  await expect(loading.getByRole('button', { name: 'Open study options' })).toBeVisible();
  await openSwitcher(page);
  await expect(loading).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(loading).toHaveCount(0);
});

test('a problem in an edit is in view, above the fields', async ({ page }) => {
  await makeCards(page, fruit);
  await openSwitcher(page);
  const alert = dialog(page).getByRole('alert');
  const inView = async (words: string) => {
    await expect(alert).toHaveText(words);
    await expect(alert).toBeInViewport({ ratio: 1 });
    // In view of the dialog's own scrolling area too, not under its buttons.
    expect(await alert.evaluate((el) => {
      const [box, area] = [el.getBoundingClientRect(), el.closest('.pq-dialog-body')!.getBoundingClientRect()];
      return box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
    })).toBe(true);
  };
  for (const [tool, field] of [['Practice quiz', 'Question'], ['Organizer', 'Group 1']] as const) {
    if (tool === 'Practice quiz') {
      // Four different answers are needed for a question.
      await page.keyboard.press('Escape');
      for (const [i, back] of ['one', 'two', 'three', 'four'].entries()) await page.locator('[data-card-id]').nth(i).locator('[data-control="back"]').fill(back);
      await openSwitcher(page);
    }
    await pick(page, tool);
    await dialog(page).getByRole('button', { name: 'Edit what we filled in' }).last().click();
    await start(page).click();
    await inView('Finish or cancel this edit first.');
    await dialog(page).getByRole('textbox', { name: field }).fill('');
    await dialog(page).getByRole('button', { name: 'Done' }).click();
    await inView('Part of it is empty.');
    await axe(page);
    await page.keyboard.press('Escape');
  }
});

test.describe('a waiting "Open study options" goes away when the student leaves the builder’s edit view', () => {
  /** Opens the switcher with its code held back, writes something, then lets it load. */
  async function wait(page: Page, menu: 'More actions' | 'More options', write: () => Promise<void>) {
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/StudyAs.*.js', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByRole('button', { name: menu }).click();
    await page.getByRole('menuitem', { name: 'Study this set as…' }).click();
    await write();
    release();
    await expect(page.getByRole('button', { name: 'Open study options' })).toBeVisible();
  }
  const gone = async (page: Page) => {
    await expect(page.getByTestId('study-as-loading')).toHaveCount(0);
    await expect(dialog(page)).toHaveCount(0);
  };

  test('cards', async ({ page }) => {
    await makeCards(page, capitals);
    await wait(page, 'More actions', async () => {
      await page.locator('[data-control="front"]').first().click();
      await page.keyboard.type('x');
    });
    // It never lies over a card's own buttons.
    const toast = (await page.getByTestId('study-as-loading').boundingBox())!;
    const buttons = await page.locator('[data-card-id]').first().getByRole('button').evaluateAll((els) => els.map((el) => { const { left, right } = el.getBoundingClientRect(); return { left, right }; }));
    expect(buttons.length).toBeGreaterThan(2);
    for (const { left, right } of buttons) expect(right <= toast.x || left >= toast.x + toast.width).toBe(true);
    await page.getByRole('button', { name: 'Study', exact: true }).first().click();
    await expect(page.getByTestId('flashcards-study')).toBeVisible();
    await gone(page);
    await page.getByRole('button', { name: 'Edit set' }).click();
    await gone(page);
  });

  test('practice quiz', async ({ page }) => {
    await page.goto('/practice-quiz');
    await settled(page);
    const question = page.getByRole('textbox', { name: /^Question/ }).first();
    await question.fill('Which one is a fruit?');
    const choices = page.getByRole('textbox', { name: /choice/i });
    await choices.nth(0).fill('apple');
    await choices.nth(1).fill('red');
    await page.getByRole('checkbox').first().click();
    await wait(page, 'More actions', async () => {
      await question.click();
      await page.keyboard.type('x');
    });
    await page.getByRole('button', { name: 'Take quiz' }).click();
    await expect(page.getByTestId('pq-options')).toBeVisible();
    await gone(page);
  });

  test('fill-in', async ({ page }) => {
    await page.goto('/fill-in');
    await settled(page);
    await page.locator('input[type="file"]').setInputFiles({ name: 'lines.csv', mimeType: 'text/csv', buffer: Buffer.from('The sky is [[blue]].\r\n') });
    await expect(page.locator('[data-line]')).toContainText('blue');
    await wait(page, 'More options', async () => {
      await page.getByRole('textbox', { name: 'Title' }).click();
      await page.keyboard.type('x');
    });
    await page.getByRole('button', { name: 'Study', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Blank 1' })).toBeVisible();
    await gone(page);
    await page.getByRole('button', { name: 'Back to editing' }).click();
    await expect(page.locator('[data-line]')).toContainText('blue');
    await gone(page);
  });
});

test('a change that Learn cannot use is still there in Cards', async ({ page }) => {
  await page.goto('/fill-in');
  await settled(page);
  await page.locator('input[type="file"]').setInputFiles({ name: 'lines.csv', mimeType: 'text/csv', buffer: Buffer.from('The sky is [[blue]].\r\n') });
  await expect(page.locator('[data-line]')).toContainText('blue');
  await openSwitcher(page, 'More options');
  await pick(page, 'Cards');
  await dialog(page).getByRole('button', { name: 'Edit what we filled in' }).click();
  await dialog(page).getByRole('textbox', { name: 'Back' }).fill('...');
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await pick(page, 'Learn');
  await expect(dialog(page).getByText('1 earlier change cannot be used in Learn.')).toBeVisible();
  await page.keyboard.press('Escape');
  await openSwitcher(page, 'More options');
  await pick(page, 'Cards');
  await expect(dialog(page).getByText('...', { exact: true })).toBeVisible();
  await expect(dialog(page).getByText(/earlier change/)).toHaveCount(0);
});
