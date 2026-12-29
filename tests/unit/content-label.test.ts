import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { site } from '../../src/config/site';

const routes = [
  '../../src/pages/learn/[lesson]/index.astro',
  '../../src/pages/learn/[lesson]/cards.astro',
  '../../src/pages/learn/[lesson]/fill-in.astro',
  '../../src/pages/learn/study-skills/label-it.astro',
  '../../src/pages/learn/[lesson]/learn-mode.astro',
  '../../src/pages/learn/[lesson]/matching.astro',
  '../../src/pages/learn/[lesson]/organizer.astro',
  '../../src/pages/learn/study-skills/questions.astro',
];

describe('content disclosure label (Task 520)', () => {
  it('warns truthfully about uncited samples and placeholders', () => {
    expect(site.contentNotice).toBe(
      'Some lessons are samples or placeholders. Content may not have citations or licensed-nurse review.',
    );
    const lesson = JSON.parse(readFileSync(new URL('../../content/lessons/study-skills-01.json', import.meta.url), 'utf8'));
    const deck = JSON.parse(readFileSync(new URL('../../content/cards/study-skills-01.json', import.meta.url), 'utf8'));
    if (lesson.status === 'placeholder' || lesson.status === 'sample' || deck.status === 'placeholder' || deck.status === 'sample') {
      expect(site.contentNotice).not.toMatch(/researched against cited sources|with citations/i);
    }
  });

  // Christian, 2026-11-28: disclaimers and credits are not printed on individual study or question pages; they live on
  // /disclaimer (the footer keeps its link). The lesson's reading page keeps its content label.
  it('renders ContentLabel on the lesson page only, not on any study-mode or question page', () => {
    for (const relPath of routes) {
      const content = readFileSync(new URL(relPath, import.meta.url), 'utf8');
      if (relPath.endsWith('[lesson]/index.astro')) {
        expect(content).toContain('<ContentLabel');
      } else {
        expect(content).not.toContain('ContentLabel');
      }
    }
  });
});
