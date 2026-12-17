import { describe, expect, it } from 'vitest';
import {
  boxFromPoints,
  canGroup,
  cardsOf,
  cardWords,
  createHistory,
  defaultPolygon,
  expandToGroups,
  MAX_PICTURE_CHARS,
  MAX_PICTURE_SIDE,
  capPictureSize,
  fitSize,
  groupShapes,
  isFinished,
  makePolygon,
  makeShape,
  makeText,
  maskLook,
  moveShapes,
  pushHistory,
  rate,
  redo,
  removeShapes,
  resizeBox,
  scaleShapes,
  startSession,
  ungroupShapes,
  undo,
  zoomBy,
  type Shape,
} from '../../src/islands/labelit/model';
import { seedShapes } from '../../src/islands/labelit/LabelItApp';

const rect = (id: string, x: number, y: number, w = 0.1, h = 0.1): Shape => makeShape('rect', { x, y, w, h }, id)!;

describe('shapes', () => {
  it('draws a box in any drag direction and keeps it in the picture', () => {
    expect(boxFromPoints({ x: 0.5, y: 0.5 }, { x: 0.2, y: 0.1 })).toEqual({ x: 0.2, y: 0.1, w: 0.3, h: 0.4 });
    expect(boxFromPoints({ x: -1, y: 0.2 }, { x: 2, y: 0.4 })).toMatchObject({ x: 0, w: 1 });
  });

  it('refuses a mask smaller than the minimum', () => {
    expect(makeShape('rect', { x: 0, y: 0, w: 0.005, h: 0.5 }, 'a')).toBeUndefined();
    expect(makeShape('ellipse', { x: 0, y: 0, w: 0.3, h: 0.3 }, 'b')?.kind).toBe('ellipse');
  });

  it('needs three corners that are not on a line for a polygon', () => {
    expect(makePolygon([{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.5 }], 'p')).toBeUndefined();
    expect(makePolygon([{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.1 }, { x: 0.5, y: 0.1 }], 'p')).toBeUndefined();
    const triangle = makePolygon([{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.1 }, { x: 0.3, y: 0.6 }], 'p')!;
    expect(triangle).toMatchObject({ kind: 'polygon', x: 0.1, y: 0.1, w: 0.4, h: 0.5 });
    expect(defaultPolygon({ x: 0.5, y: 0.5 }, 'd').points).toHaveLength(3);
  });

  it('makes a text shape from words and nothing from blanks', () => {
    expect(makeText('  ', { x: 0.1, y: 0.1 }, 't', 1.33)).toBeUndefined();
    expect(makeText('apex', { x: 0.9, y: 0.99 }, 't', 1.33)).toMatchObject({ kind: 'text', text: 'apex' });
    const text = makeText('apex', { x: 0.9, y: 0.99 }, 't', 1.33)!;
    expect(text.x + text.w).toBeLessThanOrEqual(1);
    expect(text.y + text.h).toBeLessThanOrEqual(1);
  });

  it('moves a selection as one piece and stops at the edge', () => {
    const [a, b] = moveShapes([rect('a', 0.1, 0.1), rect('b', 0.8, 0.1)], 0.5, 0.2);
    expect(b!.x + b!.w).toBeCloseTo(1);
    expect(a!.x).toBeCloseTo(0.2);
    expect(a!.y).toBeCloseTo(0.3);
  });

  it('resizes by a handle with a minimum size and keeps polygon corners in step', () => {
    const box = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };
    const wider = resizeBox(box, 'e', 0.1, 0.5);
    expect(wider.w).toBeCloseTo(0.5);
    expect(wider.h).toBeCloseTo(0.4);
    expect(wider.x).toBe(0.2);
    const squeezed = resizeBox(box, 'nw', 0.5, 0.5);
    expect(squeezed.w).toBeCloseTo(0.02);
    expect(squeezed.h).toBeCloseTo(0.02);
    const grown = resizeBox(box, 'se', 5, 5);
    expect(grown.w).toBeCloseTo(0.8);
    expect(grown.h).toBeCloseTo(0.8);
    const poly = makePolygon([{ x: 0.2, y: 0.2 }, { x: 0.6, y: 0.2 }, { x: 0.4, y: 0.6 }], 'p')!;
    const [scaled] = scaleShapes([poly], poly, { x: 0, y: 0, w: 0.8, h: 0.8 });
    const [p0, p1, p2] = scaled!.points!;
    expect(p0).toEqual({ x: 0, y: 0 });
    expect(p1!.x).toBeCloseTo(0.8);
    expect(p2!.x).toBeCloseTo(0.4);
    expect(p2!.y).toBeCloseTo(0.8);
  });
});

describe('cards and groups', () => {
  it('makes one card per mask and none for text', () => {
    const shapes = [rect('a', 0.1, 0.1), makeShape('ellipse', { x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, 'b')!, makeText('note', { x: 0.1, y: 0.8 }, 't', 1)!];
    expect(cardsOf(shapes).map((c) => c.shapeIds)).toEqual([['a'], ['b']]);
    expect(cardWords(1)).toBe('1 card');
    expect(cardWords(0)).toBe('0 cards');
  });

  it('orders cards top to bottom, then left to right', () => {
    const shapes = [rect('low', 0.1, 0.8), rect('right', 0.7, 0.1), rect('left', 0.1, 0.1)];
    expect(cardsOf(shapes).map((c) => c.id)).toEqual(['left', 'right', 'low']);
  });

  it('a group makes one card, and ungrouping gives the cards back', () => {
    const shapes = [rect('a', 0.1, 0.1), rect('b', 0.5, 0.1), rect('c', 0.1, 0.6)];
    const grouped = groupShapes(shapes, ['a', 'b'], 'g1');
    expect(cardsOf(grouped)).toEqual([
      { id: 'g1', shapeIds: ['a', 'b'] },
      { id: 'c', shapeIds: ['c'] },
    ]);
    expect(expandToGroups(grouped, ['a'])).toEqual(['a', 'b']);
    expect(cardsOf(ungroupShapes(grouped, ['b']))).toHaveLength(3);
  });

  it('needs two masks to group, and text never joins a group', () => {
    const text = makeText('note', { x: 0.1, y: 0.8 }, 't', 1)!;
    const shapes = [rect('a', 0.1, 0.1), text];
    expect(canGroup(shapes, ['a'])).toBe(false);
    expect(canGroup(shapes, ['a', 't'])).toBe(false);
    expect(groupShapes(shapes, ['a', 't'], 'g')).toEqual(shapes);
    const three = [rect('a', 0.1, 0.1), rect('b', 0.4, 0.1), text];
    expect(groupShapes(three, ['a', 'b', 't'], 'g').find((s) => s.id === 't')?.group).toBeUndefined();
  });

  it('grouping a whole group with another mask merges them', () => {
    const shapes = groupShapes([rect('a', 0.1, 0.1), rect('b', 0.4, 0.1), rect('c', 0.7, 0.1)], ['a', 'b'], 'g1');
    const merged = groupShapes(shapes, ['a', 'c'], 'g2');
    expect(new Set(merged.map((s) => s.group))).toEqual(new Set(['g2']));
  });

  it('removing a mask dissolves a group left with one', () => {
    const grouped = groupShapes([rect('a', 0.1, 0.1), rect('b', 0.5, 0.1)], ['a', 'b'], 'g1');
    const left = removeShapes(grouped, ['a']);
    expect(left).toHaveLength(1);
    expect(left[0]!.group).toBeUndefined();
  });

  it('turns the built-in picture\'s four boxes into four rectangles in shares of the picture', () => {
    const shapes = seedShapes({
      id: 's',
      image: { src: '/a.svg', alt: 'a', width: 800, height: 600, credit: 'c' },
      labels: [
        { id: 'one', text: 'one', x: 42, y: 5, w: 16, h: 7.5 },
        { id: 'two', text: 'two', x: 5.5, y: 47.5, w: 17, h: 7.5 },
      ],
    });
    expect(shapes[0]).toEqual({ id: 'one', kind: 'rect', x: 0.42, y: 0.05, w: 0.16, h: 0.075 });
    expect(cardsOf(shapes)).toHaveLength(2);
  });
});

describe('undo and redo', () => {
  it('steps back and forward and drops the future on a new change', () => {
    let h = createHistory<number[]>([]);
    h = pushHistory(h, [1]);
    h = pushHistory(h, [1, 2]);
    h = undo(h);
    expect(h.present).toEqual([1]);
    h = redo(h);
    expect(h.present).toEqual([1, 2]);
    h = undo(undo(h));
    expect(h.present).toEqual([]);
    expect(undo(h)).toBe(h);
    h = pushHistory(h, [9]);
    expect(h.future).toEqual([]);
    expect(redo(h)).toBe(h);
  });
});

describe('modes', () => {
  const a = rect('a', 0.1, 0.1);
  const b = rect('b', 0.5, 0.1);
  const text = makeText('note', { x: 0.1, y: 0.8 }, 't', 1)!;
  const card = { id: 'a', shapeIds: ['a'] };

  it('hide all, guess one: the asked mask is a target and the others are plain on the front', () => {
    expect(maskLook(a, card, 'all', 'front', false)).toBe('target');
    expect(maskLook(b, card, 'all', 'front', false)).toBe('plain');
  });

  it('hide one, guess one: only the asked mask is covered on the front', () => {
    expect(maskLook(a, card, 'one', 'front', false)).toBe('target');
    expect(maskLook(b, card, 'one', 'front', false)).toBe('none');
  });

  it('the back outlines the asked mask, and Toggle masks flips the others in both modes', () => {
    expect(maskLook(a, card, 'all', 'back', false)).toBe('outline');
    expect(maskLook(b, card, 'all', 'back', false)).toBe('plain');
    expect(maskLook(b, card, 'all', 'back', true)).toBe('none');
    expect(maskLook(b, card, 'one', 'back', false)).toBe('none');
    expect(maskLook(b, card, 'one', 'back', true)).toBe('plain');
  });

  it('a group covers all its masks together, and text is never a mask', () => {
    const group = { id: 'g', shapeIds: ['a', 'b'] };
    expect(maskLook(a, group, 'one', 'front', false)).toBe('target');
    expect(maskLook(b, group, 'one', 'front', false)).toBe('target');
    expect(maskLook(text, group, 'all', 'front', false)).toBe('none');
  });
});

describe('review session', () => {
  const cards = ['a', 'b', 'c'].map((id) => ({ id, shapeIds: [id] }));

  it('Good and Easy finish a card; Again and Hard bring it back later', () => {
    let s = startSession(cards);
    s = rate(s, 'again');
    expect(s.queue).toEqual(['b', 'c', 'a']);
    s = rate(s, 'hard');
    expect(s.queue).toEqual(['c', 'a', 'b']);
    s = rate(s, 'good');
    expect(s).toMatchObject({ queue: ['a', 'b'], done: 1 });
    s = rate(rate(s, 'easy'), 'good');
    expect(isFinished(s)).toBe(true);
    expect(s.done).toBe(3);
    expect(s.tally).toEqual({ again: 1, hard: 1, good: 2, easy: 1 });
    expect(rate(s, 'good')).toBe(s);
  });

  it('Again on the last card shows it again straight away', () => {
    const s = rate(startSession([cards[0]!]), 'again');
    expect(s.queue).toEqual(['a']);
    expect(s.done).toBe(0);
  });
});

describe('picture fit and zoom', () => {
  it('fits a picture in a box without changing its ratio', () => {
    expect(fitSize(2, 800, 300)).toEqual({ width: 600, height: 300 });
    expect(fitSize(2, 400, 300)).toEqual({ width: 400, height: 200 });
  });

  it('steps zoom through fixed levels and stops at the ends', () => {
    expect(zoomBy(1, 1)).toBe(1.5);
    expect(zoomBy(1, -1)).toBe(0.75);
    expect(zoomBy(3, 1)).toBe(3);
    expect(zoomBy(0.5, -1)).toBe(0.5);
  });

  it('caps uploaded picture dimensions to MAX_PICTURE_SIDE without enlarging smaller images', () => {
    expect(MAX_PICTURE_SIDE).toBe(1280);
    expect(MAX_PICTURE_CHARS).toBe(2_000_000);
    expect(capPictureSize(2560, 1280)).toEqual({ width: 1280, height: 640 });
    expect(capPictureSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(capPictureSize(0, 500)).toEqual({ width: 0, height: 0 });
    expect(capPictureSize(1000, 4000)).toEqual({ width: 320, height: 1280 });
    expect(capPictureSize(5000, 1)).toEqual({ width: 1280, height: 1 });
    expect(capPictureSize(500, 0)).toEqual({ width: 0, height: 0 });
    expect(capPictureSize(-10, 50)).toEqual({ width: 0, height: 0 });
    expect(capPictureSize(Number.NaN, 50)).toEqual({ width: 0, height: 0 });
  });
});
