import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { site } from '../../src/config/site';
import { layoutOpeningProps } from '../../src/pages/sitemap.xml';

const PAGES_ROOT = resolve('src/pages');
const DIST_ROOT = resolve('dist');

function filesEndingIn(folder: string, extension: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '_astro' || entry.name === 'pagefind') return [];
    const file = join(folder, entry.name);
    return entry.isDirectory() ? filesEndingIn(file, extension) : entry.isFile() && file.endsWith(extension) ? [file] : [];
  }).sort();
}

function attribute(tag: string, name: string): string | undefined {
  const match = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return match?.[1] ?? match?.[2];
}

function decoded(value: string): string {
  const named: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity: string) => {
    if (entity.startsWith('#')) {
      const n = entity[1]?.toLowerCase() === 'x'
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
    }
    return named[entity.toLowerCase()] ?? match;
  });
}

interface PageMeta {
  titles: string[];
  descriptions: string[];
  noindex: boolean;
}

/** Inspect the rendered head, not title-looking strings in a body, comment or script. */
function pageMeta(html: string): PageMeta {
  const uncommented = html.replace(/<!--[\s\S]*?-->/g, ' ');
  const head = uncommented.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1] ?? '';
  const titles = [...head.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/gi)]
    .map((match) => decoded(match[1].trim()));
  const metaTags = [...head.matchAll(/<meta\b[^>]*>/gi)].map((match) => match[0]);
  const descriptions = metaTags
    .filter((tag) => attribute(tag, 'name')?.toLowerCase() === 'description')
    .map((tag) => decoded(attribute(tag, 'content') ?? '').trim());
  const noindex = metaTags
    .filter((tag) => attribute(tag, 'name')?.toLowerCase() === 'robots')
    .some((tag) => /(?:^|[,\s])noindex(?:$|[,\s])/i.test(attribute(tag, 'content') ?? ''));
  return { titles, descriptions, noindex };
}

function routeFor(file: string): string {
  const path = relative(DIST_ROOT, file).replaceAll('\\', '/').replace(/\.html$/, '');
  return path === 'index' ? '/' : `/${path.replace(/\/index$/, '')}`;
}

function size(value: string): number { return Array.from(value).length; }
function key(value: string): string { return value.trim().replace(/\s+/g, ' ').toLowerCase(); }

/**
 * Exact existing copy that another issue owner (or Christian) must approve changing.
 * Each exception is only for the specific old text, not for any shorter replacement.
 * See W18 issue #18 for proposed wording. Remove entries as those pages are fixed.
 */
const COPY_EXCEPTIONS: Readonly<Record<string, { title?: string; description?: string }>> = {
  '/': { title: 'cueory' }, // Brand wordmark is intentionally six characters; owner must decide a longer search title.
  '/about': { description: 'About cueory and our mission.' }, // Existing about-page placeholder is below 50 chars.
  '/coming-soon': { description: 'Planned courses and features for cueory.' }, // Existing teaser is below 50 chars.
  '/courses': { description: 'nursing courses on cueory.' }, // Existing course intro is below 50 chars.
  // Private/noindex routes: their current text is pinned, not silently exempted from all checks.
  '/account': { description: 'Your cueory account settings.' },
  '/admin/flags': { description: "cueory's private report inbox." },
  '/disclaimer': { description: 'Cueory is a study aid, not medical advice.' },
  '/learn/video-sample': { description: 'A sample of the lesson video player.' },
  '/preview/anatomy-lab': { description: 'Preview of the anatomy lab.' },
  '/preview/anatomy-text': { description: 'Text-only anatomy structure names.' },
  '/preview/prose': { description: "A private preview of Cueory's reading layout." },
  '/preview/reminders': { description: 'A non-sending preview of review reminder choices.' },
  '/preview/share': { description: 'A private preview of the share sheet component.' },
  '/preview/survey': { description: 'UI preview of the semester finals survey prompt.' },
  '/reset-password': { description: 'Choose a new password for your cueory account.' },
  '/signin': { description: 'Sign in to your cueory account.' },
  '/signup': { description: 'Create your free cueory account.' },
  '/terms': { description: 'The terms for using Cueory.' },
};

// These routes intentionally inherit Layout's site-wide fallback. The two private routes
// are noindex. Pin the only allowed description duplication to this exact set and text.
const SHARED_DEFAULT_ROUTES = new Set(['/', '/auth/callback', '/subscribed']);

// Christian approved 2026-11-29 (option a): the old /play/vialo forwarding page is standalone.
const STANDALONE_PAGES = new Set(['play/vialo.astro']);

/** These three use Layout's documented site.description fallback. */
const DEFAULT_DESCRIPTION_PAGES = new Set([
  'index.astro', // Site's home page uses its canonical site description.
  'auth/callback.astro', // Private sign-in completion, noindex.
  'subscribed.astro', // Private newsletter confirmation, noindex.
]);

/** Preserve keyboard access to the primary content on every page, even if it is noindex. */
function skipNavigationProblems(html: string): string[] {
  const markup = html.replace(/<!--[\s\S]*?-->/g, ' ');
  const skip = /<a\b[^>]*\shref\s*=\s*(["'])#main\1[^>]*>[\s\S]*?<\/a\s*>/i.exec(markup);
  const main = /<main\b[^>]*>/i.exec(markup);
  const problems: string[] = [];
  if (!skip || !/skip to content/i.test(skip[0])) problems.push('missing accessible skip to content link');
  else {
    const classes = attribute(skip[0], 'class') ?? '';
    if (!/(?:^|\s)sr-only(?:\s|$)/.test(classes)
      || !/(?:^|\s)focus:not-sr-only(?:\s|$)/.test(classes)) {
      problems.push('skip link must become visible when focused');
    }
  }
  if (!main || attribute(main[0], 'id') !== 'main') problems.push('main landmark needs id=main');
  if (skip && main && skip.index > main.index) problems.push('skip link must precede the main landmark');
  return problems;
}

describe('W18: page metadata', () => {

  it('robots permits public indexing and advertises exactly one canonical sitemap', () => {
    const lines = readFileSync(join(DIST_ROOT, 'robots.txt'), 'utf8').split(/\r?\n/)
      .map(line => line.replace(/#.*$/, '').trim()).filter(Boolean);
    expect(lines.filter(line => /^user-agent:\s*\*$/i.test(line))).toHaveLength(1);
    expect(lines.filter(line => /^allow:\s*\/$/i.test(line))).toHaveLength(1);
    expect(lines.some(line => /^disallow:\s*\S/i.test(line))).toBe(false);
    expect(lines.filter(line => /^sitemap:/i.test(line)))
      .toEqual([`Sitemap: ${new URL('/sitemap.xml', site.url).href}`]);
  });

  it('sitemap lists every built indexable page exactly once and no noindex page', () => {
    const files = filesEndingIn(DIST_ROOT, '.html');
    expect(files.length).toBeGreaterThan(0);
    const indexable = files.filter(file => !pageMeta(readFileSync(file, 'utf8')).noindex);
    expect(indexable.length).toBeGreaterThan(0);
    const expected = indexable.map(file => new URL(routeFor(file), site.url).href).sort();
    const xml = readFileSync(join(DIST_ROOT, 'sitemap.xml'), 'utf8');
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    const locations = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map(match => decoded(match[1]));
    expect(new Set(locations).size, 'duplicate sitemap entries').toBe(locations.length);
    expect(locations.every(value => new URL(value).origin === new URL(site.url).origin)).toBe(true);
    expect(locations.sort()).toEqual(expected);
  });

  it('declares Layout, a title and an explicit description on each page (except documented fallbacks)', () => {
    const problems: string[] = [];
    const sources = filesEndingIn(PAGES_ROOT, '.astro');
    expect(sources.length).toBeGreaterThan(0);
    for (const file of sources) {
      const name = relative(PAGES_ROOT, file).replaceAll('\\', '/');
      if (STANDALONE_PAGES.has(name)) continue;
      const props = layoutOpeningProps(readFileSync(file, 'utf8'));
      if (!props) { problems.push(`${name}: missing Layout`); continue; }
      if (!/(?:^|\s)title\s*=/.test(props)) problems.push(`${name}: missing Layout title`);
      if (!/(?:^|\s)description\s*=/.test(props) && !DEFAULT_DESCRIPTION_PAGES.has(name)) {
        problems.push(`${name}: missing Layout description`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('reads Layout props even when another attribute contains a > character', () => {
    expect(layoutOpeningProps('<Layout description={a > b} title="public" />'))
      .toContain('title="public"');
    expect(layoutOpeningProps('<!-- <Layout title="hidden" /> --><Layout description="x > y" title="public" />'))
      .toContain('title="public"');
  });

  it('renders one title and description, with useful unique copy for every page', () => {
    const problems: string[] = [];
    const titleOwners = new Map<string, string>();
    const descriptionOwners = new Map<string, string>();
    const htmlFiles = filesEndingIn(DIST_ROOT, '.html');
    expect(htmlFiles.length).toBeGreaterThan(0);

    for (const file of htmlFiles) {
      const route = routeFor(file);
      const meta = pageMeta(readFileSync(file, 'utf8'));
      if (meta.titles.length !== 1 || !meta.titles[0]) problems.push(`${route}: expected one nonempty title`);
      if (meta.descriptions.length !== 1 || !meta.descriptions[0]) problems.push(`${route}: expected one nonempty description`);
      if (meta.titles.length !== 1 || meta.descriptions.length !== 1) continue;

      const title = meta.titles[0];
      const description = meta.descriptions[0];
      if ((size(title) < 10 || size(title) > 60) && COPY_EXCEPTIONS[route]?.title !== title) {
        problems.push(`${route}: title length ${size(title)} (expected 10–60): ${title}`);
      }
      if ((size(description) < 50 || size(description) > 160) && COPY_EXCEPTIONS[route]?.description !== description) {
        problems.push(`${route}: description length ${size(description)} (expected 50–160): ${description}`);
      }

      const earlierTitle = titleOwners.get(key(title));
      if (earlierTitle) problems.push(`${route}: duplicate title with ${earlierTitle}`);
      else titleOwners.set(key(title), route);
      const earlierDescription = descriptionOwners.get(key(description));
      const sharedFallback = description === site.description && earlierDescription !== undefined
        && SHARED_DEFAULT_ROUTES.has(route) && SHARED_DEFAULT_ROUTES.has(earlierDescription);
      if (earlierDescription && !sharedFallback) problems.push(`${route}: duplicate description with ${earlierDescription}`);
      else if (!earlierDescription) descriptionOwners.set(key(description), route);
    }
    expect(problems).toEqual([]);
  });

  it('keeps keyboard skip navigation available even on private and noindex pages', () => {
    const failures: string[] = [];
    const pages = filesEndingIn(DIST_ROOT, '.html');
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) {
      if (relative(DIST_ROOT, page).replaceAll('\\', '/') === 'play/vialo.html') continue; // standalone, see STANDALONE_PAGES
      const problems = skipNavigationProblems(readFileSync(page, 'utf8'));
      failures.push(...problems.map((problem) => relative(DIST_ROOT, page) + ': ' + problem));
    }
    expect(failures).toEqual([]);
  });

  it('rejects missing and inaccessible skip links in synthetic markup', () => {
    const good = '<a href="#main" class="sr-only focus:not-sr-only">skip to content</a><main id="main"></main>';
    expect(skipNavigationProblems(good)).toEqual([]);
    expect(skipNavigationProblems('<!-- ' + good + ' --><main id="main"></main>'))
      .toContain('missing accessible skip to content link');
    expect(skipNavigationProblems('<a href="#main" class="sr-only">skip to content</a><main id="main"></main>'))
      .toContain('skip link must become visible when focused');
    expect(skipNavigationProblems('<a href="#missing" class="sr-only focus:not-sr-only">skip to content</a><main id="main"></main>'))
      .toContain('missing accessible skip to content link');
    expect(skipNavigationProblems('<main id="main"></main>' + good))
      .toContain('skip link must precede the main landmark');
  });

  it('detects missing, duplicate and noindex metadata in representative rendered markup', () => {
    expect(pageMeta('<head><title>Valid</title><meta name="description" content="Description"></head>'))
      .toEqual({ titles: ['Valid'], descriptions: ['Description'], noindex: false });
    expect(pageMeta('<!-- <head><title>hidden</title></head> --><head><title>Real</title><title>Again</title></head>').titles)
      .toEqual(['Real', 'Again']);
    expect(pageMeta('<head><meta content="noindex, nofollow" name="robots" /><meta content="ok" name="description" /></head>'))
      .toEqual({ titles: [], descriptions: ['ok'], noindex: true });
    expect(pageMeta('<head><title>A &amp; B</title><meta name="description" content="Tom &apos;T&apos;" /></head>').titles)
      .toEqual(['A & B']);
  });
});
