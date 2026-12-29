/** Time helpers for the medication kit clocks. Pure functions: no dates, no time zones. */

export interface TimeOfDay {
  hour24: number;
  minute: number;
}

/** Parses 24-hour time with no colon ("2100", "0005"). Returns null when it is not a valid time. */
export function parseTime(text: string): TimeOfDay | null {
  const m = /^(\d{2})(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const hour24 = Number(m[1]);
  const minute = Number(m[2]);
  if (hour24 > 23 || minute > 59) return null;
  return { hour24, minute };
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** "2100" */
export function format24(t: TimeOfDay): string {
  return `${pad(t.hour24)}${pad(t.minute)}`;
}

export function isPm(t: TimeOfDay): boolean {
  return t.hour24 >= 12;
}

export function hour12(t: TimeOfDay): number {
  return t.hour24 % 12 === 0 ? 12 : t.hour24 % 12;
}

/** "9:00 PM" */
export function format12(t: TimeOfDay): string {
  return `${hour12(t)}:${pad(t.minute)} ${isPm(t) ? 'PM' : 'AM'}`;
}

/** Angle in degrees clockwise from 12 o'clock. */
export function hourAngle(t: TimeOfDay): number {
  return ((t.hour24 % 12) + t.minute / 60) * 30;
}

export function minuteAngle(t: TimeOfDay): number {
  return t.minute * 6;
}

export function totalMinutes(t: TimeOfDay): number {
  return t.hour24 * 60 + t.minute;
}

export function sameMinute(a: TimeOfDay, b: TimeOfDay): boolean {
  return a.hour24 === b.hour24 && a.minute === b.minute;
}

/** Minutes from a to b going forward, past midnight when needed: always 0 to 1439. */
export function minutesBetween(a: TimeOfDay, b: TimeOfDay): number {
  return (((totalMinutes(b) - totalMinutes(a)) % 1440) + 1440) % 1440;
}

/** For screen readers: "9:00 PM, 2100 hours". */
export function spoken(t: TimeOfDay): string {
  return `${format12(t)}, ${format24(t)} hours`;
}

/** Just the 12-hour reading for short labels: "9:00 PM". */
export function spokenShort(t: TimeOfDay): string {
  return format12(t);
}

/**
 * A deterministic run of bar widths (1 to 3 units) and gaps for a decorative barcode. It is never a real symbology:
 * the same text always gives the same bars, and nothing can scan it.
 */
export function barcodeBars(text: string, count = 34): Array<{ x: number; w: number }> {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const bars: Array<{ x: number; w: number }> = [];
  let x = 0;
  for (let i = 0; i < count; i += 1) {
    h ^= h << 13;
    h >>>= 0;
    h ^= h >>> 17;
    h ^= h << 5;
    h >>>= 0;
    const w = 1 + (h % 3);
    const gap = 1 + ((h >>> 5) % 2);
    bars.push({ x, w });
    x += w + gap;
  }
  return bars;
}

/** Total width in units of the bars from barcodeBars. */
export function barcodeWidth(bars: Array<{ x: number; w: number }>): number {
  const last = bars[bars.length - 1];
  return last ? last.x + last.w : 0;
}

export type Segment = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g';

const SEGMENTS: Record<number, Segment[]> = {
  0: ['a', 'b', 'c', 'd', 'e', 'f'],
  1: ['b', 'c'],
  2: ['a', 'b', 'd', 'e', 'g'],
  3: ['a', 'b', 'c', 'd', 'g'],
  4: ['b', 'c', 'f', 'g'],
  5: ['a', 'c', 'd', 'f', 'g'],
  6: ['a', 'c', 'd', 'e', 'f', 'g'],
  7: ['a', 'b', 'c'],
  8: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  9: ['a', 'b', 'c', 'd', 'f', 'g'],
};

/** The lit segments of a seven-segment digit (0 to 9). */
export function sevenSegments(digit: number): Segment[] {
  return SEGMENTS[digit] ?? [];
}

/** The four digits of a 12-hour digital display. The first is null (blank) for hours 1 to 9. */
export function digitalDigits(t: TimeOfDay): [number | null, number, number, number] {
  const h = hour12(t);
  return [h >= 10 ? 1 : null, h % 10, Math.floor(t.minute / 10), t.minute % 10];
}

/** "deltoid-left" becomes "Left deltoid"; "upper-arm-back-right" becomes "Right upper arm back". */
export function siteWords(id: string): string {
  const parts = id.split('-');
  const side = parts[parts.length - 1];
  if (parts.length > 1 && (side === 'left' || side === 'right')) {
    const rest = parts.slice(0, -1).join(' ');
    return `${side === 'left' ? 'Left' : 'Right'} ${rest}`;
  }
  const plain = parts.join(' ');
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}
