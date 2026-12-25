import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { openFixture, useNotesFixture } from './notes-fixture';
import { sizeOf } from './projects';
import { undersizedTargets } from './tap-target-rules';

/**
 * The Notes side panel (study pages, tablet and up, signed-in students only). The real study pages in the build are always
 * signed out (the build has no account settings), so the signed-out checks run on a real page and the signed-in checks run
 * the real script in a fixture page with a stored session (notes-fixture.ts).
 */
const CARDS = '/learn/study-skills/cards';
useNotesFixture();
const notesButton = (page: Page) => page.getByRole('button', { name: 'Notes', exact: true });
const panel = (page: Page) => page.locator('#notes-panel');

test('signed out (real study page): no Notes button, no panel, and the browser menu is left alone', async ({ page }) => {
  await markPanelsSeen(page);
  await page.goto(CARDS);
  await page.waitForLoadState('networkidle');
  await expect(notesButton(page)).toHaveCount(0);
  await expect(page.locator('#notes-panel')).toHaveCount(0);
  const prevented = await page.evaluate(() => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    document.querySelector('main')!.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await expect(page.locator('.notes-menu')).toHaveCount(0);
});

test('signed out (fixture): nothing is created and nothing is written to storage', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await openFixture(page, { signedIn: false });
  await page.waitForLoadState('networkidle');
  await expect(notesButton(page)).toHaveCount(0);
  const stores = await page.evaluate(async () => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), cookie: document.cookie, idb: (await indexedDB.databases?.())?.map((d) => d.name) ?? [] }));
  expect(stores.local.filter((key) => !key.startsWith('cueory-promo') && !key.startsWith('cueory-signup') && !key.startsWith('cueory-game'))).toEqual([]);
  expect(stores.session).toEqual([]);
  expect(stores.cookie).toBe('');
  expect(stores.idb).toEqual([]);
});

test('signed in: opens beside the page, closes, and the page reflows instead of sitting under it', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await openFixture(page, { signedIn: true });
  await expect(notesButton(page)).toBeVisible();
  await expect(panel(page)).toBeHidden();
  const before = (await page.locator('main').boundingBox())!;
  await notesButton(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator('.nb-prose')).toBeVisible();
  await expect(notesButton(page)).toHaveAttribute('aria-expanded', 'true');
  const box = (await panel(page).boundingBox())!;
  const main = (await page.locator('main').boundingBox())!;
  expect(main.x + main.width).toBeLessThanOrEqual(box.x + 1);
  expect(main.width).toBeLessThan(before.width);
  await page.getByRole('button', { name: 'Close notes' }).click();
  await expect(panel(page)).toBeHidden();
  await expect(notesButton(page)).toBeFocused();
  expect(Math.round((await page.locator('main').boundingBox())!.width)).toBe(Math.round(before.width));
});

test('signed in: the handle resizes with the keyboard between about 25% and 75%', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await openFixture(page, { signedIn: true });
  await notesButton(page).click();
  const handle = page.getByRole('separator', { name: 'Resize notes' });
  await expect(handle).toHaveAttribute('aria-valuemax', '75');
  const start = Number(await handle.getAttribute('aria-valuenow'));
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  expect(Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThan(start);
  await page.keyboard.press('End');
  await expect(handle).toHaveAttribute('aria-valuenow', '75');
  expect(Math.abs((await panel(page).boundingBox())!.width - page.viewportSize()!.width * 0.75)).toBeLessThan(2);
  await page.keyboard.press('Home');
  expect(Number(await handle.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(Number(await handle.getAttribute('aria-valuemin')) + 1);
});

test('signed in: dragging the handle changes the width', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'desktop' || info.project.use.hasTouch === true, 'needs a mouse');
  await openFixture(page, { signedIn: true });
  await notesButton(page).click();
  const handle = page.getByRole('separator', { name: 'Resize notes' });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, 300);
  await page.mouse.down();
  await page.mouse.move(page.viewportSize()!.width * 0.5, 300, { steps: 5 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute('aria-valuenow', '50');
});

test('signed in: no axe violations and every control is a full-size tap target', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await openFixture(page, { signedIn: true });
  await notesButton(page).click();
  await expect(panel(page).locator('.nb-prose')).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`)).toEqual([]);
  expect(await undersizedTargets(page, '#notes-panel button, #notes-panel a[href], #notes-panel [tabindex]:not([tabindex="-1"]), .notes-button')).toEqual([]);
});

test('signed in: the pages kept with the account open in the panel', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  const notebook = '00000000-0000-4000-8000-0000000000a0';
  await openFixture(page, { signedIn: true, notebook: {
    notebooks: [{ id: notebook, kind: 'course', course_id: 'fundamentals' }],
    pages: [{
      id: '00000000-0000-4000-8000-0000000000a1', notebook_id: notebook, parent_id: null, title: 'Kept page', trashed_at: null,
      doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Written on another device.' }] }] },
      created_at: '2026-12-01T00:00:00Z',
    }],
  } });
  await notesButton(page).click();
  await expect(panel(page).getByRole('textbox', { name: 'Page title' })).toHaveValue('Kept page');
  await expect(panel(page).locator('.nb-prose')).toContainText('Written on another device.');
});

test('signed in: a notebook that fails to open says so, tries again, and saves nothing until it opens', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  const calls = await openFixture(page, { signedIn: true, failReads: 1 });
  await notesButton(page).click();
  const notice = panel(page).locator('[data-load-failed]');
  await expect(notice).toHaveText("Your saved notes couldn't open. Cueory will keep trying; changes here aren't saved until then.");
  await panel(page).getByRole('textbox', { name: 'Page title' }).fill('Written while it could not open');
  expect(calls.filter((call) => call.fn === 'save_page')).toEqual([]);
  // The retry a second later works: the notice goes, and the page written meanwhile is saved.
  await expect(notice).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => calls.some((call) => call.fn === 'save_page' && call.args.title === 'Written while it could not open')).toBe(true);
  expect(calls.filter((call) => call.fn === 'read:pages').length).toBeGreaterThanOrEqual(2);
});

test('signed in: a page deleted for good before the account store arrives is deleted from the account and never comes back', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  let release!: () => void;
  const holdStore = new Promise<void>((resolve) => { release = resolve; });
  const calls = await openFixture(page, { signedIn: true, holdStore, staleDeletes: true });
  await notesButton(page).click();
  await panel(page).getByRole('textbox', { name: 'Page title' }).fill('Doomed');
  await panel(page).getByRole('button', { name: 'Page menu' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const side = panel(page).getByRole('navigation', { name: 'Pages' });
  if (!(await side.isVisible())) await panel(page).getByRole('button', { name: 'Expand sidebar' }).click();
  await side.getByRole('button', { name: 'Trash' }).click();
  await panel(page).getByRole('button', { name: /^Delete/ }).click();
  await page.getByRole('dialog', { name: 'Delete 1 page forever?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(panel(page).getByText('Trash is empty')).toBeVisible();
  expect(calls).toEqual([]);

  release();
  await expect.poll(() => calls.map((call) => call.fn)).toContain('read:pages');
  const fns = calls.map((call) => call.fn);
  expect(fns.indexOf('delete:pages')).toBeGreaterThanOrEqual(0);
  expect(fns.indexOf('delete:pages')).toBeLessThan(fns.indexOf('read:pages'));
  expect(calls.find((call) => call.fn === 'delete:pages')!.args.ids as string[]).toHaveLength(1);
  // The read still returned the deleted page (it raced the delete); it stays gone.
  await page.waitForTimeout(500);
  await expect(panel(page).getByText('Trash is empty')).toBeVisible();
  await expect(panel(page).getByText('Deleted for good')).toHaveCount(0);
  expect(calls.filter((call) => call.fn === 'save_page' && call.args.title === 'Doomed')).toEqual([]);
});

test('signed in: a delete from the Trash that fails is shown and tried again until the account no longer holds the page', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  const calls = await openFixture(page, { signedIn: true, failDeletes: 1 });
  await notesButton(page).click();
  await expect.poll(() => calls.some((call) => call.fn === 'read:pages')).toBe(true);
  await panel(page).getByRole('textbox', { name: 'Page title' }).fill('Doomed');
  await panel(page).getByRole('button', { name: 'Page menu' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const side = panel(page).getByRole('navigation', { name: 'Pages' });
  if (!(await side.isVisible())) await panel(page).getByRole('button', { name: 'Expand sidebar' }).click();
  await side.getByRole('button', { name: 'Trash' }).click();
  await panel(page).getByRole('button', { name: /^Delete/ }).click();
  await page.getByRole('dialog', { name: 'Delete 1 page forever?' }).getByRole('button', { name: 'Delete' }).click();
  const notice = panel(page).locator('[data-account-notice="deletes"]');
  await expect(notice).toHaveText("The pages you deleted couldn't be removed from your account yet. Cueory will keep trying.");
  await expect(notice).toHaveCount(0, { timeout: 10_000 });
  const deletes = calls.filter((call) => call.fn === 'delete:pages');
  expect(deletes).toHaveLength(2);
  expect(deletes[1]!.args.ids).toEqual(deletes[0]!.args.ids);
});

test('signed in: text typed just before the account notebook opens is kept, stays open, and is saved', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  let release!: () => void;
  const holdReads = new Promise<void>((resolve) => { release = resolve; });
  const notebook = '00000000-0000-4000-8000-0000000000a0';
  const calls = await openFixture(page, { signedIn: true, holdReads, notebook: {
    notebooks: [{ id: notebook, kind: 'course', course_id: 'fundamentals' }],
    pages: [{ id: '00000000-0000-4000-8000-0000000000a1', notebook_id: notebook, parent_id: null, title: 'Kept page', trashed_at: null,
      doc: { type: 'doc', content: [{ type: 'paragraph' }] }, created_at: '2026-12-01T00:00:00Z' }],
  } });
  await notesButton(page).click();
  await expect.poll(() => calls.some((call) => call.fn === 'read:pages')).toBe(true);
  await panel(page).locator('.nb-prose').click();
  await page.keyboard.type('Typed a moment ago');
  // The read finishes well inside the editor's 300 ms wait, while the text is still only in the editor.
  release();
  await expect.poll(() => calls.some((call) => call.fn === 'save_page' && JSON.stringify(call.args.doc).includes('Typed a moment ago'))).toBe(true);
  await expect(panel(page).locator('.nb-prose')).toContainText('Typed a moment ago');
});

test('signed in: a page changed in another tab keeps both versions, and typing goes on in this one', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  const notebook = '00000000-0000-4000-8000-0000000000a0';
  const id = '00000000-0000-4000-8000-0000000000a1';
  const paragraph = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const calls = await openFixture(page, { signedIn: true, changedElsewhere: { id, title: 'Pulse', doc: paragraph('Newer text from the other tab.') }, notebook: {
    notebooks: [{ id: notebook, kind: 'course', course_id: 'fundamentals' }],
    pages: [{ id, notebook_id: notebook, parent_id: null, title: 'Pulse', trashed_at: null, doc: paragraph('Old text.'), created_at: '2026-12-01T00:00:00Z' }],
  } });
  await notesButton(page).click();
  const prose = panel(page).locator('.nb-prose');
  await expect(prose).toContainText('Old text.');
  await prose.click();
  await page.keyboard.press('End');
  // Typed without a pause, over the refused save and the swap.
  const typed = ' One two three four five six seven eight nine ten eleven twelve.';
  await page.keyboard.type(typed, { delay: 45 });
  const notice = panel(page).locator('[data-account-notice="conflict"]');
  await expect(notice).toHaveText('"Pulse" was changed in another tab or on another device, so your version here is now "Pulse (copy)".');
  await expect(panel(page).getByRole('textbox', { name: 'Page title' })).toHaveValue('Pulse (copy)');
  await expect(prose).toBeFocused();
  await page.keyboard.type(' End.');
  await expect(prose).toHaveText(`Old text.${typed} End.`);

  const saves = () => calls.filter((call) => call.fn === 'save_page');
  await expect.poll(() => JSON.stringify(saves().at(-1)!.args.doc)).toContain('twelve. End.');
  expect(saves().at(-1)!.args).toMatchObject({ title: 'Pulse (copy)', parent_id: null });
  expect(saves().at(-1)!.args.id).not.toBe(id);
  // The account's page was tried once, from the old revision, and never written again.
  expect(saves().filter((call) => call.args.id === id).map((call) => call.args.base_revision)).toEqual([1]);

  const side = panel(page).getByRole('navigation', { name: 'Pages' });
  if (!(await side.isVisible())) await panel(page).getByRole('button', { name: 'Expand sidebar' }).click();
  await side.getByRole('button', { name: 'Pulse', exact: true }).click();
  await expect(panel(page).locator('.nb-prose')).toHaveText('Newer text from the other tab.');
  await page.waitForTimeout(1500);
  expect(saves().filter((call) => call.args.id === id)).toHaveLength(1);
});
