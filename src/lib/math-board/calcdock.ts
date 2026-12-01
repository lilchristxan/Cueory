/** Where the floating calculator sits: clamping, keyboard moves, the default spot and the session memory. Plain logic so it can be unit tested. */

export interface Pos { x: number; y: number }
export interface Size { w: number; h: number }

/** Gap kept between the panel and the window's edge. */
export const DOCK_MARGIN = 8;
export const STEP = 16;
export const STEP_BIG = 64;
export const POS_KEY = 'cueory.calc.pos';
export const KEYS_KEY = 'cueory.calc.keys';

/** Keeps the whole panel inside the window. A panel bigger than the window sticks to the top-left margin. */
export function clampPos(pos: Pos, size: Size, vp: Size, margin = DOCK_MARGIN): Pos {
  const maxX = Math.max(margin, vp.w - size.w - margin);
  const maxY = Math.max(margin, vp.h - size.h - margin);
  const c = (v: number, hi: number) => Math.round(Math.min(Math.max(v, margin), hi));
  return { x: c(pos.x, maxX), y: c(pos.y, maxY) };
}

/** The arrow keys move the panel by a step (Shift: a bigger one). Anything else returns null. */
export function moveByKey(pos: Pos, key: string, shift: boolean, size: Size, vp: Size): Pos | null {
  const s = shift ? STEP_BIG : STEP;
  const d = key === 'ArrowLeft' ? [-s, 0] : key === 'ArrowRight' ? [s, 0] : key === 'ArrowUp' ? [0, -s] : key === 'ArrowDown' ? [0, s] : null;
  return d ? clampPos({ x: pos.x + d[0], y: pos.y + d[1] }, size, vp) : null;
}

/** First spot: lower right, above the phone's tools strip (bottom 142) or the desktop's dock row (bottom 92), clear of the edges. */
export function defaultPos(size: Size, vp: Size): Pos {
  const bottom = vp.w < 960 ? 142 : 92;
  return clampPos({ x: vp.w - size.w - 12, y: vp.h - size.h - bottom }, size, vp);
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
