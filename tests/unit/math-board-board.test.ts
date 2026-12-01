import { describe, expect, it } from 'vitest';
import {
  BoardModel, PALM_HOLD_MS, PalmGuard, PEN, ZOOM_FLOOR, hitsStroke, nextPaper, pressureWidth, strokePath, toLocal, zoomIn, zoomLabel, zoomOut,
  type PointerInput,
} from '../../src/lib/math-board/board';

const at = (x: number, y: number, extra: Partial<PointerInput> = {}): PointerInput => ({ board: [x, y], box: [x, y], ...extra });

describe('stroke path', () => {
  it('turns points into a smoothed quadratic path', () => {
    const d = strokePath([[200, 100, 0.5], [220, 120, 0.5], [240, 160, 0.5]]);
    expect(d.startsWith('M200 100Q')).toBe(true);
  });
  it('draws a dot for a single point', () => {
    expect(strokePath([[5, 5, 0.5]])).toMatch(/^M/);
  });
});

describe('drawing', () => {
  it('draws one stroke from down, move and up', () => {
    const b = new BoardModel({ seed: false });
    expect(b.down(at(100, 50))).toBe(true);
    b.move(at(110, 60));
    b.move(at(120, 80));
    b.up();
    expect(b.strokes).toHaveLength(1);
    expect(b.strokes[0]!.pts).toHaveLength(3);
    expect(b.strokes[0]!.layer).toBe('board');
  });
  it('ignores tiny moves so a still hand does not pile up points', () => {
    const b = new BoardModel({ seed: false });
    b.down(at(10, 10));
    b.move(at(10.4, 10.4));
    expect(b.strokes[0]!.pts).toHaveLength(1);
  });
  it('the pointer tool draws nothing', () => {
    const b = new BoardModel({ seed: false });
    b.tool = 'hand';
    expect(b.down(at(5, 5))).toBe(false);
    expect(b.strokes).toHaveLength(0);
  });
  it('undo and redo walk through the strokes, and the history is capped at 60', () => {
    const b = new BoardModel({ seed: false });
    for (let i = 0; i < 70; i += 1) { b.down(at(i, i)); b.up(); }
    expect(b.strokes).toHaveLength(70);
    for (let i = 0; i < 100; i += 1) b.undo();
    expect(b.strokes).toHaveLength(10);
    b.redo();
    expect(b.strokes).toHaveLength(11);
    expect(b.canUndo).toBe(true);
  });
  it('wipe removes the sample handwriting too, and undo brings it back', () => {
    const b = new BoardModel();
    b.down(at(1, 1)); b.up();
    b.wipe();
    expect(b.strokes).toHaveLength(0);
    expect(b.seed).toBe(false);
    b.undo();
    expect(b.seed).toBe(true);
    expect(b.strokes).toHaveLength(1);
  });
});

describe('highlighter and eraser', () => {
  it('the highlighter marks the question box, in the box own pixels, and sits above it', () => {
    const b = new BoardModel({ seed: false });
    b.tool = 'hi';
    expect(b.overBox).toBe(true);
    b.down({ board: [900, 300], box: [30, 40] });
    b.up();
    expect(b.strokes[0]!.layer).toBe('box');
    expect(b.strokes[0]!.pts[0]!.slice(0, 2)).toEqual([30, 40]);
    expect(b.strokes[0]!.o).toBe(PEN.hi.o);
    expect(b.over).toHaveLength(1);
    expect(b.under).toHaveLength(0);
  });
  it('the pen goes back under the box', () => {
    const b = new BoardModel({ seed: false });
    b.tool = 'pen';
    expect(b.overBox).toBe(false);
  });
  it('the eraser removes the stroke it touches and leaves the others', () => {
    const b = new BoardModel({ seed: false });
    b.down(at(110, 60)); b.up();
    b.down(at(500, 500)); b.up();
    b.tool = 'eraser';
    b.down(at(110, 60)); b.up();
    expect(b.strokes).toHaveLength(1);
    b.undo();
    expect(b.strokes).toHaveLength(2);
  });
  it('hitsStroke counts the distance to a segment, not only the points', () => {
    const b = new BoardModel({ seed: false });
    b.down(at(0, 0)); b.move(at(100, 0)); b.up();
    const s = b.strokes[0]!;
    expect(hitsStroke(s, [50, 3], 5)).toBe(true);
    expect(hitsStroke(s, [50, 40], 5)).toBe(false);
  });
});

describe('pen pressure', () => {
  it('widens with pressure', () => {
    expect(pressureWidth(2.2, 1)).toBeGreaterThan(pressureWidth(2.2, 0.1));
    expect(pressureWidth(2.2, 5)).toBe(pressureWidth(2.2, 1));
    expect(pressureWidth(2.2, -1)).toBe(pressureWidth(2.2, 0));
  });
  it('a hard press with the pencil gives a wider line than the base', () => {
    const b = new BoardModel({ seed: false });
    b.tool = 'pencil';
    b.down(at(10, 10, { pointerType: 'pen', pressure: 1 }));
    expect(b.strokes[0]!.w).toBeGreaterThan(PEN.pencil.w[1]);
  });
});

describe('palm rejection', () => {
  it('ignores touch while a pen is down', () => {
    const b = new BoardModel({ seed: false });
    b.down(at(50, 50, { pointerType: 'pen' }), 1000);
    expect(b.down(at(60, 60, { pointerType: 'touch' }), 1100)).toBe(false);
    expect(b.strokes).toHaveLength(1);
  });
  it('keeps ignoring touch for the hold time after the pen lifts, then takes it', () => {
    const b = new BoardModel({ seed: false });
    b.down(at(50, 50, { pointerType: 'pen' }), 1000);
    b.up({ pointerType: 'pen' }, 2000);
    expect(b.down(at(70, 70, { pointerType: 'touch' }), 2000 + PALM_HOLD_MS - 1)).toBe(false);
    expect(b.down(at(70, 70, { pointerType: 'touch' }), 2000 + PALM_HOLD_MS)).toBe(true);
    expect(b.strokes).toHaveLength(2);
  });
  it('always takes the mouse and the pen', () => {
    const g = new PalmGuard();
    g.penDownAt(0);
    expect(g.accepts('mouse', 10)).toBe(true);
    expect(g.accepts('pen', 10)).toBe(true);
    expect(g.holding).toBe(true);
  });
  it('takes touch when no pen was ever seen', () => {
    expect(new PalmGuard().accepts('touch', 0)).toBe(true);
  });
  it('drops a palm stroke that started just before the pen touched down', () => {
    const b = new BoardModel({ seed: false });
    b.down(at(5, 5, { pointerType: 'touch' }), 1000);
    b.down(at(50, 50, { pointerType: 'pen' }), 1010);
    expect(b.strokes).toHaveLength(1);
    expect(b.strokes[0]!.id).not.toBe('s1');
  });
  it('a finger lifting does not end the pen stroke in progress', () => {
    const b = new BoardModel({ seed: false });
    b.down(at(50, 50, { pointerType: 'pen' }), 1000);
    b.up({ pointerType: 'touch' }, 1010);
    b.move(at(80, 80, { pointerType: 'pen' }), 1020);
    expect(b.strokes[0]!.pts).toHaveLength(2);
  });
});

describe('zoom', () => {
  it('stops at the 70 percent floor and comes back to 100', () => {
    let z = 1;
    for (let i = 0; i < 8; i += 1) z = zoomOut(z);
    expect(z).toBe(ZOOM_FLOOR);
    for (let i = 0; i < 8; i += 1) z = zoomIn(z);
    expect(z).toBe(1);
    expect(zoomLabel(0.85)).toBe('85%');
  });
  it('maps a pointer to the scaled box own pixels', () => {
    expect(toLocal(150, 130, { left: 50, top: 30 }, 0.5)).toEqual([200, 200]);
  });
  it('the model reports when it is zoomed', () => {
    const b = new BoardModel();
    expect(b.zoomed).toBe(false);
    b.zoom = 0.85;
    expect(b.zoomed).toBe(true);
  });
});

describe('paper', () => {
  it('cycles grid, lines, dots, plain and back', () => {
    const seen = new Set<string>();
    let p = nextPaper('grid');
    for (let i = 0; i < 4; i += 1) { seen.add(p); p = nextPaper(p); }
    expect(seen.size).toBe(4);
    expect(nextPaper(nextPaper(nextPaper(nextPaper('grid'))))).toBe('grid');
  });

  it('reset opens a new question on an empty board with no history', () => {
    const b = new BoardModel({ seed: false });
    b.down(at(1, 1)); b.up();
    b.reset();
    expect(b.strokes).toHaveLength(0);
    expect(b.seed).toBe(false);
    expect(b.canUndo).toBe(false);
  });
  it('a new board has no sample handwriting when asked for none', () => {
    expect(new BoardModel({ seed: false }).seed).toBe(false);
  });
});
