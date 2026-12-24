import { describe, expect, it } from 'vitest';
import { convertSet, type ConvertResult } from '../../src/study-set/convert';
import { ITEM_KINDS, type ItemKind, type StudyItem, type StudySet } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

type Obj = Record<string, any>;
const T = '2026-12-18T17:00:00Z';
const NOW = '2026-12-24T08:00:00Z';
const common = (id: string, kind: string) => ({ id, kind, status: 'sample', tags: [], sourceIds: [], created: T, updated: T });
const term = (id: string, front: string, back: string, more: Obj = {}) => ({ ...common(id, 'term'), front, back, ...more });
const mcq = (id: string, stem: string, texts: string[], answer: string[], more: Obj = {}) => ({
  ...common(id, 'mcq'), stem, answerType: answer.length > 1 ? 'multiple' : 'single',
  choices: texts.map((text, i) => ({ id: 'abcdefgh'[i], text })), answer, rationale: '', choiceRationales: {}, ...more,
});
const cloze = (id: string, text: string, distractors: string[] = []) => ({ ...common(id, 'cloze'), text, distractors });
const sort = (id: string) => ({
  ...common(id, 'sort'),
  groups: [{ id: 'g1', name: 'fruit' }, { id: 'g2', name: 'colour' }],
  entries: [
    { id: 'e1', text: 'apple', group: 'g1' }, { id: 'e2', text: 'red', group: 'g2' },
    { id: 'e3', text: 'pear', group: 'g1' }, { id: 'e4', text: 'blue', group: 'g2' },
  ],
});
const setOf = (...items: Obj[]): StudySet => ({
  format: 'cueory-study-set', version: 1, id: 'set-neutral-01', title: 'Neutral words', description: '', language: 'en',
  created: T, updated: T, author: { name: '', origin: 'user' }, sample: true,
  scope: { course: 'fundamentals', module: '', objectives: [] }, tags: [], sources: [], assets: [],
  items: items as unknown as StudyItem[],
});
const run = (target: ItemKind, ...items: Obj[]) => convertSet(setOf(...items), target, { now: NOW });
const made = (result: ConvertResult) => result.set.items as Obj[];
const counts = (r: ConvertResult) => [r.converted.length, r.defaulted.length, r.refused.length, r.tooLong.length];
/** New items point at originals that are not in the result, which the validator only warns about. */
const errors = (set: StudySet) => validate(set).filter((p) => !(p.level === 'warning' && p.code === 'missing-original'));
const capitals = [term('t1', 'France', 'Paris'), term('t2', 'Japan', 'Tokyo'), term('t3', 'Peru', 'Lima'), term('t4', 'Kenya', 'Nairobi')];

describe('study set conversion rows', () => {
  it('term to mcq: takes three distractors from the other backs, the same way every time', () => {
    const result = run('mcq', ...capitals);
    expect(counts(result)).toEqual([0, 4, 0, 0]);
    const first = made(result)[0]!;
    expect(first).toMatchObject({ id: 't1-to-mcq', derivedFrom: 't1', stem: 'France', status: 'sample', created: NOW, updated: NOW });
    expect(first.choices.map((c: Obj) => c.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(first.choices.map((c: Obj) => c.text).sort()).toEqual(['Lima', 'Nairobi', 'Paris', 'Tokyo']);
    expect(first.answer).toEqual([first.choices.find((c: Obj) => c.text === 'Paris').id]);
    expect(run('mcq', ...capitals)).toEqual(result);
    expect(errors(result.set)).toEqual([]);
  });

  it('term to mcq: backs that read like the answer or each other do not count', () => {
    const result = run('mcq', term('t1', 'a', 'Paris'), term('t2', 'b', ' paris. '), term('t3', 'c', 'Lima'), term('t4', 'd', 'LIMA'), term('t5', 'e', 'Oslo'));
    expect(result.refused.map((e) => e.sourceId)).toContain('t1');
  });

  it('term to cloze: uses the blank when there is one, else blanks the whole back', () => {
    const result = run('cloze', term('t1', 'Sky', 'The sky is blue today', { blank: 'blue' }), term('t2', 'Grass', 'green'));
    expect(made(result).map((i) => i.text)).toEqual(['The sky is [[blue]] today', 'Grass: [[green]]']);
    expect(counts(result)).toEqual([1, 1, 0, 0]);
    expect(run('cloze', term('t1', 'x', 'a|b')).refused).toHaveLength(1);
  });

  it('term to sort: one item from all the cards, grouped by back', () => {
    const cards = [term('t1', 'apple', 'fruit'), term('t2', 'red', 'colour'), term('t3', 'pear', 'fruit'), term('t4', 'blue', 'colour')];
    const result = run('sort', ...cards);
    expect(counts(result)).toEqual([0, 4, 0, 0]);
    expect(made(result)).toHaveLength(1);
    expect(made(result)[0]!.groups.map((g: Obj) => g.name)).toEqual(['fruit', 'colour']);
    expect(made(result)[0]!.entries).toHaveLength(4);
    expect(errors(result.set)).toEqual([]);
    expect(counts(run('sort', ...cards.slice(0, 3)))).toEqual([0, 0, 3, 0]);
    expect(counts(run('sort', ...capitals, term('t5', 'Chile', 'Santiago')))).toEqual([0, 0, 5, 0]);
  });

  it('term to note: refused while the notebook has no table block', () => {
    expect(run('note', capitals[0]!).refused[0]!.reason).toBe('Cards cannot become notebook pages.');
  });

  it('mcq to term: joins several answers and keeps the rest in ext.fromMcq', () => {
    const result = run('term', mcq('q1', 'Pick fruit', ['apple', 'red', 'pear'], ['a', 'c'], { rationale: 'Both grow.' }));
    expect(counts(result)).toEqual([0, 1, 0, 0]);
    expect(made(result)[0]).toMatchObject({ front: 'Pick fruit', back: 'apple; pear', ext: { fromMcq: { distractors: [{ id: 'b', text: 'red' }], rationale: 'Both grow.' } } });
  });

  it('mcq to cloze: only a single answer of one to three words', () => {
    const result = run('cloze', mcq('q1', 'Capital of France?', ['Paris', 'Lima'], ['a']), mcq('q2', 'Long?', ['one two three four', 'no'], ['a']), mcq('q3', 'Both?', ['a', 'b'], ['a', 'b']));
    expect(counts(result)).toEqual([0, 1, 2, 0]);
    expect(made(result)[0]).toMatchObject({ text: 'Capital of France? [[Paris]]', distractors: ['Lima'] });
  });

  it('cloze to term: one card per blank, with alternatives on the back', () => {
    const result = run('term', cloze('c1', '[[Red|Crimson]] and [[blue|navy|azure]] mix.'));
    expect(counts(result)).toEqual([0, 1, 0, 0]);
    expect(made(result).map((i) => [i.id, i.front, i.back])).toEqual([
      ['c1-to-term', '____ and blue mix.', 'Red; or Crimson'],
      ['c1-to-term-2', 'Red and ____ mix.', 'blue; or navy; or azure'],
    ]);
  });

  it('cloze to mcq: pads from other blanks, never offers an accepted alternative, refuses too few', () => {
    const result = run('mcq', cloze('c1', 'Sky is [[blue|azure]].', ['azure']), cloze('c2', 'Grass is [[green]].'), cloze('c3', 'Sun is [[yellow]].'));
    expect(counts(result)).toEqual([0, 3, 0, 0]);
    expect(made(result)[0]!.stem).toBe('Sky is ____.');
    expect(made(result)[0]!.choices.map((c: Obj) => c.text).sort()).toEqual(['blue', 'green', 'yellow']);
    expect(run('mcq', cloze('c1', '[[a]] [[b]]')).refused).toHaveLength(1);
    expect(run('mcq', cloze('c1', 'Sky is [[blue]].', ['red'])).refused).toHaveLength(1);
  });

  it('sort to term: one card per entry, the sort counted once', () => {
    const result = run('term', sort('s1'));
    expect(counts(result)).toEqual([1, 0, 0, 0]);
    expect(made(result).map((i) => [i.front, i.back])).toEqual([['apple', 'fruit'], ['red', 'colour'], ['pear', 'fruit'], ['blue', 'colour']]);
  });

  it('never gives a new item the id of any source item, so derivedFrom always means the original', () => {
    const result = run('term', sort('s1'), sort('s1-to-term'));
    const ids = made(result).map((i) => i.id);
    expect(ids).toHaveLength(8);
    expect(new Set(ids).size).toBe(8);
    expect(ids).not.toContain('s1-to-term');
    expect(made(result).map((i) => i.derivedFrom)).toEqual([...Array(4).fill('s1'), ...Array(4).fill('s1-to-term')]);
  });

  it('sort to mcq: one question per entry, the groups as choices', () => {
    const result = run('mcq', sort('s1'));
    expect(counts(result)).toEqual([1, 0, 0, 0]);
    expect(made(result)).toHaveLength(4);
    expect(made(result)[1]).toMatchObject({ stem: 'Which group does “red” belong to?', answer: ['b'] });
    expect(errors(result.set)).toEqual([]);
  });

  it('copies items already of the target kind and never gives a new item their id', () => {
    const result = run('term', term('s1-to-term', 'kept', 'as is'), sort('s1'));
    expect(made(result)[0]).toEqual(term('s1-to-term', 'kept', 'as is'));
    expect(made(result)[1]!.id).toBe('s1-to-term-2');
  });

  it('refuses unknown kinds and pairings with no rule, and keeps ids valid', () => {
    const result = run('term', { ...common('u1', 'hologram') }, { ...common('n1', 'note'), title: 'Fruit', doc: null, courseId: 'fundamentals' });
    expect(counts(result)).toEqual([0, 0, 2, 0]);
    const long = 'x'.repeat(64);
    const renamed = convertSet(setOf(sort(long)), 'term', { idPrefix: 'copy.' });
    expect(errors(renamed.set)).toEqual([]);
    expect(new Set(made(renamed).map((i) => i.id)).size).toBe(4);
  });
});

describe('study set conversion limits', () => {
  it('reports an over-long item with the limit and never truncates it', () => {
    const long = 'word '.repeat(70);
    const result = run('mcq', term('t0', 'long', long), ...capitals);
    expect(result.tooLong).toEqual([{ sourceId: 't0', reason: expect.any(String), limit: 300 }]);
    expect(made(result).every((i) => i.choices.every((c: Obj) => c.text.length <= 300 && c.text !== long.slice(0, 300)))).toBe(true);
    expect(run('cloze', term('t1', 'f'.repeat(600), 'b'.repeat(10))).tooLong[0]!.limit).toBe(500);
    expect(run('term', mcq('q1', 's'.repeat(601), ['a', 'b'], ['a'])).tooLong[0]!.limit).toBe(600);
    expect(run('cloze', mcq('q1', 'stem', ['yes', 'n'.repeat(201)], ['a'])).tooLong[0]!.limit).toBe(200);
    expect(run('mcq', cloze('c1', '[[z]]', ['1', '2', '3', '4', '5', '6', '7', '8'])).tooLong[0]!.limit).toBe(8);
  });

  it('leaves out all of an expanding item when one part is too long', () => {
    const item = sort('s1');
    item.entries[2]!.text = 'p'.repeat(601);
    const result = run('term', item);
    expect(counts(result)).toEqual([0, 0, 0, 1]);
    expect(made(result)).toEqual([]);
  });

  it('does not change the source set', () => {
    const set = setOf(...capitals, sort('s1'), cloze('c1', '[[red]]'));
    const before = structuredClone(set);
    for (const kind of ITEM_KINDS) convertSet(set, kind);
    expect(set).toEqual(before);
  });
});

function generator(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = <V>(values: readonly V[]): V => values[int(0, values.length - 1)]!;
  return { next, int, pick };
}

function randomSet(seed: number): StudySet {
  const { next, int, pick } = generator(seed);
  const words = ['apple', 'Apple.', 'pear', 'red', 'blue', 'Paris', 'Lima', 'a|b', 'x]y', '[[z', '?!', '1.5', 'fruit', 'colour'];
  const text = (max: number) => {
    if (next() < 0.06) return pick(['w', 'v']).repeat(pick([200, 201, 300, 301, 500, 501, 600, max])).slice(0, max);
    return Array.from({ length: int(1, 4) }, () => pick(words)).join(' ').slice(0, max);
  };
  const blankWord = () => pick(['apple', 'red', 'Lima', 'pear', 'a b c', 'w'.repeat(int(1, 310))]);
  const items = Array.from({ length: int(0, 14) }, (_, i): Obj => {
    const id = `i${i}`;
    switch (pick(['term', 'term', 'term', 'term', 'mcq', 'cloze', 'sort', 'note', 'occlusion', 'diagram', 'math', 'hologram'])) {
      case 'term': {
        const back = next() < 0.5 ? pick(['fruit', 'colour', 'city']) : text(1200);
        return term(id, text(600), back, next() < 0.3 ? { blank: back.split(' ')[0] } : {});
      }
      case 'mcq': {
        const n = int(2, 8);
        const answer = 'abcdefgh'.slice(0, next() < 0.7 ? 1 : int(2, n)).split('');
        return mcq(id, text(1000), Array.from({ length: n }, () => text(300)), answer, { choiceRationales: { a: text(600) } });
      }
      case 'cloze': {
        const blanks = Array.from({ length: next() < 0.7 ? 1 : 3 }, () => `[[${blankWord()}${next() < 0.3 ? '|other' : ''}]]`);
        return cloze(id, `It is ${blanks.join(' and ')}.`.length <= 500 ? `It is ${blanks.join(' and ')}.` : '[[apple]]',
          Array.from({ length: int(0, 8) }, () => text(200)));
      }
      case 'sort': {
        const item = sort(id);
        if (next() < 0.3) item.groups[1]!.name = pick(['Fruit.', 'g'.repeat(301), 'g'.repeat(1300)]);
        if (next() < 0.3) item.entries[0]!.text = text(1100);
        return item;
      }
      case 'note': return { ...common(id, 'note'), title: 'Fruit', doc: null, courseId: 'fundamentals' };
      case 'occlusion': return { ...common(id, 'occlusion'), asset: 'img1', masks: [], texts: [], mode: 'all' };
      case 'diagram': return { ...common(id, 'diagram'), shapes: [], links: [] };
      case 'math': return { ...common(id, 'math'), activity: 'quiz', order: [], kicker: 'Count', art: { name: 'fruit', note: 'ripe' }, choices: ['1', '2'], crossed: [] };
      default: return common(id, 'hologram');
    }
  });
  const set = setOf(...items);
  set.assets = [{ id: 'img1', kind: 'image', path: '/sample/fruit.svg', alt: 'fruit', width: 10, height: 10, credit: 'sample' }];
  return set;
}

describe('study set conversion properties', () => {
  it('always gives a valid set and counts every source item once (300 sets, every target)', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const set = randomSet(seed);
      expect(validate(set), `seed ${seed} source`).toEqual([]);
      for (const target of ITEM_KINDS) {
        const result = convertSet(set, target, { now: NOW });
        const where = `seed ${seed} to ${target}`;
        expect(errors(result.set), where).toEqual([]);
        const sources = [result.converted, result.defaulted, result.refused, result.tooLong].flat().map((e) => e.sourceId);
        expect(sources.sort(), where).toEqual(set.items.map((item) => item.id).sort());
        expect(result.set.items.every((item) => item.kind === target), where).toBe(true);
      }
    }
  }, 60_000);
});

describe('the 2,000 items a set can hold', () => {
  it('a conversion that makes more stops at the limit and names what had no room, whole items only', () => {
    // Three blanks each: 666 lines make 1,998 cards, and the next line does not fit.
    const lines = Array.from({ length: 700 }, (_, i) => cloze(`line-${i}`, 'A [[pear]], a [[plum]] and a [[fig]].'));
    const result = run('term', ...lines, term('last', 'Sky', 'blue'));
    expect(made(result)).toHaveLength(1999);
    expect(errors(result.set)).toEqual([]);
    expect(result.refused.map((entry) => entry.sourceId)).toEqual(lines.slice(666).map((line) => line.id));
    expect(result.refused[0]!.reason).toBe('The new set is full: it can hold at most 2000 items.');
    expect(result.converted.at(-1)!.sourceId).toBe('last');
  });
  it('an item that is already the right kind is named too when there is no room', () => {
    const lines = Array.from({ length: 500 }, (_, i) => cloze(`line-${i}`, 'A [[pear]], a [[plum]], a [[fig]] and a [[lime]].'));
    const result = run('term', ...lines, term('last', 'Sky', 'blue'));
    expect(made(result)).toHaveLength(2000);
    expect(result.refused.map((entry) => entry.sourceId)).toEqual(['last']);
    expect(errors(result.set)).toEqual([]);
  });
});
