import { expect, test, type Page } from '@playwright/test';
import { markPanelsSeen } from './clock';

/**
 * Design-clarity sweep (task-design/declutter-audit). For the page types a student meets, in every project (phone,
 * phone in Evening, tablet and desktop), the whole page, header and footer included, must:
 *   1. not scroll sideways;
 *   2. have no interactive control under 44 × 44 px (the same exemptions as tap-targets.spec.ts);
 *   3. have no two interactive controls whose boxes overlap, so one never covers another.
 * Axe runs on every built page in a11y-sweep.spec.ts, and per-page tap targets in tap-targets.spec.ts; this file adds
 * what they leave out (header, footer, overlap, sideways scroll in every project) for a fixed list of key pages.
 */
test.beforeEach(async ({ page }) => { await markPanelsSeen(page); });

const pages = [
  '/', '/support', '/privacy', '/design-clarity-page-does-not-exist', '/learn', '/learn/study-skills',
  '/learn/study-skills/cards', '/learn/study-skills/fill-in', '/learn/study-skills/matching', '/learn/study-skills/organizer',
  '/learn/study-skills/label-it', '/learn/medsurg/m01', '/anatomy', '/play', '/play/crossword', '/play/hello-cards',
  '/play/piccline', '/play/pillo', '/play/stat', '/play/sudoku', '/play/tachyyy', '/play/vialo', '/play/word-path',
  '/play/wordpill', '/learn/math', '/learn/math/oral-meds', '/learn/math/oral-meds/practice/quiz',
  '/learn/math/oral-meds/practice/pump', '/learn/math/oral-meds/practice/is-this-safe',
  '/learn/math/oral-meds/practice/step-builder', '/learn/math/oral-meds/practice/measure-it', '/signin', '/signup',
  '/account', '/progress', '/courses', '/resources', '/start', '/terms', '/disclaimer',
];

/**
 * Overlaps that exist today and are tracked, not accepted. Each is matched by the two class names involved and removed
 * when its owner lands the fix (see docs/status/in-review/task-design-declutter-audit.md):
 *  - the home games pager's 44 px dot boxes sit over the games' play button on purpose, to match the approved board;
 *    moving them needs Christian's approval;
 *  - the game page's "next game" deck is a fanned stack of cards (decorative, mostly off screen);
 *  - the practice board's floating toolbar (.mb-btn, .mb-tog) sits over the bottom of the question; the board files are
 *    open in other pull requests.
 */
const trackedOverlap = (a: string, b: string) => {
  const both = `${a} ${b}`;
  if (/games-dot/.test(both) && /games-stage-action/.test(both)) return true;
  if (/game-deck-card/.test(a) && /game-deck-card/.test(b)) return true;
  return /\bmb-(btn|tog)\b/.test(both);
};

type Problem = { kind: string; detail: string };

async function measure(page: Page): Promise<{ overflow: number; problems: Problem[] }> {
  return page.evaluate(() => {
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="radio"], [role="checkbox"]';
    const visible = (el: Element) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 &&
        (el as HTMLElement).checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
        !el.closest('[inert]');
    };
    const name = (el: Element) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(' ')[0]} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
    const plainInlineLink = (el: Element) => {
      const style = getComputedStyle(el);
      return el.tagName === 'A' && style.display === 'inline' && el.getAttribute('role') !== 'button' &&
        style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.paddingTop === '0px' && style.paddingLeft === '0px';
    };
    // The skip link is a 1 px box until it is focused, so it is not a control on screen.
    const controls = [...document.querySelectorAll(selector)].filter((el) => visible(el) && !el.matches('.sr-only'));
    const problems: { kind: string; detail: string }[] = [];

    for (const el of controls) {
      if (plainInlineLink(el)) continue;
      const rect = el.getBoundingClientRect();
      // Same limited exemptions as tap-targets.spec.ts (24 px suture and sudoku squares, approved vialo phone keys).
      if (el.matches('button[data-cell]') && el.closest('[data-testid="suture"]')) continue;
      if (el.matches('button[role="gridcell"]') && el.closest('[data-testid="sudoku"] .sudoku-board')) continue;
      if (el.matches('.vialo-key:not(.vialo-key-wide)') && el.closest('[data-testid="vialo"]') && window.innerWidth < 640 && rect.width >= 32 && rect.height >= 52) continue;
      // A checkbox or radio inside a label is tapped through the label.
      const target = el.matches('input[type="checkbox"], input[type="radio"]') ? el.closest('label') ?? el : el;
      const box = target.getBoundingClientRect();
      // The artwork link in the header is the logo itself; it must still be 44 px tall to tap.
      if (box.width < 43.5 || box.height < 43.5) {
        problems.push({ kind: 'small target', detail: `${name(el)} ${Math.round(box.width)}x${Math.round(box.height)}` });
      }
    }

    for (let i = 0; i < controls.length; i++) {
      for (let j = i + 1; j < controls.length; j++) {
        const a = controls[i]!, b = controls[j]!;
        if (a.contains(b) || b.contains(a) || plainInlineLink(a) || plainInlineLink(b)) continue;
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const width = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const height = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (width <= 4 || height <= 4) continue;
        // Only a real cover counts: the point in the middle of the shared area must hit one of the two.
        const x = Math.max(ra.left, rb.left) + width / 2, y = Math.max(ra.top, rb.top) + height / 2;
        const hit = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight ? document.elementFromPoint(x, y) : null;
        if (hit && !(a.contains(hit) || b.contains(hit))) continue;
        problems.push({ kind: 'overlap', detail: `${name(a)} x ${name(b)}` });
      }
    }
    return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, problems };
  });
}

test.describe('design clarity: key pages, every size and palette', () => {
  for (const route of pages) {
    test(`${route} has no sideways scroll, no small controls and no controls on top of each other`, async ({ page }) => {
      const response = await page.goto(route);
      expect(response?.status()).toBe(route === '/design-clarity-page-does-not-exist' ? 404 : 200);
      await page.waitForFunction(() => document.querySelectorAll('astro-island[ssr]').length === 0);
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.evaluate(() => document.fonts.ready);

      const { overflow, problems } = await measure(page);
      const real = problems.filter((problem) => {
        if (problem.kind !== 'overlap') return true;
        const [a = '', b = ''] = problem.detail.split(' x ');
        return !trackedOverlap(a, b);
      });
      expect(overflow, `${route} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(0);
      expect(real, `${route}: ${JSON.stringify(real, null, 1)}`).toEqual([]);
    });
  }
});
