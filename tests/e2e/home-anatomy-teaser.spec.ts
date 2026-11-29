import { expect, test } from '@playwright/test';

// The home page's anatomy lab section (Christian's approved rendering, 2026-11-28). It is built wherever the lab's
// drafts are (staging, previews, and the drafts build these browser tests run on); the live build leaves it out.
test.describe('home: the anatomy lab teaser', () => {
  test('the slider moves by itself until someone uses it, then it is theirs', async ({ page }) => {
    await page.goto('/');
    const section = page.locator('[data-labtease]');
    await expect(section).toHaveCount(1);
    await section.scrollIntoViewIfNeeded();
    const slider = section.getByRole('slider', { name: 'spread structures apart' });
    const sheet = section.locator('[data-labtease-sheet]:visible');
    await expect(section.getByRole('heading', { name: 'the anatomy lab' })).toBeVisible();

    // By itself: the slider leaves 0 and the picture changes with it.
    await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(2);
    await expect.poll(() => sheet.evaluate((el) => (el as HTMLElement).style.transform)).not.toBe('translate(0%, 0%)');

    // Used: it goes where it is put and stays there.
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(section).toHaveAttribute('data-labtease', 'yours');
    await expect(slider).toHaveValue('0');
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveValue('1');
    await page.waitForTimeout(600);
    await expect(slider).toHaveValue('1');
    await expect(slider).toHaveAttribute('aria-valuetext', '3%');

    // The stage is exactly one picture: the sheet is 6 pictures wide and 7 tall.
    const stage = await section.locator('.labtease-stage').boundingBox();
    const whole = await sheet.boundingBox();
    expect(whole!.width / stage!.width).toBeCloseTo(6, 1);
    expect(whole!.height / stage!.height).toBeCloseTo(7, 1);

    // Nothing here makes the page scroll sideways, and the way in is a full-size target.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const open = await section.getByTestId('labtease-open').boundingBox();
    expect(open!.height).toBeGreaterThanOrEqual(44);
    await expect(section.getByTestId('labtease-open')).toHaveAttribute('href', '/preview/anatomy-lab');
  });

  test('with reduced motion nothing moves by itself, and the slider still works', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const section = page.locator('[data-labtease]');
    await expect(section).toHaveCount(1);
    await section.scrollIntoViewIfNeeded();
    const slider = section.getByRole('slider', { name: 'spread structures apart' });
    await page.waitForTimeout(700);
    await expect(slider).toHaveValue('0');
    await slider.focus();
    await page.keyboard.press('End');
    await expect(slider).toHaveValue('36');
  });
});
