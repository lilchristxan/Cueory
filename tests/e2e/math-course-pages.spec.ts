import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { markGameRulesSeen } from './clock';

test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

const pages = [
  { path: '/learn/math', heading: 'Nursing math' },
  { path: '/learn/math/oral-meds', heading: 'oral meds' },
  { path: '/learn/math/critical-care-drips', heading: 'critical-care drips' },
  { path: '/learn/math/lesson-map', heading: 'lesson map' },
  { path: '/learn/math/card', heading: 'my math card' },
  { path: '/learn/math/credits', heading: 'credits & sources' },
  { path: '/learn/math/worksheet', heading: 'nursing math · worksheet A' },
] as const;

for (const { path, heading } of pages) {
  test(`${path} has its heading, no sideways scroll, and passes the accessibility scan`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
}

/**
 * Seeds the on-device adaptive record the way the practice pages write it, stamped with the CURRENT time so it never goes
 * stale: Oral Meds has one skill in each of four states and Math Refresh has one proficient skill.
 */
async function seedProgress(page: Page): Promise<void> {
  const DAY = 86_400_000;
  const now = Date.now();
  const stamp = (daysAgo: number, order: number) => {
    const at = now - daysAgo * DAY - 10_000 + order;
    return { at, day: new Date(at).toISOString().slice(0, 10) };
  };
  const event = (lesson: string, activity: string, correct: boolean, when: { at: number; day: string }, item = `sample-${activity}-1`) => ({
    course: 'med-math', module: lesson.split('-')[0], lesson, concept: lesson, level: 'apply', item, activity, correct, ...when,
  });
  const events = [
    ...[2, 1, 0].map((d, i) => event('mm2-l01', 'step-builder', true, stamp(d, i), `sample-step-builder-${i + 1}`)),
    event('mm2-l01', 'quiz', true, stamp(0, 20)),
    event('mm2-l01', 'pump', false, stamp(0, 30)),
    ...[1, 2, 3].map((n) => event('mm1-l02', 'step-builder', true, stamp(0, 40 + n), `sample-step-builder-${n}`)),
  ];
  await page.addInitScript((record) => localStorage.setItem('cueory-adaptive', JSON.stringify(record)), { version: 1, events });
}

test('the course home shows 10 unit cards whose titles open the unit pages, and a jump list to them', async ({ page }) => {
  await page.goto('/learn/math');
  await expect(page.getByRole('heading', { level: 1, name: 'Nursing math' })).toBeVisible();
  await expect(page.getByText('Course', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /more about this course/i })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Each module ends with' })).toBeVisible();
  await expect(page.getByText('Course final:')).toBeVisible();
  const cards = page.getByTestId('math-modules').locator('li[data-module]');
  await expect(cards).toHaveCount(10);
  await expect(cards.nth(4).getByRole('heading', { level: 3 }).getByRole('link')).toHaveAttribute('href', '/learn/math/oral-meds');
  const jump = page.getByRole('navigation', { name: 'Jump to a unit' }).getByRole('link');
  await expect(jump).toHaveCount(10);
  await expect(jump.nth(4)).toHaveAttribute('href', '#unit-oral-meds');
  await expect(jump.nth(4)).toHaveAccessibleName(/^05\s*Oral meds/i);
});

test('with no saved answers every skill is not started, course mastery is 0 and up next starts the first skill', async ({ page }) => {
  await page.goto('/learn/math');
  const squares = page.locator('[data-skill]');
  const count = await squares.count();
  expect(count).toBeGreaterThanOrEqual(30);
  for (let i = 0; i < count; i++) await expect(squares.nth(i)).toHaveAttribute('data-level', 'not-started');
  await expect(page.getByTestId('math-continue').locator('svg[role="img"]')).toHaveAttribute('aria-label', 'Course mastery: 0 percent');
  await expect(page.getByTestId('math-continue').getByRole('link', { name: 'Start' })).toHaveAttribute('href', '/learn/math/math-refresh/practice/step-builder');
});

test('skill squares take their level and accessible name from the answers saved on this device', async ({ page }) => {
  await seedProgress(page);
  await page.goto('/learn/math');
  const oral = page.locator('[data-module="oral-meds"]');
  await expect(oral.getByRole('link', { name: 'Step builder, Mastered' })).toHaveAttribute('data-level', 'mastered');
  await expect(oral.getByRole('link', { name: 'Quiz, Familiar' })).toHaveAttribute('data-level', 'familiar');
  await expect(oral.getByRole('link', { name: 'Program the pump, Attempted' })).toHaveAttribute('data-level', 'attempted');
  await expect(oral.getByRole('link', { name: 'Is this safe?, Not started' })).toHaveAttribute('data-level', 'not-started');
  await expect(page.locator('[data-module="math-refresh"]').getByRole('link', { name: 'Step builder, Proficient' })).toBeVisible();
  await expect(oral.getByText('1 of 4 skills proficient')).toBeVisible();
  // Each level has its own shape, not only its own color: the filled share and the check differ.
  const shapes = await oral.locator('.mc-skill-sq').evaluateAll((links) => links.map((link) => `${link.getAttribute('data-level')}:${link.querySelectorAll('.mc-sq-fill').length}:${link.querySelectorAll('.mc-sq-check').length}:${link.querySelector('.mc-sq-fill')?.getAttribute('height') ?? 0}`));
  expect(new Set(shapes).size).toBe(4);
  const percent = Number((await page.getByTestId('math-continue').locator('svg[role="img"]').getAttribute('aria-label'))!.match(/(\d+) percent/)![1]);
  expect(percent).toBeGreaterThan(0);
  await expect(page.getByTestId('math-continue').locator('.mc-ring-text')).toHaveText(`${percent}%`);
  // Up next picks up the begun skill answered most recently: the pump the student just got wrong.
  const next = page.getByTestId('math-continue');
  await expect(next.getByText('Up next', { exact: true })).toBeVisible();
  await expect(next.getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/learn/math/oral-meds/practice/pump');
});

test('the legend names all five levels and what each means', async ({ page }) => {
  await page.goto('/learn/math');
  const legend = page.getByTestId('math-legend');
  for (const name of ['Not started', 'Attempted', 'Familiar', 'Proficient', 'Mastered']) await expect(legend.getByText(name, { exact: true })).toBeVisible();
  await expect(legend.locator('li')).toHaveCount(5);
  await expect(legend).toContainText('Last three right, on three days');
});

test('the legend meanings are visible text on a phone too, and nothing scrolls sideways at 390, 820 or 1440', async ({ page }) => {
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/learn/math');
    const means = page.getByTestId('math-legend').locator('.mc-legend-means');
    await expect(means).toHaveCount(5);
    for (let i = 0; i < 5; i++) await expect(means.nth(i)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${width}`).toBe(true);
  }
});

test('what is not offered yet is one quiet coming soon row, not a dead button', async ({ page }) => {
  await page.goto('/learn/math');
  const soon = page.getByTestId('math-quizzes-soon');
  await expect(soon).toContainText('Coming soon');
  await expect(soon.getByRole('link')).toHaveCount(0);
  await expect(soon.getByRole('button')).toHaveCount(0);
});

test('the jump list opens a unit, and on a phone it is a row of number chips with names for screen readers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/math');
  const chip = page.getByRole('link', { name: /^10\s*Critical-care drips/i });
  const box = (await chip.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  // The name is visually hidden (a 1 px box clipped to nothing) but still in the page for screen readers. Check that
  // directly: toBeInViewport only measures the box, and WebKit and Firefox count a clipped 1 px box as in view.
  const hidden = await chip.locator('.mc-jump-name').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { clip: cs.clipPath, width: parseFloat(cs.width), height: parseFloat(cs.height), position: cs.position };
  });
  expect(hidden).toEqual({ clip: 'inset(50%)', width: 1, height: 1, position: 'absolute' });
  await expect(chip).toHaveAccessibleName(/Critical-care drips/i);
  await chip.click();
  await expect(page.locator('#unit-critical-care-drips')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('on a wide screen the jump list is a sidebar that names each unit and stays in view while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/learn/math');
  const nav = page.getByRole('navigation', { name: 'Jump to a unit' });
  await expect(nav.getByText('Oral meds')).toBeVisible();
  const first = (await nav.boundingBox())!;
  const unit = (await page.locator('[data-module="oral-meds"]').boundingBox())!;
  expect(first.x + first.width).toBeLessThanOrEqual(unit.x);
  await page.evaluate(() => window.scrollTo(0, 900));
  await expect(nav.getByRole('link', { name: /Math refresh/i })).toBeInViewport();
});

test('every skill square and link is at least 44 px tall and nothing scrolls sideways at phone width', async ({ page }) => {
  await seedProgress(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/math');
  const heights = await page.locator('.mc-skill-sq, .mc-unit-name a').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the course home continue card is one calm row: ring and text side by side, one button, nothing wrapped', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/learn/math');
  const card = page.getByTestId('math-continue');
  await expect(card.getByText('Up next', { exact: true })).toBeVisible();
  await expect(card).not.toContainText(/sample progress|lessons done/i);
  await expect(card.getByRole('link')).toHaveCount(1);
  await expect(card.getByRole('button')).toHaveCount(0);
  const ring = await card.locator('.mc-ring').boundingBox();
  const body = await card.locator('.mc-console-body').boundingBox();
  const sub = card.locator('.mc-console-sub');
  await expect(sub).toHaveCount(0);
  await expect(card.getByText(/Course mastery/)).toHaveCount(0);
  expect(body!.x).toBeGreaterThan(ring!.x + ring!.width - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const button = await card.getByRole('link', { name: 'Start' }).boundingBox();
  expect(button!.height).toBeGreaterThanOrEqual(44);
});

test('where practice is open the course home does not say practice is coming soon', async ({ page }) => {
  await page.goto('/learn/math');
  await expect(page.getByTestId('math-preview-note')).toHaveCount(0);
  await expect(page.getByText('Practice is coming soon')).toHaveCount(0);
});

test('unit cards are one column of full-width cards on every screen size', async ({ page }) => {
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/learn/math');
    const columns = await page.getByTestId('math-modules').evaluate((list) => getComputedStyle(list).display === 'flex' && getComputedStyle(list).flexDirection);
    expect(columns, `${width}`).toBe('column');
  }
});

test('the oral meds page links its practice tiles to the practice routes', async ({ page }) => {
  await page.goto('/learn/math/oral-meds');
  const tile = (key: string) => page.getByTestId('practice-tiles').locator(`[data-tile="${key}"]`);
  await expect(tile('step-builder')).toHaveAttribute('href', '/learn/math/oral-meds/practice/step-builder');
  await expect(tile('measure-it')).toHaveAttribute('href', '/learn/math/oral-meds/practice/measure-it');
  await expect(tile('is-this-safe')).toHaveAttribute('href', '/learn/math/oral-meds/practice/is-this-safe');
  await expect(tile('learn')).toHaveAttribute('href', '/learn/math/oral-meds/practice/quiz');
  await expect(tile('worksheet')).toHaveAttribute('href', '/learn/math/worksheet');
  await expect(page.getByTestId('three-ways')).toContainText('Does it make sense?');
});

test('credits appear only on the credits page', async ({ page }) => {
  await page.goto('/learn/math/credits');
  await expect(page.getByRole('link', { name: 'Servier Medical Art' })).toBeVisible();
  for (const path of ['/learn/math', '/learn/math/oral-meds', '/learn/math/lesson-map', '/learn/math/card']) {
    await page.goto(path);
    await expect(page.locator('main')).not.toContainText('Servier');
  }
});

test('the worksheet has ten problems and a bonus, no answers in the page until an item is checked, and no key page', async ({ page }) => {
  const key = await page.request.get('/learn/math/worksheet-key');
  expect(key.status()).toBe(404);
  const html = await (await page.request.get('/learn/math/worksheet')).text();
  for (const sample of ['1,000 mg/g', '154 lb ÷ 2.2', '11:00 pm', '25 mg × 1 tablet']) expect(html).not.toContain(sample);
  await page.goto('/learn/math/worksheet');
  const items = page.getByTestId('worksheet-problems').locator('li');
  await expect(items).toHaveCount(11);
  await expect(page.getByRole('link', { name: 'setups and answers' })).toHaveCount(0);
  await expect(page.getByTestId('worksheet-revealed')).toHaveCount(0);
  await expect(page.getByTestId('worksheet-solutions')).toHaveCount(0);
  await expect(page.locator('a[href*="worksheet-key"]')).toHaveCount(0);
  const first = items.first();
  const answerFiles: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/worksheet-answers')) answerFiles.push(new URL(request.url()).pathname); });
  // Nothing is revealed until the student submits an answer of their own.
  await first.getByRole('button', { name: 'check my work' }).click();
  await expect(first.getByRole('status')).toContainText('type your answer first');
  await expect(page.getByTestId('worksheet-revealed')).toHaveCount(0);
  expect(answerFiles).toEqual([]);
  await first.getByLabel(/your answer/).fill('250');
  await first.getByRole('button', { name: 'check my work' }).click();
  await expect(first.getByTestId('worksheet-revealed')).toContainText('answer: 250 mg');
  await expect(page.getByTestId('worksheet-revealed')).toHaveCount(1);
  // Checking one item loads only that item's file, never the whole sheet.
  expect(answerFiles).toEqual(['/learn/math/worksheet-answers/1.json']);
  expect(await page.content()).not.toContain('11:00 pm');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.mc-top')).toBeHidden();
  await expect(first.getByRole('button', { name: 'check my work' })).toBeHidden();
});

test('the worksheet, bonus included, prints on one US Letter page', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can print a page to PDF here.');
  await page.goto('/learn/math/worksheet');
  await expect(page.getByTestId('worksheet-problems').locator('li')).toHaveCount(11);
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.fonts.ready);
  const pdf = await page.pdf({ format: 'Letter', preferCSSPageSize: true, printBackground: true });
  const pages = pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? [];
  expect(pages.length).toBe(1);
});
