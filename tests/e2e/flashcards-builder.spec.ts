import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { sizeOf } from './projects';

/**
 * The flashcards builder (/cards). Nothing is saved: a signed-out student builds, studies, exports and prints, and
 * nothing is written to the browser. Neutral sample words only.
 */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function open(page: Page) {
  await page.goto('/cards');
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
  await expect(page.getByRole('heading', { level: 1, name: 'Cards' })).toBeVisible();
}

async function newSet(page: Page) {
  await open(page);
  await page.getByRole('button', { name: 'New set' }).click();
  await expect(page.getByTestId('flashcards-editor')).toBeVisible();
}

const cards = (page: Page) => page.locator('[data-card-id]');
const terms = (page: Page) => page.locator('[data-card-id] [data-control="front"]');

async function fill(page: Page, rows: Array<[string, string]>) {
  while ((await cards(page).count()) < rows.length) await page.getByRole('button', { name: 'Add card' }).click();
  for (const [i, [front, back]] of rows.entries()) {
    await cards(page).nth(i).locator('[data-control="front"]').fill(front);
    await cards(page).nth(i).locator('[data-control="back"]').fill(back);
  }
}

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

const sample: Array<[string, string]> = [
  ['Term A', 'Definition A'],
  ['Term B', 'Definition B'],
  ['Term C', 'Definition C'],
];

test('the Cards page offers New set and Sign in, and the page is accessible', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: 'New set' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test('signed out: Sign in to save links to sign-in and nothing is written to the browser', async ({ page }) => {
  const snapshot = () => page.evaluate(() => ({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie }));
  await open(page);
  const before = await snapshot();
  await page.getByRole('button', { name: 'New set' }).click();
  await fill(page, sample);
  await page.getByRole('textbox', { name: 'Title' }).fill('Sample set');
  const save = page.getByRole('link', { name: 'Sign in to save' }).or(page.getByRole('link', { name: 'Sign in to save' }));
  await expect(save.first()).toBeVisible();
  await expect(save.first()).toHaveAttribute('href', /\/signin\?next=%2Fcards|\/#signup|\/signup/);
  await page.getByRole('button', { name: 'Study', exact: true }).first().click();
  await page.keyboard.press('Space');
  // The site's own note (the glove note) may write its key; the cards builder must add nothing and keep no card text.
  const after = await snapshot();
  expect(after.local, 'local storage is unchanged').toEqual(before.local);
  expect(after.session, 'session storage is unchanged').toEqual(before.session);
  expect(JSON.stringify(after)).not.toContain('Term A');
  expect(after.cookie).toBe(before.cookie);
});

test('build, edit and delete cards', async ({ page }) => {
  await newSet(page);
  await expect(cards(page)).toHaveCount(3);
  await fill(page, sample);
  await page.getByRole('button', { name: 'Add card' }).click();
  await expect(cards(page)).toHaveCount(4);
  await expect(terms(page).nth(3)).toBeFocused();
  await terms(page).nth(0).fill('Term A, edited');
  await expect(terms(page).nth(0)).toHaveValue('Term A, edited');
  await cards(page).nth(3).getByRole('button', { name: 'Delete card' }).click();
  await expect(cards(page)).toHaveCount(3);
  await cards(page).nth(1).getByRole('button', { name: 'Delete card' }).click();
  await expect(terms(page)).toHaveCount(2);
  await expect(terms(page).nth(1)).toHaveValue('Term C');
});

test('reorder by keyboard: the buttons, the handle arrows and Alt with the arrows', async ({ page }) => {
  await newSet(page);
  await fill(page, sample);
  const order = async () => terms(page).evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
  await expect(cards(page).nth(0).getByRole('button', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true');
  await expect(cards(page).nth(2).getByRole('button', { name: 'Move down' })).toHaveAttribute('aria-disabled', 'true');
  await cards(page).nth(0).getByRole('button', { name: 'Move down' }).focus();
  await page.keyboard.press('Enter');
  expect(await order()).toEqual(['Term B', 'Term A', 'Term C']);
  await expect(cards(page).nth(1).getByRole('button', { name: 'Move down' })).toBeFocused();
  await cards(page).nth(1).getByRole('button', { name: 'Drag to reorder' }).focus();
  await page.keyboard.press('ArrowDown');
  expect(await order()).toEqual(['Term B', 'Term C', 'Term A']);
  await expect(cards(page).nth(2).getByRole('button', { name: 'Drag to reorder' })).toBeFocused();
  await terms(page).nth(2).focus();
  await page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.press('Alt+ArrowUp');
  expect(await order()).toEqual(['Term A', 'Term B', 'Term C']);
  await expect(terms(page).nth(0)).toBeFocused();
});

test('reorder by dragging the handle', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'desktop', 'the pointer drag is checked once, with a mouse');
  await newSet(page);
  await fill(page, sample);
  const handle = cards(page).nth(0).getByRole('button', { name: 'Drag to reorder' });
  const from = await handle.boundingBox();
  const to = await cards(page).nth(2).boundingBox();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(from!.x + 4, to!.y + to!.height - 4, { steps: 8 });
  await page.mouse.up();
  const values = await terms(page).evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
  expect(values).toEqual(['Term B', 'Term C', 'Term A']);
});

test('swap exchanges every term and definition', async ({ page }) => {
  await newSet(page);
  await fill(page, sample);
  await page.getByRole('button', { name: /^Swap/ }).click();
  await expect(terms(page).nth(0)).toHaveValue('Definition A');
  await expect(cards(page).nth(0).locator('[data-control="back"]')).toHaveValue('Term A');
});

test('study: flip, next, back, know it, still learning, star and the finish', async ({ page }) => {
  await newSet(page);
  await fill(page, sample);
  await page.getByRole('button', { name: 'Study', exact: true }).first().click();
  const face = page.getByTestId('flashcards-face');
  await expect(face).toContainText('Term A');
  await expect(page.getByTestId('flashcards-count')).toHaveText('0 / 3');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(face).toContainText('Definition A');
  await page.getByRole('button', { name: 'Next card' }).click();
  await expect(face).toContainText('Term B');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(face).toContainText('Term A');
  await page.getByRole('button', { name: 'Star', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Star', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Only starred cards, 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Know it' }).click();
  await expect(face).toContainText('Term B');
  await expect(page.getByTestId('flashcards-count')).toHaveText('1 / 3');
  await page.getByRole('button', { name: 'Still learning' }).click();
  await page.getByRole('button', { name: 'Know it' }).click();
  await expect(page.getByTestId('flashcards-done')).toContainText('2 known, 1 still learning');
  await page.getByRole('button', { name: 'Study still learning' }).click();
  await expect(face).toContainText('Term B');
  await expect(page.getByTestId('flashcards-count')).toHaveText('0 / 1');
});

test('study keys: Space flips, arrows move, 1 marks', async ({ page }) => {
  await newSet(page);
  await fill(page, sample);
  await page.getByRole('button', { name: 'Study', exact: true }).first().click();
  const face = page.getByTestId('flashcards-face');
  await page.keyboard.press('Space');
  await expect(face).toContainText('Definition A');
  await page.keyboard.press('ArrowRight');
  await expect(face).toContainText('Term B');
  await page.keyboard.press('ArrowLeft');
  await expect(face).toContainText('Term A');
  await page.keyboard.press('1');
  await expect(page.getByTestId('flashcards-count')).toHaveText('1 / 3');
});

test('study can shuffle and keep only starred cards', async ({ page }) => {
  await newSet(page);
  await fill(page, sample);
  await page.getByRole('button', { name: 'Study', exact: true }).first().click();
  await page.getByRole('button', { name: 'Next card' }).click();
  await page.getByRole('button', { name: 'Star', exact: true }).click();
  await page.getByRole('button', { name: 'Only starred cards, 1' }).click();
  await expect(page.getByTestId('flashcards-count')).toHaveText('0 / 1');
  await expect(page.getByTestId('flashcards-face')).toContainText('Term B');
  await expect(page.getByRole('button', { name: 'Only starred cards, 1' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Shuffle' }).click();
  await expect(page.getByRole('button', { name: 'Shuffle' })).toHaveAttribute('aria-pressed', 'true');
});

test('CSV round trip: export the set, import the file into a new set', async ({ page }) => {
  await newSet(page);
  const rows: Array<[string, string]> = [
    ['Plain', 'Simple'],
    ['Comma, here', 'He said "plan ahead"'],
    ['Ünïcode ✓', 'Third'],
  ];
  await fill(page, rows);
  await page.getByRole('textbox', { name: 'Title' }).fill('Round trip');
  await page.getByRole('button', { name: 'More actions' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('round-trip.csv');
  const text = (await readFile((await file.path())!, 'utf8')).replace(/^﻿/, '');
  expect(text).toBe('front,back\r\nPlain,Simple\r\n"Comma, here","He said ""plan ahead"""\r\nÜnïcode ✓,Third');

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Back to Cards' }).click();
  await page.getByRole('button', { name: 'New set' }).click();
  await page.getByRole('button', { name: 'Import' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import cards' });
  await dialog.getByRole('tab', { name: 'File' }).click();
  await dialog.getByLabel('CSV file').setInputFiles(await file.path());
  await dialog.getByRole('tab', { name: 'Paste' }).click();
  await expect(dialog.getByTestId('flashcards-import-count')).toHaveText('3 cards');
  await dialog.getByRole('button', { name: 'Import 3 cards' }).click();
  await expect(dialog).toHaveCount(0);
  const values = await cards(page).evaluateAll((els) => els.map((el) => [(el.querySelector('[data-control="front"]') as HTMLInputElement).value, (el.querySelector('[data-control="back"]') as HTMLInputElement).value]));
  expect(values).toEqual(rows);
});

test('import from pasted text works and Escape closes the dialog', async ({ page }) => {
  await newSet(page);
  await page.getByRole('button', { name: 'Import' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import cards' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Paste your cards' }).fill('front,back\nOne,First\nTwo,Second');
  await expect(dialog.getByTestId('flashcards-import-count')).toHaveText('2 cards');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import' })).toBeFocused();
  await page.getByRole('button', { name: 'Import' }).click();
  await page.getByRole('textbox', { name: 'Paste your cards' }).fill('front,back\nOne,First\nTwo,Second');
  await page.getByRole('button', { name: 'Import 2 cards' }).click();
  await expect(cards(page)).toHaveCount(2);
  await expect(terms(page).nth(1)).toHaveValue('Two');
});

test('the import dialog keeps Tab inside and closes with Escape, also after a click on a blank part of it', async ({ page }) => {
  await newSet(page);
  const opener = page.getByRole('button', { name: 'Import', exact: true });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Import cards' });
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  for (const [key, landsOn] of [['Tab', 'Close'], ['Shift+Tab', 'Import 0 cards']] as const) {
    // The heading takes no focus, so the click leaves focus on the page behind.
    await dialog.getByRole('heading').click();
    await page.keyboard.press(key);
    await expect(dialog.getByRole('button', { name: landsOn })).toBeFocused();
    for (let i = 0; i < 7; i += 1) {
      await page.keyboard.press(key);
      const ring = await dialog.locator(':focus').evaluate((el) => getComputedStyle(el).outlineStyle);
      expect(ring, 'focus is visible').toBe('solid');
    }
  }
  await dialog.getByRole('heading').click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('import: a file problem is announced and tied to the file field, and a good file and the import are announced', async ({ page }) => {
  await newSet(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import cards' });
  await dialog.getByRole('tab', { name: 'Paste' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('tab', { name: 'File' })).toBeFocused();
  await page.keyboard.press('Tab');
  const field = dialog.getByLabel('CSV file');
  await expect(field).toBeFocused();
  const choose = (text: string) => field.setInputFiles({ name: 'cards.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  for (const [text, message] of [['front,back\n', 'That file has no cards.'], ['x'.repeat(2_000_001), 'That file is too large. Choose a file under 2 MB.']] as const) {
    await choose(text);
    await expect(dialog.getByRole('alert')).toHaveText(message);
    await expect(field).toHaveAccessibleDescription(message);
    await expect(field).toHaveAttribute('aria-invalid', 'true');
  }
  await choose('front,back\nOne,First\nTwo,Second');
  await expect(dialog.getByRole('status')).toHaveText('2 cards');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(field).not.toHaveAttribute('aria-invalid');
  await dialog.getByRole('button', { name: 'Import 2 cards' }).press('Enter');
  await expect(page.getByTestId('flashcards-live')).toHaveText('2 cards imported.');
  await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeFocused();
});

test('a file that is refused after a good one leaves nothing to import, and pasted text is kept', async ({ page }) => {
  await newSet(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import cards' });
  const count = dialog.getByTestId('flashcards-import-count');
  const pasted = 'front,back\nOne,First';
  await dialog.getByRole('textbox', { name: 'Paste your cards' }).fill(pasted);
  await dialog.getByRole('tab', { name: 'File' }).click();
  const choose = (text: string) => dialog.getByLabel('CSV file').setInputFiles({ name: 'cards.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  const tooLarge = 'x'.repeat(2_000_001);
  await choose(tooLarge);
  await expect(dialog.getByRole('alert')).toContainText('too large');
  await dialog.getByRole('tab', { name: 'Paste' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Paste your cards' })).toHaveValue(pasted);
  await dialog.getByRole('tab', { name: 'File' }).click();
  await choose('front,back\nOne,First\nTwo,Second');
  await expect(count).toHaveText('2 cards');
  await choose(tooLarge);
  await expect(dialog.getByRole('alert')).toContainText('too large');
  await expect(count).toHaveText('0 cards');
  const importButton = dialog.getByRole('button', { name: 'Import 0 cards' });
  await expect(importButton).toHaveAttribute('aria-disabled', 'true');
  await importButton.press('Enter');
  await expect(dialog).toBeVisible();
});

test('the export menu and the import dialog, with an error too, are accessible and big enough to tap', async ({ page }) => {
  test.slow(); // eight axe scans in one test
  await newSet(page);
  await page.getByRole('button', { name: 'More actions' }).press('Enter');
  await expectAccessible(page, 'menu', 'export menu');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expectAccessible(page, 'dialog', 'paste');
  await page.getByRole('tab', { name: 'File' }).click();
  await expectAccessible(page, 'dialog', 'file');
  page.on('filechooser', () => {});
  // The whole 44 px opens the file picker, not only the words in the middle of it.
  const field = page.getByLabel('CSV file');
  const picker = page.waitForEvent('filechooser');
  await field.click({ position: { x: 20, y: 42 } });
  await (await picker).setFiles({ name: 'cards.csv', mimeType: 'text/csv', buffer: Buffer.from('front,back\n') });
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expectAccessible(page, 'dialog', 'file error');
});

test('the More menu opens by keyboard and closes with Escape', async ({ page }) => {
  await newSet(page);
  await page.getByRole('button', { name: 'More actions' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'CSV' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Print' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
  // Tab closes it too and carries on from the button, not from where the menu sat in the page.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'CSV' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('menu')).toHaveCount(0);
  const before = await page.getByRole('button', { name: 'More actions' }).evaluate((more) => document.activeElement !== document.body && Boolean(more.compareDocumentPosition(document.activeElement!) & Node.DOCUMENT_POSITION_PRECEDING));
  expect(before).toBe(true);
});

test('the keyboard shortcuts dialog opens and closes', async ({ page }) => {
  await newSet(page);
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('print media shows the cut-out sheets, the list and the answer key, and hides the screen', async ({ page }) => {
  await newSet(page);
  await fill(page, sample);
  await page.getByRole('textbox', { name: 'Title' }).fill('Sample set');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('flashcards-app')).toBeHidden();
  const print = page.getByTestId('flashcards-print');
  await expect(print).toBeVisible();
  const sheets = print.locator('.fc-sheet');
  await expect(sheets).toHaveCount(4);
  await expect(sheets.nth(0)).toHaveAttribute('data-sheet', 'front');
  await expect(sheets.nth(0).locator('.fc-cut-cell').nth(0)).toHaveText('Term A');
  // The backs are mirrored left to right, so the back of the first card sits in the right column.
  await expect(sheets.nth(1).locator('.fc-cut-cell').nth(0)).toHaveText('Definition B');
  await expect(sheets.nth(1).locator('.fc-cut-cell').nth(1)).toHaveText('Definition A');
  await expect(sheets.nth(2)).toContainText('Sample set');
  await expect(sheets.nth(2)).toContainText('Name');
  await expect(sheets.nth(3).getByRole('heading', { name: 'Answer key' })).toBeVisible();
  await expect(sheets.nth(3)).toContainText('Term A, Definition A');
  const box = await sheets.nth(0).boundingBox();
  expect(Math.round(box!.width)).toBe(816);
  expect(Math.round(box!.height)).toBe(1056);
  await page.emulateMedia({ media: 'screen' });
  await expect(print).toBeHidden();
});

test('Print in the menu opens the print dialog', async ({ page }) => {
  await newSet(page);
  await fill(page, sample);
  await page.evaluate(() => {
    (window as unknown as { __printed: number }).__printed = 0;
    window.print = () => {
      (window as unknown as { __printed: number }).__printed += 1;
    };
  });
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Print' }).click();
  expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
});

test('the builder and the study screen are accessible', async ({ page }) => {
  await newSet(page);
  await fill(page, sample);
  let result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  await page.getByRole('button', { name: 'Study', exact: true }).first().click();
  await expect(page.getByTestId('flashcards-face')).toBeVisible();
  result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test('phone: the bottom bar holds Study and Sign in to save, and the page does not scroll sideways', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'phone', 'the phone layout');
  await newSet(page);
  await fill(page, sample);
  await expect(page.locator('.fc-bottom').getByRole('button', { name: 'Study' })).toBeVisible();
  await expect(page.locator('.fc-bottom').getByRole('link', { name: 'Sign in to save' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'CSV' })).toBeVisible();
});
