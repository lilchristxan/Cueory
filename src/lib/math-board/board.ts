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

export type ToolId = 'pen' | 'pencil' | 'hi' | 'eraser' | 'hand';
export type DrawTool = 'pen' | 'pencil' | 'hi';
export type PaperId = 'grid' | 'rule' | 'dot' | 'plain';
export type InkIndex = 0 | 1 | 2;
export type SizeIndex = 0 | 1 | 2;
/** x, y, pressure (0 to 1; 0.5 when the device reports none). */
export type Pt = [number, number, number];

export interface Stroke {
  id: string;
  tool: DrawTool;
  ink: InkIndex;
  /** The width after pressure is applied. */
  w: number;
  /** The width for this tool and size before pressure. */
  base: number;
  o: number;
  layer: 'board' | 'box';
  pts: Pt[];
  d: string;
}

export const PEN: Record<DrawTool, { w: [number, number, number]; o: number }> = {
  pen: { w: [2.2, 3.6, 5.6], o: 1 },
  pencil: { w: [1.3, 2, 3], o: 0.62 },
  hi: { w: [11, 17, 25], o: 0.3 },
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

export interface BoardSnapshot {
  strokes: Stroke[];
  seed: boolean;
}

export interface PointerInput {
  /** Board pixels (relative to the writing surface). */
  board: [number, number];
  /** The same spot in the question box's own unscaled pixels. */
  box: [number, number];
  pressure?: number;
  pointerType?: string;
}

/**
 * The board's whole state. Mutate through its methods; `version` goes up on every visible change so a view can re-render.
 * `seed` is the sample handwriting: it is part of the history, so wipe takes it away and undo brings it back.
 */
export class BoardModel {
  tool: ToolId = 'pen';
  ink: InkIndex = 0;
  size: SizeIndex = 1;
  paper: PaperId = 'grid';
  zoom = 1;
  strokes: Stroke[] = [];
  seed = true;
  version = 0;
  readonly guard = new PalmGuard();

  private hist: BoardSnapshot[] = [];
  private fut: BoardSnapshot[] = [];
  private cur: Stroke | null = null;
  private curPointer: string | null = null;
  private erasing = false;
  private n = 0;

  constructor(opts: { seed?: boolean } = {}) {
    this.seed = opts.seed ?? true;
  }

  private bump() {
    this.version += 1;
  }
  private keep() {
    this.hist.push({ strokes: this.strokes, seed: this.seed });
    if (this.hist.length > MAX_HISTORY) this.hist.shift();
    this.fut = [];
  }

  /** The tool draws on the board (marker, pencil) or the box (highlighter). The pointer tool draws nothing. */
  get drawing(): boolean {
    return this.tool !== 'hand';
  }
  /** The highlighter and eraser rise above the question box; the pointer tool lets the box answer. */
  get overBox(): boolean {
    return this.tool === 'hi' || this.tool === 'eraser';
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
    return this.cur !== null || this.erasing;
  }

  setTool(t: ToolId) { this.tool = t; this.bump(); }
  setInk(i: InkIndex) { this.ink = i; this.bump(); }
  setSize(i: SizeIndex) { this.size = i; this.bump(); }
  setPaper(p: PaperId) { this.paper = p; this.bump(); }
  cyclePaper() { this.paper = nextPaper(this.paper); this.bump(); }
  cycleInk() { this.ink = ((this.ink + 1) % 3) as InkIndex; this.bump(); }
  zoomOut() { this.zoom = zoomOut(this.zoom); this.bump(); }
  zoomIn() { this.zoom = zoomIn(this.zoom); this.bump(); }

  /**
   * A pointer went down on the writing surface. Returns true when it started a stroke or an erase (the view then captures
   * the pointer). Touch is refused while a pen is in use (palm rejection).
   */
  down(inp: PointerInput, now = Date.now()): boolean {
    const type = inp.pointerType ?? 'mouse';
    if (type === 'pen') {
      // A palm that touched first is a stroke we should not keep.
      if (this.guard.penDownAt(now) && this.cur && this.curPointer === 'touch') this.dropCurrent();
    } else if (!this.guard.accepts(type, now)) return false;
    const t = this.tool;
    if (t === 'hand') return false;
    this.keep();
    this.curPointer = type;
    if (t === 'eraser') {
      this.erasing = true;
      this.rub(inp);
      return true;
    }
    const pen = PEN[t];
    const base = pen.w[this.size];
    const pr = type === 'pen' || type === 'touch' ? (inp.pressure && inp.pressure > 0 ? inp.pressure : 0.5) : 0.5;
    const layer = t === 'hi' ? 'box' : 'board';
    const p = layer === 'box' ? inp.box : inp.board;
    const pts: Pt[] = [[p[0], p[1], pr]];
    const s: Stroke = {
      id: `s${(this.n += 1)}`, tool: t, ink: this.ink, base, w: t === 'pencil' ? pressureWidth(base, pr) : base,
      o: pen.o, layer, pts, d: strokePath(pts),
    };
    this.cur = s;
    this.strokes = this.strokes.concat([s]);
    this.bump();
    return true;
  }

  move(inp: PointerInput, now = Date.now()): void {
    const type = inp.pointerType ?? 'mouse';
    if (type === 'pen') this.guard.penSeen(now);
    // A touch that is not the stroke in progress (a palm arriving mid-stroke) is not ours to follow.
    if (type === 'touch' && this.curPointer === 'pen') return;
    if (this.erasing) { this.rub(inp); return; }
    const c = this.cur;
    if (!c) return;
    const p = c.layer === 'box' ? inp.box : inp.board;
    const q = c.pts[c.pts.length - 1]!;
    if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) < 1.5) return;
    const pr = inp.pressure && inp.pressure > 0 ? inp.pressure : 0.5;
    const pts = c.pts.concat([[p[0], p[1], pr] as Pt]);
    let w = c.w;
    if (c.tool === 'pencil') {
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

  up(inp?: { pointerType?: string }, now = Date.now()): void {
    const type = inp?.pointerType;
    if (type === 'pen') this.guard.penUpAt(now);
    // Lifting a finger that was not drawing (rejected touch) must not end the pen's stroke.
    if (type === 'touch' && this.curPointer === 'pen') return;
    this.cur = null;
    this.curPointer = null;
    this.erasing = false;
  }

  private dropCurrent() {
    if (!this.cur) return;
    const id = this.cur.id;
    this.strokes = this.strokes.filter((s) => s.id !== id);
    // The history entry made for the dropped stroke is taken back too.
    this.hist.pop();
    this.cur = null;
    this.curPointer = null;
    this.bump();
  }

  private rub(inp: PointerInput) {
    const r = RUB[this.size];
    const z = this.zoom || 1;
    const kept = this.strokes.filter((k) => !hitsStroke(k, k.layer === 'box' ? inp.box : inp.board, k.layer === 'box' ? r / z : r));
    if (kept.length !== this.strokes.length) {
      this.strokes = kept;
      this.bump();
    }
  }

  undo(): void {
    if (!this.hist.length) return;
    this.fut.push({ strokes: this.strokes, seed: this.seed });
    const h = this.hist.pop()!;
    this.strokes = h.strokes;
    this.seed = h.seed;
    this.bump();
  }
  redo(): void {
    if (!this.fut.length) return;
    this.hist.push({ strokes: this.strokes, seed: this.seed });
    const h = this.fut.pop()!;
    this.strokes = h.strokes;
    this.seed = h.seed;
    this.bump();
  }
  /** A new question: an empty board with no history (the student's ink belongs to one question). */
  reset(): void {
    this.strokes = [];
    this.seed = false;
    this.hist = [];
    this.fut = [];
    this.bump();
  }
  /** Clear every mark, the sample handwriting included. Undo brings it all back. */
  wipe(): void {
    if (!this.strokes.length && !this.seed) return;
    this.keep();
    this.strokes = [];
    this.seed = false;
    this.bump();
  }
}
