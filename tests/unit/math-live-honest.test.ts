import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mathSamplesShown } from '../../src/math/gate';
import { draftBuildEnv } from '../../src/lessons/draftgate';
import { draftsAllowed } from '../../src/islands/anatomylab';

/**
 * The med math pages are live but their content is held. A drafts-closed build must show structure only: no sample
 * progress, no sample scorecard, no planning board, and no link into held practice.
 */
describe('mathSamplesShown', () => {
  it('is closed for a plain build, the live build and a preview of main', () => {
    expect(mathSamplesShown({})).toBe(false);
    expect(mathSamplesShown({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' })).toBe(false);
    expect(mathSamplesShown({ WORKERS_CI: 'true', WORKERS_CI_BRANCH: 'refs/heads/main' })).toBe(false);
    expect(mathSamplesShown({ WORKERS_CI: '1' })).toBe(false);
  });
  it('is open for staging, previews and the browser-test build', () => {
    expect(mathSamplesShown({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'staging' })).toBe(true);
    expect(mathSamplesShown({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'task-1/x' })).toBe(true);
    expect(mathSamplesShown({ CUEORY_ANATOMY_DRAFTS: '1' })).toBe(true);
  });
});

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
const closed = !draftsAllowed(draftBuildEnv(process.env));
const read = (route: string) => readFileSync(join(dist, `${route}.html`), 'utf8');
const mathRoutes = ['learn/math', 'learn/math/card', 'learn/math/lesson-map', 'learn/math/credits', 'learn/math/oral-meds', 'learn/math/critical-care-drips', 'learn/math/pretest'];
const hasDist = existsSync(join(dist, 'learn/math.html'));

describe.runIf(closed && hasDist)('a drafts-closed build of the med math pages', () => {
  it('has no sample progress, scorecard or planning text anywhere in the math pages', () => {
    const banned = [/sample progress/i, /lessons done/i, /day streak/i, /5 day streak/i, /planning board/i, /sample numbers/i, /problems done/i, /you(?:'|&#39;)re here/i, /percent of the course done/i, /\(you are here\)/i, /\(done\)/i, />in progress</i, /mc-ring/];
    for (const route of mathRoutes) {
      const html = read(route);
      for (const pattern of banned) expect(html, `${route} ${pattern}`).not.toMatch(pattern);
      expect(html, route).not.toMatch(/class="[^"]*mc-chip-good/);
      expect(html, route).not.toMatch(/class="[^"]*mc-seg-on/);
    }
  });

  it('has none of the course page progress UI: no units list, skill squares, legend or up-next island', () => {
    const html = read('learn/math');
    for (const pattern of [/mc-unit/, /mc-skill-sq/, /mc-sq\b/, /mc-jump/, /data-testid="math-units"/, /data-testid="math-legend"/, /Skill levels/, /Course mastery/i, /MathCourse(?:Units|UpNext)/, /\/practice\//])
      expect(html, `learn/math ${pattern}`).not.toMatch(pattern);
    expect(html).toContain('data-testid="math-continue-soon"');
    expect(html).toContain('Practice is coming soon in this course preview.');
  });

  it('renders no Next for you island and no sample item ids on the math pages', () => {
    for (const route of [...mathRoutes, 'learn/math/worksheet', 'learn/math/oral-meds/practice/step-builder']) {
      const html = read(route);
      expect(html, `${route} island`).not.toMatch(/MathNextForYou/);
      expect(html, `${route} Next for you`).not.toMatch(/next for you/i);
      expect(html, `${route} sample ids`).not.toMatch(/sample-[a-z]+-\d/);
      expect(html, `${route} sample label`).not.toMatch(/sample, held for nurse review/i);
    }
  });

  it('holds the card, lesson map and credits behind a coming-soon line', () => {
    expect(read('learn/math/card')).toContain('data-testid="card-coming-soon"');
    expect(read('learn/math/lesson-map')).toContain('data-testid="lesson-map-coming-soon"');
    expect(read('learn/math/credits')).toContain('data-testid="credits-coming-soon"');
    expect(read('learn/math/lesson-map')).not.toContain('data-testid="lesson-map"');
  });

  it('links nowhere into held math pages', () => {
    for (const route of mathRoutes) {
      const html = read(route);
      expect(html, route).not.toMatch(/href="\/learn\/math\/(?:lesson-map|credits|card)"/);
      expect(html, route).not.toMatch(/href="\/learn\/math\/[a-z-]+\/practice\//);
      expect(html, route).not.toContain('href="/learn/math/worksheet"');
    }
  });

  it('shows the course home with a disabled continue button that says coming soon', () => {
    const html = read('learn/math');
    expect(html).toContain('data-testid="math-continue-soon"');
    expect(html).toContain('Practice is coming soon in this course preview.');
    expect(html).toMatch(/<button[^>]*aria-disabled="true"[^>]*>Continue/);
    expect(html).toContain('Coming soon');
    expect(html).not.toMatch(/<a[^>]*class="mc-solid"[^>]*>Continue/);
    expect((html.match(/class="mc-modcard"/g) ?? []).length).toBe(10);
  });

  it('says in one line that the course is a preview', () => {
    expect(read('learn/math')).toContain('Practice is coming soon in this course preview.');
    expect(read('courses')).toContain('preview · lessons coming soon');
    expect(read('courses')).toContain('href="/learn/math"');
  });

  it('turns every practice tile into a disabled item with visible coming-soon text', () => {
    const html = read('learn/math/oral-meds');
    const tiles = html.match(/<li><button[^>]*class="mc-tile"[\s\S]*?<\/button><\/li>/g) ?? [];
    expect(tiles.length).toBeGreaterThanOrEqual(5);
    for (const tile of tiles) {
      expect(tile).toContain('aria-disabled="true"');
      expect(tile).toContain('Coming soon');
    }
    expect(html).not.toMatch(/<a[^>]*class="mc-tile"/);
  });

  it('names the activity and module on a practice stub and links back to the module', () => {
    const html = read('learn/math/oral-meds/practice/step-builder');
    expect(html).toContain('Step builder for Oral Meds is coming soon.');
    expect(html).toContain('href="/learn/math/oral-meds"');
    expect(html).not.toMatch(/ScratchBoard/);
  });

  it('has no pre-test card on the course home and no link to the pre-test page anywhere in the math pages', () => {
    const html = read('learn/math');
    for (const pattern of [/data-testid="pretest-card"/, /pretest-start/, /Start pre-test/, /MathPretestCard/, /\bpt-card\b/, /can-skip/, /Can skip/])
      expect(html, `learn/math ${pattern}`).not.toMatch(pattern);
    for (const route of mathRoutes) expect(read(route), `${route} pretest link`).not.toMatch(/href="\/learn\/math\/pretest/);
  });

  it('holds the pre-test page behind a coming-soon line with no questions, results or sample items', () => {
    const html = read('learn/math/pretest');
    expect(html).toContain('data-testid="pretest-soon"');
    expect(html).toContain('The pre-test is coming soon.');
    expect(html).toContain('href="/learn/math"');
    for (const pattern of [/MathPretest/, /ScratchBoard/, /data-testid="pretest-(?:count|skip|results|first-gap)"/, /Skip — I don/, /Question \d+ of/, /Start with my first gap/, /You know this/, /Gap — start here/, /mb-root/, /sample-[a-z]+-\d/, /sample, held for nurse review/i])
      expect(html, `learn/math/pretest ${pattern}`).not.toMatch(pattern);
  });

  it('builds no case study page at all: no address, no sample text, no made-up drug names', () => {
    const cases = JSON.parse(readFileSync(fileURLToPath(new URL('../../content/samples/math-cases.json', import.meta.url)), 'utf8')) as { cases: Array<{ id: string; module: string; title: string }> };
    expect(cases.cases.length).toBeGreaterThan(0);
    for (const study of cases.cases) {
      for (const file of [`learn/math/${study.module}/case/${study.id}.html`, `learn/math/${study.module}/case/${study.id}/index.html`, `learn/math/${study.module}/case`])
        expect(existsSync(join(dist, file)), `${file} must not be built`).toBe(false);
    }
  });

  it('has no link to a case study on any module page', () => {
    for (const route of ['learn/math/oral-meds', 'learn/math/injections-syringes', 'learn/math/critical-care-drips'])
      expect(read(route), `${route} case link`).not.toMatch(/\/case\//);
    for (const route of mathRoutes) expect(read(route), `${route} case link`).not.toMatch(/href="[^"]*\/case\//);
  });
});
