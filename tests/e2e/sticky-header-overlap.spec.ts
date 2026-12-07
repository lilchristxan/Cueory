import { expect, test, type Locator, type Page } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { settleProfileRedirect } from './built-pages';
import { markGameRulesSeen } from './clock';

test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

const dist = resolve('dist');

function builtRoutes(folder = dist): string[] {
  const routes: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name === 'pagefind' || entry.name === '_astro') continue;
    const file = join(folder, entry.name);
    if (entry.isDirectory()) routes.push(...builtRoutes(file));
    else if (entry.isFile() && entry.name.endsWith('.html')) {
      const name = relative(dist, file).split(sep).join('/');
      if (name === '404.html') routes.push('/sticky-header-page-does-not-exist');
      else if (name === 'index.html') routes.push('/');
      else if (name.endsWith('/index.html')) routes.push(`/${name.slice(0, -'/index.html'.length)}`);
      else routes.push(`/${name.slice(0, -'.html'.length)}`);
    }
  }
  return routes;
}

const routes = [...new Set(builtRoutes())].sort();

async function waitForIslands(page: Page, route: string): Promise<void> {
  try {
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0, undefined, {
      timeout: 10_000,
    });
  } catch {
    throw new Error(`${route}: islands did not finish loading within 10 s`);
  }
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {
    throw new Error(`${route}: network requests did not settle within 10 s`);
  });
}

async function assertNotCovered(element: Locator, route: string, label: string): Promise<void> {
  const result = await element.evaluate((target) => {
    const header = document.querySelector<HTMLElement>('header[data-scroll-header]');
    if (!header) return { skipped: true as const };
    const headerRect = header.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const visibleHeader = headerRect.height > 0 && headerRect.bottom > 0;
    const overlaps = visibleHeader && targetRect.top < headerRect.bottom && targetRect.bottom > headerRect.top;
    return { skipped: false as const, overlaps, headerBottom: headerRect.bottom, targetTop: targetRect.top };
  });
  expect(result, `${route}: ${label} did not produce a focus target`).not.toEqual({ skipped: true });
  if (!result.skipped) {
    expect(result.overlaps, `${route}: ${label} is covered by the sticky header (header bottom ${result.headerBottom}, target top ${result.targetTop})`).toBe(false);
  }
}

test.describe('Task 270: sticky header overlap', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* storage unavailable */ }
    });
  });

  for (const route of routes) {
    test(`${route}: first heading and focused controls stay below the header`, async ({ page }) => {
      await page.goto(route);
      await settleProfileRedirect(page, route);
      await waitForIslands(page, route);

      const header = page.locator('header[data-scroll-header]');
      const heading = page.locator('main :is(h1, h2, h3, h4, h5, h6)').first();
      await expect(heading, `${route}: expected a heading in main`).toHaveCount(1);
      // The home hero deliberately uses an absolute overlay, not a sticky header.
      // Assert that contract explicitly. Campaign links (/from/<source>) show the home page itself, header included
      // (Christian, 2026-11-29), so they keep the same contract. Every other route must provide the sticky header.
      if (route === '/' || route.startsWith('/from/')) {
        await expect(header, 'home must not have a sticky scroll header').toHaveCount(0);
        const overlay = page.locator('header').first();
        await expect(overlay, 'home must retain its hero overlay header').toHaveCount(1);
        await expect(overlay).toHaveCSS('position', 'absolute');
        return;
      }
      // The anatomy lab may open itself on /preview/anatomy-lab. In that state the shared SiteHeader stays in the DOM
      // but is hidden behind the immersive lab; its sticky rectangle is not a covering-header candidate. Before the
      // direct-open change, html.lab-open is absent and this route still follows the ordinary visible-header checks.
      if (route === '/preview/anatomy-lab' && await page.locator('html.lab-open').count() > 0) {
        await expect(header, 'the immersive anatomy lab keeps the SiteHeader in the DOM').toHaveCount(1);
        await expect(header, 'the immersive anatomy lab hides the SiteHeader').toBeHidden();
        await expect(page.getByTestId('anatomy-lab'), 'the direct-open anatomy lab is visible').toBeVisible();
        return;
      }
      // Game pages use the Games v2 frame and carry no site header on purpose (D-pending), so there is nothing
      // sticky that could cover a heading or a focused control. Assert that contract instead of a header.
      if (await page.locator('[data-game-page]').count() > 0) {
        await expect(header, `${route}: a game page must not have a sticky site header`).toHaveCount(0);
        await expect(page.locator('header'), `${route}: a game page has no site header at all`).toHaveCount(0);
        return;
      }
      // The Organizer is a full-screen editor with its own toolbar, not the shared site header.
      // Preserve its back path while leaving the sticky-header requirement in force for ordinary pages.
      if (route === '/organizer') {
        await expect(header, 'the Organizer uses editor chrome, not the site header').toHaveCount(0);
        const chooser = page.getByRole('region', { name: 'Start from a template' });
        const chooserBar = chooser.locator('header.dg-bar');
        await expect(chooserBar).toHaveCount(1);
        await expect(chooserBar).toBeVisible();
        await expect(chooserBar.getByRole('link', { name: 'Back to lesson' })).toHaveAttribute('href', '/learn');
        await chooser.getByRole('button', { name: 'Cancel' }).click();
        const editorBar = page.locator('.dg-app > header.dg-bar');
        await expect(editorBar).toHaveCount(1);
        await expect(editorBar).toBeVisible();
        await expect(editorBar.getByRole('link', { name: 'Back to lesson' })).toHaveAttribute('href', '/learn');
        return;
      }
      // Math practice pages (/learn/math/<module>/practice/<activity>) are full-screen focused study screens in the same
      // way: the scratch board owns the whole screen, with its own back, tools and close buttons along the top and no
      // site header, so nothing sticky can cover the board's controls. Only these pages carry data-practice-page.
      if (await page.locator('[data-practice-page]').count() > 0) {
        await expect(header, `${route}: a practice page must not have a sticky site header`).toHaveCount(0);
        // The board's own top bar is a real header element (the page's top region); it is the only header, and it is not the site header.
        await expect(page.locator('header'), `${route}: a practice page has exactly one header, the board's own top bar`).toHaveCount(1);
        await expect(page.locator('header.mb-top'), `${route}: that header is the board's top bar`).toHaveCount(1);
        return;
      }
      // Focused study screens (learn, cards and the other study modes; Christian, 2026-11-26 and 2026-11-29) replace the
      // site header with their own top bar, which is not sticky and so cannot cover a heading or a focused control.
      // Assert that contract instead: no sticky site header, and the study bar is the page's only header.
      if (await page.locator('header[data-study-bar]').count() > 0) {
        await expect(header, `${route}: a focused study screen must not have a sticky site header`).toHaveCount(0);
        await expect(page.locator('header'), `${route}: the study bar is the only header`).toHaveCount(1);
        return;
      }
      // The break-idea drum (/breaks) is a full-screen screen with a back arrow and no header at all (Christian-approved rendering).
      if (route === '/breaks') {
        await expect(header, 'the break drum must not have a sticky site header').toHaveCount(0);
        await expect(page.locator('header'), 'the break drum has no header').toHaveCount(0);
        await expect(page.getByRole('link', { name: 'Back' }), 'the break drum keeps its back link').toHaveAttribute('href', '/');
        return;
      }
      await expect(header, `${route}: expected a sticky header`).toHaveCount(1);
      await heading.evaluate((element) => element.scrollIntoView({ block: 'start', inline: 'nearest' }));
      await expect.poll(() => header.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThan(0);
      await assertNotCovered(heading, route, 'first heading');

      // One browser-side scan avoids a separate Playwright round trip for every
      // control. Large pages such as /play otherwise exceed the test timeout.
      const scan = await page.evaluate(() => {
        const stickyHeader = document.querySelector<HTMLElement>('header[data-scroll-header]');
        if (!stickyHeader) throw new Error('Sticky header disappeared before the control scan');
        const controls = Array.from(document.querySelectorAll<HTMLElement>(
          'main a[href], main button, main input, main select, main textarea, main [tabindex]:not([tabindex="-1"])',
        ));
        const failures: string[] = [];
        let checked = 0;
        for (const [index, control] of controls.entries()) {
          if (!control.isConnected || control.getClientRects().length === 0 ||
              getComputedStyle(control).visibility === 'hidden' || control.matches(':disabled') ||
              control.closest('[inert], [aria-disabled="true"]')) continue;
          control.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
          control.focus({ preventScroll: true });
          checked++;
          if (document.activeElement !== control) {
            failures.push('control ' + index + ': focus did not land on the target');
            continue;
          }
          const headerRect = stickyHeader.getBoundingClientRect();
          const targetRect = control.getBoundingClientRect();
          if (headerRect.height > 0 && headerRect.bottom > 0 &&
              targetRect.top < headerRect.bottom && targetRect.bottom > headerRect.top) {
            failures.push('control ' + index + ': covered (header bottom ' + headerRect.bottom +
              ', target top ' + targetRect.top + ')');
          }
        }
        return { found: controls.length, checked, failures };
      });
      expect(scan.failures, `${route}: ${scan.checked}/${scan.found} focus targets checked`).toEqual([]);
    });
  }
});
