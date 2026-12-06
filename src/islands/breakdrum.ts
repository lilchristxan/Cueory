/** Pure math for the break-idea drum. Randomness is passed in so it can be tested. */

export type RandomValues = (array: Uint32Array) => Uint32Array;

/** Uniform pick in [0, count) from crypto-style random values, without modulo bias. */
export function pickIndex(count: number, random: RandomValues = array => crypto.getRandomValues(array as Uint32Array<ArrayBuffer>)): number {
  if (!Number.isInteger(count) || count < 1) return -1;
  // Rejection sampling by bucket: each index owns an equal-sized range of 32-bit values.
  const bucket = Math.floor(0x100000000 / count);
  const limit = bucket * count;
  for (let tries = 0; tries < 32; tries++) {
    const value = random(new Uint32Array(1))[0]!;
    if (value < limit) return Math.floor(value / bucket);
  }
  return 0;
}

/** Degrees between neighbouring panels. */
export const panelStep = (count: number): number => 360 / Math.max(1, count);

/** Drum radius in panel heights, so the panels' edges meet: 0.5 / tan(pi / count). */
export function radiusInPanels(count: number): number {
  return count < 3 ? 1 : 0.5 / Math.tan(Math.PI / count);
}

/**
 * The angle that brings panel `index` to the front, always turning forward by at least `extraTurns`
 * full turns from `current`.
 */
export function landingAngle(current: number, index: number, count: number, extraTurns: number): number {
  const target = index * panelStep(count);
  const forward = (((target - current) % 360) + 360) % 360;
  return current + Math.max(0, Math.floor(extraTurns)) * 360 + forward;
}

/** The panel index facing the pointer at a given angle. */
export function indexAtAngle(angle: number, count: number): number {
  const step = panelStep(count);
  return ((Math.round(angle / step) % count) + count) % count;
}
