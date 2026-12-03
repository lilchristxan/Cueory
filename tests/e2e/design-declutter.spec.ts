import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';
import { isEveningProject, sizeOf } from './projects';

/**
 * Design declutter audit guard: the student-facing pages stay clean on phone, tablet and desktop, Light and Evening.
 * Every page has one h1, no sideways scroll, no axe violations, and standalone controls of at least 44 x 44 px.
 * Documented exceptions to the tap-size check (each is recorded in docs/status/in-review/task-design-declutter-audit.md):
 *  - links set inside a sentence or list item (WCAG 2.5.8 inline exception);
 *  - the skip link, which is visually hidden until focused;
 *  - the sudoku grid cells and wordpill letter keys, whose size is set by the board and keyboard fitting a phone;
 *  - the home page logo link, which Christian approved from a rendering (header look is frozen).
 */
const routes: Array<[string, string]> = [
  ['home', '/'],
  ['learn', '/learn'],
  ['unit', '/learn/medsurg/m01'],
  ['lesson', '/learn/study-skills'],
  ['coming soon', '/coming-soon'],
  ['questions', '/learn/questions'],
  ['courses', '/courses'],
  ['play', '/play'],
  ['pillo', '/play/pillo'],
  ['wordpill', '/play/wordpill'],
  ['piccline', '/play/piccline'],
  ['sudoku', '/play/sudoku'],
  ['crossword', '/play/crossword'],
  ['word path', '/play/word-path'],
  ['med math', '/learn/math'],
  ['math module', '/learn/math/oral-meds'],
  ['sign in', '/signin'],
  ['account', '/account'],
  ['support', '/support'],
  ['privacy', '/privacy'],
  ['terms', '/terms'],
  ['404', '/design-declutter-page-does-not-exist'],
];

const axeTags = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

async function undersizedControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const inline = 'p, li, dd, td, figcaption, label, summary > span';
    for (const el of document.querySelectorAll<HTMLElement>('a[href], button, [role="button"], input:not([type="hidden"]), select, textarea')) {
      if (el.matches('.sudoku-cell, .vialo-key, .home-brand')) continue;
      if (el.matches('a.sr-only, a[href="#main"], a[href^="#"].sr-only')) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.width <= 1 && box.height <= 1) continue; // visually hidden skip link
      // A link inside running text is exempt (WCAG 2.5.8); one that fills its own block is not.
      if (el.tagName === 'A' && el.closest(inline) && getComputedStyle(el).display === 'inline') continue;
      if (box.width < 43.5 || box.height < 43.5) {
        found.push(`${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30)}" ${Math.round(box.width)}x${Math.round(box.height)}`);
      }
    }
    return found;
  });
}

for (const [name, path] of routes) {
  test(`${name}: one h1, no sideways scroll, controls 44 px, axe clean`, async ({ page }, info) => {
    test.setTimeout(60_000);
    await markPanelsSeen(page);
    await page.addInitScript(() => {
      try { localStorage.removeItem('cueory-theme'); } catch { /* storage blocked: the device setting still applies */ }
    });
    await page.goto(path, { waitUntil: 'networkidle' });
    // Let every island hydrate and any entrance animation finish, so axe never reads a half-faded colour.
    await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
    await page.waitForTimeout(600);
    await expect(page.locator('h1')).toHaveCount(1);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways at ${sizeOf(info)}${isEveningProject(info) ? ' (Evening)' : ''}`).toBeLessThanOrEqual(0);

    expect(await undersizedControls(page), `${path} has controls under 44 x 44 px`).toEqual([]);

    const result = await new AxeBuilder({ page }).withTags(axeTags).analyze();
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
}

test('support: the accent lines are plain upright Lato, never italic or serif (BRAND.md)', async ({ page }) => {
  await markPanelsSeen(page);
  await page.goto('/support');
  const styles = await page.evaluate(() => {
    const lines = [...document.querySelectorAll('main p')].filter((p) =>
      /making nursing school simpler|thank you for helping/.test(p.textContent ?? ''));
    return lines.map((p) => ({ style: getComputedStyle(p).fontStyle, family: getComputedStyle(p).fontFamily }));
  });
  expect(styles).toHaveLength(2);
  for (const line of styles) {
    expect(line.style).toBe('normal');
    expect(line.family).toMatch(/lato/i);
  }
});

test('account (signed out): the message lines up with the heading', async ({ page }) => {
  await markPanelsSeen(page);
  await page.goto('/account');
  const message = page.getByTestId('signin-unavailable');
  await expect(message).toBeVisible();
  expect(await message.evaluate((el) => getComputedStyle(el).textAlign)).toMatch(/^(start|left)$/);
});
