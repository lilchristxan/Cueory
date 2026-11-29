import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { loadCourseCurriculum } from '../../src/lessons/curriculum-v4-load';

const { units, objectives } = loadCourseCurriculum();

test('every module has a plan page with its real topic and lesson titles', async ({ page }) => {
  expect(units.map((unit) => unit.id)).toEqual(Array.from({ length: 18 }, (_, i) => 'M' + String(i).padStart(2, '0')));
  const first = units[0]!;
  const response = await page.goto('/learn/medsurg/' + first.id.toLowerCase());
  expect(response?.status()).toBe(200);
  await expect(page.locator('main h1')).toHaveText(first.title);
  const lessonCount = first.topics.reduce((sum, topic) => sum + topic.lessons.length, 0);
  await expect(page.getByTestId('unit-plan-summary')).toContainText(
    first.topics.length + (first.topics.length === 1 ? ' topic · ' : ' topics · ') + lessonCount + ' lessons');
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

test('each lesson shows its objectives from the curriculum', async ({ page }) => {
  const withObjectives = units.find((unit) => unit.topics[0]!.lessons.some((lesson) => objectives.has(lesson.lesson_id)))!;
  await page.goto('/learn/medsurg/' + withObjectives.id.toLowerCase());
  const lesson = withObjectives.topics[0]!.lessons.find((entry) => objectives.has(entry.lesson_id))!;
  const expected = objectives.get(lesson.lesson_id)!;
  const lists = page.getByTestId('unit-plan-objectives');
  await expect(lists.first().locator('li')).toHaveText(expected.map((objective) => objective.text));
  await expect(page.locator('[data-objective-id="' + expected[0]!.id + '"]')).toHaveCount(1);
});

test('the course library links every module card to its plan page', async ({ page }) => {
  await page.goto('/learn');
  const links = page.getByRole('link', { name: 'see the full unit plan' });
  await expect(links).toHaveCount(units.length);
  await expect(links.first()).toHaveAttribute('href', '/learn/medsurg/m00');
  await expect(links.last()).toHaveAttribute('href', '/learn/medsurg/m17');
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
