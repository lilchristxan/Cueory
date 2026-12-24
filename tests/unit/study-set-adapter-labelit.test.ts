import { describe, expect, it } from 'vitest';
import labelIt from '../../content/label-it/study-skills-01.json';
import lessonBoard from '../../content/samples/templates/lesson-board.json';
import { parseSet, type LabelSet } from '../../src/islands/labelit';
import { seedShapes } from '../../src/islands/labelit/LabelItApp';
import { cardsOf, groupShapes, makePolygon, makeText, moveShapes, resizeBox, type Mode, type Point, type Shape } from '../../src/islands/labelit/model';
import { boardLabelSets, parseBoard } from '../../src/lessons/board';
import {
  boardToSet, labelFileToSet, labelSetsToSet, setToBoards, setToLabelFile, setToLabelSets, type LabelBoard, type LabelItFile,
} from '../../src/study-set/adapters/labelit';
import { pngAddress } from './study-set-pictures';
import type { Mask, OcclusionItem, StudySet, TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

type Obj = Record<string, any>;
const now = '2026-12-18T17:00:00Z';
const info = { id: 'set-label-it', now };
const file = labelIt as LabelItFile;
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;
const itemOf = (set: StudySet, n = 0) => set.items[n] as OcclusionItem;
const sampleSet = (): StudySet => viaFile(labelFileToSet(file, now));
const emptyBoard = (): LabelBoard => ({
  id: 'picture-1', picture: { ...labelIt.image }, shapes: [], mode: 'all', header: '', extra: '', answers: {},
});
const withShapes = (...shapes: Shape[]): LabelBoard => ({ ...emptyBoard(), shapes });
const save = (board: LabelBoard) => boardToSet(board, info);
const toSet = (board: LabelBoard, _info = info): StudySet => save(board).set;
const roundTrip = (board: LabelBoard) => setToBoards(viaFile(toSet(board, info)));
const rect = (id: string, x: number, y: number, w = 0.2, h = 0.2): Shape => ({ id, kind: 'rect', x, y, w, h });
const answersOf = (board: LabelBoard) => itemOf(toSet(board, info)).masks.map((mask) => mask.answer);

describe('content files', () => {
  it('the committed sample becomes a valid sample set and comes back unchanged', () => {
    const before = structuredClone(file);
    const set = labelFileToSet(file, now);
    expect(validate(set)).toEqual([]);
    expect(itemOf(set).masks.map((mask) => mask.answer)).toEqual(['roof', 'chimney', 'window', 'door']);
    expect(set.assets).toEqual([{ id: file.id, kind: 'image', path: file.image.src, alt: file.image.alt, width: 800, height: 600, credit: file.image.credit }]);
    expect(setToLabelFile(viaFile(set))).toStrictEqual({ file, leftOut: [] });
    expect(file).toStrictEqual(before);
  });
  it('opens in the editor with the same shapes the page starts from, and keeps its words', () => {
    const { boards, leftOut } = setToBoards(sampleSet());
    expect(leftOut).toEqual([]);
    expect(boards[0]!.shapes).toStrictEqual(seedShapes(file));
    expect(boards[0]!.picture).toStrictEqual(file.image);
    expect(answersOf(boards[0]!)).toEqual(['roof', 'chimney', 'window', 'door']);
  });
  it('the sample lesson board’s pictures come back unchanged, with what else their labels carry', () => {
    const pictures = boardLabelSets(parseBoard(structuredClone(lessonBoard)));
    expect(pictures[0]!.labels[0]).toMatchObject({ bloom: 'remember' });
    const set = labelSetsToSet(pictures, info);
    expect(validate(set)).toEqual([]);
    expect(setToLabelSets(viaFile(set))).toStrictEqual({ pictures, leftOut: [] });
  });
  it('names every part a content file cannot hold, and keeps the rest', () => {
    const set = sampleSet();
    const item = itemOf(set);
    Object.assign(item, { mode: 'one', hint: 'look up', texts: [{ id: 't1', x: 0, y: 0, w: 0.1, h: 0.1, text: 'note' }] });
    item.masks[0]!.shape = 'ellipse';
    item.masks[1]!.group = 'g1';
    delete item.masks[2]!.answer;
    const back = setToLabelFile(set)!;
    expect(back.file.labels).toEqual([file.labels[3]]);
    expect(back.leftOut.map(({ part }) => part)).toEqual(['roof', 'chimney', 'window', 't1', 'mode', 'hint']);
    for (const { item: id, reason } of back.leftOut) expect([id, reason]).toEqual([file.id, expect.stringMatching(/\S/)]);
    delete item.masks[3]!.answer;
    expect(setToLabelFile(set)).toBeNull();
    expect(setToLabelSets(set).leftOut).toHaveLength(1);
  });
  it('a file holds one sample picture: a second one, a draft and another kind are named', () => {
    const set = sampleSet();
    const second = { ...structuredClone(itemOf(set)), id: 'second', status: 'draft' } as OcclusionItem;
    const card: TermItem = { id: 'card-1', kind: 'term', status: 'sample', tags: [], sourceIds: [], created: now, updated: now, front: 'apple', back: 'fruit' };
    set.items = [second, ...set.items, card];
    const back = setToLabelFile(set)!;
    expect(back.file).toStrictEqual(file);
    expect(back.leftOut.map(({ item }) => item).sort()).toEqual(['card-1', 'second']);
    expect(setToLabelFile({ ...set, items: [second] })).toBeNull();
    expect(setToLabelFile({ ...set, sample: false })).toBeNull();
    expect(setToLabelFile(toSet(emptyBoard(), info))).toBeNull();
  });
});

describe('the editor’s board', () => {
  it('an empty board is a valid set and comes back empty', () => {
    const set = toSet(emptyBoard(), info);
    expect(validate(set)).toEqual([]);
    expect(roundTrip(emptyBoard())).toStrictEqual({ boards: [emptyBoard()], leftOut: [], lastId: 0 });
  });
  it('fills a mask’s answer from the text it covers, by its own shape and not its box', () => {
    const word = makeText('roof', { x: 0.3, y: 0.3 }, 't1', 4 / 3)!;
    const corner = makePolygon([{ x: 0.2, y: 0.2 }, { x: 0.9, y: 0.9 }, { x: 0.2, y: 0.9 }], 's3')!;
    expect(answersOf(withShapes(rect('s1', 0.25, 0.25), rect('s2', 0.7, 0.7), corner, { id: 's4', kind: 'ellipse', x: 0.33, y: 0.32, w: 0.6, h: 0.6 }, word)))
      .toEqual(['roof', undefined, undefined, undefined]);
    const below = makeText('door', { x: 0.3, y: 0.4 }, 't2', 4 / 3)!;
    // Overlapping masks each get what they cover, and one mask can cover two texts.
    expect(answersOf(withShapes(rect('s1', 0.25, 0.25, 0.3, 0.3), rect('s2', 0.28, 0.28, 0.2, 0.1), below, word))).toEqual(['roof; door', 'roof']);
  });
  it('an edited text changes the answer it gave', () => {
    const board = withShapes(rect('s1', 0.25, 0.25), makeText('roof', { x: 0.3, y: 0.3 }, 't1', 4 / 3)!);
    const { boards } = roundTrip(board);
    expect(boards[0]!.answers).toEqual({});
    boards[0]!.shapes[1]!.text = 'door';
    expect(answersOf(boards[0]!)).toEqual(['door']);
  });
  it('a mask moved off its place does not keep the words of that place', () => {
    const board = setToBoards(sampleSet()).boards[0]!;
    board.shapes = board.shapes.map((shape) => (shape.id === 'roof' ? moveShapes([shape], 0, 0.5)[0]! : moveShapes([shape], 0.01, 0)[0]!));
    expect(answersOf(board)).toEqual([undefined, 'chimney', 'window', 'door']);
    expect(save(board).leftOut).toEqual([{ item: file.id, part: 'roof', reason: expect.stringContaining('moved') }]);
  });
  it('keeps a header a title cannot hold, and follows a title that was changed', () => {
    for (const header of ['', '  ', 'House', 'Label it', 'x'.repeat(120), 'x'.repeat(121)]) {
      const set = toSet({ ...emptyBoard(), header }, info);
      expect(validate(set)).toEqual([]);
      expect(setToBoards(viaFile(set)).boards[0]!.header).toBe(header);
      expect(setToBoards({ ...set, title: 'Boat' }).boards[0]!.header).toBe('Boat');
    }
  });
  it('an address that is not a picture is named by the validator, and does not open', () => {
    const own = { ...emptyBoard(), picture: { src: 'data:image/png;base64,AAAA', alt: 'Your picture', width: 10, height: 10, credit: '' } };
    const set = toSet(own, info);
    expect(validate(set).map((problem) => `${problem.code} ${problem.path}`)).toEqual(['not-same-site assets[0].path']);
    expect(setToBoards(set)).toMatchObject({ boards: [], leftOut: [{ item: 'picture-1' }] });
  });
  it('a student’s own picture goes into the set, passes the validator and comes back as it was', () => {
    const picture = { src: pngAddress(1280, 640), alt: 'Your picture', width: 1280, height: 640, credit: '' };
    const own = { ...withShapes(rect('s1', 0.25, 0.5), { ...rect('s2', 0.6, 0.1), kind: 'text', text: 'left' }), picture };
    const set = viaFile(toSet(own));
    expect(validate(set)).toEqual([]);
    const { boards, leftOut } = setToBoards(set);
    expect(leftOut).toEqual([]);
    expect(boards[0]!.picture).toStrictEqual(picture);
    expect(boards[0]!.shapes).toStrictEqual(own.shapes);
    expect(setToLabelSets(set)).toEqual({ pictures: [], leftOut: [{ item: 'picture-1', reason: 'A content file needs a picture on this site.' }] });
  });
  it('opens a picture inside a set only when the validator accepts it', () => {
    const good = pngAddress(100, 80);
    const cases: Array<[string, (set: StudySet) => void, boolean]> = [
      ['good', () => undefined, true],
      ['svg', (set) => { set.assets[0]!.path = 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='; }, false],
      ['page under a picture type', (set) => { set.assets[0]!.path = `data:image/png;base64,${btoa('<svg onload="x()"></svg>')}`; }, false],
      ['too many pixels', (set) => { set.assets[0]!.path = pngAddress(1281, 80); }, false],
      ['a width under 1', (set) => { set.assets[0]!.width = 0.5; }, false],
      ['a width that is not its own', (set) => { set.assets[0]!.width = 99; }, false],
      ['another kind of asset', (set) => { (set.assets[0] as Obj).kind = 'video'; }, false],
      ['declared too wide', (set) => { set.assets[0]!.width = 1281; }, false],
      ['too long', (set) => { set.assets[0]!.path = good + 'A'.repeat(2_000_000); }, false],
      ['in a sample', (set) => { set.sample = true; }, false],
    ];
    for (const [name, change, fits] of cases) {
      const set = toSet({ ...emptyBoard(), picture: { src: good, alt: 'a', width: 100, height: 80, credit: '' } });
      change(set);
      expect(validate(set).length === 0, name).toBe(fits);
      expect(setToBoards(set).boards.length === 1, name).toBe(fits);
    }
  });
  it('a picture on this site needs the right kind and size too', () => {
    for (const change of [{ kind: 'video' }, { width: 0.5 }]) {
      const set = sampleSet();
      Object.assign(set.assets[0]!, change);
      expect(validate(set)).toHaveLength(1);
      expect(setToBoards(set).boards).toEqual([]);
    }
  });
  it('opens 25 pictures of the student’s own and names the 26th, as the validator does', () => {
    const one = toSet({ ...emptyBoard(), picture: { src: pngAddress(100, 80), alt: 'a', width: 100, height: 80, credit: '' } });
    const many = (n: number): StudySet => ({
      ...one, assets: Array.from({ length: n }, (_, i) => ({ ...one.assets[0]!, id: `p${i}` })), items: Array.from({ length: n }, (_, i) => ({ ...itemOf(one), id: `i${i}`, asset: `p${i}` })),
    });
    expect(validate(many(25))).toEqual([]);
    expect(setToBoards(many(25)).leftOut).toEqual([]);
    expect(validate(many(26)).map(({ code }) => code)).toEqual(['too-many']);
    expect(setToBoards(many(26)).leftOut.map(({ item }) => item)).toEqual(['i25']);
  });
  it('a hair outside the picture after a move is still valid', () => {
    const set = toSet(withShapes({ ...rect('s1', -1e-17, 0), w: 1 + 2 ** -52 }), info);
    expect(validate(set)).toEqual([]);
  });
});

describe('what one side has no place for', () => {
  const FIELDS = {
    tags: ['house'], sourceIds: ['s1'], scope: { module: 'm1' }, derivedFrom: 'card-1', hint: 'look up', later: 1,
    ext: { quiz: { a: 1 }, labelIt: { future: true } },
  };
  const NAMED = ['tags', 'sourceIds', 'scope', 'derivedFrom', 'hint', 'later', 'ext.quiz', 'ext.labelIt.future'];
  const partsOf = (view: { leftOut: Array<{ item?: string; part?: string }> }) => view.leftOut.map(({ part }) => part);

  it('every field of an item is named, by each reader', () => {
    const set = sampleSet();
    Object.assign(itemOf(set), structuredClone(FIELDS));
    for (const view of [setToBoards(set), setToLabelSets(set), setToLabelFile(set)!]) {
      expect(partsOf(view).sort()).toEqual([...NAMED].sort());
      for (const entry of view.leftOut) expect(entry).toMatchObject({ item: file.id, reason: expect.stringMatching(/\S/) });
    }
  });
  it('every field of the set itself is named, without an item', () => {
    const set = sampleSet();
    Object.assign(set, { description: 'about', tags: ['house'], sources: [{ id: 's1' }], scope: { course: 'c', module: '', objectives: [] }, later: 1 });
    Object.assign(set.ext!, { quiz: { a: 1 }, labelIt: { future: 1 } });
    const named = ['description', 'tags', 'sources', 'scope', 'later', 'ext.quiz', 'ext.labelIt.future'];
    for (const view of [setToBoards(set), setToLabelSets(set), setToLabelFile(set)!]) {
      expect(partsOf(view).sort()).toEqual([...named].sort());
      expect(view.leftOut.every((entry) => !('item' in entry))).toBe(true);
    }
    // The editor shows the title and a saved header; a content file has neither.
    const titled = toSet({ ...emptyBoard(), header: 'House' });
    expect(setToBoards(titled).leftOut).toEqual([]);
    expect(partsOf(setToLabelSets(titled))).toContain('title');
    expect(partsOf(setToLabelSets(toSet({ ...emptyBoard(), header: 'x'.repeat(121) })))).toContain('ext.labelIt.header');
  });
  it('a field with nothing in it is not named', () => {
    const set = sampleSet();
    Object.assign(itemOf(set), { tags: [], scope: { module: '', objectives: [] }, hint: '', ext: {} });
    for (const view of [setToBoards(set), setToLabelSets(set), setToLabelFile(set)!]) expect(view.leftOut).toEqual([]);
  });
  it('a field a mask or a text has besides its own is named', () => {
    const set = sampleSet();
    Object.assign(itemOf(set).masks[0]!, { colour: 'red' });
    for (const view of [setToBoards(set), setToLabelSets(set)]) expect(view.leftOut).toEqual([{ item: file.id, part: 'roof', reason: expect.stringContaining('colour') }]);
  });
  it('what a lesson board label carries is named where it cannot go: the editor and a content file', () => {
    const [picture] = boardLabelSets(parseBoard(structuredClone(lessonBoard)));
    const set = labelSetsToSet([picture!], info);
    set.ext = { labelItFile: { id: 'a', lesson: 'b', status: 'sample' } };
    const back = setToLabelFile(set)!;
    expect(back.file.labels).toEqual(file.labels);
    for (const view of [back, setToBoards(set)]) {
      expect(partsOf(view)).toEqual(['roof', 'chimney', 'window', 'door']);
      expect(view.leftOut[0]!.reason).toContain('lo, bloom, level, anchor');
    }
    // A label that was deleted since: what it carried is named too.
    itemOf(set).masks.shift();
    expect(partsOf(setToLabelSets(set))).toEqual(['roof']);
  });
  it('the back extra is named by a content file', () => {
    const set = sampleSet();
    itemOf(set).ext = { labelIt: { extra: 'note' } };
    expect(partsOf(setToLabelSets(set))).toEqual(['ext.labelIt.extra']);
    expect(setToBoards(set).leftOut).toEqual([]);
  });
});

describe('ids', () => {
  it('two masks with one id: the second is named, and the picture still comes back', () => {
    const set = sampleSet();
    itemOf(set).masks[1]!.id = 'roof';
    const { pictures, leftOut } = setToLabelSets(set);
    expect(pictures[0]!.labels.map(({ text }) => text)).toEqual(['roof', 'window', 'door']);
    expect(leftOut).toEqual([{ item: file.id, part: 'roof', reason: 'Its id is used twice.' }]);
  });
  it('pictures that share an id each keep their own picture and labels', () => {
    const one = (id: string, src: string, text: string): LabelSet => ({ id, image: { ...labelIt.image, src }, labels: [{ id: 'l1', text, x: 1, y: 1, w: 10, h: 10 }] });
    const pictures = [one('house', '/a.svg', 'roof'), one('house', '/b.svg', 'door'), one('house-2', '/c.svg', 'gate'), one('house', '/d.svg', 'wall')];
    const set = viaFile(labelSetsToSet(pictures, info));
    expect(validate(set)).toEqual([]);
    expect(setToBoards(set).boards.map(({ picture }) => picture.src)).toEqual(['/a.svg', '/b.svg', '/c.svg', '/d.svg']);
    expect(setToLabelSets(set)).toStrictEqual({ pictures, leftOut: [] });
  });
  it('a new id for a long one still fits the format, and the first id comes back', () => {
    const long = 'x'.repeat(64);
    const pictures = [long, long, `${'x'.repeat(63)}y`, `${'x'.repeat(63)}y`, long].map((id): LabelSet => ({ id, image: { ...labelIt.image }, labels: [{ id: 'l1', text: 'a', x: 1, y: 1, w: 1, h: 1 }] }));
    const set = viaFile(labelSetsToSet(pictures, info));
    expect(validate(set)).toEqual([]);
    expect(setToLabelSets(set)).toStrictEqual({ pictures, leftOut: [] });
  });
  it('an item whose picture id names two pictures is left out, never shown on the wrong one', () => {
    const set = sampleSet();
    set.assets.push({ ...set.assets[0]!, path: '/other.svg' });
    expect(setToBoards(set)).toMatchObject({ boards: [], leftOut: [{ item: file.id }] });
  });
  it('a text or a group that shares a mask’s id gets a new one, so no card is swallowed', () => {
    const set = sampleSet();
    const item = itemOf(set);
    item.masks[1]!.group = 'roof';
    item.masks[2]!.group = 'roof';
    item.masks[3]!.group = '';
    item.texts = ['roof', 'roof-2'].map((id) => ({ id, x: 0, y: 0, w: 0.1, h: 0.1, text: id }));
    expect(validate(set)).toEqual([]);
    const { shapes } = setToBoards(set).boards[0]!;
    expect(new Set(shapes.map((shape) => shape.id)).size).toBe(6);
    expect(shapes.slice(0, 4).map((shape) => shape.id)).toEqual(['roof', 'chimney', 'window', 'door']);
    expect(shapes.map((shape) => shape.text).filter(Boolean)).toEqual(['roof', 'roof-2']);
    expect(cardsOf(shapes).map((card) => card.shapeIds)).toEqual([['roof'], ['chimney', 'window'], ['door']]);
  });
  it.each([
    [['s3', 'g12', 'roof'], 12], [['s9007199254740991'], 0], [['s7', 's9007199254740990'], 7], [[`s${'9'.repeat(40)}`, 't2'], 2],
  ])('the editor’s counter starts past every number in use: %j', (ids, lastId) => {
    const view = roundTrip(withShapes(...ids.map((id, i) => rect(id, i / 10, 0))));
    expect(view.lastId).toBe(lastId);
    for (let n = 1; n < 6; n += 1) for (const prefix of ['s', 't', 'g']) expect(ids).not.toContain(`${prefix}${view.lastId + n}`);
  });
  it('counts the numbers of groups too', () => {
    expect(roundTrip(withShapes({ ...rect('s1', 0, 0), group: 'g9' }, { ...rect('s2', 0.5, 0), group: 'g9' })).lastId).toBe(9);
  });
  it('survives an id named like an object’s own fields', () => {
    const set = sampleSet();
    const masks = itemOf(set).masks;
    masks[0]!.id = '__proto__';
    masks[1]!.id = 'constructor';
    const { boards } = setToBoards(set);
    expect(answersOf(boards[0]!)).toEqual(['roof', 'chimney', 'window', 'door']);
    const drawn = { ...boards[0]!, answers: {} };
    expect(answersOf(drawn)).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('damaged sets', () => {
  const JUNK: unknown[] = [null, undefined, 0, -1, NaN, Infinity, '', 'x', [], [null], {}, { x: 1 }, true, { toString: 1, valueOf: 1 }];
  const readAll = (set: unknown) => [setToBoards, setToLabelSets, setToLabelFile].forEach((read) => read(set as StudySet));

  it('never throw, whichever field is damaged and however', () => {
    const paths: string[][] = [];
    const walk = (value: unknown, path: string[]) => {
      paths.push(path);
      if (typeof value === 'object' && value !== null) for (const [key, inner] of Object.entries(value)) walk(inner, [...path, key]);
    };
    const full = (): Obj => {
      const board = withShapes(makeText('roof', { x: 0.1, y: 0.1 }, 't1', 1)!, { ...makePolygon([{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0, y: 0.5 }], 's1')!, group: 'g1' });
      const set = viaFile(toSet({ ...board, extra: 'note' }, info)) as unknown as Obj;
      const content = viaFile(labelSetsToSet(boardLabelSets(parseBoard(structuredClone(lessonBoard))), info)) as unknown as Obj;
      return { ...set, sample: true, assets: [...set.assets, ...content.assets], items: [...set.items, ...content.items], ext: { labelIt: { header: 'x' }, labelItFile: { id: 'a', lesson: 'b', status: 'sample' } } };
    };
    walk(full(), []);
    for (const path of paths) for (const junk of JUNK) {
      const set = full();
      if (path.length === 0) { expect(() => readAll(junk)).not.toThrow(); continue; }
      const owner = path.slice(0, -1).reduce((value, key) => value[key], set);
      owner[path.at(-1)!] = junk;
      expect(() => readAll(set), `${path.join('.')} = ${JSON.stringify(junk)}`).not.toThrow();
    }
  }, 60_000);
  it('never opens a picture from another site', () => {
    for (const path of ['https://example.org/a.png', '//example.org/a.png', '/\\example.org/a.png', '/\n/example.org/a.png', 'javascript:alert(1)', 'a.png']) {
      const set = sampleSet();
      set.assets[0]!.path = path;
      expect(setToBoards(set).boards, path).toEqual([]);
      expect(setToBoards(set).leftOut).toHaveLength(1);
      expect(setToLabelFile(set)).toBeNull();
    }
  });
  it('names each mask that cannot be drawn', () => {
    const set = sampleSet();
    const masks = itemOf(set).masks as unknown as Obj[];
    masks[0]!.shape = 'polygon';
    masks[1]!.w = 0;
    masks[2]!.points = 'x';
    masks.push({}, null as unknown as Obj);
    const { boards, leftOut } = setToBoards(set);
    expect(boards[0]!.shapes.map((shape) => shape.id)).toEqual(['door']);
    expect(leftOut.map(({ part }) => part)).toEqual(['roof', 'chimney', 'window', 'mask 5', 'mask 6']);
  });
  it('takes no more than 200 shapes for one picture, and names the others', () => {
    const board = withShapes(...Array.from({ length: 150 }, (_, i) => rect(`s${i + 1}`, 0, 0)), ...Array.from({ length: 100 }, (_, i) => ({ ...rect(`t${i + 151}`, 0, 0), kind: 'text' as const, text: 'x' })));
    const set = toSet(board, info);
    // Saving keeps every shape.
    expect([itemOf(set).masks.length, itemOf(set).texts.length]).toEqual([150, 100]);
    const view = setToBoards(set);
    expect(view.boards[0]!.shapes).toHaveLength(200);
    expect(view.leftOut.map(({ part }) => part)).toEqual(Array.from({ length: 50 }, (_, i) => `t${i + 201}`));
    const labels = Array.from({ length: 201 }, (_, i) => ({ id: `l${i + 1}`, text: 'x', x: 0, y: 0, w: 1, h: 1 }));
    const content = setToLabelSets(labelSetsToSet([{ id: 'p', image: { ...labelIt.image }, labels }], info));
    expect(content.pictures[0]!.labels).toHaveLength(200);
    expect(content.leftOut.map(({ part }) => part)).toEqual(['l201']);
  });
  it('covered text longer than a card’s back is not made an answer, and stays as text', () => {
    const text = (id: string, length: number): Shape => ({ ...rect(id, 0.1, 0.1, 0.1, 0.1), kind: 'text', text: 'x'.repeat(length) });
    expect(answersOf(withShapes(rect('s1', 0, 0), text('t1', 600), text('t2', 598)))[0]).toHaveLength(1200);
    const board = withShapes(rect('s1', 0, 0), text('t1', 600), text('t2', 599));
    expect(answersOf(board)).toEqual([undefined]);
    expect(save(board).leftOut).toEqual([{ item: 'picture-1', part: 's1', reason: expect.stringContaining('1200') }]);
    expect(roundTrip(board).boards).toStrictEqual([board]);
  });
  it('fills answers past 200 shapes too, and says so when a board is too full to finish', () => {
    // Each mask over its own word, on a grid.
    const grid = (n: number) => withShapes(...Array.from({ length: n }, (_, i) => {
      const [x, y] = [(i % 40) / 40, Math.floor(i / 40) / 100];
      return [rect(`s${i}`, x, y, 0.02, 0.009), { ...rect(`t${i}`, x, y, 0.02, 0.009), kind: 'text' as const, text: `word ${i}` }];
    }).flat());
    for (const extra of [0, 1, 2]) {
      const board = grid(100);
      for (let i = 0; i < extra; i += 1) board.shapes.push(rect(`s${100 + i}`, 0.9, 0.9, 0.05, 0.05));
      expect(answersOf(board).filter(Boolean)).toEqual(Array.from({ length: 100 }, (_, i) => `word ${i}`));
      expect(save(board).leftOut).toEqual([]);
    }
    const { set, leftOut } = save(grid(4000));
    const blank = itemOf(set).masks.filter((mask) => mask.answer === undefined).map((mask) => mask.id);
    expect(blank.length).toBeGreaterThan(0);
    expect(blank.length).toBeLessThan(4000);
    expect(leftOut.map(({ part }) => part)).toEqual(blank);
  });
  it('the work and the file grow with the input, not with its square', () => {
    /** The fastest of three, so that a busy machine does not decide the result. */
    const time = (run: () => unknown) => Math.min(...[1, 2, 3].map(() => { const from = performance.now(); run(); return performance.now() - from; }));
    const digits = (n: number) => { const set = sampleSet(); itemOf(set).masks[0]!.id = `${'1'.repeat(n)}x`; itemOf(set).masks[1]!.group = `${'1'.repeat(n)}x`; return () => setToBoards(set); };
    const many = (n: number) => withShapes(...Array.from({ length: n }, (_, i) => rect(`s${i}`, 0, 0)), ...Array.from({ length: n }, (_, i) => ({ ...rect(`t${i}`, 0, 0), kind: 'text' as const, text: 'word' })));
    const opened = (n: number) => { const set = toSet(many(n), info); return () => setToBoards(set); };
    const saved = (n: number) => { const board = many(n); return () => toSet(board, info); };
    // Four times the input takes 16 times as long when the work is quadratic. The 5 ms allows for tiny times.
    for (const [make, n] of [[digits, 10_000], [opened, 1000], [saved, 1000]] as const) {
      expect(time(make(4 * n)), make.name).toBeLessThan(10 * (time(make(n)) + 5));
    }
    const size = (n: number) => JSON.stringify(toSet(many(n), info)).length;
    expect(size(4000)).toBeLessThan(5 * size(1000));
  }, 60_000);
  it('names a very long list of things without running out of stack', () => {
    const set = sampleSet();
    itemOf(set).ext = { labelIt: { labels: Array.from({ length: 200_000 }, (_, i) => ({ id: `gone-${i}`, level: 1 })) } };
    expect(setToLabelSets(set).leftOut).toHaveLength(200_000);
    expect(setToBoards(set).leftOut).toHaveLength(200_000);
  }, 60_000);
  it('reads a very large picture without running out of stack', () => {
    const points = Array.from({ length: 200_000 }, (_, i) => ({ x: (i % 1000) / 1000, y: i / 200_000 }));
    const set = sampleSet();
    itemOf(set).masks = [{ id: 's1', shape: 'polygon', x: 0, y: 0, w: 1, h: 1, points }];
    expect(setToBoards(set).boards[0]!.shapes).toHaveLength(1);
  });
});

/* ---------- 1,000 seeded round trips ---------- */

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ['roof', 'door', 'two words', 'é ü', '[[x]]', '<b>bold</b>', 'x'.repeat(400)];

function randomBoard(random: () => number): LabelBoard {
  const pick = <T,>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
  const place = (): Point => ({ x: pick([0, 1, random()]), y: pick([0, 1, random()]) });
  let count = 0;
  let shapes: Shape[] = [];
  const total = pick([0, 1, 2, 5, 12, 40]);
  while (shapes.length < total) {
    const id = `${pick(['s', 't'])}${++count}`;
    // Clustered, so that masks overlap each other and the texts.
    const size = pick([0.02, 0.2, 0.7, 1]);
    const x = random() * (1 - size);
    const y = random() * (1 - size);
    const made = pick<() => Shape | undefined>([
      () => rect(id, x, y, size, size), () => ({ ...rect(id, x, y, size, size), kind: 'ellipse' }), () => rect(id, 0, 0, 1, 1),
      () => makePolygon(Array.from({ length: 3 + Math.floor(random() * 6) }, place), id), () => makeText(pick(WORDS), place(), id, 4 / 3),
    ])();
    if (made) shapes.push(made);
  }
  // Edits the way the editor makes them, so the numbers are as uneven as real ones.
  for (let i = 0; i < 3 && shapes.length > 0; i += 1) {
    const ids = shapes.filter(() => random() < 0.4).map((shape) => shape.id);
    shapes = groupShapes(shapes, ids, `g${++count}`);
    const moved = new Map(moveShapes(shapes.filter((shape) => ids.includes(shape.id)), random() - 0.5, random() - 0.5).map((shape) => [shape.id, shape]));
    shapes = shapes.map((shape) => moved.get(shape.id) ?? shape).map((shape) => (shape.kind === 'rect' && random() < 0.2 ? { ...shape, ...resizeBox(shape, 'se', random() - 0.5, random() - 0.5) } : shape));
  }
  return { ...emptyBoard(), shapes, mode: pick<Mode>(['all', 'one']), header: pick(['', ...WORDS]), extra: pick(['', ...WORDS]) };
}

describe('1,000 seeded round trips', () => {
  it('boards: valid sets, and the same board comes back', () => {
    let overlapping = 0;
    for (let seed = 1; seed <= 1000; seed += 1) {
      const board = randomBoard(seeded(seed));
      const set = viaFile(toSet(board, info));
      expect(validate(set), `seed ${seed}`).toEqual([]);
      const { boards, leftOut, lastId } = setToBoards(set);
      expect(leftOut).toEqual([]);
      // Numbers a hair outside the picture are put back on its edge, so shapes are compared to nine places.
      const round = (value: unknown) => JSON.parse(JSON.stringify(value), (_, part: unknown) => (typeof part === 'number' ? Number(part.toFixed(9)) + 0 : part)) as unknown;
      expect(round(boards), `seed ${seed}`).toEqual(round([board]));
      for (const shape of board.shapes) expect(Number(shape.id.slice(1))).toBeLessThanOrEqual(lastId);
      // Saving what was read changes nothing at all.
      expect(viaFile(toSet(boards[0]!, info)), `seed ${seed}`).toEqual(set);
      if (itemOf(set).masks.filter((mask) => mask.answer !== undefined).length > 1) overlapping += 1;
    }
    expect(overlapping).toBeGreaterThan(100);
  }, 60_000);
  it('content: the same labels come back, to the last digit', () => {
    for (let seed = 1; seed <= 1000; seed += 1) {
      const random = seeded(seed);
      const digits = 10 ** Math.floor(random() * 7);
      const number = (max: number) => Math.floor(random() * max * digits) / digits;
      const labels = Array.from({ length: 1 + Math.floor(random() * 12) }, (_, i) => {
        const x = number(99);
        const y = number(99);
        const whole = random() < 0.1;
        return { id: `label-${i}`, text: WORDS[i % WORDS.length]!, ...(whole ? { x: 0, y: 0, w: 100, h: 100 } : { x, y, w: 1 / digits + number(99 - x), h: 1 / digits + number(99 - y) }) };
      }).map((label) => ({ ...label, w: Number(label.w.toFixed(6)), h: Number(label.h.toFixed(6)) }));
      const picture: LabelSet = { id: 'picture-1', image: { ...labelIt.image }, labels };
      expect(() => parseSet(picture)).not.toThrow();
      const set = viaFile(labelSetsToSet([picture], info));
      expect(validate(set), `seed ${seed}`).toEqual([]);
      expect(setToLabelSets(set), `seed ${seed}`).toStrictEqual({ pictures: [picture], leftOut: [] });
      // Through the editor and back: every mask keeps its words.
      const again = toSet(setToBoards(set).boards[0]!, info);
      expect(itemOf(again).masks.map(({ id, answer }: Mask) => [id, answer])).toEqual(labels.map(({ id, text }) => [id, text]));
    }
  }, 60_000);
});
