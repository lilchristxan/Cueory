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
