import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast';

const css = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
// Only this page's own block: the file holds other features' Evening copies too.
const block = css.slice(css.indexOf('/* ---------- /support: "four ways to help"'));
const [daytimeCss, afterDaytime] = block.split('@media (prefers-color-scheme: dark)');
const [eveningDeviceCss, eveningPickedCss] = afterDaytime!.split(':root[data-theme="dark"]');

function tokens(chunk: string): Record<string, string> {
  return Object.fromEntries([...chunk.matchAll(/--((?:support-label|glove|support-accent)[a-z-]*):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1]!, m[2]!]));
}

const day = tokens(daytimeCss!);
const eveningDevice = tokens(eveningDeviceCss!);
const eveningPicked = tokens(eveningPickedCss!);

const labels = ['support-label-green', 'support-label-blue', 'support-label-periwinkle', 'support-label-pink', 'support-accent'];

describe('support page tokens', () => {
  it('has Daytime values for the four glove tints, four labels and the accent', () => {
    for (const name of ['glove-green-tint', 'glove-blue-tint', 'glove-periwinkle-tint', 'glove-pink-tint', ...labels]) {
      expect(day[name], name).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('keeps both Evening copies identical and complete', () => {
    expect(eveningDevice).toEqual(eveningPicked);
    for (const name of ['glove-green-tint', 'glove-blue-tint', 'glove-periwinkle-tint', 'glove-pink-tint', ...labels]) {
      expect(eveningDevice[name], name).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  // Linen is the darkest ground a Daytime card can sit on (ivory at 82% over Linen is lighter); Walnut is the lightest in Evening.
  it.each(labels)('%s reads at 4.5:1 or better in Daytime (on Linen) and in Evening (on Walnut)', (name) => {
    expect(contrastRatio(day[name]!, '#eadccf')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(eveningDevice[name]!, '#3a2d24')).toBeGreaterThanOrEqual(4.5);
  });
});
