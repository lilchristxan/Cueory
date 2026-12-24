import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { toggleTools } from './board-tools';

/**
 * Practice declutter (design audit findings 2 and 3, Dec 2026).
 * A. The floating board tools never cover an answer choice: every choice can be scrolled fully into view with no part
 *    under the toolbar, by scrolling and by keyboard focus, on the practice, questions and fill-in screens.
 * B. On a phone the practice top bar shows at most three controls (plus the logo); the rest is in one "more" menu that
 *    works by touch and keyboard. Tablet and desktop keep every control in the row.
 * The Playwright projects supply the three sizes (phone 390 x 844, tablet 820 x 1180, desktop 1440 x 900).
 */
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
const mathRoutes = [
  '/learn/math/math-refresh/practice/quiz',
  '/learn/math/math-refresh/practice/is-this-safe',
];
const questionsRoute = '/learn/study-skills/questions';
const fillInRoute = '/learn/study-skills/fill-in';
const dataRoute = '**/learn/study-skills/questions/study-skills-01.json';
const samples = {
  status: 'sample',
  items: [{
    id: 'sample-one', status: 'sample', type: 'single', stem: '[sample question 1]',
    choices: [
      { id: 'a', text: '[sample choice A]' }, { id: 'b', text: '[sample choice B]' },
      { id: 'c', text: '[sample choice C]' }, { id: 'd', text: '[sample choice D]' },
    ],
    key: ['a'], rationales: { a: '[ra]', b: '[rb]', c: '[rc]', d: '[rd]' },
  }],
};

const screens: Array<{ name: string; route: string; row: string; action: string; mock?: boolean }> = [
  ...mathRoutes.map((route) => ({ name: route, route, row: '.mb-choicerow', action: '[data-testid="primary-action"]' })),
  { name: questionsRoute, route: questionsRoute, row: '.choice-text >> xpath=ancestor::label/..', action: 'role=button[name="Check"]', mock: true },
  { name: fillInRoute, route: fillInRoute, row: '.choice-text >> xpath=ancestor::label/..', action: 'role=button[name="Check"]' },
];

async function open(page: Page, screen: (typeof screens)[number]) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch { /* optional storage */ }
  });
  if (screen.mock) await page.route(dataRoute, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(samples) }));
  await page.goto(screen.route);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
  await expect(page.getByTestId('board-root')).toBeVisible();
  await expect(page.getByTestId('board-pad')).toBeAttached();
  await expect(page.locator(screen.row).first()).toBeVisible();
}

/** Visible, fixed-position board tools in window coordinates (the toolbar, the second row and the tachyyy button). */
const TOOL_SELECTOR = '.mb-strip, .mb-more, .mb-dock-l, .mb-dock-tach-btn, .mb-palette, .mb-moretools-pop';
const PHONE = 640;
function toolRects(page: Page) {
  return page.evaluate((selector) => Array.from(document.querySelectorAll<HTMLElement>(selector))
    .map((el) => ({ name: el.className, r: el.getBoundingClientRect(), shown: el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' }))
    .filter((t) => t.shown && t.r.width > 0 && t.r.height > 0)
    .map((t) => ({ name: t.name, left: t.r.left, right: t.r.right, top: t.r.top, bottom: t.r.bottom })), TOOL_SELECTOR);
}

async function coveredBy(page: Page, row: ReturnType<Page['locator']>): Promise<string[]> {
  const box = await row.boundingBox();
  expect(box).not.toBeNull();
  const tools = await toolRects(page);
  return tools
    .filter((t) => box!.x < t.right && box!.x + box!.width > t.left && box!.y < t.bottom && box!.y + box!.height > t.top)
    .map((t) => t.name);
}

for (const screen of screens) {
  test.describe(`${screen.name}: the board tools never cover an answer`, () => {
    test('every choice scrolls fully into view clear of the toolbar', async ({ page }) => {
      await open(page, screen);
      const rows = page.locator(screen.row);
      const count = await rows.count();
      expect(count).toBeGreaterThanOrEqual(3);
      for (let i = 0; i < count; i++) {
        await rows.nth(i).evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }));
        const view = page.viewportSize()!;
        const box = (await rows.nth(i).boundingBox())!;
        expect(box.y, `choice ${i + 1} is inside the window (top)`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `choice ${i + 1} is inside the window (bottom)`).toBeLessThanOrEqual(view.height);
        expect(await coveredBy(page, rows.nth(i)), `choice ${i + 1} is under no board tool`).toEqual([]);
      }
    });

    test('a choice that takes keyboard focus is not left under the toolbar', async ({ page }) => {
      await open(page, screen);
      const rows = page.locator(screen.row);
      const count = await rows.count();
      // Start with the last choice just peeking in at the bottom edge of the window (the spot the toolbar floats over).
      await rows.nth(count - 1).evaluate((el) => {
        const r = el.getBoundingClientRect();
        window.scrollBy(0, r.top - (window.innerHeight - 20));
      });
      const target = rows.nth(count - 1).locator('input, button').first();
      await target.focus();
      await expect(target).toBeFocused();
      expect(await coveredBy(page, rows.nth(count - 1)), 'the last choice, focused by keyboard, is under no board tool').toEqual([]);
    });

    test('phone: at first view nothing but the solid dock sits over an answer; the dock is one row; the last answer and the check button clear it', async ({ page }) => {
      test.skip(page.viewportSize()!.width >= PHONE, 'the solid dock is the phone layout');
      await open(page, screen);
      await page.evaluate(() => window.scrollTo(0, 0));
      const dock = page.locator('.mb-strip');
      await expect(dock).toBeVisible();
      const d = (await dock.boundingBox())!;
      const view = page.viewportSize()!;
      expect(d.x).toBeLessThanOrEqual(0.5);
      expect(d.width).toBeGreaterThanOrEqual(view.width - 0.5);
      expect(d.y + d.height).toBeGreaterThanOrEqual(view.height - 0.5);
      const bg = await dock.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg, 'the dock is opaque').not.toMatch(/rgba\(.*,\s*0?\.\d+\)$/);
      expect(bg).not.toBe('rgba(0, 0, 0, 0)');
      // One row of 44 px buttons, and the popover is closed.
      const buttons = await dock.locator('button:visible').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, w: r.width, h: r.height, label: el.getAttribute('aria-label') }; }));
      expect(buttons.length).toBeGreaterThanOrEqual(4); // the drawing tools button, paper, undo, More tools
      expect(Math.max(...buttons.map((b) => b.top)) - Math.min(...buttons.map((b) => b.top)), 'the dock is a single row').toBeLessThanOrEqual(1);
      for (const b of buttons) { expect(b.w, b.label ?? '').toBeGreaterThanOrEqual(43.5); expect(b.h, b.label ?? '').toBeGreaterThanOrEqual(43.5); }
      expect(buttons.map((b) => b.label)).toContain('More tools');
      await expect(page.getByTestId('more-tools-pop')).toHaveCount(0);
      // No other floating tool (the redo and zoom pill, the timer button) is drawn.
      const others = (await toolRects(page)).filter((t) => !t.name.includes('mb-strip'));
      expect(others).toEqual([]);
      // Any answer that shows at first view is covered by nothing but the dock.
      const rows = page.locator(screen.row);
      for (let i = 0; i < (await rows.count()); i++) {
        const box = (await rows.nth(i).boundingBox())!;
        for (const t of others) expect(box.y + box.height <= t.top || box.y >= t.bottom || box.x + box.width <= t.left || box.x >= t.right).toBe(true);
      }
      // At the end of the page the last answer sits fully above the dock, and so does the check button.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const last = (await rows.nth((await rows.count()) - 1).boundingBox())!;
      expect(last.y + last.height, 'the last answer is fully above the dock').toBeLessThanOrEqual(d.y + 0.5);
      if (screen.action) {
        const act = page.locator(screen.action).first();
        await act.scrollIntoViewIfNeeded();
        const a = (await act.boundingBox())!;
        expect(a.y + a.height, 'the check button is fully above the dock').toBeLessThanOrEqual(d.y + 0.5);
      }
    });

    test('phone: More tools opens by keyboard, holds redo, zoom and clear, Escape closes it and focus returns; a tap outside closes it', async ({ page }) => {
      test.skip(page.viewportSize()!.width >= PHONE, 'the solid dock is the phone layout');
      await open(page, screen);
      const more = page.getByTestId('more-tools');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await more.focus();
      await page.keyboard.press('Enter');
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      const pop = page.getByTestId('more-tools-pop');
      await expect(pop).toBeVisible();
      for (const name of ['Redo', 'Zoom out: more room to write', 'Zoom in', 'Wipe the board clean']) {
        const item = pop.getByRole('button', { name, exact: true });
        await expect(item).toBeVisible();
        const box = (await item.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(43.5);
        expect(box.height).toBeGreaterThanOrEqual(43.5);
      }
      const dockTop = (await page.locator('.mb-strip').boundingBox())!.y;
      const p = (await pop.boundingBox())!;
      expect(p.y + p.height, 'the popover sits above the dock').toBeLessThanOrEqual(dockTop);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + p.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      await page.keyboard.press('Tab');
      await expect(pop.getByRole('button').first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(pop).toHaveCount(0);
      await expect(more).toBeFocused();
      await more.tap();
      await expect(pop).toBeVisible();
      await page.getByTestId('board-root').click({ position: { x: 5, y: 150 } });
      await expect(pop).toHaveCount(0);
      await expect(more).toHaveAttribute('aria-expanded', 'false');
    });

    test('phone: the tools hide the whole dock, and a 360 px phone keeps one row with no sideways scroll', async ({ page }) => {
      test.skip(page.viewportSize()!.width >= PHONE, 'the solid dock is the phone layout');
      await page.setViewportSize({ width: 360, height: 780 });
      await open(page, screen);
      const dock = page.locator('.mb-strip');
      const buttons = await dock.locator('button:visible').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, right: r.right }; }));
      expect(Math.max(...buttons.map((b) => b.top)) - Math.min(...buttons.map((b) => b.top))).toBeLessThanOrEqual(1);
      expect(Math.min(...buttons.map((b) => b.left))).toBeGreaterThanOrEqual(0);
      expect(Math.max(...buttons.map((b) => b.right))).toBeLessThanOrEqual(360);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      // Hide the tools: the dock is gone (the More menu's item on a phone).
      await toggleTools(page);
      await expect(dock).toHaveCount(0);
      await expect(page.getByTestId('more-tools')).toHaveCount(0);
    });

    test('no sideways scroll, and axe passes', async ({ page }) => {
      await open(page, screen);
      const overflow = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth, body: document.body.scrollWidth }));
      expect(overflow.doc).toBeLessThanOrEqual(overflow.win);
      expect(overflow.body).toBeLessThanOrEqual(overflow.win);
      const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  });
}

/** The visible, interactive controls of the practice top bar (the logo link is not counted). */
function headerControls(page: Page) {
  return page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('header.mb-top a[href], header.mb-top button'))
    .filter((el) => !el.classList.contains('mb-logo') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
    .map((el) => el.getAttribute('aria-label') ?? el.textContent ?? ''));
}

for (const route of mathRoutes) {
  test.describe(`${route}: the practice top bar`, () => {
    test.beforeEach(async ({ page }) => {
      await open(page, { name: route, route, row: '.mb-choicerow', action: '' });
    });

    test('phone: at most three controls and the logo; tablet and desktop: the whole row, one line', async ({ page }, info) => {
      const controls = await headerControls(page);
      const phone = page.viewportSize()!.width < 640;
      const more = page.getByTestId('practice-more');
      if (phone) {
        expect(controls.length, `phone controls: ${controls.join(', ')}`).toBeLessThanOrEqual(3);
        await expect(more).toBeVisible();
        await expect(page.locator('header.mb-top .mb-logo')).toBeVisible();
      } else {
        await expect(more).toBeHidden();
        for (const label of ['hide the tools for a clean board', 'calculator', 'Close practice']) {
          await expect(page.locator('header.mb-top').getByRole(label === 'Close practice' ? 'link' : 'button', { name: label })).toBeVisible();
        }
        const tops = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>('header.mb-top a, header.mb-top button'))
          .filter((el) => el.getClientRects().length > 0).map((el) => Math.round(el.getBoundingClientRect().top)));
        expect(Math.max(...tops) - Math.min(...tops), 'the top bar stays on one line').toBeLessThanOrEqual(12);
      }
      void info;
    });

    test('phone: the menu opens by keyboard, reaches every control, Escape closes it and focus returns', async ({ page }) => {
      test.skip(page.viewportSize()!.width >= 640, 'the menu is the phone top bar');
      const more = page.getByTestId('practice-more');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await more.focus();
      await page.keyboard.press('Enter');
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      const menu = page.getByTestId('practice-more-list');
      await expect(menu).toBeVisible();
      const hide = menu.getByRole('button', { name: 'Hide the tools' });
      const close = menu.getByRole('link', { name: 'Close practice' });
      await expect(hide).toBeVisible();
      await expect(close).toBeVisible();
      // Some practice pages also carry a full screen item (between hide and close) where the browser supports it.
      const fullscreen = menu.getByTestId('practice-more-fullscreen');
      const hasFullscreen = (await fullscreen.count()) > 0;
      const stops = hasFullscreen ? [hide, fullscreen, close] : [hide, close];
      expect(await menu.locator('button, a').count(), 'the menu has no stop the walk does not know').toBe(stops.length);
      for (const item of stops) {
        const box = (await item.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(43.5);
        expect(box.height).toBeGreaterThanOrEqual(43.5);
      }
      for (const item of stops) {
        await page.keyboard.press('Tab');
        await expect(item).toBeFocused();
      }
      await page.keyboard.press('Escape');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await expect(menu).toBeHidden();
      await expect(more).toBeFocused();
    });

    test('phone: the menu works by touch: hide and show the tools, and the close link goes to the course', async ({ page }) => {
      test.skip(page.viewportSize()!.width >= 640, 'the menu is the phone top bar');
      const more = page.getByTestId('practice-more');
      await more.tap();
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      await page.getByTestId('practice-more-list').getByRole('button', { name: 'Hide the tools' }).tap();
      await expect(page.getByTestId('board-root')).toHaveAttribute('data-focus', 'true');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await more.tap();
      await page.getByTestId('practice-more-list').getByRole('button', { name: 'Show the tools' }).tap();
      await expect(page.getByTestId('board-root')).toHaveAttribute('data-focus', 'false');
      await more.tap();
      await expect(page.getByTestId('practice-more-list').getByRole('link', { name: 'Close practice' })).toHaveAttribute('href', /\/learn\/math/);
      // A tap outside closes it.
      await page.getByTestId('board-root').click({ position: { x: 5, y: 400 } });
      await expect(more).toHaveAttribute('aria-expanded', 'false');
    });

    test('phone: the open menu passes axe and does not scroll sideways', async ({ page }) => {
      test.skip(page.viewportSize()!.width >= 640, 'the menu is the phone top bar');
      await page.getByTestId('practice-more').tap();
      await expect(page.getByTestId('practice-more-list')).toBeVisible();
      const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });
}
