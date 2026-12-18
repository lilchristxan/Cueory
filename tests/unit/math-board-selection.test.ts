import { describe, expect, it } from 'vitest';
import {
  DUPLICATE_OFFSET, HANDLES, MIN_SIDE, NUDGE, NUDGE_BIG, containsPoint, freeSpot, handlePoint, nudgeFor, placeChip, oppositeHandle, rectOf, rectsOverlap, resizeRect, scalePoint, unionRect,
} from '../../src/lib/math-board/selection';

const box = { x: 100, y: 100, w: 200, h: 100 };

describe('selection geometry', () => {
  it('has eight handles, each across from another', () => {
    expect(HANDLES).toHaveLength(8);
    for (const h of HANDLES) expect(oppositeHandle(oppositeHandle(h))).toBe(h);
    expect(oppositeHandle('nw')).toBe('se');
    expect(oppositeHandle('n')).toBe('s');
    expect(oppositeHandle('e')).toBe('w');
  });
  it('places handles on the corners and edge middles', () => {
    expect(handlePoint('nw', box)).toEqual([100, 100]);
    expect(handlePoint('se', box)).toEqual([300, 200]);
    expect(handlePoint('n', box)).toEqual([200, 100]);
    expect(handlePoint('w', box)).toEqual([100, 150]);
  });
  it('makes a box from two corners in any direction, and tests overlap and containment', () => {
    expect(rectOf([50, 80], [10, 20])).toEqual({ x: 10, y: 20, w: 40, h: 60 });
    expect(rectsOverlap(box, { x: 290, y: 190, w: 50, h: 50 })).toBe(true);
    expect(rectsOverlap(box, { x: 320, y: 100, w: 50, h: 50 })).toBe(false);
    expect(containsPoint(box, [150, 150])).toBe(true);
    expect(containsPoint(box, [50, 150])).toBe(false);
    expect(unionRect([box, { x: 0, y: 0, w: 10, h: 10 }])).toEqual({ x: 0, y: 0, w: 300, h: 200 });
    expect(unionRect([])).toBeNull();
  });
  it('a corner handle scales evenly about the opposite corner', () => {
    const r = resizeRect('se', box, [500, 200]);
    expect(r.anchor).toEqual([100, 100]);
    expect(r.sx).toBe(r.sy);
    expect(r.sx).toBe(2);
    expect(r.rect).toEqual({ x: 100, y: 100, w: 400, h: 200 });
  });
  it('the top left corner keeps the bottom right corner still', () => {
    const r = resizeRect('nw', box, [200, 150]);
    expect(r.rect.x + r.rect.w).toBe(300);
    expect(r.rect.y + r.rect.h).toBe(200);
    expect(r.sx).toBe(0.5);
  });
  it('an edge handle stretches one way only', () => {
    const r = resizeRect('e', box, [400, 999]);
    expect(r.sx).toBe(1.5);
    expect(r.sy).toBe(1);
    expect(r.rect.h).toBe(100);
  });
  it('never gets smaller than the minimum, and never flips', () => {
    const r = resizeRect('se', box, [0, 0]);
    expect(r.rect.w).toBeGreaterThanOrEqual(MIN_SIDE - 0.1);
    expect(r.rect.h).toBeGreaterThanOrEqual(MIN_SIDE - 0.1);
    expect(r.sx).toBeGreaterThan(0);
  });
  it('scales a point about an anchor', () => {
    expect(scalePoint([200, 200], [100, 100], 2, 0.5)).toEqual([300, 150]);
  });
  it('arrow keys nudge, and Shift makes the step bigger', () => {
    expect(nudgeFor('ArrowLeft', false)).toEqual([-NUDGE, 0]);
    expect(nudgeFor('ArrowDown', true)).toEqual([0, NUDGE_BIG]);
    expect(nudgeFor('a', false)).toBeNull();
    expect(DUPLICATE_OFFSET).toBeGreaterThan(0);
  });
});

describe('freeSpot', () => {
  const pad = { w: 1000, h: 600 };
  const size = { w: 120, h: 80 };
  it('is the centre when nothing is in the way', () => {
    expect(freeSpot(pad, size, [])).toEqual([500, 300]);
  });
  it('moves clear of the question box and the open tools bar, and stays on the board', () => {
    const avoid = [{ x: 150, y: 80, w: 700, h: 300 }, { x: 16, y: 112, w: 100, h: 400 }];
    const [cx, cy] = freeSpot(pad, size, avoid);
    const r = { x: cx - 60, y: cy - 40, w: 120, h: 80 };
    for (const a of avoid) expect(rectsOverlap(r, a)).toBe(false);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(pad.w);
    expect(r.y + r.h).toBeLessThanOrEqual(pad.h);
  });
  it('falls back to the centre when there is no room at all', () => {
    expect(freeSpot(pad, size, [{ x: 0, y: 0, w: 1000, h: 600 }])).toEqual([500, 300]);
  });
});

describe('placeChip: the selection action bar stays on the board', () => {
  const chip = { w: 270, h: 58 };
  const cases: Array<{ name: string; board: { w: number; h: number } }> = [
    { name: 'phone 390', board: { w: 390, h: 900 } },
    { name: 'tablet 820', board: { w: 820, h: 1040 } },
    { name: 'desktop 1440', board: { w: 1440, h: 760 } },
  ];
  // The open tools bar: left column of the board on desktop, a bottom-left bar on a phone.
  const toolsFor = (name: string) => (name.startsWith('phone') ? { x: 12, y: 560, w: 130, h: 300 } : { x: 16, y: 112, w: 150, h: 460 });
  const rects = (b: { w: number; h: number }) => [
    { x: 70, y: 300, w: 40, h: 30 }, // near the left edge
    { x: b.w - 60, y: 300, w: 40, h: 30 }, // near the right edge
    { x: b.w / 2, y: 20, w: 60, h: 40 }, // near the top
    { x: b.w / 2, y: b.h - 60, w: 60, h: 40 }, // near the bottom
    { x: 70, y: 600, w: 40, h: 30 }, // beside the tools bar
    { x: 20, y: 140, w: b.w - 40, h: 400 }, // everything selected
  ];
  for (const c of cases) {
    for (const open of [false, true]) {
      it(`${c.name}, tools ${open ? 'open' : 'closed'}: always fully inside the board, and clear of the tools when anything is`, () => {
        const tools = open ? toolsFor(c.name) : null;
        for (const sel of rects(c.board)) {
          const p = placeChip(sel, c.board, chip, tools);
          expect(p.left, JSON.stringify(sel)).toBeGreaterThanOrEqual(8);
          expect(p.left + chip.w, JSON.stringify(sel)).toBeLessThanOrEqual(c.board.w - 8);
          if (tools) {
            const r = { x: p.left, y: p.top, w: chip.w, h: chip.h };
            // Clear of the tools bar unless no placement could be (a phone is too narrow beside the bar and too short above and below it).
            const clear = !rectsOverlap(r, tools);
            const anyClear = [true, false].some((above) => { const top = above ? sel.y - 66 : sel.y + sel.h + 14; return top >= 0 && top + chip.h <= c.board.h && (top + chip.h <= tools.y || top >= tools.y + tools.h || tools.x + tools.w + 8 + chip.w <= c.board.w - 8); });
            if (anyClear) expect(clear, `${c.name} ${JSON.stringify(sel)}`).toBe(true);
          }
        }
      });
    }
  }
  it('prefers above, goes below near the top, lines up with the right side', () => {
    const board = { w: 1440, h: 760 };
    expect(placeChip({ x: 500, y: 300, w: 100, h: 60 }, board, chip, null)).toEqual({ above: true, left: 330, top: 234 });
    expect(placeChip({ x: 500, y: 20, w: 100, h: 60 }, board, chip, null).above).toBe(false);
  });
  it('a phone with the tools bar beside the selection goes above or below it instead of off the board', () => {
    const board = { w: 390, h: 900 };
    const tools = { x: 12, y: 560, w: 130, h: 300 };
    const p = placeChip({ x: 70, y: 620, w: 40, h: 30 }, board, chip, tools);
    expect(p.left + chip.w).toBeLessThanOrEqual(382);
    expect(rectsOverlap({ x: p.left, y: p.top, w: chip.w, h: chip.h }, tools)).toBe(false);
  });
});
