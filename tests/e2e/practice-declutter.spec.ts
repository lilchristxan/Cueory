import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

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

const screens: Array<{ name: string; route: string; row: string; mock?: boolean }> = [
  ...mathRoutes.map((route) => ({ name: route, route, row: '.mb-choicerow' })),
  { name: questionsRoute, route: questionsRoute, row: '.choice-text >> xpath=ancestor::label/..', mock: true },
  { name: fillInRoute, route: fillInRoute, row: '.choice-text >> xpath=ancestor::label/..' },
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
const TOOL_SELECTOR = '.mb-strip, .mb-more, .mb-dock-l, .mb-dock-tach-btn, .mb-palette';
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
      await open(page, { name: route, route, row: '.mb-choicerow' });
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
        for (const label of ['hide the tools for a clean board', 'calculator', 'close practice']) {
          await expect(page.locator('header.mb-top').getByRole(label === 'close practice' ? 'link' : 'button', { name: label })).toBeVisible();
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
      const hide = menu.getByRole('button', { name: 'hide the tools' });
      const close = menu.getByRole('link', { name: 'close practice' });
      await expect(hide).toBeVisible();
      await expect(close).toBeVisible();
      for (const item of [hide, close]) {
        const box = (await item.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(43.5);
        expect(box.height).toBeGreaterThanOrEqual(43.5);
      }
      await page.keyboard.press('Tab');
      await expect(hide).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();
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
      await page.getByTestId('practice-more-list').getByRole('button', { name: 'hide the tools' }).tap();
      await expect(page.getByTestId('board-root')).toHaveAttribute('data-focus', 'true');
      await expect(more).toHaveAttribute('aria-expanded', 'false');
      await more.tap();
      await page.getByTestId('practice-more-list').getByRole('button', { name: 'show the tools' }).tap();
      await expect(page.getByTestId('board-root')).toHaveAttribute('data-focus', 'false');
      await more.tap();
      await expect(page.getByTestId('practice-more-list').getByRole('link', { name: 'close practice' })).toHaveAttribute('href', /\/learn\/math/);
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
