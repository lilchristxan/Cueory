import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Med math on the on-device adaptive store (cueory-adaptive): answering a practice question changes "next for you",
 * and "download my progress" and "forget my progress" include the new key. Everything stays in this browser.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch {
      // Storage is blocked: nothing to set up.
    }
  });
});

const KEY = 'cueory-adaptive';
const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), KEY);
const next = (page: Page) => page.getByTestId('math-next-for-you');

async function ready(page: Page, route: string) {
  await page.goto(route);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, { timeout: 15_000 });
}

test('answering a practice question updates next for you, on the unit page', async ({ page }) => {
  await ready(page, '/learn/math/units-conversions');
  await expect(next(page)).toHaveAccessibleName('Next for you: Units and conversions');
  await expect(next(page)).toHaveAttribute('href', '/learn/math/units-conversions/practice/step-builder');
  expect(await stored(page)).toBeNull();

  // Answer the oral meds quiz wrongly, with the keyboard.
  await ready(page, '/learn/math/oral-meds/practice/quiz');
  await expect(page.getByTestId('board-root')).toBeVisible();
  const samples = JSON.parse(readFileSync('content/samples/math-practice.json', 'utf8')) as { problems: { quiz: { rightIndex: number } } };
  const wrong = samples.problems.quiz.rightIndex === 0 ? 1 : 0;
  // Number keys act only while focus is inside the question (#1317), so move focus there first.
  await page.getByTestId(`choice-${wrong + 1}`).focus();
  await page.keyboard.press(`Digit${wrong + 1}`);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('choice-' + (wrong + 1))).toContainText('Not this one');
  await expect.poll(async () => (await stored(page))?.events?.length).toBe(1);
  const record = await stored(page);
  expect(record.version).toBe(1);
  expect(record.events[0]).toMatchObject({ course: 'med-math', module: 'mm2', lesson: 'mm2-l01', concept: 'mm2-l01', level: 'understand', correct: false });
  // Only the fixed fields are kept: no question text, choices or typed answers.
  expect(Object.keys(record.events[0]).sort()).toEqual(['activity', 'at', 'concept', 'correct', 'course', 'day', 'item', 'lesson', 'level', 'module', 'options', 'technique'].sort());

  // The unit page guides within its own unit.
  await ready(page, '/learn/math/oral-meds');
  await expect(next(page)).toHaveAccessibleName('Next for you: Tablets and liquids');
  // The review opens the activity that was missed, so finishing it answers that review.
  await expect(next(page)).toHaveAttribute('href', '/learn/math/oral-meds/practice/quiz');
  await ready(page, '/learn/math/units-conversions');
  await expect(next(page)).toHaveAccessibleName('Next for you: Units and conversions');
  const box = await next(page).boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a step builder answer is saved, and download and forget include the adaptive key', async ({ page }) => {
  await ready(page, '/learn/math/units-conversions/practice/step-builder');
  await expect(page.getByTestId('board-root')).toBeVisible();
  await page.getByRole('button', { name: 'Check my answer' }).click();
  expect(await stored(page)).toBeNull(); // nothing entered yet, so nothing was judged
  await page.getByTestId('step-answer').fill('1');
  await page.getByRole('button', { name: 'Check my answer' }).click();
  await expect.poll(async () => (await stored(page))?.events?.length).toBe(1);
  expect((await stored(page)).events[0]).toMatchObject({ lesson: 'mm1-l01', level: 'apply', technique: 'fill in the blank', correct: false });

  await ready(page, '/account');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'download my progress' }).click();
  const file = await downloading;
  const content = JSON.parse(readFileSync((await file.path())!, 'utf8'));
  expect(content.adaptive.version).toBe(1);
  expect(content.adaptive.events).toHaveLength(1);

  await page.getByRole('button', { name: 'forget my progress on this device' }).click();
  await expect(page.getByRole('button', { name: 'Yes, forget it' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Done. Your progress is no longer saved on this device.')).toBeFocused();
  expect(await stored(page)).toBeNull();

  await ready(page, '/learn/math/units-conversions');
  await expect(next(page)).toHaveAccessibleName('Next for you: Units and conversions');
});

test('a number-format prompt on the step builder is not saved as an answer', async ({ page }) => {
  await ready(page, '/learn/math/units-conversions/practice/step-builder');
  await page.getByTestId('step-answer').fill('1,0');
  await page.getByRole('button', { name: 'Check my answer' }).click();
  await expect(page.getByTestId('step-format')).toContainText('Check the number format');
  expect(await stored(page)).toBeNull();
});

test('the step builder keeps an answer typed before hydration', async ({ page }) => {
  let releaseHydration = () => {};
  const hydration = new Promise<void>((resolve) => { releaseHydration = resolve; });
  await page.route(/\/_astro\/ScratchBoardPractice\.[^/]+\.js$/, async (route) => {
    await hydration;
    await route.continue();
  });

  const answer = page.getByTestId('step-answer');
  try {
    await page.goto('/learn/math/units-conversions/practice/step-builder', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('astro-island[ssr]').filter({ has: answer })).toHaveCount(1);
    await answer.fill('1,0');
  } finally {
    releaseHydration();
  }

  await expect(page.locator('astro-island[ssr]').filter({ has: answer })).toHaveCount(0);
  await expect(answer).toHaveValue('1,0');
  await page.getByRole('button', { name: 'Check my answer' }).click();
  await expect(page.getByTestId('step-format')).toContainText('Check the number format');
  expect(await stored(page)).toBeNull();
});

test('the step builder keeps a unit picked before hydration', async ({ page }) => {
  let releaseHydration = () => {};
  const hydration = new Promise<void>((resolve) => { releaseHydration = resolve; });
  await page.route(/\/_astro\/ScratchBoardPractice\.[^/]+\.js$/, async (route) => {
    await hydration;
    await route.continue();
  });

  const unit = page.getByTestId('step-unit');
  let chosen = '';
  try {
    await page.goto('/learn/math/units-conversions/practice/step-builder', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('astro-island[ssr]').filter({ has: unit })).toHaveCount(1);
    chosen = await unit.locator('option').nth(1).getAttribute('value') ?? '';
    await unit.selectOption(chosen);
  } finally {
    releaseHydration();
  }

  await expect(page.locator('astro-island[ssr]').filter({ has: unit })).toHaveCount(0);
  await expect(unit).toHaveValue(chosen);
});
