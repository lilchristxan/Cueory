import { describe, expect, it } from 'vitest';
import { teaDiagram } from '../../src/islands/diagramsample';
import type { Shape } from '../../src/islands/diagram';
import { borderPoint, bounds, clampZoom, containsPoint, drawLink, fitView, routePoints, shapeAt, snap, toWorld, zoomAt } from '../../src/islands/diagramgeometry';

const box = (id: string, x: number, y: number, w = 176, h = 64, kind: Shape['kind'] = 'rounded'): Shape => ({ id, kind, x, y, w, h, text: id });
const tea = teaDiagram();
const get = (id: string) => tea.shapes.find((s) => s.id === id)!;

describe('hit testing', () => {
  it('uses the real outline of a diamond and a circle', () => {
    const diamond = box('d', 0, 0, 200, 136, 'diamond');
    expect(containsPoint(diamond, { x: 100, y: 68 })).toBe(true);
    expect(containsPoint(diamond, { x: 5, y: 5 })).toBe(false);
    const circle = box('c', 0, 0, 100, 100, 'circle');
    expect(containsPoint(circle, { x: 50, y: 2 })).toBe(true);
    expect(containsPoint(circle, { x: 5, y: 5 })).toBe(false);
  });
  it('picks the shape on top', () => {
    const d = { shapes: [box('a', 0, 0), box('b', 50, 20)], links: [] };
    expect(shapeAt(d, { x: 60, y: 30 })?.id).toBe('b');
    expect(shapeAt(d, { x: 900, y: 900 })).toBeUndefined();
  });
});

describe('routes match the approved Making tea rendering', () => {
  it('runs level between shapes in a row, edge to edge', () => {
    // Fill the kettle (right edge 368) to Boil the water (left edge 456), at the shared middle, y 244.
    expect(routePoints(get('fill'), get('boil'))).toEqual([{ x: 368, y: 244 }, { x: 456, y: 244 }]);
  });
  it('meets the diamond at its point', () => {
    expect(routePoints(get('boil'), get('ready'))).toEqual([{ x: 632, y: 244 }, { x: 720, y: 244 }]);
  });
  it('drops straight down from the diamond to Wait', () => {
    expect(routePoints(get('ready'), get('wait'))).toEqual([{ x: 820, y: 312 }, { x: 820, y: 380 }]);
  });
  it('turns one elbow from Wait back up into Boil', () => {
    expect(routePoints(get('wait'), get('boil'))).toEqual([{ x: 732, y: 412 }, { x: 544, y: 412 }, { x: 544, y: 276 }]);
  });
  it('goes back along the bottom row from Remove to Add milk', () => {
    expect(routePoints(get('remove'), get('milk'))).toEqual([{ x: 1008, y: 580 }, { x: 908, y: 580 }]);
  });
  it('can be forced straight', () => {
    const [a, b] = routePoints(box('a', 0, 0, 100, 100, 'box'), box('b', 300, 300, 100, 100, 'box'), 'straight');
    expect(a).toEqual({ x: 100, y: 100 });
    expect(b).toEqual({ x: 300, y: 300 });
  });
});

describe('drawing a link', () => {
  it('stops the line short of the shape and puts the arrowhead 1 px away', () => {
    const drawn = drawLink(get('fill'), get('boil'), { head: 'filled' });
    // The line ends 5 px before the edge (tip at 1 px, head 4 px long on a 2 px line), as in the rendering.
    expect(drawn.d).toBe('M 368 244 L 451 244');
    expect(drawn.head).toContain('M 455 244');
    expect(drawn.headFilled).toBe(true);
  });
  it('runs right to the edge with no arrowhead', () => {
    const drawn = drawLink(get('fill'), get('boil'), { head: 'none' });
    expect(drawn.d).toBe('M 368 244 L 456 244');
    expect(drawn.head).toBe('');
  });
  it('draws an open head as two strokes', () => {
    const drawn = drawLink(get('fill'), get('boil'), { head: 'open' });
    expect(drawn.headFilled).toBe(false);
    expect(drawn.head.endsWith('Z')).toBe(false);
  });
  it('lands on the border of a circle along the line between centres', () => {
    const p = borderPoint(box('c', 0, 0, 100, 100, 'circle'), { x: 100, y: 50 });
    expect(p.x).toBeCloseTo(100);
    expect(p.y).toBeCloseTo(50);
  });
});

describe('zoom and view', () => {
  it('keeps the point under the pointer still while zooming', () => {
    const v = { x: 40, y: 20, zoom: 1 };
    const at = { x: 300, y: 200 };
    const before = toWorld(at, v);
    const after = toWorld(at, zoomAt(v, 1.5, at));
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });
  it('clamps zoom to 25 to 200 percent', () => {
    expect(clampZoom(9)).toBe(2);
    expect(clampZoom(0.01)).toBe(0.25);
  });
  it('fits a diagram inside the canvas and never zooms in past 100 percent', () => {
    const b = bounds(tea)!;
    const v = fitView(tea, { w: 1376, h: 844 });
    expect(v.zoom).toBeLessThanOrEqual(1);
    expect(b.x * v.zoom + v.x).toBeGreaterThanOrEqual(0);
    expect((b.x + b.w) * v.zoom + v.x).toBeLessThanOrEqual(1376);
    expect(fitView({ shapes: [box('a', 0, 0)], links: [] }, { w: 2000, h: 2000 }).zoom).toBe(1);
    expect(fitView({ shapes: [], links: [] }, { w: 300, h: 300 })).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(fitView(tea, { w: 390, h: 788 }).zoom).toBeLessThan(1);
  });
  it('snaps to the 8 px grid', () => { expect(snap(13)).toBe(16); expect(snap(11)).toBe(8); });
});
