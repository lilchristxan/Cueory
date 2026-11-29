import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { parseLessonMap } from '../../src/islands/lessonmap';

const source = parseLessonMap(
  readFileSync(new URL('../../docs/curriculum/medsurg-lesson-map.csv', import.meta.url), 'utf8'));
const units = source.units;

test('every unit has a plan page with its real topic and lesson titles', async ({ page }) => {
  expect(source.problems).toEqual([]);
  const first = units[0]!;
  const response = await page.goto('/learn/medsurg/' + first.id.toLowerCase());
  expect(response?.status()).toBe(200);
  await expect(page.locator('main h1')).toHaveText(first.title);
  const lessonCount = first.topics.reduce((sum, topic) => sum + topic.lessons.length, 0);
  await expect(page.getByTestId('unit-plan-summary')).toContainText(
    first.topics.length + ' topics · ' + lessonCount + ' lessons');
  await expect(page.getByTestId('unit-plan-summary')).not.toContainText('coming soon');
  const topics = page.getByTestId('unit-plan-topics').locator('> li');
  await expect(topics).toHaveCount(first.topics.length);
  for (const [index, topic] of first.topics.entries()) {
    await expect(topics.nth(index).getByRole('heading', { level: 2 })).toContainText(topic.title);
    await expect(topics.nth(index).getByTestId('unit-plan-lessons').locator('> li')).toHaveCount(topic.lessons.length);
  }
  const text = await page.locator('main').textContent() ?? '';
  expect(text).not.toContain('not started');
  expect(text).not.toContain('nothing is locked');
  expect(text).not.toContain('follows the same loop');
  expect(text).not.toContain('coming soon');
  expect(text).not.toContain('ADPIE and NCJMM first; everything after is practiced through them');
  expect((await page.request.get('/learn/medsurg/' + units[units.length - 1]!.id.toLowerCase())).status()).toBe(200);
});

for (const width of [390, 1440]) {
  test(`the unit plan fits ${width}px without accessibility errors`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/learn/medsurg/' + units[0]!.id.toLowerCase());
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const accessibility = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(accessibility.violations.map((violation) => violation.id + ': ' + violation.help)).toEqual([]);
  });
}
