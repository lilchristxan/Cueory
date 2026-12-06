import { expect, test, type Page } from '@playwright/test';
import { markGameRulesSeen } from './clock';
import { undersizedTargets } from './tap-target-rules';

/**
 * Design clean sweep (Christian, 2026-12-03: "clean and simple for humans to use, navigate, decluttered"). One pass over
 * the pages he recently asked to change. It checks only what no other spec checks for these pages: controls that overlap,
 * tap targets in the header and footer as well as `main`, exactly one h1, and the removed clutter staying removed.
 * Sideways scroll (phone-overflow), axe (a11y-sweep), the back chevrons' look (plain-back-buttons) and the home page's
 * own details stay in their specs. The projects supply phone and desktop.
 */
test.beforeEach(async ({ page }) => { await markGameRulesSeen(page); });

const pages = [
  '/', '/about', '/support', '/learn', '/learn/medsurg/m00', '/learn/study-skills', '/learn/study-skills/learn-mode',
  '/play', '/play/wordpill', '/play/piccline', '/learn/math', '/learn/math/units-conversions', '/privacy', '/terms',
  '/disclaimer', '/sweep-page-does-not-exist',
];

async function open(page: Page, route: string) {
  const response = await page.goto(route);
  expect(response?.status()).toBe(route === '/sweep-page-does-not-exist' ? 404 : 200);
  await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  // A game's first-visit help dialog covers the page until it is dismissed.
  const gotIt = page.getByRole('button', { name: 'got it' });
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
}

const controls = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"]';

for (const route of pages) {
  test.describe(route, () => {
    test('has exactly one h1', async ({ page }) => {
      await open(page, route);
      await expect(page.locator('h1')).toHaveCount(1);
    });

    test('no two visible controls overlap', async ({ page }) => {
      await open(page, route);
      const overlaps = await page.locator(controls).evaluateAll((els) => {
        const seen = els.filter((node) => {
          const el = node as HTMLElement;
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          // A visible control: drawn, not clipped to a pixel (skip links and screen-reader-only text), not faded out.
          // Also not inside a closed <details> (its menu is not shown), a scroll-reveal that has not played yet (an
          // ancestor at opacity 0), an inline prose link (its box spans lines, so neighbours seem to overlap), or the
          // desktop game deck, whose cards fan over each other on purpose (tests/e2e/game-deck.spec.ts checks it).
          let faded = false;
          for (let n: HTMLElement | null = el; n; n = n.parentElement) if (Number(getComputedStyle(n).opacity) === 0) faded = true;
          const inClosedDetails = !!el.closest('details:not([open])') && !el.matches('summary');
          const deckItem = el.closest('.game-deck-item');
          const inDeck = !!deckItem && getComputedStyle(deckItem).position === 'absolute';
          // Clipped to nothing with clip-path (the home games "play today's" link, shown only while it has keyboard focus):
          // nothing is drawn and the clip also blocks taps, so it cannot fight a neighbour for a tap.
          const clippedAway = cs.clipPath === 'inset(50%)';
          return cs.visibility !== 'hidden' && cs.display !== 'none' && !faded && !clippedAway && !inClosedDetails && !inDeck &&
            !(el.tagName === 'A' && cs.display === 'inline') && r.width > 2 && r.height > 2 &&
            !el.closest('[inert], [aria-hidden="true"], [hidden]');
        }) as HTMLElement[];
        const label = (el: HTMLElement) => (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
        const found: string[] = [];
        for (let i = 0; i < seen.length; i += 1) {
          for (let j = i + 1; j < seen.length; j += 1) {
            const a = seen[i]!;
            const b = seen[j]!;
            if (a.contains(b) || b.contains(a)) continue;
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
            const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
            // Two pixels of overlap is rounding; more is two controls fighting for the same tap.
            if (w > 2 && h > 2) found.push(`"${label(a)}" overlaps "${label(b)}" by ${Math.round(w)}x${Math.round(h)}`);
          }
        }
        return found;
      });
      expect(overlaps, `${route} has overlapping controls`).toEqual([]);
    });

    test('header, footer and page controls meet the tap-target size', async ({ page }) => {
      await open(page, route);
      // tests/e2e/tap-targets.spec.ts covers `main`; this covers the rest of the page with the same rule.
      const small = await undersizedTargets(page, 'header a[href], header button, footer a[href], footer button, nav a[href], nav button');
      expect(small, `${route} has undersized header or footer controls`).toEqual([]);
    });

    test('shared back buttons are bare chevrons', async ({ page }) => {
      await open(page, route);
      const looks = await page.locator('[data-back-plain]').evaluateAll((els) =>
        els.map((el) => {
          const cs = getComputedStyle(el);
          return {
            borders: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
            background: cs.backgroundColor,
            image: cs.backgroundImage,
            shadow: cs.boxShadow,
          };
        }),
      );
      for (const look of looks) {
        expect(look.borders).toEqual(['0px', '0px', '0px', '0px']);
        expect(look.background).toBe('rgba(0, 0, 0, 0)');
        expect(look.image).toBe('none');
        expect(look.shadow).toBe('none');
      }
    });
  });
}

test.describe('320px phone', () => {
  for (const route of ['/', '/learn']) {
    test(`${route} has no sideways scroll`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone', 'phone only');
      await page.setViewportSize({ width: 320, height: 640 });
      await open(page, route);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(extra).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('removed clutter stays removed', () => {
  test('the Med-Surg units list shows no percentages', async ({ page }) => {
    await open(page, '/learn');
    const list = page.getByTestId('unit-list');
    await expect(list).toBeVisible();
    expect(await list.innerText()).not.toContain('%');
  });

  test('home has no BodyParts3D credit and no Kit small print', async ({ page }) => {
    await open(page, '/');
    const text = await page.locator('body').innerText();
    expect(text).not.toContain('BodyParts3D');
    expect(text.toLowerCase()).not.toContain('unsubscribe');
    await expect(page.getByTestId('soon-help')).toHaveCount(0);
  });
});
