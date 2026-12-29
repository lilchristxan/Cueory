import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tokens = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
const hero = readFileSync(new URL('../../src/components/HomeHero.astro', import.meta.url), 'utf8');

function definitions(name: string): string[] {
  return Array.from(tokens.matchAll(new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'gm')), match => match[1].trim());
}

describe('living sky hero mask (w15, #1545)', () => {
  it('derives both masks from the responsive halo rather than the photo width', () => {
    expect(definitions('stage-halo-radius')).toEqual(['calc(var(--stage-halo-width) / 2)']);
    expect(definitions('stage-photo-mask-cy')).toEqual(['calc(var(--stage-halo-top) - var(--stage-photo-top))']);
    // Exactly one definition: no phone-specific rectangular mask can override it.
    expect(definitions('stage-photo-mask')).toEqual([
      'radial-gradient(circle var(--stage-halo-radius) at 50% var(--stage-photo-mask-cy), currentColor 100%, color-mix(in srgb, currentColor 55%, transparent) 107%, transparent 120%)',
    ]);
    expect(definitions('stage-photo-mask-x')).toEqual([]);
  });

  it('retains the platform with the Dec 14 ellipse and the specified alpha stops', () => {
    expect(definitions('stage-photo-mask-platform')).toEqual([
      'radial-gradient(ellipse calc(1.25 * var(--stage-halo-radius)) calc(.62 * var(--stage-halo-radius)) at 50% calc(var(--stage-photo-mask-cy) + .92 * var(--stage-halo-radius)), currentColor 50%, color-mix(in srgb, currentColor 50%, transparent) 72%, transparent 100%)',
    ]);
  });

  it('feathers only the platform at the opaque WebP source edge', () => {
    expect(definitions('stage-photo-mask-edge')).toEqual([
      'linear-gradient(currentColor calc(100% - .1 * var(--stage-halo-radius)), transparent 100%)',
    ]);
  });

  it('adds the untouched circle to the platform intersected with its source-edge feather', () => {
    expect(hero).toContain('mask-image: var(--stage-photo-mask), var(--stage-photo-mask-platform), var(--stage-photo-mask-edge);');
    // Bottom-up composition: circle + (ellipse intersect edge), never (circle + ellipse) intersect edge.
    expect(hero).toContain('-webkit-mask-composite: source-over, source-in; mask-composite: add, intersect;');
    expect(hero).not.toContain('mask-composite: intersect');
    expect(hero).not.toContain('var(--stage-photo-mask-x)');
  });
});
