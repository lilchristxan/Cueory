import { expect, test } from '@playwright/test';
import { markGameRulesSeen } from './clock';

/**
 * The home games' "play today's" link is clipped to nothing until the keyboard reaches it. While it is revealed it must not
 * sit on a visible control: the pager dots step aside (opacity), and come back when focus leaves.
 */
test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

test('the focused "play today\'s" button overlaps no visible control, and the dots return afterwards', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
  const dots = page.locator('#daily-games [data-games-dot]');
  await dots.last().focus();
  await page.keyboard.press('Tab');
  const action = page.getByTestId('games-link');
  await expect(action).toBeFocused();
  const clash = await page.evaluate(() => {
    const sec = document.querySelector('#daily-games')!;
    const b = sec.querySelector('.games-stage-action')!.getBoundingClientRect();
    return [...sec.querySelectorAll('a[href], button')]
      .filter((el) => !el.matches('.games-stage-action'))
      .filter((el) => {
        let opacity = 1;
        for (let n: Element | null = el; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
        const r = el.getBoundingClientRect();
        return opacity > 0 && Math.min(r.right, b.right) - Math.max(r.left, b.left) > 2 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 2;
      })
      .map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim());
  });
  expect(clash).toEqual([]);
  // Shift+Tab goes back to the last dot, and the dots are drawn again.
  await page.keyboard.press('Shift+Tab');
  await expect(dots.last()).toBeFocused();
  await expect(page.locator('#daily-games .games-pager')).toHaveCSS('opacity', '1');
});
