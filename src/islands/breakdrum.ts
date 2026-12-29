/** Pure math for the break-idea drum. Randomness is passed in so it can be tested. */

/** A random panel in [0, count). Not security-sensitive, so plain Math.random is enough. */
export function pickIndex(count: number, random: () => number = Math.random): number {
  if (!Number.isInteger(count) || count < 1) return -1;
  return Math.min(count - 1, Math.floor(random() * count));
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

/** Sets CSS custom properties on an element (kept here so the break drum never imports the shared game board). */
export const setVars = (el: Element | null, vars: Record<string, string | number>) => {
  if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) return;
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, String(v));
};
