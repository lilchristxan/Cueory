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
    const b = new BoardModel();
    expect(b.down(at(100, 50))).toBe(true);
    b.move(at(110, 60));
    b.move(at(120, 80));
    b.up();
    expect(b.strokes).toHaveLength(1);
    expect(b.strokes[0]!.pts).toHaveLength(3);
    expect(b.strokes[0]!.layer).toBe('board');
  });
  it('ignores tiny moves so a still hand does not pile up points', () => {
    const b = new BoardModel();
    b.down(at(10, 10));
    b.move(at(10.4, 10.4));
    expect(b.strokes[0]!.pts).toHaveLength(1);
  });
  it('the pointer tool draws nothing', () => {
    const b = new BoardModel();
    b.tool = 'hand';
    expect(b.down(at(5, 5))).toBe(false);
    expect(b.strokes).toHaveLength(0);
  });
  it('undo and redo walk through the strokes, and the history is capped at 60', () => {
    const b = new BoardModel();
    for (let i = 0; i < 70; i += 1) { b.down(at(i, i)); b.up(); }
    expect(b.strokes).toHaveLength(70);
    for (let i = 0; i < 100; i += 1) b.undo();
    expect(b.strokes).toHaveLength(10);
    b.redo();
    expect(b.strokes).toHaveLength(11);
    expect(b.canUndo).toBe(true);
  });
  it('wipe removes the ink, and undo brings it back', () => {
    const b = new BoardModel();
    b.down(at(1, 1)); b.up();
    b.wipe();
    expect(b.strokes).toHaveLength(0);
    b.undo();
    expect(b.strokes).toHaveLength(1);
  });
  it('cancel takes back the stroke in progress (a second finger arrived) and its history entry', () => {
    const b = new BoardModel();
    b.down(at(1, 1, { pointerType: 'touch' })); b.move(at(5, 5, { pointerType: 'touch' }));
    expect(b.strokes).toHaveLength(1);
    b.cancel();
    expect(b.strokes).toHaveLength(0);
    expect(b.active).toBe(false);
    expect(b.canUndo).toBe(false);
  });
  it('reset opens a new question on an empty board with no history', () => {
    const b = new BoardModel();
    b.down(at(1, 1)); b.up();
    b.reset();
    expect(b.strokes).toHaveLength(0);
    expect(b.canUndo).toBe(false);
  });
});
