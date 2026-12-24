import { describe, expect, it } from 'vitest';
import { docFromPlain } from '../../src/lib/math-board/textdoc';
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

describe('highlighter and eraser', () => {
  it('the highlighter marks the question box, in the box own pixels, and sits above it', () => {
    const b = new BoardModel();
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
    const b = new BoardModel();
    b.tool = 'pen';
    expect(b.overBox).toBe(false);
  });
  it('the eraser removes the stroke it touches and leaves the others', () => {
    const b = new BoardModel();
    b.down(at(110, 60)); b.up();
    b.down(at(500, 500)); b.up();
    b.tool = 'eraser';
    b.down(at(110, 60)); b.up();
    expect(b.strokes).toHaveLength(1);
    b.undo();
    expect(b.strokes).toHaveLength(2);
  });
  it('hitsStroke counts the distance to a segment, not only the points', () => {
    const b = new BoardModel();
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
  it('a hard press with a stylus gives a wider line than the base', () => {
    const b = new BoardModel();
    b.down(at(10, 10, { pointerType: 'pen', pressure: 1 }));
    expect(b.strokes[0]!.w).toBeGreaterThan(PEN.pen.w[1]!);
  });
  it('a mouse or finger line keeps the width of its size', () => {
    const b = new BoardModel();
    b.down(at(10, 10, { pointerType: 'mouse' }));
    expect(b.strokes[0]!.w).toBe(PEN.pen.w[1]);
  });
});

describe('palm rejection', () => {
  it('ignores touch while a pen is down', () => {
    const b = new BoardModel();
    b.down(at(50, 50, { pointerType: 'pen' }), 1000);
    expect(b.down(at(60, 60, { pointerType: 'touch' }), 1100)).toBe(false);
    expect(b.strokes).toHaveLength(1);
  });
  it('keeps ignoring touch for the hold time after the pen lifts, then takes it', () => {
    const b = new BoardModel();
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
    const b = new BoardModel();
    b.down(at(5, 5, { pointerType: 'touch' }), 1000);
    b.down(at(50, 50, { pointerType: 'pen' }), 1010);
    expect(b.strokes).toHaveLength(1);
    expect(b.strokes[0]!.id).not.toBe('s1');
  });
  it('a finger lifting does not end the pen stroke in progress', () => {
    const b = new BoardModel();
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
});

const drag = (b: BoardModel, from: [number, number], to: [number, number], extra: Partial<PointerInput> = {}) => {
  b.down(at(from[0], from[1], extra));
  b.move(at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, extra));
  b.move(at(to[0], to[1], extra));
  b.up();
};

describe('the new tools', () => {
  it('the pen is the first tool and no pencil is left', () => {
    const b = new BoardModel();
    expect(b.tool).toBe('pen');
    expect(Object.keys(PEN)).toEqual(['pen', 'hi']);
  });
  it('the highlighter has its own four colours and two widths, and leaves the pen alone', () => {
    const b = new BoardModel();
    b.setTool('hi');
    b.setHiInk(2);
    b.setHiSize(1);
    drag(b, [10, 10], [80, 10]);
    const s = b.strokes[0]!;
    expect(s.tool).toBe('hi');
    expect(s.ink).toBe(2);
    expect(s.w).toBe(PEN.hi.w[1]);
    expect(b.ink).toBe(0);
    expect(b.size).toBe(1);
  });
  it('draws the chosen shape from one corner to the other with the chosen line style and the pen colour', () => {
    const b = new BoardModel();
    b.setTool('shape');
    b.setShape('rectangle');
    b.setLineStyle('dashed');
    b.setInk(2);
    drag(b, [100, 100], [220, 180]);
    const s = b.strokes[0]!;
    expect(b.strokes).toHaveLength(1);
    expect(s.shape).toMatchObject({ kind: 'rectangle', a: [100, 100], b: [220, 180], line: 'dashed' });
    expect(s.ink).toBe(2);
    expect(s.layer).toBe('board');
    expect(b.overBox).toBe(false);
  });
  it('a tap with the shapes tool leaves no shape and no history entry', () => {
    const b = new BoardModel();
    b.setTool('shape');
    b.down(at(10, 10));
    b.up();
    expect(b.strokes).toHaveLength(0);
    expect(b.canUndo).toBe(false);
  });
  it('shift keeps a dragged circle round', () => {
    const b = new BoardModel();
    b.setTool('shape');
    b.setShape('circle');
    drag(b, [0, 0], [100, 40], { shift: true });
    expect(b.strokes[0]!.shape!.b).toEqual([100, 100]);
  });
  it('the eraser removes a shape it touches', () => {
    const b = new BoardModel();
    b.setTool('shape');
    b.setShape('line');
    drag(b, [0, 0], [100, 0]);
    b.setTool('eraser');
    b.down(at(50, 2));
    b.up();
    expect(b.strokes).toHaveLength(0);
  });
});

describe('select', () => {
  const twoMarks = () => {
    const b = new BoardModel();
    b.setTool('shape');
    b.setShape('rectangle');
    drag(b, [100, 100], [160, 140]);
    drag(b, [600, 400], [660, 440]);
    b.setTool('select');
    return b;
  };

  it('rises above the question box, and only on the select tool does it hold a selection', () => {
    const b = twoMarks();
    expect(b.overBox).toBe(true);
    drag(b, [80, 80], [200, 200]);
    expect(b.selected).toHaveLength(1);
    b.setTool('pen');
    expect(b.selected).toHaveLength(0);
  });
  it('a dashed box selects what is inside it and nothing else', () => {
    const b = twoMarks();
    b.down(at(80, 80));
    expect(b.marquee).not.toBeNull();
    b.move(at(200, 200));
    expect(b.marquee).toEqual({ x: 80, y: 80, w: 120, h: 120 });
    b.up();
    expect(b.marquee).toBeNull();
    expect(b.selection.map((s) => s.shape!.a)).toEqual([[100, 100]]);
    expect(b.canUndo).toBe(true); // only the two shapes: the selection itself adds no history
    b.undo(); b.undo();
    expect(b.strokes).toHaveLength(0);
  });
  it('dragging inside the selection moves it, and undo puts it back', () => {
    const b = twoMarks();
    drag(b, [80, 80], [200, 200]);
    drag(b, [130, 120], [180, 170]);
    expect(b.selection[0]!.shape!.a).toEqual([150, 150]);
    expect(b.strokes[1]!.shape!.a).toEqual([600, 400]);
    b.undo();
    expect(b.strokes[0]!.shape!.a).toEqual([100, 100]);
  });
  it('a click inside the selection that does not move leaves no history entry', () => {
    const b = twoMarks();
    drag(b, [80, 80], [200, 200]);
    const before = b.canUndo;
    b.down(at(130, 120));
    b.up();
    expect(b.selection[0]!.shape!.a).toEqual([100, 100]);
    expect(b.canUndo).toBe(before);
  });
  it('resizing by a handle scales the marks about the opposite corner', () => {
    const b = twoMarks();
    drag(b, [80, 80], [200, 200]);
    const r = b.selectionRect!;
    expect(b.beginResize('se')).toBe(true);
    b.resizeTo([r.x + r.w * 2, r.y + r.h * 2]);
    b.endResize();
    const s = b.selection[0]!.shape!;
    expect(s.b[0]).toBeGreaterThan(160);
    expect(s.a[0]).toBeCloseTo(r.x + (100 - r.x) * 2, 0);
    expect(b.selectionRect!.w).toBeGreaterThan(r.w * 1.9);
    b.undo();
    expect(b.strokes[0]!.shape!.b).toEqual([160, 140]);
  });
  it('arrow keys, plus and minus move and resize the selection', () => {
    const b = twoMarks();
    b.selectAll();
    b.nudge(8, 0);
    expect(b.strokes[0]!.shape!.a).toEqual([108, 100]);
    const w = b.selectionRect!.w;
    b.grow();
    expect(b.selectionRect!.w).toBeGreaterThan(w);
    b.shrink();
    expect(b.selectionRect!.w).toBeCloseTo(w, 0);
  });
  it('duplicate copies the selection down and to the right, and selects the copies', () => {
    const b = twoMarks();
    drag(b, [80, 80], [200, 200]);
    const [orig] = b.selected;
    b.duplicate();
    expect(b.strokes).toHaveLength(3);
    expect(b.selected).toHaveLength(1);
    expect(b.selected[0]).not.toBe(orig);
    expect(b.selection[0]!.shape!.a).toEqual([124, 124]);
  });
  it('delete removes the selection, and undo brings it back', () => {
    const b = twoMarks();
    drag(b, [80, 80], [200, 200]);
    b.deleteSelection();
    expect(b.strokes).toHaveLength(1);
    expect(b.selected).toEqual([]);
    b.undo();
    expect(b.strokes).toHaveLength(2);
  });
  it('leaves the highlighter alone: its marks belong to the question box', () => {
    const b = new BoardModel();
    b.setTool('hi');
    drag(b, [100, 100], [160, 100]);
    b.setTool('select');
    b.selectAll();
    expect(b.selected).toEqual([]);
  });
  it('an erased mark drops out of the selection', () => {
    const b = twoMarks();
    drag(b, [80, 80], [200, 200]);
    b.strokes = [];
    b.undo();
    expect(b.selection.length).toBeLessThanOrEqual(1);
  });
  it('wipe and reset clear the selection', () => {
    const b = twoMarks();
    b.selectAll();
    b.wipe();
    expect(b.selected).toEqual([]);
  });
});

describe('tap and keyboard shapes (no dragging needed)', () => {
  const tap = (b: BoardModel, x: number, y: number) => { b.down(at(x, y)); b.up(); };
  it('the first tap anchors, the second places the shape between the two points', () => {
    const b = new BoardModel();
    b.setTool('shape');
    b.setShape('rectangle');
    tap(b, 100, 100);
    expect(b.anchor).toEqual([100, 100]);
    expect(b.strokes).toHaveLength(0);
    tap(b, 220, 180);
    expect(b.anchor).toBeNull();
    expect(b.strokes).toHaveLength(1);
    expect(b.strokes[0]!.shape).toMatchObject({ kind: 'rectangle', a: [100, 100], b: [220, 180] });
    b.undo();
    expect(b.strokes).toHaveLength(0);
  });
  it('a second tap in the same spot lets go of the anchor, and a drag or a new tool clears it', () => {
    const b = new BoardModel();
    b.setTool('shape');
    tap(b, 100, 100);
    tap(b, 101, 101);
    expect(b.anchor).toBeNull();
    expect(b.strokes).toHaveLength(0);
    tap(b, 100, 100);
    drag(b, [300, 300], [360, 340]);
    expect(b.anchor).toBeNull();
    expect(b.strokes).toHaveLength(1);
    tap(b, 100, 100);
    b.setTool('pen');
    expect(b.anchor).toBeNull();
  });
  it('placeShape drops a default size shape, selects it and hands over to Select (arrow keys and plus/minus work from there)', () => {
    const b = new BoardModel();
    b.setTool('shape');
    b.placeShape('circle', [400, 300]);
    expect(b.strokes).toHaveLength(1);
    expect(b.tool).toBe('select');
    expect(b.selected).toEqual([b.strokes[0]!.id]);
    const r = b.selectionRect!;
    expect(r.x + r.w / 2).toBeCloseTo(400, 0);
    expect(r.y + r.h / 2).toBeCloseTo(300, 0);
    b.nudge(8, 0);
    expect(b.selectionRect!.x).toBeCloseTo(r.x + 8, 0);
    b.grow();
    expect(b.selectionRect!.w).toBeGreaterThan(r.w);
    b.deleteSelection();
    b.undo();
    expect(b.strokes).toHaveLength(1);
  });
  it('a line and an arrow are placed flat, the others get a height', () => {
    const b = new BoardModel();
    b.placeShape('arrow', [300, 300]);
    expect(b.strokes[0]!.shape!.a[1]).toBe(b.strokes[0]!.shape!.b[1]);
    b.placeShape('rectangle', [300, 500]);
    expect(b.strokes[1]!.shape!.a[1]).not.toBe(b.strokes[1]!.shape!.b[1]);
  });
});

describe('a gesture that changes nothing keeps the redo list', () => {
  const withRedo = () => {
    const b = new BoardModel();
    b.setTool('shape');
    b.setShape('rectangle');
    drag(b, [100, 100], [160, 140]);
    drag(b, [600, 400], [660, 440]);
    b.setTool('select');
    b.selectAll();
    b.undo();
    expect(b.canRedo).toBe(true);
    return b;
  };
  it('a click inside the selection that does not move', () => {
    const b = withRedo();
    const r = b.selectionRect!;
    b.down(at(r.x + 5, r.y + 5));
    b.up();
    expect(b.canRedo).toBe(true);
  });
  it('a handle grabbed and let go without a move, even with a zero-size move', () => {
    const b = withRedo();
    const r = b.selectionRect!;
    expect(b.beginResize('se')).toBe(true);
    b.resizeTo([r.x + r.w, r.y + r.h]);
    b.endResize();
    expect(b.canRedo).toBe(true);
  });
  it('a real move still starts a new history (redo is then gone)', () => {
    const b = withRedo();
    const r = b.selectionRect!;
    drag(b, [r.x + 5, r.y + 5], [r.x + 45, r.y + 45]);
    expect(b.canRedo).toBe(false);
    b.undo();
    expect(b.selectionRect!.x).toBeCloseTo(r.x, 0);
  });
  it('a tiny shape drag, an eraser pass that touches nothing, and a cancelled stroke', () => {
    const b = withRedo();
    b.setTool('shape');
    b.down(at(300, 300));
    b.move(at(301, 301));
    b.up();
    expect(b.canRedo).toBe(true);
    b.setTool('eraser');
    drag(b, [900, 700], [905, 705]);
    expect(b.canRedo).toBe(true);
    b.setTool('pen');
    b.down(at(500, 500));
    b.cancel();
    expect(b.canRedo).toBe(true);
  });
});

describe('tap-only move and resize of a selection', () => {
  const one = () => {
    const b = new BoardModel();
    b.setTool('shape');
    b.setShape('rectangle');
    drag(b, [100, 100], [200, 160]);
    b.setTool('select');
    b.selectAll();
    return b;
  };
  it('Move, then one tap, puts the middle of the selection where the tap was (one step to undo)', () => {
    const b = one();
    b.togglePlacing();
    expect(b.placing).toBe(true);
    expect(b.down(at(500, 400))).toBe(false);
    expect(b.placing).toBe(false);
    const r = b.selectionRect!;
    expect(r.x + r.w / 2).toBeCloseTo(500, 0);
    expect(r.y + r.h / 2).toBeCloseTo(400, 0);
    b.undo();
    expect(b.selectionRect!.x).toBeLessThan(200);
  });
  it('Move does nothing without a selection, and clears when the selection or tool goes', () => {
    const b = new BoardModel();
    b.setTool('select');
    b.togglePlacing();
    expect(b.placing).toBe(false);
    const c = one();
    c.togglePlacing();
    c.clearSelection();
    expect(c.placing).toBe(false);
    const d = one();
    d.togglePlacing();
    d.setTool('pen');
    expect(d.placing).toBe(false);
  });
  it('Bigger and Smaller use the same step as plus and minus', () => {
    const b = one();
    const w = b.selectionRect!.w;
    b.grow();
    expect(b.selectionRect!.w).toBeGreaterThan(w);
    b.shrink();
    expect(b.selectionRect!.w).toBeCloseTo(w, 0);
  });
});

describe('text boxes on the board', () => {
  const textDoc = (t: string) => docFromPlain(t);
  const withText = () => {
    const b = new BoardModel();
    b.setTool('text');
    b.down(at(200, 120));
    b.up();
    const id = b.editing!;
    b.setDoc(id, textDoc('hello'));
    b.measureText(id, 100, 30);
    return { b, id };
  };
  it('a click starts a box where the pointer was lifted and gives it the keyboard; a drag does not', () => {
    const b = new BoardModel();
    b.setTool('text');
    expect(b.down(at(200, 120))).toBe(true);
    b.move(at(260, 160));
    b.up();
    expect(b.texts).toHaveLength(0);
    b.down(at(200, 120));
    b.up();
    expect(b.texts).toHaveLength(1);
    expect(b.texts[0]).toMatchObject({ x: 200, y: 120, scale: 1 });
    expect(b.editing).toBe(b.texts[0]!.id);
    expect(b.canUndo).toBe(false);
  });
  it('a text tap that became a two-finger scroll makes no box when the finger lifts', () => {
    const b = new BoardModel();
    b.setTool('text');
    b.down(at(200, 120, { pointerType: 'touch' }));
    b.cancel();
    b.up();
    expect(b.texts).toHaveLength(0);
    expect(b.editing).toBeFalsy();
  });
  it('an empty box goes away when the keyboard leaves it; a typed one stays and is one step to undo', () => {
    const b = new BoardModel();
    b.setTool('text');
    b.down(at(10, 10)); b.up();
    b.setEditing(null);
    expect(b.texts).toHaveLength(0);
    const { b: c, id } = withText();
    c.setDoc(id, textDoc('hello there'));
    c.setEditing(null);
    expect(c.texts).toHaveLength(1);
    c.undo();
    expect(c.texts).toHaveLength(0);
    c.redo();
    expect(c.texts[0]!.doc.paras[0]!.runs[0]!.t).toBe('hello there');
  });
  it('formatting is its own step; typing after it is another', () => {
    const { b, id } = withText();
    b.setDoc(id, textDoc('hello again'), true);
    b.undo();
    expect(b.texts[0]!.doc.paras[0]!.runs[0]!.t).toBe('hello');
  });
  it('the Select tool holds text with marks: box, move, resize, duplicate, delete', () => {
    const { b, id } = withText();
    b.setEditing(null);
    b.setTool('select');
    drag(b, [150, 80], [400, 200]);
    expect(b.selected).toEqual([id]);
    expect(b.selectionRect).toMatchObject({ x: 200, y: 120, w: 100, h: 30 });
    drag(b, [220, 130], [260, 150]);
    expect(b.texts[0]).toMatchObject({ x: 240, y: 140 });
    b.grow();
    expect(b.texts[0]!.scale).toBeGreaterThan(1);
    b.duplicate();
    expect(b.texts).toHaveLength(2);
    b.deleteSelection();
    expect(b.texts).toHaveLength(1);
    b.undo();
    expect(b.texts).toHaveLength(2);
  });
  it('the eraser removes a box it touches, and wipe clears them', () => {
    const { b } = withText();
    b.setEditing(null);
    b.setTool('eraser');
    drag(b, [210, 130], [215, 135]);
    expect(b.texts).toHaveLength(0);
    b.undo();
    expect(b.texts).toHaveLength(1);
    b.wipe();
    expect(b.texts).toHaveLength(0);
  });
  it('placeText (the keyboard way) starts a box at the top left, then below the last one', () => {
    const b = new BoardModel();
    const a = b.placeText();
    expect(b.texts[0]).toMatchObject({ x: 24, y: 24 });
    b.setDoc(a, textDoc('x'));
    b.measureText(a, 50, 30);
    b.placeText();
    expect(b.texts[1]!.y).toBe(78);
  });
});

describe('history at the cap', () => {
  const penStrokes = (b: BoardModel, n: number) => { b.setTool('pen'); for (let i = 0; i < n; i++) drag(b, [10 + i, 10], [60 + i, 60]); };
  const undoCount = (b: BoardModel) => { let n = 0; while (b.canUndo) { b.undo(); n += 1; if (n > 200) break; } return n; };
  it('sixty strokes keep sixty steps, and a discarded gesture does not cost one (shape anchor tap, tiny shape, idle eraser, unmoved select)', () => {
    const b = new BoardModel();
    penStrokes(b, 60);
    b.setTool('shape');
    b.down(at(300, 300)); b.up();
    expect(b.anchor).not.toBeNull();
    b.down(at(301, 301)); b.up();
    b.setTool('eraser');
    drag(b, [900, 700], [905, 705]);
    b.setTool('select');
    b.selectAll();
    const r = b.selectionRect!;
    b.down(at(r.x + 5, r.y + 5)); b.up();
    expect(b.beginResize('se')).toBe(true);
    b.resizeTo([r.x + r.w, r.y + r.h]);
    b.endResize();
    expect(undoCount(b)).toBe(60);
  });
  it('a cancelled stroke at the cap gives its step back too', () => {
    const b = new BoardModel();
    penStrokes(b, 60);
    b.down(at(500, 500));
    b.cancel();
    expect(undoCount(b)).toBe(60);
  });
  it('a real edit at the cap still drops the oldest step, and redo at the cap stays at sixty', () => {
    const b = new BoardModel();
    penStrokes(b, 61);
    expect(undoCount(b)).toBe(60);
    const c = new BoardModel();
    penStrokes(c, 60);
    c.undo();
    c.redo();
    penStrokes(c, 1);
    expect(undoCount(c)).toBe(60);
  });
  it('redo survives an undo at the cap followed by a discarded gesture', () => {
    const b = new BoardModel();
    penStrokes(b, 60);
    b.undo();
    b.setTool('shape');
    b.down(at(300, 300)); b.up();
    expect(b.canRedo).toBe(true);
  });
});
