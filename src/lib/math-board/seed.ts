/**
 * Where the sample handwriting goes. On a wide screen it sits beside the question box (x from the box's right edge); on a
 * narrow one it sits under the box (the shell measures where the box ends and adds the `py` offsets). Pure numbers.
 */
import type { ActivityId, Scratch } from './problems';

export const BOX_WIDTH: Record<ActivityId, number> = { 'step-builder': 800, 'measure-it': 880, pump: 880, 'is-this-safe': 920, quiz: 760 };
export const BOX_LEFT = 142;

export interface SeedLine { x: number; y: number; t: string; size: number; c: 0 | 1; px: number; py: number; psize: number }
export interface SeedLoop { x: number; y: number; w: number; h: number; px: number; py: number }

const TOP: Record<ActivityId, number> = { 'step-builder': 104, 'measure-it': 112, pump: 112, 'is-this-safe': 112, quiz: 112 };

export function buildSeed(activity: ActivityId, scratch: Scratch): { lines: SeedLine[]; loops: SeedLoop[] } {
  const size = activity === 'is-this-safe' ? 34 : 36;
  const x = BOX_LEFT + BOX_WIDTH[activity] + (activity === 'is-this-safe' ? 38 : 58);
  const lines = scratch.lines.map((l, i) => ({ x, y: TOP[activity] + i * 48, t: l.t, size, c: l.c, px: 28, py: 45 + i * 42, psize: 30 }));
  const loops: SeedLoop[] = [];
  const line = lines[scratch.circle];
  if (line) {
    // The hand font is drawn at 0.76 of its nominal size (math-board.css); a letter is about half that wide.
    const glyph = (n: number) => n * 0.76 * 0.52;
    const w = Math.round(line.t.length * glyph(size) + 44);
    const h = 64;
    const pw = Math.round(line.t.length * glyph(30) + 44);
    loops.push({
      x: Math.round(line.x + (line.t.length * glyph(size)) / 2 - w / 2),
      y: Math.round(line.y + size * 0.62 - h / 2),
      w, h,
      px: line.px + Math.round((line.t.length * glyph(30)) / 2 - pw / 2),
      py: line.py + Math.round(30 * 0.62 - h / 2),
    });
  }
  return { lines, loops };
}
