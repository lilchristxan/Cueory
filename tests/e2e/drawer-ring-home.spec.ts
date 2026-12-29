import { expect, test, type Page } from '@playwright/test';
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

async function openDrawer(page: Page) {
  await page.getByRole('button', { name: 'open site menu', exact: true }).first().click();
  const menu = page.getByTestId('site-menu');
  await expect(menu).toBeVisible();
  return menu;
}

test('the side bar leads with a home link on a page other than home', async ({ page }) => {
  await page.goto('/support');
  const menu = await openDrawer(page);
  const rows = menu.locator('nav a');
  await expect(rows.first()).toHaveText('home');
  await expect(rows.first()).toHaveAttribute('href', '/');
});

test('the side bar has no home link on the home page', async ({ page }) => {
  await page.goto('/');
  const menu = await openDrawer(page);
  await expect(menu.locator('nav a', { hasText: /^home$/ })).toHaveCount(0);
});

for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1440, height: 900 }]] as const) {
  for (const path of ['/support', '/courses', '/']) {
    test(`the close button's focus ring sits inside the side bar (${name}, ${path})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(path);
      const menu = await openDrawer(page);
      const close = menu.getByRole('button', { name: 'close site menu' });
      await expect(close).toBeFocused();
      // The panel slides in; measure once it has settled at the left edge.
      await expect.poll(async () => Math.round((await menu.boundingBox())!.x)).toBe(0);
      const ring = await close.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const reach = (parseFloat(cs.outlineWidth) || 0) + (parseFloat(cs.outlineOffset) || 0);
        const clip = el.closest('.menu-panel-scroll')!.getBoundingClientRect();
        return { left: box.left - reach, top: box.top - reach, right: box.right + reach, clipLeft: clip.left, clipRight: clip.right, clipTop: clip.top };
      });
      const panel = (await menu.boundingBox())!;
      expect(ring.left).toBeGreaterThanOrEqual(Math.max(panel.x, ring.clipLeft) - 0.5);
      expect(ring.right).toBeLessThanOrEqual(Math.min(panel.x + panel.width, ring.clipRight) + 0.5);
      expect(ring.top).toBeGreaterThanOrEqual(ring.clipTop - 0.5);
      if (path === '/support') {
        await page.screenshot({ path: `/tmp/build-shots/drawer-after-${name}.png` });
      }
    });
  }
}

test('the side bar hides "account settings" when signed out', async ({ page }) => {
  await page.goto('/support');
  const menu = await openDrawer(page);
  await expect(menu.locator('[data-drawer-account]')).toHaveAttribute('hidden', '');
  await expect(menu.getByRole('link', { name: 'account settings' })).toHaveCount(0);
});

test('the side bar shows "account settings" for a signed-in student', async ({ page }) => {
  await page.goto('/support');
  // The build has no account settings, so the real corner always reads signed out here. Simulate the one thing the
  // corner does when the shared client reports a session: unhide the drawer row (AccountCorner.astro, hydrate()).
  await page.evaluate(() => document.querySelector('[data-drawer-account]')?.removeAttribute('hidden'));
  const menu = await openDrawer(page);
  const link = menu.getByRole('link', { name: 'account settings', exact: true });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', '/account');
});
