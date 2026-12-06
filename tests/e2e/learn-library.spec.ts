import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { loadCourseCurriculum } from '../../src/lessons/curriculum-v4-load';
import { sentenceCase } from '../../src/scripts/unitmastery';
import { contentCatalog } from '../lessonroutes';

// Curriculum draft 4: one unit per module M00 to M17; lessons are its blocks.
const source = loadCourseCurriculum();
const totalLessons = source.units.reduce((sum, unit) =>
  sum + unit.topics.reduce((count, topic) => count + topic.lessons.length, 0), 0);
const catalog = contentCatalog();
const deck = JSON.parse(readFileSync(new URL('../../content/cards/study-skills-01.json', import.meta.url), 'utf8')) as {
  cards: { id: string }[];
};

test('the library shows real counts from the CSV and a link only to an open lesson', async ({ page }) => {
  expect(source.units).toHaveLength(18);
  const response = await page.goto('/learn');
  expect(response?.status()).toBe(200);
  await expect(page.locator('main h1')).toHaveText('Medical-Surgical I');
  await expect(page.getByTestId('curriculum-summary')).toContainText(
    source.units.length + ' units · ' + totalLessons + ' lessons'
  );
  await expect(page.getByTestId('curriculum-summary')).not.toContainText('coming soon');

  const cards = page.locator('main [data-unit-id]');
  await expect(cards).toHaveCount(source.units.length);
  const headings = cards.getByRole('heading', { level: 3 });
  await expect(headings).toHaveText(source.units.map((unit) => sentenceCase(unit.title)));
  for (const unit of source.units) {
    const card = page.locator('main [data-unit-id="' + unit.id + '"]');
    const name = card.getByRole('link', { name: sentenceCase(unit.title), exact: true });
    await expect(name).toHaveAttribute('href', '/learn/medsurg/' + unit.id.toLowerCase());
    await expect(card.getByRole('link')).toHaveCount(1);
    expect((await page.request.get('/learn/medsurg/' + unit.id.toLowerCase())).status()).toBe(200);
  }

  // Scoped to the open-lesson card: the course continue link also names the lesson.
  const start = page.locator('main [data-open-lesson]').getByRole('link', { name: /how to study for nursing school/i });
  await expect(start).toHaveAttribute('href', '/learn/study-skills');
  await expect(page.getByText('Sample', { exact: true })).toBeVisible();
  const text = await page.locator('main').textContent() ?? '';
  for (const removed of ['ways to study', 'nothing is locked', 'planned units', 'every unit, one loop', 'No lessons yet']) {
    expect(text).not.toContain(removed);
  }
  const destination = await page.goto('/learn/study-skills');
  expect(destination?.status()).toBe(200);
});

test('the featured lesson link keeps a 44px keyboard target with visible focus', async ({ page }) => {
  await page.goto('/learn');
  const start = page.locator('main').getByRole('link', { name: 'Start the lesson: how to study for nursing school' });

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
  await expect(page.getByTestId('library-progress-text')).toHaveText('2 of ' + cards.length + ' cards');
  await expect(page.getByTestId('library-progress-bar')).toHaveJSProperty('value', 2);
  await expect(page.getByTestId('library-progress-bar')).toHaveJSProperty('max', cards.length);
});

test('the library card carries the progress and the start button; the course-wide figure appears only with several open lessons', async ({ page, browser }) => {
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const bare = await plain.newPage();
  await bare.goto('/learn');
  const openCount = await bare.locator('[data-lesson-start]').count();
  expect(openCount).toBeGreaterThan(0);
  const startHref = await bare.locator('[data-lesson-start]').first().getAttribute('href');
  expect(startHref).toMatch(/\/learn\//);
  if (openCount === 1) {
    // One open lesson: the card above already shows the same progress and the same start button, so there is no second bar.
    await expect(bare.getByTestId('course-progress-bar')).toHaveCount(0);
    await expect(bare.getByTestId('course-continue')).toHaveCount(0);
    await expect(bare.getByTestId('library-progress-text')).toHaveText(/^0 of \d+ cards$/);
  } else {
    await expect(bare.getByTestId('course-progress-text')).toHaveText('0% studied');
    await expect(bare.getByTestId('course-continue')).toHaveAttribute('href', /\/learn\//);
  }
  await plain.close();

  await page.goto('/learn');
  const start = page.locator('[data-lesson-start]').first();
  await expect(start).toHaveAttribute('aria-label', /^Start the lesson: /);
  expect(((await start.boundingBox())?.height) ?? 0).toBeGreaterThanOrEqual(44);
  if (openCount > 1) {
    const link = page.getByTestId('course-continue');
    await expect(link).toHaveAttribute('aria-label', /^Continue: /);
    const ids = deck.cards.map((card) => card.id);
    await page.evaluate((all: string[]) => {
      localStorage.setItem('cueory-progress', JSON.stringify({
        version: 1, onboarding: { course: null, examDate: null, done: false },
        decks: { 'study-skills-01': { know: all.slice(0, 1), learning: all.slice(1, 2), starred: [] } },
      }));
      window.dispatchEvent(new StorageEvent('storage', { key: 'cueory-progress' }));
    }, ids);
    await expect(page.getByTestId('course-progress-text')).toContainText('% studied');
  }
});

test('progress refreshes after another tab saves and forgets its cards', async ({ page, context }) => {
  await page.goto('/learn');
  const progress = page.getByTestId('library-progress-text');
  await expect(progress).toHaveText('0 of ' + deck.cards.length + ' cards');

  const other = await context.newPage();
  await other.goto('/learn/study-skills');
  await other.evaluate((ids: string[]) => {
    localStorage.setItem('cueory-progress', JSON.stringify({
      version: 1, onboarding: { course: null, examDate: null, done: false },
      decks: { 'study-skills-01': { know: [ids[0]], learning: [ids[1]], starred: [] } },
    }));
  }, deck.cards.map(card => card.id));
  await expect(progress).toHaveText('2 of ' + deck.cards.length + ' cards');
  await expect(page.getByTestId('library-progress-bar')).toHaveJSProperty('value', 2);

  await other.evaluate(() => localStorage.removeItem('cueory-progress'));
  await expect(progress).toHaveText('0 of ' + deck.cards.length + ' cards');
  await expect(page.getByTestId('library-progress-bar')).toHaveJSProperty('value', 0);
  await other.close();
});

test('the course index keeps internal planning notes and statuses out of the page', async ({ page }) => {
  await page.goto('/learn');
  const text = await page.locator('main').textContent() ?? '';
  expect(text).not.toContain('ADPIE and NCJMM first; everything after is practiced through them');
  expect(text).not.toContain('not started');
  await expect(page.locator('main .unit-panel')).toHaveCount(0);
});

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1440, height: 900 },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the units list fits ${width}px in ${scheme} mode without accessibility errors`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/learn');
      await expect(page.getByTestId('unit-list')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(accessibility.violations.map((violation) => violation.id + ': ' + violation.help)).toEqual([]);
    });
  }
}

test.describe('library without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('shows every unit as a link to its plan, since the list stays open', async ({ page }) => {
    const response = await page.goto('/learn');
    expect(response?.status()).toBe(200);
    await expect(page.locator('[data-unit-id]')).toHaveCount(source.units.length);

    for (const unit of source.units) {
      const card = page.locator('[data-unit-id="' + unit.id + '"]');
      await expect(card.getByRole('heading', { level: 3, name: sentenceCase(unit.title) })).toBeVisible();
      await expect(card.getByRole('progressbar', { name: 'Mastery of ' + sentenceCase(unit.title) + ': 0%' })).toBeVisible();
    }
    await expect(page.locator('[data-open-lesson]')).toHaveCount(catalog.lessons.length);
  });
});

test.describe('Med-Surg units list', () => {
  test('the heading is centred and its button collapses and expands the list', async ({ page }) => {
    await page.goto('/learn');
    const toggle = page.getByRole('button', { name: 'Units', exact: true });
    const list = page.getByTestId('unit-list');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveAttribute('aria-controls', 'units-list');
    await expect(list).toBeVisible();
    const box = (await toggle.boundingBox())!;
    const main = (await page.locator('main').boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - (main.x + main.width / 2))).toBeLessThanOrEqual(2);
    expect(box.height).toBeGreaterThanOrEqual(43.9);

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(list).toBeHidden();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(list).toBeVisible();
    await toggle.click();
    await expect(list).toBeHidden();
    await toggle.click();
    await expect(list).toBeVisible();
  });

  test('the toggle shows a visible focus ring', async ({ page }) => {
    await page.goto('/learn');
    const toggle = page.getByRole('button', { name: 'Units', exact: true });
    await toggle.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const outline = await toggle.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
  });

  test('units are plain sentence-case links with no boxes, numbers, chevrons or plan links', async ({ page }) => {
    await page.goto('/learn');
    const list = page.getByTestId('unit-list');
    await expect(list.getByRole('link', { name: 'Body basics and nursing language', exact: true })).toHaveAttribute('href', '/learn/medsurg/m00');
    await expect(list.getByText('See the full unit plan')).toHaveCount(0);
    await expect(page.getByText('See the full unit plan')).toHaveCount(0);
    await expect(list.locator('svg, button')).toHaveCount(0);
    await expect(list.getByText(/^\d+$/)).toHaveCount(0);
    const text = (await list.textContent()) ?? '';
    expect(text).not.toMatch(/[>›]/);
    for (const item of await list.locator('[data-unit-id]').all()) {
      const style = await item.evaluate((el) => {
        const s = getComputedStyle(el);
        return { border: s.borderTopWidth, bg: s.backgroundColor, shadow: s.boxShadow };
      });
      expect(style.border).toBe('0px');
      expect(style.bg).toBe('rgba(0, 0, 0, 0)');
      expect(style.shadow).toBe('none');
    }
  });

  test('every unit is just its name and a mastery bar, with generous space before the next unit', async ({ page }) => {
    await page.goto('/learn');
    const units = page.getByTestId('unit-list').locator('[data-unit-id]');
    await expect(units).toHaveCount(source.units.length);
    const first = source.units[0]!;
    const bar = page.getByRole('progressbar', { name: 'Mastery of ' + sentenceCase(first.title) + ': 0%' });
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute('max', '100');
    // No percentage text on screen (Christian, 1 Dec 2026): the number is in the bar's accessible name.
    await expect(units.first()).not.toContainText('%');
    for (const unit of source.units) {
      await expect(page.getByRole('progressbar', { name: 'Mastery of ' + sentenceCase(unit.title) + ': 0%' })).toHaveCount(1);
    }
    const barBox = (await bar.boundingBox())!;
    expect(barBox.height).toBeLessThanOrEqual(8);
    const secondLink = units.nth(1).getByRole('link');
    const firstItem = (await units.first().boundingBox())!;
    const second = (await secondLink.boundingBox())!;
    expect(second.y - (firstItem.y + firstItem.height)).toBeGreaterThanOrEqual(32);
  });

  test('a soft light runs along each bar a few times, and never under reduced motion', async ({ page }) => {
    await page.goto('/learn');
    const track = page.locator('[data-unit-track]').first();
    const motion = () => track.evaluate((el) => {
      const after = getComputedStyle(el, '::after');
      return { name: after.animationName, runs: after.animationIterationCount, seconds: parseFloat(after.animationDuration) };
    });
    const on = await motion();
    expect(on.name).toBe('unit-bar-sheen');
    // It stops by itself in under 5 seconds (WCAG 2.2.2).
    expect(Number(on.runs) * on.seconds).toBeLessThan(5);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    expect((await motion()).name).toBe('none');
  });

  test('saved Med-Surg answers fill the bar in the browser', async ({ page }) => {
    // The saved answers are stamped with the browser's own current day and clock, so they are always fresh. The engine
    // fades a level once its cards are overdue (module-path.ts), so a day fixed in the test would stop filling the bar
    // two days later (it did, from 2 Dec 2026).
    await page.addInitScript(() => {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const events: unknown[] = [];
      for (const level of ['remember', 'understand', 'apply']) {
        for (let index = 0; index < 8; index++) {
          events.push({
            course: 'med-surg', module: 'm00', lesson: 'm00-l01', concept: 'm00-l01', level, item: `${level}-${index}`,
            correct: true, day, at: now.getTime() - (30 - index) * 1000, technique: 'learning questions',
          });
        }
      }
      window.localStorage.setItem('cueory-adaptive', JSON.stringify({ version: 1, events }));
    });
    await page.goto('/learn');
    const unit = page.locator('[data-unit-id="M00"]');
    const lessons = source.units[0]!.topics.flatMap((topic) => topic.lessons).length;
    const expected = Math.floor(100 / lessons);
    await expect(unit.getByRole('progressbar')).toHaveAccessibleName(`Mastery of Body basics and nursing language: ${expected}%`);
    await expect(unit).not.toContainText('%');
  });
});
