import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { markGameRulesSeen } from './clock';

/*
 * The owner-only CRM. The real /admin refuses everyone in a build with no accounts; every screen is checked on
 * /preview/admin-crm, which mounts the same island with labeled sample answers (no database).
 */

const axe = async (page: Page) => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
};

test.beforeEach(async ({ page }) => {
  await markGameRulesSeen(page);
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* storage blocked */ }
  });
});

const SCREEN_IDS = ['overview', 'audience', 'engagement', 'traffic', 'messages', 'money', 'sponsor-kit'] as const;
const noSideways = async (page: Page) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
};

test.describe('/admin, refused', () => {
  test('shows one sentence and no numbers, is noindex and not linked', async ({ page }) => {
    await page.goto('/admin');
    const main = page.locator('main#main');
    await expect(main.getByRole('heading', { level: 1 })).toHaveText('this page is for the site owner.');
    await expect(main.locator('table, fieldset, nav, svg:not([aria-hidden])')).toHaveCount(0);
    await expect(main).not.toContainText(/\d/);
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await axe(page);
    await page.goto('/support');
    await expect(page.locator('a[href^="/admin"]')).toHaveCount(0);
  });
});

test.describe('/preview/admin-crm', () => {
  test('every screen renders with a focal number, a reading and a back button, with no sideways scroll', async ({ page }) => {
    await page.goto('/preview/admin-crm');
    await expect(page.getByTestId('sample-banner')).toContainText('SAMPLE');
    await expect(page.getByTestId('back-plain').or(page.locator('[data-back-plain]'))).toBeVisible();
    for (const id of SCREEN_IDS) {
      await page.getByTestId(`nav-${id}`).click();
      await expect(page.getByTestId(`nav-${id}`)).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      if (id === 'sponsor-kit') {
        await expect(page.getByTestId('sponsor-kit')).toBeVisible();
        await expect(page.getByTestId('kit-row').first()).toBeVisible();
      } else {
        await expect(page.getByTestId('focal')).toHaveCount(1);
        await expect(page.getByTestId('focal').getByTestId('stat-reading')).not.toBeEmpty();
        await expect(page.getByTestId('focal').getByTestId('stat-trend')).not.toBeEmpty();
      }
      await noSideways(page);
    }
  });

  test('the period switch changes the window', async ({ page }) => {
    await page.goto('/preview/admin-crm#traffic');
    await expect(page.getByTestId('screen-notes').first()).toContainText('(30 days)');
    await page.getByRole('radio', { name: '7 days' }).check();
    await expect(page.getByTestId('screen-notes').first()).toContainText('(7 days)');
    await page.getByRole('radio', { name: '90 days' }).check();
    await expect(page.getByTestId('screen-notes').first()).toContainText('(90 days)');
  });

  test('every chart has a text alternative and a table of its numbers', async ({ page }) => {
    await page.goto('/preview/admin-crm#traffic');
    await expect(page.locator('figure svg[role="img"]')).toHaveAttribute('aria-labelledby', /chart-visits-t chart-visits-d/);
    await expect(page.locator('figure figcaption')).toContainText('visits over');
    await page.getByText('show the numbers').click();
    await expect(page.getByRole('region', { name: /daily numbers/ }).getByRole('row').nth(1)).toBeVisible();
  });

  test('messages shows the open count in the navigation and links into the flags inbox', async ({ page }) => {
    await page.goto('/preview/admin-crm#messages');
    await expect(page.getByTestId('open-badge')).toContainText('4');
    await page.getByTestId('open-flags').click();
    await expect(page).toHaveURL(/\/preview\/admin-flags$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('reports');
  });

  test('the sponsor kit copies a pitch built from the numbers on screen, marked as sample', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
    await page.goto('/preview/admin-crm#sponsor-kit');
    const pitch = await page.getByTestId('pitch-text').innerText();
    expect(pitch.startsWith('SAMPLE, NOT REAL NUMBERS.')).toBe(true);
    const visits = await page.getByTestId('kit-row').filter({ hasText: 'Visits' }).first().getByTestId('kit-value').innerText();
    expect(pitch).toContain(visits);
    await page.getByTestId('copy-pitch').click();
    await expect(page.getByRole('status').filter({ hasText: /Copied|blocked/ })).toBeVisible();
    await expect(page.getByTestId('kit-inventory').first()).toBeVisible();
  });

  test('keyboard: the screens are reachable by tab and the focus ring is visible', async ({ page }) => {
    await page.goto('/preview/admin-crm');
    await page.getByTestId('nav-overview').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('nav-audience')).toBeFocused();
    const outline = await page.getByTestId('nav-audience').evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(outline).not.toBe('none');
  });

  test('tap targets are at least 44 px', async ({ page }) => {
    await page.goto('/preview/admin-crm#sponsor-kit');
    for (const el of await page.locator('main nav a, main button, main fieldset label').all()) {
      const box = (await el.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(43.5);
      expect(box.width).toBeGreaterThanOrEqual(43.5);
    }
  });

  for (const id of SCREEN_IDS) {
    test(`axe finds no violations on #${id}`, async ({ page }) => {
      await page.goto(`/preview/admin-crm#${id}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await axe(page);
    });
  }

  test('the sponsor kit prints on one page width with the site chrome hidden', async ({ page }) => {
    await page.setViewportSize({ width: 816, height: 1056 }); // a Letter page at 96 dpi: print layout is judged at paper width
    await page.goto('/preview/admin-crm#sponsor-kit');
    await expect(page.getByTestId('sponsor-kit')).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('nav[aria-label="CRM sections"]')).toBeHidden();
    await expect(page.getByTestId('copy-pitch')).toBeHidden();
    await expect(page.getByTestId('game-print-logo')).toBeVisible();
    await expect(page.getByTestId('kit-sample-print')).toBeVisible();
    await noSideways(page);
    const kit = (await page.getByTestId('sponsor-kit').boundingBox())!;
    const width = await page.evaluate(() => document.documentElement.clientWidth);
    expect(kit.x + kit.width).toBeLessThanOrEqual(width + 1);
  });

  test('the sponsor kit prints as one Letter page', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf is Chromium only');
    await page.goto('/preview/admin-crm#sponsor-kit');
    await expect(page.getByTestId('sponsor-kit')).toBeVisible();
    const pdf = await page.pdf({ format: 'Letter', printBackground: true });
    const pages = pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0;
    expect(pages).toBe(1);
  });
});
