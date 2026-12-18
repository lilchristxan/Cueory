/**
 * The scratch board behind every math question page: strokes, tools, eraser, undo / redo / wipe, zoom, paper and palm
 * rejection. Plain TypeScript with no DOM, ported from the approved prototype (PADJS in the Claude Design canvas), so
 * Vitest can drive it. The React shell (src/islands/ScratchBoard.tsx) only forwards pointer events and draws the result.
 *
 * Two layers:
 *  - "board" strokes (marker, pencil) sit under the question box, in board pixels.
 *  - "box" strokes (highlighter, and what the eraser can reach on top of the box) are anchored to the question box:
 *    their points are stored in the box's own unscaled pixels, so zooming the box moves the marks with it.
 */

import { constrainEnd, isTinyShape, shapeOutline, shapePath, type LineStyle, type ShapeKind, type XY } from './shapes';
import { DUPLICATE_OFFSET, SCALE_STEP, containsPoint, rectOf, rectsOverlap, resizeRect, scalePoint, unionRect, type HandleId, type Rect } from './selection';

/** The tools in the bar, in order: pen, highlighter, shapes, select, eraser. "hand" is no tool at all: the page is handed back to the question. */
export type ToolId = 'pen' | 'hi' | 'shape' | 'select' | 'eraser' | 'hand';
export type DrawTool = 'pen' | 'hi';
export type PaperId = 'grid' | 'rule' | 'dot' | 'plain';
export type InkIndex = 0 | 1 | 2;
export type SizeIndex = 0 | 1 | 2;
/** The highlighter's four colours (yellow, green, pink, blue) and two widths (narrow, wide). */
export type HiInkIndex = 0 | 1 | 2 | 3;
export type HiSizeIndex = 0 | 1;
/** x, y, pressure (0 to 1; 0.5 when the device reports none). */
export type Pt = [number, number, number];

export interface Stroke {
  id: string;
  /** A shape is drawn with the pen: `shape` says which one. */
  tool: DrawTool;
  /** Pen and shapes: 0 to 2 (dark, blue, red). Highlighter: 0 to 3 (yellow, green, pink, blue). */
  ink: number;
  /** The width after pressure is applied. */
  w: number;
  /** The width for this tool and size before pressure. */
  base: number;
  o: number;
  layer: 'board' | 'box';
  /** For a shape, the outline as points (what the eraser and the selection test). */
  pts: Pt[];
  d: string;
  /** True for a pen stroke made with a stylus: its width follows the pressure. */
  prs?: boolean;
  /** Set on a shape: its two drag points, kind and line style. The path and outline are made from these. */
  shape?: { kind: ShapeKind; a: XY; b: XY; line: LineStyle };
}

export const PEN: Record<DrawTool, { w: number[]; o: number }> = {
  pen: { w: [2.2, 3.6, 5.6], o: 1 },
  hi: { w: [14, 26], o: 0.3 },
};
/** Eraser radius for each size. */
export const RUB: [number, number, number] = [10, 16, 24];
export const PAPERS: readonly PaperId[] = ['grid', 'rule', 'dot', 'plain'];
export const PAPER_NAMES: Record<PaperId, string> = { plain: 'plain', rule: 'lines', grid: 'grid', dot: 'dots' };
export const ZOOM_FLOOR = 0.7;
export const ZOOM_STEP = 0.15;
export const MAX_HISTORY = 60;
/** After the pen lifts, touches are still ignored for this long: a resting palm lands after the tip. */
export const PALM_HOLD_MS = 1500;

/** The size a keyboard-placed shape starts at, in board pixels (width 1.2 x, height 0.8 x this). */
export const DEFAULT_SHAPE = 100;

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A smoothed SVG path through the points: quadratic curves between midpoints, so handwriting has no corners. */
export function strokePath(p: readonly Pt[]): string {
  if (p.length === 0) return '';
  if (p.length === 1) return `M${p[0]![0]} ${p[0]![1]}l0.01 0`;
  let d = `M${p[0]![0]} ${p[0]![1]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i]!;
    const b = p[i + 1]!;
    d += `Q${a[0]} ${a[1]} ${Math.round((a[0] + b[0]) * 5) / 10} ${Math.round((a[1] + b[1]) * 5) / 10}`;
  }
  const z = p[p.length - 1]!;
  return `${d}L${z[0]} ${z[1]}`;
}

/** Pencil pressure: a light touch is a thin line (0.55 x), a hard press about 1.6 x. Pressure 0.5 (mouse, finger) is 1 x. */
export function pressureWidth(base: number, pressure: number): number {
  const p = Math.min(1, Math.max(0, pressure));
  return Math.round(base * (0.55 + 1.05 * p) * 100 * (1 / 1.075)) / 100;
}

export function zoomOut(z: number): number {
  return Math.max(ZOOM_FLOOR, Math.round((z - ZOOM_STEP) * 100) / 100);
}
export function zoomIn(z: number): number {
  return Math.min(1, Math.round((z + ZOOM_STEP) * 100) / 100);
}
export function zoomLabel(z: number): string {
  return `${Math.round(z * 100)}%`;
}
export function nextPaper(p: PaperId): PaperId {
  return PAPERS[(PAPERS.indexOf(p) + 1) % PAPERS.length]!;
}

/** Where a pointer is, in the question box's own unscaled pixels. `rect` is the box's rendered rectangle (scaled). */
export function toLocal(clientX: number, clientY: number, rect: { left: number; top: number }, zoom: number): [number, number] {
  return [r1((clientX - rect.left) / zoom), r1((clientY - rect.top) / zoom)];
}

function segDist(px: number, py: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

/** True when the eraser circle (centre p, radius r) touches the stroke, counting the width of the line itself. */
export function hitsStroke(s: Stroke, p: readonly [number, number], r: number): boolean {
  const reach = r + s.w / 2;
  if (s.pts.length === 1) return Math.hypot(s.pts[0]![0] - p[0], s.pts[0]![1] - p[1]) < reach;
  for (let i = 1; i < s.pts.length; i++) if (segDist(p[0], p[1], s.pts[i - 1]!, s.pts[i]!) < reach) return true;
  return false;
}

/**
 * Palm rejection. Pointer events say which device made them. While a pen is down, and for PALM_HOLD_MS after it lifts or
 * leaves, touch is ignored; pen and mouse are always taken. Nothing else about touch is guessed.
 */
export class PalmGuard {
  private penDown = false;
  private lastPen = Number.NEGATIVE_INFINITY;

  /** True when this pointer may draw. Call on every pointerdown; pen events also keep the guard armed. */
  accepts(pointerType: string, now: number): boolean {
    if (pointerType === 'pen') {
      this.lastPen = now;
      return true;
    }
    if (pointerType === 'touch') return !this.penDown && now - this.lastPen >= PALM_HOLD_MS;
    return true;
  }
  /** The pen touched down. Returns true when a touch stroke in progress should be dropped (it was the palm). */
  penDownAt(now: number): boolean {
    this.penDown = true;
    this.lastPen = now;
    return true;
  }
  /** Any pen movement near the glass (hover included) re-arms the hold. */
  penSeen(now: number): void {
    this.lastPen = now;
  }
  penUpAt(now: number): void {
    this.penDown = false;
    this.lastPen = now;
  }
  get holding(): boolean {
    return this.penDown;
  }
}

type Drag =
  | { kind: 'move'; from: XY; base: Stroke[]; moved: boolean }
  | { kind: 'marquee'; from: XY }
  | { kind: 'resize'; handle: HandleId; rect: Rect; base: Stroke[]; moved: boolean }
  | { kind: 'shape' };

export interface BoardSnapshot {
  strokes: Stroke[];
}

export interface PointerInput {
  /** Shift was held (shapes stay regular). */
  shift?: boolean;
  /** Board pixels (relative to the writing surface). */
  board: [number, number];
  /** The same spot in the question box's own unscaled pixels. */
  box: [number, number];
  pressure?: number;
  pointerType?: string;
}

/**
 * The board's whole state. Mutate through its methods; `version` goes up on every visible change so a view can re-render.
 */
export class BoardModel {
  tool: ToolId = 'pen';
  ink: InkIndex = 0;
  size: SizeIndex = 1;
  hiInk: HiInkIndex = 0;
  hiSize: HiSizeIndex = 0;
  shapeKind: ShapeKind = 'arrow';
  lineStyle: LineStyle = 'solid';
  /** The ids the Select tool holds, and the dashed box being dragged out. */
  selected: string[] = [];
  marquee: Rect | null = null;
  /** Tap-to-place shapes: the first tap anchors here, the second tap places the shape between the two points. */
  anchor: XY | null = null;
  /** Tap to move: after "Move" is tapped, the next tap on the board sets the selection's new centre. */
  placing = false;
  paper: PaperId = 'grid';
  zoom = 1;
  strokes: Stroke[] = [];
  version = 0;
  readonly guard = new PalmGuard();

  private hist: BoardSnapshot[] = [];
  private fut: BoardSnapshot[] = [];
  private cur: Stroke | null = null;
  private curPointer: string | null = null;
  private erasing = false;
  private erased = false;
  /** The redo list that keep() set aside: a gesture that turns out to change nothing gives it back. */
  private futStash: BoardSnapshot[] = [];
  private evicted: BoardSnapshot | null = null;
  private n = 0;
  private drag: Drag | null = null;

  private bump() {
    this.version += 1;
  }
  private keep() {
    this.hist.push({ strokes: this.strokes });
    // The oldest step falls off at the cap; it is kept aside until the gesture is known to be an edit.
    this.evicted = this.hist.length > MAX_HISTORY ? this.hist.shift()! : null;
    this.futStash = this.fut;
    this.fut = [];
  }
  /** Take back the last keep(): the gesture changed nothing, so the history and the redo list stay as they were. */
  private unkeep() {
    this.hist.pop();
    if (this.evicted) this.hist.unshift(this.evicted);
    this.evicted = null;
    this.fut = this.futStash;
    this.futStash = [];
  }

  /** The tool draws on the board (pen, shapes) or the box (highlighter). With no tool, the page belongs to the question. */
  get drawing(): boolean {
    return this.tool !== 'hand';
  }
  /** The highlighter, select and eraser rise above the question box; the pen and shapes stay under it; with no tool the box answers. */
  get overBox(): boolean {
    return this.tool === 'hi' || this.tool === 'eraser' || this.tool === 'select';
  }
  get under(): Stroke[] {
    return this.strokes.filter((s) => s.layer === 'board');
  }
  get over(): Stroke[] {
    return this.strokes.filter((s) => s.layer === 'box');
  }
  get canUndo(): boolean {
    return this.hist.length > 0;
  }
  get canRedo(): boolean {
    return this.fut.length > 0;
  }
  get zoomed(): boolean {
    return this.zoom < 0.999;
  }
  get active(): boolean {
    return this.cur !== null || this.erasing || this.drag !== null;
  }
  /** The Select tool's own objects: pen strokes and shapes on the board. Highlighter marks belong to the question box and are left out. */
  get selectable(): Stroke[] {
    return this.under;
  }
  get selection(): Stroke[] {
    const ids = new Set(this.selected);
    return this.under.filter((s) => ids.has(s.id));
  }
  /** The box around everything selected, in board pixels, or null. */
  get selectionRect(): Rect | null {
    return unionRect(this.selection.map(strokeBounds));
  }

  setTool(t: ToolId) { if (t !== 'select') { this.selected = []; this.marquee = null; } this.anchor = null; this.placing = false; this.tool = t; this.bump(); }
  setInk(i: InkIndex) { this.ink = i; this.bump(); }
  setSize(i: SizeIndex) { this.size = i; this.bump(); }
  setHiInk(i: HiInkIndex) { this.hiInk = i; this.bump(); }
  setHiSize(i: HiSizeIndex) { this.hiSize = i; this.bump(); }
  setShape(k: ShapeKind) { this.shapeKind = k; this.anchor = null; this.bump(); }
  setLineStyle(l: LineStyle) { this.lineStyle = l; this.bump(); }
  setPaper(p: PaperId) { this.paper = p; this.bump(); }
  cyclePaper() { this.paper = nextPaper(this.paper); this.bump(); }
  cycleInk() { this.ink = ((this.ink + 1) % 3) as InkIndex; this.bump(); }
  zoomOut() { this.zoom = zoomOut(this.zoom); this.bump(); }
  zoomIn() { this.zoom = zoomIn(this.zoom); this.bump(); }

  /**
   * A pointer went down on the writing surface. Returns true when it started a stroke, a shape, an erase or a selection (the
   * view then captures the pointer). Touch is refused while a pen is in use (palm rejection).
   */
  down(inp: PointerInput, now = Date.now()): boolean {
    const type = inp.pointerType ?? 'mouse';
    if (type === 'pen') {
      // A palm that touched first is a stroke we should not keep.
      if (this.guard.penDownAt(now) && this.cur && this.curPointer === 'touch') this.dropCurrent();
    } else if (!this.guard.accepts(type, now)) return false;
    const t = this.tool;
    if (t === 'hand') return false;
    if (t === 'select') return this.selectDown(inp, type);
    this.keep();
    this.curPointer = type;
    if (t === 'eraser') {
      this.erasing = true;
      this.erased = false;
      this.rub(inp);
      return true;
    }
    if (t === 'shape') {
      const a = inp.board;
      const base = PEN.pen.w[this.size]!;
      const s = this.shapeStroke(this.shapeKind, a, a, base, `s${(this.n += 1)}`);
      this.cur = s;
      this.drag = { kind: 'shape' };
      this.strokes = this.strokes.concat([s]);
      this.bump();
      return true;
    }
    const pen = PEN[t];
    const sizeIndex = t === 'hi' ? this.hiSize : this.size;
    const base = pen.w[sizeIndex]!;
    const stylus = t === 'pen' && type === 'pen';
    const pr = type === 'pen' || type === 'touch' ? (inp.pressure && inp.pressure > 0 ? inp.pressure : 0.5) : 0.5;
    const layer = t === 'hi' ? 'box' : 'board';
    const p = layer === 'box' ? inp.box : inp.board;
    const pts: Pt[] = [[p[0], p[1], pr]];
    const s: Stroke = {
      id: `s${(this.n += 1)}`, tool: t, ink: t === 'hi' ? this.hiInk : this.ink, base, w: stylus ? pressureWidth(base, pr) : base,
      o: pen.o, layer, pts, d: strokePath(pts), ...(stylus ? { prs: true } : {}),
    };
    this.cur = s;
    this.strokes = this.strokes.concat([s]);
    this.bump();
    return true;
  }

  private shapeStroke(kind: ShapeKind, a: XY, b: XY, base: number, id: string, line: LineStyle = this.lineStyle): Stroke {
    return {
      id, tool: 'pen', ink: this.ink, base, w: base, o: 1, layer: 'board',
      pts: shapeOutline(kind, a, b).map((q) => [q[0], q[1], 0.5] as Pt), d: shapePath(kind, a, b), shape: { kind, a, b, line },
    };
  }

  move(inp: PointerInput, now = Date.now()): void {
    const type = inp.pointerType ?? 'mouse';
    if (type === 'pen') this.guard.penSeen(now);
    // A touch that is not the stroke in progress (a palm arriving mid-stroke) is not ours to follow.
    if (type === 'touch' && this.curPointer === 'pen') return;
    if (this.erasing) { this.rub(inp); return; }
    const d = this.drag;
    if (d) { this.dragTo(d, inp); return; }
    const c = this.cur;
    if (!c) return;
    const p = c.layer === 'box' ? inp.box : inp.board;
    const q = c.pts[c.pts.length - 1]!;
    if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) < 1.5) return;
    const pr = inp.pressure && inp.pressure > 0 ? inp.pressure : 0.5;
    const pts = c.pts.concat([[p[0], p[1], pr] as Pt]);
    let w = c.w;
    if (c.prs) {
      const mean = pts.reduce((a, k) => a + k[2], 0) / pts.length;
      w = pressureWidth(c.base, mean);
    }
    const n: Stroke = { ...c, pts, w, d: strokePath(pts) };
    this.cur = n;
    const s = this.strokes.slice();
    s[s.length - 1] = n;
    this.strokes = s;
    this.bump();
  }

  private dragTo(d: Drag, inp: PointerInput) {
    const p = inp.board;
    if (d.kind === 'shape') {
      const c = this.cur?.shape;
      if (!c) return;
      const end = inp.shift ? constrainEnd(c.kind, c.a, p) : p;
      this.replaceCurrent(this.shapeStroke(c.kind, c.a, end, this.cur!.base, this.cur!.id, c.line));
    } else if (d.kind === 'marquee') {
      this.marquee = rectOf(d.from, p);
      this.bump();
    } else if (d.kind === 'move') {
      const dx = p[0] - d.from[0];
      const dy = p[1] - d.from[1];
      if (!d.moved) {
        if (Math.abs(dx) + Math.abs(dy) < 2) return;
        this.keep();
      }
      d.moved = true;
      this.applyTo(d.base, (s) => translateStroke(s, dx, dy));
    } else {
      const r = resizeRect(d.handle, d.rect, p);
      if (!d.moved) {
        if (r.sx === 1 && r.sy === 1) return;
        this.keep();
      }
      d.moved = true;
      this.applyTo(d.base, (s) => scaleStroke(s, r.anchor, r.sx, r.sy));
    }
  }

  private replaceCurrent(n: Stroke) {
    this.cur = n;
    const s = this.strokes.slice();
    s[s.length - 1] = n;
    this.strokes = s;
    this.bump();
  }

  /** Replace the originals `base` with their transformed copies (the ones in `selected`), leaving every other mark alone. */
  private applyTo(base: Stroke[], fn: (s: Stroke) => Stroke) {
    const by = new Map(base.map((s) => [s.id, fn(s)] as const));
    this.strokes = this.strokes.map((s) => by.get(s.id) ?? s);
    this.bump();
  }

  up(inp?: { pointerType?: string }, now = Date.now()): void {
    const type = inp?.pointerType;
    if (type === 'pen') this.guard.penUpAt(now);
    // Lifting a finger that was not drawing (rejected touch) must not end the pen's stroke.
    if (type === 'touch' && this.curPointer === 'pen') return;
    const d = this.drag;
    this.drag = null;
    if (d?.kind === 'shape') {
      const c = this.cur?.shape;
      if (c && isTinyShape(c.a, c.b)) {
        // A tap, not a drag: the first tap anchors one end, the second places the shape (a third tap in the same spot lets go).
        const at = c.a;
        this.dropCurrent();
        this.tapShape(at);
      } else this.anchor = null;
    } else if (d?.kind === 'marquee') {
      const r = this.marquee;
      this.marquee = null;
      this.selected = r ? this.selectable.filter((s) => rectsOverlap(r, strokeBounds(s))).map((s) => s.id) : [];
      this.bump();
    }
    // An eraser pass that touched nothing is not an edit: it must not cost the redo list.
    if (this.erasing && !this.erased) this.unkeep();
    this.cur = null;
    this.curPointer = null;
    this.erasing = false;
  }

  private tapShape(at: XY) {
    const from = this.anchor;
    if (!from || isTinyShape(from, at)) {
      this.anchor = from ? null : at;
      this.bump();
      return;
    }
    this.anchor = null;
    this.keep();
    this.strokes = this.strokes.concat([this.shapeStroke(this.shapeKind, from, at, PEN.pen.w[this.size]!, `s${(this.n += 1)}`)]);
    this.bump();
  }

  /**
   * The keyboard way to make a shape: drop one of the chosen kind, a default size, centred on `at`, select it and hand the
   * arrow keys (move) and plus and minus (resize) over to the Select tool.
   */
  placeShape(kind: ShapeKind, at: XY): void {
    const [w, h] = kind === 'line' || kind === 'arrow' ? [DEFAULT_SHAPE * 1.2, 0] : [DEFAULT_SHAPE * 1.2, DEFAULT_SHAPE * 0.8];
    const a: XY = [r1(at[0] - w / 2), r1(at[1] - h / 2)];
    const b: XY = [r1(at[0] + w / 2), r1(at[1] + h / 2)];
    this.keep();
    const s = this.shapeStroke(kind, a, b, PEN.pen.w[this.size]!, `s${(this.n += 1)}`);
    this.strokes = this.strokes.concat([s]);
    this.shapeKind = kind;
    this.anchor = null;
    this.tool = 'select';
    this.selected = [s.id];
    this.marquee = null;
    this.bump();
  }

  /** A second finger came down: the stroke in progress was the start of a two-finger scroll, so take it back. */
  cancel(): void {
    if (this.cur) this.dropCurrent();
    else if (this.drag?.kind === 'move' || this.drag?.kind === 'resize') {
      const d = this.drag;
      // Nothing is kept until the first movement, so a gesture that never moved has nothing to take back.
      if (d.moved) {
        this.strokes = this.strokes.map((s) => d.base.find((o) => o.id === s.id) ?? s);
        this.unkeep();
        this.bump();
      }
    } else if (this.drag?.kind === 'marquee') { this.marquee = null; this.bump(); }
    this.drag = null;
    this.erasing = false;
    this.curPointer = null;
  }

  private dropCurrent() {
    if (!this.cur) return;
    const id = this.cur.id;
    this.strokes = this.strokes.filter((s) => s.id !== id);
    // The history entry made for the dropped stroke is taken back too (and the redo list comes back with it).
    this.unkeep();
    this.cur = null;
    this.curPointer = null;
    this.drag = null;
    this.bump();
  }

  private rub(inp: PointerInput) {
    const r = RUB[this.size];
    const z = this.zoom || 1;
    const kept = this.strokes.filter((k) => !hitsStroke(k, k.layer === 'box' ? inp.box : inp.board, k.layer === 'box' ? r / z : r));
    if (kept.length !== this.strokes.length) {
      this.strokes = kept;
      this.erased = true;
      this.prune();
      this.bump();
    }
  }

  /** The selection only ever holds marks that are still on the board. */
  private prune() {
    if (!this.selected.length) return;
    const have = new Set(this.strokes.map((s) => s.id));
    this.selected = this.selected.filter((id) => have.has(id));
  }

  // ---------- select ----------

  /** Select tool, pointer down: inside the current selection it starts moving it; anywhere else it starts a new dashed box. */
  private selectDown(inp: PointerInput, type: string): boolean {
    const rect = this.selectionRect;
    this.curPointer = type;
    if (this.placing && rect) {
      this.placing = false;
      this.moveCentreTo(inp.board);
      return false;
    }
    if (rect && containsPoint(rect, inp.board)) {
      this.drag = { kind: 'move', from: inp.board, base: this.selection, moved: false };
      return true;
    }
    this.selected = [];
    this.marquee = { x: inp.board[0], y: inp.board[1], w: 0, h: 0 };
    this.drag = { kind: 'marquee', from: inp.board };
    this.bump();
    return true;
  }

  /** Start or stop "tap where it goes". */
  togglePlacing(): void {
    this.placing = this.selection.length > 0 && !this.placing;
    this.bump();
  }
  /** Move the selection so its centre is at this board point (one step to undo). */
  moveCentreTo(p: XY): void {
    const r = this.selectionRect;
    if (!r || !this.selection.length) return;
    const dx = Math.round((p[0] - (r.x + r.w / 2)) * 10) / 10;
    const dy = Math.round((p[1] - (r.y + r.h / 2)) * 10) / 10;
    if (!dx && !dy) { this.bump(); return; }
    this.keep();
    this.applyTo(this.selection, (s) => translateStroke(s, dx, dy));
  }

  /** A resize handle was grabbed. */
  beginResize(handle: HandleId): boolean {
    const rect = this.selectionRect;
    if (!rect || !this.selection.length) return false;
    this.drag = { kind: 'resize', handle, rect, base: this.selection, moved: false };
    return true;
  }
  /** Drag the grabbed handle to a board point. */
  resizeTo(p: XY): void {
    if (this.drag?.kind === 'resize') this.dragTo(this.drag, { board: p, box: p });
  }
  endResize(): void {
    this.up();
  }

  selectAll(): void {
    this.selected = this.selectable.map((s) => s.id);
    this.bump();
  }
  clearSelection(): void {
    if (!this.selected.length) return;
    this.selected = [];
    this.placing = false;
    this.bump();
  }
  /** Move the selection (arrow keys). */
  nudge(dx: number, dy: number): void {
    if (!this.selection.length) return;
    this.keep();
    this.applyTo(this.selection, (s) => translateStroke(s, dx, dy));
  }
  /** Grow (factor above 1) or shrink the selection about its centre (plus and minus keys). */
  scaleBy(factor: number): void {
    const r = this.selectionRect;
    if (!r) return;
    this.keep();
    const c: XY = [r.x + r.w / 2, r.y + r.h / 2];
    this.applyTo(this.selection, (s) => scaleStroke(s, c, factor, factor));
  }
  grow() { this.scaleBy(SCALE_STEP); }
  shrink() { this.scaleBy(1 / SCALE_STEP); }
  /** Copy the selection a little down and to the right, and select the copies. */
  duplicate(): void {
    const sel = this.selection;
    if (!sel.length) return;
    this.keep();
    const copies = sel.map((s) => ({ ...translateStroke(s, DUPLICATE_OFFSET, DUPLICATE_OFFSET), id: `s${(this.n += 1)}` }));
    this.strokes = this.strokes.concat(copies);
    this.selected = copies.map((s) => s.id);
    this.bump();
  }
  /** Remove the selection. Undo brings it back. */
  deleteSelection(): void {
    if (!this.selection.length) return;
    this.keep();
    const gone = new Set(this.selected);
    this.strokes = this.strokes.filter((s) => !gone.has(s.id));
    this.selected = [];
    this.bump();
  }

  undo(): void {
    if (!this.hist.length) return;
    this.fut.push({ strokes: this.strokes });
    const h = this.hist.pop()!;
    this.strokes = h.strokes;
    this.prune();
    this.bump();
  }
  redo(): void {
    if (!this.fut.length) return;
    this.hist.push({ strokes: this.strokes });
    if (this.hist.length > MAX_HISTORY) this.hist.shift();
    const h = this.fut.pop()!;
    this.strokes = h.strokes;
    this.prune();
    this.bump();
  }
  /** A new question: an empty board with no history (the student's ink belongs to one question). */
  reset(): void {
    this.strokes = [];
    this.selected = [];
    this.marquee = null;
    this.anchor = null;
    this.hist = [];
    this.fut = [];
    this.bump();
  }
  /** Clear every mark. Undo brings it back. */
  wipe(): void {
    if (!this.strokes.length) return;
    this.keep();
    this.strokes = [];
    this.selected = [];
    this.bump();
  }
}

/** The box around a mark, padded by half its line width. */
export function strokeBounds(s: Stroke): Rect {
  const xs = s.pts.map((p) => p[0]);
  const ys = s.pts.map((p) => p[1]);
  const pad = s.w / 2;
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return { x: r1(x), y: r1(y), w: r1(Math.max(...xs) + pad - x), h: r1(Math.max(...ys) + pad - y) };
}

/** A copy of the mark moved by (dx, dy). */
export function translateStroke(s: Stroke, dx: number, dy: number): Stroke {
  return remake(s, (p) => [r1(p[0] + dx), r1(p[1] + dy)]);
}
/** A copy of the mark scaled about an anchor. */
export function scaleStroke(s: Stroke, anchor: XY, sx: number, sy: number): Stroke {
  return remake(s, (p) => scalePoint(p, anchor, sx, sy));
}
function remake(s: Stroke, f: (p: XY) => XY): Stroke {
  if (s.shape) {
    const a = f(s.shape.a);
    const b = f(s.shape.b);
    return { ...s, shape: { ...s.shape, a, b }, pts: shapeOutline(s.shape.kind, a, b).map((q) => [q[0], q[1], 0.5] as Pt), d: shapePath(s.shape.kind, a, b) };
  }
  const pts = s.pts.map((p) => { const q = f([p[0], p[1]]); return [q[0], q[1], p[2]] as Pt; });
  return { ...s, pts, d: strokePath(pts) };
}
