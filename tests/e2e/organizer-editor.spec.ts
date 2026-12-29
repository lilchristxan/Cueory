import { expect, test, type Page } from '@playwright/test';
import { sizeOf } from './projects';

/**
 * The organizer diagram editor (task organizer 1). Everything is done by keyboard and tap as well as by mouse:
 * nothing here needs a drag. The desktop rail and the phone toolbar are different controls, so each project drives
 * its own.
 */

async function open(page: Page, query = '') {
  await page.goto(`/organizer${query}`);
  // A new organizer opens on "Start from a template" (PR 2); these tests want the canvas.
  if (!query) await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('group', { name: 'Diagram canvas' })).toBeVisible();
}
const shape = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).first();

async function addTable(page: Page) {
  if (sizeOf(test.info()) === 'phone') {
    await page.getByRole('button', { name: 'Add shape' }).click();
    await page.getByRole('dialog', { name: 'Add a shape' }).getByRole('button', { name: 'Table', exact: true }).click();
  } else {
    await page.getByRole('button', { name: 'Table', exact: true }).click();
  }
  const table = page.locator('[data-kind="table"]').first();
  await expect(table).toBeVisible();
  return table;
}

test.describe('organizer editor', () => {
  test('opens blank, with one h1, no sideways scroll and nothing written to the browser', async ({ page }) => {
    await open(page);
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByLabel('Diagram outline')).toHaveCount(1);
    const keys = await page.evaluate(() => Object.keys(window.localStorage).filter((k) => /diagram|organizer/i.test(k)));
    expect(keys).toEqual([]);
  });

  test('offers sign in to save and no other save action', async ({ page }) => {
    await open(page);
    const phone = sizeOf(test.info()) === 'phone';
    if (phone) await page.getByRole('button', { name: 'More' }).click();
    await expect(page.getByRole('link', { name: 'Sign in to save' })).toHaveAttribute('href', '/signin');
    await expect(page.getByRole('button', { name: /^save/i })).toHaveCount(0);
  });

  test('loads the Making tea example with its links', async ({ page }) => {
    await open(page, '?example=making-tea');
    await expect(shape(page, 'Rounded box: Boil the water')).toBeVisible();
    await expect(page.getByRole('button', { name: 'From Fill the kettle to Boil the water' })).toBeAttached();
    await expect(page.getByRole('button', { name: 'From Wait one minute to Boil the water' })).toBeAttached();
  });

  test('keyboard: select, move, resize, edit text, undo and redo, delete', async ({ page }) => {
    await open(page, '?example=making-tea');
    const boil = shape(page, 'Rounded box: Boil the water');
    await boil.focus();
    const before = await boil.boundingBox();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const moved = await boil.boundingBox();
    expect(Math.round(moved!.x - before!.x)).toBe(16);
    await page.keyboard.press('Shift+ArrowRight');
    expect(Math.round((await boil.boundingBox())!.width - before!.width)).toBe(8);
    await page.keyboard.press('Control+z');
    await expect(boil).toBeVisible();
    // Enter edits, Enter again commits.
    const kettle = shape(page, 'Start or end: Fill the kettle');
    await kettle.focus();
    await page.keyboard.press('Enter');
    const field = page.getByRole('textbox', { name: 'Shape text' });
    await expect(field).toBeFocused();
    await field.fill('Fill the jug');
    await page.keyboard.press('Enter');
    await expect(shape(page, 'Start or end: Fill the jug')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.getByRole('button', { name: 'Start or end: Fill the jug' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^From Fill the jug/ })).toHaveCount(0);
  });

  test('keyboard: Tab advances through table cells without leaving edit mode', async ({ page }) => {
    test.skip(sizeOf(test.info()) !== 'desktop', 'the desktop keyboard route uses the shape rail');
    await open(page);
    const table = await addTable(page);
    await table.focus();
    await page.keyboard.press('Enter');
    const first = page.getByRole('textbox', { name: 'Cell 1' });
    await expect(first).toBeFocused();
    await page.keyboard.press('Tab');
    const second = page.getByRole('textbox', { name: 'Cell 2' });
    await expect(second).toBeFocused();
    await second.fill('Header');
    await page.keyboard.press('Enter');
    await expect(table.locator('[data-cell="1"]')).toContainText('Header');
  });

  test('touch: editing a selected table starts in the tapped cell', async ({ page }) => {
    test.skip(sizeOf(test.info()) !== 'phone', 'touch pointer capture is exercised on the phone project');
    await open(page);
    const table = await addTable(page);
    const first = table.locator('[data-cell="0"]');
    const target = table.locator('[data-cell="4"]');
    const firstBox = await first.boundingBox();
    const targetBox = await target.boundingBox();
    expect(firstBox).not.toBeNull();
    expect(targetBox).not.toBeNull();
    expect(targetBox!.y).toBeGreaterThan(firstBox!.y);
    const hitCell = await page.evaluate(({ x, y }) => {
      const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-cell]');
      return hit?.dataset.cell ?? null;
    }, { x: targetBox!.x + targetBox!.width / 2, y: targetBox!.y + targetBox!.height / 2 });
    expect(hitCell, 'the second tap location lands on the fifth cell').toBe('4');
    await page.touchscreen.tap(firstBox!.x + firstBox!.width / 2, firstBox!.y + firstBox!.height / 2);
    await page.touchscreen.tap(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height / 2);
    const fifth = page.getByRole('textbox', { name: 'Cell 5' });
    await expect(fifth).toBeFocused();
    await fifth.fill('Tapped cell');
    await page.keyboard.press('Enter');
    await expect(table.locator('[data-cell="4"]')).toContainText('Tapped cell');
  });

  test('Connect mode links a source to a target without dragging, then undo removes the link', async ({ page }) => {
    await open(page, '?example=making-tea');
    const phone = sizeOf(test.info()) === 'phone';
    await (phone ? page.getByRole('button', { name: 'Connect' }) : page.getByRole('button', { name: 'Connector' })).click();
    await shape(page, 'Start or end: Enjoy your tea').focus();
    await page.keyboard.press('Enter');
    await shape(page, 'Sticky note: Loose leaf needs a strainer.').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'From Enjoy your tea to Loose leaf needs a strainer.' })).toBeAttached();
    await expect(page.getByRole('status').first()).toContainText(/Linked/);
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('button', { name: 'From Enjoy your tea to Loose leaf needs a strainer.' })).toHaveCount(0);
  });

  test('adds every shape from the rail or the Add shape sheet', async ({ page }) => {
    await open(page);
    const phone = sizeOf(test.info()) === 'phone';
    if (phone) {
      await page.getByRole('button', { name: 'Add shape' }).click();
      for (const name of ['Box', 'Rounded', 'Circle', 'Decision', 'Note', 'Table']) {
        await page.getByRole('dialog', { name: 'Add a shape' }).getByRole('button', { name }).click();
        await page.getByRole('button', { name: 'Add shape' }).click();
      }
    } else {
      for (const name of ['Box', 'Rounded box', 'Circle', 'Diamond for decisions', 'Sticky note', 'Table']) await page.getByRole('button', { name, exact: true }).click();
    }
    await expect(page.getByLabel('Diagram outline').getByRole('listitem')).toHaveCount(6);
  });

  test('desktop: the format bar colours a shape and the colour is not the only signal', async ({ page }) => {
    test.skip(sizeOf(test.info()) !== 'desktop', 'the floating bar is the desktop control');
    await open(page, '?example=making-tea');
    await shape(page, 'Rounded box: Add milk or lemon').click();
    const bar = page.getByRole('toolbar', { name: 'Format shape' });
    await expect(bar).toBeVisible();
    await bar.getByRole('button', { name: 'Copper' }).click();
    await expect(shape(page, 'Rounded box: Add milk or lemon')).toHaveAttribute('data-swatch', 'copper');
    await bar.getByRole('button', { name: 'Line style, dashed' }).click();
    await expect(bar.getByRole('button', { name: 'Line style, dashed' })).toHaveAttribute('aria-pressed', 'true');
    await bar.getByRole('button', { name: /^Arrow end/ }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('button', { name: 'Redo' }).click();
  });

  test('desktop: zoom controls and fit', async ({ page }) => {
    test.skip(sizeOf(test.info()) !== 'desktop', 'the zoom group is the desktop top bar');
    await open(page, '?example=making-tea');
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.getByRole('button', { name: /Zoom level, 125 percent/ })).toBeVisible();
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect(page.getByRole('button', { name: /Zoom level, 75 percent/ })).toBeVisible();
    await page.getByRole('button', { name: /Reset zoom/ }).click();
    await expect(page.getByRole('button', { name: /Zoom level, 100 percent/ })).toBeVisible();
    await page.getByRole('button', { name: 'Fit to screen' }).click();
  });

  test('desktop: a mouse drag moves a shape by one undo step', async ({ page }) => {
    test.skip(sizeOf(test.info()) !== 'desktop', 'mouse drag');
    await open(page, '?example=making-tea');
    const boil = shape(page, 'Rounded box: Boil the water');
    const b = (await boil.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 64, b.y + b.height / 2 + 32, { steps: 5 });
    // Simulate a browser delivering the release before the final move reaches the editor.
    await page.evaluate(() => window.addEventListener('pointermove', (event) => event.stopPropagation(), { capture: true, once: true }));
    await page.mouse.move(b.x + b.width / 2 + 80, b.y + b.height / 2 + 40);
    await page.mouse.up();
    const a = (await boil.boundingBox())!;
    expect(Math.round(a.x - b.x)).toBe(80);
    await page.keyboard.press('Control+z');
    expect(Math.round((await boil.boundingBox())!.x)).toBe(Math.round(b.x));
  });

  test('desktop: a fast resize commits at the pointer release position', async ({ page }) => {
    test.skip(sizeOf(test.info()) !== 'desktop', 'mouse resize');
    await open(page, '?example=making-tea');
    const boil = shape(page, 'Rounded box: Boil the water');
    await boil.click();
    const before = (await boil.boundingBox())!;
    const handle = boil.locator('.dg-handle[data-h="se"]');
    const hb = (await handle.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 + 64, hb.y + hb.height / 2 + 32, { steps: 5 });
    // Simulate a browser delivering pointerup before the final pointermove reaches the editor.
    await page.evaluate(() => window.addEventListener('pointermove', (event) => event.stopPropagation(), { capture: true, once: true }));
    await page.mouse.move(hb.x + hb.width / 2 + 80, hb.y + hb.height / 2 + 40);
    await page.mouse.up();
    const after = (await boil.boundingBox())!;
    expect(Math.round(after.width - before.width)).toBe(80);
    expect(Math.round(after.height - before.height)).toBe(40);
    await page.keyboard.press('Control+z');
    expect(Math.round((await boil.boundingBox())!.width)).toBe(Math.round(before.width));
  });

  test('desktop: a resize or move that the system cancels goes back, with nothing to undo', async ({ page }) => {
    test.skip(sizeOf(test.info()) !== 'desktop', 'mouse drag');
    await open(page, '?example=making-tea');
    const boil = shape(page, 'Rounded box: Boil the water');
    await boil.click();
    const before = (await boil.boundingBox())!;
    const undo = page.getByRole('button', { name: /^Undo/ }).first();
    for (const target of [boil.locator('.dg-handle[data-h="se"]'), boil]) {
      const at = (await target.boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down();
      await page.mouse.move(at.x + at.width / 2 + 64, at.y + at.height / 2 + 32, { steps: 5 });
      await expect.poll(async () => await boil.boundingBox()).not.toEqual(before);
      // The browser takes the pointer away, as a phone does for a system swipe. The mouse's pointer id is 1.
      await page.getByRole('group', { name: 'Diagram canvas' }).dispatchEvent('pointercancel', { pointerId: 1, bubbles: true });
      await page.mouse.up();
      await expect.poll(async () => await boil.boundingBox()).toEqual(before);
      await expect(undo).toBeDisabled();
    }
  });

  test('desktop: clicking a resize handle without moving it leaves nothing to undo', async ({ page }) => {
    test.skip(sizeOf(test.info()) !== 'desktop', 'mouse resize');
    await open(page, '?example=making-tea');
    const boil = shape(page, 'Rounded box: Boil the water');
    await boil.click();
    const undo = page.getByRole('button', { name: /^Undo/ }).first();
    await expect(undo).toBeDisabled();
    await boil.locator('.dg-handle[data-h="se"]').click();
    await expect(undo).toBeDisabled();
  });

  test('the panel lists every shape and link, and selecting from it selects on the canvas', async ({ page }) => {
    test.skip(sizeOf(test.info()) === 'phone', 'the panel opens from the More sheet on a phone');
    await open(page, '?example=making-tea');
    await page.getByRole('button', { name: 'Open format panel' }).click();
    const panel = page.getByRole('complementary', { name: 'Format panel' });
    await expect(panel.getByRole('list', { name: 'Shapes' }).getByRole('listitem')).toHaveCount(13);
    await expect(panel.getByRole('list', { name: 'Links' }).getByRole('listitem')).toHaveCount(9);
    await panel.getByRole('button', { name: 'Rounded box: Boil the water' }).click();
    await expect(shape(page, 'Rounded box: Boil the water')).toHaveAttribute('aria-pressed', 'true');
    await panel.getByRole('button', { name: 'Close format panel' }).click();
  });

  test('phone: tapping a shape opens the action sheet and Colour shows the swatches', async ({ page }) => {
    test.skip(sizeOf(test.info()) !== 'phone', 'phone layout');
    await open(page, '?example=making-tea');
    await page.getByRole('button', { name: /Zoom level.*Fit to screen/ }).click();
    await shape(page, 'Rounded box: Boil the water').click({ force: true });
    const sheet = page.getByRole('dialog', { name: 'Shape actions' });
    await expect(sheet).toBeVisible();
    for (const name of ['Color', 'Duplicate', 'Delete', 'Bring forward']) await expect(sheet.getByRole('button', { name })).toBeVisible();
    await sheet.getByRole('button', { name: 'Color' }).click();
    await expect(sheet.getByRole('button', { name: 'Walnut' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Sand' }).click();
    await expect(shape(page, 'Rounded box: Boil the water')).toHaveAttribute('data-swatch', 'sand');
  });
});
