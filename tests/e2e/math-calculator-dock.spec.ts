import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** The floating calculator at every size (phone 390 x 844, tablet, desktop): fixed, draggable by its handle, movable with the arrow keys, keys can be hidden. Runs in Light and Evening. */
const samples = JSON.parse(readFileSync('content/samples/math-practice.json', 'utf8')) as { pages: Array<{ module: string; activity: string }> };
const route = `/learn/math/${samples.pages.find((p) => p.activity === 'step-builder')!.module}/practice/step-builder`;
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function openCalc(page: Page) {
  await page.goto(route);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
  await page.getByTestId('calc-button').click();
  const panel = page.getByTestId('calc-panel');
  await expect(panel).toBeVisible();
  return panel;
}
const box = async (page: Page) => (await page.getByTestId('calc-panel').boundingBox())!;
type Box = { x: number; y: number; width: number; height: number };
let vw = 390, vh = 844;
test.beforeEach(({ page }) => { const v = page.viewportSize()!; vw = v.width; vh = v.height; });
const inside = (b: Box, w = vw, h = vh) => b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 0.5 && b.y + b.height <= h + 0.5;

test('the calculator is fixed, stays in view when the page scrolls, and the note is gone', async ({ page, browserName, isMobile }) => {
  const panel = await openCalc(page);
  await expect(panel).toHaveCSS('position', 'fixed');
  await expect(panel).not.toContainText('your setup still counts');
  const before = await box(page);
  expect(inside(before)).toBe(true);
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  // Mobile WebKit does not support mouse.wheel (same pattern as signup-popup.spec.ts and game-results.spec.ts);
  // keep mouse.wheel everywhere else and assert actual scroll movement on every engine.
  if (!(browserName === 'webkit' && isMobile)) await page.mouse.wheel(0, 400);
  // The page must actually have scrolled, all the way to its end (a short desktop page may only scroll a few pixels).
  // The page can still grow after the first scroll (late layout on desktop WebKit), so each poll scrolls to the current
  // end again and checks that the viewport really reaches it.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    return window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
  })).toBe(true);
  const after = await box(page);
  expect(after.x).toBe(before.x);
  expect(after.y).toBe(before.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('dragging the handle moves it, keeps it on screen, and does not draw on the board', async ({ page }) => {
  await openCalc(page);
  const before = await box(page);
  const strokes = await page.getByTestId('board-pad').getAttribute('data-strokes');
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const h = (await page.getByTestId('calc-grab').boundingBox())!;
  const sx = h.x + h.width / 2, sy = h.y + h.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx - 80, sy - 120, { steps: 6 });
  await page.mouse.up();
  const moved = await box(page);
  expect(Math.round(before.x - moved.x)).toBe(80);
  expect(Math.round(before.y - moved.y)).toBe(120);
  expect(await page.getByTestId('board-pad').getAttribute('data-strokes')).toBe(strokes);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
  // dragged far past every edge, it stops at the window's edge
  const h2 = (await page.getByTestId('calc-grab').boundingBox())!;
  await page.mouse.move(h2.x + 20, h2.y + 20);
  await page.mouse.down();
  await page.mouse.move(-500, -500, { steps: 4 });
  await page.mouse.up();
  const tl = await box(page);
  expect(tl.x).toBeGreaterThanOrEqual(0);
  expect(tl.y).toBeGreaterThanOrEqual(0);
  const h3 = (await page.getByTestId('calc-grab').boundingBox())!;
  await page.mouse.move(h3.x + 20, h3.y + 20);
  await page.mouse.down();
  await page.mouse.move(2000, 2000, { steps: 4 });
  await page.mouse.up();
  expect(inside(await box(page))).toBe(true);
});

test('arrow keys on the handle move it, Shift moves further, and it cannot leave the window', async ({ page }) => {
  await openCalc(page);
  const grab = page.getByTestId('calc-grab');
  await expect(grab).toHaveAccessibleName('calculator, move with arrow keys');
  await grab.focus();
  const a = await box(page);
  await page.keyboard.press('ArrowLeft');
  const b = await box(page);
  expect(Math.round(a.x - b.x)).toBe(16);
  await page.keyboard.press('Shift+ArrowUp');
  const c = await box(page);
  expect(Math.round(b.y - c.y)).toBe(64);
  for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+ArrowLeft');
  for (let i = 0; i < 20; i++) await page.keyboard.press('Shift+ArrowUp');
  const d = await box(page);
  expect(d.x).toBeGreaterThanOrEqual(0);
  expect(d.y).toBeGreaterThanOrEqual(0);
  expect(inside(d)).toBe(true);
});

test('hide keys leaves the header and display, show keys brings them back, and typing still works', async ({ page }) => {
  await openCalc(page);
  const toggle = page.getByTestId('calc-keys-toggle');
  const full = await box(page);
  await expect(toggle).toHaveText('Hide keys');
  await expect(toggle).not.toHaveAttribute('aria-expanded');
  await toggle.click();
  await expect(toggle).toHaveText('Show keys');
  await expect(page.getByTestId('calc-body')).toBeHidden();
  await expect(page.getByTestId('calc-main')).toBeVisible();
  expect((await box(page)).height).toBeLessThan(full.height - 150);
  await page.keyboard.type('2+3');
  await page.keyboard.press('=');
  await expect(page.getByTestId('calc-main')).toHaveText('5');
  await toggle.click();
  await expect(page.getByTestId('calc-body')).toBeVisible();
  expect(inside(await box(page))).toBe(true);
});

test('the calculator panel is axe clean with the keys shown and hidden', async ({ page }) => {
  await openCalc(page);
  for (const hide of [false, true]) {
    if (hide) await page.getByTestId('calc-keys-toggle').click();
    const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(axe.violations).toEqual([]);
  }
});

test('the position and the hidden keys are kept for the session, and the handle shows focus', async ({ page }) => {
  await openCalc(page);
  const grab = page.getByTestId('calc-grab');
  await grab.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await expect(grab).toBeFocused();
  expect(await grab.evaluate((el) => getComputedStyle(el).outlineStyle !== 'none' && parseFloat(getComputedStyle(el).outlineWidth) > 0)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('calc-keys-toggle')).toBeFocused();
  expect(await page.getByTestId('calc-keys-toggle').evaluate((el) => parseFloat(getComputedStyle(el).outlineWidth) > 0 && getComputedStyle(el).outlineStyle !== 'none')).toBe(true);
  await page.getByTestId('calc-keys-toggle').click();
  const kept = await box(page);
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
  await page.getByTestId('calc-button').click();
  await expect(page.getByTestId('calc-panel')).toBeVisible();
  const again = await box(page);
  expect(Math.abs(again.x - kept.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(again.y - kept.y)).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('calc-keys-toggle')).toHaveText('Show keys');
  await expect(page.getByTestId('calc-body')).toBeHidden();
});

test('turning or resizing the window pulls the calculator back inside', async ({ page }) => {
  await openCalc(page);
  const grab = page.getByTestId('calc-grab');
  await grab.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowRight');
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowDown');
  await page.setViewportSize({ width: 320, height: 560 });
  await expect.poll(async () => inside(await box(page), 320, 560)).toBe(true);
});

test('on a phone the calculator rests just above the bottom dock, never over it or the header, with the keys shown or hidden', async ({ page }) => {
  test.skip(vw >= 640, 'the bottom dock is the phone layout');
  await openCalc(page);
  const dock = (await page.locator('.mb-strip').boundingBox())!;
  const head = (await page.locator('.mb-top').boundingBox())!;
  for (const hide of [false, true]) {
    if (hide) await page.getByTestId('calc-keys-toggle').click();
    const b = await box(page);
    expect(Math.abs(dock.y - (b.y + b.height) - 8)).toBeLessThanOrEqual(1);
    expect(b.y).toBeGreaterThanOrEqual(head.y + head.height);
    await expect(page.getByTestId('calc-main')).toBeVisible();
  }
  const h = (await page.getByTestId('calc-grab').boundingBox())!;
  await page.mouse.move(h.x + 20, h.y + 20);
  await page.mouse.down();
  await page.mouse.move(h.x + 20, vh + 400, { steps: 4 });
  await page.mouse.up();
  const low = await box(page);
  expect(low.y + low.height).toBeLessThanOrEqual(dock.y + 0.5);
  await page.mouse.move(h.x + 20, low.y + 20);
  await page.mouse.down();
  await page.mouse.move(h.x + 20, -400, { steps: 4 });
  await page.mouse.up();
  expect((await box(page)).y).toBeGreaterThanOrEqual(head.y + head.height);
});

test('Escape closes the calculator and returns focus to its button; the close button does too', async ({ page }) => {
  await openCalc(page);
  await page.getByTestId('calc-keys-toggle').focus();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('calc-panel')).toHaveCount(0);
  await expect(page.getByTestId('calc-button')).toBeFocused();
  await page.getByTestId('calc-button').click();
  await page.getByRole('button', { name: 'close the calculator' }).click();
  await expect(page.getByTestId('calc-panel')).toHaveCount(0);
  await expect(page.getByTestId('calc-button')).toBeFocused();
});

test('a tap on the handle without dragging stores nothing, and the calculator keeps following the tools', async ({ page }) => {
  await openCalc(page);
  const h = (await page.getByTestId('calc-grab').boundingBox())!;
  await page.mouse.move(h.x + 20, h.y + 20);
  await page.mouse.down();
  await page.mouse.up();
  expect(await page.evaluate(() => window.sessionStorage.getItem('cueory.calc.pos'))).toBeNull();
  await page.getByTestId('calc-keys-toggle').click();
  expect(await page.evaluate(() => window.sessionStorage.getItem('cueory.calc.pos'))).toBeNull();
  const h2 = (await page.getByTestId('calc-grab').boundingBox())!;
  await page.mouse.move(h2.x + 20, h2.y + 20);
  await page.mouse.down();
  await page.mouse.move(h2.x - 10, h2.y - 10, { steps: 3 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.sessionStorage.getItem('cueory.calc.pos'))).not.toBeNull();
});

/** The fixed tools along the bottom (phone dock, tablet strip and More pill, desktop tools row) that are on screen. */
async function toolRects(page: Page) {
  return page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('.mb-strip, .mb-more, .mb-dock-l'))
    .filter((el) => getComputedStyle(el).display !== 'none')
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })));
}
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('dragged to every corner, the calculator never covers the writing tools or the header', async ({ page }) => {
  await openCalc(page);
  const tools = await toolRects(page);
  const head = (await page.locator('.mb-top').boundingBox())!;
  expect(tools.length).toBeGreaterThan(0);
  for (const [tx, ty] of [[-2000, 2000], [2000, 2000], [-2000, -2000], [2000, -2000]]) {
    const h = (await page.getByTestId('calc-grab').boundingBox())!;
    await page.mouse.move(h.x + 20, h.y + 20);
    await page.mouse.down();
    await page.mouse.move(h.x + 20 + tx, h.y + 20 + ty, { steps: 4 });
    await page.mouse.up();
    const b = await box(page);
    expect(inside(b)).toBe(true);
    for (const t of tools) expect(overlaps(b, t), `over a tool at ${JSON.stringify(t)} with ${JSON.stringify(b)}`).toBe(false);
    expect(b.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
  }
});

test('at 360 px wide the calculator fits above the dock', async ({ page }) => {
  test.skip(vw >= 640, 'the narrow phone case');
  await page.setViewportSize({ width: 360, height: 740 });
  vw = 360; vh = 740;
  await openCalc(page);
  const dock = (await page.locator('.mb-strip').boundingBox())!;
  const b = await box(page);
  expect(inside(b, 360, 740)).toBe(true);
  expect(b.y + b.height).toBeLessThanOrEqual(dock.y + 0.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('in a short window at 32 px root text the keys scroll inside the panel and every key stays reachable', async ({ page }) => {
  test.skip(vw >= 640, 'the short phone case');
  await page.setViewportSize({ width: 844, height: 390 });
  vw = 844; vh = 390;
  await page.addInitScript(() => { document.documentElement.style.fontSize = '32px'; });
  await openCalc(page);
  const b = await box(page);
  expect(inside(b, 844, 390)).toBe(true);
  const dock = await page.locator('.mb-strip').boundingBox();
  if (dock) expect(b.y + b.height).toBeLessThanOrEqual(dock.y + 0.5);
  const body = page.getByTestId('calc-body');
  expect(await body.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
  const equals = page.getByRole('button', { name: 'equals' });
  await equals.scrollIntoViewIfNeeded();
  await expect(equals).toBeVisible();
  const eq = (await equals.boundingBox())!;
  const pb = await box(page);
  expect(eq.y + eq.height).toBeLessThanOrEqual(pb.y + pb.height + 0.5);
  await expect(page.getByTestId('calc-main')).toBeVisible();
  await page.getByRole('button', { name: '7', exact: true }).click();
  await expect(page.getByTestId('calc-main')).toHaveText('7');
});
