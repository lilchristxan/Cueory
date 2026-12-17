import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Advisor finding (#903, lane 4): the /start coming-soon page's two standalone links are 44 px tap targets. That branch
// only renders when onboarding is closed (the live build), so the browser tests cannot reach it; check the source.
describe('coming-soon panel links (/start and held-back lessons)', () => {
  const source = readFileSync(new URL('../../src/components/ComingSoonPanel.astro', import.meta.url), 'utf8');

  for (const [href, label] of [['/learn', 'Back to learn'], ['/play', 'Play the daily games']] as const) {
    it(`"${label}" is at least the tap-target height`, () => {
      const anchor = source.match(new RegExp(`<a [^>]*href="${href}"[^>]*>${label}</a>`));
      expect(anchor, label).not.toBeNull();
      // The shared panel gives both links one base class: a real pill at least 44 px tall (48 px in the approved rendering).
      expect(anchor![0]).toMatch(/class=\{(filled|outlined)\}/);
      expect(source).toMatch(/const base =\s*'[^']*inline-flex[^']*min-h-12|const base =\s*'[^']*min-h-12[^']*inline-flex/);
    });
  }
});
