/**
 * Drawing geometry and plunger arithmetic for the medication-kit syringes (src/islands/medkit/Syringe.tsx).
 * Every length is in millimetres of a real syringe, so the seven syringes share one scale and the SVG viewBox is in
 * millimetres too. Readings are handled as whole graduations so floating-point sums never drift off a mark.
 */
import { snap } from './specs';
import type { SyringeId, SyringeSpec } from './types';

export interface SyringeGeometry {
  /** Length of the printed scale, from the zero line to the capacity line. */
  scaleLen: number;
  /** Outside diameter of the barrel. */
  barrelD: number;
  /** Plastic wall thickness. */
  wall: number;
  /** Clear barrel past the capacity line, before the finger flange. */
  tail: number;
  /** Length of the needle that shows (luer: past the hub; insulin: past the barrel nose). */
  needleLen: number;
  /** Needle thickness. */
  needleD: number;
  /** Finger flange: height across the barrel and thickness. */
  flangeH: number;
  flangeW: number;
  /** Rubber stopper length. */
  stopperLen: number;
  /** Thumb rest: height and thickness. */
  thumbH: number;
  thumbW: number;
}

const GEOMETRY: Record<SyringeId, SyringeGeometry> = {
  'tb-1ml': { scaleLen: 58, barrelD: 6.6, wall: 0.8, tail: 7, needleLen: 16, needleD: 0.5, flangeH: 17, flangeW: 2.2, stopperLen: 4.2, thumbH: 10, thumbW: 2.2 },
  'std-3ml': { scaleLen: 46, barrelD: 10.2, wall: 1, tail: 6, needleLen: 25, needleD: 0.65, flangeH: 23, flangeW: 2.6, stopperLen: 5.6, thumbH: 13, thumbW: 2.4 },
  'std-5ml': { scaleLen: 50, barrelD: 13.4, wall: 1.1, tail: 6, needleLen: 25, needleD: 0.8, flangeH: 28, flangeW: 2.8, stopperLen: 6.6, thumbH: 16, thumbW: 2.6 },
  'std-10ml': { scaleLen: 60, barrelD: 16.8, wall: 1.2, tail: 7, needleLen: 25, needleD: 0.9, flangeH: 33, flangeW: 3, stopperLen: 7.6, thumbH: 19, thumbW: 2.8 },
  'insulin-100u': { scaleLen: 56, barrelD: 6.2, wall: 0.7, tail: 6, needleLen: 8, needleD: 0.3, flangeH: 13, flangeW: 1.8, stopperLen: 4, thumbH: 9, thumbW: 2.2 },
  'insulin-50u': { scaleLen: 44, barrelD: 5.4, wall: 0.65, tail: 6, needleLen: 8, needleD: 0.3, flangeH: 12, flangeW: 1.8, stopperLen: 3.6, thumbH: 8.4, thumbW: 2.2 },
  'insulin-30u': { scaleLen: 36, barrelD: 4.8, wall: 0.6, tail: 6, needleLen: 8, needleD: 0.3, flangeH: 11, flangeW: 1.8, stopperLen: 3.4, thumbH: 8, thumbW: 2.2 },
};

export function geometry(spec: SyringeSpec): SyringeGeometry {
  return GEOMETRY[spec.id];
}

/** Luer syringes: the cone tip and the needle hub; insulin syringes: the short moulded nose. */
export const LUER_TIP = 6;
export const LUER_HUB = 11;
export const INSULIN_NOSE = 5;
/** Space round the drawing. */
export const PAD = 1.5;

/** Horizontal landmarks of the drawing, left to right. */
export interface Layout {
  width: number;
  height: number;
  cy: number;
  /** Needle point. */
  needleX: number;
  /** Left end of the barrel (where the nose or luer tip joins). */
  barrelX: number;
  /** The zero line: the stopper's leading edge when the syringe is empty. */
  x0: number;
  /** The capacity line. */
  xMax: number;
  /** Right end of the barrel (front face of the flange). */
  barrelEnd: number;
  /** Rod length from the stopper's back face to the thumb rest. */
  rodLen: number;
}

export function layout(spec: SyringeSpec): Layout {
  const g = geometry(spec);
  const front = spec.kind === 'luer' ? g.needleLen + LUER_HUB + LUER_TIP : g.needleLen + INSULIN_NOSE;
  const needleX = PAD;
  const barrelX = needleX + front;
  const x0 = barrelX + g.wall + 0.6;
  const xMax = x0 + g.scaleLen;
  const barrelEnd = xMax + g.tail;
  // The rod is long enough that the stopper can reach the zero line with the thumb rest still clear of the flange.
  const rodLen = barrelEnd - x0 - g.stopperLen + 4;
  const width = xMax + g.stopperLen + rodLen + g.thumbW + PAD;
  const height = Math.max(g.flangeH, g.thumbH) + 2 * PAD;
  return { width, height, cy: height / 2, needleX, barrelX, x0, xMax, barrelEnd, rodLen };
}

export type TickClass = 'small' | 'medium' | 'numbered';
export interface Tick {
  /** Graduation index from the zero line. */
  i: number;
  value: number;
  x: number;
  cls: TickClass;
  /** The printed number, when one is printed at this line. */
  text?: string;
}

/** Number of graduations from empty to full. */
export function markCount(spec: SyringeSpec): number {
  return Math.round(spec.capacity / spec.step);
}

function perNumber(spec: SyringeSpec): number {
  return Math.round(spec.numberEvery / spec.step);
}

/** A printed number: 0.1 … 1.0 on the tuberculin syringe, 0.5, 1, 1.5 … on the others, whole units on insulin. */
export function numberText(spec: SyringeSpec, value: number): string {
  if (spec.unit === 'mL' && spec.capacity <= 1) return value.toFixed(1);
  return String(Number(value.toFixed(3)));
}

/** Value of graduation i, rounded so 0.1 × 3 prints as 0.3. */
function valueOfMark(spec: SyringeSpec, i: number): number {
  return Number((i * spec.step).toFixed(spec.decimals + 2));
}

export function ticks(spec: SyringeSpec): Tick[] {
  const n = markCount(spec);
  const per = perNumber(spec);
  const half = per % 2 === 0 && per / 2 > 1 ? per / 2 : 0;
  const out: Tick[] = [];
  for (let i = 0; i <= n; i += 1) {
    const value = valueOfMark(spec, i);
    let cls: TickClass = 'small';
    if (i % per === 0) cls = 'numbered';
    else if (half && i % half === 0) cls = 'medium';
    const tick: Tick = { i, value, x: xOfMark(spec, i), cls };
    if (cls === 'numbered' && i > 0) tick.text = numberText(spec, value);
    out.push(tick);
  }
  return out;
}

function xOfMark(spec: SyringeSpec, i: number): number {
  const L = layout(spec);
  return L.x0 + (i / markCount(spec)) * (L.xMax - L.x0);
}

/** Where the stopper's leading edge sits for a reading. */
export function xOf(spec: SyringeSpec, value: number): number {
  const L = layout(spec);
  const v = Math.max(0, Math.min(spec.capacity, value));
  return L.x0 + (v / spec.capacity) * (L.xMax - L.x0);
}

/** The reading for a stopper edge at x, snapped to the nearest mark and kept inside the barrel. */
export function valueAt(spec: SyringeSpec, x: number): number {
  const L = layout(spec);
  return snap(spec, ((x - L.x0) / (L.xMax - L.x0)) * spec.capacity);
}

/** Move the plunger for a key. Returns null for a key that does not move it. */
export function nudge(spec: SyringeSpec, value: number, key: string, shift = false): number | null {
  const n = markCount(spec);
  const at = Math.round(value / spec.step);
  const by = shift ? 10 : 1;
  let to: number;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp': to = at + by; break;
    case 'ArrowLeft':
    case 'ArrowDown': to = at - by; break;
    case 'PageUp': to = at + 10; break;
    case 'PageDown': to = at - 10; break;
    case 'Home': to = 0; break;
    case 'End': to = n; break;
    default: return null;
  }
  return valueOfMark(spec, Math.max(0, Math.min(n, to)));
}

/** One mark more or less (the plus and minus buttons). */
export function step(spec: SyringeSpec, value: number, by: number): number {
  const n = markCount(spec);
  const at = Math.round(value / spec.step) + by;
  return valueOfMark(spec, Math.max(0, Math.min(n, at)));
}

/** Is the reading right, or does the student need to pull back more or push in? Right within half a graduation. */
export function compare(spec: SyringeSpec, value: number, target: number): 'right' | 'more' | 'less' {
  const d = (value - target) / spec.step;
  if (Math.abs(d) < 0.5 - 1e-9) return 'right';
  return d < 0 ? 'more' : 'less';
}

/** The marks shown in the magnifier: about ten either side of the reading, kept inside the scale. */
export function magnifierWindow(spec: SyringeSpec, value: number, span = 10): { lo: number; hi: number } {
  const n = markCount(spec);
  const w = Math.min(span, n);
  const at = Math.round(value / spec.step);
  let lo = at - w / 2;
  lo = Math.max(-1, Math.min(n + 1 - w, lo));
  return { lo, hi: lo + w };
}
