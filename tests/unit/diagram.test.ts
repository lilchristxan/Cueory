import { describe, expect, it } from 'vitest';
import {
  addLink, addShape, currentHead, cycleHead, duplicateShape, emptyDiagram, makeShape, moveShape, nextId, outline, parseDiagram,
  removeSelection, reorder, resizeBy, resizeShape, setShapeText, setSwatch, shapeById, toggleDashed, MIN_SIZE, LIMITS, type Diagram,
} from '../../src/islands/diagram';
import { exampleFor, teaDiagram } from '../../src/islands/diagramsample';

const two = (): Diagram => {
  let d = emptyDiagram();
  d = addShape(d, makeShape(d, 'box', { x: 100, y: 100 }));
  d = addShape(d, makeShape(d, 'diamond', { x: 400, y: 100 }));
  return d;
};

describe('diagram model', () => {
  it('makes shapes centred on a point, with the default size and a fresh id', () => {
    const d = emptyDiagram();
    const s = makeShape(d, 'box', { x: 200, y: 100 });
    expect(s).toMatchObject({ id: 's1', x: 112, y: 68, w: 176, h: 64 });
    expect(nextId(addShape(d, s), 's')).toBe('s2');
  });

  it('gives a table a 3 by 3 grid of empty cells', () => {
    const t = makeShape(emptyDiagram(), 'table', { x: 0, y: 0 });
    expect(t).toMatchObject({ cols: 3, rows: 3 });
    expect(t.cells).toHaveLength(9);
  });

  it('never changes its input', () => {
    const d = two();
    const frozen = JSON.stringify(d);
    moveShape(d, 's1', 8, 8); setShapeText(d, 's1', 'x'); setSwatch(d, { type: 'shape', id: 's1' }, 'copper');
    removeSelection(d, { type: 'shape', id: 's1' }); reorder(d, 's1', 1);
    expect(JSON.stringify(d)).toBe(frozen);
  });

  it('moves and edits text, trimming to the limit', () => {
    let d = two();
    d = moveShape(d, 's1', 16, -8);
    expect(shapeById(d, 's1')).toMatchObject({ x: 12 + 16, y: 68 - 8 });
    d = setShapeText(d, 's1', 'a'.repeat(500));
    expect(shapeById(d, 's1')!.text).toHaveLength(LIMITS.text);
    expect(setShapeText(d, 'nope', 'x')).toBe(d);
  });

  it('writes a table cell and ignores a cell that does not exist', () => {
    let d = addShape(emptyDiagram(), makeShape(emptyDiagram(), 'table', { x: 0, y: 0 }));
    d = setShapeText(d, 's1', 'Header', 0);
    expect(shapeById(d, 's1')!.cells![0]).toBe('Header');
    expect(setShapeText(d, 's1', 'x', 99)).toEqual(d);
  });

  it('resizes from a handle, keeps the opposite edge still and respects the minimum', () => {
    const d = two();
    const from = shapeById(d, 's1')!;
    const grown = shapeById(resizeShape(d, 's1', from, 'se', 40, 24), 's1')!;
    expect(grown).toMatchObject({ x: from.x, y: from.y, w: from.w + 40, h: from.h + 24 });
    const west = shapeById(resizeShape(d, 's1', from, 'nw', -16, -8), 's1')!;
    expect(west).toMatchObject({ x: from.x - 16, y: from.y - 8, w: from.w + 16, h: from.h + 8 });
    expect(west.x + west.w).toBe(from.x + from.w);
    const tiny = shapeById(resizeShape(d, 's1', from, 'nw', 900, 900), 's1')!;
    expect(tiny.w).toBe(MIN_SIZE.box.w);
    expect(tiny.x + tiny.w).toBe(from.x + from.w);
    expect(shapeById(resizeBy(d, 's1', 8, 8), 's1')).toMatchObject({ w: from.w + 8, h: from.h + 8 });
  });

  it('links two shapes once, never to itself, and drops links when a shape is deleted', () => {
    const d = two();
    expect(addLink(d, 's1', 's1')).toBeNull();
    expect(addLink(d, 's1', 'missing')).toBeNull();
    const made = addLink(d, 's1', 's2')!;
    expect(made.diagram.links).toEqual([{ id: 'l1', from: 's1', to: 's2', head: 'filled' }]);
    expect(addLink(made.diagram, 's1', 's2')).toBeNull();
    expect(addLink(made.diagram, 's2', 's1')).not.toBeNull();
    const gone = removeSelection(made.diagram, { type: 'shape', id: 's2' });
    expect(gone.shapes).toHaveLength(1);
    expect(gone.links).toHaveLength(0);
    expect(removeSelection(made.diagram, { type: 'link', id: 'l1' }).links).toHaveLength(0);
  });

  it('colours, dashes and cycles arrow ends for shapes and links', () => {
    let d = addLink(two(), 's1', 's2')!.diagram;
    d = setSwatch(d, { type: 'shape', id: 's1' }, 'copper');
    expect(shapeById(d, 's1')!.swatch).toBe('copper');
    d = toggleDashed(d, { type: 'link', id: 'l1' });
    expect(d.links[0]!.dashed).toBe(true);
    // A shape's arrow end is the arrow end of the links leaving it.
    const sel = { type: 'shape', id: 's1' } as const;
    expect(currentHead(d, sel)).toBe('filled');
    d = cycleHead(d, sel);
    expect(d.links[0]!.head).toBe('open');
    d = cycleHead(d, { type: 'link', id: 'l1' });
    expect(d.links[0]!.head).toBe('none');
    d = cycleHead(d, { type: 'link', id: 'l1' });
    expect(d.links[0]!.head).toBe('filled');
  });

  it('duplicates with an offset and a new id, and reorders the stack', () => {
    const d = two();
    const dup = duplicateShape(d, 's1')!;
    expect(dup.id).toBe('s3');
    expect(shapeById(dup.diagram, 's3')).toMatchObject({ x: shapeById(d, 's1')!.x + 24 });
    expect(reorder(d, 's1', 1).shapes.map((s) => s.id)).toEqual(['s2', 's1']);
    expect(reorder(d, 's1', -1)).toBe(d);
  });

  it('refuses a 201st shape', () => {
    let d = emptyDiagram();
    for (let i = 0; i < LIMITS.shapes + 5; i++) d = addShape(d, { ...makeShape(d, 'box', { x: i, y: i }) });
    expect(d.shapes).toHaveLength(LIMITS.shapes);
  });

  it('describes the diagram in words for the outline', () => {
    const d = addLink(two(), 's1', 's2')!.diagram;
    const named = setShapeText(setShapeText(d, 's1', 'Fill the kettle'), 's2', 'Boil the water');
    expect(outline(named)).toEqual({
      shapes: [{ id: 's1', label: 'Box: Fill the kettle' }, { id: 's2', label: 'Diamond for decisions: Boil the water' }],
      links: [{ id: 'l1', label: 'From Fill the kettle to Boil the water' }],
    });
  });
});

describe('parseDiagram', () => {
  it('keeps the Making tea sample whole', () => {
    const tea = teaDiagram();
    expect(parseDiagram(JSON.parse(JSON.stringify(tea)))).toEqual(tea);
    expect(tea.shapes).toHaveLength(13);
    expect(tea.links).toHaveLength(9);
  });

  it('drops anything invalid instead of guessing', () => {
    const parsed = parseDiagram({
      shapes: [
        { id: 'a', kind: 'box', x: 0, y: 0, w: 100, h: 50, text: 'ok' },
        { id: 'a', kind: 'box', x: 0, y: 0, w: 100, h: 50, text: 'duplicate id' },
        { id: 'b', kind: 'star', x: 0, y: 0, w: 100, h: 50 },
        { id: 'c', kind: 'box', x: Number.NaN, y: 0, w: 100, h: 50 },
        { id: 'd', kind: 'box', x: 0, y: 0, w: 1e9, h: 50 },
        'junk',
      ],
      links: [{ id: 'l', from: 'a', to: 'a' }, { id: 'm', from: 'a', to: 'zzz' }, { id: 'n', from: 'a', to: 'a2' }],
    });
    expect(parsed.shapes.map((s) => s.id)).toEqual(['a']);
    expect(parsed.links).toEqual([]);
    expect(parseDiagram(null)).toEqual(emptyDiagram());
    expect(parseDiagram({ shapes: 'x', links: 3 })).toEqual(emptyDiagram());
  });

  it('caps text and normalises a table', () => {
    const parsed = parseDiagram({ shapes: [{ id: 't', kind: 'table', x: 0, y: 0, w: 200, h: 100, text: 'x'.repeat(999), cols: 2, rows: 2, cells: ['a', 7] }] });
    expect(parsed.shapes[0]!.text).toHaveLength(LIMITS.text);
    expect(parsed.shapes[0]!.cells).toEqual(['a', '', '', '']);
  });
});

describe('?example= lookup', () => {
  it('opens a named example', () => {
    expect(exampleFor('making-tea')?.shapes.length).toBeGreaterThan(0);
  });
  it('falls back (null, so the empty diagram) for unknown names and inherited object keys', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'nope', '', null]) {
      expect(exampleFor(name)).toBeNull();
    }
  });
});
