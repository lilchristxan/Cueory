/**
 * W19 / #1545: WCAG contrast bounds for the approved living-sky reference.
 * RGB channels are encoded sRGB in [0, 1], as in the reference's final
 * gl_FragColor. Blend in encoded sRGB first, then linearize for luminance.
 * These are conservative componentwise bounds, not sampled pixels: they
 * deliberately overestimate independent noise, positions, stars and flashes.
 */
export type Rgb = readonly [number, number, number];
export type RgbBounds = { min: Rgb; max: Rgb };

export const anySky: RgbBounds = { min: [0, 0, 0], max: [1, 1, 1] };

const map = (a: Rgb, f: (x: number) => number): Rgb => [f(a[0]), f(a[1]), f(a[2])];
const zip = (a: Rgb, b: Rgb, f: (x: number, y: number) => number): Rgb =>
  [f(a[0], b[0]), f(a[1], b[1]), f(a[2], b[2])];
const add = (a: Rgb, b: Rgb): Rgb => zip(a, b, (x, y) => x + y);
const scale = (a: Rgb, f: number): Rgb => map(a, x => x * f);
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (lo: number, hi: number, x: number) => {
  const t = clamp((x - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};
const gaussian = (x: number) => Math.exp(-x * x);

export function rgbFromHex(hex: string): Rgb {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Expected six-digit hex RGB');
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Rgb;
}

export function composite(top: Rgb, alpha: number, bottom: Rgb): Rgb {
  return zip(top, bottom, (t, b) => t * alpha + b * (1 - alpha));
}

export function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = map(rgb, x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a), lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Worst ratio in the entire RGB box (including intermediate luminances). */
export function worstContrast(ink: Rgb, bounds: RgbBounds): { ratio: number; background: Rgb } {
  const target = relativeLuminance(ink);
  const low = relativeLuminance(bounds.min), high = relativeLuminance(bounds.max);
  if (target <= low) return { ratio: contrastRatio(ink, bounds.min), background: bounds.min };
  if (target >= high) return { ratio: contrastRatio(ink, bounds.max), background: bounds.max };
  // Every channel is monotone on this diagonal, so it contains a color
  // with exactly the ink's luminance. It is a bound, not a pixel claim.
  let lo = 0, hi = 1;
  for (let i = 0; i < 48; i++) {
    const t = (lo + hi) / 2;
    if (relativeLuminance(composite(bounds.max, t, bounds.min)) < target) lo = t;
    else hi = t;
  }
  return { ratio: 1, background: composite(bounds.max, (lo + hi) / 2, bounds.min) };
}

export function veilBounds(bounds: RgbBounds, fill: Rgb, alpha: number): RgbBounds {
  return { min: composite(fill, alpha, bounds.min), max: composite(fill, alpha, bounds.max) };
}

const box = (a: Rgb, b: Rgb): RgbBounds => ({ min: zip(a, b, Math.min), max: zip(a, b, Math.max) });
const point = (rgb: Rgb): RgbBounds => ({ min: rgb, max: rgb });
const zero: Rgb = [0, 0, 0];
const white: Rgb = [1, 1, 1];
const plus = (b: RgbBounds, upper: Rgb): RgbBounds => ({ min: b.min, max: add(b.max, upper) });
const times = (b: RgbBounds, f: number): RgbBounds => ({ min: scale(b.min, f), max: scale(b.max, f) });
// A shader mix with any opacity in [0, alpha], including zero.
const mixUpTo = (b: RgbBounds, layer: RgbBounds, alpha: number): RgbBounds => ({
  min: zip(b.min, composite(layer.min, alpha, b.min), Math.min),
  max: zip(b.max, composite(layer.max, alpha, b.max), Math.max),
});

/**
 * Bound the approved shader at a sun/moon altitude and weather keyframe.
 * The weather shape is structural so this proof has no dependency on the
 * renderer or W10's types file. All five fractions use the issue's [0,1]
 * contract. Bounds cover all screen positions, aspect ratios and animation
 * phases. No sampling grid can guarantee that it catches a narrow bolt.
 */
export function referenceSkyBounds(
  a: number, moonAltitude: number,
  weather: { cloud: number; storm: number; rain: number; snow: number; hail: number },
): RgbBounds {
  const { cloud: CL, storm: ST, rain: RN, snow: SN, hail: HL } = weather;
  const d = smooth(-3, 12, a), civ = smooth(-18, -3, a), nt = 1 - smooth(-18, -7, a);
  const glow = gaussian((a + 1.5) / 6.5);
  const zen = composite([0.12, 0.34, 0.78], d, composite([0.045, 0.085, 0.24], civ, [0.004, 0.006, 0.016]));
  const hor = composite([0.60, 0.77, 0.95], d, composite([0.16, 0.20, 0.36], civ, [0.012, 0.016, 0.032]));
  let col = box(zen, hor);
  col = plus(col, add(scale([1, 0.72, 0.36], glow * 0.95), scale([1, 0.55, 0.3], glow * 0.22)));
  const anti = gaussian((a + 3) / 3);
  col = mixUpTo(col, point([0.62, 0.42, 0.5]), anti * 0.45);
  col = mixUpTo(col, point([0.14, 0.17, 0.3]), anti * 0.5);

  // Three star layers: b <= 1.73, 1.23, 0.73; sci <= 1 + .65*1.35.
  // At SA >= -5 all star visibility factors are zero.
  if (a < -5) col = plus(col, scale(white, (1.73 + 1.23 + 0.73) * 2.4 * (1 + 0.65 * 1.35)));
  const sc = composite([1, 0.96, 0.88], smooth(-1, 22, a), [1, 0.42, 0.14]);
  const sv = smooth(-1.5, -0.2, a) * (1 - ST * 0.9);
  col = plus(col, scale(sc, (6 + 1.1 + 0.5) * sv));
  const mv = smooth(-1, 1, moonAltitude);
  col = mixUpTo(col, point([0.97, 0.95, 0.88]), mv * (1 - 0.45 * d));
  col = plus(col, scale(add(scale([0.5, 0.6, 0.8], 0.035), scale([0.7, 0.78, 1], 0.09)), mv * nt));

  if (CL >= 0.01 || ST > 0 || SN > 0) {
    // Cloud cover c <= 1. Cloud lighting is at most lt plus the silver
    // lining; thick/storm mixing only needs a componentwise upper union.
    const tint = add(zip(sc, [1, 0.8, 0.7], (x, y) => x * y), [0.12, 0.12, 0.12]);
    const lt = add(scale(composite(tint, glow * 0.85, white), d * 0.95 + glow * 0.6 + 0.045),
      scale([0.03, 0.04, 0.065], nt));
    const stormColor = scale([0.28, 0.30, 0.34], d * 0.9 + glow * 0.4 + 0.07);
    const ccMax = add(zip(lt, stormColor, Math.max), scale(sc, 1.2 * sv));
    col = mixUpTo(col, { min: zero, max: ccMax }, 0.97);
  }
  col = times(col, 1 - 0.45 * ST * 0.8);

  for (const alpha of [0.28, 0.40]) col = mixUpTo(col, point(scale([0.78, 0.82, 0.9], d * 0.8 + 0.32)), RN * alpha);
  col = mixUpTo(col, point(scale([0.5, 0.53, 0.58], d + 0.1)), RN * 0.22);
  for (const alpha of [0.95, 0.75, 0.55]) col = mixUpTo(col, point(scale([0.95, 0.97, 1], d * 0.8 + 0.28)), SN * alpha);
  col = mixUpTo(col, point(scale([0.74, 0.77, 0.82], d + 0.13)), SN * 0.28);
  col = mixUpTo(col, point(scale([0.94, 0.96, 1], d * 0.75 + 0.32)), HL);

  // A strike can persist as weather changes; include FL in [0,1] even
  // for a nominally clear keyframe. Bolt core plus halo <= 1 + .35.
  col = plus(col, add(scale([0.75, 0.8, 1], 1.15), scale([0.9, 0.93, 1], 1.35)));
  // Reference tone mapping, +/- .5/255 dither and an extra .5/255
  // for framebuffer rounding. Clamping is monotone.
  return {
    min: map(col.min, x => clamp(1 - Math.exp(-x * 1.25) - 1 / 255)),
    max: map(col.max, x => clamp(1 - Math.exp(-x * 1.25) + 1 / 255)),
  };
}
