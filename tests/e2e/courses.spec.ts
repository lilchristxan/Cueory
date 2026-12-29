import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { courses } from '../../src/config/courses';

async function tabTo(page: Page, target: Locator) {
  for (let step = 0; step < 40; step++) {
    if (await target.evaluate((element) => document.activeElement === element)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Keyboard focus did not reach open course');
}

test.describe('courses page', () => {
  test('lists available and coming-soon courses', async ({ page }) => {
    await page.goto('/courses');
    await expect(page.getByRole('heading', { level: 1, name: 'courses' })).toBeVisible();

    // Med-Surg I always links to the library, including its sample and planned units.
    const medSurgConfig = courses.find((course) => course.href === '/learn');
    expect(medSurgConfig?.title).toBe('Med-Surg I');
    const medSurg = page.locator('[data-course-id="' + medSurgConfig!.id + '"]');
    await expect(medSurg.getByRole('heading', { level: 2, name: 'Med-Surg I', exact: true })).toBeVisible();
    const openLink = medSurg.getByRole('link', { name: 'Open course' });
    await expect(openLink).toHaveAttribute('href', '/learn');
    await openLink.click();
    await expect(page).toHaveURL(/\/learn\/?$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Medical-Surgical I', exact: true })).toBeVisible();
    await page.goto('/courses');

    // Other courses are coming soon
    await expect(page.getByRole('heading', { level: 2, name: 'Med-Surg II', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Mental Health' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Med Math' })).toBeVisible();

    // Small status text uses a foreground with AA contrast in both brand palettes.
    // tests/unit/tokens.test.ts verifies the ink-on-line pairing for Daytime and Evening.
    const badges = page.locator('span.bg-line', { hasText: 'coming soon' });
    await expect(badges).toHaveCount(3);
    expect(await badges.evaluateAll((elements) => elements.every((el) => el.classList.contains('text-ink')))).toBe(true);

    // Planned courses never present a dead link.
    for (const id of ['med-surg-2', 'mental-health']) {
      const card = page.locator('[data-course-id="' + id + '"]');
      await expect(card.getByText('no lessons yet · coming soon')).toBeVisible();
      await expect(card.getByRole('link')).toHaveCount(0);
    }
    // Med Math is an honest preview of its built structure (Christian, 2026-11-30): one real link, and lessons say coming soon.
    const medMath = page.locator('[data-course-id="med-math"]');
    await expect(medMath.getByText('preview · lessons coming soon')).toBeVisible();
    await expect(medMath.getByRole('link', { name: 'open the preview' })).toHaveAttribute('href', '/learn/math');
  });

  test('open course receives natural keyboard focus and Enter opens the course library', async ({ page }) => {
    await page.goto('/courses');
    const medSurgConfig = courses.find((course) => course.href === '/learn');
    const openCourse = page.locator('[data-course-id="' + medSurgConfig!.id + '"]')
      .getByRole('link', { name: 'Open course' });

    await tabTo(page, openCourse);
    await expect(openCourse).toBeFocused();
    const focus = await openCourse.evaluate((element) => {
      const style = getComputedStyle(element);
      return { kind: style.outlineStyle, width: Number.parseFloat(style.outlineWidth) };
    });
    expect(focus.kind).not.toBe('none');
    expect(focus.width).toBeGreaterThanOrEqual(1);

    await Promise.all([
      page.waitForURL(/\/learn\/?$/),
      page.keyboard.press('Enter'),
    ]);
    await expect(page.getByRole('heading', { level: 1, name: 'Medical-Surgical I', exact: true })).toBeVisible();
  });

  test('is linked from the navigation menu', async ({ page }) => {
    await page.goto('/');
    const menuButton = page.locator('button[data-menu-open]:not([data-menu-search])');
    await expect(menuButton).toBeVisible();
    await expect(menuButton).toHaveAccessibleName(/menu/);
    await menuButton.click();
    const coursesLink = page.getByRole('dialog').getByRole('link', { name: 'study', exact: true });
    await expect(coursesLink).toBeVisible();
    await expect(coursesLink).toHaveAttribute('href', '/courses');
  });
});

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1440, height: 900 },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`courses have no overflow or axe violations at ${width}px in ${scheme} mode`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await page.goto('/courses');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(accessibility.violations.map((violation) => violation.id + ': ' + violation.help)).toEqual([]);
    });
  }
}

test.describe('courses without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('keeps planned course status in words without empty links', async ({ page }) => {
    const response = await page.goto('/courses');
    expect(response?.status()).toBe(200);
    for (const id of ['med-surg-2', 'mental-health']) {
      const course = page.locator('[data-course-id="' + id + '"]');
      await expect(course.getByText('no lessons yet · coming soon')).toBeVisible();
      await expect(course.getByRole('link')).toHaveCount(0);
    }
    const preview = page.locator('[data-course-id="med-math"]');
    await expect(preview.getByText('preview · lessons coming soon')).toBeVisible();
    await expect(preview.getByRole('link', { name: 'open the preview' })).toHaveAttribute('href', '/learn/math');
  });
});
