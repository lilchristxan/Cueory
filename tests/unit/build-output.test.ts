/**
 * Checks the built site in dist/. Run `npm run build` first (CI does).
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { kitFormAction, kitLandingUrl, newsletter, site } from '../../src/config/site';
import { draftsAllowed } from '../../src/islands/anatomylab';
import { draftBuildEnv } from '../../src/lessons/draftgate';
import { initialJsFiles, initialJsGzipBytes, inlineScriptBodies } from './perf-scan';
import { isProductionBuild } from '../../scripts/prune-preview.mjs';

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return htmlFiles(p);
    return p.endsWith('.html') ? [p] : [];
  });
}

const requiredPages = [
  'index.html',
  'learn/study-skills.html',
  'privacy.html',
  'terms.html',
  'disclaimer.html',
  'support.html',
  'subscribed.html',
];

// Original 31 route baselines: staging 65a05c3 (2026-11-03), rebuilt from
// its pinned lockfile with Node 24.22.2 and rescanned using today's corrected
// static-import / inline-script / gzip algorithm. Reproduction: CI run
// 41956096721, job 127011229250, HISTORICAL_CORRECTED_JS_BUDGETS output.
// This corrects the original scanner's missing import paths, not a budget reset.
// Routes added since that staging commit use measured
// gzip sizes from the exact-head CI merge build in run 41864993683.
// Added routes below were measured in exact-head CI run 41933505423.
// Newly integrated routes measured with the same current scanner in exact-head CI run 41945246600.
// Public /anatomy measured at 89,662 gzip bytes on exact-head CI run 43557775443,
// checks job 132334423942 (2026-11-14); no other route budget changed.
// This includes external scripts in the HTML, Astro island components and renderers,
// their static imports, and inline scripts. Dynamic imports are intentionally excluded.
const initialJsBudget = {
  // The notebook (task-notebook/1-editor): the page shell only; the TipTap editor is a dynamic import and is left out of this scanner. Measured 2026-12-05.
  'notebook.html': 91673,
  // The flashcards builder (task-build/flashcards-1): React island with the editor, study, CSV and print sheets, no third-party code. Measured 2026-12-06.
  'cards.html': 94616,
  // The fill-in builder (task-build/fill-in-1): the page and its island; every part loads together. Measured 2026-12-06.
  'fill-in.html': 94835,
  // The practice quiz builder (task-build/practice-quiz-1): the React island and its page shell, no editor engine. Measured 2026-12-06.
  'practice-quiz.html': 96063,
  // Module plan pages M00 to M17 (curriculum draft 4; one shared baseline), measured locally with this scanner on the branch build (2026-11-29).
  'learn/medsurg/m00.html': 88244,
  'learn/medsurg/m01.html': 88244,
  'learn/medsurg/m02.html': 88244,
  'learn/medsurg/m03.html': 88244,
  'learn/medsurg/m04.html': 88244,
  'learn/medsurg/m05.html': 88244,
  'learn/medsurg/m06.html': 88244,
  'learn/medsurg/m07.html': 88244,
  'learn/medsurg/m08.html': 88244,
  'learn/medsurg/m09.html': 88244,
  'learn/medsurg/m10.html': 88244,
  'learn/medsurg/m11.html': 88244,
  'learn/medsurg/m12.html': 88244,
  'learn/medsurg/m13.html': 88244,
  'learn/medsurg/m14.html': 88244,
  'learn/medsurg/m15.html': 88244,
  'learn/medsurg/m16.html': 88244,
  'learn/medsurg/m17.html': 88244,
  '404.html': 147695,
  'about.html': 90627,
  'account.html': 123795,
  'account/two-factor.html': 110576,
  'admin/flags.html': 92161,
  'anatomy.html': 89662,
  'auth/callback.html': 148073,
  'breaks.html': 151899,
  'coming-soon.html': 90627,
  'courses.html': 90627,
  'videos.html': 91676,
  'disclaimer.html': 148122,
  'index.html': 153943,
  // Nursing math course pages: the account corner, the footer and (on the course and module pages) the on-device
  // "next for you" island, which carries the adaptive engine (#1345). Course and module pages re-measured locally
  // with this scanner on the branch build after #1317 merged (2026-11-29); the other math pages are unchanged.
  'learn/math.html': 96764,
  'learn/math/card.html': 84203,
  'learn/math/credits.html': 84203,
  'learn/math/critical-care-drips.html': 94789,
  'learn/math/injections-syringes.html': 94789,
  'learn/math/intake-output.html': 94789,
  'learn/math/iv-fluids-infusions.html': 94789,
  'learn/math/lesson-map.html': 84203,
  'learn/math/math-refresh.html': 94789,
  'learn/math/oral-meds.html': 94789,
  'learn/math/orders-labels.html': 94789,
  'learn/math/piggybacks-iv-push.html': 94789,
  'learn/math/pretest.html': 88250,
  'learn/math/units-conversions.html': 94789,
  'learn/math/weight-based-dosing.html': 94789,
  'learn/math/worksheet.html': 84404,
  'learn/math/math-refresh/practice/step-builder.html': 88244,
  'learn/math/math-refresh/practice/measure-it.html': 88244,
  'learn/math/math-refresh/practice/is-this-safe.html': 88244,
  'learn/math/math-refresh/practice/quiz.html': 88244,
  'learn/math/units-conversions/practice/step-builder.html': 88244,
  'learn/math/units-conversions/practice/measure-it.html': 88244,
  'learn/math/units-conversions/practice/is-this-safe.html': 88244,
  'learn/math/units-conversions/practice/quiz.html': 88244,
  'learn/math/intake-output/practice/step-builder.html': 88244,
  'learn/math/intake-output/practice/measure-it.html': 88244,
  'learn/math/intake-output/practice/is-this-safe.html': 88244,
  'learn/math/intake-output/practice/quiz.html': 88244,
  'learn/math/orders-labels/practice/step-builder.html': 88244,
  'learn/math/orders-labels/practice/measure-it.html': 88244,
  'learn/math/orders-labels/practice/is-this-safe.html': 88244,
  'learn/math/orders-labels/practice/quiz.html': 88244,
  'learn/math/oral-meds/practice/step-builder.html': 88244,
  'learn/math/oral-meds/practice/measure-it.html': 88244,
  'learn/math/oral-meds/practice/pump.html': 88244,
  'learn/math/oral-meds/practice/is-this-safe.html': 88244,
  'learn/math/oral-meds/practice/quiz.html': 88244,
  'learn/math/injections-syringes/practice/step-builder.html': 88244,
  'learn/math/injections-syringes/practice/measure-it.html': 88244,
  'learn/math/injections-syringes/practice/is-this-safe.html': 88244,
  'learn/math/injections-syringes/practice/quiz.html': 88244,
  'learn/math/weight-based-dosing/practice/step-builder.html': 88244,
  'learn/math/weight-based-dosing/practice/measure-it.html': 88244,
  'learn/math/weight-based-dosing/practice/is-this-safe.html': 88244,
  'learn/math/weight-based-dosing/practice/quiz.html': 88244,
  'learn/math/iv-fluids-infusions/practice/step-builder.html': 88244,
  'learn/math/iv-fluids-infusions/practice/measure-it.html': 88244,
  'learn/math/iv-fluids-infusions/practice/pump.html': 88244,
  'learn/math/iv-fluids-infusions/practice/is-this-safe.html': 88244,
  'learn/math/iv-fluids-infusions/practice/quiz.html': 88244,
  'learn/math/piggybacks-iv-push/practice/step-builder.html': 88244,
  'learn/math/piggybacks-iv-push/practice/measure-it.html': 88244,
  'learn/math/piggybacks-iv-push/practice/is-this-safe.html': 88244,
  'learn/math/piggybacks-iv-push/practice/quiz.html': 88244,
  'learn/math/critical-care-drips/practice/step-builder.html': 88244,
  'learn/math/critical-care-drips/practice/measure-it.html': 88244,
  'learn/math/critical-care-drips/practice/is-this-safe.html': 88244,
  'learn/math/critical-care-drips/practice/quiz.html': 88244,
  'learn/questions.html': 97613,
  // Unit pre-test (task-medsurg/unit-pretest): the pre-test rules; the question player loads only once questions are ready
  // (task-perf/study-page-headroom), measured 2026-12-17 (study budget is 110592; it was 108576).
  'learn/pretest/m00.html': 99852,
  'learn/pretest/m01.html': 99852,
  'learn/pretest/m02.html': 99852,
  'learn/pretest/m03.html': 99852,
  'learn/pretest/m04.html': 99852,
  'learn/pretest/m05.html': 99852,
  'learn/pretest/m06.html': 99852,
  'learn/pretest/m07.html': 99852,
  'learn/pretest/m08.html': 99852,
  'learn/pretest/m09.html': 99852,
  'learn/pretest/m10.html': 99852,
  'learn/pretest/m11.html': 99852,
  'learn/pretest/m12.html': 99852,
  'learn/pretest/m13.html': 99852,
  'learn/pretest/m14.html': 99852,
  'learn/pretest/m15.html': 99852,
  'learn/pretest/m16.html': 99852,
  'learn/pretest/m17.html': 99852,
  'learn/study-skills/cards.html': 156387,
  'learn/study-skills/fill-in.html': 153132,
  'learn/study-skills/label-it.html': 150373,
  'learn/study-skills/learn-mode.html': 153947,
  'learn/study-skills/matching.html': 154728,
  // organizer.html is the diagram editor (task organizer 1): React, the editor and its model, measured on this PR with no third-party code. It has no site header, so it loads less than the study pages.
  'organizer.html': 95126,
  'learn/study-skills/organizer.html': 153555,
  'learn/study-skills/print-cards.html': 89731, // #46: measured on merge 3c918c0f with Node 24.22.1 and this scanner
  'learn/study-skills/questions.html': 151681,
  'learn/study-skills.html': 147632,
  'learn/video-sample.html': 148178,
  'learn.html': 150346,
  'message.html': 89731,
  // The hub (2026-11-17): no game loads here any more. Measured from a local Node 24 build of lane8/play-hub; it was
  // 168,467 with all four games on the page.
  'from/email.html': 153943, // campaign link (Christian approved the same limit as the home page, 2026-11-29)
  'from/flyer.html': 153943, // campaign link (Christian approved the same limit as the home page, 2026-11-29)
  'from/friend.html': 153943, // campaign link (Christian approved the same limit as the home page, 2026-11-29)
  'from/instagram.html': 153943, // campaign link (Christian approved the same limit as the home page, 2026-11-29)
  'from/tiktok.html': 153943, // campaign link (Christian approved the same limit as the home page, 2026-11-29)
  'from/youtube.html': 153943, // campaign link (Christian approved the same limit as the home page, 2026-11-29)
  'play.html': 104558,
  'play/hello-cards.html': 91427,
  'play/stat.html': 96284, // Task 640: measured from a local Node 24.22.2 build, not yet from CI
  'play/tachyyy.html': 96284, // Canonical Tachyyy keeps Stat's same game bundle baseline.
  // Each game on its own page (2026-11-17, D-pending): these routes stopped being share landings and now load their game.
  // Measured from a local Node 24 build of lane8/game-pages; the old 89,662 baseline was a page with no game on it.
  'play/crossword.html': 121556,
  'play/pillo.html': 119797,
  'play/sudoku.html': 122156,
  'play/wordpill.html': 124013, // renamed from vialo (2026-11-26): the same game bundle
  'play/vialo.html': 84678, // the old address: a small page that sends visitors to /play/wordpill; measured from a local build
  'play/word-path.html': 120824,
  'play/piccline.html': 120824, // Canonical Piccline keeps Word Path's same game bundle baseline.
  'preview/adaptive-learning.html': 94539,
  'preview/admin-flags.html': 92161,
  'preview/admin-crm.html': 103780, // measured from a local build: the CRM screens, charts and sample answers
  'admin.html': 103780, // the same screens with the live database source
  'preview/anatomy-text.html': 89104,
  'preview/anatomy-lab.html': 89027,
  'preview/body-viewer.html': 151504,
  'preview/home-coming-soon.html': 88021,
  'preview/concept-map.html': 91589,
  'preview/word-search.html': 131771, // measured from a local build: the older 11 x 11 word search game bundle, kept as a preview page only
  'preview/pre-test.html': 100468, // measured from a local build; React island that loads a labeled sample file after the page opens
  'preview/module-path.html': 89805, // measured from a local build; the page ships rendered screens, not the engine
  'preview/course-map.html': 90298, // measured from a local Node build; the page carries the 19-unit map and the sample-scenario island
  'preview/email.html': 146752,
  'preview/prose.html': 146752,
  'preview/vial-platter.html': 90952,
  'preview/reminders.html': 148152,
  'preview/rewards.html': 89731,
  'preview/share.html': 151522,
  'preview/sky.html': 100804,
  'preview/home-social.html': 88021,
  'preview/states.html': 146752,
  'preview/survey.html': 90800,
  'privacy.html': 148122,
  'profile.html': 108676,
  'progress.html': 153183,
  'reset-password.html': 167326,
  'resources.html': 89662,
  'signin.html': 166433,
  'signup.html': 166433,
  'start.html': 152098,
  'subscribed.html': 146752,
  'support.html': 148122,
  'terms.html': 148122,
} satisfies Record<string, number>;

// A build that shows drafts (staging, previews and the browser tests: CUEORY_ANATOMY_DRAFTS=1) puts the anatomy lab
// itself on its preview page; the live build shows "coming soon" there and loads no lab script, so the budget above
// stays as it is for the live build. This is the lab page's own limit on a drafts build: 109,328 gzip bytes measured at
// merge request !102 (local Node 24 build) plus about 5%. Christian's decision 2026-11-11 (D-pending, Task 178).
const draftsBuildJsLimit: Record<string, number> = {
  'preview/anatomy-lab.html': 114795,
};

/** True when a built page carries the anatomy lab island, which only a build that shows drafts renders. */
function showsDraftLab(page: string): boolean {
  return existsSync(page) && /component-url="[^"]*AnatomyLab\./.test(readFileSync(page, 'utf8'));
}

describe('inline JavaScript collection', () => {
  it('handles mixed-case script closing tags and extended closing-tag whitespace', () => {
    expect(inlineScriptBodies('<SCRIPT type="module">const n = 1;</SCRIPT\t\n extra>')).toEqual(['const n = 1;']);
  });

  it('ignores similarly named tags and preserves Unicode offsets', () => {
    expect(inlineScriptBodies('<scripture>ignore</scripture>İ<script>const label = "✓";</script>'))
      .toEqual(['const label = "✓";']);
  });
});

/**
 * A built page's markup without the contents of its script elements, found by plain text search in a lowercase copy.
 * Used only to inspect our own build output (Astro's scripts can contain everyday words such as "window").
 */
function markupOutsideScripts(html: string): string {
  const lower = html.toLowerCase();
  let markup = '';
  let at = 0;
  for (;;) {
    const open = lower.indexOf('<script', at);
    if (open === -1) return markup + html.slice(at);
    markup += html.slice(at, open);
    const close = lower.indexOf('</script', open);
    if (close === -1) return markup;
    at = close + '</script'.length;
  }
}

describe.skipIf(!existsSync(dist))('built site', () => {
  const pages = htmlFiles(dist);
  const latoPreloads = ['/fonts/lato-latin-400-normal.woff2', '/fonts/lato-latin-700-normal.woff2'];

  it('keeps canonical game aliases on their retained legacy route budgets', () => {
    expect(initialJsBudget['play/tachyyy.html']).toBe(initialJsBudget['play/stat.html']);
    expect(initialJsBudget['play/piccline.html']).toBe(initialJsBudget['play/word-path.html']);
  });

  it('keeps each route within 10% of its initial JavaScript gzip budget', () => {
    const routes = pages.map((page) => relative(dist, page).replaceAll('\\', '/'));
    const missingBudgets = routes.filter((page) => !(page in initialJsBudget));
    expect(
      missingBudgets.map((page) => `${page}: ${initialJsGzipBytes(join(dist, page))} gzip bytes`),
      'Every built route must have a measured JavaScript budget',
    ).toEqual([]);
    // The live build removes /preview/* (scripts/prune-preview.mjs). Which build this is comes from the environment,
    // never from the output, so a staging build that wrongly lost its previews fails here instead of passing.
    const previewPruned = isProductionBuild(process.env);
    expect(existsSync(join(dist, 'preview')), 'dist/preview exists exactly when this is not the production build').toBe(!previewPruned);
    const budgeted = Object.entries(initialJsBudget).filter(([page]) => !(previewPruned && page.startsWith('preview/')));
    expect(routes.sort()).toEqual(budgeted.map(([page]) => page).sort());
    const overBudget = budgeted.flatMap(([page, budget]) => {
      const actual = initialJsGzipBytes(join(dist, page));
      const draftsLimit = draftsBuildJsLimit[page];
      const limit = draftsLimit !== undefined && showsDraftLab(join(dist, page)) ? draftsLimit : Math.ceil(budget * 1.1);
      return actual > limit ? [`${page}: ${actual} gzip bytes exceeds limit ${limit} (baseline ${budget})`] : [];
    });
    // Only compute and report bundle contributions when the invariant fails. This
    // identifies shared scripts worth investigating without relaxing any budget.
    const baselineDiagnostic = overBudget.length > 0
      ? initialJsFiles(join(dist, '404.html'))
        .map((file) => ({
          asset: relative(dist, file).replaceAll('\\', '/'),
          gzipBytes: gzipSync(readFileSync(file)).length,
        }))
        .sort((a, b) => b.gzipBytes - a.gzipBytes)
        .slice(0, 12)
      : [];
    expect(
      overBudget,
      'All route JavaScript budgets must remain within the original 10% limit. ' +
        'Representative 404-page external module sizes (largest first): ' +
        JSON.stringify(baselineDiagnostic),
    ).toEqual([]);
  });

  it('marketing pages preload the self-hosted serif (D-41), and every preloaded file exists', () => {
    const preloads = (html: string) =>
      [...html.matchAll(/<link\b[^>]*rel="preload"[^>]*>/g)].map((m) => /href="([^"]+)"/.exec(m[0])![1]!);
    for (const page of ['index.html', 'privacy.html', 'support.html', '404.html']) {
      const hrefs = preloads(readFileSync(join(dist, page), 'utf8'));
      expect(hrefs, page).toContain('/fonts/bodoni-moda-latin-opsz-normal.woff2');
      for (const href of hrefs) expect(existsSync(join(dist, href)), href).toBe(true);
    }
    // Study screens stay quiet: no display font. They preload only the two Lato files every page uses (lane 9).
    expect(preloads(readFileSync(join(dist, 'learn/study-skills.html'), 'utf8'))).toEqual(latoPreloads);
  });

  // Christian approved 2026-11-29 (option a): the old /play/vialo forwarding page is standalone (no Layout: no site menu, building notice or font preloads).
  const standalonePages = new Set(['play/vialo.html']);
  // breaks.html is a full-screen page (Christian, 6 Dec 2026): header, building strip and footer are all left out, like the game pages (D-207).
  // The notebook is a full-screen workspace with its own top bar, like the game pages: no building strip above it.
  // Focused study screens (approved #1331 design, Label it, Flashcards) and /breaks own the top of the screen.
  const fullScreenPages = new Set(['notebook.html', 'breaks.html', 'learn/study-skills/questions.html', 'cards.html', 'learn/study-skills/label-it.html', 'practice-quiz.html', 'fill-in.html']);
  it('every page preloads exactly the two Lato weights in use, and each file exists (lane 9, fonts)', () => {
    for (const page of pages) {
      if (standalonePages.has(page.replace(dist, ''))) continue;
      const html = readFileSync(page, 'utf8');
      const fonts = [...html.matchAll(/<link\b[^>]*rel="preload"[^>]*>/g)]
        .map((m) => m[0])
        .filter((link) => link.includes('as="font"'));
      for (const link of fonts) {
        expect(link, relative(dist, page)).toContain('type="font/woff2"');
        expect(link, relative(dist, page)).toMatch(/\scrossorigin[\s>]/);
      }
      const hrefs = fonts.map((link) => /href="([^"]+)"/.exec(link)![1]!);
      expect(hrefs.filter((href) => href.includes('/lato-')), relative(dist, page)).toEqual(latoPreloads);
    }
    for (const href of latoPreloads) expect(existsSync(join(dist, href)), href).toBe(true);
    // Every @font-face that can swap keeps font-display: swap; only the preloaded serif may be optional.
    const css = readdirSync(join(dist, '_astro')).filter((f) => f.endsWith('.css'))
      .map((f) => readFileSync(join(dist, '_astro', f), 'utf8')).join('\n');
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!);
    const lato = faces.filter((face) => /font-family:\s*["']?Lato/.test(face));
    expect(lato.length).toBeGreaterThanOrEqual(2);
    for (const face of lato) expect(face).toMatch(/font-display:\s*swap/);
  });

  it('does not preload unused italic Bodoni on home, while retaining its font file (Task 187)', () => {
    const home = readFileSync(join(dist, 'index.html'), 'utf8');
    const preloads = [...home.matchAll(/<link\b[^>]*rel="preload"[^>]*>/g)].map((match) => match[0]);
    expect(preloads.some((link) => link.includes('/fonts/bodoni-moda-latin-opsz-italic.woff2'))).toBe(false);
    expect(existsSync(join(dist, 'fonts/bodoni-moda-latin-opsz-italic.woff2'))).toBe(true);
  });

  it('ships the font license with the fonts', () => {
    expect(readFileSync(join(dist, 'fonts/bodoni-moda-OFL.txt'), 'utf8')).toContain('SIL Open Font License');
  });

  it.each(requiredPages)('has %s', (page) => {
    expect(existsSync(join(dist, page))).toBe(true);
  });

  it.each(pages.map((p) => [p.replace(dist, '')]))('%s has a strict CSP and a language', (page) => {
    const html = readFileSync(join(dist, page), 'utf8');
    expect(html).toMatch(/<html lang="en"/);
    const csp = /<meta http-equiv="content-security-policy" content="([^"]+)"/.exec(html)?.[1];
    expect(csp, 'missing CSP meta tag').toBeDefined();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('unsafe-inline');
    // Never 'unsafe-eval'. The one exception is 'wasm-unsafe-eval', which allows WebAssembly only, for site search
    // (D-49), and only in script-src.
    expect(csp!.split(/[\s;]+/)).not.toContain("'unsafe-eval'");
    expect(csp!.replaceAll("'wasm-unsafe-eval'", '')).not.toContain('unsafe-eval');
    const scriptSrc = /script-src ([^;]+)/.exec(csp!)![1]!;
    expect(csp!.replace(scriptSrc, '')).not.toContain('wasm-unsafe-eval');
  });

  it('gives every indexable page and about/support/404 complete, unique social metadata', () => {
    const socialTitles = new Map<string, string>();
    const informationPages = new Set(['about.html', 'support.html', '404.html']);
    expect(pages.map((page) => relative(dist, page))).toEqual(expect.arrayContaining([...informationPages]));
    const meta = (html: string, property: string) =>
      new RegExp(`<meta property="${property}" content="([^"]*)"`).exec(html)?.[1];
    const twitter = (html: string, name: string) =>
      new RegExp(`<meta name="${name}" content="([^"]*)"`).exec(html)?.[1];

    for (const pagePath of pages) {
      const page = relative(dist, pagePath);
      const html = readFileSync(pagePath, 'utf8');
      // A page kept out of search still needs an image and identity when someone shares its link.
      if (html.includes('<meta name="robots" content="noindex') && !informationPages.has(page)) continue;

      const title = /<title>([^<]+)<\/title>/.exec(html)?.[1];
      const description = /<meta name="description" content="([^"]*)"/.exec(html)?.[1];
      expect(title, `${page}: title`).toBeTruthy();
      expect(description, `${page}: description`).toBeTruthy();
      expect(socialTitles.has(title!), `${page}: duplicate title`).toBe(false);
      socialTitles.set(title!, page);

      expect(html, `${page}: canonical`).toContain(`rel="canonical" href="https://cueory.app/`);
      expect(meta(html, 'og:title'), `${page}: og:title`).toBe(title);
      expect(meta(html, 'og:description'), `${page}: og:description`).toBe(description);
      const gameImage = page === 'play.html' || /^play\/(pillo|wordpill|piccline|crossword|word-path|sudoku)\.html$/.test(page);
      const expectedOgImage = gameImage ? 'https://cueory.app/share/games-scene.png' : 'https://cueory.app/share/study-ivory.png';
      expect(meta(html, 'og:image'), `${page}: og:image`).toBe(expectedOgImage);
      expect(existsSync(join(dist, gameImage ? 'share/games-scene.png' : 'share/study-ivory.png')), `${page}: og:image file`).toBe(true);
      expect(twitter(html, 'twitter:card'), `${page}: twitter:card`).toBe('summary_large_image');
      expect(twitter(html, 'twitter:title'), `${page}: twitter:title`).toBe(title);
      expect(twitter(html, 'twitter:description'), `${page}: twitter:description`).toBe(description);
      expect(twitter(html, 'twitter:image'), `${page}: twitter:image`).toBe(meta(html, 'og:image'));
      if (informationPages.has(page)) {
        const image = readFileSync(join(dist, 'share/study-ivory.png'));
        expect(image.equals(readFileSync(join(process.cwd(), 'public/share/study-ivory.png')))).toBe(true);
        expect([...image.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([1200, 630]);
      }
    }
  });

  it('builds the site search index next to the pages (D-49)', () => {
    expect(existsSync(join(dist, 'pagefind', 'pagefind.js'))).toBe(true);
    expect(htmlFiles(join(dist, 'pagefind'))).toEqual([]);
  });

  it('the generated search index contains only indexable, non-preview pages (Task 249)', () => {
    const entry = JSON.parse(readFileSync(join(dist, 'pagefind', 'pagefind-entry.json'), 'utf8')) as {
      languages?: { en?: { page_count?: number } };
    };
    const searchablePages = pages.filter((page) => {
      const html = readFileSync(page, 'utf8');
      return /<main[^>]*\sdata-pagefind-body(?:="")?[\s>]/.test(html);
    });

    expect(entry.languages?.en?.page_count).toBe(searchablePages.length);
    // No preview page may be indexed in any build, and a pruned build has none to index.
    expect(searchablePages.filter((page) => page.includes('/preview/'))).toEqual([]);
    expect(searchablePages.every((page) => !readFileSync(page, 'utf8').includes('content="noindex'))).toBe(true);
  });

  it.each(pages.map((p) => [p.replace(dist, '')]))('%s: site search indexes it only if search engines may (D-49)', (page) => {
    const html = readFileSync(join(dist, page), 'utf8');
    const noindex = html.includes('<meta name="robots" content="noindex');
    const body = /<main[^>]*\sdata-pagefind-body(?:="")?[\s>]/.test(html);
    expect(body, noindex ? 'a noindex page must stay out of site search' : 'this page should be searchable').toBe(
      !noindex,
    );
    if (body) expect(html).toMatch(/<main[^>]*\sdata-pagefind-meta="title:[^"]+"/);
  });

  it.each(pages.map((p) => [p.replace(dist, '')]))('%s: the CSP allows every inline script by hash', (page) => {
    const html = readFileSync(join(dist, page), 'utf8');
    const csp = /<meta http-equiv="content-security-policy" content="([^"]+)"/.exec(html)![1];
    const scriptSrc = /script-src ([^;]+)/.exec(csp)![1];
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    expect(inline.length).toBeGreaterThan(0);
    for (const body of inline) {
      const hash = `'sha256-${createHash('sha256').update(body).digest('base64')}'`;
      expect(scriptSrc, `inline script not allowed: ${body.slice(0, 60)}`).toContain(hash);
    }
  });

  // Game pages (the Games v2 frame, Christian 2026-11-23) have no building strip and no site menu bar; every other page keeps the strip.
  const isGamePage = (page: string) => readFileSync(join(dist, page), 'utf8').includes('data-game-page=');
  // The organizer editor (organizer 1) is a full-screen tool like the game frame: it owns the top of the screen, so it has no building strip.
  const fullScreenTools = new Set(['organizer.html']);
  it.runIf(site.showBuildingNotice).each(pages.map((p) => [p.replace(dist, '')]).filter(([p]) => !isGamePage(p!) && !standalonePages.has(p!) && !fullScreenPages.has(p!) && !fullScreenTools.has(p!)))(
    '%s shows the building notice',
    (page) => {
      const html = readFileSync(join(dist, page), 'utf8');
      expect(html).toContain("We&#39;re still building. ");
      expect(html).toContain('Please ');
      expect(html).toContain(' our development.');
      expect(html).toContain(' More coming soon!');
      expect(html).toContain('>Support<');
      expect(html).toContain('> us.<');
    },
  );

  it.each(pages.map((p) => [p.replace(dist, '')]).filter(([p]) => isGamePage(p!)))(
    '%s (a game page) has no building strip and no site menu bar',
    (page) => {
      const html = readFileSync(join(dist, page), 'utf8');
      expect(html).not.toContain("We&#39;re still building. ");
      expect(html).not.toContain('<header');
      expect(html).toContain('skip to content');
    },
  );

  it('label it: the page holds no label text; the labels come from their own JSON file (Codex review of #71)', () => {
    const source = JSON.parse(readFileSync(new URL('../../content/label-it/study-skills-01.json', import.meta.url), 'utf8'));
    const html = readFileSync(join(dist, 'learn/study-skills/label-it.html'), 'utf8');
    // Astro's own scripts can contain everyday words like "window"; what matters is the page's markup and props.
    const markup = markupOutsideScripts(html);
    for (const label of source.labels as { text: string }[]) {
      expect(markup, label.text).not.toMatch(new RegExp(`\\b${label.text}\\b`, 'i'));
    }
    const props = [...html.matchAll(/<astro-island[^>]*\sprops="([^"]*)"/g)].map((m) => m[1]);
    // The live (drafts-closed) build holds the sample lesson back behind a coming-soon page: only the flag island is left.
    const heldBack = html.includes('data-testid="lesson-soon"');
    expect(props).toEqual([
      ...(heldBack ? [] : [expect.stringMatching(/^\{&quot;src&quot;:\[0,&quot;\/learn\/study-skills\/label-it\/study-skills-01\.json&quot;\],&quot;signInHref&quot;:\[0,&quot;[^&]+&quot;\]\}$/)]),
      // The page passes accountsOff while the accounts gate is closed, so the flag button stays signed out.
      expect.stringMatching(/^\{&quot;page&quot;:\[0,&quot;\/learn\/study-skills\/label-it\.html&quot;\],&quot;itemId&quot;:\[0\],&quot;itemVersionId&quot;:\[0\],&quot;variant&quot;:\[0,&quot;icon&quot;\](,&quot;accountsOff&quot;:\[0,true\])?\}$/),
    ]);
    const served = JSON.parse(readFileSync(join(dist, 'learn/study-skills/label-it/study-skills-01.json'), 'utf8'));
    expect(served.labels.map((l: { text: string }) => l.text)).toEqual(source.labels.map((l: { text: string }) => l.text));
    expect(served.image.credit).toBe(source.image.credit);
  });

  it('questions: the page holds no keys or rationales; only sample items are served (D-33)', () => {
    const source = JSON.parse(readFileSync(new URL('../../content/questions/study-skills-01.json', import.meta.url), 'utf8'));
    const html = readFileSync(join(dist, 'learn/study-skills/questions.html'), 'utf8');
    const markup = markupOutsideScripts(html);
    for (const item of source.items as { stem: string; rationales: Record<string, string> }[]) {
      expect(markup).not.toContain(item.stem);
      for (const rationale of Object.values(item.rationales)) expect(markup).not.toContain(rationale);
    }
    expect(markup).not.toMatch(/&quot;key&quot;|"key"/);
    const props = [...html.matchAll(/<astro-island[^>]*\sprops="([^"]*)"/g)].map((m) => m[1]);
    // The live (drafts-closed) build holds the sample lesson back behind a coming-soon page: only the flag island is left.
    const heldBack = html.includes('data-testid="lesson-soon"');
    const footerFlag = '{&quot;page&quot;:[0,&quot;/learn/study-skills/questions.html&quot;],&quot;itemId&quot;:[0],&quot;itemVersionId&quot;:[0],&quot;variant&quot;:[0,&quot;icon&quot;]}';
    // Exactly one page-level flag in every state: the footer's (the question box adds none), live or held back.
    expect(props).toEqual([
      // The study bar's settings island has no props.
      ...(heldBack ? [] : ['{}', '{&quot;src&quot;:[0,&quot;/learn/study-skills/questions/study-skills-01.json&quot;]}']),
      footerFlag,
    ]);
    expect(html.match(/data-footer-flag/g) ?? []).toHaveLength(1);
    const served = JSON.parse(readFileSync(join(dist, 'learn/study-skills/questions/study-skills-01.json'), 'utf8'));
    expect(served.status).toBe('sample');
    expect(served.items.every((item: { status: string }) => item.status === 'sample')).toBe(true);
  });

  it('real questions (Task 172): the page holds no question data and is kept out of search', () => {
    const html = readFileSync(join(dist, 'learn/questions.html'), 'utf8');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    const props = [...html.matchAll(/<astro-island[^>]*\sprops="([^"]*)"/g)].map((m) => m[1]);
    // Exactly one page-level flag, the footer's, in every state (closed, signed out, empty, failed, ready): the
    // question box adds none here (BoxFlagContext), and the page does not hide the footer's.
    expect(props).toEqual(['{}', '{&quot;page&quot;:[0,&quot;/learn/questions.html&quot;],&quot;itemId&quot;:[0],&quot;itemVersionId&quot;:[0],&quot;variant&quot;:[0,&quot;icon&quot;]}']);
    expect(html.match(/component-export="default"[^>]*props="[^"]*page&quot;/g) ?? []).toHaveLength(1);
    expect(html.match(/data-footer-flag/g) ?? []).toHaveLength(1);
    expect(markupOutsideScripts(html)).not.toMatch(/item_answers|is_correct|&quot;(?:key|rationales)&quot;|"(?:key|rationales)"/);
  });

  it('home page: "video" comes first, the third vial is the practice quiz (it was Learn), and modes not built yet say coming soon (D-43, D-50, D-60)', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    // Home v3: the study methods are the vial platter's buttons (data-platter-vial, data-name, data-href).
    const vials = [...html.matchAll(/<button\b(?=[^>]*\bdata-platter-vial\b)[^>]*>/g)].map((m) => ({
      name: /\bdata-name="([^"]*)"/.exec(m[0])?.[1],
      href: /\bdata-href="([^"]*)"/.exec(m[0])?.[1],
    }));
    const card = (name: string) => {
      const found = vials.find((vial) => vial.name === name);
      expect(found, `vial ${name}`).toBeDefined();
      return found!;
    };
    // The live (drafts-closed) build holds the sample lesson back, so its vials say coming soon instead of linking to it.
    const sampleHref = (mode: string) => (draftsAllowed(draftBuildEnv(process.env)) ? `/learn/study-skills/${mode}` : undefined);
    expect(vials).toHaveLength(10);
    expect(vials[0]!.name).toBe('video');
    expect(card('video')).toEqual({ name: 'video', href: undefined });
    // Christian, 2026-12-06: the Learn vial became the practice quiz builder. Same bottle, new label and link; it links on every build.
    expect(card('practice quiz')).toEqual({ name: 'practice quiz', href: '/practice-quiz' });
    expect(vials.map((vial) => vial.name)).not.toContain('learn');
    expect(card('fill-in')).toEqual({ name: 'fill-in', href: sampleHref('fill-in') });
    expect(card('questions')).toEqual({ name: 'questions', href: sampleHref('questions') });
    expect(card('review')).toEqual({ name: 'review', href: undefined });
    expect(card('notebook')).toEqual({ name: 'notebook', href: '/notebook' });
    expect(html).not.toContain('id="mode-lesson"');
  });

  it('keeps the signup thank-you page out of search engines', () => {
    const html = readFileSync(join(dist, 'subscribed.html'), 'utf8');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
  });

  it('home page signup matches the Kit settings, and the CSP allows only that form address', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    const csp = /<meta http-equiv="content-security-policy" content="([^"]+)"/.exec(html)![1];
    const formAction = /form-action ([^;]+)/.exec(csp)![1].trim();
    if (kitFormAction(newsletter.formAction)) {
      expect(html).toContain(`action="${kitFormAction(newsletter.formAction)}"`);
      expect(html).toContain(`name="${newsletter.emailFieldName}"`);
      expect(formAction).toBe(`'self' ${new URL(kitFormAction(newsletter.formAction)).origin}`);
    } else {
      // No form: a plain link to Kit's landing page (no Kit script, so form-action stays 'self'), or the pending line.
      expect(html).not.toContain('<form');
      expect(formAction).toBe("'self'");
      if (kitLandingUrl(newsletter.landingUrl)) {
        expect(html).toContain(`href="${kitLandingUrl(newsletter.landingUrl)}"`);
        expect(html).not.toContain('sign ups open soon.');
      } else {
        expect(html).toContain('sign ups open soon.');
      }
    }
    expect(html).not.toMatch(/<script\b[^>]*\bsrc="https?:\/\/[^"]*kit\.com/i);
  });

  it('ships the security headers file', () => {
    const headers = readFileSync(join(dist, '_headers'), 'utf8');
    for (const h of [
      "frame-ancestors 'none'",
      'Strict-Transport-Security',
      'X-Content-Type-Options: nosniff',
      'Referrer-Policy',
      'Permissions-Policy',
    ]) {
      expect(headers).toContain(h);
    }
  });

  it('never ships secret-looking values', () => {
    const files = readdirSync(join(dist, '_astro')).map((f) => join(dist, '_astro', f));
    for (const f of [...pages.map((p) => p), ...files.filter((f) => f.endsWith('.js'))]) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/sb_secret_[A-Za-z0-9]/);
      expect(text, f).not.toMatch(/service_role/);
      expect(text, f).not.toMatch(/api_secret|kit_api_key/i);
    }
  });
});

describe('no public worksheet answer key (Christian, 2026-11-29)', () => {
  it('has no worksheet-key page, and no built page carries the worksheet solutions table or links to it', () => {
    expect(existsSync(join(dist, 'learn/math/worksheet-key.html'))).toBe(false);
    const offenders = htmlFiles(dist).filter((file) => {
      const html = readFileSync(file, 'utf8');
      // Matched by the table's own data and markup, not by a heading: the testid, its class, and any link to the old route.
      return /data-testid="worksheet-solutions"/.test(html) || /<table[^>]*class="[^"]*\bmc-key\b/.test(html) || /worksheet-key/.test(html);
    });
    expect(offenders.map((file) => relative(dist, file))).toEqual([]);
  });
});

describe('held math sample content follows the drafts gate', () => {
  const showsDrafts = draftsAllowed(draftBuildEnv(process.env));
  const modulePages = () => htmlFiles(dist).filter((file) => /learn\/math\/[^/]+\.html$/.test(relative(dist, file).replace(/\\/g, '/')) && readFileSync(file, 'utf8').includes('class="mc-module"'));
  it('finds the module pages', () => {
    expect(modulePages().length).toBe(10);
  });
  it.each(['data-testid="three-ways"', 'class="mc-methods"', 'class="mc-order"'])('module pages %s only where drafts may show', (marker) => {
    for (const file of modulePages()) expect(readFileSync(file, 'utf8').includes(marker), relative(dist, file)).toBe(showsDrafts);
  });
  it('the worksheet shows its problems only where drafts may show, and says coming soon in the live build', () => {
    const html = readFileSync(join(dist, 'learn/math/worksheet.html'), 'utf8');
    expect(html.includes('data-testid="worksheet-problems"')).toBe(showsDrafts);
    expect(html.includes('data-testid="worksheet-coming-soon"')).toBe(!showsDrafts);
  });
});

describe('worksheet setups and answers never ship in a script of a drafts-closed build', () => {
  const sample = JSON.parse(readFileSync(fileURLToPath(new URL('../../content/samples/math-course/course.json', import.meta.url)), 'utf8')) as {
    worksheet: { problems: { prompt: string; setup: string; answer: string }[]; bonus: { setup: string; answer: string } };
  };
  // Long, distinctive setup strings (short answers such as "250 mg" could appear anywhere by chance).
  const solutions = [...sample.worksheet.problems.map((problem) => problem.setup), sample.worksheet.bonus.setup].filter((text) => text.length >= 12);
  const jsFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? jsFiles(join(dir, entry.name)) : entry.name.endsWith('.js') ? [join(dir, entry.name)] : []);
  it('finds script files to scan', () => {
    expect(jsFiles(dist).length).toBeGreaterThan(0);
  });
  it('no page or script carries a worksheet setup when drafts are closed', () => {
    if (draftsAllowed(draftBuildEnv(process.env))) return;
    const offenders = [...htmlFiles(dist), ...jsFiles(dist)].filter((file) => {
      const text = readFileSync(file, 'utf8');
      return solutions.some((setup) => text.includes(setup) || text.includes(JSON.stringify(setup).slice(1, -1)));
    });
    expect(offenders.map((file) => relative(dist, file))).toEqual([]);
  });
});
