import { expect, test, type Page } from '@playwright/test';

const supportedProjects = new Set(['phone', 'desktop']);
const board = (page: Page) => page.getByTestId('labelit');

test.describe('Label it page', () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!supportedProjects.has(test.info().project.name), 'Task 408 covers phone and desktop only');
    await page.goto('/learn/study-skills/label-it');
  });

  test('shows the heading, the drawing with its credit, and the lesson link, with no helper copy', async ({ page }) => {
    await expect(page).toHaveTitle('Label it: Lesson 1 · cueory');
    await expect(page.locator('main h1')).toHaveText('Label it');
    await expect(page.getByRole('img', { name: 'a simple drawing of a house with four labels' })).toBeVisible();
    await expect(page.getByText('drawing: cueory, an everyday sample made for this page')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to the lesson' })).toHaveAttribute('href', '/learn/study-skills');
    await expect(page.getByTestId('label-it-sample-note')).toHaveCount(0);
    await expect(page.locator('main [data-testid="info-tip"], main button[aria-label="Label it"]')).toHaveCount(0);
    await expect(page.getByText('How to study for nursing school · Lesson 1', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('the drawing fills the column and every mask has a 44 px target', async ({ page }) => {
    await expect(page.getByTestId('cover-1')).toBeVisible();
    const image = await board(page).locator('img').boundingBox();
    const column = await page.locator('main h1').evaluate((h) => (h.parentElement as HTMLElement).getBoundingClientRect().width);
    expect(image!.width).toBeGreaterThan(column - 2);
    for (let n = 1; n <= 4; n++) {
      const box = await page.getByTestId(`cover-${n}`).boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(43.5);
      expect(box!.height).toBeGreaterThanOrEqual(43.5);
    }
  });

  test('hide all, guess one: the asked mask is marked by more than colour and nothing leaks before reveal', async ({ page }) => {
    const live = page.getByTestId('labelit-live');
    await expect(page.getByTestId('labelit-status')).toHaveText('1 of 4');
    for (let n = 1; n <= 4; n++) await expect(page.getByTestId(`cover-${n}`)).toHaveAccessibleName(`Label ${n} of 4, hidden`);
    await expect(page.getByTestId('cover-1')).toHaveAttribute('aria-current', 'true');
    await expect(page.getByTestId('cover-1')).toHaveText('?');
    await expect(page.getByTestId('cover-2')).not.toHaveText('?');
    const outline = (n: number) => page.getByTestId(`cover-${n}`).evaluate((e) => {
      const style = getComputedStyle(e);
      return style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth);
    });
    expect(await outline(1)).toBeGreaterThanOrEqual(3);
    expect(await outline(2)).toBe(0);
    await expect(board(page)).not.toContainText(/roof|chimney|window|door/);

    await page.getByRole('button', { name: 'Show', exact: true }).click();
    await expect(page.getByTestId('cover-1')).toHaveAccessibleName('Label 1 of 4: roof');
    await expect(live).toHaveText('Label 1 of 4: roof.');
    await expect(board(page).getByRole('button', { name: 'Still learning' })).toBeFocused();

    await page.keyboard.press('2');
    await expect(live).toHaveText('roof: Know it. Next: label 2 of 4.');
    await expect(page.getByTestId('labelit-status')).toHaveText('2 of 4');
    await expect(page.getByTestId('cover-2')).toHaveAttribute('aria-current', 'true');
    await expect(page.getByTestId('cover-1')).toHaveAccessibleName('Label 1 of 4: roof');
    await expect(page.getByTestId('cover-3')).toHaveAccessibleName('Label 3 of 4, hidden');
  });

  test('Space and Enter reveal the asked mask; tapping another mask jumps to it', async ({ page }) => {
    await page.locator('main h1').click();
    await page.keyboard.press('Space');
    await expect(page.getByTestId('cover-1')).toHaveAccessibleName('Label 1 of 4: roof');
    await page.getByTestId('cover-3').click();
    await expect(page.getByTestId('cover-3')).toHaveAttribute('aria-current', 'true');
    await expect(page.getByTestId('cover-3')).toHaveAccessibleName('Label 3 of 4, hidden');
    await page.getByTestId('cover-3').click();
    await expect(page.getByTestId('cover-3')).toHaveAccessibleName('Label 3 of 4: window');
    await page.getByTestId('cover-1').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('cover-2')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByTestId('cover-1')).toBeFocused();
  });

  test('hide one, guess one covers only the asked mask', async ({ page }) => {
    await page.getByRole('button', { name: 'Hide one, guess one' }).click();
    await expect(page.getByRole('button', { name: 'Hide one, guess one' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('cover-1')).toHaveAccessibleName('Label 1 of 4, hidden');
    await expect(page.getByTestId('cover-2')).toHaveAccessibleName('Label 2 of 4: chimney');
    await expect(page.getByTestId('cover-4')).toHaveAccessibleName('Label 4 of 4: door');
    await page.getByRole('button', { name: 'Show', exact: true }).click();
    await expect(page.getByTestId('cover-1')).toHaveAccessibleName('Label 1 of 4: roof');
  });

  test('the end screen shows the result, then studies only the missed ones, or starts again', async ({ page }) => {
    const grade = async (name: 'Know it' | 'Still learning') => {
      await page.getByRole('button', { name: 'Show', exact: true }).click();
      await board(page).getByRole('button', { name, exact: true }).click();
    };
    await grade('Know it');
    await grade('Still learning');
    await grade('Know it');
    await grade('Know it');
    await expect(page.getByTestId('labelit-result')).toBeFocused();
    await expect(page.getByTestId('labelit-result')).toContainText('3 of 4 known');
    await expect(page.getByTestId('labelit-live')).toHaveText('door: Know it. 3 of 4 known.');
    await board(page).getByRole('button', { name: 'Study the ones I missed' }).click();
    await expect(page.getByTestId('labelit-status')).toHaveText('1 of 1');
    await expect(page.getByTestId('cover-2')).toHaveAccessibleName('Label 2 of 4, hidden');
    await expect(page.getByTestId('cover-1')).toHaveAccessibleName('Label 1 of 4: roof, known');
    await grade('Know it');
    await expect(page.getByTestId('labelit-result')).toContainText('4 of 4 known');
    await expect(board(page).getByRole('button', { name: 'Study the ones I missed' })).toHaveCount(0);
    await board(page).getByRole('button', { name: 'Again', exact: true }).click();
    await expect(page.getByTestId('cover-1')).toHaveAccessibleName('Label 1 of 4, hidden');
    await expect(page.getByTestId('labelit-status')).toHaveText('1 of 4');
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
