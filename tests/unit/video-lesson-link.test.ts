import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lessonHref } from '../../src/videos/lessonlink';

const lessons = [
  { id: 'study-skills-01', href: '/learn/study-skills' },
  { id: 'm05-l02', href: '/learn/m05-l02' },
];

describe('lessonHref', () => {
  it('resolves a legacy lesson id to its canonical address', () => {
    expect(lessonHref('study-skills-01', lessons)).toBe('/learn/study-skills');
  });
  it('resolves an uppercase draft 4 id to the lowercase route', () => {
    expect(lessonHref('M05-L02', lessons)).toBe('/learn/m05-l02');
  });
  it('returns undefined for an unknown id', () => {
    expect(lessonHref('M99-L99', lessons)).toBeUndefined();
    expect(lessonHref('nope', lessons)).toBeUndefined();
  });
});

describe('video library page', () => {
  const page = readFileSync(new URL('../../src/pages/videos.astro', import.meta.url), 'utf8');
  it('uses the copper ink token for the selected filter chip', () => {
    expect(page).toMatch(/aria-pressed:text-\(--cueory-copper-ink\)/);
  });
  it('builds lesson links through the catalog, not by interpolation', () => {
    expect(page).not.toMatch(/`\/learn\/\$\{video\.lesson\}`/);
    expect(page).toMatch(/lessonHref\(/);
  });
});
