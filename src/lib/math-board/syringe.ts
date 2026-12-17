/**
 * "Measure it": the draggable 1 mL syringe. The plunger sits at v hundredths of a mL (0 to 100). Pure logic and geometry,
 * ported from the approved prototype (SYRJS); the picture is drawn by src/islands/ScratchBoardSyringe.tsx from these numbers.
 */

/** Left edge of the barrel's scale and its length, in the drawing's own units. */
export const SYRINGE_X0 = 64;
export const SYRINGE_LEN = 330;
export const SYRINGE_MAX = 100;

export type SyringeResult = 'idle' | 'right' | 'more' | 'less';

export function clampV(n: number): number {
  return Math.max(0, Math.min(SYRINGE_MAX, Math.round(n)));
}

/** Plunger position in the drawing's units for a reading of v hundredths. */
export function plungerX(v: number): number {
  return SYRINGE_X0 + (v / SYRINGE_MAX) * SYRINGE_LEN;
}

export interface Tick { x: number; len: number; v: number }
export interface TickLabel { x: number; text: string }

/** 101 marks, one per hundredth: short every 0.01, medium at 0.05, long at 0.1. */
export function syringeTicks(): Tick[] {
  return Array.from({ length: SYRINGE_MAX + 1 }, (_, i) => ({ v: i, x: plungerX(i), len: i % 10 === 0 ? 26 : i % 5 === 0 ? 18 : 10 }));
}

/** The numbers under the long marks: 0.1 ... 0.9 and 1.0. */
export function syringeLabels(): TickLabel[] {
  return Array.from({ length: 10 }, (_, k) => ({ x: plungerX((k + 1) * 10), text: k === 9 ? '1.0' : `0.${k + 1}` }));
}

export function readingText(v: number): string {
  return (v / 100).toFixed(2);
}

/** Compares the plunger with the dose (both in hundredths of a mL). Nothing is judged until a check was asked for. */
export function checkSyringe(v: number, targetV: number, checked: boolean): SyringeResult {
  if (!checked) return 'idle';
  if (v === targetV) return 'right';
  return v > targetV ? 'more' : 'less';
}

/** Hint under a wrong reading. */
export function syringeHint(result: SyringeResult): string {
  if (result === 'more') return 'That is more than the dose. Check how many units are in each mL.';
  if (result === 'less') return 'That is less than the dose. Check how many units are in each mL.';
  return '';
}

/** Arrow keys nudge the plunger one hundredth; with Shift, one tenth. Returns the new reading, or null for other keys. */
export function nudgeFromKey(v: number, key: string, shift = false): number | null {
  const step = shift ? 10 : 1;
  if (key === 'ArrowLeft' || key === 'ArrowDown') return clampV(v - step);
  if (key === 'ArrowRight' || key === 'ArrowUp') return clampV(v + step);
  if (key === 'Home') return 0;
  if (key === 'End') return SYRINGE_MAX;
  return null;
}
