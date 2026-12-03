import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { markGameRulesSeen } from './clock';

test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

const pages = [
  { path: '/learn/math', heading: 'nursing math' },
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

test('the course home shows 10 module cards that open their module pages', async ({ page }) => {
  await page.goto('/learn/math');
  const cards = page.getByTestId('math-modules').locator('a');
  await expect(cards).toHaveCount(10);
  await expect(page.getByTestId('math-continue').getByRole('link', { name: 'Continue' })).toHaveAttribute('href', '/learn/math/oral-meds');
  await expect(cards.nth(4)).toHaveAttribute('href', '/learn/math/oral-meds');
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
  await expect(sub).toHaveText('Oral liquids · 20 of 50 lessons');
  const lines = await sub.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
  expect(lines).toBe(1);
  expect(body!.x).toBeGreaterThan(ring!.x + ring!.width - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const button = await card.getByRole('link', { name: 'Continue' }).boundingBox();
  expect(button!.height).toBeGreaterThanOrEqual(44);
});

test('the course home says in one line that it is a preview', async ({ page }) => {
  await page.goto('/learn/math');
  await expect(page.getByTestId('math-preview-note')).toHaveText('This is a preview of the course. Practice is coming soon.');
});

test('module cards reflow 5, 3, 2, 1 columns by window width', async ({ page }) => {
  const columns = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/learn/math');
    return page.getByTestId('math-modules').evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(' ').length);
  };
  expect(await columns(1440)).toBe(5);
  expect(await columns(820)).toBe(3);
  expect(await columns(600)).toBe(2);
  expect(await columns(390)).toBe(1);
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
