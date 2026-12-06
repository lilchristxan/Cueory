import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { toggleRace, toggleTools } from './board-tools';

/**
 * Follow-up to the practice declutter (independent review): the More dots are as heavy and as contrasting as the other dock
 * icons; with the tools hidden the phone keeps no empty strip for the dock; the dock steps aside while a text field has
 * focus; a board tap closes the More tools popover; and the study pages' top bar matches the practice pages on a phone.
 * The Playwright projects supply phone 390 x 844 (Light and Evening), tablet 820 x 1180 and desktop 1440 x 900.
 */
const PHONE = 640;
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];
const quizRoute = '/learn/math/math-refresh/practice/quiz';
const questionsRoute = '/learn/study-skills/questions';
const fillInRoute = '/learn/study-skills/fill-in';
const dataRoute = '**/learn/study-skills/questions/study-skills-01.json';
const samples = {
  status: 'sample',
  items: [{
    id: 'sample-one', status: 'sample', type: 'single', stem: '[sample question 1]',
    choices: [{ id: 'a', text: '[sample choice A]' }, { id: 'b', text: '[sample choice B]' }, { id: 'c', text: '[sample choice C]' }],
    key: ['a'], rationales: { a: '[ra]', b: '[rb]', c: '[rc]' },
  }],
};

async function open(page: Page, route: string) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch { /* optional storage */ }
  });
  if (route === questionsRoute) await page.route(dataRoute, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(samples) }));
  await page.goto(route);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
  await expect(page.getByTestId('board-root')).toBeVisible();
  await expect(page.getByTestId('board-pad')).toBeAttached();
}
const isPhone = (page: Page) => page.viewportSize()!.width < PHONE;

/** WCAG contrast ratio between two rgb() strings. */
function contrastOf(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map(Number).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

for (const route of [quizRoute, questionsRoute]) {
  test.describe(`${route}: phone dock follow-ups`, () => {
    test.beforeEach(async ({ page }) => { test.skip(!isPhone(page), 'the dock is the phone layout'); await open(page, route); });

    test('a tap on the board closes the More tools popover', async ({ page }) => {
      const more = page.getByTestId('more-tools');
      await more.tap();
      await expect(page.getByTestId('more-tools-pop')).toBeVisible();
      await page.getByTestId('board-pad').evaluate((pad) => pad.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: 3, clientY: 300 })));
      await expect(page.getByTestId('more-tools-pop')).toHaveCount(0);
      await expect(more).toHaveAttribute('aria-expanded', 'false');
    });

    test('the dock takes the whole bottom padding only while it is there: hidden tools leave no empty strip', async ({ page }) => {
      const pads = () => page.evaluate(() => ({ body: getComputedStyle(document.body).paddingBottom, scroll: getComputedStyle(document.documentElement).scrollPaddingBottom }));
      const shown = await pads();
      expect(parseFloat(shown.body)).toBeGreaterThanOrEqual(56);
      await toggleTools(page);
      await expect(page.getByTestId('board-root')).toHaveAttribute('data-focus', 'true');
      await expect(page.locator('.mb-strip')).toHaveCount(0);
      const hidden = await pads();
      expect(parseFloat(hidden.body)).toBe(0);
      expect(parseFloat(hidden.scroll) || 0).toBe(0);
      await toggleTools(page);
      expect(parseFloat((await pads()).body)).toBeGreaterThanOrEqual(56);
    });

    test('the More dots are as heavy as the other dock icons and clear 3:1 against the dock', async ({ page }) => {
      const m = await page.getByTestId('more-tools').evaluate((button) => {
        const dock = button.closest('.mb-strip')!;
        const dots = button.querySelector('svg')!;
        const other = dock.querySelector('button[aria-label="undo"] svg')!;
        const px = (svg: Element) => parseFloat(getComputedStyle(svg.querySelector('path')!).strokeWidth) * (svg.getBoundingClientRect().width / 24);
        return { ink: getComputedStyle(button).color, bg: getComputedStyle(dock).backgroundColor, dots: px(dots), line: px(other) };
      });
      expect(contrastOf(m.ink, m.bg)).toBeGreaterThanOrEqual(3);
      expect(m.dots, 'a dot is at least as wide as the other icons\' line').toBeGreaterThanOrEqual(m.line * 1.6);
      expect(m.dots).toBeGreaterThanOrEqual(3);
    });
  });
}

test.describe('the dock steps aside while a text field has focus', () => {
  test.beforeEach(async ({ page }) => { test.skip(!isPhone(page), 'the dock is the phone layout'); });

  /** A stroke starting on the writing surface (the pad listens for pointer events; this is the same event a pen or finger sends). */
  const startStroke = (page: Page) => page.getByTestId('board-pad').evaluate((pad) => {
    const init = { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons: 1, pointerId: 7, clientX: 3, clientY: 300 };
    pad.dispatchEvent(new PointerEvent('pointerdown', init));
    pad.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
  });

  test('fill-in "type instead": the dock hides in the field, comes back when a stroke starts and (separately) after Tab, in a sane order', async ({ page }) => {
    await open(page, fillInRoute);
    const dock = page.locator('.mb-strip');
    await expect(dock).toBeVisible();
    await page.getByRole('button', { name: 'type instead' }).click();
    const field = page.getByRole('textbox').first();
    await field.focus();
    await expect(field).toBeFocused();
    await expect(dock).toBeHidden();
    // Drawing hands the focus back: the field blurs and the dock returns.
    await startStroke(page);
    await expect(field).not.toBeFocused();
    await expect(dock).toBeVisible();
    // By keyboard: Tab from the field walks on through the question, and the dock is back before focus gets to it, so every tool is reached in order.
    await field.focus();
    await expect(dock).toBeHidden();
    const order: string[] = [];
    for (let i = 0; i < 25 && !order.includes('More tools'); i++) {
      await page.keyboard.press('Tab');
      const label = await page.evaluate(() => document.activeElement?.closest('.mb-strip') ? (document.activeElement.getAttribute('aria-label') ?? '') : '');
      if (label) order.push(label);
    }
    expect(order.map((l) => l.replace(/^change color:.*/, 'color').replace(/^paper:.*/, 'paper'))).toEqual(['marker', 'highlighter', 'eraser', 'color', 'paper', 'undo', 'More tools']);
    await expect(dock).toBeVisible();
  });

  test('a radio or a button taking focus never hides the dock', async ({ page }) => {
    await open(page, questionsRoute);
    await page.getByRole('radio').first().focus();
    await expect(page.locator('.mb-strip')).toBeVisible();
  });
});

test.describe('the study pages match the practice pages on a phone', () => {
  test('phone: no floating eye or timer; one More menu with both functions; Escape returns focus; axe passes', async ({ page }) => {
    test.skip(!isPhone(page), 'the More menu is the phone top bar');
    await open(page, questionsRoute);
    const visible = await page.getByTestId('board-top').locator('button:visible, a:visible').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
    expect(visible).toEqual(['More']);
    const more = page.getByTestId('practice-more');
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const list = page.getByTestId('practice-more-list');
    await expect(list.getByRole('button', { name: 'Hide the tools' })).toBeVisible();
    await expect(list.getByRole('button', { name: 'Tachyyy mode' })).toBeVisible();
    for (const item of await list.getByRole('button').all()) {
      const box = (await item.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(43.5);
      expect(box.height).toBeGreaterThanOrEqual(43.5);
    }
    const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await expect(more).toBeFocused();
    // Both functions work from the menu, and the menu stays while the tools are hidden so they can come back.
    await toggleRace(page);
    await expect(page.getByTestId('race-clock')).toBeVisible();
    await toggleRace(page);
    await expect(page.getByTestId('race-clock')).toHaveCount(0);
    await toggleTools(page);
    await expect(page.locator('.mb-strip')).toHaveCount(0);
    await expect(more).toBeVisible();
    await toggleTools(page);
    await expect(page.locator('.mb-strip')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('tablet and desktop keep the eye and the timer in the top bar and have no More menu', async ({ page }) => {
    test.skip(isPhone(page), 'wider screens only');
    await open(page, questionsRoute);
    await expect(page.getByTestId('focus')).toBeVisible();
    await expect(page.getByTestId('tachyyy-button')).toBeVisible();
    await expect(page.getByTestId('practice-more')).toBeHidden();
  });
});

test('phone: the header More dots clear 3:1 and are as heavy as the other header icons', async ({ page }) => {
  test.skip(!isPhone(page), 'the More menu is the phone top bar');
  await open(page, quizRoute);
  const m = await page.getByTestId('practice-more').evaluate((button) => {
    const dots = button.querySelector('svg')!;
    const other = document.querySelector('header.mb-top button[aria-label="calculator"] svg')!;
    const px = (svg: Element) => parseFloat(getComputedStyle(svg.querySelector('path')!).strokeWidth) * (svg.getBoundingClientRect().width / 24);
    // The first opaque background behind the button (the button's own is transparent).
    let behind: string | null = null;
    for (let el: Element | null = button; el; el = el.parentElement) {
      const c = getComputedStyle(el).backgroundColor;
      const alpha = c.startsWith('rgba') ? parseFloat(c.split(',')[3] ?? '1') : 1;
      if (alpha === 1) { behind = c; break; }
    }
    return { ink: getComputedStyle(button).color, bg: behind ?? 'none', dots: px(dots), line: px(other) };
  });
  expect(m.bg, 'an opaque background was found behind the dots').not.toBe('none');
  expect(contrastOf(m.ink, m.bg)).toBeGreaterThanOrEqual(3);
  expect(m.dots).toBeGreaterThanOrEqual(m.line * 1.6);
});

test('the measure-it screen has no "need a hint" helper line; the bulb button still shows and hides the cue', async ({ page }) => {
  await open(page, '/learn/math/injections-syringes/practice/measure-it');
  await expect(page.getByText(/need a hint|tap the bulb/i)).toHaveCount(0);
  const bulb = page.getByTestId('cue');
  await expect(bulb).toHaveAccessibleName('show a cue');
  await bulb.click();
  await expect(page.getByTestId('cue-line')).toBeVisible();
  await expect(bulb).toHaveAccessibleName('hide the cue');
});

test('math practice boards keep the dock while a number field has focus, and drawing blurs the field', async ({ page }) => {
  test.skip(!isPhone(page), 'the dock is the phone layout');
  await open(page, '/learn/math/oral-meds/practice/pump');
  const field = page.getByTestId('pump-gtt');
  await field.focus();
  await expect(field).toBeFocused();
  await expect(page.locator('.mb-strip')).toBeVisible();
  await field.fill('31');
  await page.getByTestId('board-pad').evaluate((pad) => {
    const init = { bubbles: true, cancelable: true, pointerType: 'mouse', button: 0, buttons: 1, pointerId: 7, clientX: 3, clientY: 300 };
    pad.dispatchEvent(new PointerEvent('pointerdown', init));
    pad.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
  });
  await expect(field).not.toBeFocused();
  await expect(page.locator('.mb-strip')).toBeVisible();
  await expect(field).toHaveValue('31');
});
