import { describe, expect, it } from 'vitest';
import {
  addLink, addShape, emptyDiagram, KIND_DEFAULTS, LIMITS, makeShape, moveShape, nextId, parseDiagram, reorder, resizeShape, setShapeText, setSwatch,
  SWATCH_NAMES, toggleDashed, type Diagram, type Link, type Shape, type ShapeKind, type Swatch,
} from '../../src/islands/diagram';
import { teaConnectDiagram, teaDiagram, teaPhoneDiagram } from '../../src/islands/diagramsample';
import { TEMPLATES } from '../../src/islands/diagramtemplates';
import { diagramToSet, setToDiagrams, type NamedDiagram } from '../../src/study-set/adapters/diagram';
import type { DiagramItem, StudySet, TermItem } from '../../src/study-set/types';
import { parse, serialize } from '../../src/study-set/json';
import { validate } from '../../src/study-set/validate';
import { seeded } from './study-set-random';

type Obj = Record<string, any>;
const now = '2026-12-18T17:00:00Z';
const info = { id: 'set-diagram-1', now };
const named = (diagram: Diagram, title = 'Making tea'): NamedDiagram => ({ id: 'diagram-1', title, diagram });
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;
const teaSet = (): StudySet => viaFile(diagramToSet(named(teaDiagram()), info));
const itemOf = (set: StudySet) => set.items[0] as DiagramItem;
const partsOf = (set: StudySet) => setToDiagrams(set).leftOut.map(({ part }) => part);
const box = (id: string, fields: Partial<Shape> = {}): Shape => ({ id, kind: 'box', x: 0, y: 0, w: 100, h: 60, text: '', ...fields });

describe('committed samples', () => {
  const samples: Array<[string, Diagram]> = [
    ['tea', teaDiagram()], ['tea on a phone', teaPhoneDiagram()], ['tea, connecting', teaConnectDiagram()],
    ...TEMPLATES.map((template): [string, Diagram] => [template.name, template.diagram()]),
  ];
  it.each(samples)('%s: a valid set, and the same diagram comes back', (_, diagram) => {
    const before = structuredClone(diagram);
    const set = diagramToSet(named(diagram), info);
    expect(validate(set)).toEqual([]);
    expect(itemOf(set).ext).toEqual({ diagramVersion: 1 });
    expect(setToDiagrams(viaFile(set))).toStrictEqual({ diagrams: [named(before)], leftOut: [] });
    expect(diagram).toStrictEqual(before);
  });
});

describe('writing', () => {
  it('keeps a title a set cannot have, and follows a title that was changed', () => {
    for (const title of ['', '  ', 'Diagram', 'Tea', 'x'.repeat(120), 'x'.repeat(121)]) {
      const set = diagramToSet(named(emptyDiagram(), title), info);
      expect(validate(set)).toEqual([]);
      expect(setToDiagrams(viaFile(set)).diagrams[0]!.title).toBe(title);
      expect(setToDiagrams({ ...set, title: 'Boat' }).diagrams[0]!.title).toBe('Boat');
    }
  });
  it('never drops a shape or a link past a limit: the validator names it, and opening names each one', () => {
    const shapes = Array.from({ length: 202 }, (_, i) => box(`s${i + 1}`));
    const links = Array.from({ length: 403 }, (_, i): Link => ({ id: `l${i + 1}`, from: 's1', to: `s${2 + (i % 100)}`, head: 'open' }));
    const set = diagramToSet(named({ shapes, links }), info);
    expect([itemOf(set).shapes.length, itemOf(set).links.length]).toEqual([202, 403]);
    expect(validate(set).map((problem) => `${problem.code} ${problem.path}`)).toEqual(['too-many items[0].shapes', 'too-many items[0].links']);
    const { diagrams: [open], leftOut } = setToDiagrams(set);
    expect([open!.diagram.shapes.length, open!.diagram.links.length]).toEqual([200, 400]);
    expect(leftOut.map(({ part }) => part)).toEqual(['s201', 's202', 'l401', 'l402', 'l403']);
  });
  it('limits a table cell like any other text: a set at the limit survives the file, one past it is named', () => {
    const at = 'x'.repeat(LIMITS.text);
    const table = (last: string): Diagram => ({ shapes: [box('s1', { kind: 'table', cols: 2, rows: 1, cells: ['a', last] })], links: [] });
    const set = diagramToSet(named(table(at)), info);
    expect(validate(set)).toEqual([]);
    const read = parse(serialize(set));
    expect(read.ok).toBe(true);
    expect(setToDiagrams((read as Extract<typeof read, { ok: true }>).set)).toStrictEqual({ diagrams: [named(table(at))], leftOut: [] });
    expect(parseDiagram(table(at))).toStrictEqual(table(at));
    expect(validate(diagramToSet(named(table(`${at}x`)), info))).toEqual([
      { path: 'items[0].shapes[0].cells[1]', code: 'too-long', message: '"cells" must be 200 characters or fewer in each cell.', level: 'error' },
    ]);
  });
  it('shares nothing with the editor’s own diagram', () => {
    const diagram = { shapes: [box('s1', { kind: 'table', cols: 1, rows: 1, cells: ['a'] })], links: [] };
    const set = diagramToSet(named(diagram), info);
    const { diagrams } = setToDiagrams(set);
    diagram.shapes[0]!.cells![0] = 'b';
    expect(itemOf(set).shapes[0]!.cells).toEqual(['a']);
    itemOf(set).shapes[0]!.cells![0] = 'c';
    expect(diagrams[0]!.diagram.shapes[0]!.cells).toEqual(['a']);
  });
});

describe('what the editor has no place for is named', () => {
  it('items of another kind, and every field of the set, the item, a shape and a link', () => {
    const set = teaSet();
    const card: TermItem = { id: 'card-1', kind: 'term', status: 'draft', tags: [], sourceIds: [], created: now, updated: now, front: 'a', back: 'b' };
    set.items.push(card);
    Object.assign(set, { description: 'about', tags: ['tea'], sources: [{ id: 's' }], scope: { course: 'c' }, later: 1, ext: { quiz: { a: 1 }, diagram: { future: 1 } } });
    Object.assign(itemOf(set), { tags: ['tea'], sourceIds: ['s'], scope: { module: 'm' }, derivedFrom: 'x', hint: 'look', later: 1, ext: { diagramVersion: 2, note: 'n' } });
    Object.assign(itemOf(set).shapes[0]!, { shadow: true, swatch: 'pink' });
    Object.assign(itemOf(set).links[0]!, { label: 'yes', head: 'star' });
    const { leftOut } = setToDiagrams(set);
    expect(leftOut.filter(({ item }) => item === undefined).map(({ part }) => part).sort()).toEqual(['description', 'ext.diagram.future', 'ext.quiz', 'later', 'scope', 'sources', 'tags']);
    const [shape, link] = [itemOf(set).shapes[0]!.id, itemOf(set).links[0]!.id];
    expect(leftOut.filter(({ item }) => item === 'diagram-1').map(({ part }) => part).sort())
      .toEqual(['derivedFrom', 'ext.diagramVersion', 'ext.note', 'hint', 'later', 'scope', 'sourceIds', 'tags', shape, link].sort());
    expect(leftOut.find(({ part }) => part === shape)!.reason).toContain('swatch, shadow');
    expect(leftOut.find(({ part }) => part === link)!.reason).toContain('head, label');
    expect(leftOut.at(-1)).toEqual({ item: 'card-1', reason: expect.stringMatching(/\S/) });
  });
  it('fields with nothing in them are not named', () => {
    const set = teaSet();
    Object.assign(itemOf(set), { tags: [], hint: '', scope: { module: '', objectives: [] } });
    expect(setToDiagrams(set).leftOut).toEqual([]);
  });
  it('shapes and links that cannot be drawn, and links to them', () => {
    const set = diagramToSet(named({ shapes: [box('s1'), box('s2'), box('s1', { text: 'again' }), box('s3', { w: 5 })], links: [] }), info);
    itemOf(set).links = [
      { id: 'l1', from: 's1', to: 's2', head: 'none' }, { id: 'l2', from: 's1', to: 's3', head: 'none' }, { id: 'l3', from: 's1', to: 's1', head: 'none' },
      { id: 's2', from: 's2', to: 's1', head: 'none' }, { id: 'l1', from: 's2', to: 's1', head: 'none' },
    ];
    const { diagrams: [open], leftOut } = setToDiagrams(set);
    expect(open!.diagram).toEqual({ shapes: [box('s1'), box('s2')], links: [itemOf(set).links[0]] });
    expect(leftOut.map(({ part }) => part)).toEqual(['s1', 's3', 'l2', 'l3', 's2', 'l1']);
  });
  it('table text past its grid; a table with too few cells is filled up', () => {
    const cells = ['a', 'b', 'c', 'd', 'e'];
    const set = diagramToSet(named({ shapes: [box('s1', { kind: 'table', cols: 2, rows: 2, cells }), box('s2', { kind: 'table', cells: ['a'] })], links: [] }), info);
    expect(validate(set)).toEqual([]);
    const { diagrams: [open], leftOut } = setToDiagrams(set);
    expect(open!.diagram.shapes[0]!.cells).toEqual(['a', 'b', 'c', 'd']);
    expect(open!.diagram.shapes[1]).toMatchObject({ cols: 3, rows: 3, cells: ['a', '', '', '', '', '', '', '', ''] });
    expect(leftOut.map(({ part }) => part)).toEqual(['s1']);
  });
});

describe('text longer than the editor keeps', () => {
  const long = 'x'.repeat(5000);
  it('a shape with a long text or cell is named once, and opening and saving keeps every character', () => {
    const shapes = [
      box('s1', { kind: 'table', cols: 2, rows: 1, cells: [long, long] }), box('s2', { text: 'x'.repeat(LIMITS.text + 1) }),
      box('s3', { text: 'x'.repeat(LIMITS.text) }), box('s4', { kind: 'table', cols: 1, rows: 1, cells: ['x'.repeat(LIMITS.text)] }),
    ];
    const set = diagramToSet(named({ shapes, links: [] }), info);
    const view = setToDiagrams(viaFile(set));
    expect(view.leftOut).toEqual(['s1', 's2'].map((part) => ({ item: 'diagram-1', part, reason: expect.stringContaining('200') })));
    expect(diagramToSet(view.diagrams[0]!, info)).toStrictEqual(set);
    // What the reason warns about: the editor cuts a text when it is changed.
    expect(setShapeText(view.diagrams[0]!.diagram, 's1', long, 0).shapes[0]!.cells![0]).toHaveLength(LIMITS.text);
  });
});

describe('small changes on opening are named too', () => {
  it('part of a column or row', () => {
    const set = diagramToSet(named({ shapes: [box('s1', { kind: 'table', cols: 2.5, rows: 1, cells: ['a', 'b'] }), box('s2', { cols: 2.5 })], links: [] }), info);
    const { diagrams: [open], leftOut } = setToDiagrams(set);
    expect(open!.diagram.shapes[0]).toMatchObject({ cols: 2, rows: 1, cells: ['a', 'b'] });
    expect(leftOut).toEqual([{ item: 'diagram-1', part: 's1', reason: expect.stringContaining('whole') }]);
  });
  it('that the set is a sample', () => {
    expect(partsOf({ ...teaSet(), sample: true })).toEqual(['sample']);
    expect(partsOf(teaSet())).toEqual([]);
  });
});

describe('damaged sets', () => {
  const JUNK: unknown[] = [null, undefined, 0, -1, NaN, Infinity, '', 'x', [], [null], {}, { x: 1 }, true, { toString: 1, valueOf: 1 }, 'x'.repeat(201), ['x'.repeat(201)], 1.5];

  it('never throw, whichever field is damaged, and what opens is always a diagram the editor accepts', () => {
    const full = (): Obj => ({ ...diagramToSet(named({ ...teaDiagram(), shapes: [...teaDiagram().shapes, box('t1', { kind: 'table', cols: 2, rows: 1, cells: ['a', 'b'] })] }), info), ext: { diagram: { title: 'x' } } });
    const paths: string[][] = [];
    const walk = (value: unknown, path: string[]) => {
      paths.push(path);
      if (typeof value === 'object' && value !== null) for (const [key, inner] of Object.entries(value)) walk(inner, [...path, key]);
    };
    walk(full(), []);
    for (const path of paths) for (const junk of JUNK) {
      const set = viaFile(full() as StudySet) as unknown as Obj;
      const where = `${path.join('.')} = ${JSON.stringify(junk)}`;
      if (path.length === 0) { expect(() => setToDiagrams(junk as StudySet), where).not.toThrow(); continue; }
      path.slice(0, -1).reduce((value, key) => value[key], set)[path.at(-1)!] = junk;
      expect(() => setToDiagrams(set as StudySet), where).not.toThrow();
      // The editor's own reader of untrusted data drops nothing, and cuts only text that is named.
      const { diagrams, leftOut } = setToDiagrams(set as StudySet);
      for (const { diagram } of diagrams) {
        const cut = new Set(leftOut.filter(({ reason }) => reason.includes('200 characters')).map(({ part }) => part));
        const words = ({ id, text, cells }: Shape) => (cut.has(id) ? { id } : { id, text, cells });
        const parsed = parseDiagram(diagram);
        expect(parsed.shapes.map(words), where).toEqual(diagram.shapes.map((shape) => words(shape.kind === 'table' ? shape : { ...shape, cells: undefined })));
        expect(parsed.links.map(({ id }) => id), where).toEqual(diagram.links.map(({ id }) => id));
      }
    }
  }, 60_000);
  it('survives ids named like an object’s own fields', () => {
    const diagram: Diagram = { shapes: [box('__proto__'), box('constructor')], links: [{ id: 'toString', from: '__proto__', to: 'constructor', head: 'filled' }] };
    expect(setToDiagrams(viaFile(diagramToSet(named(diagram), info))).diagrams[0]!.diagram).toStrictEqual(diagram);
  });
  it('the work grows with the input, not with its square', () => {
    const time = (run: () => unknown) => Math.min(...[1, 2, 3].map(() => { const from = performance.now(); run(); return performance.now() - from; }));
    const make: Record<string, (n: number) => () => unknown> = {
      shapes: (n) => { const set = diagramToSet(named({ shapes: Array.from({ length: n }, (_, i) => box(`s${i}`)), links: Array.from({ length: n }, (_, i) => ({ id: `l${i}`, from: 's1', to: 's2', head: 'none' as const })) }), info); return () => setToDiagrams(set); },
      'one id': (n) => { const set = diagramToSet(named({ shapes: Array.from({ length: n }, () => box('s1')), links: [] }), info); return () => setToDiagrams(set); },
      cells: (n) => { const set = diagramToSet(named({ shapes: [box('s1', { kind: 'table', cells: Array.from({ length: 10 * n }, () => 'x') })], links: [] }), info); return () => setToDiagrams(set); },
      fields: (n) => { const set = teaSet(); for (let i = 0; i < n; i += 1) (itemOf(set).shapes[0] as unknown as Obj)[`f${i}`] = 1; return () => setToDiagrams(set); },
      items: (n) => { const set = teaSet(); set.items = Array.from({ length: n }, (_, i) => ({ ...itemOf(set), id: `d${i}`, shapes: [], links: [] })); return () => setToDiagrams(set); },
      saving: (n) => { const diagram = { shapes: Array.from({ length: n }, (_, i) => box(`s${i}`)), links: [] }; return () => diagramToSet(named(diagram), info); },
    };
    // Four times the input takes 16 times as long when the work is quadratic. The 5 ms allows for tiny times.
    for (const [name, at] of Object.entries(make)) expect(time(at(20_000)), name).toBeLessThan(10 * (time(at(5_000)) + 5));
  }, 60_000);
});

describe('1,000 seeded round trips', () => {
  const WORDS = ['', 'boil', 'two words', 'é ü 🍐', '<b>x</b>', 'two\nlines', 'x'.repeat(LIMITS.text)];
  const KINDS = Object.keys(KIND_DEFAULTS) as ShapeKind[];
  const SWATCHES = Object.keys(SWATCH_NAMES) as Swatch[];

  function randomDiagram(random: () => number): Diagram {
    const int = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));
    const pick = <T,>(from: readonly T[]): T => from[int(0, from.length - 1)]!;
    const maybe = <T extends object>(fields: () => T): T | object => (random() < 0.3 ? fields() : {});
    let d = emptyDiagram();
    const total = random() < 0.03 ? LIMITS.shapes : pick([0, 1, 2, 5, 15, 30]);
    // Half the way the editor makes shapes, half anything the format allows, up to its limits.
    while (d.shapes.length < total) {
      const id = nextId(d, 's');
      const cols = int(1, 8);
      const rows = int(1, 12);
      const kind = pick(KINDS);
      d = addShape(d, random() < 0.5 ? makeShape(d, kind, { x: int(-500, 500), y: int(-500, 500) }) : {
        id: random() < 0.1 ? `${id}-${'i'.repeat(64 - id.length - 1)}` : id, kind, x: pick([-LIMITS.coord, LIMITS.coord, random() * 100]), y: pick([-LIMITS.coord, LIMITS.coord, random() * 100]),
        w: pick([LIMITS.minW, LIMITS.maxSize, 80.5]), h: pick([LIMITS.minH, LIMITS.maxSize, 60.25]), text: pick(WORDS),
        ...maybe(() => ({ swatch: pick(SWATCHES) })), ...maybe(() => ({ dashed: random() < 0.5 })), ...maybe(() => ({ bold: true, soft: false })),
        ...maybe(() => ({ align: 'center' })), ...maybe(() => ({ size: pick([8, 14, 96]) })),
        ...(kind === 'table' ? { cols, rows, cells: Array.from({ length: cols * rows }, () => pick(WORDS)) } : {}),
      } as Shape);
    }
    const edits = Math.min(d.shapes.length, 20);
    for (let i = 0; i < edits; i += 1) {
      const shape = pick(d.shapes);
      d = pick<() => Diagram>([
        () => moveShape(d, shape.id, int(-90, 90), int(-90, 90)), () => setShapeText(d, shape.id, pick(WORDS), shape.kind === 'table' ? 0 : undefined),
        () => setSwatch(d, { type: 'shape', id: shape.id }, pick(SWATCHES)), () => toggleDashed(d, { type: 'shape', id: shape.id }),
        () => reorder(d, shape.id, 1), () => resizeShape(d, shape.id, shape, 'se', int(-90, 90), int(-90, 90)),
      ])();
    }
    const links = d.shapes.length < 2 ? 0 : total === LIMITS.shapes ? LIMITS.links : int(0, total);
    for (let i = 0; i < links; i += 1) d = addLink(d, d.shapes[i % d.shapes.length]!.id, d.shapes[(i + 1 + Math.floor(i / d.shapes.length)) % d.shapes.length]!.id)?.diagram ?? d;
    return { ...d, links: d.links.map((link) => ({ ...link, head: pick(['filled', 'open', 'none']), ...maybe(() => ({ dashed: random() < 0.5 })), ...maybe(() => ({ swatch: pick(SWATCHES) })), ...maybe(() => ({ route: pick(['auto', 'straight']) })) }) as Link) };
  }

  it('valid sets, and exactly the same diagram comes back', () => {
    const most = { shapes: 0, links: 0 };
    let empty = 0;
    for (let seed = 1; seed <= 1000; seed += 1) {
      const random = seeded(seed);
      const diagram = randomDiagram(random);
      const before = named(diagram, WORDS[Math.floor(random() * WORDS.length)]);
      const set = viaFile(diagramToSet(before, info));
      expect(validate(set), `seed ${seed}`).toEqual([]);
      const view = setToDiagrams(set);
      expect(view, `seed ${seed}`).toStrictEqual({ diagrams: [before], leftOut: [] });
      expect(viaFile(diagramToSet(view.diagrams[0]!, info)), `seed ${seed}`).toStrictEqual(set);
      // A shape or link drawn next never takes an id that is in use.
      const ids = [...diagram.shapes, ...diagram.links].map(({ id }) => id);
      expect(new Set([...ids, nextId(view.diagrams[0]!.diagram, 's'), nextId(view.diagrams[0]!.diagram, 'l')]).size).toBe(ids.length + 2);
      most.shapes = Math.max(most.shapes, diagram.shapes.length);
      most.links = Math.max(most.links, diagram.links.length);
      if (diagram.shapes.length === 0) empty += 1;
    }
    expect(most).toEqual({ shapes: LIMITS.shapes, links: LIMITS.links });
    expect(empty).toBeGreaterThan(0);
  }, 60_000);
});
