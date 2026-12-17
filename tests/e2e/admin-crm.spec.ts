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
  test('every screen renders with a focal number, its change and a back button, with no sideways scroll', async ({ page }) => {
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
        await expect(page.getByTestId('focal').getByTestId('stat-value')).not.toBeEmpty();
        await expect(page.getByTestId('focal').getByTestId('stat-reading')).toHaveCount(0);
        await expect(page.getByTestId('focal').getByTestId('stat-trend')).not.toBeEmpty();
      }
      await noSideways(page);
    }
  });

  test('the period switch changes the window', async ({ page }) => {
    await page.goto('/preview/admin-crm#traffic');
    await expect(page.locator('main')).not.toContainText('Counted');
    await page.goto('/preview/admin-crm#sponsor-kit');
    await expect(page.getByTestId('kit-range')).toContainText('Last 30 days');
    await page.getByRole('radio', { name: '90 days' }).check();
    await expect(page.getByTestId('kit-range')).toContainText('Last 90 days');
  });

  test('every chart has a text alternative and a table of its numbers', async ({ page }) => {
    await page.goto('/preview/admin-crm#traffic');
    await expect(page.locator('figure svg[role="img"]')).toHaveAttribute('aria-labelledby', /chart-visits-t chart-visits-d/);
    await expect(page.locator('figure figcaption')).toHaveCount(0);
    await expect(page.locator('figure svg desc')).toContainText('visits over');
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

  /*
   * Design locks (task-crm design pass). Phone page-height bound: every screen's document stays under 4000 px at
   * 390 x 844 (the founder's phone screen was 5017 px before the tile grid; the longest now is the sponsor kit with
   * four tables, about 3800 px). Everything else is shorter, so one bound keeps the rule simple.
   */
  const PHONE_MAX_HEIGHT = 4000;
  const visibleControls = async (page: Page) => page.evaluate(() => {
    const out: Array<{ name: string; x: number; y: number; w: number; h: number; clipped: boolean }> = [];
    const scroller = document.querySelector('[data-testid="crm-nav-list"]')?.getBoundingClientRect();
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('main a[href], main button, main summary, main fieldset label'))) {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || st.visibility === 'hidden' || el.closest('[hidden]')) continue;
      // Pills scrolled out of the nav row are clipped, not overlapping: skip those outside the scroller's box.
      const inNav = el.closest('[data-testid="crm-nav-list"]') !== null;
      const clipped = inNav && !!scroller && (r.right > scroller.right + 1 || r.left < scroller.left - 1);
      out.push({ name: (el.textContent ?? '').trim().slice(0, 24), x: r.x, y: r.y, w: r.width, h: r.height, clipped });
    }
    return out;
  });

  test('phone: every screen stays under the height bound', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) !== 390, 'height bound is judged on the 390 px phone');
    for (const id of SCREEN_IDS) {
      await page.goto(`/preview/admin-crm#${id}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(h, `#${id} is ${h}px tall`).toBeLessThan(PHONE_MAX_HEIGHT);
    }
  });

  test('exactly one h1, one quiet sample line, no intro paragraph, and the kit definitions start closed', async ({ page }) => {
    for (const id of SCREEN_IDS) {
      await page.goto(`/preview/admin-crm#${id}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('main h1')).toHaveCount(1);
      await expect(page.getByTestId('sample-banner')).toHaveCount(1);
      if (id === 'sponsor-kit') {
        const toggle = page.getByTestId('disclosure').getByRole('button').first();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#' + (await toggle.getAttribute('aria-controls')))).toBeHidden();
      } else {
        // Screens carry numbers, not paragraphs: no "What this means" disclosure and no intro line under the heading.
        await expect(page.getByTestId('disclosure')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'What this means' })).toHaveCount(0);
      }
    }
    await expect(page.locator('main')).not.toContainText('internal preview · not linked');
  });

  test('the screen switcher is one row and the current screen is marked in words and shape', async ({ page }) => {
    for (const id of SCREEN_IDS) {
      await page.goto(`/preview/admin-crm#${id}`);
      await expect(page.getByTestId(`nav-${id}`)).toHaveAttribute('aria-current', 'page');
      const tops = await page.locator('[data-testid^="nav-"]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(tops).toHaveLength(SCREEN_IDS.length);
      expect(new Set(tops).size, `nav tops ${tops.join(',')}`).toBe(1);
      const deco = await page.getByTestId(`nav-${id}`).evaluate((e) => getComputedStyle(e).textDecorationLine);
      expect(deco).toBe('underline');
      // The current pill is scrolled into the visible part of the row.
      const inView = await page.getByTestId(`nav-${id}`).evaluate((e) => {
        const r = e.getBoundingClientRect();
        const row = document.querySelector('[data-testid="crm-nav-list"]')!.getBoundingClientRect();
        return r.left >= row.left - 1 && r.right <= row.right + 1;
      });
      expect(inView, `#${id} pill in view`).toBe(true);
    }
  });

  test('no visible control overlaps another, and every target is at least 44 px', async ({ page }) => {
    for (const id of SCREEN_IDS) {
      await page.goto(`/preview/admin-crm#${id}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const boxes = (await visibleControls(page)).filter((b) => !b.clipped);
      expect(boxes.length).toBeGreaterThan(3);
      for (const b of boxes) {
        expect(b.h, `${id}: ${b.name} height`).toBeGreaterThanOrEqual(43.5);
        expect(b.w, `${id}: ${b.name} width`).toBeGreaterThanOrEqual(43.5);
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!, c = boxes[j]!;
          const ow = Math.min(a.x + a.w, c.x + c.w) - Math.max(a.x, c.x);
          const oh = Math.min(a.y + a.h, c.y + c.h) - Math.max(a.y, c.y);
          expect(ow > 1 && oh > 1, `${id}: "${a.name}" overlaps "${c.name}"`).toBe(false);
        }
      }
    }
  });

  test('no sideways scroll at 390 and at 320, with every screen and the kit definitions open', async ({ page }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const id of SCREEN_IDS) {
        await page.goto(`/preview/admin-crm#${id}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        if (id === 'sponsor-kit') await page.getByTestId('disclosure').getByRole('button').first().click();
        await noSideways(page);
      }
    }
  });

  for (const id of ['overview', 'traffic', 'money', 'sponsor-kit'] as const) {
    test(`axe finds no violations on #${id} in the Evening palette`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto(`/preview/admin-crm#${id}`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      if (id === 'sponsor-kit') await page.getByTestId('disclosure').getByRole('button').first().click();
      await axe(page);
    });
  }

  test('keyboard: switcher, period, disclosure and the copy and print buttons are reachable in order', async ({ page }) => {
    await page.goto('/preview/admin-crm#audience');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // The switcher works from the keyboard.
    await page.getByTestId('nav-traffic').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('nav-traffic')).toHaveAttribute('aria-current', 'page');
    // Period: the radio group takes one tab stop, arrows change the value.
    await page.getByRole('radio', { name: '30 days' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { name: '90 days' })).toBeChecked();
    // Disclosure (sponsor kit definitions): a real button, operated with Enter, announced through aria-expanded.
    await page.goto('/preview/admin-crm#sponsor-kit');
    await expect(page.getByTestId('sponsor-kit')).toBeVisible();
    const more = page.getByTestId('disclosure').getByRole('button').first();
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#' + (await more.getAttribute('aria-controls')))).toBeVisible();
    await page.keyboard.press('Space');
    await expect(more).toHaveAttribute('aria-expanded', 'false');

    // Sponsor kit order: switcher, period, copy, print, then the meanings button.
    await page.goto('/preview/admin-crm#sponsor-kit');
    await expect(page.getByTestId('sponsor-kit')).toBeVisible();
    await page.getByRole('radio', { checked: true }).focus(); // the group takes one tab stop: its checked radio
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('copy-pitch')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('print-kit')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('kit-meanings').getByRole('button')).toBeFocused();
    const ring = await page.getByTestId('kit-meanings').getByRole('button').evaluate((el) => {
      const s = getComputedStyle(el);
      return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
    });
    expect(ring).toBe(true);
    // The pitch comes before the numbers in reading order.
    const order = await page.evaluate(() => {
      const pitch = document.querySelector('[data-testid="pitch-text"]')!;
      const row = document.querySelector('[data-testid="kit-row"]')!;
      return pitch.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING;
    });
    expect(order).toBeTruthy();
  });

  test('the sponsor kit prints as one Letter page with the meanings open too', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'page.pdf is Chromium only');
    await page.goto('/preview/admin-crm#sponsor-kit');
    await page.getByTestId('kit-meanings').getByRole('button').click();
    const pdf = await page.pdf({ format: 'Letter', printBackground: true });
    expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0).toBe(1);
  });

  test('money by month reads as in, out and net columns', async ({ page }) => {
    await page.goto('/preview/admin-crm#money');
    const table = page.getByRole('table');
    await expect(table.getByRole('columnheader')).toHaveText(['month', 'in', 'out', 'net']);
  });

  test('reduced motion: nothing on the CRM animates', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/preview/admin-crm#overview');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const moving = await page.locator('main *').evaluateAll((els) => els.filter((e) => {
      const s = getComputedStyle(e);
      return parseFloat(s.animationDuration) > 0.01 || parseFloat(s.transitionDuration) > 0.01;
    }).length);
    expect(moving).toBe(0);
  });
});
