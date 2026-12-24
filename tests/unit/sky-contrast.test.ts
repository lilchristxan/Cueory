import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readColorTokens } from './contrast';
import {
  anySky, composite, contrastRatio, referenceSkyBounds, relativeLuminance,
  rgbFromHex, veilBounds, worstContrast, type Rgb,
} from '../../src/scripts/sky/luminance';

const css = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8');
const [dayCss, rest] = css.split('@media (prefers-color-scheme: dark)');
const [eveCss] = rest!.split(':root[data-theme="dark"]');
const dayColors = readColorTokens(dayCss!);
const eveColors = { ...dayColors, ...readColorTokens(eveCss!) };
function palette(chunk: string, colors: Record<string, string>, evening: boolean) {
  const color = (name: string) => rgbFromHex(colors[name]!);
  const rgb = (name: string): Rgb => {
    const m = new RegExp('--' + name + ':\\s*(\\d+) (\\d+) (\\d+)').exec(chunk);
    if (!m) throw new Error('Missing RGB token ' + name);
    return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
  };
  const num = (name: string) => {
    const m = new RegExp('--' + name + ':\\s*([\\d.]+)').exec(chunk);
    if (!m) throw new Error('Missing alpha token ' + name);
    return Number(m[1]);
  };
  return {
    name: evening ? 'light ink' : 'dark ink',
    ink: color('ink'), soft: color('ink-soft'), page: color('page'),
    onButton: color('on-button'), button: color('button'), buttonHover: color('button-hover'),
    accent: evening ? composite(color('copper-glow'), 0.75, color('copper'))
      : composite(color('ink'), 0.75, color('copper-deep')),
    veil: rgb('veil-rgb'), alpha: num('veil-alpha'),
    glass: rgb('glass-rgb'), glassAlpha: num('glass-alpha'),
    glassHover: rgb('glass-hover-rgb'), glassHoverAlpha: num('glass-hover-alpha'),
  };
}
const day = palette(dayCss!, dayColors, false);
const eve = palette(eveCss!, eveColors, true);
const palettes = [day, eve];
const AA = 4.5;
// Proposal only: W14/W16/W21 own the actual home text backplates/widget.
// Do not interpret passing proposal tests as verification of their CSS.
const PROPOSED_HOME_VEIL = 0.90;

// Exact reference fixture, issue #1545: Tempe, Dec 14. This does not replace
// W1/W2/W11's production models. Interpolate all seven reference weather modes.
type Key = readonly [number, number, number?, number?, number?, number?];
const presets: Record<string, readonly Key[]> = {
  auto: [[0,.9,.5,.8],[1.5,.8,.3,.3],[3,.2],[5,.15],[7,.32],[9,.28],[11,.42],[13,.6],
    [14.2,.85,.6],[14.8,1,1,1],[15.2,1,1,1,0,1],[15.6,1,1,1],[16.3,.9,.8,.6],
    [17,.55,.2],[18,.42],[20,.2],[21.5,.75,.1],[23,.9,.4,.3],[24,.9,.5,.8]],
  clear: [[0,0,0,0],[24,0,0,0]],
  cloudy: [[0,.6,.1,0],[24,.6,.1,0]],
  storm: [[0,1,1,1],[24,1,1,1]],
  rain: [[0,1,.5,.85],[24,1,.5,.85]],
  snow: [[0,1,.3,0,1],[24,1,.3,0,1]],
  hail: [[0,1,1,.5,0,1],[24,1,1,.5,0,1]],
};
function weatherAt(keys: readonly Key[], hour: number) {
  const i = keys.findIndex((k, index) => index > 0 && hour <= k[0]);
  const a = keys[i - 1]!, b = keys[i]!;
  const f = (hour - a[0]) / (b[0] - a[0]), s = f * f * (3 - 2 * f);
  const v = (j: 1 | 2 | 3 | 4 | 5) => (a[j] ?? 0) + ((b[j] ?? 0) - (a[j] ?? 0)) * s;
  return { cloud: v(1), storm: v(2), rain: v(3), snow: v(4), hail: v(5) };
}
function altitude(hour: number, transit: number, declination: number) {
  const D = Math.PI / 180, lat = 33.4255 * D, dec = declination * D, ha = (hour - transit) * 15 * D;
  let a = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha)) / D;
  if (a > -2) a += 1.02 / Math.tan((a + 10.3 / (a + 5.11)) * D) / 60;
  return a;
}
const cases = Object.entries(presets).flatMap(([weather, keys]) =>
  Array.from({ length: 24 }, (_, hour) => ({
    weather, hour, bounds: referenceSkyBounds(altitude(hour, 12.37, -23.2),
      altitude(hour, 16.11, -15), weatherAt(keys, hour)),
  })),
);

describe('sky WCAG math (W19, #1545)', () => {
  it('linearizes sRGB, composites before linearization and measures intermediate worst colors', () => {
    expect(relativeLuminance([0.5, 0.5, 0.5])).toBeCloseTo(0.214041, 6);
    expect(contrastRatio([0,0,0], [1,1,1])).toBe(21);
    expect(composite([1,1,1], 0.5, [0,0,0])).toEqual([0.5,0.5,0.5]);
    const worst = worstContrast([0.3,0.3,0.3], anySky);
    expect(worst.ratio).toBe(1);
    expect(relativeLuminance(worst.background)).toBeCloseTo(relativeLuminance([0.3,0.3,0.3]), 10);
  });

  it('covers 24 hours by seven weather modes, including the full-day hail keyframes', () => {
    expect(cases).toHaveLength(168);
    expect(weatherAt(presets.auto!, 15.2).hail).toBe(1);
    for (const { bounds } of cases) {
      expect(bounds.min.every((v, i) => v >= 0 && v <= bounds.max[i]!)).toBe(true);
      expect(bounds.max.every(v => v <= 1)).toBe(true);
    }
  });

  // Both inks are tested at every hour, regardless of SA<4 or ST>.6.
  // This catches pins, changes in real weather, and the widget's two inks.
  it.each(cases)('$weather at hour $hour: buttons, primary/secondary/accent text and widget proposal meet AA', ({ bounds }) => {
    for (const p of palettes) {
      for (const ink of [p.ink, p.soft, p.accent]) {
        const safe = worstContrast(ink, veilBounds(bounds, p.veil, PROPOSED_HOME_VEIL));
        expect(safe.ratio, p.name + ' proposed home/widget background ' + safe.background.join(',')).toBeGreaterThanOrEqual(AA);
      }
      expect(worstContrast(p.onButton, veilBounds(bounds, p.glass, p.glassAlpha)).ratio).toBeGreaterThanOrEqual(AA);
      expect(worstContrast(p.onButton, veilBounds(bounds, p.glassHover, p.glassHoverAlpha)).ratio).toBeGreaterThanOrEqual(AA);
      expect(contrastRatio(p.onButton, p.button)).toBeGreaterThanOrEqual(AA);
      expect(contrastRatio(p.onButton, p.buttonHover)).toBeGreaterThanOrEqual(AA);
      // The existing Ko-fi pill is opaque page color. Widget may instead use the proposed veil.
      expect(contrastRatio(p.ink, p.page)).toBeGreaterThanOrEqual(AA);
      expect(contrastRatio(p.soft, p.page)).toBeGreaterThanOrEqual(AA);
    }
  });

  it('reports the existing frosted secondary-text guarantee gap over the full sRGB gamut', () => {
    // These are conservative lower bounds, NOT claims that a specific pixel
    // is exactly black or white. The original veil is not sufficient to prove
    // AA for secondary text (including widget labels). Do not hide this gap.
    expect(worstContrast(day.soft, veilBounds(anySky, day.veil, day.alpha)).ratio).toBeCloseTo(3.54, 2);
    expect(worstContrast(eve.soft, veilBounds(anySky, eve.veil, eve.alpha)).ratio).toBeCloseTo(3.43, 2);
    for (const p of palettes) {
      expect(worstContrast(p.soft, veilBounds(anySky, p.veil, p.alpha)).ratio).toBeLessThan(AA);
      // Bare text cannot be certified just by switching the palette.
      expect(worstContrast(p.ink, anySky).ratio).toBe(1);
    }
  });

  it('proves the proposed backplate over all colors, including fallback, live weather and the hero photo', () => {
    for (const p of palettes) {
      for (const ink of [p.ink, p.soft, p.accent]) {
        expect(worstContrast(ink, veilBounds(anySky, p.veil, PROPOSED_HOME_VEIL)).ratio).toBeGreaterThanOrEqual(AA);
      }
      expect(worstContrast(p.onButton, veilBounds(anySky, p.glass, p.glassAlpha)).ratio).toBeGreaterThanOrEqual(AA);
      expect(worstContrast(p.onButton, veilBounds(anySky, p.glassHover, p.glassHoverAlpha)).ratio).toBeGreaterThanOrEqual(AA);
    }
  });

  it('backs the "still building" strip on sky pages with the proven 90% veil, in every sky state', () => {
    const css = readFileSync(new URL('../../src/styles/skyink.css', import.meta.url), 'utf8');
    const rule = css.match(/\.building-strip \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('background-color: var(--sky-ink-backplate)');
    expect(rule).toContain('background-image: none');
    expect(css).toContain('--sky-ink-veil-alpha: 0.90');
    for (const p of palettes) {
      // The strip text is the matched ink and ink-soft links; the worst sky colour behind it is any sky.
      for (const ink of [p.ink, p.soft]) {
        expect(worstContrast(ink, veilBounds(anySky, p.veil, PROPOSED_HOME_VEIL)).ratio).toBeGreaterThanOrEqual(AA);
      }
    }
  });

  it('flags a real reference lightning-core failure for unbacked light ink', () => {
    // At FL=1, directly on the bolt with uv.y<=.78, the reference adds
    // .75/.8/1 * .25 (minimum flash) plus .9/.93/1 * 1.35 (core + halo).
    // All earlier contributions are nonnegative; tone mapping is monotone.
    const bolt: Rgb = [0.75 * .25 + .9 * 1.35, .8 * .25 + .93 * 1.35, .25 + 1.35];
    const mapped = (x: number) => 1 - Math.exp(-1.25 * x) - 1 / 255;
    const minimum: Rgb = [mapped(bolt[0]), mapped(bolt[1]), mapped(bolt[2])];
    const brightest = worstContrast(eve.ink, { min: minimum, max: anySky.max });
    expect(brightest.ratio).toBeLessThan(AA);
    // Even at the lower bound, the light foreground has inadequate contrast.
    expect(contrastRatio(eve.ink, minimum)).toBeLessThan(AA);
  });
});
