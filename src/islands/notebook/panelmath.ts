/**
 * The notes side panel's width maths, plain functions so they are unit tested. The panel sits on the right edge and its
 * width is a share of the window: between about a quarter and three quarters of it (Christian, 2026-12-06).
 */
export const MIN_SHARE = 0.25;
export const MAX_SHARE = 0.75;
export const DEFAULT_SHARE = 0.4;
/** A quarter of a 768 px tablet is too narrow to write in, so the panel never goes below this many pixels. */
export const FLOOR = 280;
/** One arrow key press moves the panel by this share of the window. */
export const KEY_STEP = 0.02;

export interface Limits {
  min: number;
  max: number;
}

export function limits(viewport: number): Limits {
  const max = Math.round(viewport * MAX_SHARE);
  const min = Math.min(max, Math.max(FLOOR, Math.round(viewport * MIN_SHARE)));
  return { min, max };
}

export function clampWidth(width: number, viewport: number): number {
  const { min, max } = limits(viewport);
  if (!Number.isFinite(width)) return min;
  return Math.min(max, Math.max(min, Math.round(width)));
}

export function defaultWidth(viewport: number): number {
  return clampWidth(viewport * DEFAULT_SHARE, viewport);
}

/** Dragging: the panel's left edge follows the pointer, so its width is the distance to the right edge of the window. */
export function widthFromPointer(clientX: number, viewport: number): number {
  return clampWidth(viewport - clientX, viewport);
}

/** The window share as a whole percentage, for aria-valuenow. */
export function percent(width: number, viewport: number): number {
  return viewport > 0 ? Math.round((width / viewport) * 100) : 0;
}

/** Keys on the focused handle. Left widens (the panel is on the right), Right narrows, Home and End jump to the ends. */
export function widthFromKey(key: string, width: number, viewport: number): number | null {
  const step = Math.round(viewport * KEY_STEP);
  const { min, max } = limits(viewport);
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      return clampWidth(width + step, viewport);
    case 'ArrowRight':
    case 'ArrowDown':
      return clampWidth(width - step, viewport);
    case 'Home':
      return min;
    case 'End':
      return max;
    default:
      return null;
  }
}
