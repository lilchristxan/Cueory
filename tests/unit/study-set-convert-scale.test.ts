import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudyItem, StudySet } from '../../src/study-set/types';

/** How much text was compared and how many things were put in order: the work that must not grow with cards × cards. */
const work = vi.hoisted(() => ({ compared: 0, ordered: 0 }));
vi.mock('../../src/islands/learn', async (original) => {
  const real = await original<typeof import('../../src/islands/learn')>();
  return { ...real, normalize: (text: string) => { work.compared += 1; return real.normalize(text); } };
});
vi.mock('../../src/islands/cards', async (original) => {
  const real = await original<typeof import('../../src/islands/cards')>();
  const order: typeof real.order = (ids, ...rest) => { work.ordered += ids.length; return real.order(ids, ...rest); };
  return { ...real, order };
});
const { convertSet } = await import('../../src/study-set/convert');

type Obj = Record<string, any>;
const T = '2026-12-18T17:00:00Z';
const common = (id: string, kind: string) => ({ id, kind, status: 'draft', tags: [], sourceIds: [], created: T, updated: T });
const term = (id: string, front: string, back: string) => ({ ...common(id, 'term'), front, back });
const cloze = (id: string, text: string, distractors: string[] = []) => ({ ...common(id, 'cloze'), text, distractors });
const setOf = (items: Obj[]): StudySet => ({
  format: 'cueory-study-set', version: 1, id: 'set-scale-01', title: 'Neutral words', description: '', language: 'en',
  created: T, updated: T, author: { name: '', origin: 'user' }, sample: false,
  scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [], items: items as unknown as StudyItem[],
});
const many = (n: number, make: (i: number) => Obj) => Array.from({ length: n }, (_, i) => make(i));
const ROWS: Record<string, (i: number) => Obj> = {
  term: (i) => term(`c${i}`, `word ${i}`, `meaning number ${i}`),
  cloze: (i) => cloze(`z${i}`, `Item ${i} is [[answer ${i}]].`),
  'term, half with one prompt': (i) => term(`c${i}`, i % 2 ? 'A thing' : `word ${i}`, `meaning number ${i}`),
  'cloze, half with one sentence': (i) => cloze(`z${i}`, `Item ${i % 2 ? 'x' : i} is [[answer ${i}]].`),
};

describe('converting a big set to questions', () => {
  beforeEach(() => { work.compared = 0; work.ordered = 0; });

  for (const [kind, make] of Object.entries(ROWS)) {
    it(`${kind}: the work per item is the same for 2,000 as for 200`, () => {
      const perItem = (n: number) => {
        work.compared = 0;
        work.ordered = 0;
        expect(convertSet(setOf(many(n, make)), 'mcq').defaulted).toHaveLength(n);
        return (work.compared + work.ordered) / n;
      };
      const small = perItem(200);
      expect(perItem(2000)).toBeLessThanOrEqual(small * 1.1);
    });

    it(`${kind}: the same set gives the same questions, with different wrong choices from one item to the next`, () => {
      const set = setOf(many(60, make));
      const first = convertSet(set, 'mcq');
      expect(convertSet(structuredClone(set), 'mcq')).toEqual(first);
      const wrong = (first.set.items as Obj[]).map((item) => item.choices.filter((c: Obj) => c.id !== item.answer[0]).map((c: Obj) => c.text));
      for (const texts of wrong) expect(new Set(texts).size).toBe(texts.length);
      expect(new Set(wrong.flat()).size).toBeGreaterThan(30);
    });
  }

  it('a wording that is too long to be a choice does not hide a shorter one that reads the same', () => {
    const long = `Lima${'!'.repeat(300)}`;
    const cards = [term('t1', 'a', 'Paris'), term('t2', 'b', long), term('t3', 'c', 'Lima'), term('t4', 'd', 'Oslo'), term('t5', 'e', 'Rome')];
    const result = convertSet(setOf(cards), 'mcq');
    expect((result.set.items[0] as Obj).choices.map((c: Obj) => c.text).sort()).toEqual(['Lima', 'Oslo', 'Paris', 'Rome']);
  });
});

describe('a wrong choice is never another right answer', () => {
  const textsOf = (items: Obj[], id: string) => {
    const made = (convertSet(setOf(items), 'mcq').set.items as Obj[]).find((item) => item.derivedFrom === id);
    return made?.choices.map((choice: Obj) => choice.text) as string[] | undefined;
  };

  it('cards: the answers of every card that asks the same are left out', () => {
    const cards = [
      term('t1', 'A fruit', 'apple'), term('t2', 'A fruit', 'pear'), term('t3', 'a  fruit.', 'plum'),
      term('t4', 'A colour', 'red'), term('t5', 'A colour', 'blue'), term('t6', 'A city', 'Lima'),
    ];
    for (const [id, right] of [['t1', 'apple'], ['t2', 'pear'], ['t3', 'plum']] as const) {
      expect(textsOf(cards, id)!.sort()).toEqual(['Lima', right, 'blue', 'red'].sort());
    }
  });

  it('cards: too few choices left is refused with the usual reason', () => {
    const cards = [
      term('t1', 'A fruit', 'apple'), term('t2', 'A fruit', 'pear'), term('t3', 'a  fruit.', 'plum'),
      term('t4', 'A colour', 'red'), term('t5', 'A colour', 'blue'),
    ];
    const refused = convertSet(setOf(cards), 'mcq').refused;
    expect(refused.map(({ sourceId }) => sourceId)).toEqual(['t1', 't2', 't3']);
    for (const { reason } of refused) expect(reason).toBe('Too few different answers to make choices.');
  });

  it('fill-ins: the answers and accepted alternatives of the same sentence are left out, padding and own wrong words alike', () => {
    const lines = [
      cloze('z1', 'A [[apple]] is a fruit.', ['Pear', 'brick']), cloze('z2', 'a [[pear|quince]] is a fruit'),
      cloze('z3', 'A [[plum]] is a [[fruit]].'), cloze('z4', 'The sky is [[blue]].'), cloze('z5', 'Say [[quince]].'),
    ];
    expect(textsOf(lines, 'z1')).toHaveLength(3);
    for (const id of ['z1', 'z2']) for (const text of textsOf(lines, id)!) {
      expect(['Pear', 'plum', 'quince', id === 'z1' ? 'pear' : 'apple']).not.toContain(text);
    }
  });

  it('fill-ins: the same words with the blank in another place are another question', () => {
    const lines = [cloze('z1', '[[Paris]] beats Lima'), cloze('z2', 'beats Lima [[Oslo]]'), cloze('z3', 'Go to [[Rome]]')];
    expect(textsOf(lines, 'z1')!.sort()).toEqual(['Oslo', 'Paris', 'Rome']);
  });

  it('fill-ins: too few choices left is refused with the usual reason', () => {
    const lines = [cloze('z1', 'A [[apple]] is a fruit.'), cloze('z2', 'A [[pear]] is a fruit.'), cloze('z3', 'The sky is [[blue]].')];
    const { refused } = convertSet(setOf(lines), 'mcq');
    expect(refused.filter(({ sourceId }) => sourceId !== 'z3').map(({ reason }) => reason)).toEqual(Array(2).fill('Too few different answers to make choices.'));
  });
});

describe('a sort made from cards', () => {
  it('puts answers that read the same in one group, with the first spelling', () => {
    const cards = [term('t1', 'apple', 'Fruit'), term('t2', 'red', 'colour'), term('t3', 'pear', 'fruit '), term('t4', 'blue', 'Colour.')];
    const sort = convertSet(setOf(cards), 'sort').set.items[0] as Obj;
    expect(sort.groups).toEqual([{ id: 'g1', name: 'Fruit' }, { id: 'g2', name: 'colour' }]);
    expect(sort.entries.map((entry: Obj) => entry.group)).toEqual(['g1', 'g2', 'g1', 'g2']);
  });

  it('is refused when every answer reads the same', () => {
    const cards = ['Fruit', 'fruit', 'fruit.', ' FRUIT'].map((back, i) => term(`t${i}`, `word ${i}`, back));
    expect(convertSet(setOf(cards), 'sort').refused).toHaveLength(4);
  });
});

describe('a card with an empty side', () => {
  const four = [term('t1', 'apple', 'fruit'), term('t2', 'red', 'colour'), term('t3', 'pear', 'fruit'), term('t4', 'blue', 'colour')];
  for (const target of ['term', 'mcq', 'cloze', 'sort'] as const) {
    it(`is refused for ${target}, and named`, () => {
      const cards = [term('t0', 'half', ' '), ...four, term('t5', '', 'back')];
      const result = convertSet(setOf(cards), target);
      const refused = result.refused.filter((entry) => ['t0', 't5'].includes(entry.sourceId));
      expect(refused).toEqual([{ sourceId: 't0', reason: 'One side is empty.' }, { sourceId: 't5', reason: 'One side is empty.' }]);
      const all = [result.converted, result.defaulted, result.refused, result.tooLong].flat().map((entry) => entry.sourceId).sort();
      expect(all).toEqual(['t0', 't1', 't2', 't3', 't4', 't5']);
    });
  }

  it('does not keep the other cards out of a sort', () => {
    const result = convertSet(setOf([term('t0', 'half', ''), ...four]), 'sort');
    expect(result.defaulted).toHaveLength(4);
    expect((result.set.items[0] as Obj).groups.map((group: Obj) => group.name)).toEqual(['fruit', 'colour']);
    expect((result.set.items[0] as Obj).derivedFrom).toBe('t1');
  });
});
