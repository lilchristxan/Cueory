import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { sizeOf } from './projects';
import { pickTool } from './board-tools';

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
  for (const id of ['eraser', 'hi'] as const) {
    await pickTool(page, id); // the covering tool is on: still no pop-up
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
      // Desktop Safari and Firefox have no Touch constructor ("Illegal constructor"), so the event is a plain
      // cancelable touchstart carrying the one field the page reads: its list of touches.
      const e = new Event('touchstart', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'touches', { value: [{ identifier: 1, target: pad, clientX: x, clientY: 300 }] });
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

/** Synthetic touch pointers on the pad (the browser cannot send two real touches here). */
async function touch(page: Page, type: string, id: number, x: number, y: number) {
  await page.getByTestId('board-pad').evaluate((el, a) => {
    el.dispatchEvent(new PointerEvent(a.type, { bubbles: true, cancelable: true, pointerId: a.id, pointerType: 'touch', pressure: 0.5, isPrimary: a.id === 1, button: 0, buttons: a.type === 'pointerup' ? 0 : 1, clientX: a.x, clientY: a.y }));
  }, { type, id, x, y });
}

test('one finger draws, and a two-finger drag scrolls the page instead (the stroke is dropped)', async ({ page }) => {
  await open(page);
  const strokes = page.getByTestId('board-strokes').locator('path.mb-stroke');
  const w = page.viewportSize()!.width;
  const x = Math.round(w / 2);
  await touch(page, 'pointerdown', 1, x, 300);
  await touch(page, 'pointermove', 1, x + 40, 330);
  await touch(page, 'pointerup', 1, x + 40, 330);
  await expect(strokes).toHaveCount(1);
  const top = await page.evaluate(() => window.scrollY);
  await touch(page, 'pointerdown', 1, x, 500);
  await touch(page, 'pointerdown', 2, x + 60, 500);
  for (let step = 1; step <= 5; step += 1) {
    await touch(page, 'pointermove', 1, x, 500 - step * 40);
    await touch(page, 'pointermove', 2, x + 60, 500 - step * 40);
  }
  await touch(page, 'pointerup', 1, x, 300);
  await touch(page, 'pointerup', 2, x + 60, 300);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(top + 100);
  await expect(strokes).toHaveCount(1); // the first stroke stays; the one a second finger interrupted is gone
});

test('a stroke that starts in the edge zone still draws, and its touchstart (the back swipe) is cancelled', async ({ page }) => {
  await open(page);
  const strokes = page.getByTestId('board-strokes').locator('path.mb-stroke');
  const prevented = await page.getByTestId('board-pad').evaluate((el) => {
    // A plain cancelable touchstart with a touches list: desktop Safari and Firefox cannot construct a Touch.
    const start = (touches: { identifier: number; clientX: number; clientY: number }[]) => {
      const event = new Event('touchstart', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: touches.map((t) => ({ ...t, target: el })) });
      el.dispatchEvent(event);
      return event;
    };
    const e = start([{ identifier: 1, clientX: 4, clientY: 300 }]);
    const e2 = start([{ identifier: 1, clientX: 4, clientY: 300 }, { identifier: 2, clientX: 60, clientY: 300 }]);
    return { one: e.defaultPrevented, two: e2.defaultPrevented };
  });
  expect(prevented).toEqual({ one: true, two: false });
  await touch(page, 'pointerdown', 1, 4, 300);
  await touch(page, 'pointermove', 1, 40, 330);
  await touch(page, 'pointermove', 1, 90, 340);
  await touch(page, 'pointerup', 1, 90, 340);
  await expect(strokes).toHaveCount(1);
});
