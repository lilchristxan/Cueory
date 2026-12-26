import { describe, expect, it } from 'vitest';
import { canonicalize, MAX_FILE_BYTES, migrate, MIGRATIONS, parse, serialize } from '../../src/study-set/json';
import type { StudySet } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';
import { randomSet, seeded } from './study-set-random';

type Obj = Record<string, any>;
const T = '2026-12-18T17:00:00Z';
const base = (id: string, kind: string) => ({ id, kind, status: 'draft', tags: [], sourceIds: [], created: T, updated: T });
const term = (id = 'one'): Obj => ({ ...base(id, 'term'), front: 'apple', back: 'fruit' });
const setOf = (items: Obj[], more: Obj = {}): StudySet => ({
  format: 'cueory-study-set', version: 1, id: 'set-json-test', title: 'Foods', description: '', language: 'en', created: T, updated: T,
  author: { name: '', origin: 'user' }, sample: false, scope: { course: '', module: '', objectives: [] }, tags: [], sources: [],
  assets: [], items, ...more,
}) as unknown as StudySet;

function read(source: string): StudySet {
  const result = parse(source);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.set;
}
const codes = (source: string): string[] => {
  const result = parse(source);
  return result.ok ? ['ok'] : result.problems.map((problem) => problem.code);
};

/** The same data with every object's keys added in another order. */
function shuffledKeys(value: unknown, random: () => number): unknown {
  if (Array.isArray(value)) return value.map((entry) => shuffledKeys(entry, random));
  if (typeof value !== 'object' || value === null) return value;
  const keys = Object.keys(value).map((key) => [random(), key] as const).sort((a, b) => a[0] - b[0]);
  return Object.fromEntries(keys.map(([, key]) => [key, shuffledKeys((value as Obj)[key], random)]));
}

describe('study set JSON: 1,000 seeded random sets', () => {
  const sets = Array.from({ length: 1000 }, (_, seed) => randomSet(seed + 1));

  it('covers every kind, an unknown kind and unknown fields', () => {
    const kinds = new Set(sets.flatMap((set) => set.items.map((item) => item.kind)));
    expect([...kinds].sort()).toEqual(['case', 'cloze', 'diagram', 'flowchart', 'math', 'mcq', 'note', 'occlusion', 'sort', 'term']);
    expect(sets.some((set) => 'later' in set)).toBe(true);
  });
  it('parse(serialize(set)) equals the canonical set, and writing it again gives the same text', () => {
    for (const set of sets) {
      const file = serialize(set);
      const back = read(file);
      expect(back).toStrictEqual(canonicalize(set));
      expect(serialize(back)).toBe(file);
    }
  });
  it('keeps every item, id and unknown value, and never changes the set it was given', () => {
    for (const set of sets) {
      const before = structuredClone(set);
      const back = read(serialize(set));
      expect(set).toStrictEqual(before);
      expect(back.items.map((item) => [item.id, item.kind])).toEqual(set.items.map((item) => [item.id, item.kind]));
      set.items.forEach((item, index) => {
        const kept = back.items[index] as Obj;
        if (item.kind === 'flowchart') expect(kept).toStrictEqual(item);
        else if (item.kind !== 'math') {
          if ('color' in item) expect(kept.ext.color).toStrictEqual(item.color);
          // `note` is an unknown field here, and sometimes an `ext` entry too: both survive.
          if ('note' in item) expect(kept.ext[item.ext ? 'note-2' : 'note']).toStrictEqual(item.note);
          if (item.ext) expect(kept.ext).toMatchObject(item.ext);
        }
      });
      if ('later' in set) expect((back.ext as Obj)[set.ext ? 'later-2' : 'later']).toStrictEqual((set as Obj).later);
    }
  });
  it('gives the same text whatever order the keys were added in', () => {
    const random = seeded(7);
    for (const set of sets.slice(0, 200)) {
      expect(serialize(shuffledKeys(set, random) as StudySet)).toBe(serialize(set));
    }
  });
});

describe('study set JSON: canonical form', () => {
  it('writes this exact text', () => {
    expect(serialize(setOf([{ back: 'fruit', color: 'red', front: 'cafe\u0301\r\nbar', ...base('one', 'term') }]))).toBe(`{
  "format": "cueory-study-set",
  "version": 1,
  "id": "set-json-test",
  "title": "Foods",
  "description": "",
  "language": "en",
  "created": "${T}",
  "updated": "${T}",
  "author": {
    "name": "",
    "origin": "user"
  },
  "sample": false,
  "scope": {
    "course": "",
    "module": "",
    "objectives": []
  },
  "tags": [],
  "sources": [],
  "assets": [],
  "items": [
    {
      "id": "one",
      "kind": "term",
      "status": "draft",
      "created": "${T}",
      "updated": "${T}",
      "tags": [],
      "sourceIds": [],
      "front": "caf\u00e9\\nbar",
      "back": "fruit",
      "ext": {
        "color": "red"
      }
    }
  ]
}
`);
  });
  it('leaves addresses as they are, because another spelling can be another file', () => {
    const asset = { id: 'img', kind: 'image', path: '/cafe\u0301.svg', alt: 'cafe\u0301', width: 1, height: 1, credit: '' };
    const back = read(serialize(setOf([], { assets: [asset] })));
    expect(back.assets[0]).toMatchObject({ path: '/cafe\u0301.svg', alt: 'caf\u00e9' });
  });
  it('never merges two ids that differ only in how a letter is written', () => {
    const item = {
      ...base('one', 'sort'), groups: [{ id: 'cafe\u0301', name: 'a' }, { id: 'caf\u00e9', name: 'b' }],
      entries: ['cafe\u0301', 'caf\u00e9', 'cafe\u0301', 'caf\u00e9'].map((group, i) => ({ id: `e${i}`, text: 'x', group })),
    };
    expect(read(serialize(setOf([item]))).items[0]).toStrictEqual(item);
  });
  it('leaves an unknown field inside a known record exactly as it was', () => {
    const later = { label: 'cafe\u0301\r\nbar', text: 'cafe\u0301' };
    const source = { id: 's1', title: 'cafe\u0301', url: 'https://example.org/', license: '', later };
    const item = { ...base('one', 'mcq'), stem: 'Pick', answerType: 'single', choices: [{ id: 'a', text: 'cafe\u0301', later }, { id: 'b', text: 'y' }], answer: ['a'], rationale: '', choiceRationales: { a: 'cafe\u0301' }, scope: { later } };
    const back = read(serialize(setOf([item], { sources: [source], scope: { course: '', module: '', objectives: [], later } })));
    expect(back.sources[0]).toStrictEqual({ ...source, title: 'caf\u00e9' });
    expect((back.scope as Obj).later).toStrictEqual(later);
    expect(back.items[0]).toMatchObject({ scope: { later }, choiceRationales: { a: 'caf\u00e9' }, choices: [{ text: 'caf\u00e9', later }, {}] });
  });
  it('cleans the text inside a notebook document at any depth, and nothing else in it', () => {
    const doc = { type: 'doc', content: [{ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cafe\u0301', marks: [{ type: 'link', attrs: { href: '/cafe\u0301/' } }] }] }] }] };
    const back = read(serialize(setOf([{ ...base('one', 'note'), title: 'x', doc, courseId: 'fundamentals' }]))).items[0] as Obj;
    const text = back.doc.content[0].content[0].content[0];
    expect([text.text, text.marks[0].attrs.href]).toEqual(['caf\u00e9', '/cafe\u0301/']);
  });
  it('keeps a blank that ends just before an accent, so the card can still be read', () => {
    const card = { ...term(), back: 'cafe\u0301', blank: 'cafe' };
    const back = read(serialize(setOf([card]))).items[0];
    expect(back).toStrictEqual(card);
    expect(read(serialize(setOf([{ ...card, blank: 'cafe\u0301' }]))).items[0]).toMatchObject({ back: 'caf\u00e9', blank: 'caf\u00e9' });
  });
  it('never makes text longer, so a full-length title still fits', () => {
    // U+0958 is two characters in NFC.
    const title = '\u0958'.repeat(120);
    expect(read(serialize(setOf([term()], { title }))).title).toBe(title);
  });
  it('drops undefined and writes negative zero as zero', () => {
    const back = read(serialize(setOf([{ ...term(), hint: undefined, ext: { n: -0 } }]))).items[0] as Obj;
    expect('hint' in back).toBe(false);
    expect(Object.is(back.ext.n, 0)).toBe(true);
  });
  it('keeps a "__proto__" key as plain data', () => {
    const source = serialize(setOf([term()])).replace('"front"', '"__proto__": { "polluted": true }, "front"');
    const item = read(source).items[0] as Obj;
    expect(Object.keys(item.ext)).toEqual(['__proto__']);
    expect(item.polluted).toBeUndefined();
    expect(({} as Obj).polluted).toBeUndefined();
  });
});

describe('study set JSON: answers are not hidden by the clean-up', () => {
  it('leaves a stray math answer on the item, where the validator refuses it', () => {
    const item = { ...base('one', 'math'), activity: 'quiz', order: [], kicker: '', art: { name: 'a', note: 'b' }, choices: ['x', 'y'], crossed: [], rightIndex: 1 };
    expect(codes(serialize(setOf([item])))).toEqual(['answer-outside-solution']);
    const { rightIndex, ...rest } = item;
    expect(codes(serialize(setOf([{ ...rest, solution: { rightIndex } }])))).toEqual(['solution-not-allowed']);
    expect(codes(serialize(setOf([rest])))).toEqual(['ok']);
  });
});

describe('study set JSON: files that cannot be read', () => {
  const text = (more: Obj) => JSON.stringify({ ...setOf([term()]), ...more });
  it('says why, one plain reason each', () => {
    expect(codes('{')).toEqual(['not-json']);
    expect(codes('')).toEqual(['not-json']);
    expect(codes('[]')).toEqual(['not-object']);
    expect(codes('null')).toEqual(['not-object']);
    expect(codes('{"cards":[]}')).toEqual(['wrong-format']);
    expect(codes(text({ version: 2 }))).toEqual(['newer-version']);
    for (const version of [0, -1, 1.5, '1', null]) expect(codes(text({ version }))).toEqual(['unsupported-version']);
  });
  it('refuses a newer file before looking at anything else in it', () => {
    expect(codes('{"format":"cueory-study-set","version":99,"items":"?"}')).toEqual(['newer-version']);
  });
  it('returns every validator problem of a damaged set, without throwing', () => {
    const damaged = { format: 'cueory-study-set', version: 1, ext: 3, extra: 1, items: [null, 4, { kind: 'term', color: 1, ext: 'x' }, []] };
    const result = parse(JSON.stringify(damaged));
    expect(result.ok).toBe(false);
    expect(result.problems.map((problem) => `${problem.code} ${problem.path}`)).toEqual(expect.arrayContaining([
      'required title', 'wrong-type ext', 'not-object items[0]', 'not-object items[1]', 'not-object items[3]', 'wrong-type items[2].ext',
    ]));
  });
  it('gives warnings back with a set that is still valid', () => {
    const result = parse(text({ items: [{ ...term(), derivedFrom: 'gone' }] }));
    expect(result.ok).toBe(true);
    expect(result.problems.map((problem) => problem.code)).toEqual(['missing-original']);
  });
  it('refuses a file over 8 MB, counted in bytes', () => {
    expect(codes(' '.repeat(MAX_FILE_BYTES + 1))).toEqual(['too-large']);
    expect(codes('é'.repeat(MAX_FILE_BYTES / 2 + 1))).toEqual(['too-large']);
    const file = serialize(setOf([term()]));
    expect(codes(file + ' '.repeat(MAX_FILE_BYTES - file.length))).toEqual(['ok']);
  });
  it('refuses endless nesting instead of crashing', () => {
    expect(codes(text({ later: 0 }).replace('"later":0', `"later":${'['.repeat(200_000)}${']'.repeat(200_000)}`))).toEqual(['not-json']);
  });
  it('refuses nesting that a tool could not copy or save later', () => {
    const nested = (depth: number) => text({ later: 0 }).replace('"later":0', `"later":${'{"a":'.repeat(depth)}1${'}'.repeat(depth)}`);
    expect(codes(nested(100))).toEqual(['ok']);
    for (const depth of [250, 2000, 5000]) expect(codes(nested(depth)), `${depth}`).toEqual(['not-json']);
  });
  it('opens only what it can open again after a save', () => {
    const opened: number[] = [];
    for (let depth = 190; depth <= 202; depth += 1) {
      const result = parse(text({ later: 0 }).replace('"later":0', `"later":${'{"a":'.repeat(depth)}1${'}'.repeat(depth)}`));
      if (!result.ok) continue;
      opened.push(depth);
      expect(codes(serialize(result.set)), `${depth}`).toEqual(['ok']);
    }
    expect(opened).toContain(190);
    expect(opened).not.toContain(202);
  });
  it('opens a file of exactly 8 MB again after a save', () => {
    const items = Array.from({ length: 2000 }, (_, index) => ({ ...term(), id: `t${index}` }));
    const room = MAX_FILE_BYTES - JSON.stringify(canonicalize(setOf(items, { ext: { later: '' } }) as unknown as StudySet)).length;
    const file = serialize(setOf(items, { ext: { later: 'x'.repeat(room) } }) as unknown as StudySet);
    expect(new TextEncoder().encode(file)).toHaveLength(MAX_FILE_BYTES);
    expect(codes(file)).toEqual(['ok']);
  });
  it('refuses a number too large to write again', () => {
    for (const number of ['1e999', '-1e999']) expect(codes(text({ ext: { later: 0 } }).replace('"later":0', `"later":${number}`))).toEqual(['not-json']);
  });
  it('writes a very large set without spaces, so it can be opened again', () => {
    const items = Array.from({ length: 2000 }, (_, index) => ({ ...term(), id: `t${index}`, tags: Array.from({ length: 500 }, () => 'x') }));
    const file = JSON.stringify(setOf(items));
    expect(codes(file)).toEqual(['ok']);
    expect(JSON.stringify(setOf(items), null, 2).length).toBeGreaterThan(MAX_FILE_BYTES);
    expect(codes(serialize(setOf(items) as unknown as StudySet))).toEqual(['ok']);
  });
  it('reads a file that starts with a byte order mark', () => {
    expect(codes(`\uFEFF${serialize(setOf([term()]))}`)).toEqual(['ok']);
  });
});

describe('study set JSON: migrations', () => {
  it('has none for version 1', () => {
    expect(MIGRATIONS).toEqual({});
    const set = setOf([term()]) as unknown as Obj;
    expect(migrate(set)).toBe(set);
  });
  it('runs each step in order and sets the version itself', () => {
    const steps = {
      1: (set: Obj) => ({ ...set, trail: [...(set.trail ?? []), 'to 2'] }),
      2: (set: Obj) => ({ ...set, trail: [...set.trail, 'to 3'] }),
    };
    const old = { version: 1 };
    expect(migrate(old, steps, 3)).toEqual({ version: 3, trail: ['to 2', 'to 3'] });
    expect(migrate({ version: 2, trail: [] }, steps, 3)).toEqual({ version: 3, trail: ['to 3'] });
    expect(old).toEqual({ version: 1 });
  });
  it('refuses to skip a missing step', () => {
    expect(() => migrate({ version: 1 }, {}, 2)).toThrow('no migration from version 1');
  });
});

it('the random sets are valid, so the round trip tests real sets', () => {
  expect(validate(canonicalize(randomSet(3))).filter((problem) => problem.level === 'error')).toEqual([]);
});
