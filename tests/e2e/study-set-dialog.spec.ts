import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { VISIT_STORAGE_KEY } from '../../src/islands/stickynotekeys';
import { markPanelsSeen } from './clock';
import { expectAccessible } from './expect-accessible';
import { sizeOf } from './projects';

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

test('Tab continues in document order from a newly shown import row', async ({ page }) => {
  await openCards(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog(page).getByRole('tab', { name: 'File' }).click();
  const large = JSON.stringify({
    ...JSON.parse(kitchen),
    id: 'set-kitchen-large',
    items: Array.from({ length: 51 }, (_, i) => ({
      ...base,
      id: `tool-${i + 1}`,
      kind: 'term',
      front: `Kitchen tool ${i + 1}`,
      back: `Use ${i + 1}`,
      hint: 'Everyday tool',
    })),
  });
  await dialog(page).getByLabel('Study set or CSV file').setInputFiles(file('kitchen.cueory.json', large));
  const more = dialog(page).getByRole('button', { name: 'Show 1 more' });
  await more.focus();
  await page.keyboard.press('Enter');
  const list = dialog(page).getByRole('list', { name: 'Cards to import' });
  const newRow = list.locator('li').nth(50);
  await expect(newRow).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog(page).getByRole('button', { name: 'Choose another file', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(list).toBeFocused();
});

test('flashcards: a study set shows what carries over, what was filled in and what cannot, and adds to the cards', async ({ page }) => {
  await openCards(page);
  await page.locator('[data-control="front"]').first().fill('Mine');
  await page.getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('tab', { name: 'File' }).click();
  await dialog(page).getByLabel('Study set or CSV file').setInputFiles(file('kitchen.cueory.json', kitchen));
  await expect(heading(page, '2 items carry over')).toBeVisible();
  await expect(heading(page, '2 items were filled in (review them)')).toBeVisible();
  await expect(heading(page, '1 item cannot become a flashcard')).toBeVisible();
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
  await expect(heading(page, '3 items cannot become questions')).toBeVisible();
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
  await expect(dialog(page).getByText('Not exported: 1 picture.')).toHaveCount(1);
  await expect(dialog(page).getByText(/Not exported: 1 picture/)).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
});

test('practice quiz: a picture added to a question travels in .cueory.json and comes back on import', async ({ page }) => {
  await go(page, '/practice-quiz');
  await page.getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('textbox', { name: 'Paste your questions' }).fill('Which tool flips food?\n*Spatula\nZester');
  await dialog(page).getByRole('button', { name: 'Import 1 question' }).click();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await page.locator('input[type=file][aria-label="Image file for question 1"]').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('.pq-app img[src^="data:image/"]').first()).toBeVisible();

  await page.getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('tab', { name: 'Export' }).click();
  const [saved] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Save as JSON' }).click()]);
  const jsonText = readFileSync((await saved.path())!, 'utf8');
  expect(jsonText).toContain('data:image/');

  page.on('dialog', (native) => void native.accept());
  await go(page, '/practice-quiz');
  await page.getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('tab', { name: 'File' }).click();
  await dialog(page).getByLabel('Choose a file to import').setInputFiles(file('quiz-with-pic.cueory.json', jsonText));
  await dialog(page).getByRole('button', { name: 'Import 1 question' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('.pq-app img[src^="data:image/"]').first()).toBeVisible();
});

test('fill-in: a set with other items opens the dialog first, and nothing is added until Import', async ({ page }) => {
  await go(page, '/fill-in');
  await expect(page.getByRole('button', { name: 'Add line' })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(file('kitchen.cueory.json', kitchen));
  await expect(page.getByRole('dialog', { name: 'Import lines' })).toBeVisible();
  await expect(heading(page, '1 item carries over')).toBeVisible();
  await expect(heading(page, '3 items were filled in (review them)')).toBeVisible();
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

/* ---- keyboard, screen reader and tap checks, in flashcards and in the practice quiz (moved here with the dialog, #1648 and #1650) ---- */

const quizCsv = 'question,option 1,option 2,correct\nWhich tool beats eggs?,Whisk,Ladle,1\nWhich tools drain water?,Colander,Strainer,1;2\nWhich tool flips food?,Spatula,Whisk,1\n';
const tooLarge = 'x'.repeat(2 * 1024 * 1024 + 1);
const openQuiz = (page: Page) => go(page, '/practice-quiz');

for (const { tool, open, title, last } of [
  { tool: 'flashcards', open: openCards, title: 'Import cards', last: 'Import cards' },
  { tool: 'practice quiz', open: openQuiz, title: 'Import questions', last: 'Import questions' },
]) {
  test(`${tool}: Tab stays inside and Escape closes, also after a click on a blank part or the backdrop`, async ({ page }, info) => {
    await open(page);
    const opener = page.getByRole('button', { name: 'Import', exact: true });
    const box = page.getByRole('dialog', { name: title });
    // On a phone the dialog fills the screen, so there is no backdrop to click.
    const spots = [
      () => box.getByRole('heading', { name: title }).click(),
      ...(sizeOf(info) === 'phone' ? [] : [() => page.mouse.click(4, 400)]),
    ];
    for (const clickBlank of spots) {
      await opener.press('Enter');
      await expect(box.locator(':focus')).toHaveCount(1);
      for (const [key, landsOn] of [['Tab', 'Close'], ['Shift+Tab', last]] as const) {
        await clickBlank();
        await page.keyboard.press(key);
        await expect(box.getByRole('button', { name: landsOn })).toBeFocused();
        for (let i = 0; i < 7; i += 1) {
          await page.keyboard.press(key);
          const ring = await box.locator(':focus').evaluate((el) => getComputedStyle(el).outlineStyle);
          expect(ring, 'focus is visible').toBe('solid');
        }
      }
      await clickBlank();
      await page.keyboard.press('Escape');
      await expect(box).toHaveCount(0);
      await expect(opener).toBeFocused();
    }
  });
}

for (const { tool, open, label, problems, good, found, add, live, done } of [
  {
    tool: 'flashcards', open: openCards, label: 'Study set or CSV file', good: 'front,back\nOne,First\nTwo,Second', found: '2 cards', add: 'Import 2 cards',
    live: 'flashcards-live', done: '2 cards imported.',
    problems: [['cards.csv', 'front,back\n', 'This file has no cards.'], ['cards.csv', tooLarge, 'This file is larger than 2 MB.']],
  },
  {
    tool: 'practice quiz', open: openQuiz, label: 'Choose a file to import', good: quizCsv, found: '3 of 3 questions', add: 'Import 3 questions',
    live: 'pq-live', done: '3 questions imported.',
    problems: [
      ['quiz.pdf', 'x', 'Use a .cueory.json, .csv, .tsv or .txt file.'],
      ['quiz.csv', 'question,option 1,option 2,correct\n', 'This file has no questions.'],
      ['quiz.csv', 'a,b\n1,2\n', 'The first row needs a "question" column.'],
    ],
  },
]) {
  test(`${tool}: a file problem is announced and tied to Choose file, and the count and the import are announced`, async ({ page }) => {
    // Kept on for the whole test: switching it on just before each press can be too late to catch the file picker.
    page.on('filechooser', () => {});
    await open(page);
    const opener = page.getByRole('button', { name: 'Import', exact: true });
    await opener.click();
    await dialog(page).getByRole('tab', { name: 'Paste' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(dialog(page).getByRole('tab', { name: 'File' })).toBeFocused();
    await page.keyboard.press('Tab');
    const choose = dialog(page).getByRole('button', { name: 'Choose file', exact: true });
    await expect(choose).toBeFocused();
    for (const [name, text, message] of problems) {
      const picker = page.waitForEvent('filechooser');
      await page.keyboard.press('Enter');
      await (await picker).setFiles({ name: name!, mimeType: 'text/csv', buffer: Buffer.from(text!) });
      await expect(dialog(page).getByRole('alert')).toHaveText(message!);
      await expect(choose).toHaveAccessibleDescription(message!);
      await expect(choose).toBeFocused();
    }
    await dialog(page).getByLabel(label).setInputFiles(file('good.csv', good));
    await expect(dialog(page).getByRole('status')).toHaveText(found);
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
    await dialog(page).getByRole('button', { name: add }).press('Enter');
    await expect(page.getByTestId(live)).toHaveText(done);
    await expect(opener).toBeFocused();
  });
}

for (const { tool, open, live, words, add } of [
  {
    tool: 'flashcards', open: openCards, live: '[data-testid="flashcards-live"]', words: '2 cards imported.',
    add: async (page: Page) => {
      await page.getByRole('button', { name: 'Import', exact: true }).click();
      await dialog(page).getByRole('textbox', { name: 'Paste your cards' }).fill('One,First\nTwo,Second');
    },
  },
  {
    tool: 'practice quiz', open: openQuiz, live: '[data-testid="pq-live"]', words: '1 question imported.',
    add: async (page: Page) => {
      await page.getByRole('button', { name: 'Import', exact: true }).click();
      await dialog(page).getByRole('textbox', { name: 'Paste your questions' }).fill('Which tool flips food?\n*Spatula\nZester');
    },
  },
  {
    tool: 'fill-in', open: (page: Page) => go(page, '/fill-in'), live: '.fi-app p[role="status"]', words: '1 line added',
    add: async (page: Page) => {
      await page.getByRole('button', { name: 'More options' }).click();
      await page.getByRole('menuitem', { name: 'Export study set' }).click();
      await dialog(page).getByRole('tab', { name: 'Paste' }).click();
      await dialog(page).getByRole('textbox', { name: 'Paste your lines' }).fill('Stir the [[soup]].');
    },
  },
  {
    tool: 'notebook', open: (page: Page) => go(page, '/notebook?preview=1'), live: '.nb-app > [role="status"]', words: '1 page added',
    add: async (page: Page) => {
      const row = page.getByRole('button', { name: 'Export all' });
      if (!(await row.isVisible())) await page.getByRole('button', { name: /pages and search|sidebar/i }).first().click();
      await row.click();
      await dialog(page).getByRole('tab', { name: 'Paste' }).click();
      await dialog(page).getByRole('textbox', { name: 'Paste your page' }).fill('# Soup');
    },
  },
]) {
  test(`${tool}: the same import twice is announced twice`, async ({ page }) => {
    await open(page);
    const region = page.locator(live);
    const once = async () => {
      await add(page);
      await dialog(page).getByRole('button', { name: /^Import \d/ }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(region).toHaveText(words);
    };
    await once();
    await region.evaluate((el) => {
      // A screen reader speaks when the region changes, so the second import must change it even with the same words.
      new MutationObserver(() => { el.setAttribute('data-changed', ''); }).observe(el, { childList: true, characterData: true, subtree: true });
    });
    await once();
    await expect(region).toHaveAttribute('data-changed', '');
  });
}

test('a file that is refused after a good one leaves nothing to import, and pasted text is kept', async ({ page }) => {
  await openCards(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const count = page.getByTestId('flashcards-import-count');
  const pasted = 'front,back\nOne,First';
  const paste = dialog(page).getByRole('textbox', { name: 'Paste your cards' });
  await paste.fill(pasted);
  await expect(count).toHaveText('1 card');
  await dialog(page).getByRole('tab', { name: 'File' }).click();
  const input = dialog(page).getByLabel('Study set or CSV file');
  for (const [name, text, message] of [['cards.csv', tooLarge, 'larger than 2 MB'], ['cards.png', 'x', 'Use a .cueory.json'], ['set.json', '{', 'not readable JSON'], ['empty.csv', '', 'empty']] as const) {
    await input.setInputFiles(file(name, text));
    await expect(dialog(page).getByRole('alert')).toContainText(message);
    await dialog(page).getByRole('tab', { name: 'Paste' }).click();
    await expect(paste).toHaveValue(pasted);
    await expect(dialog(page).getByRole('alert')).toHaveCount(0);
    await expect(dialog(page).getByRole('button', { name: 'Import 1 card' })).not.toHaveAttribute('aria-disabled');
    await dialog(page).getByRole('tab', { name: 'File' }).click();
  }
  await input.setInputFiles(file('cards.csv', 'front,back\nOne,First\nTwo,Second'));
  await expect(count).toHaveText('2 cards');
  await input.setInputFiles(file('cards.csv', tooLarge));
  await expect(dialog(page).getByRole('alert')).toContainText('larger than 2 MB');
  await expect(count).toHaveCount(0);
  const importButton = dialog(page).getByRole('button', { name: 'Import cards' });
  await expect(importButton).toHaveAttribute('aria-disabled', 'true');
  await importButton.press('Enter');
  await expect(dialog(page)).toBeVisible();
});

for (const { tool, open, label, pasteLabel, pasted, bad, good, countId } of [
  { tool: 'flashcards', open: openCards, label: 'Study set or CSV file', pasteLabel: 'Paste your cards', pasted: '', bad: 'front,back\n', good: 'One,First', countId: 'flashcards-import-count' },
  {
    tool: 'practice quiz', open: openQuiz, label: 'Choose a file to import', pasteLabel: 'Paste your questions', bad: 'a,b\n1,2\n', good: quizCsv, countId: 'pq-import-count',
    pasted: 'Which tool beats eggs?\n*Whisk\nLadle\n\nWhich tool flips food?\nSpatula\nTongs',
  },
]) {
  test(`${tool}: every state of the dialog is accessible and big enough to tap, by day and by evening`, async ({ page }) => {
    test.slow(); // ten axe scans in one test
    await open(page);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await dialog(page).getByRole('textbox', { name: pasteLabel }).fill(pasted);
    await expectAccessible(page, 'dialog', 'paste');
    await dialog(page).getByRole('tab', { name: 'File' }).click();
    await expectAccessible(page, 'dialog', 'file');
    await dialog(page).getByLabel(label).setInputFiles(file('a.csv', bad));
    await expect(dialog(page).getByRole('alert')).toBeVisible();
    await expectAccessible(page, 'dialog', 'file error');
    await dialog(page).getByLabel(label).setInputFiles(file('a.csv', good));
    await expect(page.getByTestId(countId)).toBeVisible();
    await expectAccessible(page, 'dialog', 'file preview');
    await dialog(page).getByRole('tab', { name: 'Export' }).click();
    await expectAccessible(page, 'dialog', 'export');
  });
}

test('a change to a pasted item stays with it and never reaches an item of a file', async ({ page }) => {
  await openCards(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const header = 'question,option 1,option 2,correct,explanation\n';
  await dialog(page).getByRole('textbox', { name: 'Paste your cards' }).fill(`${header}Pasted?,Yes,No,1,`);
  await dialog(page).getByRole('button', { name: 'Edit: Pasted?' }).click();
  await dialog(page).getByRole('textbox', { name: 'Back' }).fill('Changed');
  await dialog(page).getByRole('tab', { name: 'File' }).click();
  await dialog(page).getByLabel('Study set or CSV file').setInputFiles(file('quiz.csv', `${header}From the file?,Yes,No,1,`));
  await expect(dialog(page).getByText('From the file?')).toBeVisible();
  await expect(dialog(page).getByText('Pasted?')).toHaveCount(0);
  await dialog(page).getByRole('tab', { name: 'Paste' }).click();
  await expect(dialog(page).getByText('Changed')).toBeVisible();
});

/* ---- a slow connection: the dialog downloads while the student works ---- */

async function slowDialog(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/StudySetDialog*.js', async (route) => {
    await held;
    await route.continue();
  });
  return () => release();
}

test('fill-in: a line typed while a file is still being read is kept, and writing carries on', async ({ page }) => {
  await go(page, '/fill-in');
  await expect(page.getByRole('button', { name: 'Add line' })).toBeVisible();
  const release = await slowDialog(page);
  await page.locator('input[type="file"]').setInputFiles(file('lines.csv', 'Stir the [[soup]].\nPeel the [[potato]].'));
  const line = page.getByRole('textbox', { name: 'Line 1' });
  await line.click();
  await page.keyboard.type('Whisk the');
  await expect(page.getByTestId('study-set-loading')).toHaveText('Opening…');
  release();
  await expect(page.locator('.fi-row')).toHaveCount(3);
  await expect(line).toBeFocused();
  await page.keyboard.type(' eggs');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-line]').filter({ hasText: 'Whisk the eggs' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Blank: soup. Edit blank' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Blank: potato. Edit blank' })).toBeVisible();
});

test('the dialog says it is opening, and waits for a student who has started typing', async ({ page }) => {
  await openCards(page);
  const release = await slowDialog(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const loading = page.getByTestId('study-set-loading');
  await expect(loading).toHaveText('Opening…');
  const front = page.locator('[data-control="front"]').first();
  await front.click();
  await page.keyboard.type('Whisk');
  release();
  const ready = loading.getByRole('button', { name: 'Open import' });
  await expect(ready).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await expect(front).toBeFocused();
  await page.keyboard.type(' and bowl');
  await expect(front).toHaveValue('Whisk and bowl');
  await scan(page);
  await ready.click();
  await expect(dialog(page)).toBeVisible();
  await expect(loading).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
});

test('notebook: after Import, focus is on a control that is still there', async ({ page }) => {
  await go(page, '/notebook?preview=1');
  await expect(page.locator('.nb-prose')).toBeVisible();
  const importRow = page.getByRole('button', { name: 'Import', exact: true });
  const show = async () => {
    if (!(await importRow.isVisible())) await page.getByRole('button', { name: /pages and search|sidebar/i }).first().click();
    await importRow.focus();
  };
  const focused = () => page.evaluate(() => { const at = document.activeElement as HTMLElement; return at !== document.body && at.offsetParent !== null; });
  await show();
  await page.getByLabel('Import notebook file').setInputFiles(file('page.md', '# Soup\n\nStir.'));
  await expect(page.getByRole('textbox', { name: /title/i }).first()).toHaveValue('Soup');
  await expect.poll(focused).toBe(true);
  await show();
  await page.getByLabel('Import notebook file').setInputFiles(file('kitchen.cueory.json', kitchen));
  await dialog(page).getByRole('button', { name: 'Import 1 page' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: /title/i }).first()).toHaveValue('Shopping list');
  await expect.poll(focused).toBe(true);
});

test('practice quiz: questions past the limit are named in their own list, and a long list comes in parts', async ({ page }) => {
  await openQuiz(page);
  const rows = Array.from({ length: 97 }, (_, i) => `Question ${i + 1}?,Yes,No,1`).join('\n');
  const read = async (name: string, text: string) => {
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await dialog(page).getByRole('tab', { name: 'File' }).click();
    await dialog(page).getByLabel('Choose a file to import').setInputFiles(file(name, text));
  };
  await read('quiz.csv', `question,option 1,option 2,correct\n${rows}`);
  await expect(dialog(page).getByRole('list', { name: 'Questions to import' }).locator('> li')).toHaveCount(50);
  await dialog(page).getByRole('button', { name: 'Show 47 more' }).click();
  await expect(dialog(page).getByRole('list', { name: 'Questions to import' }).locator('> li')).toHaveCount(97);
  await dialog(page).getByRole('button', { name: 'Import 97 questions' }).click();
  const set = JSON.parse(kitchen);
  set.items = [...['Whisk', 'Ladle', 'Tongs', 'Peeler'].map((front, i) => ({ ...base, id: `t${i}`, kind: 'term', front, back: `Use ${i}` })), ...set.items.slice(2)];
  await read('kitchen.cueory.json', JSON.stringify(set));
  await expect(heading(page, '3 items were filled in (review them)')).toBeVisible();
  await expect(heading(page, '2 questions do not fit')).toBeVisible();
  await expect(dialog(page).getByRole('heading', { name: /carr/ })).toHaveCount(0);
  await expect(dialog(page).getByText('A quiz holds up to 100 questions.')).toHaveCount(2);
  await dialog(page).getByRole('button', { name: 'Import 3 questions' }).click();
  await expect(page.getByTestId('pq-live')).toHaveText('3 questions imported.');
});

test('flashcards: CSV in the menu guards a cell a spreadsheet could run, and the file reads back as it was', async ({ page }) => {
  await openCards(page);
  await page.locator('[data-control="front"]').first().fill('-ish');
  await page.locator('[data-control="back"]').first().fill('Somewhat');
  await page.getByRole('button', { name: 'More actions' }).click();
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'CSV' }).click()]);
  await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
  const text = readFileSync((await saved.path())!, 'utf8');
  expect(text).toBe("\uFEFFFront,bacK\r\n'-ish,Somewhat");
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog(page).getByRole('tab', { name: 'File' }).click();
  await dialog(page).getByLabel('Study set or CSV file').setInputFiles(file('set.csv', text));
  await expect(dialog(page).getByRole('list', { name: 'Cards to import' }).getByText('-ish', { exact: true })).toBeVisible();
});

test('notebook: Export all gives focus back to its row, still inside the drawer on a small screen', async ({ page }) => {
  await go(page, '/notebook?preview=1');
  await expect(page.locator('.nb-prose')).toBeVisible();
  const row = page.getByRole('button', { name: 'Export all' });
  if (!(await row.isVisible())) await page.getByRole('button', { name: /pages and search|sidebar/i }).first().click();
  for (const close of [() => page.keyboard.press('Escape'), () => dialog(page).getByRole('button', { name: 'Done' }).click()]) {
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Export pages' })).toBeVisible();
    await close();
    await expect(dialog(page)).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(page.getByRole('navigation', { name: 'Pages', exact: true })).toBeVisible();
  }
});

test('the dialog leaves the keys of a break note, and of the break ideas over it, alone', async ({ page }) => {
  await openCards(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  // A stand-in for the real note, which waits half an hour: it closes on an Escape nobody else has used.
  await page.evaluate(() => {
    const note = document.createElement('div');
    note.dataset.gloveNote = '';
    note.innerHTML = '<a href="/breaks">note link</a><button type="button">note close</button>';
    const ideas = document.createElement('dialog');
    ideas.id = 'ideas';
    ideas.innerHTML = '<button type="button">ideas close</button>';
    document.body.append(note, ideas);
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) note.remove(); });
  });
  const noteClose = page.getByRole('button', { name: 'note close' });
  await noteClose.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('link', { name: 'note link' })).toBeFocused();
  await page.evaluate(() => (document.querySelector('#ideas') as HTMLDialogElement).showModal());
  await page.keyboard.press('Escape');
  await expect(page.locator('#ideas')).not.toHaveAttribute('open');
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('heading', { name: 'Import cards' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(noteClose).toBeVisible();
});

test('the last part of a long list moves focus to its first new row', async ({ page }) => {
  await openCards(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog(page).getByRole('textbox', { name: 'Paste your cards' }).fill(Array.from({ length: 110 }, (_, i) => `Front ${i + 1},Back`).join('\n'));
  await dialog(page).getByRole('button', { name: 'Show 50 more' }).press('Enter');
  await expect(dialog(page).getByRole('button', { name: 'Show 10 more' })).toBeFocused();
  await page.keyboard.press('Enter');
  const rows = dialog(page).getByRole('list', { name: 'Cards to import' }).locator('> li');
  await expect(rows).toHaveCount(110);
  await expect(rows.nth(100)).toBeFocused();
  await expect(rows.nth(100)).toContainText('Front 101');
});

test('a waiting "Open import" goes away when the dialog is opened another way', async ({ page }) => {
  await openCards(page);
  const release = await slowDialog(page);
  const opener = page.getByRole('button', { name: 'Import', exact: true });
  await opener.click();
  await page.locator('[data-control="front"]').first().click();
  await page.keyboard.type('Whisk');
  release();
  const waiting = page.getByRole('button', { name: 'Open import' });
  await expect(waiting).toBeVisible();
  await opener.click();
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId('study-set-loading')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(waiting).toHaveCount(0);
});

test('the real break note shows over the dialog, closes with its own button, and leaves the dialog as it was', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-24T12:00:00Z') });
  await openCards(page);
  await page.waitForFunction((key) => sessionStorage.getItem(key) !== null, VISIT_STORAGE_KEY);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const paste = dialog(page).getByRole('textbox', { name: 'Paste your cards' });
  await paste.fill('One,First');
  // The note waits while a text box has focus.
  await dialog(page).getByRole('tab', { name: 'Paste' }).focus();
  await page.clock.fastForward(31 * 60_000);
  const note = page.getByTestId('glove-note');
  await expect(async () => {
    await page.clock.runFor(1_000);
    await expect(note).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 20_000 });
  // The dim covers the dialog too, so nothing in it can be pressed by mistake.
  expect(await dialog(page).evaluate((el) => { const box = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(box.left + 8, box.top + 8)); })).toBe(false);
  await note.getByRole('button', { name: 'close glove note' }).click();
  await expect(note).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
  await expect(paste).toHaveValue('One,First');
  await dialog(page).getByRole('button', { name: 'Import 1 card' }).click();
  await expect(dialog(page)).toHaveCount(0);
});
