import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { pickTool } from './board-tools';

/**
 * The board's text tool (Tt, approved render 18 Dec 2026): click the board, type, wrap before the right edge, the format bar,
 * and boxes of text in Select and the eraser. Runs in the phone, tablet and desktop projects.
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

/** A spot on the open board (outside the question box), in window coordinates, with the board scrolled to it. */
async function freeSpot(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const pad = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect();
    const box = document.querySelector('[data-testid="question-box"]')!.getBoundingClientRect();
    const sideRoom = pad.right - box.right;
    const beside = sideRoom > 260;
    const docY = window.scrollY + (beside ? box.top + 80 : box.bottom + 60);
    window.scrollTo(0, Math.max(0, docY - window.innerHeight / 3));
    return { x: beside ? box.right + 30 : pad.left + Math.max(170, pad.width * 0.3), y: docY - window.scrollY };
  });
}

const boxes = (page: Page) => page.getByTestId('text-box');
const bar = (page: Page) => page.getByTestId('text-bar');

/** Starts a box with a click and returns where it was started. */
async function startBox(page: Page) {
  await pickTool(page, 'text');
  const at = await freeSpot(page);
  await page.mouse.click(at.x, at.y);
  await expect(boxes(page)).toHaveCount(1);
  await expect(boxes(page).first()).toBeFocused();
  return at;
}
async function selectAllText(page: Page) {
  await page.keyboard.press('Control+a');
}

test('the Text tile is Tt, the fourth tool, with no right column; a click starts a box under the cursor', async ({ page }) => {
  await open(page);
  await pickTool(page, 'text');
  await expect(page.getByTestId('tool-text')).toHaveAccessibleName('Text');
  await expect(page.getByTestId('tool-text')).toHaveText('Tt');
  await expect(page.getByTestId('tool-text')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('tools-bar').getByRole('group', { name: 'Options' })).toHaveCount(0);
  expect(await page.getByTestId('board-pad').evaluate((el) => getComputedStyle(el).cursor)).toBe('text');
  const names = await page.getByTestId('tools-bar').getByRole('group', { name: 'Tools' }).getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  expect(names.indexOf('Text')).toBe(3);
  const at = await freeSpot(page);
  await page.mouse.click(at.x, at.y);
  const b = boxes(page).first();
  await expect(b).toBeFocused();
  const r = (await b.boundingBox())!;
  expect(Math.abs(r.x - at.x)).toBeLessThan(8);
  expect(Math.abs(r.y - at.y)).toBeLessThan(10);
  await page.keyboard.type('Review module 3');
  await expect(b).toHaveText('Review module 3');
  await expect(bar(page)).toBeVisible();
  await expect(bar(page)).toHaveAttribute('role', 'toolbar');
});

test('an empty box goes away; text wraps before the right edge', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.keyboard.press('Escape');
  await expect(boxes(page)).toHaveCount(0);
  await startBox(page);
  await page.keyboard.type('This is a long line of text that keeps going and going until it has to start a new line before it reaches the right edge of the board. '.repeat(3));
  const m = await page.evaluate(() => {
    const pad = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect();
    const b = document.querySelector('[data-testid="text-box"]') as HTMLElement;
    const r = b.getBoundingClientRect();
    return { right: r.right, padRight: pad.right, height: r.height, line: parseFloat(getComputedStyle(b).lineHeight) };
  });
  expect(m.right).toBeLessThanOrEqual(m.padRight - 12);
  expect(m.height).toBeGreaterThan(m.line * 2.5);
});

test('formatting: bold, italic, underline, font, size, case, highlight and colour on a selection', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.keyboard.type('hello world');
  await selectAllText(page);
  await page.getByTestId('tx-bold').click();
  await page.getByTestId('tx-italic').click();
  await page.getByTestId('tx-underline').click();
  await expect(page.getByTestId('tx-bold')).toHaveAttribute('aria-pressed', 'true');
  const run = boxes(page).first().locator('.tx-r').first();
  await expect(run).toHaveAttribute('data-b', '1');
  await expect(run).toHaveAttribute('data-i', '1');
  await expect(run).toHaveAttribute('data-u', '1');
  expect(await run.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('700');
  // Font: Times New Roman (a system serif stack) and Calibri; Lato is the default.
  await page.getByTestId('tx-font').click();
  await expect(page.getByTestId('tx-font-tnr')).toBeVisible();
  await expect(page.getByTestId('tx-font-lato')).toBeVisible();
  await expect(page.getByTestId('tx-font-calibri')).toBeVisible();
  await page.getByTestId('tx-font-tnr').click();
  await expect(run).toHaveAttribute('data-f', 'tnr');
  expect(await run.evaluate((el) => getComputedStyle(el).fontFamily)).toContain('Times New Roman');
  await page.getByTestId('tx-font').click();
  await page.getByTestId('tx-font-calibri').click();
  expect(await run.evaluate((el) => getComputedStyle(el).fontFamily)).toContain('Calibri');
  // Size.
  await page.getByTestId('tx-size').click();
  await page.getByTestId('tx-size-28').click();
  expect(await run.evaluate((el) => getComputedStyle(el).fontSize)).toBe('28px');
  // Case.
  await page.getByTestId('tx-case').click();
  await page.getByTestId('tx-case-upper').click();
  expect(await run.evaluate((el) => getComputedStyle(el).textTransform)).toBe('uppercase');
  await page.getByTestId('tx-case').click();
  await page.getByTestId('tx-case-lower').click();
  expect(await run.evaluate((el) => getComputedStyle(el).textTransform)).toBe('lowercase');
  // Highlight and text colour.
  await page.getByTestId('tx-highlight').click();
  await page.getByTestId('tx-hl-0').click();
  await expect(run).toHaveAttribute('data-h', '0');
  expect(await run.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await page.getByTestId('tx-color').click();
  await page.getByTestId('tx-color-2').click();
  await expect(run).toHaveAttribute('data-c', '2');
  // The text is still all there.
  await expect(boxes(page).first()).toHaveText('hello world');
  // Bold off again.
  await page.getByTestId('tx-bold').click();
  await expect(boxes(page).first().locator('.tx-r').first()).not.toHaveAttribute('data-b', '1');
});

test('a format chosen at the caret applies to what is typed next; Ctrl+B works', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.keyboard.type('plain ');
  await page.getByTestId('tx-bold').click();
  await page.keyboard.type('strong');
  await page.keyboard.press('Control+b');
  await page.keyboard.type(' plain again');
  const b = boxes(page).first();
  await expect(b).toHaveText('plain strong plain again');
  await expect(b.locator('.tx-r[data-b="1"]')).toHaveText('strong');
});

test('a format chosen at the caret also applies to a word a phone keyboard composes', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.keyboard.type('plain ');
  await page.getByTestId('tx-bold').click();
  // Android keyboards send composition events and insertCompositionText instead of insertText.
  await page.evaluate(() => {
    const box = document.activeElement as HTMLElement;
    const sel = window.getSelection()!;
    box.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    const range = sel.getRangeAt(0);
    const text = document.createTextNode('word');
    range.insertNode(text);
    range.setStartAfter(text);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: 'word', isComposing: true }));
    box.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'word' }));
  });
  const b = boxes(page).first();
  await expect(b).toHaveText('plain word');
  await expect(b.locator('.tx-r[data-b="1"]')).toHaveText('word');
});

test('a composed word keeps the caret format even if the caret moved before the keyboard finished it', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.keyboard.type('plain ');
  await page.getByTestId('tx-bold').click();
  await page.evaluate(() => {
    const box = document.activeElement as HTMLElement;
    const sel = window.getSelection()!;
    box.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    const range = sel.getRangeAt(0);
    const text = document.createTextNode('word');
    range.insertNode(text);
    range.setStartAfter(text);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: 'word', isComposing: true }));
    // The student taps at the start before the keyboard ends the word.
    const start = document.createRange();
    start.setStart(box, 0);
    start.collapse(true);
    sel.removeAllRanges();
    sel.addRange(start);
    box.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'word' }));
  });
  const b = boxes(page).first();
  await expect(b).toHaveText('plain word');
  await expect(b.locator('.tx-r[data-b="1"]')).toHaveText('word');
});

test('a composed word in the middle of a line restyles only the added letters, not the text after it', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.keyboard.type('one two');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await page.getByTestId('tx-bold').click();
  await page.evaluate(() => {
    const box = document.activeElement as HTMLElement;
    const sel = window.getSelection()!;
    box.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    const range = sel.getRangeAt(0);
    const text = document.createTextNode('X');
    range.insertNode(text);
    range.setStartAfter(text);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: 'oneX', isComposing: true }));
    // A keyboard that held the whole word reports all of it, not just the letter it added.
    box.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'oneX' }));
  });
  const b = boxes(page).first();
  await expect(b).toHaveText('oneX two');
  await expect(b.locator('.tx-r[data-b="1"]')).toHaveText('X');
});

test('a box started near the bottom makes the writing area taller as its text grows', async ({ page }) => {
  await open(page);
  await pickTool(page, 'text');
  const at = await page.evaluate(() => {
    const surface = document.querySelector('.mb-surface')!;
    const pad = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect();
    window.scrollTo(0, window.scrollY + surface.getBoundingClientRect().bottom - window.innerHeight + 10);
    const r = surface.getBoundingClientRect();
    const x = pad.left + Math.max(170, pad.width * 0.3);
    // The lowest spot that is open board (not the dock or the tools, which sit low on tablets and phones).
    for (let y = Math.min(r.bottom, window.innerHeight) - 30; y > r.top; y -= 10) {
      const hit = document.elementFromPoint(x, y);
      if (hit && hit.closest('[data-testid="board-pad"]') && !hit.closest('button, [role="toolbar"], .mb-dock, .mb-tools')) return { x, y };
    }
    return { x, y: r.bottom - 50 };
  });
  await page.mouse.click(at.x, at.y);
  await expect(boxes(page)).toHaveCount(1);
  for (let i = 0; i < 12; i++) { await page.keyboard.type(`line ${i}`); await page.keyboard.press('Enter'); }
  await page.keyboard.type('last line');
  const gap = await page.evaluate(() => {
    const surface = document.querySelector('.mb-surface')!.getBoundingClientRect();
    const box = document.querySelector('[data-testid="text-box"]')!.getBoundingClientRect();
    return surface.bottom - box.bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  await page.getByText('last line').scrollIntoViewIfNeeded();
  await expect(page.getByText('last line')).toBeInViewport();
});

test('bullets and numbers: Enter keeps the list going, an empty item ends it', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.getByTestId('tx-bullets').click();
  await expect(page.getByTestId('tx-bullets')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.type('one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  await expect(boxes(page).first().locator('.tx-p[data-list="bullet"]')).toHaveCount(3);
  await page.keyboard.press('Enter');
  await expect(boxes(page).first().locator('.tx-p[data-list="bullet"]')).toHaveCount(2);
  await page.getByTestId('tx-numbers').click();
  await page.keyboard.type('three');
  await expect(boxes(page).first().locator('.tx-p[data-list="number"]')).toHaveCount(1);
  expect(await boxes(page).first().locator('.tx-p[data-list="number"]').evaluate((el) => getComputedStyle(el, '::before').content)).toContain('counter');
  await page.getByTestId('tx-centre').click();
  await expect(boxes(page).first().locator('.tx-p').last()).toHaveAttribute('data-align', 'center');
});

test('select moves and deletes a box of text with its marks; undo brings it back; the eraser removes it', async ({ page }) => {
  await open(page);
  const at = await startBox(page);
  await page.keyboard.type('move me');
  await page.keyboard.press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await pickTool(page, 'select');
  await page.mouse.move(at.x - 30, at.y - 30);
  await page.mouse.down();
  await page.mouse.move(at.x + 200, at.y + 80, { steps: 5 });
  await page.mouse.up();
  const frame = page.getByTestId('select-frame');
  await expect(frame).toBeVisible();
  const before = (await boxes(page).first().boundingBox())!;
  await frame.focus();
  await page.keyboard.press('ArrowRight');
  const after = (await boxes(page).first().boundingBox())!;
  expect(Math.round(after.x - before.x)).toBe(8);
  await page.keyboard.press('+');
  const bigger = (await boxes(page).first().boundingBox())!;
  expect(bigger.width).toBeGreaterThan(after.width);
  await page.keyboard.press('Backspace');
  await expect(boxes(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(boxes(page)).toHaveCount(1);
  await expect(boxes(page).first()).toHaveText('move me');
  // The eraser removes a box it touches.
  await pickTool(page, 'eraser');
  // Bring the box clear of the top bar and the dock before touching it.
  await page.evaluate(() => { const b = document.querySelector('[data-testid="text-box"]')!.getBoundingClientRect(); window.scrollBy(0, b.top - window.innerHeight * 0.4); });
  const r = (await boxes(page).first().boundingBox())!;
  await page.mouse.move(r.x + 4, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + 12, r.y + r.height / 2, { steps: 3 });
  await page.mouse.up();
  await expect(boxes(page)).toHaveCount(0);
});

test('the keyboard starts a box: Enter on the Text tile; Escape leaves it and the tile has the focus', async ({ page }) => {
  await open(page);
  await openToolsAndFocusText(page);
  await page.keyboard.press('Enter');
  await expect(boxes(page)).toHaveCount(1);
  await expect(boxes(page).first()).toBeFocused();
  await page.keyboard.type('typed by keyboard');
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('tx-font')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tx-font-tnr')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tx-font-tnr')).toHaveCount(0);
});

test('Enter on the Text tile puts the box and its caret in view, clear of the open tools and the question, inside the board', async ({ page }) => {
  await open(page);
  await openToolsAndFocusText(page);
  await page.keyboard.press('Enter');
  await expect(boxes(page)).toHaveCount(1);
  await expect(boxes(page).first()).toBeFocused();
  await page.keyboard.type('x');
  // A second box (the keyboard again) keeps clear of the first one too.
  const check = async () => page.evaluate(() => {
    const boxEls = Array.from(document.querySelectorAll('[data-testid="text-box"]')) as HTMLElement[];
    const pad = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect();
    const q = document.querySelector('[data-testid="question-box"]')!.getBoundingClientRect();
    const tools = document.querySelector('[data-testid="tools-bar"]')!.getBoundingClientRect();
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    return boxEls.map((el) => {
      const r = el.getBoundingClientRect();
      // The caret sits at the start of the first line: what is on top there must be the box itself.
      const top = document.elementFromPoint(r.left + 8, r.top + r.height / 2);
      return {
        inside: r.left >= pad.left && r.right <= pad.right && (el !== document.activeElement || (r.top >= 0 && r.bottom <= window.innerHeight)),
        clearOfQuestion: !hit(r, q),
        clearOfTools: !hit(r, tools),
        uncovered: el !== document.activeElement || (!!top && el.contains(top)),
      };
    });
  });
  expect(await check()).toEqual([{ inside: true, clearOfQuestion: true, clearOfTools: true, uncovered: true }]);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('text-box');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await expect(boxes(page)).toHaveCount(2);
  await page.keyboard.type('y');
  const both = await check();
  expect(both.every((b) => b.inside && b.clearOfQuestion && b.clearOfTools && b.uncovered)).toBe(true);
  const rects = await boxes(page).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  const [a, b] = rects as number[][];
  expect(a![0]! < b![2]! && a![2]! > b![0]! && a![1]! < b![3]! && a![3]! > b![1]!).toBe(false);
});

async function openToolsAndFocusText(page: Page) {
  const opener = page.locator('[data-testid="tools-open"]:visible, [data-testid="tools-open-dock"]:visible').first();
  await opener.click();
  await page.getByTestId('tool-text').focus();
}

for (const theme of ['light', 'dark'] as const) {
  test(`axe finds nothing with a box of text and the format bar open, ${theme}`, async ({ page }) => {
    await open(page, theme);
    await startBox(page);
    await page.keyboard.type('Review module 3');
    await page.getByTestId('tx-font').click();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
}

test('the bar and the box stay on the board and the page does not scroll sideways', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.keyboard.type('Review module 3');
  const m = await page.evaluate(() => {
    const pad = document.querySelector('[data-testid="board-pad"]')!.getBoundingClientRect();
    const bar = document.querySelector('[data-testid="text-bar"]')!.getBoundingClientRect();
    return { left: bar.left - pad.left, right: pad.right - bar.right, doc: document.documentElement.scrollWidth, win: window.innerWidth };
  });
  expect(m.left).toBeGreaterThanOrEqual(0);
  expect(m.right).toBeGreaterThanOrEqual(0);
  expect(m.doc).toBeLessThanOrEqual(m.win);
});

test('Ctrl+Z inside a box keeps the caret: type abc, bold it, undo, type d gives abcd', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.keyboard.type('abc');
  await selectAllText(page);
  await page.getByTestId('tx-bold').click();
  await expect(boxes(page).first().locator('.tx-r[data-b="1"]')).toHaveText('abc');
  await page.keyboard.press('Control+z');
  await expect(boxes(page).first().locator('.tx-r[data-b="1"]')).toHaveCount(0);
  await page.keyboard.type('d');
  await expect(boxes(page).first()).toHaveText('abcd');
  // Redo (Ctrl+Y) also keeps the caret at the end.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await page.keyboard.type('e');
  await expect(boxes(page).first()).toContainText('e');
  const text = await boxes(page).first().innerText();
  expect(text.endsWith('e')).toBe(true);
});

test('with several boxes, Tab from the box being edited goes to its own format bar, and Shift+Tab comes back', async ({ page }) => {
  await open(page);
  await openToolsAndFocusText(page);
  for (const word of ['one', 'two', 'three']) {
    await page.keyboard.press('Enter');
    await expect(boxes(page).last()).toBeFocused();
    await page.keyboard.type(word);
    await page.keyboard.press('Escape');
    await page.getByTestId('tool-text').focus();
  }
  await expect(boxes(page)).toHaveCount(3);
  // Edit the first box, select its text, then Tab: the bar, not box two.
  await boxes(page).nth(0).focus();
  await expect(boxes(page).nth(0)).toHaveAttribute('data-editing', 'true');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('tx-font')).toBeFocused();
  await expect(boxes(page).nth(0)).toHaveAttribute('data-editing', 'true');
  await expect(boxes(page).nth(1)).toHaveAttribute('data-editing', 'false');
  // The bar works on box one only.
  await page.getByTestId('tx-bold').click();
  await expect(boxes(page).nth(0).locator('.tx-r[data-b="1"]')).toHaveText('one');
  await expect(boxes(page).nth(1).locator('.tx-r[data-b="1"]')).toHaveCount(0);
  await expect(boxes(page).nth(2).locator('.tx-r[data-b="1"]')).toHaveCount(0);
  // Back to the box with Shift+Tab; Escape leaves it and Tab reaches the next box.
  await page.getByTestId('tx-font').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(boxes(page).nth(0)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('text-bar')).toHaveCount(0);
  await page.getByTestId('tool-text').focus();
  await page.keyboard.press('Tab');
  // With none being edited every box is a tab stop again.
  const stops = await boxes(page).evaluateAll((els) => els.map((e) => e.getAttribute('tabindex')));
  expect(stops).toEqual(['0', '0', '0']);
});

/** Sets Calibri, 20, bold and red at the caret of an empty box. */
async function lookSet(page: Page) {
  await page.getByTestId('tx-font').click();
  await page.getByTestId('tx-font-calibri').click();
  await page.getByTestId('tx-size').click();
  await page.getByTestId('tx-size-20').click();
  await page.getByTestId('tx-bold').click();
  await page.getByTestId('tx-color').click();
  await page.getByTestId('tx-color-2').click();
}
async function sameLook(page: Page) {
  const runs = boxes(page).first().locator('.tx-r');
  await expect(runs).toHaveCount(1);
  const r = runs.first();
  await expect(r).toHaveAttribute('data-f', 'calibri');
  await expect(r).toHaveAttribute('data-s', '20');
  await expect(r).toHaveAttribute('data-b', '1');
  await expect(r).toHaveAttribute('data-c', '2');
}

test('Enter keeps the font, size, bold and colour for the next line, and so does a new bullet', async ({ page }) => {
  await open(page);
  await startBox(page);
  await lookSet(page);
  await page.keyboard.type('a');
  await page.keyboard.press('Enter');
  await page.keyboard.type('b');
  const b = boxes(page).first();
  await expect(b.locator('.tx-p')).toHaveCount(2);
  for (const i of [0, 1]) {
    const r = b.locator('.tx-p').nth(i).locator('.tx-r').first();
    await expect(r).toHaveAttribute('data-f', 'calibri');
    await expect(r).toHaveAttribute('data-s', '20');
    await expect(r).toHaveAttribute('data-b', '1');
    await expect(r).toHaveAttribute('data-c', '2');
  }
  // Undo takes back the typing and the new line without losing the box.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(b).toBeVisible();
});

test('a bulleted list keeps the look from item to item', async ({ page }) => {
  await open(page);
  await startBox(page);
  await page.getByTestId('tx-bullets').click();
  await lookSet(page);
  await page.keyboard.type('a');
  await page.keyboard.press('Enter');
  await page.keyboard.type('b');
  await page.keyboard.press('Enter');
  await page.keyboard.type('c');
  const b = boxes(page).first();
  await expect(b.locator('.tx-p[data-list="bullet"]')).toHaveCount(3);
  for (const i of [0, 1, 2]) {
    const r = b.locator('.tx-p').nth(i).locator('.tx-r').first();
    await expect(r).toHaveAttribute('data-f', 'calibri');
    await expect(r).toHaveAttribute('data-s', '20');
    await expect(r).toHaveAttribute('data-b', '1');
    await expect(r).toHaveAttribute('data-c', '2');
  }
});

test('editing basics: Enter mid-word, Backspace and Delete across lines, select all then type, undo and redo', async ({ page }) => {
  await open(page);
  await startBox(page);
  const b = boxes(page).first();
  await page.keyboard.type('abcd');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(b.locator('.tx-p')).toHaveCount(2);
  await expect(b.locator('.tx-p').nth(0)).toHaveText('ab');
  await expect(b.locator('.tx-p').nth(1)).toHaveText('cd');
  await page.keyboard.press('Backspace');
  await expect(b).toHaveText('abcd');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Delete');
  await expect(b).toHaveText('abcd');
  await expect(b.locator('.tx-p')).toHaveCount(1);
  await page.keyboard.press('Home');
  await page.keyboard.type('X');
  await expect(b).toHaveText('Xabcd');
  await page.keyboard.press('Control+z');
  await expect(b).toHaveText('abcd');
  await page.keyboard.press('Control+y');
  await expect(b).toHaveText('Xabcd');
  await selectAllText(page);
  await page.keyboard.type('z');
  await expect(b).toHaveText('z');
  await page.keyboard.press('Control+z');
  await expect(b).toHaveText('Xabcd');
});

test('Bold, type x, Ctrl+Z empties the box and Ctrl+Shift+Z brings it back; Ctrl+Y redoes too', async ({ page }) => {
  await open(page);
  await startBox(page);
  const b = boxes(page).first();
  await page.getByTestId('tx-bold').click();
  await page.keyboard.type('x');
  await expect(b).toHaveText('x');
  await page.keyboard.press('Control+z');
  await expect(b).toHaveCount(0);
  await page.keyboard.press('Control+Shift+z');
  await expect(b).toHaveText('x');
  await expect(b.locator('.tx-r[data-b="1"]')).toHaveText('x');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+y');
  await expect(boxes(page).first()).toHaveText('x');
});
