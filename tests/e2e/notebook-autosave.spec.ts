import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { markPanelsSeen } from './clock';
import { sizeOf } from './projects';

/**
 * Notebook autosave. The real store keeps nothing until the notebook database pull request lands, so these tests put a fake
 * store on window.__cueoryNotebookStore before the page loads. The editor reads that hook only on a build that allows
 * previews (staging, previews, local) and only with ?preview=1; on the live site it is never read (autosave.ts, injectedStore).
 */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

type Hook = { saves: Array<{ id: string; title: string; text: string }>; fail: boolean };

async function openWithStore(page: Page) {
  await markPanelsSeen(page);
  await page.addInitScript(() => {
    const hook: Hook = { saves: [], fail: false };
    const textOf = (node: { text?: string; content?: unknown[] } | null | undefined): string =>
      !node ? '' : typeof node.text === 'string' ? node.text : (node.content ?? []).map((child) => textOf(child as never)).join(' ');
    (window as unknown as { __hook: Hook }).__hook = hook;
    (window as unknown as { __cueoryNotebookStore: unknown }).__cueoryNotebookStore = {
      async savePage(saved: { id: string; title: string; doc: never }) {
        if (hook.fail) throw new Error('the database said no');
        hook.saves.push({ id: saved.id, title: saved.title, text: textOf(saved.doc) });
      },
    };
  });
  await page.goto('/notebook?preview=1');
  await expect(page.locator('.nb-prose')).toBeVisible();
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
}

async function write(page: Page, text: string) {
  await page.locator('.nb-prose').click();
  await page.keyboard.type(text);
}

const savedTexts = (page: Page) => page.evaluate(() => (window as unknown as { __hook: Hook }).__hook.saves.map((save) => save.text));
const icon = (page: Page, name: 'Saved' | 'Saving' | 'Not saved') => page.getByRole('img', { name, exact: true });
const dialog = (page: Page) => page.getByRole('alertdialog', { name: "Couldn't save your notes" });

test('a page saves by itself a moment after typing, and the header icon says so', async ({ page }) => {
  await openWithStore(page);
  await expect(icon(page, 'Saved')).toBeVisible();
  await write(page, 'Heart rate');
  await expect(icon(page, 'Saving')).toBeVisible();
  await expect(icon(page, 'Saved')).toBeVisible();
  expect((await savedTexts(page)).at(-1)).toBe('Heart rate');
  await expect(dialog(page)).toHaveCount(0);
  expect((await new AxeBuilder({ page }).withTags(axeTags).analyze()).violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test('without a store that keeps pages there is no save icon and nothing to warn about', async ({ page }) => {
  await markPanelsSeen(page);
  await page.goto('/notebook?preview=1');
  await expect(page.locator('.nb-prose')).toBeVisible();
  await write(page, 'Not kept anywhere yet');
  await page.waitForTimeout(1500);
  await expect(page.getByRole('img', { name: /^(Saved|Saving|Not saved)$/ })).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
});

test('offline: the pop-up shows once, Keep editing closes it, and the notes save when the connection returns', async ({ page, context }) => {
  await openWithStore(page);
  await write(page, 'First line');
  await expect(icon(page, 'Saved')).toBeVisible();

  await context.setOffline(true);
  await page.keyboard.type(' typed while offline');
  const box = dialog(page);
  await expect(box).toBeVisible();
  await expect(box.getByRole('heading', { name: "Couldn't save your notes" })).toBeVisible();
  await expect(box).toContainText("You're offline.");
  await expect(icon(page, 'Not saved')).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(axeTags).analyze()).violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);

  // Focus stays inside the dialog, and Escape is Keep editing.
  const download = box.getByRole('button', { name: 'Download a copy' });
  const keep = box.getByRole('button', { name: 'Keep editing' });
  await expect(download).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(keep).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(download).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(keep).toBeFocused();
  // A click on the dimmed page or on the dialog's text does not put Tab and Escape out of reach.
  await page.mouse.click(4, 4);
  await page.keyboard.press('Tab');
  await expect(download).toBeFocused();
  await box.getByText("You're offline.").click();
  await page.keyboard.press('Shift+Tab');
  await expect(keep).toBeFocused();
  await box.getByText("You're offline.").click();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await expect(page.locator('.nb-prose')).toBeFocused();

  // The same outage does not bring the pop-up back.
  await page.keyboard.type(' and more');
  await page.waitForTimeout(2500);
  await expect(box).toHaveCount(0);
  await expect(icon(page, 'Not saved')).toBeVisible();

  await context.setOffline(false);
  await expect(icon(page, 'Saved')).toBeVisible();
  expect((await savedTexts(page)).at(-1)).toBe('First line typed while offline and more');
  await expect(box).toHaveCount(0);
});

test('Download a copy writes a backup file that Import reads, and closes the pop-up', async ({ page, context }) => {
  await openWithStore(page);
  await context.setOffline(true);
  await write(page, 'Keep this safe');
  const box = dialog(page);
  await expect(box).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), box.getByRole('button', { name: 'Download a copy' }).click()]);
  expect(file.suggestedFilename()).toBe('cueory-notebook.json');
  const backup = JSON.parse(readFileSync((await file.path())!, 'utf8')) as { version: number; pages: Array<{ title: string; courseId: string; doc: { type: string; content: unknown[] } }> };
  expect(backup.version).toBe(1);
  expect(backup.pages).toHaveLength(1);
  expect(JSON.stringify(backup.pages[0]!.doc)).toContain('Keep this safe');
  expect(backup.pages[0]!.doc.type).toBe('doc');
  await expect(box).toHaveCount(0);
  await expect(icon(page, 'Not saved')).toBeVisible();
  await context.setOffline(false);
  await expect(icon(page, 'Saved')).toBeVisible();
});

test('leaving the tab while a save is waiting asks first', async ({ page, context }) => {
  await openWithStore(page);
  await context.setOffline(true);
  await write(page, 'Not saved yet');
  await expect(dialog(page)).toBeVisible();
  const asked = page.waitForEvent('dialog');
  void page.close({ runBeforeUnload: true });
  const prompt = await asked;
  expect(prompt.type()).toBe('beforeunload');
  await prompt.dismiss();
});

test('an error: the pop-up waits for the retries, says something went wrong, and stays closed after Keep editing', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'desktop', 'the retries take about fifteen seconds; one size is enough');
  test.setTimeout(60_000);
  await openWithStore(page);
  await page.evaluate(() => { (window as unknown as { __hook: Hook }).__hook.fail = true; });
  await write(page, 'Will not save');
  await expect(dialog(page)).toHaveCount(0);
  await expect(icon(page, 'Saving')).toBeVisible();
  const box = dialog(page);
  await expect(box).toBeVisible({ timeout: 30_000 });
  await expect(box).toContainText('Something went wrong.');
  await expect(icon(page, 'Not saved')).toBeVisible();
  await box.getByRole('button', { name: 'Keep editing' }).click();
  await expect(box).toHaveCount(0);
  await page.keyboard.type(' more');
  await page.waitForTimeout(2500);
  await expect(box).toHaveCount(0);
});

test('phone: Escape closes the pop-up over an open sheet, and a second Escape closes the sheet', async ({ page, context }, info) => {
  test.skip(sizeOf(info) !== 'phone', 'the sheet is the phone layout');
  await openWithStore(page);
  await write(page, 'First line');
  await expect(icon(page, 'Saved')).toBeVisible();
  const add = page.getByRole('toolbar', { name: 'Block tools' }).getByRole('button', { name: 'Add' });
  const sheet = page.getByRole('dialog', { name: 'Add a block' });
  // The sheet's code is already here before the connection goes.
  await add.click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  await context.setOffline(true);
  await page.locator('.nb-prose').click();
  await page.keyboard.type(' offline');
  await add.click();
  await expect(sheet).toBeVisible();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});
