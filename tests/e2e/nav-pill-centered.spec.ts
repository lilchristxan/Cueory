import { expect, test } from '@playwright/test';
import { markGameRulesSeen } from './clock';

test.beforeEach(async ({ page }) => {
  await markGameRulesSeen(page);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('cueory-promo-seen', String(Date.now()));
      localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
    } catch { /* optional storage */ }
  });
});

const sizes = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

for (const size of sizes) {
  test(`the nav pill's own centre sits on the page centre at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/support');
    const box = (await page.getByRole('navigation', { name: 'main', exact: true }).boundingBox())!;
    const pillCentre = box.x + box.width / 2;
    expect(Math.abs(pillCentre - size.width / 2)).toBeLessThanOrEqual(1);
    // The search button stays just to the right of the pill.
    const search = (await page.getByRole('button', { name: 'search the site' }).boundingBox())!;
    expect(search.x).toBeGreaterThanOrEqual(box.x + box.width);
    expect(search.x - (box.x + box.width)).toBeLessThanOrEqual(24);
  });
}

for (const size of [{ width: 820, height: 1180 }, { width: 1024, height: 800 }]) {
  test(`pill, search, logo and account button do not overlap at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/support');
    const header = page.locator('header[data-scroll-header]');
    const boxes: { name: string; x: number; y: number; width: number; height: number }[] = [];
    const items = {
      logo: header.getByRole('link', { name: /home$/ }),
      pill: page.getByRole('navigation', { name: 'main', exact: true }),
      search: page.getByRole('button', { name: 'search the site' }),
      account: header.locator('[data-account-toggle]'),
    };
    for (const [name, locator] of Object.entries(items)) {
      if (await locator.first().isVisible()) boxes.push({ name, ...(await locator.first().boundingBox())! });
    }
    // At 820 the bar is hidden (the menu panel is the nav), so only logo and account exist; at 1024 all four do.
    expect(boxes.length).toBe(size.width >= 1024 ? 4 : 2);
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart, `${a.name} overlaps ${b.name}`).toBe(true);
      }
    }
  });
}
