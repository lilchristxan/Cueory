import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { openTools, pickTool } from './board-tools';

/**
 * The board's drawing tools bar (approved render, 18 Dec 2026): one round pencil button that opens a two-column bar with
 * the pen, highlighter, shapes, select and eraser. Runs in the phone, tablet and desktop projects.
 */
const route = '/learn/study-skills/learn-mode';

async function open(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.addInitScript((pick) => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
      localStorage.setItem('cueory-theme', pick);
    } catch { /* optional storage */ }
  }, theme);
  await page.goto(route);
  await expect(page.getByTestId('board-pad')).toBeAttached();
  await expect(page.getByTestId('board-root')).toBeVisible();
}

/** A spot on the board outside the question box, scrolled into view, in window coordinates. */
async function freeSpot(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const pad = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect();
    const box = document.querySelector('[data-testid="question-box"]')!.getBoundingClientRect();
    const sideRoom = pad.right - box.right;
    const beside = sideRoom > 160;
    const docY = window.scrollY + (beside ? box.top + 120 : box.bottom + 90);
    window.scrollTo(0, Math.max(0, docY - window.innerHeight / 3));
    // Narrow screens: the open bar sits at the left, so the spot is on the right of the board.
    return { x: beside ? box.right + sideRoom / 2 - 60 : pad.right - 150, y: docY - window.scrollY };
  });
}

/** Both ends must be inside the window: past its edge Chromium keeps reporting the pointer's place, but Firefox does not. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const { width, height } = page.viewportSize()!;
  for (const p of [from, to]) {
    if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) throw new Error(`The drag leaves the window at ${p.x}, ${p.y}.`);
  }
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

const strokes = (page: Page) => page.getByTestId('board-strokes').locator('path.mb-stroke');

test('the tools start as one round pencil button, open to the bar, and close again', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('tools-bar')).toHaveCount(0);
  const wide = page.getByTestId('tools-open');
  const dock = page.getByTestId('tools-open-dock');
  const opener = (await wide.isVisible()) ? wide : dock;
  await expect(opener).toHaveAccessibleName('Open drawing tools');
  await expect(opener).toHaveAttribute('aria-expanded', 'false');
  if (await wide.isVisible()) {
    const b = (await wide.boundingBox())!;
    expect(Math.round(b.width)).toBe(64);
    expect(Math.round(b.height)).toBe(64);
    expect(await wide.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('50%');
  }
  await opener.click();
  await expect(page.getByTestId('tools-bar')).toBeVisible();
  await expect(page.getByTestId('tools-bar').getByRole('button', { name: 'Open drawing tools' })).toHaveCount(0);
  // Tools in the order of the render, each 56 px with its name, and the pen is on.
  const names = await page.getByTestId('tools-bar').getByRole('group', { name: 'Tools' }).getByRole('button').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(names).toEqual(['Pen', 'Highlighter', 'Shapes', 'Text', 'Select an area', 'Eraser']);
  for (const id of ['pen', 'hi', 'shape', 'text', 'select', 'eraser']) {
    const b = (await page.getByTestId(`tool-${id}`).boundingBox())!;
    expect(Math.round(b.width)).toBe(56);
    expect(Math.round(b.height)).toBe(56);
  }
  await expect(page.getByTestId('tool-pen')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.getByTestId('tool-pen').evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('2px');
  expect(await page.getByTestId('tool-pen').evaluate((el) => getComputedStyle(el).borderRadius)).toBe('14px');
  expect(await page.getByTestId('tools-bar').evaluate((el) => getComputedStyle(el).borderRadius)).toBe('28px');
  // The way back: the close button, and Escape.
  await page.getByTestId('tools-close').click();
  await expect(page.getByTestId('tools-bar')).toHaveCount(0);
  await openTools(page);
  await page.getByTestId('tool-pen').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tools-bar')).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('there is no marker and no pencil, and the right column follows the tool', async ({ page }) => {
  await open(page);
  await openTools(page);
  await expect(page.getByRole('button', { name: /marker|pencil/i })).toHaveCount(0);
  const labels = async () => page.getByTestId('tools-bar').locator('.bt-col').last().getByRole('button').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  expect(await labels()).toEqual(['Black', 'Blue', 'Red', 'Thin', 'Medium', 'Thick']);
  await page.getByTestId('tool-hi').click();
  expect(await labels()).toEqual(['Yellow', 'Green', 'Pink', 'Blue', 'Narrow', 'Wide']);
  await page.getByTestId('tool-shape').click();
  expect(await labels()).toEqual(['Line', 'Arrow', 'Rectangle', 'Circle', 'Triangle', 'Solid line', 'Dashed line', 'Dotted line']);
  await page.getByTestId('tool-select').click();
  expect(await labels()).toEqual(['Duplicate', 'Delete']);
  await page.getByTestId('tool-eraser').click();
  expect(await labels()).toEqual(['Thin', 'Medium', 'Thick']);
  // A second tap on a covering tool hands the page back to the question and shows no options.
  await page.getByTestId('tool-eraser').click();
  await expect(page.getByTestId('tool-eraser')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('tools-bar').locator('.bt-col')).toHaveCount(1);
});

test('the pen draws in the chosen colour and width; the highlighter in its own colour', async ({ page }) => {
  await open(page);
  await pickTool(page, 'pen');
  await page.getByTestId('ink-1').click();
  await page.getByTestId('size-2').click();
  await page.getByTestId('tools-close').click(); // the pen stays on when the bar is closed
  const at = await freeSpot(page);
  await drag(page, at, { x: at.x + 60, y: at.y + 30 });
  await expect(strokes(page)).toHaveCount(1);
  await expect(strokes(page).first()).toHaveClass(/mb-ink-1/);
  await expect(strokes(page).first()).toHaveAttribute('stroke-width', '5.6');
  await openTools(page);
  await page.getByTestId('tool-hi').click();
  await page.getByTestId('hl-2').click();
  await expect(page.getByTestId('hl-2')).toHaveAttribute('aria-pressed', 'true');
  await drag(page, { x: at.x, y: at.y + 60 }, { x: at.x + 60, y: at.y + 60 });
  await expect(page.getByTestId('box-marks').locator('path.mb-hl-2')).toHaveCount(1);
});

test('shapes: drag to draw the chosen shape with the chosen line style and colour', async ({ page }) => {
  await open(page);
  await pickTool(page, 'shape');
  await page.getByTestId('shape-rectangle').click();
  await page.getByTestId('line-dashed').click();
  const at = await freeSpot(page);
  await drag(page, at, { x: at.x + 90, y: at.y + 50 });
  const rect = strokes(page).first();
  await expect(rect).toHaveAttribute('data-shape', 'rectangle');
  await expect(rect).toHaveClass(/mb-dash-dashed/);
  expect(await rect.evaluate((el) => getComputedStyle(el).strokeDasharray)).not.toBe('none');
  const box = (await rect.boundingBox())!;
  expect(Math.round(box.width)).toBeGreaterThanOrEqual(88);
  for (const kind of ['line', 'arrow', 'circle', 'triangle'] as const) {
    await page.getByTestId(`shape-${kind}`).click();
    await page.getByTestId('line-solid').click();
    await drag(page, { x: at.x, y: at.y + 90 }, { x: at.x + 70, y: at.y + 140 });
    await expect(strokes(page).last()).toHaveAttribute('data-shape', kind);
    await expect(strokes(page).last()).not.toHaveClass(/mb-dash/);
  }
  await expect(strokes(page)).toHaveCount(5);
  // A tap draws nothing.
  await page.mouse.click(at.x + 200, at.y + 20);
  await expect(strokes(page)).toHaveCount(5);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(strokes(page)).toHaveCount(4);
});

test('select: drag a dashed box, move what is inside, resize it, duplicate it, delete it with Backspace', async ({ page }) => {
  await open(page);
  await pickTool(page, 'shape');
  await page.getByTestId('shape-rectangle').click();
  const at = await freeSpot(page);
  await drag(page, at, { x: at.x + 80, y: at.y + 50 });
  await expect(strokes(page)).toHaveCount(1);
  const before = (await strokes(page).first().boundingBox())!;
  await page.getByTestId('tool-select').click();
  await drag(page, { x: at.x - 30, y: at.y - 30 }, { x: at.x + 120, y: at.y + 90 });
  const frame = page.getByTestId('select-frame');
  await expect(frame).toBeVisible();
  await expect(frame).toBeFocused();
  expect(await frame.evaluate((el) => document.querySelectorAll('.bt-h').length)).toBe(8);
  // Move by dragging inside the box: to the left, so the resize below has room to end inside the window.
  await drag(page, { x: at.x + 40, y: at.y + 25 }, { x: at.x - 20, y: at.y + 65 });
  const moved = (await strokes(page).first().boundingBox())!;
  expect(Math.round(moved.x - before.x)).toBe(-60);
  expect(Math.round(moved.y - before.y)).toBe(40);
  // Resize by the bottom right handle: the mark grows.
  const h = (await page.locator('.bt-h[data-h="se"]').boundingBox())!;
  await drag(page, { x: h.x + h.width / 2, y: h.y + h.height / 2 }, { x: h.x + h.width / 2 + 80, y: h.y + h.height / 2 + 80 });
  const grown = (await strokes(page).first().boundingBox())!;
  expect(grown.width).toBeGreaterThan(moved.width * 1.5);
  // Arrow keys move it, plus and minus resize it.
  await frame.focus();
  await page.keyboard.press('ArrowRight');
  const nudged = (await strokes(page).first().boundingBox())!;
  expect(Math.round(nudged.x - grown.x)).toBe(8);
  // Duplicate.
  await page.getByTestId('mini-duplicate').click();
  await expect(strokes(page)).toHaveCount(2);
  // Backspace removes the selection (the copy).
  await frame.focus();
  await page.keyboard.press('Backspace');
  await expect(strokes(page)).toHaveCount(1);
  await expect(frame).toHaveCount(0);
  // Undo brings it back.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(strokes(page)).toHaveCount(2);
});

test('select with taps only: Move then tap the board, Bigger and Smaller', async ({ page }) => {
  await open(page);
  await pickTool(page, 'shape');
  await page.getByTestId('shape-rectangle').click();
  const at = await freeSpot(page);
  await drag(page, at, { x: at.x + 80, y: at.y + 50 });
  await page.getByTestId('tool-select').click();
  await page.getByTestId('tool-select').focus();
  await page.keyboard.press('Control+a');
  for (const id of ['mini-move', 'mini-bigger', 'mini-smaller']) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  const before = (await strokes(page).first().boundingBox())!;
  await page.getByTestId('mini-bigger').click();
  const bigger = (await strokes(page).first().boundingBox())!;
  expect(bigger.width).toBeGreaterThan(before.width);
  await page.getByTestId('mini-smaller').click();
  const same = (await strokes(page).first().boundingBox())!;
  expect(Math.abs(same.width - before.width)).toBeLessThan(2);
  await page.getByTestId('mini-move').click();
  await expect(page.getByTestId('mini-move')).toHaveAttribute('aria-pressed', 'true');
  // One tap on an empty spot of the board: the middle of the mark goes there.
  const target = { x: at.x + 60, y: at.y + 140 };
  await page.mouse.click(target.x, target.y);
  const moved = (await strokes(page).first().boundingBox())!;
  expect(Math.abs(moved.x + moved.width / 2 - target.x)).toBeLessThan(4);
  expect(Math.abs(moved.y + moved.height / 2 - target.y)).toBeLessThan(4);
  await expect(page.getByTestId('mini-move')).toHaveAttribute('aria-pressed', 'false');
});

test('the selection chip stays fully on the board and clickable at the left and right edges', async ({ page }) => {
  await open(page);
  await pickTool(page, 'shape');
  await page.getByTestId('shape-rectangle').click();
  const spot = await freeSpot(page);
  for (const side of ['left', 'right'] as const) {
    // Draw a small mark near the chosen edge with the bar closed (it would cover the left edge), then select everything.
    const pad = await page.evaluate(() => { const r = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect(); return { left: r.left, right: r.right }; });
    const x = side === 'left' ? pad.left + 70 : pad.right - 100;
    await page.locator('[data-testid="tools-close"]:visible, [data-testid="tools-open-dock"][aria-expanded="true"]:visible').first().click();
    await drag(page, { x, y: spot.y }, { x: x + 30, y: spot.y + 24 });
    await openTools(page);
    await page.getByTestId('tool-select').click();
    await page.getByTestId('tool-select').focus();
    await page.keyboard.press('Control+a');
    await expect(page.getByTestId('select-frame')).toBeVisible();
    const inside = await page.evaluate(() => {
      const p = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect();
      return ['mini-move', 'mini-bigger', 'mini-smaller', 'mini-duplicate', 'mini-delete'].map((id) => {
        const b = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return b.left >= p.left && b.right <= p.right;
      });
    });
    expect(inside).toEqual([true, true, true, true, true]);
    // With the tools bar open the chip is never behind it.
    const clear = await page.evaluate(() => {
      const t = document.querySelector('[data-testid="tools-bar"]')!.getBoundingClientRect();
      return ['mini-move', 'mini-bigger', 'mini-smaller', 'mini-duplicate', 'mini-delete'].map((id) => {
        const b = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return b.right <= t.left || b.left >= t.right || b.bottom <= t.top || b.top >= t.bottom;
      });
    });
    expect(clear).toEqual([true, true, true, true, true]);
    // Each is clickable: Bigger really grows the mark, Move can be armed, Delete removes it.
    const before = (await strokes(page).last().boundingBox())!;
    await page.getByTestId('mini-bigger').click();
    expect((await strokes(page).last().boundingBox())!.width).toBeGreaterThan(before.width);
    await page.getByTestId('mini-smaller').click();
    await page.getByTestId('mini-move').click();
    await expect(page.getByTestId('mini-move')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('mini-move').click();
    await page.getByTestId('mini-duplicate').click();
    await expect(strokes(page)).toHaveCount(2);
    await page.getByTestId('mini-delete').click();
    await expect(strokes(page)).toHaveCount(1);
    await page.getByTestId('tool-select').focus();
    await page.keyboard.press('Control+a');
    await page.getByTestId('mini-delete').click();
    await expect(strokes(page)).toHaveCount(0);
    await page.getByTestId('tool-shape').click();
  }
});

test('select: Delete in the bar, and Escape lets go; the keyboard can select everything', async ({ page }) => {
  await open(page);
  await pickTool(page, 'shape');
  const at = await freeSpot(page);
  await drag(page, at, { x: at.x + 80, y: at.y + 50 });
  await page.getByTestId('tool-select').click();
  await expect(page.getByTestId('sel-delete')).toBeDisabled();
  await page.getByTestId('tool-select').focus();
  await page.keyboard.press('Control+a');
  await expect(page.getByTestId('select-frame')).toBeVisible();
  await expect(page.getByTestId('sel-delete')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('select-frame')).toHaveCount(0);
  await page.getByTestId('tool-select').focus();
  await page.keyboard.press('Control+a');
  await page.getByTestId('sel-delete').click();
  await expect(strokes(page)).toHaveCount(0);
});

test('shapes without dragging: tap two points, or press Enter on a shape and use the keys', async ({ page }) => {
  await open(page);
  await pickTool(page, 'shape');
  await page.getByTestId('shape-rectangle').click();
  const at = await freeSpot(page);
  // First tap anchors (a small marker shows), the second places the shape between the two taps.
  await page.mouse.click(at.x, at.y);
  await expect(page.getByTestId('shape-anchor')).toBeVisible();
  await expect(strokes(page)).toHaveCount(0);
  await page.mouse.click(at.x + 100, at.y + 60);
  await expect(page.getByTestId('shape-anchor')).toHaveCount(0);
  await expect(strokes(page)).toHaveCount(1);
  await expect(strokes(page).first()).toHaveAttribute('data-shape', 'rectangle');
  const tapped = (await strokes(page).first().boundingBox())!;
  expect(Math.round(tapped.width)).toBeGreaterThanOrEqual(98);
  // Keyboard: Enter on the Circle button drops a circle, selected, with the frame focused; arrows move it, plus resizes it.
  await page.getByTestId('shape-circle').focus();
  await page.keyboard.press('Enter');
  await expect(strokes(page)).toHaveCount(2);
  await expect(strokes(page).last()).toHaveAttribute('data-shape', 'circle');
  const frame = page.getByTestId('select-frame');
  await expect(frame).toBeFocused();
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  const before = (await strokes(page).last().boundingBox())!;
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  const moved = (await strokes(page).last().boundingBox())!;
  expect(Math.round(moved.x - before.x)).toBe(8);
  expect(Math.round(moved.y - before.y)).toBe(8);
  await page.keyboard.press('+');
  const grown = (await strokes(page).last().boundingBox())!;
  expect(grown.width).toBeGreaterThan(moved.width);
  // The new circle is on the open board, not under the question box.
  const overlap = await page.evaluate(() => {
    const q = document.querySelector('[data-testid="question-box"]')!.getBoundingClientRect();
    const c = document.querySelectorAll('[data-testid="board-strokes"] path.mb-stroke')[1]!.getBoundingClientRect();
    return c.left < q.right && c.right > q.left && c.top < q.bottom && c.bottom > q.top;
  });
  expect(overlap).toBe(false);
});

test('a selection that reaches the controls never takes their clicks', async ({ page }) => {
  await open(page);
  await pickTool(page, 'shape');
  const at = await freeSpot(page);
  await drag(page, at, { x: at.x + 80, y: at.y + 50 });
  await page.getByTestId('tool-select').click();
  await page.getByTestId('tool-select').focus();
  await page.keyboard.press('Control+a');
  // Stretch the selection frame over the whole board (as selecting everything, or enlarging a selection, can), then click a tool.
  await page.evaluate(() => {
    const pad = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect();
    const f = document.querySelector('[data-testid="select-frame"]') as HTMLElement;
    f.style.setProperty('--bt-x', '0px');
    f.style.setProperty('--bt-y', '0px');
    f.style.setProperty('--bt-w', `${pad.width}px`);
    f.style.setProperty('--bt-h', `${pad.height}px`);
  });
  await page.getByTestId('tool-pen').click();
  await expect(page.getByTestId('tool-pen')).toHaveAttribute('aria-pressed', 'true');
});

test('the eraser removes a shape it touches', async ({ page }) => {
  await open(page);
  await pickTool(page, 'shape');
  await page.getByTestId('shape-line').click();
  const at = await freeSpot(page);
  await drag(page, at, { x: at.x + 100, y: at.y });
  await expect(strokes(page)).toHaveCount(1);
  await page.getByTestId('tool-eraser').click();
  await drag(page, { x: at.x + 20, y: at.y }, { x: at.x + 60, y: at.y + 1 });
  await expect(strokes(page)).toHaveCount(0);
});

for (const theme of ['light', 'dark'] as const) {
  test(`axe finds nothing with the bar open on each tool, ${theme}`, async ({ page }) => {
    await open(page, theme);
    await openTools(page);
    for (const id of ['pen', 'hi', 'shape', 'text', 'select', 'eraser']) {
      await page.getByTestId(`tool-${id}`).click();
      if (id === 'select') await page.keyboard.press('Control+a');
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => `${id} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    }
  });
}

test('the bar and the closed button keep clear of the question box and the page does not scroll sideways', async ({ page }) => {
  await open(page);
  await openTools(page);
  await page.getByTestId('tool-shape').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const bar = (await page.getByTestId('tools-bar').boundingBox())!;
  const vp = page.viewportSize()!;
  expect(bar.x).toBeGreaterThanOrEqual(0);
  expect(bar.x + bar.width).toBeLessThanOrEqual(vp.width);
  if (vp.width >= 960) {
    const box = (await page.getByTestId('question-box').boundingBox())!;
    expect(bar.x + bar.width).toBeLessThanOrEqual(box.x + 1);
  }
});
