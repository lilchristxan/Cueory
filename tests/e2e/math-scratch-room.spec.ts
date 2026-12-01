import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { sizeOf } from './projects';

const pages = (JSON.parse(readFileSync('content/samples/math-practice.json', 'utf8')) as { pages: Array<{ module: string; activity: string }> }).pages;

/** Step-builder question page: blank writing area, room to write, one-line formula, no edge-swipe navigation. */
const ROUTE = '/learn/math/math-refresh/practice/step-builder';

async function open(page: Page) {
  await page.goto(ROUTE);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
  await expect(page.getByTestId('board-root')).toBeVisible();
}

test('the writing area opens blank, and no pop-up hint ever covers it', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('board-seed')).toHaveCount(0);
  await expect(page.getByTestId('board-pad')).toHaveAttribute('data-strokes', '0');
  await expect(page.getByTestId('board-strokes').locator('path.mb-stroke')).toHaveCount(0);
  for (const name of [/^eraser/, /^highlighter/]) {
    await page.getByRole('button', { name }).first().click(); // the covering tool is on: still no pop-up
    await expect(page.getByTestId('board-hint')).toHaveCount(0);
  }
  await expect(page.getByTestId('board-hint')).toHaveCount(0);
  await expect(page.getByText(/tap the (tool again|pointer) to answer/)).toHaveCount(0);
});

test('there is scrollable room to write under the question, clear of the toolbar, with no sideways scroll', async ({ page }) => {
  await open(page);
  const m = await page.evaluate(() => {
    const box = document.querySelector('.mb-box')!.getBoundingClientRect();
    const surface = document.querySelector('.mb-surface')!.getBoundingClientRect();
    return { writeRoom: surface.bottom + window.scrollY - (box.bottom + window.scrollY), view: window.innerHeight, doc: document.documentElement.scrollWidth, win: window.innerWidth };
  });
  expect(m.writeRoom).toBeGreaterThan(m.view * 0.5);
  expect(m.doc).toBeLessThanOrEqual(m.win);
});

test('the one-step formula (given x factor = answer, and the unit) shares one line and does not scroll sideways', async ({ page }, info) => {
  await open(page);
  await page.getByTestId('tray-r1').or(page.locator('[data-testid^="tray-"]').first()).first().click();
  const tops = await page.getByTestId('step-bench').evaluate((el) => [...el.children].map((c) => { const r = c.getBoundingClientRect(); return { top: Math.round(r.top + r.height / 2), h: r.height, w: r.width, right: r.right }; }));
  const centre = tops[0].top;
  for (const t of tops) expect(Math.abs(t.top - centre)).toBeLessThanOrEqual(6);
  const unit = page.getByTestId('step-unit');
  const ub = (await unit.boundingBox())!;
  expect(ub.height).toBeGreaterThanOrEqual(44);
  expect(ub.width).toBeGreaterThanOrEqual(44);
  const ab = (await page.getByTestId('step-answer').boundingBox())!;
  expect(ab.height).toBeGreaterThanOrEqual(44);
  expect(ab.width).toBeGreaterThanOrEqual(44);
  const over = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
  expect(over.doc).toBeLessThanOrEqual(over.win);
  if (sizeOf(info) === 'phone') expect(Math.max(...tops.map((t) => t.right))).toBeLessThanOrEqual(390);
});

test('the board stops the browser swiping back or forward while writing', async ({ page }) => {
  await open(page);
  const css = await page.evaluate(() => {
    const pad = getComputedStyle(document.querySelector('[data-testid="board-pad"]')!);
    return { touch: pad.touchAction, overscroll: pad.overscrollBehavior, html: getComputedStyle(document.documentElement).overscrollBehavior, body: getComputedStyle(document.body).overscrollBehavior };
  });
  expect(css.touch).toBe('none');
  expect(css.overscroll).toContain('none');
  expect(css.html).toContain('none');
  expect(css.body).toContain('none');
  const result = await page.evaluate(() => {
    const pad = document.querySelector('[data-testid="board-pad"]')!;
    const fire = (x: number) => {
      const t = new Touch({ identifier: 1, target: pad, clientX: x, clientY: 300 });
      const e = new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] });
      pad.dispatchEvent(e);
      return e.defaultPrevented;
    };
    return { left: fire(4), right: fire(document.documentElement.clientWidth - 4), middle: fire(document.documentElement.clientWidth / 2) };
  });
  expect(result.left).toBe(true);
  expect(result.right).toBe(true);
  expect(result.middle).toBe(false);
});

for (const { module, activity } of pages) {
  test(`/learn/math/${module}/practice/${activity}: the board has no pre-written marks on load`, async ({ page }) => {
    await page.goto(`/learn/math/${module}/practice/${activity}`);
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
    await expect(page.getByTestId('board-root')).toBeVisible();
    await expect(page.getByTestId('board-pad')).toHaveAttribute('data-strokes', '0');
    await expect(page.getByTestId('board-seed')).toHaveCount(0);
    await expect(page.getByTestId('board-strokes').locator('path')).toHaveCount(0);
    await expect(page.getByTestId('box-marks').locator('path')).toHaveCount(0);
  });
}
