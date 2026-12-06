import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// The label-it editor (Christian, 2026-11-26: "make it editable for users"): covers can be added, named, moved, resized
// and deleted, by pointer and by keyboard, and a student can use a picture of their own. Nothing is saved or uploaded.
const URL = '/learn/study-skills/label-it';
const open = async (page: import('@playwright/test').Page) => {
  await page.goto(URL);
  await page.getByTestId('label-it-edit').click();
  await expect(page.getByTestId('label-editor')).toBeVisible();
};
const covers = (page: import('@playwright/test').Page) => page.getByTestId('label-editor-cover');

test('the editor opens with the page\'s covers and their words, and cancel changes nothing', async ({ page }) => {
  await open(page);
  await expect(covers(page)).toHaveCount(4);
  // One field shows the selected cover's words; nothing is selected at first.
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await covers(page).first().focus();
  await expect(page.getByRole('textbox', { name: 'words under cover 1' })).toHaveValue('roof');
  await page.getByRole('button', { name: 'cancel' }).click();
  await expect(page.getByTestId('label-editor')).toHaveCount(0);
  await expect(page.getByTestId('label-it-edit')).toBeVisible();
});

test('add, name, move and resize by keyboard, undo, then study the edited set', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'add a cover' }).click();
  await expect(covers(page)).toHaveCount(5);
  // A cover with no words blocks studying, and the page says why.
  const start = page.getByRole('button', { name: 'start studying' });
  await expect(start).toBeDisabled();
  await expect(page.getByText('type the words under every cover first.')).toBeVisible();
  await page.getByRole('textbox', { name: 'words under cover 5' }).fill('garden');
  await expect(start).toBeEnabled();

  const fifth = covers(page).nth(4);
  await fifth.focus();
  const before = (await fifth.boundingBox())!;
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  const after = (await fifth.boundingBox())!;
  expect(after.x).toBeGreaterThan(before.x);
  expect(after.height).toBeGreaterThan(before.height);

  await page.getByRole('button', { name: 'undo' }).click();
  expect((await fifth.boundingBox())!.height).toBeCloseTo(before.height, 0);
  await page.getByRole('button', { name: 'redo' }).click();

  await start.click();
  await expect(page.getByTestId('label-editor')).toHaveCount(0);
  // The study board now has five covers, and a way back to Cueory's drawing.
  await expect(page.getByRole('button', { name: "back to cueory's drawing" })).toBeVisible();
  await page.getByRole('button', { name: "back to cueory's drawing" }).click();
  await expect(page.getByRole('button', { name: "back to cueory's drawing" })).toHaveCount(0);
});

test('a cover can be drawn and dragged with a pointer, and deleted', async ({ page }) => {
  await open(page);
  const picture = page.getByTestId('label-editor-picture');
  const box = (await picture.boundingBox())!;
  // Draw on an empty part of the picture.
  await page.mouse.move(box.x + box.width * 0.05, box.y + box.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.82, { steps: 4 });
  await page.mouse.up();
  await expect(covers(page)).toHaveCount(5);
  const drawn = covers(page).nth(4);
  const first = (await drawn.boundingBox())!;
  expect(first.width).toBeGreaterThan(box.width * 0.15);

  // Drag it to the right.
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + first.width / 2 + 80, first.y + first.height / 2, { steps: 4 });
  await page.mouse.up();
  expect((await drawn.boundingBox())!.x).toBeGreaterThan(first.x + 40);

  await page.getByRole('button', { name: 'delete the selected cover' }).click();
  await expect(covers(page)).toHaveCount(4);
});

test('a student can use a picture of their own; a file that is not a picture is refused in words', async ({ page }) => {
  await open(page);
  const input = page.getByLabel('choose your own picture');
  await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByTestId('label-editor-problem')).toContainText('not a picture this page can use');
  await expect(covers(page)).toHaveCount(4);

  // A tiny real PNG (1 x 1).
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await input.setInputFiles({ name: 'mine.png', mimeType: 'image/png', buffer: png });
  await expect(covers(page)).toHaveCount(0);
  await expect(page.getByTestId('label-editor-picture').locator('img')).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  await expect(page.getByText('your own picture. it stays in this page and is not uploaded.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'start studying' })).toBeDisabled();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`axe finds nothing in the editor (${scheme}), and nothing scrolls sideways`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    await covers(page).first().focus();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

test('a selected cover can be moved and resized by tapping, with no drag and no keyboard', async ({ page }) => {
  await page.goto('/learn/study-skills/label-it');
  await page.getByTestId('label-it-edit').click();
  const cover = page.getByTestId('label-editor-cover').first();
  await cover.focus();
  const before = await cover.boundingBox();
  await page.getByTestId('label-editor-nudge').locator('summary').click();
  await page.getByRole('button', { name: 'move right' }).click();
  await page.getByRole('button', { name: 'make taller' }).click();
  const after = await cover.boundingBox();
  expect(after!.x).toBeGreaterThan(before!.x);
  expect(after!.height).toBeGreaterThan(before!.height);
});

test('an edited set does not create a saved place when none exists', async ({ page }) => {
  await page.goto('/learn/study-skills/label-it');
  await page.getByTestId('label-it-edit').click();
  await page.getByRole('button', { name: 'add a cover' }).click();
  await page.getByRole('textbox').fill('my own words');
  await page.getByRole('button', { name: 'start studying' }).click();
  const session = page.getByTestId('labelit-session');
  await session.getByRole('button', { name: 'uncover label 1', exact: true }).click();
  await session.getByRole('group', { name: 'mark label 1', exact: true }).getByRole('button', { name: 'know it', exact: true }).click();
  await page.getByTestId('cover-1').click();
  await expect(session.getByRole('group', { name: 'mark label 1', exact: true }).getByRole('button', { name: 'know it', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // Marking the original drawing saves a place; marking an edited set must leave storage empty.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('label-it');
});

test('an edited set preserves an existing original-board checkpoint byte for byte', async ({ page }) => {
  const key = 'cueory-resume';
  const readRaw = () => page.evaluate(key => localStorage.getItem(key), key);
  await page.goto(URL);
  const session = page.getByTestId('labelit-session');
  // Create a real four-cover checkpoint through the same study actions a student uses.
  const markFirst = (name: 'know it' | 'still learning') =>
    session.getByRole('group', { name: 'mark label 1', exact: true }).getByRole('button', { name, exact: true });
  await session.getByRole('button', { name: 'uncover label 1', exact: true }).click();
  await markFirst('still learning').click();
  await expect.poll(async () => JSON.parse((await readRaw()) ?? 'null')).toMatchObject({
    tool: 'label-it', page: URL, module: 'study-skills-01', totalItems: 4,
    itemIndex: 1, phase: 'working',
    answers: { roof: { mark: 'learning', round: 'current' } },
  });
  const original = await readRaw();
  expect(original).not.toBeNull();

  await page.getByTestId('label-it-edit').click();
  await expect(page.getByTestId('label-editor')).toBeVisible();
  await page.getByRole('button', { name: 'add a cover' }).click();
  await page.getByRole('textbox').fill('my own words');
  await page.getByRole('button', { name: 'start studying' }).click();
  await expect(page.getByTestId('label-editor')).toHaveCount(0);
  await expect(page.getByRole('button', { name: "back to cueory's drawing" })).toBeVisible();
  expect(await readRaw()).toBe(original);

  // A different mark in a five-cover memory-only set must not overwrite or clear that checkpoint.
  await session.getByRole('button', { name: 'uncover label 1', exact: true }).click();
  await markFirst('know it').click();
  await page.getByTestId('cover-1').click();
  await expect(markFirst('know it')).toHaveAttribute('aria-pressed', 'true');
  expect(await readRaw()).toBe(original);
  await page.evaluate(() => dispatchEvent(new Event('pagehide')));
  expect(await readRaw()).toBe(original);

  // Reload also exercises the real page-exit path. The original four-cover checkpoint must still resume.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'pick up where you left off?' })).toBeVisible();
  expect(await readRaw()).toBe(original);
  await page.getByRole('button', { name: 'continue question 2', exact: true }).click();
  await expect(page.getByTestId('cover-1')).toHaveAccessibleName('label 1: roof');
  await page.getByTestId('cover-1').click();
  await expect(markFirst('still learning')).toHaveAttribute('aria-pressed', 'true');
  await expect(markFirst('know it')).toHaveAttribute('aria-pressed', 'false');
});

test('a content-identical edited set does not inherit the original pending resume prompt', async ({ page }) => {
  const key = 'cueory-resume';
  const readRaw = () => page.evaluate(key => localStorage.getItem(key), key);
  await page.goto(URL);
  const session = page.getByTestId('labelit-session');
  await session.getByRole('button', { name: 'uncover label 1', exact: true }).click();
  await session.getByRole('group', { name: 'mark label 1', exact: true }).getByRole('button', { name: 'still learning', exact: true }).click();
  await expect.poll(async () => JSON.parse((await readRaw()) ?? 'null')).toMatchObject({
    tool: 'label-it', page: URL, totalItems: 4, itemIndex: 1,
    answers: { roof: { mark: 'learning', round: 'current' } },
  });
  await page.reload();
  const prompt = page.getByRole('heading', { name: 'pick up where you left off?' });
  await expect(prompt).toBeVisible();
  await expect(session).toHaveAttribute('inert', '');
  // Capture after reload because the original board may legitimately refresh savedAt on page exit.
  const original = await readRaw();
  expect(original).not.toBeNull();

  // Change a label and then type its original words back. Unlike undo, this produces a new set object
  // with identical serialized content, so the board must reset on the persistence-mode change alone.
  await page.getByTestId('label-it-edit').click();
  await covers(page).first().focus();
  const words = page.getByRole('textbox', { name: 'words under cover 1' });
  await expect(words).toHaveValue('roof');
  await words.fill('temporary words');
  await expect(words).toHaveValue('temporary words');
  await words.fill('roof');
  await expect(words).toHaveValue('roof');
  await page.getByRole('button', { name: 'start studying' }).click();

  await expect(page.getByRole('button', { name: "back to cueory's drawing" })).toBeVisible();
  await expect(prompt).toHaveCount(0);
  await expect(session).not.toHaveAttribute('inert', '');
  await session.getByRole('button', { name: 'uncover label 1', exact: true }).click();
  const know = session.getByRole('group', { name: 'mark label 1', exact: true }).getByRole('button', { name: 'know it', exact: true });
  await know.click();
  await page.getByTestId('cover-1').click();
  await expect(know).toHaveAttribute('aria-pressed', 'true');
  expect(await readRaw()).toBe(original);
});

test('cancelling the editor keeps the marks already made on the board', async ({ page }) => {
  await page.goto('/learn/study-skills/label-it');
  const session = page.getByTestId('labelit-session');
  const know = session.getByRole('group', { name: 'mark label 1', exact: true }).getByRole('button', { name: 'know it', exact: true });
  await session.getByRole('button', { name: 'uncover label 1', exact: true }).click();
  await know.click();
  await page.getByTestId('label-it-edit').click();
  await expect(page.getByTestId('label-editor')).toBeVisible();
  await expect(session).toBeHidden();
  await page.getByRole('button', { name: 'cancel' }).click();
  // One label shows its marks at a time: tap the uncovered label to see its mark again.
  await page.getByTestId('cover-1').click();
  await expect(know).toHaveAttribute('aria-pressed', 'true');
});
