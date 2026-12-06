import { readdirSync, statSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Course pages use sentence case: a heading, button or link never starts with a lowercase letter (Christian's copy rule).
 * Allowed to start lowercase: the "cueory" logo and name, the building-notice banner, the site header and footer, and
 * the marketing and legal pages (not visited here). A new lowercase-initial label on a course page fails this test; fix the copy, not the test.
 */
const BASE = [
  '/courses',
  '/learn',
  '/learn/pretest/m01',
  '/learn/math',
  '/learn/study-skills',
  '/learn/study-skills/questions',
  '/learn/questions',
];

/** Every built page under a folder of dist/, as a route: every Med-Surg unit page, every lesson page and every lesson mode screen. */
function routes(folder: string, depth = 1): string[] {
  const root = `dist/${folder}`;
  const found: string[] = [];
  const walk = (dir: string, level: number) => {
    for (const name of readdirSync(dir)) {
      const path = `${dir}/${name}`;
      if (statSync(path).isDirectory()) { if (level < depth) walk(path, level + 1); continue; }
      if (name.endsWith('.html') && name !== 'index.html') found.push('/' + path.slice('dist/'.length).replace(/\.html$/, ''));
    }
  };
  walk(root, 1);
  return found;
}

const units = routes('learn/medsurg');
const lessonScreens = routes('learn', 2).filter((route) => /^\/learn\/[^/]+(\/[^/]+)?$/.test(route) && !route.startsWith('/learn/medsurg') && !route.startsWith('/learn/math') && !route.startsWith('/learn/pretest'));
const PAGES = [...new Set([...BASE, ...units, ...lessonScreens])];

test('the sweep covers every Med-Surg unit page', () => {
  expect(units.length).toBeGreaterThanOrEqual(18);
});

const ALLOWED = /^cueory\b/;

async function lowercaseLabels(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const visible = (el: Element) => {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    for (const el of document.querySelectorAll('main h1, main h2, main h3, main h4, main h5, main h6, main button, main a, main [role="button"], main [role="link"]')) {
      // Only the page's own content (main) is checked: the site header, footer and skip link are site-wide chrome. The logo and the building-notice banner are allowlisted too.
      if (el.closest('[data-testid="building-notice"], [data-testid="tachyyy-chip"], [data-testid="organizer"] ul')) continue;
      if (!visible(el)) continue;
      // A link inside a sentence (text before it in the same paragraph) reads in the sentence's case.
      const before = el.previousSibling?.textContent?.trim() ?? '';
      if (el.tagName === 'A' && before.length > 0) continue;
      const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      const first = text.match(/\p{L}/u)?.[0];
      // A numbered label ("0. tray") starts with its number.
      if (/^\d/.test(text)) continue;
      if (first && first === first.toLowerCase() && first !== first.toUpperCase()) out.push(`${el.tagName.toLowerCase()}: ${text.slice(0, 60)}`);
    }
    return out;
  });
}

for (const path of PAGES) {
  test(`course page ${path}: headings, buttons and links start with a capital`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const bad = (await lowercaseLabels(page)).filter((label) => !ALLOWED.test(label.replace(/^[a-z0-9]+: /, '')));
    expect(bad).toEqual([]);
  });
}
