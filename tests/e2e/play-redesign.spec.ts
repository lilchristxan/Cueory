import { expect, test } from '@playwright/test';
import { markPanelsSeen } from './clock';

test.beforeEach(async ({ page }) => {
  await markPanelsSeen(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch {
      // Optional storage
    }
  });
});

test('renders Source 3 glass layout with 3/2/1 responsive columns, bare tachyyy icon, and no horizontal overflow', async ({ page }, info) => {
  await page.goto('/play');
  await expect(page.getByRole('heading', { level: 1, name: 'six games, new every day.' })).toBeVisible();
  await expect(page.getByTestId('sample-note')).toHaveText('for now these are sample puzzles with everyday words.');
  await expect(page.locator('.play-orb')).toHaveCount(4);
  await expect(page.getByTestId('game-stats')).toBeVisible();
  await expect(page.getByText('kept on this device, never sent to us.')).toHaveCount(0);

  const tachyyySrcs = await page.locator('[data-testid="play-status-tachyyy"] .play-hub-pip img').evaluateAll((imgs) =>
    imgs.map((img) => img.getAttribute('src')),
  );
  expect(tachyyySrcs).toEqual(['/brand/games/tachyyy-bare-light.svg', '/brand/games/tachyyy-bare-dark.svg']);

  const colCount = await page.locator('.play-card-grid').evaluate((grid) =>
    getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length,
  );
  if (info.project.name.includes('desktop')) expect(colCount).toBe(3);
  else if (info.project.name.includes('tablet')) expect(colCount).toBe(2);
  else expect(colCount).toBe(1);

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const metrics = await page.evaluate(() => {
    const shell = document.querySelector('.play-shell')!;
    const statsSection = document.querySelector('[data-testid="game-stats"]')!;
    const statsHeading = statsSection.querySelector('h2')!;
    return {
      bodySize: getComputedStyle(shell).fontSize,
      statsTop: getComputedStyle(statsSection).marginTop,
      statsHeadingSize: getComputedStyle(statsHeading).fontSize,
    };
  });
  expect(metrics).toEqual({
    bodySize: '17px',
    statsTop: '32px',
    statsHeadingSize: '22px',
  });
});
