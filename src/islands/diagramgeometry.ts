/** Geometry for the organizer: hit tests, where links meet shapes, link routes, and the zoom and pan maths. Pure. */
import type { Diagram, Link, Shape } from './diagram';

export interface Point { x: number; y: number }
export interface View { x: number; y: number; zoom: number }

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.25;
export const GRID = 8;
export const LINK_WIDTH = 2;
export const LESSON_LINK_WIDTH = 3;

export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
export const snap = (n: number, grid = GRID) => Math.round(n / grid) * grid;
export const centre = (s: Shape): Point => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 });
export const toWorld = (p: Point, v: View): Point => ({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom });

/** Zoom by a factor while the screen point `at` stays under the pointer. */
export function zoomAt(v: View, zoom: number, at: Point): View {
  const z = clampZoom(zoom);
  const w = toWorld(at, v);
  return { zoom: z, x: at.x - w.x * z, y: at.y - w.y * z };
}

export function bounds(d: Diagram): { x: number; y: number; w: number; h: number } | null {
  if (d.shapes.length === 0) return null;
  const x1 = Math.min(...d.shapes.map((s) => s.x)), y1 = Math.min(...d.shapes.map((s) => s.y));
  const x2 = Math.max(...d.shapes.map((s) => s.x + s.w)), y2 = Math.max(...d.shapes.map((s) => s.y + s.h));
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** The view that shows the whole diagram with `pad` pixels around it (never zoomed in past 100%). */
export function fitView(d: Diagram, size: { w: number; h: number }, pad = 48): View {
  const b = bounds(d);
  if (!b || size.w <= 0 || size.h <= 0) return { x: 0, y: 0, zoom: 1 };
  const zoom = Math.min(1, clampZoom(Math.min((size.w - pad * 2) / b.w, (size.h - pad * 2) / b.h)));
  return { zoom, x: (size.w - b.w * zoom) / 2 - b.x * zoom, y: (size.h - b.h * zoom) / 2 - b.y * zoom };
}

export function containsPoint(s: Shape, p: Point, slack = 0): boolean {
  const { x, y } = centre(s);
  const rx = s.w / 2 + slack, ry = s.h / 2 + slack;
  const dx = Math.abs(p.x - x), dy = Math.abs(p.y - y);
  if (s.kind === 'circle') return (dx / rx) ** 2 + (dy / ry) ** 2 <= 1;
  if (s.kind === 'diamond') return dx / rx + dy / ry <= 1;
  return dx <= rx && dy <= ry;
}

/** The shape on top at a point (later shapes draw above earlier ones). */
export function shapeAt(d: Diagram, p: Point, slack = 0): Shape | undefined {
  for (let i = d.shapes.length - 1; i >= 0; i--) if (containsPoint(d.shapes[i]!, p, slack)) return d.shapes[i];
  return undefined;
}

/** Where the horizontal line at `y` leaves the shape on the given side (-1 left, 1 right). */
function edgeX(s: Shape, y: number, dir: -1 | 1): number {
  const c = centre(s);
  const t = Math.min(1, Math.abs(y - c.y) / (s.h / 2));
  if (s.kind === 'circle') return c.x + dir * (s.w / 2) * Math.sqrt(1 - t * t);
  if (s.kind === 'diamond') return c.x + dir * (s.w / 2) * (1 - t);
  return c.x + dir * (s.w / 2);
}
function edgeY(s: Shape, x: number, dir: -1 | 1): number {
  const c = centre(s);
  const t = Math.min(1, Math.abs(x - c.x) / (s.w / 2));
  if (s.kind === 'circle') return c.y + dir * (s.h / 2) * Math.sqrt(1 - t * t);
  if (s.kind === 'diamond') return c.y + dir * (s.h / 2) * (1 - t);
  return c.y + dir * (s.h / 2);
}

/** Where a line from the shape's centre towards `to` crosses its outline. */
export function borderPoint(s: Shape, to: Point): Point {
  const c = centre(s);
  const dx = to.x - c.x, dy = to.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const a = s.w / 2, b = s.h / 2;
  let t: number;
  if (s.kind === 'circle') t = 1 / Math.sqrt((dx / a) ** 2 + (dy / b) ** 2);
  else if (s.kind === 'diamond') t = 1 / (Math.abs(dx) / a + Math.abs(dy) / b);
  else t = Math.min(Math.abs(dx) > 0 ? a / Math.abs(dx) : Infinity, Math.abs(dy) > 0 ? b / Math.abs(dy) : Infinity);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

const overlap = (a1: number, a2: number, b1: number, b2: number) => Math.min(a2, b2) - Math.max(a1, b1);

/** The corner points of a link from shape `a` to shape `b`, edge to edge, before any arrowhead gap. */
export function routePoints(a: Shape, b: Shape, route: Link['route'] = 'auto'): Point[] {
  const ca = centre(a), cb = centre(b);
  if (route === 'straight') return [borderPoint(a, cb), borderPoint(b, ca)];
  const xs = overlap(a.x, a.x + a.w, b.x, b.x + b.w);
  const ys = overlap(a.y, a.y + a.h, b.y, b.y + b.h);
  const right = cb.x >= ca.x, down = cb.y >= ca.y;
  // Side by side with their rows lined up: one level line across, at the middle of the shared rows.
  if (xs <= 0 && ys >= Math.min(a.h, b.h) / 2) {
    const y = (Math.max(a.y, b.y) + Math.min(a.y + a.h, b.y + b.h)) / 2;
    return [{ x: edgeX(a, y, right ? 1 : -1), y }, { x: edgeX(b, y, right ? -1 : 1), y }];
  }
  // Stacked with their columns lined up: one plumb line, at the middle of the shared columns.
  if (ys <= 0 && xs >= Math.min(a.w, b.w) / 2) {
    const x = (Math.max(a.x, b.x) + Math.min(a.x + a.w, b.x + b.w)) / 2;
    return [{ x, y: edgeY(a, x, down ? 1 : -1) }, { x, y: edgeY(b, x, down ? -1 : 1) }];
  }
  if (xs > 0 && ys > 0) return [borderPoint(a, cb), borderPoint(b, ca)];
  // One elbow. Leave sideways when the target's column is clear of this shape, otherwise leave up or down.
  if (cb.x < a.x || cb.x > a.x + a.w) {
    return [{ x: edgeX(a, ca.y, right ? 1 : -1), y: ca.y }, { x: cb.x, y: ca.y }, { x: cb.x, y: edgeY(b, cb.x, down ? -1 : 1) }];
  }
  return [{ x: ca.x, y: edgeY(a, ca.x, down ? 1 : -1) }, { x: ca.x, y: cb.y }, { x: edgeX(b, cb.y, right ? -1 : 1), y: cb.y }];
}

export interface DrawnLink {
  /** SVG path data for the line itself, already pulled back so the arrowhead does not poke into the shape. */
  d: string;
  /** The arrowhead as a path (empty when the end is 'none'). */
  head: string;
  headFilled: boolean;
  points: Point[];
  mid: Point;
}

/**
 * The arrowhead is 4 line-widths long and 4 wide, as in the approved renderings: the line stops 2 widths short of the
 * tip and the tip stops 1 px short of the shape.
 */
export function drawLink(a: Shape, b: Shape, link: Pick<Link, 'route' | 'head'>, width = LINK_WIDTH): DrawnLink {
  const pts = routePoints(a, b, link.route).map((p) => ({ ...p }));
  const n = pts.length;
  const end = pts[n - 1]!, prev = pts[n - 2]!;
  const len = Math.hypot(end.x - prev.x, end.y - prev.y) || 1;
  const ux = (end.x - prev.x) / len, uy = (end.y - prev.y) / len;
  const hasHead = link.head !== 'none';
  let head = '';
  if (hasHead) {
    const tip = { x: end.x - ux, y: end.y - uy };
    const stop = { x: tip.x - ux * 2 * width, y: tip.y - uy * 2 * width };
    pts[n - 1] = link.head === 'filled' ? stop : { x: tip.x - ux * width, y: tip.y - uy * width };
    const base = { x: tip.x - ux * 4 * width, y: tip.y - uy * 4 * width };
    const px = -uy * 2 * width, py = ux * 2 * width;
    const f = (v: number) => Math.round(v * 100) / 100;
    head = link.head === 'filled'
      ? `M ${f(tip.x)} ${f(tip.y)} L ${f(base.x + px)} ${f(base.y + py)} L ${f(base.x - px)} ${f(base.y - py)} Z`
      : `M ${f(base.x + px)} ${f(base.y + py)} L ${f(tip.x)} ${f(tip.y)} L ${f(base.x - px)} ${f(base.y - py)}`;
  }
  const f = (v: number) => Math.round(v * 100) / 100;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'} ${f(p.x)} ${f(p.y)}`).join(' ');
  const first = pts[0]!, last = pts[pts.length - 1]!;
  return { d, head, headFilled: link.head === 'filled', points: pts, mid: { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 } };
}

