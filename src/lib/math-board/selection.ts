/**
 * Geometry for the board's Select tool: the dashed selection box, the eight resize handles and the keyboard nudges.
 * Plain TypeScript with no DOM, so Vitest can drive it. Rectangles are in board pixels.
 */
import type { XY } from './shapes';

export interface Rect { x: number; y: number; w: number; h: number }
export type HandleId = 'nw' | 'n' | 'ne' | 'w' | 'e' | 'sw' | 's' | 'se';

export const HANDLES: readonly HandleId[] = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'];
export const HANDLE_NAMES: Record<HandleId, string> = {
  nw: 'top left', n: 'top', ne: 'top right', w: 'left', e: 'right', sw: 'bottom left', s: 'bottom', se: 'bottom right',
};
/** The selection is never made smaller than this (board pixels) when it is dragged smaller. */
export const MIN_SIDE = 16;
/** An arrow key moves the selection this far; with Shift, the larger step. */
export const NUDGE = 8;
export const NUDGE_BIG = 40;
/** Plus and minus change the size by this factor. */
export const SCALE_STEP = 1.1;
/** A duplicate sits this far down and to the right of the original. */
export const DUPLICATE_OFFSET = 24;

const r1 = (n: number) => Math.round(n * 10) / 10;

export function rectOf(a: XY, b: XY): Rect {
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
}
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}
export function unionRect(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null;
  const x1 = Math.min(...rects.map((r) => r.x));
  const y1 = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.w));
  const y2 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
export function containsPoint(r: Rect, p: XY): boolean {
  return p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h;
}

/** Where a handle sits on the rectangle. */
export function handlePoint(h: HandleId, r: Rect): XY {
  const x = h.includes('w') ? r.x : h.includes('e') ? r.x + r.w : r.x + r.w / 2;
  const y = h.includes('n') ? r.y : h.includes('s') ? r.y + r.h : r.y + r.h / 2;
  return [x, y];
}
/** The handle across from this one: it stays still while this one is dragged. */
export function oppositeHandle(h: HandleId): HandleId {
  const flip = (c: string) => (c === 'n' ? 's' : c === 's' ? 'n' : c === 'e' ? 'w' : c === 'w' ? 'e' : c);
  return h.split('').map(flip).join('') as HandleId;
}

export interface Resize { rect: Rect; sx: number; sy: number; anchor: XY }

/**
 * Drag a handle to a pointer position. The opposite side stays put. A corner keeps the shape's proportions; an edge stretches
 * one way only. The result never gets smaller than MIN_SIDE, and never flips over.
 */
export function resizeRect(h: HandleId, r: Rect, p: XY): Resize {
  const anchor = handlePoint(oppositeHandle(h), r);
  const movesX = h.includes('w') || h.includes('e');
  const movesY = h.includes('n') || h.includes('s');
  const dirX = h.includes('w') ? -1 : 1;
  const dirY = h.includes('n') ? -1 : 1;
  const minX = Math.min(1, MIN_SIDE / Math.max(r.w, 1));
  const minY = Math.min(1, MIN_SIDE / Math.max(r.h, 1));
  let sx = movesX ? Math.max(minX, ((p[0] - anchor[0]) * dirX) / Math.max(r.w, 1)) : 1;
  let sy = movesY ? Math.max(minY, ((p[1] - anchor[1]) * dirY) / Math.max(r.h, 1)) : 1;
  if (movesX && movesY) { const s = Math.max(sx, sy); sx = s; sy = s; }
  const w = r.w * sx;
  const h2 = r.h * sy;
  const x = dirX === -1 && movesX ? anchor[0] - w : movesX ? anchor[0] : r.x;
  const y = dirY === -1 && movesY ? anchor[1] - h2 : movesY ? anchor[1] : r.y;
  return { rect: { x: r1(x), y: r1(y), w: r1(w), h: r1(h2) }, sx: r1(sx * 1000) / 1000, sy: r1(sy * 1000) / 1000, anchor };
}

/** Scale a point about an anchor. */
export function scalePoint(p: XY, anchor: XY, sx: number, sy: number): XY {
  return [r1(anchor[0] + (p[0] - anchor[0]) * sx), r1(anchor[1] + (p[1] - anchor[1]) * sy)];
}

/** The step an arrow key moves the selection by, or null for any other key. */
export function nudgeFor(key: string, shift: boolean): XY | null {
  const n = shift ? NUDGE_BIG : NUDGE;
  switch (key) {
    case 'ArrowLeft': return [-n, 0];
    case 'ArrowRight': return [n, 0];
    case 'ArrowUp': return [0, -n];
    case 'ArrowDown': return [0, n];
    default: return null;
  }
}

/**
 * Where to drop a new mark of `size` on a board of `pad` size: the centre if it is free, else the free spot nearest the
 * centre (clear of every `avoid` rectangle, such as the question box and the open tools bar), else the centre.
 */
export function freeSpot(pad: { w: number; h: number }, size: { w: number; h: number }, avoid: Rect[], gap = 16, step = 24): [number, number] {
  const centre: [number, number] = [Math.round(pad.w / 2), Math.round(pad.h / 2)];
  const fits = (cx: number, cy: number) => {
    const r: Rect = { x: cx - size.w / 2, y: cy - size.h / 2, w: size.w, h: size.h };
    if (r.x < gap || r.y < gap || r.x + r.w > pad.w - gap || r.y + r.h > pad.h - gap) return false;
    return !avoid.some((a) => rectsOverlap(r, { x: a.x - gap, y: a.y - gap, w: a.w + gap * 2, h: a.h + gap * 2 }));
  };
  if (fits(centre[0], centre[1])) return centre;
  let best: [number, number] | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (let cy = size.h / 2 + gap; cy <= pad.h - size.h / 2 - gap; cy += step) {
    for (let cx = size.w / 2 + gap; cx <= pad.w - size.w / 2 - gap; cx += step) {
      const d = Math.hypot(cx - centre[0], cy - centre[1]);
      if (d < bestD && fits(cx, cy)) { best = [Math.round(cx), Math.round(cy)]; bestD = d; }
    }
  }
  return best ?? centre;
}

export interface ChipPlace { above: boolean; left: number; top: number }

/**
 * Where the selection's action bar (Move, Bigger, Smaller, Duplicate, Delete) goes, in board pixels: above the selection
 * (below near the top), lined up with its right side, and never outside the board. The open tools bar can be in the way:
 * the chip then starts to its right, or goes to the other side of the selection when there is no room beside it. If nothing
 * clears the tools it still stays on the board.
 */
export function placeChip(sel: Rect, board: { w: number; h: number }, chip: { w: number; h: number }, tools: Rect | null, gap = 8, lift = 66, drop = 14): ChipPlace {
  const preferAbove = sel.y >= 80;
  const make = (above: boolean) => {
    const top = above ? sel.y - lift : sel.y + sel.h + drop;
    const hit = !!tools && tools.w > 0 && top < tools.y + tools.h && top + chip.h > tools.y;
    const min = hit ? tools!.x + tools!.w + gap : gap;
    const max = Math.max(gap, board.w - chip.w - gap);
    const desired = Math.min(sel.x + sel.w - chip.w, max);
    const left = Math.max(min, desired);
    const inside = left + chip.w <= board.w - gap + 0.5 && left >= gap - 0.5;
    const tall = top >= 0 && top + chip.h <= board.h;
    return { above, left, top, hit, inside, tall };
  };
  const a = make(preferAbove);
  const b = make(!preferAbove);
  const pick = [a, b].find((c) => c.inside && c.tall) ?? [a, b].find((c) => c.inside && !c.hit) ?? null;
  if (pick) return { above: pick.above, left: Math.round(pick.left), top: Math.round(pick.top) };
  // Neither side of the selection clears the tools bar (a phone): go just above or below the bar itself, still on the board.
  if (tools && tools.w > 0) {
    const max = Math.max(gap, board.w - chip.w - gap);
    const left = Math.round(Math.max(gap, Math.min(sel.x + sel.w - chip.w, max)));
    for (const top of [tools.y - chip.h - gap, tools.y + tools.h + gap]) {
      if (top >= 0 && top + chip.h <= board.h) return { above: top < sel.y, left, top: Math.round(top) };
    }
  }
  // No room clears the tools bar: stay on the board, over it if we must.
  const max = Math.max(gap, board.w - chip.w - gap);
  return { above: a.above, left: Math.round(Math.max(gap, Math.min(sel.x + sel.w - chip.w, max))), top: Math.round(a.top) };
}
