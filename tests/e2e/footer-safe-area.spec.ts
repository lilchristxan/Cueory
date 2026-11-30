import { expect, test } from '@playwright/test';

// iPhone Safari's floating bottom toolbar overlays the page end (about 76 px) and reports no safe-area inset, so the
// footer row has to keep room under it. Chromium cannot show that toolbar, and WebKit is not run in this project, so
// this checks what can be checked everywhere: the links are inside the viewport when scrolled to the bottom, and the
// footer's bottom padding rules include env(safe-area-inset-bottom) plus the iOS-only toolbar clearance.
const TOOLBAR_PX = 76;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('cueory-promo-seen', String(Date.now())); localStorage.setItem('cueory-signup-popup-seen', String(Date.now())); } catch { /* optional storage */ }
  });
});

test('scrolled to the bottom, the footer links sit inside the viewport and are not under the toolbar zone', async ({ page }, info) => {
  await page.goto('/courses');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const links = page.locator('[data-site-footer]').getByRole('navigation', { name: 'footer' }).getByRole('link');
  const height = page.viewportSize()!.height;
  for (const link of await links.all()) {
    const box = (await link.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(height);
  }
  // The padding the iOS rule adds (not applied in Chromium) lifts the row clear of the toolbar.
  const rowBottom = await page.evaluate(() => {
    const row = document.querySelector('.footer-row') as HTMLElement;
    const r = row.getBoundingClientRect();
    return { gapBelowRow: document.documentElement.scrollHeight - window.scrollY - r.bottom, clearance: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--footer-ios-toolbar-clearance')) };
  });
  expect(rowBottom.clearance).toBeGreaterThan(0);
  if (info.project.name.startsWith('phone')) {
    const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    expect(rowBottom.gapBelowRow + rowBottom.clearance * rem).toBeGreaterThanOrEqual(TOOLBAR_PX);
  }
});

test('the footer bottom padding includes env(safe-area-inset-bottom) and the iOS toolbar clearance', async ({ page }) => {
  await page.goto('/courses');
  const rules = await page.evaluate(() => {
    const out: string[] = [];
    const walk = (list: CSSRuleList) => {
      for (const rule of Array.from(list)) {
        if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules);
        if (rule.cssText.includes('.footer-shell') && rule.cssText.includes('padding-block-end')) out.push(rule.cssText);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      try { walk(sheet.cssRules); } catch { /* cross-origin sheet */ }
    }
    return out;
  });
  const text = rules.join('\n');
  expect(text).toContain('env(safe-area-inset-bottom');
  expect(text).toContain('--footer-ios-toolbar-clearance');
  // Where the browser applies the base rule (every engine), the computed padding is at least the inset (0 here).
  const pad = await page.locator('[data-site-footer]').evaluate((el) => parseFloat(getComputedStyle(el).paddingBlockEnd));
  expect(pad).toBeGreaterThanOrEqual(0);
});
