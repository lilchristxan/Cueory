import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ABOUT_HREF, aboutShown } from '../../src/lessons/draftgate';
import { sitemapPages } from '../../src/pages/sitemap.xml';
import { isProductionBuild, LIVE_HELD_PAGES, pruneHeldPages } from '../../scripts/prune-preview.mjs';

// For the sitemap tests below. Today /about never reaches the sitemap's gate: it is not in the page list and its
// Layout says noindex. These three stand-ins take both of those out of the way, so the gate is the only thing left that
// can keep /about out. Nothing else in this file reads the page list, and every other file read is the real one.
// 1. No generated lesson pages, so the tests don't need Astro's content layer.
vi.mock('../../src/lessons/load', () => ({ lessonCatalog: async () => ({ lessons: [], problems: [] }) }));
// 2. The page list also names /about, as it will once the page is ready to be found.
vi.mock('../../src/config/routes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/config/routes')>();
  return { ...actual, indexablePages: [...actual.indexablePages, '/about'] };
});
// 3. readFileSync can be told to hand back an indexable about page (see sitemapPagesFor). Until then it is the real one.
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});

/**
 * /about went live on 30 November 2026 (D-201): every kind of build shows it, lists it in the sitemap and links to it
 * from the footer and the side menu. The gate (aboutShown) and the held-pages list stay, so a page can be held back again.
 */
const ENVS = [
  { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' },
  { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'refs/heads/main' },
  { WORKERS_CI: '1', WORKERS_CI_BRANCH: ' main ', CUEORY_ANATOMY_DRAFTS: '1' },
  { WORKERS_CI: '1', WORKERS_CI_BRANCH: '  ' },
  { WORKERS_CI: '1' },
  { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'staging' },
  { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'refs/heads/staging' },
  { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'task-about/hide-live' },
  { CUEORY_ANATOMY_DRAFTS: '1' },
  {},
];

describe('about gate', () => {
  it('is open on every build, the live one included', () => {
    for (const env of ENVS) expect(aboutShown(env), JSON.stringify(env)).toBe(true);
  });

  it('no build deletes the page', () => {
    expect(LIVE_HELD_PAGES).toEqual([]);
    const dist = mkdtempSync(join(tmpdir(), 'cueory-about-kept-'));
    try {
      writeFileSync(join(dist, 'about.html'), '<!doctype html>');
      for (const env of ENVS) {
        expect(pruneHeldPages(env, dist), JSON.stringify(env)).toEqual([]);
        expect(existsSync(join(dist, 'about.html'))).toBe(true);
      }
      expect(isProductionBuild({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' })).toBe(true);
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });

  it('the build deletes held pages before Pagefind indexes the site', () => {
    const build: string = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).scripts.build;
    expect(build.indexOf('node scripts/prune-preview.mjs')).toBeGreaterThan(-1);
    expect(build.indexOf('node scripts/prune-preview.mjs')).toBeLessThan(build.indexOf('pagefind'));
  });

  it('the sitemap still asks the gate, so the page can be held back in one place', () => {
    const source = readFileSync(new URL('../../src/pages/sitemap.xml.ts', import.meta.url), 'utf8');
    expect(source).toMatch(/\.filter\(\(page\) => aboutShown\(\) \|\| page !== ABOUT_HREF\)/);
  });

  it('no page, component or menu links to /about except through the gate', () => {
    const src = fileURLToPath(new URL('../../src/', import.meta.url));
    const files = (folder: string): string[] =>
      readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? files(join(folder, entry.name)) : [join(folder, entry.name)],
      );
    // The page and the gate, the two link lists that name /about (rendered only through the gate, checked below) and the
    // sticky note's list of marketing paths (a path match, not a link).
    const allowed = new Set([
      'pages/about.astro',
      'lessons/draftgate.ts',
      'config/site.ts',
      'config/sitenav.ts',
      'config/routes.ts', // the list of pages search engines may index (not a link)
      'components/SiteFooter.astro',
      'islands/stickynote.ts',
    ]);
    const linking = files(src)
      .filter((file) => !allowed.has(relative(src, file).split('\\').join('/')))
      .filter((file) => /['"`]\/about(?:['"`?#]|\/)/.test(readFileSync(file, 'utf8')));
    expect(linking).toEqual([]);
    expect(ABOUT_HREF).toBe('/about');
    // The footer and the side menu are what render those link lists, and both must drop /about through the gate.
    for (const file of ['components/SiteFooter.astro', 'components/SiteMenu.astro']) {
      expect(readFileSync(join(src, file), 'utf8'), file).toMatch(/aboutShown\(\) \|\| link\.href !== ABOUT_HREF/);
    }
  });
});

type BuildVars = { WORKERS_CI?: string; WORKERS_CI_BRANCH?: string; CUEORY_ANATOMY_DRAFTS?: string };
const BUILD_VARS = ['WORKERS_CI', 'WORKERS_CI_BRANCH', 'CUEORY_ANATOMY_DRAFTS'] as const;
/** The about page as it will be once it may be indexed: the same Layout without noindex. */
const INDEXABLE_ABOUT = '---\nimport Layout from \'../layouts/Layout.astro\';\n---\n<Layout title="about us" description="about cueory"></Layout>\n';

/** The real sitemapPages() for a build with these variables, with /about listed and indexable (see the mocks above). */
async function sitemapPagesFor(env: BuildVars): Promise<string[]> {
  const actual = await vi.importActual<typeof import('node:fs')>('node:fs');
  const aboutSource = resolve('src/pages/about.astro');
  for (const name of BUILD_VARS) vi.stubEnv(name, env[name]);
  vi.mocked(readFileSync).mockImplementation(((...args: Parameters<typeof readFileSync>) =>
    resolve(String(args[0])) === aboutSource ? INDEXABLE_ABOUT : Reflect.apply(actual.readFileSync, undefined, args)) as typeof readFileSync);
  try {
    return await sitemapPages();
  } finally {
    vi.mocked(readFileSync).mockImplementation(actual.readFileSync);
    vi.unstubAllEnvs();
  }
}

describe('about in the sitemap', () => {
  it('every kind of build lists /about, the live one included', async () => {
    for (const env of ENVS) {
      const pages = await sitemapPagesFor(env);
      expect(pages, JSON.stringify(env)).toContain(ABOUT_HREF);
      expect(pages, JSON.stringify(env)).toContain('/');
      expect(pages, JSON.stringify(env)).toContain('/support');
    }
  });
});
