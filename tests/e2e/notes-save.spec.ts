import { expect, test, type Page } from '@playwright/test';
import { openFixture, useNotesFixture } from './notes-fixture';
import { sizeOf } from './projects';
import { undersizedTargets } from './tap-target-rules';

/** "Save to notes": the right-click menu, the keyboard routes to it, the picker and the clip landing in the notebook. */
useNotesFixture();

const panel = (page: Page) => page.locator('#notes-panel');
const menu = (page: Page) => page.getByRole('menu', { name: 'Save to notes' });

async function selectParagraph(page: Page) {
  await page.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('para')!);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  });
}

test.beforeEach(async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await openFixture(page, { signedIn: true });
  await expect(page.getByRole('button', { name: 'Notes', exact: true })).toBeVisible();
  // The menu and selection button load when the page is idle: wait until selecting text raises the Save to notes button.
  await expect(async () => {
    await selectParagraph(page);
    await expect(page.getByRole('button', { name: 'Save to notes', exact: true })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 10_000 });
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await expect(page.getByRole('button', { name: 'Save to notes', exact: true })).toHaveCount(0);
});

test('right-click on selected text: Save to notes and Copy, a tiny browser-menu hint, then the picker and the clip', async ({ page }) => {
  await selectParagraph(page);
  await page.locator('#para').click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Save to notes', 'Copy']);
  await expect(menu(page)).toContainText('Shift + right-click: browser menu');
  await expect(menu(page).getByRole('menuitem', { name: 'Save to notes' })).toBeFocused();
  expect(await undersizedTargets(page, '.notes-menu button')).toEqual([]);
  await menu(page).getByRole('menuitem', { name: 'Save to notes' }).click();
  await expect(panel(page)).toBeVisible();
  const picker = panel(page).getByRole('dialog', { name: 'Save to notes' });
  await expect(picker).toBeVisible();
  await expect(picker.getByLabel('Notebook')).toHaveValue('fundamentals');
  await picker.getByRole('button', { name: 'Save' }).click();
  await expect(picker).toHaveCount(0);
  const prose = panel(page).locator('.nb-prose');
  await expect(prose).toContainText('Heart rate is measured in beats per minute.');
  await expect(prose.getByRole('link', { name: 'notes fixture' })).toHaveAttribute('href', '/__notes-fixture');
});

test('right-click on a picture saves it with a link to the page', async ({ page }) => {
  await page.locator('#pic').click({ button: 'right' });
  await expect(menu(page).getByRole('menuitem')).toHaveText(['Save to notes']);
  await menu(page).getByRole('menuitem', { name: 'Save to notes' }).click();
  await panel(page).getByRole('dialog', { name: 'Save to notes' }).getByLabel('Page').selectOption('new');
  await panel(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel(page).locator('.nb-prose img')).toHaveAttribute('src', '/brand/v1/emblem-light-96.png');
  await expect(panel(page).locator('.nb-prose')).toContainText('From notes fixture');
});

test('the menu closes on Escape (focus returns) and on a click outside, and Tab is not trapped', async ({ page }) => {
  await selectParagraph(page);
  await page.locator('#para').click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(menu(page).getByRole('menuitem', { name: 'Copy' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await selectParagraph(page);
  await page.locator('#para').click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  await page.mouse.click(5, 400);
  await expect(menu(page)).toHaveCount(0);
  await selectParagraph(page);
  await page.locator('#para').click({ button: 'right' });
  await page.keyboard.press('Tab');
  await expect(menu(page)).toHaveCount(0);
});

test('Shift + right-click leaves the browser menu alone; plain text with nothing selected does too', async ({ page }) => {
  await selectParagraph(page);
  const result = await page.evaluate(() => {
    const target = document.getElementById('para')!;
    const shift = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, shiftKey: true });
    target.dispatchEvent(shift);
    window.getSelection()!.removeAllRanges();
    const plain = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    target.dispatchEvent(plain);
    return { shift: shift.defaultPrevented, plain: plain.defaultPrevented };
  });
  expect(result).toEqual({ shift: false, plain: false });
  await expect(menu(page)).toHaveCount(0);
});

test('without a mouse: the context-menu key or Shift+F10 opens the menu, and a selection button appears too', async ({ page }) => {
  await selectParagraph(page);
  // Browsers send the keyboard route as a context-menu event with button 0 (Shift+F10 also reports shiftKey).
  await page.evaluate(() => {
    document.getElementById('para')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0, shiftKey: true }));
  });
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('dialog', { name: 'Save to notes' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page).getByRole('dialog', { name: 'Save to notes' })).toHaveCount(0);
  await selectParagraph(page);
  const button = page.getByRole('button', { name: 'Save to notes', exact: true });
  await expect(button).toBeVisible();
  expect(await undersizedTargets(page, '.notes-selbtn')).toEqual([]);
  await button.click();
  await expect(panel(page).getByRole('dialog', { name: 'Save to notes' })).toBeVisible();
});

test('nothing is written to storage by saving a clip', async ({ page }) => {
  const keys = () => page.evaluate(() => ({ local: Object.keys(localStorage).sort(), session: Object.keys(sessionStorage), cookie: document.cookie }));
  const before = await keys();
  await selectParagraph(page);
  await page.locator('#para').click({ button: 'right' });
  await menu(page).getByRole('menuitem', { name: 'Save to notes' }).click();
  await panel(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel(page).locator('.nb-prose')).toContainText('Heart rate');
  expect(await keys()).toEqual(before);
});
