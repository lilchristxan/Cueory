/**
 * The shapes the board draws: line, arrow, rectangle, circle and triangle, each dragged out from one corner to the other.
 * Plain TypeScript with no DOM. A shape keeps its two drag points (a, b); `shapePath` is the SVG path that is drawn and
 * `shapeOutline` is the same outline as a polyline, which the eraser and the selection box test against.
 */

export type ShapeKind = 'line' | 'arrow' | 'rectangle' | 'circle' | 'triangle';
export type LineStyle = 'solid' | 'dashed' | 'dotted';
export type XY = [number, number];

export const SHAPE_KINDS: readonly ShapeKind[] = ['line', 'arrow', 'rectangle', 'circle', 'triangle'];
export const SHAPE_NAMES: Record<ShapeKind, string> = { line: 'Line', arrow: 'Arrow', rectangle: 'Rectangle', circle: 'Circle', triangle: 'Triangle' };
export const LINE_STYLES: readonly LineStyle[] = ['solid', 'dashed', 'dotted'];
export const LINE_STYLE_NAMES: Record<LineStyle, string> = { solid: 'Solid line', dashed: 'Dashed line', dotted: 'Dotted line' };

/** A drag shorter than this (in board pixels, both ways) is a tap, not a shape. */
export const MIN_SHAPE = 4;
const ELLIPSE_STEPS = 48;

const r1 = (n: number) => Math.round(n * 10) / 10;

export function isTinyShape(a: XY, b: XY): boolean {
  return Math.abs(b[0] - a[0]) < MIN_SHAPE && Math.abs(b[1] - a[1]) < MIN_SHAPE;
}

/**
 * Holding Shift keeps a shape regular: a line or arrow snaps to the nearest 45 degrees, the others get equal sides
 * (a square, a circle, an equilateral-looking triangle). Returns the end point to use.
 */
export function constrainEnd(kind: ShapeKind, a: XY, b: XY): XY {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (kind === 'line' || kind === 'arrow') {
    const len = Math.hypot(dx, dy);
    const snapped = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    return [r1(a[0] + Math.cos(snapped) * len), r1(a[1] + Math.sin(snapped) * len)];
  }
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return [r1(a[0] + Math.sign(dx || 1) * side), r1(a[1] + Math.sign(dy || 1) * side)];
}

interface Box { x1: number; y1: number; x2: number; y2: number; cx: number; cy: number }
function boxOf(a: XY, b: XY): Box {
  const x1 = Math.min(a[0], b[0]);
  const x2 = Math.max(a[0], b[0]);
  const y1 = Math.min(a[1], b[1]);
  const y2 = Math.max(a[1], b[1]);
  return { x1, y1, x2, y2, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2 };
}

/** The arrow head: two barbs 45 degrees either side of the line, at the end point. */
function arrowBarbs(a: XY, b: XY): [XY, XY] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const head = Math.min(28, Math.max(10, len * 0.25));
  const back = Math.atan2(a[1] - b[1], a[0] - b[0]);
  const at = (turn: number): XY => [r1(b[0] + Math.cos(back + turn) * head), r1(b[1] + Math.sin(back + turn) * head)];
  return [at(Math.PI / 4), at(-Math.PI / 4)];
}

/** The outline as points: closed shapes repeat the first point at the end. */
export function shapeOutline(kind: ShapeKind, a: XY, b: XY): XY[] {
  const { x1, y1, x2, y2, cx, cy } = boxOf(a, b);
  switch (kind) {
    case 'line': return [a, b];
    case 'arrow': {
      const [l, r] = arrowBarbs(a, b);
      return [a, b, l, b, r];
    }
    case 'rectangle': return [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]];
    case 'triangle': return [[r1(cx), y1], [x2, y2], [x1, y2], [r1(cx), y1]];
    case 'circle': {
      const out: XY[] = [];
      for (let i = 0; i <= ELLIPSE_STEPS; i += 1) {
        const t = (i / ELLIPSE_STEPS) * Math.PI * 2;
        out.push([r1(cx + ((x2 - x1) / 2) * Math.cos(t)), r1(cy + ((y2 - y1) / 2) * Math.sin(t))]);
      }
      return out;
    }
  }
}

/** The SVG path (the `d` attribute) that draws the shape. */
export function shapePath(kind: ShapeKind, a: XY, b: XY): string {
  const { x1, y1, x2, y2, cx, cy } = boxOf(a, b);
  switch (kind) {
    case 'line': return `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`;
    case 'arrow': {
      const [l, r] = arrowBarbs(a, b);
      return `M${a[0]} ${a[1]}L${b[0]} ${b[1]}M${l[0]} ${l[1]}L${b[0]} ${b[1]}L${r[0]} ${r[1]}`;
    }
    case 'rectangle': return `M${x1} ${y1}H${x2}V${y2}H${x1}Z`;
    case 'triangle': return `M${r1(cx)} ${y1}L${x2} ${y2}L${x1} ${y2}Z`;
    case 'circle': {
      const rx = r1((x2 - x1) / 2);
      const ry = r1((y2 - y1) / 2);
      return `M${r1(cx - rx)} ${r1(cy)}A${rx} ${ry} 0 1 0 ${r1(cx + rx)} ${r1(cy)}A${rx} ${ry} 0 1 0 ${r1(cx - rx)} ${r1(cy)}Z`;
    }
  }
}
