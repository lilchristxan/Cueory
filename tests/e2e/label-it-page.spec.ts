import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const supportedProjects = new Set(['phone', 'desktop']);
const board = (page: Page) => page.getByTestId('labelit');
const cards = (page: Page) => page.getByTestId('card-count');
/** Writes since the page loaded, apart from the site-wide visit clock the glove note keeps in session storage (on /privacy). */
const writes = (page: Page) =>
  page.evaluate(() => (window as unknown as { __writes: string[] }).__writes.filter((write) => !write.includes('cueory-glove-note')));

/** A point on the picture, as shares of its width and height, in page coordinates. */
async function at(page: Page, x: number, y: number) {
  const box = (await page.locator('.li-stage-edit').boundingBox())!;
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const a = await at(page, ...from);
  const b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await page.mouse.up();
}

async function click(page: Page, x: number, y: number) {
  const p = await at(page, x, y);
  await page.mouse.click(p.x, p.y);
}

test.describe('Label it page', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!supportedProjects.has(test.info().project.name), 'Task 408 covers phone and desktop only');
    // Record every write to browser storage after the page has loaded.
    await page.addInitScript(() => {
      const writes: string[] = [];
      (window as unknown as { __writes: string[] }).__writes = writes;
      const proto = Storage.prototype;
      for (const name of ['setItem', 'removeItem', 'clear'] as const) {
        const original = proto[name];
        proto[name] = function (this: Storage, ...args: never[]) {
          writes.push(`${name}:${String(args[0])}`);
          return (original as (...a: unknown[]) => unknown).apply(this, args);
        } as never;
      }
      const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!;
      Object.defineProperty(document, 'cookie', {
        get: () => cookie.get!.call(document),
        set: (value: string) => {
          writes.push(`cookie:${value}`);
          cookie.set!.call(document, value);
        },
      });
      const open = indexedDB.open.bind(indexedDB);
      indexedDB.open = ((...args: Parameters<typeof open>) => {
        writes.push('indexedDB.open');
        return open(...args);
      }) as typeof indexedDB.open;
    });
    await page.goto('/learn/study-skills/label-it');
    await expect(cards(page)).toHaveText('4 cards');
    await page.evaluate(() => ((window as unknown as { __writes: string[] }).__writes.length = 0));
  });

  test('shows the logo, the title, the built-in picture with four masks and the tools, with no helper copy', async ({ page }) => {
    await expect(page).toHaveTitle('Label it: Lesson 1 · cueory');
    await expect(page.locator('main h1')).toHaveText('Label it');
    await expect(page.getByRole('link', { name: 'cueory home' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to the lesson', exact: true })).toHaveAttribute('href', '/learn/study-skills');
    await expect(page.getByRole('link', { name: 'Close', exact: true })).toHaveAttribute('href', '/learn/study-skills');
    for (const name of ['Select', 'Rectangle', 'Ellipse', 'Polygon', 'Text', 'Group', 'Ungroup', 'Undo', 'Redo', 'Delete', 'Zoom out', 'Zoom in']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('radio', { name: 'Hide all, guess one' })).toBeChecked();
    await expect(page.getByLabel('Header')).toHaveValue('House');
    await expect(page.getByLabel('Back extra')).toHaveAttribute('placeholder', 'Add a note');
    await expect(page.getByRole('link', { name: 'Sign in to save' })).toBeVisible();
    await expect(board(page).locator('[data-shape]')).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  test('settings holds the picture choice and its credit', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('radio', { name: 'Built-in picture' })).toBeChecked();
    await expect(page.getByText('drawing: cueory, an everyday sample made for this page')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('radio', { name: 'Built-in picture' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
  });

  test('an own picture is read into memory only', async ({ page }) => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const requests: string[] = [];
    page.on('request', (request) => request.method() !== 'GET' && requests.push(request.url()));
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByTestId('own-picture').setInputFiles({ name: 'mine.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('radio', { name: 'Own picture' })).toBeChecked();
    await expect(cards(page)).toHaveText('0 cards');
    await expect(page.getByLabel('Header')).toHaveValue('');
    await expect(page.locator('.li-svg image')).toHaveAttribute('href', /^data:image\/png/);
    await page.getByTestId('own-picture').setInputFiles({ name: 'mine.txt', mimeType: 'text/plain', buffer: Buffer.from('no') });
    await expect(page.getByRole('alert')).toContainText('Choose a PNG, JPEG, WebP or GIF');
    expect(requests).toEqual([]);
    expect(await writes(page)).toEqual([]);
  });

  test('draws each shape by mouse, groups, reviews in both modes, toggles masks, rates, and writes nothing to storage', async ({ page }) => {
    // Start empty: marquee-select everything, then Delete.
    await drag(page, [0.03, 0.03], [0.97, 0.97]);
    await page.keyboard.press('Delete');
    await expect(cards(page)).toHaveText('0 cards');
    await expect(board(page).locator('[data-shape]')).toHaveCount(0);

    // Mouse: rectangle, ellipse, polygon, text.
    await page.getByRole('button', { name: 'Rectangle' }).click();
    await drag(page, [0.1, 0.1], [0.3, 0.3]);
    await expect(cards(page)).toHaveText('1 card');
    await page.getByRole('button', { name: 'Ellipse' }).click();
    await drag(page, [0.5, 0.1], [0.7, 0.3]);
    await expect(cards(page)).toHaveText('2 cards');
    await page.getByRole('button', { name: 'Polygon' }).click();
    await click(page, 0.1, 0.5);
    await click(page, 0.3, 0.5);
    await click(page, 0.2, 0.7);
    await page.keyboard.press('Enter');
    await expect(cards(page)).toHaveText('3 cards');
    await page.getByRole('button', { name: 'Text' }).click();
    await click(page, 0.5, 0.6);
    await page.getByRole('textbox', { name: 'Text' }).fill('note');
    await page.keyboard.press('Enter');
    await expect(board(page).locator('[data-shape]')).toHaveCount(4);
    await expect(cards(page)).toHaveText('3 cards');
    await expect(page.getByRole('button', { name: 'Text: note' })).toBeVisible();

    // Select, move and resize by mouse, then undo.
    await page.getByRole('button', { name: 'Select' }).click();
    const first = board(page).locator('[data-shape]').first();
    const before = (await first.boundingBox())!;
    const start = await at(page, 0.2, 0.2);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 20, start.y + 10, { steps: 4 });
    await page.mouse.up();
    const moved = (await first.boundingBox())!;
    expect(moved.x).toBeGreaterThan(before.x + 10);
    await page.getByRole('button', { name: 'Undo' }).click();
    expect((await first.boundingBox())!.x).toBeCloseTo(before.x, 0);
    await page.getByRole('button', { name: 'Redo' }).click();
    expect((await first.boundingBox())!.x).toBeCloseTo(moved.x, 0);
    const handle = page.locator('.li-handle[data-handle="se"]');
    const hb = (await handle.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 + 30, hb.y + hb.height / 2 + 20, { steps: 4 });
    await page.mouse.up();
    expect((await first.boundingBox())!.width).toBeGreaterThan(moved.width + 10);

    // Group the rectangle and the ellipse with the keyboard: one card.
    await board(page).getByRole('button', { name: /^Mask 1 of 3/ }).focus();
    await page.keyboard.press('Enter');
    await board(page).getByRole('button', { name: /^Mask 2 of 3/ }).focus();
    await page.keyboard.press('Shift+Enter');
    await page.getByRole('button', { name: 'Group', exact: true }).click();
    await expect(cards(page)).toHaveText('2 cards');
    await expect(page.locator('.li-badge')).toHaveText('Group');
    await page.getByRole('button', { name: 'Ungroup', exact: true }).click();
    await expect(cards(page)).toHaveText('3 cards');
    await expect(page.locator('.li-badge')).toHaveCount(0);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+g' : 'Control+g');
    await expect(cards(page)).toHaveText('2 cards');

    // Review, hide all guess one: the asked group is the target, the polygon is plain.
    await page.getByRole('button', { name: 'Study', exact: true }).click();
    await expect(page.getByTestId('review-count')).toContainText('1 of 2');
    await expect(board(page).getByTestId('target-mask')).toHaveCount(2);
    await expect(page.locator('.li-svg .li-mask')).toHaveCount(1);
    await expect(page.locator('.li-ring')).toHaveCount(2);
    await expect(page.locator('.li-question')).toHaveCount(2);
    await page.getByRole('button', { name: 'Show answer' }).click();
    await expect(page.locator('.li-outline')).toHaveCount(2);
    await expect(page.locator('.li-svg .li-mask')).toHaveCount(1);
    await page.getByRole('button', { name: 'Toggle masks' }).click();
    await expect(page.locator('.li-svg .li-mask')).toHaveCount(0);
    await page.getByRole('button', { name: 'Toggle masks' }).click();
    await expect(page.locator('.li-svg .li-mask')).toHaveCount(1);
    await page.getByRole('button', { name: 'Again', exact: true }).click();
    await expect(page.getByTestId('review-count')).toContainText('1 of 2');

    // Hide one, guess one, set from review settings: only the asked mask (now the polygon) is covered.
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('radio', { name: 'Hide one, guess one' }).click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.locator('.li-svg .li-mask')).toHaveCount(0);
    await expect(board(page).getByTestId('target-mask')).toHaveCount(1);
    await page.getByRole('button', { name: 'Show answer' }).click();
    await expect(page.locator('.li-svg .li-mask')).toHaveCount(0);
    await page.getByRole('button', { name: 'Toggle masks' }).click();
    await expect(page.locator('.li-svg .li-mask')).toHaveCount(2);
    await page.getByRole('button', { name: 'Hard', exact: true }).click();
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: 'Good', exact: true }).click();
    await page.getByRole('button', { name: 'Show answer' }).click();
    await page.getByRole('button', { name: 'Easy', exact: true }).click();
    await expect(page.getByTestId('review-done')).toContainText('Session complete');
    await page.getByTestId('review-done').getByRole('button', { name: 'Back to editing' }).click();
    await expect(cards(page)).toHaveText('2 cards');

    expect(await writes(page)).toEqual([]);
    expect(await page.evaluate(() => localStorage.length)).toBe(0);
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key !== 'cueory-glove-note'))).toEqual([]);
  });

  test('draws each shape by keyboard: place, move with arrows, resize with Shift and arrows, delete', async ({ page }) => {
    await page.getByRole('button', { name: 'Select' }).focus();
    const canvas = page.getByRole('group', { name: /^Picture/ });
    await canvas.focus();
    // Remove the four starting masks one by one: select with Enter, then Delete.
    for (let n = 0; n < 4; n++) {
      await board(page).locator('[data-shape]').first().focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Delete');
    }
    await expect(cards(page)).toHaveText('0 cards');

    let expected = 0;
    for (const name of ['Rectangle', 'Ellipse', 'Polygon']) {
      await page.getByRole('button', { name }).focus();
      await page.keyboard.press('Enter');
      await canvas.focus();
      await page.keyboard.press('Enter');
      expected++;
      await expect(cards(page)).toHaveText(`${expected} ${expected === 1 ? 'card' : 'cards'}`);
      const shape = page.locator('[data-shape][data-selected]');
      await expect(shape).toHaveCount(1);
      const before = (await shape.boundingBox())!;
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowDown');
      const moved = (await shape.boundingBox())!;
      expect(moved.x).toBeGreaterThan(before.x);
      expect(moved.y).toBeGreaterThan(before.y);
      await page.keyboard.press('Shift+ArrowRight');
      await page.keyboard.press('Shift+ArrowRight');
      expect((await shape.boundingBox())!.width).toBeGreaterThan(moved.width);
      await page.keyboard.press('Shift+ArrowLeft');
      await page.keyboard.press('Shift+ArrowLeft');
      await page.keyboard.press('Shift+ArrowLeft');
      expect((await shape.boundingBox())!.width).toBeLessThan(moved.width);
    }
    // Text: Enter on the picture opens a box; type, Enter.
    await page.getByRole('button', { name: 'Text' }).focus();
    await page.keyboard.press('Enter');
    await canvas.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('textbox', { name: 'Text' }).fill('words');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Text: words' })).toBeVisible();
    await expect(cards(page)).toHaveText('3 cards');

    // Delete removes the selected mask.
    await board(page).getByRole('button', { name: /^Mask 3 of 3/ }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Delete');
    await expect(cards(page)).toHaveText('2 cards');
    expect(await writes(page)).toEqual([]);
  });

  test('zoom in, out and Fit change the picture size', async ({ page }) => {
    const stage = page.locator('.li-stage-edit');
    const base = (await stage.boundingBox())!.width;
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.locator('.li-zoom-value')).toHaveText('150%');
    expect((await stage.boundingBox())!.width).toBeGreaterThan(base * 1.4);
    await page.getByRole('button', { name: 'Fit' }).click();
    await expect(page.locator('.li-zoom-value')).toHaveText('100%');
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect(page.locator('.li-zoom-value')).toHaveText('75%');
  });

  test('review on the phone and desktop layouts shows the asked mask as a "?" with a dashed ring, and a reduced-motion setting is honoured', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'Study', exact: true }).click();
    await expect(page.locator('.li-question').first()).toHaveText('?');
    const ring = await page.locator('.li-ring').first().evaluate((node) => getComputedStyle(node).strokeDasharray);
    expect(ring).not.toBe('none');
    await expect(page.getByRole('button', { name: 'Show answer' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Good', exact: true })).toBeFocused();
    const transition = await page.getByRole('button', { name: 'Good', exact: true }).evaluate((node) => getComputedStyle(node).transitionDuration);
    expect(Number.parseFloat(transition)).toBeLessThan(0.001);
  });

  test('"Toggle masks" is readable from its first frame after "Show answer"', async ({ page }) => {
    await page.getByRole('button', { name: 'Study', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible();
    // Read inside the page, one frame after the press: a check from outside comes too late to see a 0.15 s fade.
    const first = await page.evaluate(() => new Promise<{ words: string; color: string; background: string; fades: number }>((done) => {
      const show = document.querySelector<HTMLButtonElement>('.li-foot .li-pill')!;
      show.addEventListener('click', () => requestAnimationFrame(() => {
        const button = document.querySelector<HTMLButtonElement>('.li-foot .li-pill')!;
        const style = getComputedStyle(button);
        done({ words: button.textContent!.trim(), color: style.color, background: style.backgroundColor, fades: button.getAnimations().length });
      }));
      show.click();
    }));
    expect(first.words).toBe('Toggle masks');
    expect(first.background).not.toBe(first.color);
    expect(first.fades).toBe(0);
  });
});

test.describe('label it without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('keeps the lesson fallback available', async ({ page }) => {
    test.skip(!supportedProjects.has(test.info().project.name), 'Task 408 covers phone and desktop only');
    const response = await page.goto('/learn/study-skills/label-it');
    expect(response?.status()).toBe(200);
    const html = await response!.text();
    expect(html).toContain('<noscript>');
    expect(html).toContain('JavaScript is required to use this diagram.');
    expect(html).toContain('<a href="/learn/study-skills">Read the lesson</a>.');
    await expect(page.locator('main h1')).toHaveText('Label it');
    await expect(page.getByTestId('labelit')).toHaveCount(0);
    const lessonLink = page.getByRole('link', { name: 'Back to the lesson', exact: true });
    await expect(lessonLink).toBeVisible();
    await expect(lessonLink).toHaveAttribute('href', '/learn/study-skills');
  });
});
