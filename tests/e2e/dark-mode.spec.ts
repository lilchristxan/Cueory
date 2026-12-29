import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { builtPageHasSky, builtPages, settleProfileRedirect } from './built-pages';
import { isEveningProject, sizeOf } from './projects';
import { markGameRulesSeen } from './clock';

test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

/**
 * Task 94: audit the Evening palette on EVERY built page.
 * npm run verify builds dist/ before Playwright runs. Reading dist/ avoids
 * silently missing future pages (including noindex preview pages).
 * The separate Task 74 test owns the general keyboard/skip-link sweep.
 */
const missingPage = '/task-94-evening-page-does-not-exist';
const pages = builtPages(missingPage);
const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

/**
 * Inspect the computed backgrounds of the actual body and every visible
 * element in the main, site header and footer. This catches a component
 * accidentally using a fixed Daytime color even when the root tokens are
 * correctly set to Evening.
 *
 * Ivory and Bronze are deliberately NOT forbidden: both have legitimate
 * Evening uses (primary ink and accent). Other Daytime-only colors are not
 * part of the Evening palette in docs/BRAND.md.
 */
async function checkEveningColors(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const forbidden: Record<string, string> = {
      'rgb(234,220,207)': 'Linen',
      'rgb(211,183,161)': 'Taupe',
      'rgb(139,111,91)': 'Mocha',
      'rgb(62,44,35)': 'Espresso',
    };

    const body = getComputedStyle(document.body).backgroundColor.replace(/\s+/g, '').toLowerCase();
    if (forbidden[body]) problems.push('body: Daytime ' + forbidden[body] + ' background (' + body + ')');

    // Game pages have no site header (Games v2 frame): the frame's own panel and column stand in for it, so the same
    // Evening check still covers the top of the screen.
    const topRegion = document.querySelector('[data-game-page] .game-frame') ? '.game-frame' : 'header';
    // /breaks is a full-screen page with no header or footer: only main is checked there.
    const fullScreen = document.querySelector('.brk-screen') !== null;
    for (const regionName of fullScreen ? ['main'] : ['main', topRegion, 'footer']) {
      const region = document.querySelector(regionName);
      if (!region) {
        problems.push(regionName + ': missing landmark');
        continue;
      }

      const found = new Set<string>();
      for (const element of [region, ...region.querySelectorAll('*')]) {
        if (!element.getClientRects().length) continue;
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const bg = style.backgroundColor.replace(/\s+/g, '').toLowerCase();
        const daytime = forbidden[bg];
        if (!daytime) continue;
        const name = element.tagName.toLowerCase() + (element.id ? '#' + element.id : '');
        found.add(regionName + ' ' + name + ': Daytime ' + daytime + ' background (' + bg + ')');
      }
      problems.push(...found);
    }

    return problems;
  });
}

test.describe('Task 94: full-site Evening palette audit', () => {
  for (const route of pages) {
    test(route + ': forced dark mode, contrast and backgrounds', async ({ page }, testInfo) => {
      // D-48 phone and desktop. Tablet is covered by Task 74; the existing
      // phone-evening project would duplicate this explicitly forced-dark run.
      test.skip(
        sizeOf(testInfo) === 'tablet' || isEveningProject(testInfo),
        'Task 94 runs once at phone size and once at desktop size in each engine',
      );

      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      // Pages that mount the living sky (found in the built HTML, not a hand-kept list) take their ink from the real
      // sun, so device dark by day shows the Daytime palette on purpose. Fix the clock at night so this audit checks
      // the Evening palette on every run.
      const hasSky = builtPageHasSky(route);
      if (hasSky) await page.clock.setFixedTime(new Date('2026-12-18T04:00:00Z'));
      await page.addInitScript(() => {
        try {
          // The promo tests own its timing and focus. Don't let a delayed
          // promo cover the page while this color-contrast audit runs.
          localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now()));
          // First verify the DEVICE-dark palette before explicitly choosing
          // the footer's "dark" option. The immersive lab case chooses on a
          // normal route, then navigates there with that saved choice intact.
          if (window.location.pathname !== '/preview/anatomy-lab') localStorage.removeItem('cueory-theme');
        } catch {
          // Device-dark mode must still work without localStorage.
        }
      });

      const findings: string[] = [];
      const immersiveAnatomy = route === '/preview/anatomy-lab';
      // The open anatomy lab intentionally hides site chrome, including the footer theme control. Verify
      // device-dark mode and choose the persisted Dark option on an ordinary page, then carry that real
      // preference into the immersive route below.
      const setupRoute = immersiveAnatomy ? '/privacy' : route;
      const response = await page.goto(setupRoute);
      // The sky's first state (ink and palette) is applied by script; wait for it before reading the palette.
      if (hasSky) await page.waitForSelector('[data-sky-background][data-sky-active]');
      await settleProfileRedirect(page, setupRoute);
      const expectedStatus = setupRoute === missingPage ? 404 : 200;
      if (response?.status() !== expectedStatus) {
        findings.push(setupRoute + ': HTTP status: expected ' + expectedStatus + ', got ' + (response?.status() ?? 'none'));
      }

      const deviceMode = await page.evaluate(() => ({
        darkMedia: matchMedia('(prefers-color-scheme: dark)').matches,
        pageColor: getComputedStyle(document.documentElement).getPropertyValue('--color-page').trim().toLowerCase(),
      }));
      if (!deviceMode.darkMedia) findings.push('device colorScheme was not dark');
      if (deviceMode.pageColor !== '#1c1917') {
        findings.push('device-dark --color-page: expected Evening Charcoal, got ' + deviceMode.pageColor);
      }

      const darkChoice = page.locator('footer [data-theme-picker] input[type="radio"][value="dark"]');
      // The theme switch is in the footer's links panel, behind its chevron (Task 85).
      const footerLinks = page.locator('footer [data-footer-toggle]');
      // /breaks is a full-screen page with no footer (like the game pages, D-207): choose Dark the way the picker does.
      const noFooter = route === '/breaks';
      if (noFooter) {
        await page.evaluate(() => { localStorage.setItem('cueory-theme', 'dark'); document.documentElement.dataset.theme = 'dark'; });
      } else if ((await footerLinks.getAttribute('aria-expanded')) === 'false') await footerLinks.click();
      if (noFooter) {
        // no footer picker to check
      } else if ((await darkChoice.count()) !== 1) {
        findings.push('footer: missing Dark theme radio');
      } else {
        await darkChoice.check();
        if (!(await darkChoice.isChecked())) findings.push('footer: Dark choice did not remain checked');
      }

      if (immersiveAnatomy) {
        const labResponse = await page.goto(route);
        if (labResponse?.status() !== 200) {
          findings.push(route + ': HTTP status after persisted Dark navigation: expected 200, got ' + (labResponse?.status() ?? 'none'));
        }
        await expect(
          page.locator('html.lab-open'),
          'the anatomy lab must reach its immersive state before the palette audit',
        ).toHaveCount(1);
      }

      const selected = await page.evaluate(() => ({
        choice: document.documentElement.dataset.theme,
        stored: (() => {
          try { return localStorage.getItem('cueory-theme'); } catch { return null; }
        })(),
        page: getComputedStyle(document.documentElement).getPropertyValue('--color-page').trim().toLowerCase(),
        surface: getComputedStyle(document.documentElement).getPropertyValue('--color-surface').trim().toLowerCase(),
        ink: getComputedStyle(document.documentElement).getPropertyValue('--color-ink').trim().toLowerCase(),
        scheme: getComputedStyle(document.documentElement).colorScheme,
      }));

      if (selected.choice !== 'dark') findings.push('html[data-theme]: expected dark, got ' + selected.choice);
      if (selected.stored !== 'dark') {
        findings.push(immersiveAnatomy ? 'persisted Dark choice was not saved on this device' : 'footer Dark choice was not saved on this device');
      }
      if (selected.page !== '#1c1917') findings.push('Evening page is not Charcoal: ' + selected.page);
      if (selected.surface !== '#3a2d24') findings.push('Evening surface is not Walnut: ' + selected.surface);
      if (selected.ink !== '#f9f5ef') findings.push('Evening ink is not Ivory: ' + selected.ink);
      if (selected.scheme !== 'dark') findings.push('browser color-scheme is not dark: ' + selected.scheme);

      // The questions page fetches its sample JSON after React mounts. Auditing
      // only "loading the questions…" would miss real question/choice contrast.
      // Wait for the rendered player and actual answer controls. If JSON fails,
      // the readiness assertion fails rather than giving a false clean result.
      if (route === '/learn/study-skills/questions') {
        const player = page.getByTestId('questions');
        await expect(
          player.locator('fieldset legend'),
          'question content must finish loading before the Evening audit',
        ).toBeVisible({ timeout: 15000 });
        await expect(
          player.locator('fieldset input[type="radio"], fieldset input[type="checkbox"]').first(),
          'at least one question choice must be visible before the Evening audit',
        ).toBeVisible();
      }

      // The label-it board also loads JSON after React mounts. Wait for the
      // actual covers AND the image, never just its loading/error placeholder.
      if (route === '/learn/study-skills/label-it') {
        const board = page.getByTestId('labelit');
        await expect(
          board.getByTestId('card-count'),
          'the label-it diagram must finish loading before the Evening audit',
        ).toBeVisible({ timeout: 15000 });
        await expect(
          board.locator('[data-shape]').first(),
          'the diagram must show at least one mask before the Evening audit',
        ).toBeVisible();
        await expect.poll(
          () => board.locator('.li-svg image').evaluate((node) => new Promise<boolean>((resolve) => {
            const probe = new Image();
            probe.onload = () => resolve(probe.naturalWidth > 0);
            probe.onerror = () => resolve(false);
            probe.src = node.getAttribute('href') ?? '';
          })),
          { timeout: 15000, message: 'the diagram image must load before the Evening audit' },
        ).toBe(true);
      }

      findings.push(...await checkEveningColors(page));

      // Run axe from the top of the page, with the sticky header back in place (as play.spec.ts's axe helper does):
      // picking Dark scrolls to the footer, and with reduced motion the header stays shown there, so axe would count
      // it as covering whatever page controls happen to sit under it at that scroll position (lane 8, #823).
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForFunction(() => (document.querySelector('header')?.getBoundingClientRect().top ?? 0) >= 0);
      // WCAG AA includes axe's color-contrast rule. Do not turn it off.
      const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
      for (const violation of result.violations) {
        const targets = violation.nodes.flatMap((node) => node.target).slice(0, 5).join(', ');
        findings.push('axe ' + violation.id + ': ' + violation.help + ' (' + targets + ')');
      }

      // Keep one test per route so a pre-existing failure can be recorded as
      // test.fixme ONLY for that route/project, with its exact rule ID. List
      // those findings in the PR; never skip this whole audit or fix pages here.
      expect(findings, testInfo.project.name + ' ' + route + ': Evening-mode findings').toEqual([]);
    });
  }
});
