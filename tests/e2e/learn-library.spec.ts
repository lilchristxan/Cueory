import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { parseLessonMap } from '../../src/islands/lessonmap';
import { studyModes } from '../../src/config/modes';
import { unitAvailability } from '../../src/lessons/availability';
import { contentCatalog } from '../lessonroutes';

const sourceCsv = readFileSync(new URL('../../docs/curriculum/medsurg-lesson-map.csv', import.meta.url), 'utf8');
const source = parseLessonMap(sourceCsv);
const totalLessons = source.units.reduce((sum, unit) =>
  sum + unit.topics.reduce((count, topic) => count + topic.lessons.length, 0), 0);
const catalog = contentCatalog();
const deck = JSON.parse(readFileSync(new URL('../../content/cards/study-skills-01.json', import.meta.url), 'utf8')) as {
  cards: { id: string }[];
};

test('the library shows real counts from the CSV and a link only to an open lesson', async ({ page }) => {
  expect(source.problems).toEqual([]);
  const response = await page.goto('/learn');
  expect(response?.status()).toBe(200);
  await expect(page.locator('main h1')).toHaveText('med-surg i');
  await expect(page.getByTestId('curriculum-summary')).toContainText(
    source.units.length + ' planned units · ' + totalLessons + ' lessons'
  );
  await expect(page.getByTestId('curriculum-summary')).toContainText('coming soon');

  const cards = page.locator('main [data-unit-id]');
  await expect(cards).toHaveCount(source.units.length);
  const headings = cards.getByRole('heading', { level: 3 });
  await expect(headings).toHaveText(source.units.map((unit) => unit.title));
  for (const unit of source.units) {
    const card = page.locator('main [data-unit-id="' + unit.id + '"]');
    const available = unitAvailability(catalog.lessons, unit.id);
    const summary = card.locator('summary');
    await expect(summary).toContainText(available.hasLessons ? available.open.length + ' open now' : 'coming soon');
    await expect(summary).toContainText(unit.topics.reduce((sum, topic) => sum + topic.lessons.length, 0).toString());
    await summary.click();
    if (available.hasLessons) {
      await expect(card.getByTestId('unit-empty-state')).toHaveCount(0);
      for (const lesson of available.open) {
        await expect(card.getByRole('link', { name: lesson.name })).toHaveAttribute('href', lesson.href);
        expect((await page.request.get(lesson.href)).status()).toBe(200);
      }
    } else {
      await expect(card.getByTestId('unit-empty-state')).toHaveText('no lessons yet · coming soon');
      await expect(card.locator('a')).toHaveCount(1);
    }
    const planLink = card.getByRole('link', { name: 'see the full unit plan' });
    await expect(planLink).toHaveAttribute('href', '/learn/medsurg/' + unit.id.toLowerCase());
    expect((await page.request.get('/learn/medsurg/' + unit.id.toLowerCase())).status()).toBe(200);
    await summary.click();
  }

  // Scoped to the open-lesson card: the course continue link also names the lesson.
  const start = page.locator('main [data-open-lesson]').getByRole('link', { name: /how to study for nursing school/i });
  await expect(start).toHaveAttribute('href', '/learn/study-skills');
  await expect(page.getByText('open now · sample')).toBeVisible();
  await expect(page.getByText(studyModes.filter((mode) => mode.link).length + ' ways to study', { exact: false })).toBeVisible();
  await expect(page.getByText(deck.cards.length + ' sample cards', { exact: false })).toBeVisible();
  const destination = await page.goto('/learn/study-skills');
  expect(destination?.status()).toBe(200);
});

test('the featured lesson link keeps a 44px keyboard target with visible focus', async ({ page }) => {
  await page.goto('/learn');
  const start = page.locator('main').getByRole('link', { name: 'start the lesson: how to study for nursing school' });

  await start.focus();
  await expect(start).toBeFocused();
  const visibleFocus = await start.evaluate((element) => {
    const style = getComputedStyle(element);
    return element.matches(':focus-visible') && style.outlineStyle !== 'none' &&
      Number.parseFloat(style.outlineWidth) > 0 && style.outlineColor !== 'transparent';
  });
  expect(visibleFocus).toBe(true);

  const target = await start.boundingBox();
  expect(target?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(target?.height ?? 0).toBeGreaterThanOrEqual(44);
  await Promise.all([page.waitForURL(/\/learn\/study-skills\/?$/), page.keyboard.press('Enter')]);
});

test('the library uses actual device progress, not a sample percentage from the design', async ({ page }) => {
  const cards = deck.cards;
  await page.addInitScript((ids: string[]) => {
    localStorage.setItem('cueory-progress', JSON.stringify({
      version: 1, onboarding: { course: null, examDate: null, done: false },
      decks: { 'study-skills-01': { know: [ids[0]], learning: [ids[1]], starred: [] } },
    }));
  }, cards.map((card) => card.id));
  await page.goto('/learn');
  await expect(page.getByTestId('library-progress-text')).toHaveText('2 of ' + cards.length + ' cards studied on this device');
  await expect(page.getByTestId('library-progress-bar')).toHaveJSProperty('value', 2);
  await expect(page.getByTestId('library-progress-bar')).toHaveJSProperty('max', cards.length);
});

test('the course figure and continue link default without progress and follow device progress', async ({ page, browser }) => {
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const bare = await plain.newPage();
  await bare.goto('/learn');
  await expect(bare.getByTestId('course-progress-text')).toHaveText('0% of open lesson cards studied on this device');
  await expect(bare.getByTestId('course-continue')).toHaveAttribute('href', /\/learn\//);
  await plain.close();

  await page.goto('/learn');
  await expect(page.getByTestId('course-progress-text')).toHaveText('0% of open lesson cards studied on this device');
  await expect(page.getByTestId('course-progress-bar')).toHaveJSProperty('value', 0);
  const link = page.getByTestId('course-continue');
  await expect(link).toHaveAccessibleName(/^Continue: .+/);
  const box = await link.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  const defaultHref = await link.getAttribute('href');

  const ids = deck.cards.map((card) => card.id);
  await page.evaluate((all: string[]) => {
    localStorage.setItem('cueory-progress', JSON.stringify({
      version: 1, onboarding: { course: null, examDate: null, done: false },
      decks: { 'study-skills-01': { know: all.slice(0, 1), learning: all.slice(1, 2), starred: [] } },
    }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'cueory-progress' }));
  }, ids);
  const open = await page.locator('[data-library-progress-bar]').count();
  expect(open).toBeGreaterThan(0);
  await expect(page.getByTestId('course-progress-text')).not.toHaveText('0% of open lesson cards studied on this device');
  await expect(page.getByTestId('course-progress-text')).toContainText('% of open lesson cards studied on this device');
  await expect(page.getByTestId('course-progress-bar')).not.toHaveJSProperty('value', 0);
  await expect(link).toHaveAttribute('href', /\/learn\//);
  expect(defaultHref).toBeTruthy();
});

test('progress refreshes after another tab saves and forgets its cards', async ({ page, context }) => {
  await page.goto('/learn');
  const progress = page.getByTestId('library-progress-text');
  await expect(progress).toHaveText('0 of ' + deck.cards.length + ' cards studied on this device');

  const other = await context.newPage();
  await other.goto('/learn/study-skills');
  await other.evaluate((ids: string[]) => {
    localStorage.setItem('cueory-progress', JSON.stringify({
      version: 1, onboarding: { course: null, examDate: null, done: false },
      decks: { 'study-skills-01': { know: [ids[0]], learning: [ids[1]], starred: [] } },
    }));
  }, deck.cards.map(card => card.id));
  await expect(progress).toHaveText('2 of ' + deck.cards.length + ' cards studied on this device');
  await expect(page.getByTestId('library-progress-bar')).toHaveJSProperty('value', 2);

  await other.evaluate(() => localStorage.removeItem('cueory-progress'));
  await expect(progress).toHaveText('0 of ' + deck.cards.length + ' cards studied on this device');
  await expect(page.getByTestId('library-progress-bar')).toHaveJSProperty('value', 0);
  await other.close();
});

test('the course index keeps internal planning notes and statuses out of the page', async ({ page }) => {
  await page.goto('/learn');
  const text = await page.locator('main').textContent() ?? '';
  expect(text).not.toContain('ADPIE and NCJMM first; everything after is practiced through them');
  expect(text).not.toContain('not started');
  const first = source.units[0]!;
  const details = page.locator('main [data-unit-id="' + first.id + '"] details');
  await expect(details.locator('li')).toHaveCount(first.topics.length);
  await expect(details.locator('li')).toHaveText(first.topics.map((topic) => topic.title));
});

test('native unit disclosures open and close by keyboard', async ({ page }) => {
  await page.goto('/learn');
  const first = page.locator('main [data-unit-id]').first();
  const summary = first.locator('summary');
  const topics = first.locator('details li');

  await expect(topics.first()).toBeHidden();
  await summary.focus();
  await expect(summary).toBeFocused();
  await summary.press('Enter');
  await expect(first.locator('details')).toHaveAttribute('open', '');
  await expect(topics.first()).toBeVisible();
  await summary.press('Space');
  await expect(first.locator('details')).not.toHaveAttribute('open', '');
  await expect(topics.first()).toBeHidden();
});

for (const { width, height, columns } of [
  { width: 390, height: 844, columns: 1 },
  { width: 820, height: 1180, columns: 2 },
  { width: 1440, height: 900, columns: 3 },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the unit grid fits ${width}px in ${scheme} mode without accessibility errors`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/learn');
      const renderedColumns = await page.getByTestId('unit-grid').evaluate((grid) =>
        getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length);
      expect(renderedColumns).toBe(columns);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(accessibility.violations.map((violation) => violation.id + ': ' + violation.help)).toEqual([]);
    });
  }
}

test.describe('library without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('keeps every planned unit available as a keyboard-operated disclosure', async ({ page }) => {
    const response = await page.goto('/learn');
    expect(response?.status()).toBe(200);
    await expect(page.locator('[data-unit-id]')).toHaveCount(source.units.length);

    const firstUnit = source.units[0]!;
    const first = page.locator('[data-unit-id="' + firstUnit.id + '"]');
    const summary = first.locator('summary');
    await expect(first.getByRole('heading', { level: 3, name: firstUnit.title })).toBeVisible();
    await summary.focus();
    await expect(summary).toBeFocused();
    await summary.press('Enter');
    await expect(first.locator('details')).toHaveAttribute('open', '');
    await expect(first.locator('ul').first().locator('li')).toHaveText(firstUnit.topics.map((topic) => topic.title));

    if (!unitAvailability(catalog.lessons, firstUnit.id).hasLessons) {
      await expect(first.getByTestId('unit-empty-state')).toHaveText('no lessons yet · coming soon');
      await expect(first.locator('a')).toHaveCount(1);
    }
    await summary.press('Space');
    await expect(first.locator('details')).not.toHaveAttribute('open', '');
    await expect(page.locator('[data-open-lesson]')).toHaveCount(catalog.lessons.length);
  });
});
