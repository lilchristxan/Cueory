import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { sizeOf } from './projects';
import { undersizedTargets } from './tap-target-rules';

/** The Notes side panel on study pages: tablet and up, docked on the right, resizable between a quarter and three quarters. */
const CARDS = '/learn/study-skills/cards';

async function open(page: Page) {
  await markPanelsSeen(page);
  await page.goto(CARDS);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
}

const notesButton = (page: Page) => page.getByRole('button', { name: 'Notes', exact: true });
const panel = (page: Page) => page.locator('#notes-panel');

test('phone: no Notes button', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'phone', 'phone only');
  await markPanelsSeen(page);
  await page.goto(CARDS);
  await page.waitForLoadState('networkidle');
  // The island is tablet-and-up only, so on a phone it never loads and the panel stays hidden.
  await expect(notesButton(page)).toHaveCount(0);
  await expect(panel(page)).toBeHidden();
});

test('opens beside the page, closes, and the page reflows instead of sitting under it', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await open(page);
  await expect(panel(page)).toBeHidden();
  const before = await page.locator('main').boundingBox();
  await notesButton(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(notesButton(page)).toHaveAttribute('aria-expanded', 'true');
  const box = (await panel(page).boundingBox())!;
  const main = (await page.locator('main').boundingBox())!;
  expect(main.x + main.width).toBeLessThanOrEqual(box.x + 1);
  expect(main.width).toBeLessThan(before!.width);
  await page.getByRole('button', { name: 'Close notes' }).click();
  await expect(panel(page)).toBeHidden();
  await expect(notesButton(page)).toBeFocused();
  const after = (await page.locator('main').boundingBox())!;
  expect(Math.round(after.width)).toBe(Math.round(before!.width));
});

test('the handle resizes with the keyboard between about 25% and 75%', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await open(page);
  await notesButton(page).click();
  const handle = page.getByRole('separator', { name: 'Resize notes' });
  await expect(handle).toHaveAttribute('aria-valuemax', '75');
  const start = Number(await handle.getAttribute('aria-valuenow'));
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  expect(Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThan(start);
  await page.keyboard.press('End');
  await expect(handle).toHaveAttribute('aria-valuenow', '75');
  const view = page.viewportSize()!.width;
  expect(Math.abs((await panel(page).boundingBox())!.width - view * 0.75)).toBeLessThan(2);
  await page.keyboard.press('Home');
  expect(Number(await handle.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(Number(await handle.getAttribute('aria-valuemin')) + 1);
});

test('dragging the handle changes the width', async ({ page }, info) => {
  test.skip(sizeOf(info) !== 'desktop' || info.project.use.hasTouch === true, 'needs a mouse');
  await open(page);
  await notesButton(page).click();
  const handle = page.getByRole('separator', { name: 'Resize notes' });
  const box = (await handle.boundingBox())!;
  const view = page.viewportSize()!.width;
  await page.mouse.move(box.x + box.width / 2, 300);
  await page.mouse.down();
  await page.mouse.move(view * 0.5, 300, { steps: 5 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute('aria-valuenow', '50');
});

test('signed out: notes work for this page view, say "Sign in to save" and write nothing to storage', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await open(page);
  const before = await page.evaluate(async () => ({
    local: Object.keys(localStorage).sort(),
    session: Object.keys(sessionStorage).sort(),
    cookie: document.cookie,
    idb: (await indexedDB.databases?.())?.map((d) => d.name) ?? [],
  }));
  await notesButton(page).click();
  await expect(panel(page).getByRole('link', { name: 'Sign in to save' })).toBeVisible();
  await expect(panel(page).locator('.nb-prose')).toBeVisible();
  await panel(page).locator('.nb-prose').click();
  await page.keyboard.type('my note');
  await expect(panel(page).locator('.nb-prose')).toContainText('my note');
  const after = await page.evaluate(async () => ({
    local: Object.keys(localStorage).sort(),
    session: Object.keys(sessionStorage).sort(),
    cookie: document.cookie,
    idb: (await indexedDB.databases?.())?.map((d) => d.name) ?? [],
  }));
  expect(after).toEqual(before);
});

test('with the panel open: no axe violations and every control is a full-size tap target', async ({ page }, info) => {
  test.skip(sizeOf(info) === 'phone', 'tablet and up');
  await open(page);
  await notesButton(page).click();
  await expect(panel(page).locator('.nb-prose')).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`)).toEqual([]);
  expect(await undersizedTargets(page, '#notes-panel button, #notes-panel a[href], #notes-panel [tabindex]:not([tabindex="-1"]), .notes-button')).toEqual([]);
});
