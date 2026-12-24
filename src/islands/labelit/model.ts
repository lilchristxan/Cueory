/**
 * The shape and card model for "Label it" (image occlusion), kept free of React so it can be unit tested.
 *
 * Every shape is stored in coordinates relative to the picture: x and y run from 0 (left, top) to 1 (right, bottom), so a
 * shape keeps its place at any zoom or screen size. One mask, or one group of masks, makes one card. Text makes none.
 */

export type ShapeKind = 'rect' | 'ellipse' | 'polygon' | 'text';
export type Tool = 'select' | 'rect' | 'ellipse' | 'polygon' | 'text';
/** "all": every mask is covered and one is asked. "one": only the asked mask is covered. */
export type Mode = 'all' | 'one';
export type Rating = 'again' | 'hard' | 'good' | 'easy';
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Shape extends Box {
  id: string;
  kind: ShapeKind;
  /** Polygon corners, relative to the picture. The box above always matches them. */
  points?: Point[];
  /** The words of a text shape. */
  text?: string;
  /** Masks that share a group id make one card. Text is never grouped. */
  group?: string;
}

/** The smallest a mask can be, as a share of the picture. */
export const MIN_SIZE = 0.02;
/** How far one arrow key press moves or resizes the selection. */
export const NUDGE = 0.01;
/** The size of a mask or text placed from the keyboard, as a share of the picture. */
export const DEFAULT_SIZE = 0.2;

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const clamp01 = (value: number) => clamp(value, 0, 1);

/* ---------- Boxes ---------- */

export const boxOf = ({ x, y, w, h }: Box): Box => ({ x, y, w, h });

/** The box two drag points make, in any direction, kept inside the picture. */
export function boxFromPoints(a: Point, b: Point): Box {
  const x1 = clamp01(Math.min(a.x, b.x));
  const y1 = clamp01(Math.min(a.y, b.y));
  const x2 = clamp01(Math.max(a.x, b.x));
  const y2 = clamp01(Math.max(a.y, b.y));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Moves a box by an offset and keeps it inside the picture. */
export function moveBox(box: Box, dx: number, dy: number): Box {
  return {
    ...box,
    x: clamp(box.x + dx, 0, 1 - box.w),
    y: clamp(box.y + dy, 0, 1 - box.h),
  };
}

/** Drags one of the eight handles by an offset. The box never gets smaller than MIN_SIZE or leaves the picture. */
export function resizeBox(box: Box, handle: Handle, dx: number, dy: number): Box {
  let left = box.x;
  let top = box.y;
  let right = box.x + box.w;
  let bottom = box.y + box.h;
  if (handle.includes('w')) left = clamp(left + dx, 0, right - MIN_SIZE);
  if (handle.includes('e')) right = clamp(right + dx, left + MIN_SIZE, 1);
  if (handle.includes('n')) top = clamp(top + dy, 0, bottom - MIN_SIZE);
  if (handle.includes('s')) bottom = clamp(bottom + dy, top + MIN_SIZE, 1);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export function unionBox(boxes: readonly Box[]): Box | undefined {
  if (boxes.length === 0) return undefined;
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export const boxesTouch = (a: Box, b: Box) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

/* ---------- Shapes ---------- */

const mapPoint = (p: Point, from: Box, to: Box): Point => ({
  x: to.x + (from.w === 0 ? 0 : ((p.x - from.x) / from.w) * to.w),
  y: to.y + (from.h === 0 ? 0 : ((p.y - from.y) / from.h) * to.h),
});

/** The same shape fitted into a new box. Polygon corners move with it. */
export function fitShape(shape: Shape, box: Box): Shape {
  const next: Shape = { ...shape, ...box };
  if (shape.points) next.points = shape.points.map((p) => mapPoint(p, shape, box));
  return next;
}

/** Scales a set of shapes from one overall box to another, so a selection resizes as one piece. */
export function scaleShapes(shapes: readonly Shape[], from: Box, to: Box): Shape[] {
  return shapes.map((s) => {
    const a = mapPoint({ x: s.x, y: s.y }, from, to);
    const b = mapPoint({ x: s.x + s.w, y: s.y + s.h }, from, to);
    return fitShape(s, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });
  });
}

/** Moves a set of shapes together, keeping the whole selection inside the picture. */
export function moveShapes(shapes: readonly Shape[], dx: number, dy: number): Shape[] {
  const all = unionBox(shapes);
  if (!all) return [...shapes];
  const moved = moveBox(all, dx, dy);
  const ox = moved.x - all.x;
  const oy = moved.y - all.y;
  return shapes.map((s) => fitShape(s, { x: s.x + ox, y: s.y + oy, w: s.w, h: s.h }));
}

export function makeShape(kind: 'rect' | 'ellipse', box: Box, id: string): Shape | undefined {
  if (box.w < MIN_SIZE || box.h < MIN_SIZE) return undefined;
  return { id, kind, ...box };
}

/** A polygon from its corners. It needs three corners that do not all sit on one line. */
export function makePolygon(points: readonly Point[], id: string): Shape | undefined {
  const corners = points.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }));
  if (corners.length < 3) return undefined;
  const box = boxFromPoints(
    { x: Math.min(...corners.map((p) => p.x)), y: Math.min(...corners.map((p) => p.y)) },
    { x: Math.max(...corners.map((p) => p.x)), y: Math.max(...corners.map((p) => p.y)) },
  );
  if (box.w < MIN_SIZE || box.h < MIN_SIZE) return undefined;
  return { id, kind: 'polygon', ...box, points: corners };
}

/** A pentagon-free default for keyboard users: a triangle that fills the box. */
export function defaultPolygon(center: Point, id: string): Shape {
  const half = DEFAULT_SIZE / 2;
  const cx = clamp(center.x, half, 1 - half);
  const cy = clamp(center.y, half, 1 - half);
  return makePolygon(
    [
      { x: cx, y: cy - half },
      { x: cx + half, y: cy + half },
      { x: cx - half, y: cy + half },
    ],
    id,
  )!;
}

export function defaultBox(center: Point): Box {
  const half = DEFAULT_SIZE / 2;
  return { x: clamp(center.x - half, 0, 1 - DEFAULT_SIZE), y: clamp(center.y - half, 0, 1 - DEFAULT_SIZE), w: DEFAULT_SIZE, h: DEFAULT_SIZE };
}

/** A text shape. Its box grows with its words, because text is drawn to fit the box. */
export function makeText(text: string, at: Point, id: string, aspect: number): Shape | undefined {
  const words = text.trim();
  if (!words) return undefined;
  const h = 0.06;
  // aspect is the picture's width over its height; a letter is about 0.55 of the text height wide.
  const w = clamp((words.length * h * 0.55) / aspect, MIN_SIZE, 1);
  return { id, kind: 'text', text: words, x: clamp(at.x, 0, 1 - w), y: clamp(at.y, 0, 1 - h), w, h };
}

export const isMask = (shape: Shape) => shape.kind !== 'text';

/* ---------- Groups and removal ---------- */

/** Every shape that shares a group with one of these ids, so picking part of a group picks all of it. */
export function expandToGroups(shapes: readonly Shape[], ids: readonly string[]): string[] {
  const groups = new Set(shapes.filter((s) => ids.includes(s.id) && s.group).map((s) => s.group));
  return shapes.filter((s) => ids.includes(s.id) || (s.group && groups.has(s.group))).map((s) => s.id);
}

/** True when at least two masks are picked, so Group has something to do. */
export function canGroup(shapes: readonly Shape[], ids: readonly string[]): boolean {
  return shapes.filter((s) => ids.includes(s.id) && isMask(s)).length >= 2;
}

export function canUngroup(shapes: readonly Shape[], ids: readonly string[]): boolean {
  return shapes.some((s) => ids.includes(s.id) && s.group !== undefined);
}

/** Puts the picked masks in one group, which makes one card. A group that was picked whole joins in too. */
export function groupShapes(shapes: readonly Shape[], ids: readonly string[], groupId: string): Shape[] {
  if (!canGroup(shapes, ids)) return [...shapes];
  const picked = new Set(expandToGroups(shapes, ids));
  return shapes.map((s) => (picked.has(s.id) && isMask(s) ? { ...s, group: groupId } : s));
}

/** Takes the picked masks out of their groups. Each becomes its own card again. */
export function ungroupShapes(shapes: readonly Shape[], ids: readonly string[]): Shape[] {
  const groups = new Set(shapes.filter((s) => ids.includes(s.id) && s.group).map((s) => s.group));
  return shapes.map((s) => {
    if (!s.group || !groups.has(s.group)) return s;
    const { group: _group, ...rest } = s;
    return rest;
  });
}

/** Removes shapes. A group left with one mask stops being a group. */
export function removeShapes(shapes: readonly Shape[], ids: readonly string[]): Shape[] {
  const kept = shapes.filter((s) => !ids.includes(s.id));
  const sizes = new Map<string, number>();
  for (const s of kept) if (s.group) sizes.set(s.group, (sizes.get(s.group) ?? 0) + 1);
  return kept.map((s) => {
    if (!s.group || (sizes.get(s.group) ?? 0) > 1) return s;
    const { group: _group, ...rest } = s;
    return rest;
  });
}

/* ---------- Cards ---------- */

export interface Card {
  /** The group id, or the mask's own id when it is alone. */
  id: string;
  shapeIds: string[];
}

/** One card per ungrouped mask and one per group, in reading order: top to bottom, then left to right. */
export function cardsOf(shapes: readonly Shape[]): Card[] {
  const byCard = new Map<string, Shape[]>();
  for (const s of shapes) {
    if (!isMask(s)) continue;
    const key = s.group ?? s.id;
    byCard.set(key, [...(byCard.get(key) ?? []), s]);
  }
  return [...byCard.entries()]
    .map(([id, members], index) => ({ id, members, index, box: unionBox(members)! }))
    .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x || a.index - b.index)
    .map(({ id, members }) => ({ id, shapeIds: members.map((m) => m.id) }));
}

export function cardWords(count: number): string {
  return `${count} ${count === 1 ? 'card' : 'cards'}`;
}

/* ---------- Undo and redo ---------- */

export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

const HISTORY_LIMIT = 100;

export const createHistory = <T>(present: T): History<T> => ({ past: [], present, future: [] });

export function pushHistory<T>(history: History<T>, next: T): History<T> {
  if (Object.is(next, history.present)) return history;
  return { past: [...history.past, history.present].slice(-HISTORY_LIMIT), present: next, future: [] };
}

export function undo<T>(history: History<T>): History<T> {
  if (history.past.length === 0) return history;
  return { past: history.past.slice(0, -1), present: history.past[history.past.length - 1]!, future: [history.present, ...history.future] };
}

export function redo<T>(history: History<T>): History<T> {
  if (history.future.length === 0) return history;
  return { past: [...history.past, history.present], present: history.future[0]!, future: history.future.slice(1) };
}

/* ---------- Review ---------- */

export type Side = 'front' | 'back';
/** How a mask is drawn in review. "target" is the asked mask on the front: solid with a "?" and a dashed ring. */
export type MaskLook = 'target' | 'plain' | 'outline' | 'none';

export interface Session {
  /** Card ids still to come, the one being asked first. */
  queue: string[];
  /** Cards finished (rated Good or Easy). */
  done: number;
  total: number;
  /** How many times each rating was used. */
  tally: Record<Rating, number>;
}

export function startSession(cards: readonly Card[]): Session {
  return { queue: cards.map((c) => c.id), done: 0, total: cards.length, tally: { again: 0, hard: 0, good: 0, easy: 0 } };
}

/** Where a rated card comes back, counted in cards from now. Good and Easy end the card for this session. */
const COMES_BACK_AFTER: Partial<Record<Rating, number>> = { again: 2, hard: 4 };

export function rate(session: Session, rating: Rating): Session {
  const [current, ...rest] = session.queue;
  if (current === undefined) return session;
  const tally = { ...session.tally, [rating]: session.tally[rating] + 1 };
  const after = COMES_BACK_AFTER[rating];
  if (after === undefined) return { ...session, queue: rest, done: session.done + 1, tally };
  const at = Math.min(after, rest.length);
  return { ...session, queue: [...rest.slice(0, at), current, ...rest.slice(at)], tally };
}

export const isFinished = (session: Session) => session.queue.length === 0;

/**
 * How one shape looks on a card. In "all" mode the other masks are plain on both sides; in "one" mode only the asked
 * mask is covered. "Toggle masks" flips whether the other masks show. The asked mask is a solid "?" on the front and an
 * outline on the back. Text is never a mask, so it is always drawn.
 */
export function maskLook(shape: Shape, card: Card, mode: Mode, side: Side, toggled: boolean): MaskLook {
  if (!isMask(shape)) return 'none';
  if (card.shapeIds.includes(shape.id)) return side === 'front' ? 'target' : 'outline';
  const othersShown = (mode === 'all') !== toggled;
  if (side === 'front') return mode === 'all' ? 'plain' : 'none';
  return othersShown ? 'plain' : 'none';
}

/** What a screen reader hears for a card's picture. It never names what the mask hides. */
export function cardAlt(index: number, total: number, side: Side): string {
  return side === 'front' ? `Card ${index} of ${total}, one part is hidden` : `Card ${index} of ${total}, the hidden part is outlined`;
}

/* ---------- Picture fit ---------- */

/** The largest size with this width-over-height ratio that fits in a box. */
export function fitSize(aspect: number, maxWidth: number, maxHeight: number): { width: number; height: number } {
  const width = Math.max(0, Math.min(maxWidth, maxHeight * aspect));
  return { width, height: aspect > 0 ? width / aspect : 0 };
}

export const ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2, 3] as const;
export function zoomBy(zoom: number, direction: 1 | -1): number {
  const at = ZOOM_STEPS.findIndex((z) => z >= zoom - 1e-9);
  const index = clamp((at < 0 ? ZOOM_STEPS.length - 1 : at) + direction, 0, ZOOM_STEPS.length - 1);
  return ZOOM_STEPS[index]!;
}

/** A student's own picture is scaled down so its longer side is at most this many pixels. */
export const MAX_PICTURE_SIDE = 1280;
/** A picture's data URL may be at most this long (about 1.5 MB of image data). */
export const MAX_PICTURE_CHARS = 2_000_000;

/** The size to draw an uploaded picture at so its longer side is at most `max` pixels. Never enlarges small pictures. */
export function capPictureSize(width: number, height: number, max = MAX_PICTURE_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
