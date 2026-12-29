import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { markPanelsSeen } from './clock';

/** Label it and the diagram editor use the one import and export window. Each holds one board, so importing asks first. */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
const dialog = (page: Page) => page.getByTestId('study-set-dialog');
const settings = (page: Page) => page.getByRole('button', { name: 'Settings', exact: true });

async function go(page: Page, path: string) {
  await markPanelsSeen(page);
  await page.goto(path);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
}

async function scan(page: Page) {
  const result = await new AxeBuilder({ page }).include('[data-testid="study-set-dialog"]').withTags(axeTags).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((node) => node.target).join(' ')}`)).toEqual([]);
}

/** Saves the study set the open window offers, and returns it as a file to choose again. */
async function save(page: Page) {
  const [download] = await Promise.all([page.waitForEvent('download'), dialog(page).getByRole('button', { name: 'Save as JSON' }).click()]);
  return { name: download.suggestedFilename(), mimeType: 'application/json', buffer: await readFile(await download.path()) };
}

test('Label it exports a study set, asks before replacing work, and Undo brings the old board back', async ({ page }) => {
  await go(page, '/learn/study-skills/label-it');
  const count = page.getByTestId('card-count');
  await expect(count).toHaveText('4 cards');

  await settings(page).click();
  await page.getByRole('button', { name: 'Export study set' }).click();
  await expect(dialog(page)).toBeVisible();
  await scan(page);
  const file = await save(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(settings(page)).toBeFocused();

  // Remove one box, so there is work that the file would replace.
  await page.locator('.li-focus').first().focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Delete');
  await expect(count).toHaveText('3 cards');

  await settings(page).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog(page).getByLabel('Study set file').setInputFiles(file);
  await dialog(page).getByRole('button', { name: 'Import 1 picture' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('replace your current work');
  await expect(count).toHaveText('3 cards');
  await scan(page);
  await dialog(page).getByRole('button', { name: 'Replace current work' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(count).toHaveText('4 cards');
  await expect(settings(page)).toBeFocused();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(count).toHaveText('3 cards');
});

test('a picture of your own travels in the study set', async ({ page }) => {
  await go(page, '/learn/study-skills/label-it');
  await expect(page.getByTestId('card-count')).toHaveText('4 cards');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 60;
    canvas.height = 40;
    canvas.getContext('2d')!.fillRect(0, 0, 30, 20);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await settings(page).click();
  await page.getByTestId('own-picture').setInputFiles({ name: 'mine.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const image = page.locator('.li-svg image');
  await expect(image).toHaveAttribute('href', /^data:image\/png/);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.locator('.li-canvas').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('card-count')).toHaveText('1 card');
  await settings(page).click();
  await page.getByRole('button', { name: 'Export study set' }).click();
  const file = await save(page);

  await go(page, '/learn/study-skills/label-it');
  await expect(page.getByTestId('card-count')).toHaveText('4 cards');
  await settings(page).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog(page).getByLabel('Study set file').setInputFiles(file);
  // The built-in board is untouched, so there is nothing to ask about.
  await dialog(page).getByRole('button', { name: 'Import 1 picture' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByTestId('card-count')).toHaveText('1 card');
  await expect(image).toHaveAttribute('href', /^data:image\/png/);
});

test('the diagram editor exports a study set, reads it back and says why another file is refused', async ({ page }) => {
  await go(page, '/organizer?example=making-tea');
  const shapes = page.locator('[data-shape]');
  await expect(shapes.first()).toBeVisible();
  const before = await shapes.count();
  // A tablet is a touch screen with the desktop layout, so ask the editor which one it drew.
  const phone = (await page.locator('.dg-root').getAttribute('data-layout')) === 'phone';
  const opener = phone ? page.getByRole('button', { name: 'More', exact: true }) : page.getByRole('button', { name: 'Diagram file' });
  const choose = async (name: 'Import' | 'Export study set') => {
    await opener.click();
    await page.getByRole(phone ? 'button' : 'menuitem', { name, exact: true }).click();
    await expect(dialog(page)).toBeVisible();
  };

  await choose('Export study set');
  await scan(page);
  const file = await save(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(opener).toBeFocused();

  await choose('Import');
  await dialog(page).getByLabel('Study set file').setInputFiles({ name: 'cards.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await expect(dialog(page).getByRole('alert')).toHaveText('This is not a Cueory study set.');
  await dialog(page).getByLabel('Study set file').setInputFiles(file);
  await dialog(page).getByRole('button', { name: 'Import 1 diagram' }).click();
  await dialog(page).getByRole('button', { name: 'Replace current work' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(shapes).toHaveCount(before);
  await expect(opener).toBeFocused();
});

test('Label it stops at 200 masks and texts and says so', async ({ page }) => {
  await go(page, '/learn/study-skills/label-it');
  await expect(page.getByTestId('card-count')).toHaveText('4 cards');
  await settings(page).click();
  await page.getByRole('button', { name: 'Export study set' }).click();
  const set = JSON.parse((await save(page)).buffer.toString('utf8')) as { items: [{ masks: object[] }] };
  set.items[0].masks = Array.from({ length: 200 }, (_, i) => ({ id: `m${i + 1}`, shape: 'rect', x: 0.1, y: 0.1, w: 0.1, h: 0.1 }));
  await page.keyboard.press('Escape');

  await settings(page).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog(page).getByLabel('Study set file').setInputFiles({ name: 'full.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(set)) });
  await dialog(page).getByRole('button', { name: 'Import 1 picture' }).click();
  await expect(page.getByTestId('card-count')).toHaveText('200 cards');

  await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await page.locator('.li-canvas').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('One picture holds at most 200 masks and texts.');
  await expect(page.getByTestId('card-count')).toHaveText('200 cards');
});
