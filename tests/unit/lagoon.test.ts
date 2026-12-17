import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LAGOON_PAUSE_LABEL, LAGOON_PLAY_LABEL, lagoonMayPlay, lagoonToggleLabel } from '../../src/scripts/lagoon';

const page = readFileSync(new URL('../../src/pages/about.astro', import.meta.url), 'utf8');

describe('about page lagoon background', () => {
  it('plays only when the visitor has not asked for less motion or less data', () => {
    expect(lagoonMayPlay({ reducedMotion: false, saveData: false })).toBe(true);
    expect(lagoonMayPlay({ reducedMotion: true, saveData: false })).toBe(false);
    expect(lagoonMayPlay({ reducedMotion: false, saveData: true })).toBe(false);
  });

  it('names the button for what it will do', () => {
    expect(lagoonToggleLabel(true)).toBe(LAGOON_PAUSE_LABEL);
    expect(lagoonToggleLabel(false)).toBe(LAGOON_PLAY_LABEL);
    expect(page).toContain(`aria-label="${LAGOON_PAUSE_LABEL}"`);
  });

  it('ships a still picture and never starts the film from the markup', () => {
    const video = page.match(/<video\b[\s\S]*?>/)?.[0] ?? '';
    expect(video).toContain('poster="/images/about/lagoon-poster.webp"');
    expect(video).toContain('data-src="/images/about/lagoon.mp4"');
    expect(video).toContain('preload="none"');
    expect(video).toContain('muted');
    expect(video).not.toMatch(/\sautoplay\b/);
    expect(video).not.toMatch(/\ssrc=/);
  });

  it('credits the photograph and its licence on the page', () => {
    expect(page).toContain('Mañagaha, a small islet off the coast of Saipan.');
    expect(page).toContain('Photo: Marcus Hsu');
    expect(page).toContain('https://commons.wikimedia.org/wiki/File:Managaha_SW_2014.JPG');
    expect(page).toContain('https://creativecommons.org/licenses/by-sa/4.0/');
  });

  it('keeps the film under the 25 MiB limit for one file on Cloudflare', () => {
    const film = statSync(new URL('../../public/images/about/lagoon.mp4', import.meta.url));
    expect(film.size).toBeLessThan(25 * 1024 * 1024);
  });
});
