import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { expectMenuItem, openMoreTools, openTools, pickTool, toggleRace, toggleTools } from './board-tools';

/**
 * The scratch board around the question box on the ordinary study pages (28 Nov 2026): the background outside the box is a
 * writable board, whiteboard in Light and chalkboard in Evening, with the writing tools on the side and bottom; the
 * highlighter and eraser draw over the box; zooming out frees board space; the board is aria-hidden and never needed to
 * answer. Runs in every project in playwright.config.ts (phone 390 x 844, tablet 820 x 1180, desktop 1440 x 900), in each
 * theme below, and again at the three sizes explicitly.
 */
const learnRoute = '/learn/study-skills/learn-mode';
const questionsRoute = '/learn/study-skills/questions';
const dataRoute = '**/learn/study-skills/questions/study-skills-01.json';
const samples = {
  status: 'sample',
  items: [{
    id: 'sample-one', status: 'sample', type: 'single', stem: '[sample question 1]',
    choices: [{ id: 'a', text: '[sample choice A]' }, { id: 'b', text: '[sample choice B]' }, { id: 'c', text: '[sample choice C]' }],
    key: ['a'], rationales: { a: '[ra]', b: '[rb]', c: '[rc]' },
  }],
};
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, route: string, theme: 'light' | 'dark', expectBoard = true) {
  await page.addInitScript((pick) => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
      localStorage.setItem('cueory-theme', pick);
    } catch { /* optional storage */ }
    // Read-aloud uses only on-device voices, and a headless browser has none: give it one (a recording stand-in).
    const synth = { getVoices: () => [{ name: 'Test local voice', lang: 'en-US', localService: true, default: true, voiceURI: 'local' }], cancel() {}, speak() {}, speaking: false, addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = class { text: string; constructor(t: string) { this.text = t; } };
  }, theme);
  await page.route(dataRoute, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(samples) }));
  await page.goto(route);
  // The board's code arrives after the page opens: wait for its writing surface unless testing a blocked chunk.
  if (expectBoard) await expect(page.getByTestId('board-pad')).toBeAttached();
  await expect(page.getByTestId('board-root')).toBeVisible();
}

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

/** A spot on the board outside the question box (beside it, or under it), scrolled into view, in window coordinates. */
async function freeSpot(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const pad = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect();
    const box = document.querySelector('[data-testid="question-box"]')!.getBoundingClientRect();
    const sideRoom = pad.right - box.right;
    const beside = sideRoom > 80;
    const docY = window.scrollY + (beside ? box.top + 60 : box.bottom + 70);
    window.scrollTo(0, Math.max(0, docY - window.innerHeight / 3));
    return { x: beside ? box.right + sideRoom / 2 : pad.left + pad.width / 2, y: docY - window.scrollY };
  });
}

/** Hands the page back to the question: a second tap on the covering tool that is on. */
async function giveBack(page: Page) {
  await page.getByTestId('tool-hi').click();
}

async function scribble(page: Page, at: { x: number; y: number }) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 30, at.y + 12, { steps: 5 });
  await page.mouse.move(at.x + 10, at.y + 30, { steps: 5 });
  await page.mouse.up();
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`question board, ${theme}`, () => {
    test('the page is a board around the learn card: tools on the side or bottom, no sideways scroll', async ({ page }) => {
      await open(page, learnRoute, theme);
      const root = page.getByTestId('board-root');
      const viewport = page.viewportSize()!;
      const rect = (await root.boundingBox())!;
      // Edge to edge: the board grows out of the text column to the window's width.
      expect(Math.round(rect.x)).toBeLessThanOrEqual(1);
      expect(Math.round(rect.width)).toBeGreaterThanOrEqual(viewport.width - 20);
      await expect(page.getByTestId('learn-panel')).toBeVisible();
      // The learn panel (the focused study screen's own controls) sits in the board's question box.
      await expect(page.getByTestId('question-box').getByTestId('learn-panel')).toBeVisible();
      if (viewport.width >= 960) {
        const palette = page.getByRole('region', { name: 'writing tools' }).first();
        await expect(palette).toBeVisible();
        const p = (await palette.boundingBox())!;
        const box = (await page.getByTestId('learn-panel').boundingBox())!;
        expect(p.x + p.width).toBeLessThanOrEqual(box.x + 1);
      } else {
        // Narrow screens: the tools are a strip along the bottom of the window.
        const strip = page.locator('.mb-strip');
        await expect(strip).toBeVisible();
        const s = (await strip.boundingBox())!;
        expect(s.y + s.height).toBeGreaterThan(viewport.height - 40);
      }
      await openMoreTools(page);
      await expect(page.locator('[data-testid="zoom-out"]:visible')).toBeVisible();
      expect(await noSidewaysScroll(page)).toBe(true);
    });

    test('the board is a whiteboard in Light and a chalkboard in Evening', async ({ page }) => {
      await open(page, learnRoute, theme);
      const paint = await page.locator('.mb-surface').evaluate((el) => {
        const s = getComputedStyle(el);
        return { color: s.backgroundColor, image: s.backgroundImage };
      });
      await pickTool(page, 'pen');
      const at = await freeSpot(page);
      await scribble(page, at);
      const stroke = page.getByTestId('board-strokes').locator('path').first();
      await expect(stroke).toBeAttached();
      const ink = await stroke.evaluate((el) => getComputedStyle(el).stroke);
      const [r, g, b] = (ink.match(/\d+/g) ?? ['0', '0', '0']).map(Number) as [number, number, number];
      const inkLight = (r + g + b) / 3 > 128;
      if (theme === 'dark') {
        // Chalk: pale ink on a dark board.
        expect(paint.color).toBe('rgb(28, 25, 23)');
        expect(inkLight).toBe(true);
      } else {
        // Whiteboard: dark marker on a white board.
        expect(paint.image).toContain('rgb(255, 255, 255)');
        expect(inkLight).toBe(false);
      }
    });

    test('draws with the mouse on a learn page, and undo, redo and wipe work', async ({ page }) => {
      await open(page, learnRoute, theme);
      const pad = page.getByTestId('board-pad');
      await expect(pad).toHaveAttribute('data-strokes', '0');
      const at = await freeSpot(page);
      await scribble(page, at);
      await expect(pad).toHaveAttribute('data-strokes', '1');
      await expect(page.getByTestId('board-strokes').locator('path')).toHaveCount(1);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(pad).toHaveAttribute('data-strokes', '0');
      await openMoreTools(page);
      await page.getByRole('button', { name: 'Redo', exact: true }).click();
      await expect(pad).toHaveAttribute('data-strokes', '1');
      await page.getByRole('button', { name: 'Wipe the board clean' }).click();
      await expect(pad).toHaveAttribute('data-strokes', '0');
      // The paper button cycles the paper without changing the question.
      const paper = page.getByTestId('board-paper');
      const before = await paper.getAttribute('data-paper');
      await page.getByRole('button', { name: /^Paper:/ }).click();
      expect(await paper.getAttribute('data-paper')).not.toBe(before);
      await expect(page.getByTestId('learn-panel')).toBeVisible();
    });

    test('the highlighter draws over the question box, and no pop-up covers the screen', async ({ page }) => {
      await open(page, learnRoute, theme);
      const box = (await page.getByTestId('learn-panel').boundingBox())!;
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByTestId('learn-panel').scrollIntoViewIfNeeded();
      await pickTool(page, 'hi');
      // No floating hint: the selected tool says in its own name that a second tap hands the page back.
      await expect(page.getByTestId('board-hint')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Highlighter, selected; tap again to answer$/ }).first()).toBeVisible();
      const now = (await page.getByTestId('learn-panel').boundingBox())!;
      void box;
      const y = now.y + Math.min(now.height / 2, 100);
      // The open bar sits at the left (over the box on a phone), so the mark is made toward the right.
      await page.mouse.move(now.x + now.width - 150, y);
      await page.mouse.down();
      await page.mouse.move(now.x + now.width - 30, y, { steps: 6 });
      await page.mouse.up();
      await expect(page.getByTestId('box-marks').locator('path')).toHaveCount(1);
      // Handing the page back to the question: the pointer, and the card answers again.
      await giveBack(page);
      await expect(page.getByTestId('board-hint')).toHaveCount(0);
      await page.getByRole('button', { name: 'Show answer' }).click();
      await expect(page.getByRole('button', { name: /Next card|Continue/ })).toBeVisible();
      // The mark stays on the box.
      await expect(page.getByTestId('box-marks').locator('path')).toHaveCount(1);
    });

    test('zooming out shrinks the box to free board space, down to 70%, and the row keeps 44 px buttons', async ({ page }) => {
      await open(page, learnRoute, theme);
      const boxLocator = page.getByTestId('question-box');
      const full = (await boxLocator.boundingBox())!;
      await openMoreTools(page);
      await page.locator('[data-testid="zoom-out"]:visible').click();
      await page.locator('[data-testid="zoom-out"]:visible').click();
      await page.locator('[data-testid="zoom-out"]:visible').click();
      await page.locator('[data-testid="zoom-out"]:visible').click();
      await page.locator('[data-testid="zoom-out"]:visible').click();
      await expect(page.locator('[data-testid="zoom-pct"]:visible')).toHaveText('70%');
      const small = (await boxLocator.boundingBox())!;
      expect(small.width).toBeLessThan(full.width * 0.75);
      expect(small.width).toBeGreaterThan(full.width * 0.65);
      for (const button of await page.getByTestId('learn-panel').getByRole('button').all()) {
        const size = (await button.boundingBox())!;
        expect(size.width).toBeGreaterThanOrEqual(43.5);
        expect(size.height).toBeGreaterThanOrEqual(43.5);
      }
      await page.locator('[data-testid="zoom-in"]:visible').click();
      await expect(page.locator('[data-testid="zoom-pct"]:visible')).toHaveText('85%');
      expect(await noSidewaysScroll(page)).toBe(true);
    });

    test('the keyboard answers without touching the board; the question comes before the tools', async ({ page }) => {
      await open(page, questionsRoute, theme);
      await expect(page.getByText('question 1 of 1')).toBeVisible();
      // Reading order: the check button is reached before any writing tool.
      const order = await page.evaluate(() => {
        const check = document.querySelector('[data-testid="question-actions"] button[aria-label="Check"]')!;
        const tool = document.querySelector('[data-bt-open]')!;
        return check.compareDocumentPosition(tool) & Node.DOCUMENT_POSITION_FOLLOWING ? 'question first' : 'tools first';
      });
      expect(order).toBe('question first');
      const check = page.getByTestId('question-actions').getByRole('button', { name: 'check' });
      // The number keys act while focus is inside the question box (WCAG 2.1.4), so put focus there first.
      await page.getByRole('radio').nth(1).focus();
      await page.keyboard.press('1');
      await expect(page.getByRole('radio').first()).toBeChecked();
      await check.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText('Right.').first()).toBeVisible();
      // Every board tool is a real button with a name, reachable by keyboard: the bar opens from one button.
      await openTools(page);
      for (const name of ['pen', 'highlighter', 'shapes', 'select an area', 'eraser']) {
        await expect(page.getByRole('button', { name }).first()).toBeAttached();
      }
      await openMoreTools(page); // on a phone redo, zoom and clear are in the dock's More tools popover
      for (const name of ['undo', 'redo', 'wipe the board clean', 'zoom out: more room to write', 'zoom in']) {
        await expect(page.getByRole('button', { name }).first()).toBeAttached();
      }
      // The eye: its own button, or on a phone the More menu's item.
      if (page.viewportSize()!.width < 640) {
        await page.getByTestId('practice-more').click();
        await expect(page.getByRole('button', { name: 'Hide the tools' })).toBeVisible();
        await page.keyboard.press('Escape');
      } else {
        await expect(page.getByRole('button', { name: 'hide the tools for a clean board' }).first()).toBeAttached();
      }
      // Pressing a tool with the keyboard works.
      const marker = page.getByTestId('tool-hi');
      await marker.focus();
      await page.keyboard.press('Enter');
      await expect(marker).toHaveAttribute('aria-pressed', 'true');
    });

    test('one read-aloud and one flag per page, and no calculator or rounding panel on a non-math page', async ({ page }) => {
      await open(page, questionsRoute, theme);
      await expect(page.getByText('question 1 of 1')).toBeVisible();
      await expect(page.getByTestId('read-aloud')).toHaveCount(1);
      await expect(page.getByRole('button', { name: 'flag or comment' })).toHaveCount(1);
      await expect(page.getByTestId('question-box').getByTestId('question-actions')).toHaveCount(1);
      await expect(page.getByTestId('calc-button')).toHaveCount(0);
      await expect(page.getByTestId('rounding-button')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'calculator' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Rounding settings' })).toHaveCount(0);
    });

    test('hiding the tools while the highlighter is on lets taps reach the answers, and the tool returns', async ({ page }) => {
      await open(page, questionsRoute, theme);
      await pickTool(page, 'hi');
      await toggleTools(page);
      await page.getByRole('radio').first().click({ timeout: 5000 });
      await expect(page.getByRole('radio').first()).toBeChecked();
      await toggleTools(page);
      await expect(page.getByTestId('tool-hi')).toHaveAttribute('aria-pressed', 'true');
    });

    test('hide tools (the eye) clears the board for writing room, and tachyyy shows a clock', async ({ page }) => {
      await open(page, learnRoute, theme);
      const eye = page.getByTestId('focus');
      const phone = page.viewportSize()!.width < 640;
      await openTools(page);
      await expect(page.getByTestId('tool-pen')).toBeVisible();
      await toggleTools(page);
      // The eye's own button is hidden on a phone, where the More menu's item does the same job and shows the state in its name.
      if (phone) await expectMenuItem(page, 'Show the tools');
      else await expect(eye).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('tool-pen')).toHaveCount(0);
      await expect(page.getByTestId('tools-open')).toHaveCount(0);
      await expect(page.locator('[data-testid="zoom-out"]:visible')).toHaveCount(0);
      await toggleTools(page);
      if (phone) await expectMenuItem(page, 'Hide the tools');
      await openTools(page);
      await expect(page.getByTestId('tool-pen')).toBeVisible();
      const tach = page.getByTestId('tachyyy-button');
      if (phone) await expectMenuItem(page, 'Tachyyy mode', false);
      else await expect(tach).toHaveAccessibleName('tachyyy mode: race the clock');
      await toggleRace(page);
      if (phone) await expectMenuItem(page, 'Tachyyy mode', true);
      await expect(page.getByTestId('race-clock')).toHaveText(/^0:0\d$/);
      await toggleRace(page);
      if (phone) await expectMenuItem(page, 'Tachyyy mode', false);
      await expect(page.getByTestId('race-clock')).toHaveCount(0);
    });

    test('axe finds nothing on the board and the box', async ({ page }) => {
      await open(page, learnRoute, theme);
      let results = await new AxeBuilder({ page }).withTags(axeTags).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
      // With the bar open and the highlighter selected too.
      await pickTool(page, 'hi');
      await expect(page.getByTestId('board-hint')).toHaveCount(0);
      results = await new AxeBuilder({ page }).withTags(axeTags).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
  });
}

test('palm rejection and pen pressure carry over from the practice board', async ({ page }) => {
  await open(page, learnRoute, 'light');
  const result = await page.evaluate(async () => {
    const pad = document.querySelector('[data-testid="board-pad"]') as HTMLElement;
    const r = pad.getBoundingClientRect();
    const send = (type: string, init: PointerEventInit) => pad.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, ...init }));
    const x = r.left + 40;
    const y = r.top + 40;
    const stroke = (pointerType: string, pressure: number, id: number, dy: number) => {
      send('pointerdown', { pointerId: id, pointerType, pressure, clientX: x, clientY: y + dy });
      send('pointermove', { pointerId: id, pointerType, pressure, clientX: x + 40, clientY: y + dy + 20 });
      send('pointermove', { pointerId: id, pointerType, pressure, clientX: x + 80, clientY: y + dy });
      send('pointerup', { pointerId: id, pointerType, pressure: 0, clientX: x + 80, clientY: y + dy });
    };
    stroke('pen', 0.1, 11, 0);
    stroke('pen', 0.95, 12, 60);
    await new Promise((res) => setTimeout(res, 100));
    const strokes = () => Array.from(document.querySelectorAll('[data-testid="board-strokes"] path')).map((p) => Number(p.getAttribute('stroke-width')));
    await new Promise((res) => setTimeout(res, 100));
    const widths = strokes();
    // A palm touches right after the pen lifts: it must not draw.
    stroke('touch', 0.5, 13, 120);
    await new Promise((res) => setTimeout(res, 100));
    const afterPalm = strokes();
    return { widths, afterPalm };
  });
  expect(result.widths).toHaveLength(2);
  expect(result.widths[1]!).toBeGreaterThan(result.widths[0]!);
  expect(result.afterPalm).toHaveLength(2);
});

test('the board fits 390, 820 and 1440 wide in Light and Evening, with no sideways scroll', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await open(page, learnRoute, theme);
    for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByTestId('learn-panel')).toBeVisible();
      // The board re-measures its width a moment after the window changes.
      await expect.poll(() => noSidewaysScroll(page), { message: `${theme} ${width}x${height}` }).toBe(true);
      const root = (await page.getByTestId('board-root').boundingBox())!;
      await expect.poll(async () => { const r = (await page.getByTestId('board-root').boundingBox())!; return r.x + r.width <= width + 1; }).toBe(true);
      void root;
      const box = (await page.getByTestId('question-box').boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    }
  }
});

test('if the board cannot load, the question still works', async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch { /* optional storage */ }
  });
  await page.route(/PageBoardLayers[^/]*\.js$/, (r) => r.abort());
  await page.goto(learnRoute);
  await expect(page.getByTestId('learn-panel')).toBeVisible();
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(page.getByRole('button', { name: /Next card|Continue/ })).toBeVisible();
  await expect(page.getByTestId('board-pad')).toHaveCount(0);
});

test('if the page board layers cannot load, the S5 question still works', async ({ page }) => {
  let blocked = 0;
  await page.route(/PageBoardLayers[^/]*\.js$/, (route) => {
    blocked += 1;
    return route.abort();
  });
  await open(page, questionsRoute, 'light', false);
  await expect.poll(() => blocked).toBeGreaterThan(0);

  const surface = page.getByTestId('question-surface');
  await expect(surface).toBeVisible();
  await expect(surface.getByText('[sample question 1]')).toBeVisible();
  await expect(page.getByTestId('board-pad')).toHaveCount(0);
  await page.getByRole('radio').first().check();
  await page.getByTestId('question-actions').getByRole('button', { name: 'check' }).click();
  await expect(surface.getByText('Right.', { exact: true }).first()).toBeVisible();
});
