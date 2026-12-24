import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { sizeOf } from './projects';

/**
 * The fill-in builder (/fill-in). Nothing is saved, so every test starts from a fresh page. A visitor without an account can
 * build, practise, export and print; the signed-in buttons show on test builds with ?preview=1.
 */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

const lines = [
  'Whisk the eggs until they are frothy.',
  'Pour the batter into a warm pan.',
  'Let the bread cool before you slice it.',
  'Stir the soup with a wooden spoon.',
];

async function open(page: Page, query = '') {
  await markPanelsSeen(page);
  await page.goto(`/fill-in${query}`);
  await expect(page.getByRole('button', { name: 'Add line' })).toBeVisible();
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
  await expect(page.locator('.fi-app')).not.toHaveAttribute('aria-busy', 'true');
}

/** Writes each line into the box, one after the other, then ends writing. */
async function write(page: Page, texts: string[] = lines) {
  await page.getByRole('textbox', { name: 'Line 1' }).click();
  for (const text of texts) {
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox')).toHaveCount(1); // only the title box is left
}

const text = (page: Page, n: number) => page.getByRole('group', { name: `Line ${n}`, exact: true });

/** Selects `word` in line n the way a student does: dragging the mouse across it. Touch phones use the selection the long-press makes. */
async function select(page: Page, n: number, word: string, last?: string, how: 'mouse' | 'native' = 'mouse') {
  const box = await text(page, n).evaluate((host, [first, end]) => {
    const find = (target: string) => {
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent!.indexOf(target);
        if (at >= 0) return { node, at };
      }
      throw new Error(`no ${target}`);
    };
    const a = find(first!);
    const b = find(end!);
    const range = document.createRange();
    range.setStart(a.node, a.at);
    range.setEnd(b.node, b.at + end!.length);
    const rects = range.getClientRects();
    const first1 = rects[0]!;
    const lastRect = rects[rects.length - 1]!;
    return { x1: first1.left + 1, y: first1.top + first1.height / 2, x2: lastRect.right - 1, y2: lastRect.top + lastRect.height / 2, startNode: null as null };
  }, [word, last ?? word]);
  if (how === 'mouse') {
    await page.mouse.move(box.x1, box.y);
    await page.mouse.down();
    await page.mouse.move(box.x2, box.y2, { steps: 6 });
    await page.mouse.up();
  } else {
    await text(page, n).evaluate((host, [first, end]) => {
      const find = (target: string) => {
        const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const at = node.textContent!.indexOf(target);
          if (at >= 0) return { node, at };
        }
        throw new Error(`no ${target}`);
      };
      const a = find(first!);
      const b = find(end!);
      window.getSelection()!.setBaseAndExtent(a.node, a.at, b.node, b.at + end!.length);
    }, [word, last ?? word]);
  }
}

const how = (info: Parameters<typeof sizeOf>[0]) => (sizeOf(info) === 'desktop' ? 'mouse' : 'native');
const chip = (page: Page, word: string) => page.getByRole('button', { name: `Blank: ${word}. Edit blank` });
/** With nothing selected the desktop button is dimmed; the phone shows no Make blank button until something is selected. */
async function expectMakeOff(page: Page, info: Parameters<typeof sizeOf>[0]) {
  if (sizeOf(info) === 'phone') await expect(make(page)).toHaveCount(0);
  else await expect(make(page)).toHaveAttribute('aria-disabled', 'true');
}
const make = (page: Page) => page.getByRole('button', { name: 'Make blank' });

async function importCsv(page: Page, csv: string) {
  await page.locator('input[type="file"]').setInputFiles({ name: 'set.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
}

const blanked = [
  '[[Whisk]] the eggs until they are [[frothy|foamy]].',
  'Pour the batter into a [[warm]] pan.',
  'Let the [[bread]] [[cool]] before you slice it.',
].join('\n');

test('writing: lines are typed, Enter starts the next, and each shows numbered', async ({ page }) => {
  await open(page);
  await write(page);
  await expect(page.locator('.fi-row')).toHaveCount(4);
  await expect(text(page, 1)).toHaveText(lines[0]!);
  await expect(text(page, 4)).toHaveText(lines[3]!);
  await expect(page.getByRole('button', { name: 'Delete line 2' })).toBeVisible();
});

test('writing: tabbing out of an empty line keeps it and focus moves on', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Line 1' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Delete line 1' })).toBeFocused();
  await expect(page.getByRole('textbox', { name: 'Line 1' })).toBeVisible();
});

test('writing: a line can be edited again and deleted', async ({ page }) => {
  await open(page);
  await write(page, [lines[0]!, lines[1]!]);
  await page.getByRole('button', { name: 'Edit line 1' }).click();
  const box = page.getByRole('textbox', { name: 'Line 1' });
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(lines[0]!);
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Beat the eggs until they are foamy.');
  await page.keyboard.press('Escape');
  await expect(text(page, 1)).toHaveText('Beat the eggs until they are foamy.');
  await page.getByRole('button', { name: 'Delete line 1' }).click();
  await expect(page.locator('.fi-row')).toHaveCount(1);
  await expect(text(page, 1)).toHaveText(lines[1]!);
});

test('writing: clearing a line that had text and clicking away removes it rather than restoring the old text', async ({ page }) => {
  await open(page);
  await write(page, [lines[0]!, lines[1]!]);
  await page.getByRole('button', { name: 'Edit line 1' }).click();
  const box = page.getByRole('textbox', { name: 'Line 1' });
  await expect(box).toBeFocused();
  await box.fill('');
  await page.getByRole('button', { name: 'Add line' }).click();
  await expect(page.getByText(lines[0]!, { exact: true })).toHaveCount(0);
  await expect(text(page, 1)).toHaveText(lines[1]!);
});

test('writing: pasted text with several lines becomes several lines', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Line 1' }).fill(`${lines[0]}\n${lines[1]}`);
  await page.getByRole('button', { name: 'Add line' }).click();
  await expect(text(page, 1)).toHaveText(lines[0]!);
  await expect(text(page, 2)).toHaveText(lines[1]!);
});

test('writing: Escape ends writing and returns focus to the line, or to Add line when the empty line goes', async ({ page }) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Line 1' }).click();
  await page.keyboard.type(lines[0]!);
  await page.keyboard.press('Escape');
  await expect(text(page, 1)).toHaveText(lines[0]!);
  await expect(text(page, 1)).toBeFocused();
  // The student keeps their place: the arrow keys pick words in the line straight away.
  await page.keyboard.press('ArrowRight');
  await expect(text(page, 1).locator('.fi-mark')).toHaveText('Whisk');
  await page.getByRole('button', { name: 'Add line' }).click();
  await expect(page.getByRole('textbox', { name: 'Line 2' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.fi-row')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Add line' })).toBeFocused();
});

test('writing: a line over the limit keeps its text and stays open when Add line is pressed', async ({ page }) => {
  await open(page);
  const box = page.getByRole('textbox', { name: 'Line 1' });
  const long = 'a'.repeat(501);
  await box.fill(long);
  await box.blur();
  await expect(page.getByRole('alert')).toHaveText('A line can have at most 500 characters.');
  await page.getByRole('button', { name: 'Add line' }).click();
  await expect(box).toHaveValue(long);
  await expect(box).toBeFocused();
  await expect(page.locator('.fi-row')).toHaveCount(1);
  // Once shortened, the line commits and Add line starts the next one.
  await box.fill('a'.repeat(500));
  await box.blur();
  await expect(page.locator('.fi-error')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add line' }).click();
  await expect(page.locator('.fi-row')).toHaveCount(2);
  await expect(page.getByRole('textbox', { name: 'Line 2' })).toBeFocused();
  await expect(text(page, 1)).toHaveText('a'.repeat(500));
});

test('blanking: selecting words with the mouse or by touch, then Make blank', async ({ page }, info) => {
  await open(page);
  await write(page);
  await expectMakeOff(page, info);
  await select(page, 4, 'wooden', undefined, how(info));
  await expect(make(page)).not.toHaveAttribute('aria-disabled', 'true');
  await make(page).click();
  await expect(chip(page, 'wooden')).toBeVisible();
  await expect(text(page, 4)).toContainText('Stir the soup with a');
  await expectMakeOff(page, info);
  // A phrase of two words is one blank, and a partly selected word grows to the whole word.
  await select(page, 3, 'bread', 'cool', how(info));
  await make(page).click();
  await expect(chip(page, 'bread cool')).toBeVisible();
  await select(page, 1, 'Whi', undefined, 'native');
  await make(page).click();
  await expect(chip(page, 'Whisk')).toBeVisible();
});

test('blanking: by keyboard, with Shift and the arrow keys, then a button or Alt+B', async ({ page }) => {
  await open(page);
  await write(page);
  const line = text(page, 2);
  await line.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(line.locator('.fi-mark')).toHaveText('the');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(line.locator('.fi-mark')).toHaveText(/the\s+batter/);
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(line.locator('.fi-mark')).toHaveText('the');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Alt+KeyB');
  await expect(chip(page, 'the batter into')).toBeVisible();
  // The button works the same after a keyboard selection.
  const other = text(page, 4);
  await other.focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowRight');
  await expect(other.locator('.fi-mark')).toHaveText('with');
  await make(page).focus();
  await page.keyboard.press('Enter');
  await expect(chip(page, 'with')).toBeVisible();
  // Escape clears a selection without blanking.
  await text(page, 3).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(text(page, 3).locator('.fi-mark')).toHaveCount(0);
});

test('blanking: a blank is edited and removed from its popover, and merges when overlapped', async ({ page }, info) => {
  await open(page);
  await write(page, ['Let the bread cool before you slice it.']);
  await select(page, 1, 'bread', undefined, how(info));
  await make(page).click();
  await chip(page, 'bread').click();
  const popover = page.getByRole('dialog', { name: 'Edit blank' });
  await expect(popover).toBeVisible();
  await popover.getByLabel('Also accept').fill('loaf');
  await popover.getByRole('button', { name: 'Add' }).click();
  await expect(popover.getByRole('button', { name: 'Remove loaf' })).toBeVisible();
  await popover.getByRole('button', { name: 'Remove loaf' }).click();
  await expect(popover.getByRole('button', { name: 'Remove loaf' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect(chip(page, 'bread')).toBeFocused();
  // The close button hands focus back to the chip as well.
  await chip(page, 'bread').click();
  await popover.getByRole('button', { name: 'Close' }).click();
  await expect(popover).toHaveCount(0);
  await expect(chip(page, 'bread')).toBeFocused();
  // Selecting across the blank and the next word makes one wider blank.
  await select(page, 1, 'the', 'cool', 'native');
  await make(page).click();
  await expect(chip(page, 'the bread cool')).toBeVisible();
  await expect(chip(page, 'bread')).toHaveCount(0);
  await chip(page, 'the bread cool').click();
  await page.getByRole('button', { name: 'Remove blank' }).click();
  await expect(chip(page, 'the bread cool')).toHaveCount(0);
  await expect(text(page, 1)).toHaveText('Let the bread cool before you slice it.');
});

test('practice: type the answers, check, move on and see the score', async ({ page }) => {
  await open(page);
  await importCsv(page, blanked);
  await expect(chip(page, 'Whisk')).toBeVisible();
  await page.getByRole('button', { name: 'Study' }).click();
  await expect(page.getByText('1 of 3', { exact: true })).toBeVisible();
  const check = page.getByRole('button', { name: 'Check' });
  const next = page.getByRole('button', { name: 'Next' });
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await page.getByLabel('Blank 1').fill('Whisk');
  await page.getByLabel('Blank 2').fill('bubbly');
  await check.click();
  await expect(page.getByText('Correct', { exact: true })).toBeVisible();
  await expect(page.getByText('Not quite')).toBeVisible();
  await expect(page.getByText('The answer is frothy.')).toBeVisible();
  await expect(check).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByLabel('Blank 1')).toHaveJSProperty('readOnly', true);
  await next.click();
  await expect(page.getByText('2 of 3', { exact: true })).toBeVisible();
  // The answer is exact: a different case is not right, and an accepted answer is.
  await page.getByLabel('Blank 1').fill('Warm');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Not quite')).toBeVisible();
  await page.keyboard.press('Enter');
  await page.getByLabel('Blank 1').fill('bread');
  await page.getByLabel('Blank 2').fill('cool');
  await check.click();
  await expect(page.getByText('Correct', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Finish' }).focus();
  await page.keyboard.press('Enter');
  // Finish goes away with the line, so focus moves to the Results heading rather than being lost.
  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeFocused();
  await expect(page.getByTestId('fi-score')).toHaveText('3 of 5 correct');
  await page.getByRole('button', { name: 'Practise again' }).click();
  await expect(page.getByText('1 of 3', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(chip(page, 'Whisk')).toBeVisible();
});

test('practice: an accepted answer counts and Check with nothing typed marks it wrong', async ({ page }) => {
  await open(page);
  await importCsv(page, '[[Whisk]] the eggs until they are [[frothy|foamy]].');
  await page.getByRole('button', { name: 'Study' }).click();
  await page.getByLabel('Blank 1').fill('Whisk');
  await page.getByLabel('Blank 2').fill('foamy');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByText('Correct', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByTestId('fi-score')).toHaveText('2 of 2 correct');
});

test('practice: Back to editing and Close hand focus back to the button that started practice', async ({ page }) => {
  await open(page);
  await importCsv(page, blanked);
  const studyButton = page.getByRole('button', { name: 'Study', exact: true });
  // The top bar's Back to editing, from a line being practised.
  await studyButton.click();
  await expect(page.getByLabel('Blank 1')).toBeFocused();
  await page.getByRole('button', { name: 'Back to editing' }).focus();
  await page.keyboard.press('Enter');
  await expect(chip(page, 'Whisk')).toBeVisible();
  await expect(studyButton).toBeFocused();
  // Close, from a line being practised.
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Blank 1')).toBeFocused();
  await page.getByRole('button', { name: 'Close' }).focus();
  await page.keyboard.press('Enter');
  await expect(studyButton).toBeFocused();
  // Back to editing and Close from the results.
  for (const leave of ['Back to editing', 'Close'] as const) {
    await page.keyboard.press('Enter');
    for (const label of ['Next', 'Next', 'Finish']) {
      await page.getByRole('button', { name: 'Check' }).click();
      await page.getByRole('button', { name: label }).click();
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeFocused();
    await page.getByRole('button', { name: leave }).last().focus();
    await page.keyboard.press('Enter');
    await expect(chip(page, 'Whisk')).toBeVisible();
    await expect(studyButton).toBeFocused();
  }
});

test('practice: signed in (preview), leaving practice focuses Save and study', async ({ page }) => {
  await open(page, '?preview=1');
  await importCsv(page, blanked);
  const saveAndStudy = page.getByRole('button', { name: 'Save and study' });
  await saveAndStudy.click();
  await expect(page.getByLabel('Blank 1')).toBeFocused();
  await page.getByRole('button', { name: 'Back to editing' }).focus();
  await page.keyboard.press('Enter');
  await expect(saveAndStudy).toBeFocused();
});

test('focus: clearing a line and tabbing to its Delete button removes the line and focus goes to Add line', async ({ page }) => {
  await open(page);
  await write(page, [lines[0]!, lines[1]!]);
  await page.getByRole('button', { name: 'Edit line 1' }).click();
  const box = page.getByRole('textbox', { name: 'Line 1' });
  await expect(box).toBeFocused();
  await box.fill('');
  await page.keyboard.press('Tab');
  await expect(page.locator('.fi-row')).toHaveCount(1);
  await expect(text(page, 1)).toHaveText(lines[1]!);
  await expect(page.getByRole('button', { name: 'Add line' })).toBeFocused();
});

test('focus: every way of closing the More options menu hands focus back to its button', async ({ page }) => {
  await open(page);
  await importCsv(page, blanked);
  const trigger = page.getByRole('button', { name: 'More options' });
  // Tab closes the menu.
  await trigger.click();
  await expect(page.getByRole('menuitem', { name: 'Print' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  // Export CSV, chosen by keyboard, closes the menu.
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Export CSV' })).toBeFocused();
  const download = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  await download;
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  // Print opens its dialog, and closing it comes back to the button too.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Print' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('focus: making a blank or clearing the selection by keyboard keeps focus on the line or its button', async ({ page }, info) => {
  await open(page);
  await write(page, [lines[0]!]);
  await text(page, 1).focus();
  await page.keyboard.press('ArrowRight');
  await expect(text(page, 1).locator('.fi-mark')).toHaveText('Whisk');
  await make(page).focus();
  await page.keyboard.press('Enter');
  await expect(chip(page, 'Whisk')).toBeVisible();
  if (sizeOf(info) === 'phone') {
    // The phone's Make blank button goes with its selection bar, so focus moves to the line.
    await expect(text(page, 1)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(text(page, 1).locator('.fi-mark')).toHaveText('the');
    await page.getByRole('button', { name: 'Clear selection' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Clear selection' })).toHaveCount(0);
    await expect(text(page, 1)).toBeFocused();
  } else {
    // The desktop button stays in the toolbar, dimmed, and keeps focus.
    await expect(make(page)).toBeFocused();
    await expect(make(page)).toHaveAttribute('aria-disabled', 'true');
  }
});

test('wrapping: a long web address wraps inside the builder, the blank chip, the results and the printed pages', async ({ page }) => {
  await open(page);
  const url = `https://example.org/${'a'.repeat(200)}`;
  await importCsv(page, `Read ${url} first and then [[${'b'.repeat(120)}]] it.`);
  const inside = (outer: string, inner: string) =>
    page.evaluate(([o, i]) => {
      const pairs: boolean[] = [];
      for (const box of document.querySelectorAll<HTMLElement>(o!)) {
        const edge = box.getBoundingClientRect().right;
        for (const item of box.querySelectorAll<HTMLElement>(i!)) pairs.push(item.getBoundingClientRect().right <= edge + 1);
      }
      return pairs;
    }, [outer, inner]);
  // The builder: the line and its blank stay inside the row.
  expect(await inside('.fi-row', '.fi-text, .fi-chip')).not.toContain(false);
  expect(await page.locator('.fi-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // The printed rows wrap rather than run past the paper, where the page would clip them.
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Print' }).click();
  await page.emulateMedia({ media: 'print' });
  const rows = page.locator('.fi-print .fi-sheet-row > div');
  await expect(rows.first()).toBeVisible();
  expect(await rows.evaluateAll((all) => all.map((el) => el.scrollWidth <= el.clientWidth + 1))).not.toContain(false);
  expect(await inside('.fi-page', '.fi-sheet-row span')).not.toContain(false);
  await page.emulateMedia({ media: 'screen' });
  await page.keyboard.press('Escape');
});

test('study needs a blank', async ({ page }) => {
  await open(page);
  await write(page, [lines[0]!]);
  await expect(page.getByRole('button', { name: 'Study' })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Study' }).click({ force: true });
  await expect(page.getByRole('button', { name: 'Add line' })).toBeVisible();
});

test('CSV: export has the explaining header, marks blanks as [[word]] and imports back with quotes and commas', async ({ page }) => {
  await open(page);
  await importCsv(page, `"Add the [[salt]], then ""stir"" [[well|gently]]."\n${lines[0]}`);
  await expect(text(page, 1)).toContainText('Add the');
  await expect(chip(page, 'salt')).toBeVisible();
  await page.getByRole('textbox', { name: 'Title' }).fill('Kitchen basics');
  await page.getByRole('button', { name: 'More options' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Export CSV' }).click()]);
  expect(download.suggestedFilename()).toBe('kitchen-basics.csv');
  const path = await download.path();
  const body = (await import('node:fs')).readFileSync(path, 'utf8').replace(/^﻿/, '');
  const rows = body.split('\r\n');
  expect(rows[0]).toContain('[[word]]');
  expect(rows[1]).toBe('"Add the [[salt]], then ""stir"" [[well|gently]]."');
  expect(rows[2]).toBe(lines[0]);
  // The file reads back: import it into a fresh page.
  await open(page);
  await page.locator('input[type="file"]').setInputFiles(path);
  await expect(chip(page, 'salt')).toBeVisible();
  await expect(chip(page, 'well')).toBeVisible();
  await expect(text(page, 2)).toHaveText(lines[0]!);
});

test('CSV: a file with no lines says so', async ({ page }) => {
  await open(page);
  await importCsv(page, '');
  await expect(page.getByRole('alert')).toHaveText('That file has no lines.');
});

test('CSV: a file with more lines than the set has room for is refused whole, not cut off', async ({ page }) => {
  await open(page);
  const numbered = (n: number, word: string) => Array.from({ length: n }, (_, i) => `${word} line ${i + 1}`).join('\n');
  await importCsv(page, numbered(290, 'Old'));
  await expect(page.locator('.fi-row')).toHaveCount(290);
  await importCsv(page, numbered(20, 'New'));
  await expect(page.getByRole('alert')).toHaveText('That file has 20 lines, but the set only has room for 10 more.');
  await expect(page.locator('.fi-row')).toHaveCount(290);
  await expect(page.getByText('New line 1', { exact: true })).toHaveCount(0);
  await importCsv(page, numbered(10, 'New'));
  await expect(page.locator('.fi-row')).toHaveCount(300);
  await expect(page.locator('.fi-error')).toHaveCount(0);
  await expect(page.locator('.fi-app p[role="status"]')).toHaveText('10 lines added');
  await importCsv(page, numbered(1, 'Extra'));
  await expect(page.getByRole('alert')).toHaveText('The set already has 300 lines, the most a set can hold.');
  await expect(page.locator('.fi-row')).toHaveCount(300);
});

test('CSV: a file with a line over the line limit is refused whole', async ({ page }) => {
  await open(page);
  await importCsv(page, ['Short first line', 'a'.repeat(501)].join('\n'));
  await expect(page.getByRole('alert')).toHaveText('That file has a line longer than 500 characters, the most a line can have.');
  await expect(page.getByText('Short first line', { exact: true })).toHaveCount(0);
  await importCsv(page, ['Short first line', 'a'.repeat(500)].join('\n'));
  await expect(page.locator('.fi-error')).toHaveCount(0);
  await expect(page.getByText('Short first line', { exact: true })).toHaveCount(1);
});

/** No accessibility violations, no sideways scroll, and every control in `box` is at least 44 by 44 px and on the screen. */
async function checkBox(page: Page, box: Locator) {
  const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const bad = await box.locator('button, input').evaluateAll((all) => all.map((each) => {
    const r = (each.closest('label') ?? each).getBoundingClientRect();
    const fits = r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight;
    return r.width >= 44 && r.height >= 44 && fits ? '' : `${each.getAttribute('aria-label') ?? each.textContent}: ${r.width} x ${r.height}`;
  }).filter(Boolean));
  expect(bad).toEqual([]);
}

test('CSV: import by keyboard from far down a long set brings its error into view, and says it again the second time', async ({ page }) => {
  page.on('filechooser', () => undefined); // on from the start, so the first one is not missed
  await open(page);
  await importCsv(page, Array.from({ length: 40 }, (_, i) => `Line of soup ${i + 1}`).join('\n'));
  await expect(page.locator('.fi-app p[role="status"]')).toHaveText('40 lines added');
  await page.locator('.fi-row').last().scrollIntoViewIfNeeded();
  const more = page.getByRole('button', { name: 'More options' });
  const choose = async (contents: string) => {
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Print' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('menuitem', { name: 'Import CSV' })).toBeFocused();
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await chooser).setFiles({ name: 'set.csv', mimeType: 'text/csv', buffer: Buffer.from(contents) });
  };
  const tooLarge = 'a'.repeat(2 * 1024 * 1024 + 1);
  await choose(tooLarge);
  const alert = page.getByRole('alert');
  await expect(alert).toHaveText('This file is larger than 2 MB.');
  await expect(alert).toBeInViewport({ ratio: 1 });
  await expect(more).toBeFocused();
  await expect(page.locator('.fi-app p[role="status"]')).toHaveText('');
  // A screen reader reads an alert when it appears, so the same mistake twice has to make a new one.
  await alert.evaluate((el) => el.setAttribute('data-first', ''));
  await choose(tooLarge);
  await expect(page.locator('.fi-error:not([data-first])')).toHaveText('This file is larger than 2 MB.');
  await more.click();
  await checkBox(page, page.getByRole('menu'));
});

test('CSV: a file that cannot be read says so, and a line added while a slow file is read is kept', async ({ page }) => {
  await page.addInitScript(() => {
    const read = File.prototype.text;
    File.prototype.text = async function text(this: File) {
      if (this.name === 'gone.csv') throw new DOMException('gone', 'NotReadableError');
      if (this.name === 'slow.csv') await new Promise((done) => { (window as unknown as { finish: (value: unknown) => void }).finish = done; });
      return read.call(this);
    };
  });
  await open(page);
  await importCsv(page, 'First line of soup');
  const file = page.getByLabel('Import CSV file');
  const give = (name: string) => file.setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from('Slow line of stew') });
  await give('gone.csv');
  await expect(page.getByRole('alert')).toHaveText('That file could not be read.');
  await give('slow.csv');
  await file.setInputFiles({ name: 'quick.csv', mimeType: 'text/csv', buffer: Buffer.from('Quick line of rice') });
  await expect(page.getByText('Quick line of rice', { exact: true })).toBeVisible();
  await page.evaluate(() => (window as unknown as { finish: () => void }).finish());
  await expect(page.getByText('Slow line of stew', { exact: true })).toBeVisible();
  await expect(page.getByText('Quick line of rice', { exact: true })).toBeVisible();
  await expect(page.getByText('First line of soup', { exact: true })).toBeVisible();

  // A line still being written when the file arrives stays open, with its words and the student's place in it.
  await give('slow.csv');
  await page.getByRole('button', { name: 'Add line' }).click();
  await page.keyboard.type('my new');
  await page.evaluate(() => (window as unknown as { finish: () => void }).finish());
  await expect(page.getByText('Slow line of stew', { exact: true })).toHaveCount(2);
  await page.keyboard.type(' words');
  await page.keyboard.press('Escape');
  await expect(page.getByText('my new words', { exact: true })).toBeVisible();
});

test('print dialog: with a break note open on top, one Escape closes only the dialog, and Tab works in the note', async ({ page }) => {
  await open(page);
  await importCsv(page, blanked);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Print' }).click();
  const dialog = page.getByRole('dialog', { name: 'Print' });
  await expect(dialog).toBeVisible();
  // The same shape as the real note, which waits half an hour: it closes on an Escape nobody else has used.
  await page.evaluate(() => {
    const note = document.createElement('div');
    note.dataset.gloveNote = '';
    note.innerHTML = '<a href="/breaks">note link</a><button type="button">note close</button>';
    document.body.append(note);
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('dialog[open]')) note.remove(); });
  });
  await page.getByRole('button', { name: 'note close' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('link', { name: 'note link' })).toBeFocused();
  // The note's link opens the break ideas, a real <dialog>, over both: Escape closes that first.
  await page.evaluate(() => {
    const ideas = document.createElement('dialog');
    ideas.id = 'ideas';
    ideas.innerHTML = '<button type="button">ideas close</button>';
    document.body.append(ideas);
    ideas.showModal();
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('#ideas')).not.toHaveAttribute('open');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).focus();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'note close' })).toBeVisible();
});

test('print dialog: by keyboard alone, and Escape and Tab still work after a click on plain text or the dimmed page', async ({ page }) => {
  await open(page);
  await importCsv(page, blanked);
  await expect(chip(page, 'Whisk')).toBeVisible();
  const more = page.getByRole('button', { name: 'More options' });
  const dialog = page.getByRole('dialog', { name: 'Print' });
  const show = async () => {
    await more.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('group', { name: 'Pages to print' })).toBeFocused();
  };
  await show();
  await checkBox(page, dialog);
  // Every stop shows its outline, and Tab goes round inside the dialog.
  for (const stop of [dialog.getByRole('button', { name: 'Close' }), ...(await dialog.getByRole('checkbox').all()), dialog.getByRole('button', { name: 'Print' }), dialog.getByRole('group', { name: 'Pages to print' })]) {
    await page.keyboard.press('Tab');
    await expect(stop).toBeFocused();
    await expect(stop).toHaveCSS('outline-style', 'solid');
  }
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();

  await show();
  await dialog.getByRole('heading', { name: 'Print' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();

  await show();
  await page.mouse.click(4, 4); // the dimmed page
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Print' })).toBeFocused();
});

test('signed out: Sign in to save, no Save, and nothing is stored on the device', async ({ page }) => {
  await open(page);
  const snapshot = () => page.evaluate(async () => ({
    local: JSON.stringify(Object.entries(localStorage).sort()),
    // The site's own glove note keeps a session record on every page; the builder adds nothing of its own.
    session: JSON.stringify(Object.entries(sessionStorage).filter(([key]) => key !== 'cueory-glove-note').sort()),
    cookie: document.cookie,
    databases: ((await indexedDB.databases?.()) ?? []).map((d) => d.name).sort(),
    caches: await caches.keys(),
  }));
  const before = await snapshot();
  await expect(page.getByRole('link', { name: 'Sign in to save' })).toHaveAttribute('href', /(signin|signup|account)/);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await write(page);
  await importCsv(page, blanked);
  await page.getByRole('button', { name: 'Study' }).click();
  await page.getByLabel('Blank 1').fill('Whisk');
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  const after = await snapshot();
  expect(after).toEqual(before);
  expect(after.local + after.session).not.toMatch(/fill-?in|worksheet|answer/i);
});

test('signed in (preview): Save and Save and study replace Sign in to save, and still nothing is stored', async ({ page }) => {
  await open(page, '?preview=1');
  await expect(page.getByRole('link', { name: 'Sign in to save' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await importCsv(page, blanked);
  const before = await page.evaluate(() => JSON.stringify([Object.entries(localStorage).sort(), Object.entries(sessionStorage).filter(([key]) => key !== 'cueory-glove-note').sort()]));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Save and study' }).click();
  await expect(page.getByText('1 of 3', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify([Object.entries(localStorage).sort(), Object.entries(sessionStorage).filter(([key]) => key !== 'cueory-glove-note').sort()]))).toBe(before);
});

test('print: worksheet pages first, the answer key last, with a page break before it', async ({ page, browserName }, info) => {
  await open(page);
  await page.getByRole('textbox', { name: 'Title' }).fill('Kitchen basics');
  await importCsv(page, blanked);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Print' }).click();
  const dialog = page.getByRole('dialog', { name: 'Print' });
  await expect(dialog).toBeVisible();
  for (const name of ['Answer key on the last page', 'Word bank', 'Name and date lines']) await expect(dialog.getByRole('checkbox', { name })).toBeChecked();
  // Screen preview: the same pages, small.
  await expect(dialog.locator('.fi-page')).toHaveCount(2);
  await page.emulateMedia({ media: 'print' });
  const pages = page.locator('.fi-print .fi-page');
  await expect(pages).toHaveCount(2);
  await expect(pages.nth(0)).toHaveAttribute('data-kind', 'sheet');
  await expect(pages.last()).toHaveAttribute('data-kind', 'key');
  await expect(pages.last()).toContainText('Kitchen basics - answer key');
  await expect(pages.last().locator('.fi-rule-answer')).toHaveText(['Whisk', 'frothy', 'warm', 'bread', 'cool']);
  await expect(pages.nth(0).locator('.fi-rule-answer')).toHaveCount(0);
  await expect(pages.nth(0).locator('.fi-rule')).toHaveCount(5);
  await expect(pages.nth(0).locator('.fi-bank')).toContainText('Word bank');
  await expect(pages.nth(0).locator('.fi-bank span:not(.fi-bank-label)')).toHaveText(['bread', 'cool', 'frothy', 'warm', 'whisk']);
  await expect(pages.nth(0)).toContainText('Name');
  await expect(pages.last()).toContainText('Page 2 of 2');
  expect(await pages.last().evaluate((el) => getComputedStyle(el).breakBefore)).toBe('page');
  // Only the pages print: the editor behind the dialog is hidden in print.
  await expect(page.locator('.fi-bar')).toBeHidden();
  await expect(page.locator('.fi-print-side')).toBeHidden();
  // page.pdf exists only in Chromium. The engine comes from the browserName fixture: the WebKit and Firefox projects are
  // built from Playwright's device presets, which set defaultBrowserType and leave project.use.browserName unset.
  if (sizeOf(info) === 'desktop' && browserName === 'chromium') {
    const pdf = await page.pdf({ preferCSSPageSize: true });
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(2);
  }
  await page.emulateMedia({ media: 'screen' });
  // Turning the options off removes the key, the bank and the name and date lines.
  await dialog.getByRole('checkbox', { name: 'Answer key on the last page' }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Word bank' }).uncheck();
  await dialog.getByRole('checkbox', { name: 'Name and date lines' }).uncheck();
  await expect(dialog.locator('.fi-page')).toHaveCount(1);
  await expect(dialog.locator('.fi-bank')).toHaveCount(0);
  await expect(dialog.locator('.fi-sheet-fields')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('print: a long set runs over several worksheet pages and the key is still last', async ({ page }) => {
  await open(page);
  const many = Array.from({ length: 40 }, (_, i) => `Line number ${i + 1} has a [[blank]] to fill in.`).join('\n');
  await importCsv(page, many);
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Print' }).click();
  await page.emulateMedia({ media: 'print' });
  const pages = page.locator('.fi-print .fi-page');
  expect(await pages.count()).toBeGreaterThan(3);
  await expect(pages.last()).toHaveAttribute('data-kind', 'key');
  const kinds = await pages.evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.kind));
  expect(kinds.lastIndexOf('sheet')).toBe(kinds.indexOf('key') - 1);
});

test('shortcuts: the keyboard shortcuts open, trap focus, close with Escape and return focus', async ({ page }) => {
  await open(page);
  const opener = page.getByRole('button', { name: 'Keyboard shortcuts' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Alt + B');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('phone: the selected words show above the Make blank button', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'phone', 'the selection bar is the phone layout');
  await open(page);
  await write(page);
  await select(page, 4, 'wooden', undefined, 'native');
  await expect(page.getByRole('button', { name: 'Clear selection' })).toBeVisible();
  await expect(page.locator('.fi-selection-text')).toHaveText('wooden');
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await expect(page.getByRole('button', { name: 'Clear selection' })).toHaveCount(0);
});

test('phone: a late frame after writing never drops the words a student has selected', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'phone', 'the selection bar is the phone layout');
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
  await page.getByRole('textbox', { name: 'Line 1' }).click();
  await page.keyboard.type('Use a wooden spoon.');
  await page.keyboard.press('Enter');
  await page.evaluate(() => { (window as unknown as { holdFrames: boolean }).holdFrames = true; });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox')).toHaveCount(1);
  await select(page, 1, 'wooden', undefined, 'native');
  await expect(page.locator('.fi-selection-text')).toHaveText('wooden');
  await page.evaluate(() => (window as unknown as { releaseFrames: () => void }).releaseFrames());
  await expect(page.getByRole('button', { name: 'Add line' })).not.toBeFocused();
  await expect(page.locator('.fi-selection-text')).toHaveText('wooden');
});

test('the builder, a blank popover, the practice screen and the print dialog have no accessibility violations', async ({ page }, info) => {
  await open(page);
  const scan = async (label: string) => {
    const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(result.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), label).toEqual([]);
  };
  await scan('empty');
  await importCsv(page, blanked);
  await expect(chip(page, 'Whisk')).toBeVisible();
  await scan('builder');
  await chip(page, 'Whisk').click();
  await scan('popover');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'More options' }).click();
  await scan('menu');
  await page.keyboard.press('Escape');
  if (sizeOf(info) === 'desktop') {
    await page.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Print' }).click();
    await scan('print');
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button', { name: 'Study' }).click();
  await scan('practice');
  await page.getByLabel('Blank 1').fill('Whisk');
  await page.getByRole('button', { name: 'Check' }).click();
  await scan('checked');
});
