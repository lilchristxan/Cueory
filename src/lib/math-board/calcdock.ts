/** Where the floating calculator sits: clamping, keyboard moves, the default spot and the session memory. Plain logic so it can be unit tested. */

export interface Pos { x: number; y: number }
export interface Size { w: number; h: number }
/** Room the panel must leave free: the phone's header above it and the solid tools dock below it (both 0 where nothing is fixed there). */
export interface Inset { top: number; bottom: number }
export const NO_INSET: Inset = { top: 0, bottom: 0 };

/** Gap kept between the panel and the window's edge. */
export const DOCK_MARGIN = 8;
export const STEP = 16;
export const STEP_BIG = 64;
export const POS_KEY = 'cueory.calc.pos';
export const KEYS_KEY = 'cueory.calc.keys';

/** Keeps the whole panel inside the window. A panel bigger than the window sticks to the top-left margin. */
export function clampPos(pos: Pos, size: Size, vp: Size, margin = DOCK_MARGIN, inset: Inset = NO_INSET): Pos {
  const minY = margin + inset.top;
  const maxX = Math.max(margin, vp.w - size.w - margin);
  const maxY = Math.max(minY, vp.h - size.h - margin - inset.bottom);
  const c = (v: number, lo: number, hi: number) => Math.round(Math.min(Math.max(v, lo), hi));
  return { x: c(pos.x, margin, maxX), y: c(pos.y, minY, maxY) };
}

/** The arrow keys move the panel by a step (Shift: a bigger one). Anything else returns null. */
export function moveByKey(pos: Pos, key: string, shift: boolean, size: Size, vp: Size, inset: Inset = NO_INSET): Pos | null {
  const s = shift ? STEP_BIG : STEP;
  const d = key === 'ArrowLeft' ? [-s, 0] : key === 'ArrowRight' ? [s, 0] : key === 'ArrowUp' ? [0, -s] : key === 'ArrowDown' ? [0, s] : null;
  return d ? clampPos({ x: pos.x + d[0], y: pos.y + d[1] }, size, vp, DOCK_MARGIN, inset) : null;
}

/** First spot: lower right. With a fixed tools dock under it (phone) it sits just above the dock; on a tablet it clears the tools strip (bottom 142), on a desktop the dock row (bottom 92). */
export function defaultPos(size: Size, vp: Size, inset: Inset = NO_INSET): Pos {
  const bottom = inset.bottom > 0 ? inset.bottom + DOCK_MARGIN : vp.w < 960 ? 142 : 92;
  return clampPos({ x: vp.w - size.w - 12, y: vp.h - size.h - bottom }, size, vp, DOCK_MARGIN, inset);
}

function store(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

export function readPos(): Pos | null {
  try {
    const v = JSON.parse(store()?.getItem(POS_KEY) ?? 'null') as Partial<Pos> | null;
    return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: v.x as number, y: v.y as number } : null;
  } catch { return null; }
}
export function writePos(p: Pos): void {
  try { store()?.setItem(POS_KEY, JSON.stringify(p)); } catch { /* storage blocked: the spot just is not remembered */ }
}
export function readKeysHidden(): boolean {
  try { return store()?.getItem(KEYS_KEY) === 'hidden'; } catch { return false; }
}
export function writeKeysHidden(hidden: boolean): void {
  try { store()?.setItem(KEYS_KEY, hidden ? 'hidden' : 'shown'); } catch { /* not remembered */ }
}
