import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { markPanelsSeen } from './clock';

/** The one import and export dialog of flashcards, the practice quiz, fill-in and the notebook (one-study-app.md, plan P9). */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
const now = '2026-12-24T10:00:00Z';
const base = { status: 'draft', tags: [], sourceIds: [], created: now, updated: now };

const kitchen = JSON.stringify({
  format: 'cueory-study-set', version: 1, id: 'set-kitchen-1', title: 'Kitchen', description: '', language: 'en', created: now, updated: now,
  author: { name: '', origin: 'user' }, sample: false, scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [],
  items: [
    { ...base, id: 't1', kind: 'term', front: 'Whisk', back: 'Beats eggs', hint: 'Wire' },
    { ...base, id: 't2', kind: 'term', front: 'Ladle', back: 'Serves soup' },
    { ...base, id: 'm1', kind: 'mcq', stem: 'Which tool flips food?', answerType: 'single', choices: [{ id: 'a', text: 'Spatula' }, { id: 'b', text: 'Zester' }], answer: ['a'], rationale: '', choiceRationales: {} },
    { ...base, id: 'c1', kind: 'cloze', text: 'Stir the [[soup]].', distractors: [] },
    { ...base, id: 'n1', kind: 'note', title: 'Shopping list', doc: null, courseId: 'fundamentals', trashed: false },
  ],
});
const file = (name: string, text: string) => ({ name, mimeType: name.endsWith('.json') ? 'application/json' : 'text/csv', buffer: Buffer.from(text) });
const dialog = (page: Page) => page.getByTestId('study-set-dialog');
const heading = (page: Page, name: string) => dialog(page).getByRole('heading', { name, exact: true });

async function go(page: Page, path: string) {
  await markPanelsSeen(page);
  await page.goto(path);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
}

async function openCards(page: Page) {
  await go(page, '/cards');
  await page.getByRole('button', { name: 'New set' }).click();
}

async function scan(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((node) => node.target).join(' ')}`)).toEqual([]);
}

async function noSideways(page: Page) {
  expect(await dialog(page).evaluate((el) => [el, ...el.querySelectorAll('.ss-body')].every((box) => box.scrollWidth <= box.clientWidth + 1))).toBe(true);
}

test('flashcards: a study set shows what carries over, what was filled in and what cannot, and adds to the cards', async ({ page }) => {
  await openCards(page);
  await page.locator('[data-control="front"]').first().fill('Mine');
  await page.getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('tab', { name: 'File' }).click();
  await dialog(page).getByLabel('Study set or CSV file').setInputFiles(file('kitchen.cueory.json', kitchen));
  await expect(heading(page, 'These 2 carry over')).toBeVisible();
  await expect(heading(page, 'We filled in 2 (review them)')).toBeVisible();
  await expect(heading(page, 'This 1 cannot become a flashcard')).toBeVisible();
  await expect(dialog(page).getByText('Shopping list')).toBeVisible();
  await expect(dialog(page).getByText('Not imported: 1 hint.')).toBeVisible();
  await expect(dialog(page).getByRole('list', { name: 'Cards to import' })).toBeFocused();
  await scan(page);
  await noSideways(page);

  // A filled-in card can be changed first, and one that is not finished holds the import back.
  await dialog(page).getByRole('button', { name: 'Edit: Which tool flips food?' }).click();
  const back = dialog(page).getByRole('textbox', { name: 'Back' });
  await back.fill('');
  await expect(dialog(page).getByRole('alert')).toHaveText('The back needs at least 1 character.');
  await expect(dialog(page).getByRole('button', { name: 'Import 4 cards' })).toHaveAttribute('aria-disabled', 'true');
  await scan(page);
  await back.fill('A spatula');
  await dialog(page).getByRole('button', { name: 'Import 4 cards' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import' })).toBeFocused();
  const fronts = await page.locator('[data-control="front"]').evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
  expect(fronts).toEqual(['Mine', 'Whisk', 'Ladle', 'Which tool flips food?', 'Stir the ____.']);
  await expect(page.locator('[data-control="back"]').nth(3)).toHaveValue('A spatula');
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Kitchen');
});

test('flashcards: Export saves a study set that opens in the quiz, and an unfinished card is named', async ({ page }) => {
  await openCards(page);
  for (const [i, [front, back]] of [['-ish', 'Somewhat'], ['Whisk', 'Beats eggs'], ['Ladle', '']].entries()) {
    await page.locator('[data-control="front"]').nth(i).fill(front!);
    await page.locator('[data-control="back"]').nth(i).fill(back!);
  }
  await page.getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('tab', { name: 'Paste' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(dialog(page).getByRole('tab', { name: 'Export' })).toBeFocused();
  await expect(page.getByRole('dialog', { name: 'Export cards' })).toBeVisible();
  await expect(dialog(page).getByText('Ladle: The back needs at least 1 character.')).toHaveCount(2);
  await expect(dialog(page).getByRole('button', { name: 'Save as JSON' })).toHaveAttribute('aria-disabled', 'true');
  await scan(page);
  await noSideways(page);
  await page.keyboard.press('Escape');
  await page.locator('[data-control="back"]').nth(2).fill('Serves soup');
  await page.getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('tab', { name: 'Export' }).click();
  const [saved] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Save as JSON' }).click()]);
  expect(saved.suggestedFilename()).toBe('flashcards.cueory.json');
  const [older] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Save Flashcards CSV' }).click()]);
  expect(readFileSync((await older.path())!, 'utf8')).toContain("'-ish,Somewhat");
  const text = readFileSync((await saved.path())!, 'utf8');

  page.on('dialog', (native) => void native.accept());
  await go(page, '/practice-quiz');
  await page.getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('tab', { name: 'File' }).click();
  await dialog(page).getByLabel('Choose a file to import').setInputFiles(file('flashcards.cueory.json', text));
  await expect(heading(page, 'These 3 cannot become questions')).toBeVisible();
  await expect(dialog(page).getByText('Too few different answers to make choices.')).toHaveCount(3);
  await expect(page.getByTestId('pq-import-count')).toHaveText('0 of 3 questions');
  await expect(dialog(page).getByRole('button', { name: 'Import questions' })).toHaveAttribute('aria-disabled', 'true');
});

test('practice quiz: a CSV with a picture in the quiz opens Export first and says what is left out', async ({ page }) => {
  await go(page, '/practice-quiz');
  await page.getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('textbox', { name: 'Paste your questions' }).fill('Which tool flips food?\n*Spatula\nZester');
  await dialog(page).getByRole('button', { name: 'Import 1 question' }).click();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await page.locator('input[type=file][aria-label="Image file for question 1"]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('.pq-app img[src^="data:image/"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'CSV' }).click();
  await expect(page.getByRole('dialog', { name: 'Export questions' })).toBeVisible();
  await expect(dialog(page).getByText('Not exported: 1 picture.')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
});

test('fill-in: a set with other items opens the dialog first, and nothing is added until Import', async ({ page }) => {
  await go(page, '/fill-in');
  await expect(page.getByRole('button', { name: 'Add line' })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(file('kitchen.cueory.json', kitchen));
  await expect(page.getByRole('dialog', { name: 'Import lines' })).toBeVisible();
  await expect(heading(page, 'This 1 carries over')).toBeVisible();
  await expect(heading(page, 'We filled in 3 (review them)')).toBeVisible();
  await expect(dialog(page).getByText('Whisk: [[Beats eggs]]').first()).toBeVisible();
  await expect(page.locator('.fi-row')).toHaveCount(1);
  await scan(page);
  await dialog(page).getByRole('button', { name: 'Import 4 lines' }).click();
  await expect(page.locator('.fi-row')).toHaveCount(4);

  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Export study set' }).click();
  const [saved] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Save as JSON' }).click()]);
  expect(saved.suggestedFilename()).toBe('kitchen.cueory.json');
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'More options' })).toBeFocused();
});

test('notebook: Export all saves a study set that Import adds next to the pages that are there', async ({ page }) => {
  await go(page, '/notebook?preview=1');
  await expect(page.locator('.nb-prose')).toBeVisible();
  await page.locator('.nb-prose').click();
  await page.keyboard.type('Buy flour');
  const sidebar = page.getByRole('button', { name: 'Export all' });
  if (!(await sidebar.isVisible())) await page.getByRole('button', { name: /pages|sidebar/i }).first().click();
  await sidebar.click();
  await expect(page.getByRole('dialog', { name: 'Export pages' })).toBeVisible();
  await scan(page);
  const [saved] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Save as JSON' }).click()]);
  const text = readFileSync((await saved.path())!, 'utf8');
  expect(text).toContain('Buy flour');
  const [backup] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Save Notebook backup' }).click()]);
  expect(JSON.parse(readFileSync((await backup.path())!, 'utf8'))).toMatchObject({ version: 1, pages: [{ courseId: 'fundamentals' }] });
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await page.getByLabel('Import notebook file').setInputFiles(file('notebook.cueory.json', text.replace('Untitled', 'From the file')));
  await expect(page.getByRole('textbox', { name: /title/i }).first()).toHaveValue('From the file');
  await expect(page.locator('.nb-prose')).toContainText('Buy flour');
});

test('a bad file is explained in words, and Tab stays in the dialog', async ({ page }) => {
  await openCards(page);
  await page.getByRole('button', { name: 'Import' }).focus();
  await page.keyboard.press('Enter');
  await dialog(page).getByRole('tab', { name: 'File' }).click();
  const input = dialog(page).getByLabel('Study set or CSV file');
  for (const [name, text, message] of [
    ['a.json', '{"a":', 'This file is not readable JSON.'],
    ['b.json', '{"a":1}', 'This is not a Cueory study set.'],
    ['c.png', 'x', 'Use a .cueory.json, .csv, .tsv or .txt file.'],
    ['d.csv', '', 'This file is empty.'],
    ['e.json', kitchen.replace('"front":"Whisk"', '"front":""'), 'Item 1: The front needs at least 1 character.'],
  ] as const) {
    await input.setInputFiles(file(name, text));
    await expect(dialog(page).getByRole('alert')).toHaveText(message);
  }
  await scan(page);
  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press(i < 6 ? 'Tab' : 'Shift+Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Import' })).toBeFocused();
});
