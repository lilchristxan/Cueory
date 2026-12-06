import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { isEveningProject } from './projects';
import { openMoreTools } from './board-tools';

/**
 * Nursing math question pages (practice board). Every page here comes from content/samples/math-practice.json, so the
 * tests walk the pages list instead of repeating routes. The Playwright projects supply the three sizes (phone 390,
 * tablet 820, desktop 1440) and the Evening palette.
 */
const samples = JSON.parse(readFileSync('content/samples/math-practice.json', 'utf8')) as {
  pages: Array<{ module: string; activity: string }>;
  problems: { quiz: { rightIndex: number; choices: string[] }; 'measure-it': { targetV: number; startV: number } };
};
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, route: string) {
  await page.goto(route);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
  await expect(page.getByTestId('board-root')).toBeVisible();
}

const FIRST = (activity: string) => `/learn/math/${samples.pages.find((p) => p.activity === activity)!.module}/practice/${activity}`;

test.describe('every question page', () => {
  for (const { module, activity } of samples.pages) {
    const route = `/learn/math/${module}/practice/${activity}`;

    test(`${route}: no axe violations, no sideways scroll, one h1, board hidden from assistive tech`, async ({ page }) => {
      await open(page, route);
      const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      const overflow = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth, body: document.body.scrollWidth }));
      expect(overflow.doc).toBeLessThanOrEqual(overflow.win);
      expect(overflow.body).toBeLessThanOrEqual(overflow.win);
      expect((await page.locator('.mb-logo img:visible').first().boundingBox())!.width).toBeGreaterThanOrEqual(95.5);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.getByTestId('board-paper')).toHaveAttribute('aria-hidden', 'true');
    });
  }
});

test.describe('drawing', () => {
  test('mouse draws a stroke, undo takes it back, wipe clears the board', async ({ page }, info) => {
    test.skip(!!info.project.use.hasTouch, 'mouse drawing is checked in the desktop projects');
    await open(page, FIRST('quiz'));
    const pad = page.getByTestId('board-pad');
    // The board is taller than the window now (room to write): scroll to the writing room under the question first.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const box = (await pad.boundingBox())!;
    const strokes = page.getByTestId('board-strokes').locator('path.mb-stroke');
    const before = await strokes.count();
    const y = Math.min(box.y + box.height - 160, 400);
    await page.mouse.move(box.x + 200, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 260, y + 30, { steps: 6 });
    await page.mouse.move(box.x + 330, y - 10, { steps: 6 });
    await page.mouse.up();
    await expect(strokes).toHaveCount(before + 1);
    await page.getByRole('button', { name: /undo/i }).first().click();
    await expect(strokes).toHaveCount(before);
    await expect(page.getByTestId('board-seed')).toHaveCount(0); // the board opens empty: no sample handwriting
    await expect(strokes).toHaveCount(0);
    // Draw again, so the wipe has ink to clear: it is there, wipe takes it away, undo brings it back.
    await page.mouse.move(box.x + 200, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 260, y + 30, { steps: 6 });
    await page.mouse.up();
    await expect(strokes).toHaveCount(1);
    await page.getByRole('button', { name: /wipe|clear|trash/i }).first().click();
    await expect(strokes).toHaveCount(0);
    await page.getByRole('button', { name: /undo/i }).first().click();
    await expect(strokes).toHaveCount(1);
  });

  test('a pen draws and the touch of a resting palm is ignored while the pen is down and just after', async ({ page }) => {
    await open(page, FIRST('quiz'));
    const pad = page.getByTestId('board-pad');
    const strokes = page.getByTestId('board-strokes').locator('path.mb-stroke');
    const before = await strokes.count();
    const box = (await pad.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height - 180;
    // Synthetic pointer events: the browser's own pen and touch cannot be mixed in one test.
    const fire = (type: string, pointerType: string, id: number, dx: number, dy: number) =>
      pad.evaluate((el, a) => {
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new PointerEvent(a.type, { bubbles: true, cancelable: true, pointerId: a.id, pointerType: a.pointerType, pressure: a.pointerType === 'pen' ? 0.8 : 0.5, isPrimary: true, button: 0, buttons: a.type === 'pointerup' ? 0 : 1, clientX: r.left + a.dx, clientY: r.top + a.dy }));
      }, { type, pointerType, id, dx, dy });
    const px = x - box.x;
    const py = y - box.y;
    await fire('pointerdown', 'pen', 1, px, py);
    await fire('pointermove', 'pen', 1, px + 40, py + 10);
    await fire('pointerdown', 'touch', 2, px + 100, py + 60); // the palm lands while the pen is down
    await fire('pointermove', 'touch', 2, px + 120, py + 70);
    await fire('pointerup', 'touch', 2, px + 120, py + 70);
    await fire('pointerup', 'pen', 1, px + 40, py + 10);
    await expect(strokes).toHaveCount(before + 1);
    await fire('pointerdown', 'touch', 3, px + 200, py + 60); // and just after the pen lifted
    await fire('pointerup', 'touch', 3, px + 200, py + 60);
    await expect(strokes).toHaveCount(before + 1);
    await page.waitForTimeout(1700); // past the 1.5 s hold
    await fire('pointerdown', 'touch', 4, px + 260, py + 60);
    await fire('pointermove', 'touch', 4, px + 300, py + 80);
    await fire('pointerup', 'touch', 4, px + 300, py + 80);
    await expect(strokes).toHaveCount(before + 2);
  });
});

test.describe('keyboard', () => {
  test('quiz: a digit pressed with focus on a board tool picks nothing', async ({ page }) => {
    await open(page, FIRST('quiz'));
    await page.getByTestId('calc-button').focus();
    await page.keyboard.press('1');
    await page.keyboard.press('Shift+Digit1');
    for (let i = 1; i <= samples.problems.quiz.choices.length; i += 1) {
      await expect(page.getByTestId(`choice-${i}`)).toHaveAttribute('aria-pressed', 'false');
      // The sample starts with choice 4 already crossed out; the others must stay as they were.
      if (i !== 4) await expect(page.getByTestId(`choice-${i}`)).not.toContainText('crossed out');
    }
  });

  test('quiz: 1 to 4 pick, Shift 1 to 4 cross out, Enter submits', async ({ page }) => {
    await open(page, FIRST('quiz'));
    const right = samples.problems.quiz.rightIndex;
    const wrong = right === 0 ? 1 : 0;
    await page.getByTestId(`choice-${right + 1}`).focus();
    await page.keyboard.press(`Shift+Digit${wrong + 1}`);
    await expect(page.getByTestId(`choice-${wrong + 1}`)).toContainText('crossed out');
    await page.keyboard.press(`Digit${wrong + 1}`);
    await expect(page.getByTestId(`choice-${wrong + 1}`)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId(`choice-${wrong + 1}`)).toContainText('not this one');
    await page.keyboard.press(`Digit${right + 1}`);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId(`choice-${right + 1}`)).toContainText('right');
  });

  test('measure it: left and right arrows nudge the plunger a hundredth, Enter checks', async ({ page }) => {
    await open(page, FIRST('measure-it'));
    const { startV, targetV } = samples.problems['measure-it'];
    const reading = page.getByTestId('syringe-reading');
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('syringe-drawing')).toHaveAttribute('data-v', String(startV + 1));
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('syringe-drawing')).toHaveAttribute('data-v', String(startV - 1));
    const steps = targetV - (startV - 1);
    for (let i = 0; i < steps; i += 1) await page.keyboard.press('ArrowRight');
    await expect(reading).toContainText((targetV / 100).toFixed(2));
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('syringe-feed')).toContainText(/right|good|yes/i);
  });
});

test.describe('after submitting', () => {
  test('quiz: with one sample item the button says "try again", and it starts the item over with nothing picked', async ({ page }) => {
    await open(page, FIRST('quiz'));
    const right = samples.problems.quiz.rightIndex;
    await page.getByTestId(`choice-${right + 1}`).focus();
    await page.keyboard.press(`Digit${right + 1}`);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId(`choice-${right + 1}`)).toContainText('right');
    await expect(page.getByRole('button', { name: 'next question' })).toHaveCount(0);
    await page.getByRole('button', { name: 'try again' }).click();
    await expect(page.getByTestId(`choice-${right + 1}`)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: /Submit my answer/ })).toBeVisible();
  });

  test('step builder: a malformed number (1,0) asks to check the format and is not marked wrong', async ({ page }) => {
    await open(page, FIRST('step-builder'));
    await page.getByTestId('step-answer').fill('1,0');
    await page.getByRole('button', { name: 'Check my answer' }).click();
    await expect(page.getByTestId('step-format')).toContainText('Check the number format');
    await expect(page.getByTestId('step-feedback')).toHaveCount(0);
  });
});

test.describe('tools', () => {
  test('zoom out stops at 70 percent and the question box stays inside the window', async ({ page }) => {
    await open(page, FIRST('quiz'));
    await openMoreTools(page);
    const out = page.getByRole('button', { name: /zoom out/i }).first();
    for (let i = 0; i < 5; i += 1) await out.click({ force: true });
    await expect(page.getByTestId('zoom-pct').first()).toHaveText('70%');
    const width = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(width).toBe(true);
  });

  test('rounding is set on the course page, kept, and read by a question; the question screen has no rounding control', async ({ page }) => {
    await page.goto('/learn/math');
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
    const settings = page.getByTestId('math-rounding');
    await settings.getByText('rounding settings').click();
    // The note under the settings is gone (cut helper text): the selects are the whole panel.
    await expect(settings).not.toContainText("your instructor's rule wins");
    await expect(settings.locator('.mc-rounding-note')).toHaveCount(0);
    for (const unit of ['kg', 'oral', 'injUnder1', 'inj1Up', 'gtt', 'mlhr']) {
      const box = await page.getByTestId(`round-${unit}`).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByTestId('round-gtt').selectOption('tenth');
    await open(page, FIRST('pump'));
    await expect(page.getByTestId('rounding-button')).toHaveCount(0);
    await expect(page.getByTestId('rounding-panel')).toHaveCount(0);
    await page.getByTestId('pump-gtt').fill('31');
    for (const k of ['1', '2', '5']) await page.getByRole('button', { name: k, exact: true }).first().click();
    await page.getByRole('button', { name: 'Check both answers' }).click();
    // 31 is not the right answer at nearest tenth, so the saved course setting is what the question used.
    await expect(page.getByTestId('pump-gtt')).not.toHaveAttribute('data-ok', 'true');
    await page.goto('/learn/math');
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
    await expect(page.getByTestId('round-gtt')).toHaveCount(0); // closed: no controls in the page
    await page.getByTestId('math-rounding').getByRole('button', { name: 'Rounding settings' }).click();
    await expect(page.getByTestId('round-gtt')).toHaveValue('tenth');
  });

  test('the rounding setting is kept on the device and a blocked store does not break the page', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
    });
    await open(page, FIRST('step-builder'));
    await expect(page.getByTestId('question-box')).toBeVisible();
  });

  test('the calculator opens and adds up', async ({ page }) => {
    await open(page, FIRST('step-builder'));
    await page.getByRole('button', { name: /calculator/i }).first().click();
    await expect(page.getByTestId('calc-panel')).toBeVisible();
    for (const k of ['2', '+', '3', '=']) await page.getByTestId('calc-panel').getByRole('button', { name: k === '+' ? 'add' : k === '=' ? /equals/i : k, exact: k !== '=' }).click();
    await expect(page.getByTestId('calc-main')).toHaveText('5');
  });
});

test('Evening keeps the question box readable (axe, dark palette)', async ({ page }, info) => {
  test.skip(!isEveningProject(info), 'runs in the Evening project');
  await open(page, FIRST('step-builder'));
  const axe = await new AxeBuilder({ page }).withTags(axeTags).analyze();
  expect(axe.violations).toEqual([]);
});
