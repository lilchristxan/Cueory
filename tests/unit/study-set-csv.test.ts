import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { cardsToCsv, csvToCards } from '../../src/islands/flashcards/csv';
import { CSV_HEADER, fromCsv, toCsv } from '../../src/islands/fillin/csv';
import { parseLine, serializeLine } from '../../src/islands/fillin/model';
import { csvToQuestions, quizToCsv } from '../../src/islands/practicequiz/csv';
import {
  detectFormat, exportCsv, MAX_CSV_BYTES, MAX_ITEMS, readSetCsv, type CsvRead, type CsvShape, type ReadSetCsvOptions,
} from '../../src/study-set/csv';
import { readCsv } from '../../src/study-set/csv-core';
import type { ClozeItem, McqItem, SortItem, StudyItem, StudySet, TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const NOW = '2026-12-18T17:00:00Z';
const LATER = '2026-12-19T08:30:00Z';
const OPTIONS: ReadSetCsvOptions = { id: 'set-new-file', now: NOW };

type Good = Extract<CsvRead, { ok: true }>;
function read(csv: string, options: Partial<ReadSetCsvOptions> = {}): Good {
  const result = readSetCsv(csv, { ...OPTIONS, ...options });
  if (!result.ok) throw new Error(result.error);
  expect(validate(result.set).filter((problem) => problem.level === 'error')).toEqual([]);
  return result;
}
const csvOf = (...rows: string[]): string => rows.join('\r\n');

const base = { status: 'draft' as const, tags: [], sourceIds: [], created: NOW, updated: NOW };
const term = (id: string, over: Partial<TermItem> = {}): TermItem => ({ ...base, id, kind: 'term', front: 'kettle', back: 'boils water', ...over });
const mcq = (id: string, over: Partial<McqItem> = {}): McqItem => ({
  ...base, id, kind: 'mcq', stem: 'Which one pours?', answerType: 'single',
  choices: [{ id: 'a', text: 'jug' }, { id: 'b', text: 'fork' }, { id: 'c', text: 'plate' }], answer: ['a'], rationale: '', choiceRationales: {}, ...over,
});
const cloze = (id: string, over: Partial<ClozeItem> = {}): ClozeItem => ({ ...base, id, kind: 'cloze', text: 'Fill the [[jug|pitcher]].', distractors: [], ...over });
const sort = (id: string): SortItem => ({
  ...base, id, kind: 'sort', groups: [{ id: 'g1', name: 'round' }, { id: 'g2', name: 'square' }],
  entries: ['plate', 'coin', 'tile', 'box'].map((text, index) => ({ id: `e${index}`, text, group: index < 2 ? 'g1' : 'g2' })),
});
const setOf = (items: StudyItem[], over: Partial<StudySet> = {}): StudySet => ({
  format: 'cueory-study-set', version: 1, id: 'set-kitchen', title: 'Kitchen words', description: '', language: 'en', created: NOW, updated: NOW,
  author: { name: '', origin: 'user' }, sample: false, scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [], items, ...over,
});

// ---- seeded random sets ----

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ['kettle', 'spoon', 'jug', 'café', 'tile', 'lamp', '=sum', '+one', '-ish', '@home', "'=quoted", "''-twice", "'plain", 'a,b', 'x;y', 'back\\slash', '"said"', 'line\nbreak', 'cr\r\nlf', '\ttab', 'naïve', '🍐', '1;3'];

function generator(seed: number) {
  const random = randomFrom(seed);
  const int = (max: number) => Math.floor(random() * max);
  const pick = <T,>(list: readonly T[]): T => list[int(list.length)]!;
  const maybe = (chance = 0.4) => random() < chance;
  const phrase = () => Array.from({ length: 1 + int(3) }, () => pick(WORDS)).join(pick([' ', ', ', ';'])) + (maybe(0.1) ? ' ' : '');
  const entry = () => phrase().trim();
  const list = (most: number) => Array.from({ length: int(most + 1) }, entry);
  const common = (id: string) => ({
    id, status: pick(['draft', 'sample', 'published'] as const), tags: list(3), sourceIds: [] as string[], created: NOW, updated: LATER,
    ...(maybe() ? { scope: { ...(maybe(0.7) ? { module: pick(['m-1', 'm-2']) } : { objectives: ['only'] }), ...(maybe() ? { objectives: [entry(), entry()] } : {}) } } : {}),
    ...(maybe(0.2) ? { hint: phrase() } : {}),
  });
  const item = (id: string): TermItem | McqItem | ClozeItem => {
    const kind = pick(['term', 'mcq', 'cloze']);
    if (kind === 'term') {
      const back = phrase();
      return { ...common(id), kind, front: phrase(), back, ...(maybe() ? { blank: back.trim().slice(0, 3).trim() } : {}) } as TermItem;
    }
    if (kind === 'cloze') return { ...common(id), kind, text: `${phrase()} [[jug|pitcher]] ${phrase()} [[lamp]]`, distractors: list(8) } as ClozeItem;
    const letters = (['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const).filter((_, index) => index < 2 || maybe(0.5));
    const answers = letters.filter(() => maybe());
    if (answers.length === 0) answers.push(pick(letters));
    const answerType = pick(['single', 'multiple'] as const);
    return {
      ...common(id), kind, stem: phrase(), answerType, choices: letters.map((letter) => ({ id: letter, text: phrase() })),
      answer: answerType === 'single' ? [answers[0]!] : maybe() ? answers.reverse() : answers, rationale: maybe() ? phrase() : '',
      choiceRationales: Object.fromEntries(letters.filter(() => maybe(0.3)).map((letter) => [letter, phrase()])),
    } as McqItem;
  };
  const plainSet = (): StudySet => setOf(Array.from({ length: int(9) }, (_, index) => item(`item-${index}`)), {
    id: `set-random-${seed}`, title: phrase(), description: maybe() ? phrase() : '', language: pick(['en', 'fr']), created: NOW, updated: LATER,
    author: { name: maybe() ? phrase() : '', origin: pick(['user', 'cueory-sample'] as const) }, sample: maybe(),
    scope: { course: pick(['', 'pottery-1']), module: pick(['', 'm-1']), objectives: list(2) }, tags: list(3),
  });
  /** A set with things a CSV cannot hold, mixed in at random. */
  const richSet = (): StudySet => {
    const set = plainSet();
    const items: StudyItem[] = set.items.map((plain) => {
      const more: Partial<TermItem> = {
        ...(maybe(0.2) ? { ext: { color: 'blue' } } : {}), ...(maybe(0.2) ? { ext: { csv: { shelf: phrase(), group: 'top' } } } : {}),
        ...(maybe(0.2) ? { derivedFrom: 'item-0' } : {}), ...(maybe(0.2) ? { created: LATER } : {}), ...(maybe(0.2) ? { updated: NOW } : {}),
        ...(maybe(0.2) ? { sourceIds: ['s1'] } : {}), ...(maybe(0.1) ? { tags: ['', ' spaced '] } : {}),
        ...(maybe(0.2) && plain.kind !== 'cloze' ? { image: 'img1' } : {}), ...(maybe(0.1) ? { hint: '' } : {}), ...(maybe(0.1) ? { scope: {} } : {}),
      };
      const changed = { ...plain, ...more } as StudyItem;
      if (changed.kind !== 'mcq') return changed;
      const question = changed as McqItem;
      return {
        ...question, ...(maybe(0.2) ? { choices: [...question.choices].reverse() } : {}),
        ...(maybe(0.2) ? { choiceRationales: { ...question.choiceRationales, a: '' } } : {}),
      };
    });
    if (maybe()) items.splice(int(items.length + 1), 0, sort('sort-1'));
    if (maybe()) items.splice(int(items.length + 1), 0, { ...base, id: 'note-1', kind: 'note', title: 'Shelf', doc: null, courseId: 'anatomy-lab' });
    if (maybe()) items.push({ ...base, id: 'later-1', kind: 'hologram', depth: 3 });
    return {
      ...set, items,
      sources: [{ id: 's1', title: 'Shelf list', url: 'https://example.com/shelf', license: '' }],
      assets: maybe(0.7) || items.some((entry) => 'image' in entry) ? [{ id: 'img1', kind: 'image', path: '/jug.svg', alt: '', width: 10, height: 10, credit: '' }] : [],
      ...(maybe(0.3) ? { ext: { flashcards: { nextId: 9 } } } : maybe(0.3) ? { ext: { csv: { room: phrase() } } } : {}),
    };
  };
  return { plainSet, richSet };
}

const NOTHING = { items: [], fields: [], setFields: [], lines: [] };

describe('round trip', () => {
  it('gives back 1,000 seeded random plain sets exactly, and warns about nothing', () => {
    for (let seed = 1; seed <= 1000; seed += 1) {
      const set = generator(seed).plainSet();
      expect(validate(set).filter((problem) => problem.level === 'error'), `seed ${seed}`).toEqual([]);
      const { csv, notExported } = exportCsv(set);
      const back = read(csv);
      expect(back.set, `seed ${seed}`).toEqual(set);
      expect([back.format, back.skipped, back.notes], `seed ${seed}`).toEqual(['set', [], []]);
      expect(notExported, `seed ${seed}`).toEqual(NOTHING);
    }
  }, 60_000);

  it('writes the columns of the proposal, CRLF line ends and the set rows first', () => {
    const { csv } = exportCsv(setOf([mcq('q1', { answerType: 'multiple', answer: ['a', 'c'] }), term('c1', { front: '=1+1' })]));
    const rows = readCsv(csv);
    expect(rows[0]).toEqual([
      'kind', 'id', 'front', 'back', 'blank', 'stem', 'answer_type', 'choice_1', 'choice_2', 'choice_3', 'choice_4', 'choice_5', 'choice_6', 'choice_7',
      'choice_8', 'answer', 'rationale', 'rationale_1', 'rationale_2', 'rationale_3', 'rationale_4', 'rationale_5', 'rationale_6', 'rationale_7',
      'rationale_8', 'text', 'distractors', 'tags', 'module', 'objective', 'sources', 'status',
    ]);
    expect(rows.slice(1).map((row) => row[0])).toEqual(['set', 'set', 'set', 'set', 'set', 'mcq', 'term']);
    expect(rows[1]!.slice(2, 4)).toEqual(['title', 'Kitchen words']);
    expect(rows[6]![15]).toBe('1;3');
    expect(rows[7]![2]).toBe("'=1+1");
    expect(csv.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
  });

  it('keeps unknown columns, cells in columns the kind does not use, and unknown set rows, and writes them back', () => {
    const csv = csvOf('kind,id,front,back,shelf,group,__proto__,', 'set,,title,Kitchen', 'set,,room,north', 'term,c1,jug,pours,top,round,odd,loose', 'mcq,q1,stray');
    const first = read(csv);
    expect(first.set.ext).toEqual({ csv: { room: 'north' } });
    expect(Object.entries(first.set.items[0]!.ext!.csv as object)).toEqual([['shelf', 'top'], ['group', 'round'], ['__proto__', 'odd'], ['column 8', 'loose']]);
    expect(first.skipped.map(({ row, cells }) => [row, cells])).toEqual([[5, ['mcq', 'q1', 'stray']]]);
    const again = exportCsv(first.set);
    expect(again.notExported).toEqual(NOTHING);
    expect(read(again.csv).set).toEqual(first.set);
  });
});

describe('reading a hand-made set CSV', () => {
  it('reads semicolon and tab files, loose spelling, letters and missing cells', () => {
    for (const delimiter of [';', '\t']) {
      const lines = [['Kind', 'Stem', 'Choice 1', 'Choice 2', 'Choice 3', 'Answer'], ['MCQ', 'Which pour?', 'jug', 'fork', 'kettle', 'A,C']];
      const { set } = read(`\uFEFF${lines.map((line) => line.join(delimiter)).join('\n')}\n`);
      expect(set).toMatchObject({ id: OPTIONS.id, title: 'New set', created: NOW });
      expect(set.items).toEqual([mcq('row-2', {
        stem: 'Which pour?', answerType: 'multiple', choices: [{ id: 'a', text: 'jug' }, { id: 'b', text: 'fork' }, { id: 'c', text: 'kettle' }], answer: ['a', 'c'],
      })]);
    }
  });

  it('reports each row it cannot use, with its cells, and keeps the rest', () => {
    const { set, skipped } = read(csvOf(
      'kind,id,front,back,stem,choice_1,choice_2,answer,text', 'term,c1,jug,pours', 'term,c2,jug,', ',c3,jug,pours', 'diagram,d1', '',
      'mcq,q1,,,Which?,jug,fork,3', 'cloze,f1,,,,,,,no blank', `term,c4,${'x'.repeat(601)},pours`,
    ));
    expect(set.items.map((item) => item.id)).toEqual(['c1']);
    expect(skipped.map(({ row }) => row)).toEqual([3, 4, 5, 7, 8, 9]);
    expect(skipped[0]).toEqual({ row: 3, reason: '"back" needs at least 1 character.', cells: ['term', 'c2', 'jug', ''] });
    expect(skipped[3]!.reason).toBe('"c" is not in the choices.');
  });

  it('gives a repeated or unusable id a new one and says so', () => {
    const { set, notes } = read(csvOf('kind,id,front,back', 'term,row-3,a,b', 'term,row-3,c,d', 'term,my card,e,f', 'term,,g,h'));
    expect(set.items.map((item) => item.id)).toEqual(['row-3', 'row-3-2', 'row-4', 'row-5']);
    expect(notes.map(({ row }) => row)).toEqual([3, 4]);
  });

  it('keeps the default and says so when a set row cannot be used', () => {
    const { set, notes } = read(csvOf('kind,front,back', `set,title,${'x'.repeat(121)}`, 'set,id,Not An Id', 'set,sample,perhaps', 'set,language,fr', 'set,language,de', 'set,origin,bank'));
    expect(set).toMatchObject({ title: 'New set', id: OPTIONS.id, sample: false, language: 'fr', author: { origin: 'user' } });
    expect(notes.map(({ row }) => row)).toEqual([2, 3, 4, 6, 7]);
    expect(notes[1]!.message).toContain('Not An Id');
  });

  it('keeps source ids without their sources, and writes them to the sources column again', () => {
    const { set, notes } = read(csvOf('kind,id,front,back,sources', 'term,c1,jug,pours,s1;s2'));
    expect(set.items[0]).toMatchObject({ sourceIds: [], ext: { csvSources: ['s1', 's2'] } });
    expect(notes).toHaveLength(1);
    const again = exportCsv(set);
    expect(again.csv).toContain('s1;s2');
    expect(again.notExported).toEqual(NOTHING);
  });

  it('notes an answer it cannot read', () => {
    const { set, notes } = read(csvOf('kind,stem,choice_1,choice_2,answer', 'mcq,Which?,jug,fork,1 maybe'));
    expect((set.items[0] as McqItem).answer).toEqual(['a']);
    expect(notes[0]!.message).toContain('maybe');
  });

  it('refuses an empty file, a file over the limit and a file it does not know', () => {
    for (const text of ['', '\uFEFF\r\n', 'name,colour\r\njug,blue', 'x'.repeat(MAX_CSV_BYTES + 1)]) expect(readSetCsv(text, OPTIONS).ok).toBe(false);
  });

  it('refuses a file with only empty cells, whatever it is read as', () => {
    for (const as of [undefined, 'set', 'flashcards', 'quiz', 'fill-in', 'pairs'] as const) {
      for (const text of [',', ' , \r\n,,', '""']) expect(readSetCsv(text, { ...OPTIONS, as })).toEqual({ ok: false, error: 'This file is empty.' });
    }
  });

  it('reports the rows past the most items a set can hold', () => {
    const { set, skipped } = read(csvOf('kind,front,back', ...Array.from({ length: MAX_ITEMS + 2 }, (_, index) => `term,jug ${index},pours`)));
    expect(set.items).toHaveLength(MAX_ITEMS);
    expect(skipped.map(({ row }) => row)).toEqual([MAX_ITEMS + 2, MAX_ITEMS + 3]);
  });
});

describe('text, group pairs', () => {
  const pairs = csvOf('text,group', 'plate,round', 'coin,round', 'tile,square', 'box,square');

  it('become one organizer sort when they fit', () => {
    const { format, set } = read(pairs);
    expect(format).toBe('pairs');
    expect(set.items).toHaveLength(1);
    const [item] = set.items as SortItem[];
    expect(item!.groups.map((group) => group.name)).toEqual(['round', 'square']);
    expect(item!.entries.map((entry) => [entry.text, entry.group])).toEqual([['plate', 'group-1'], ['coin', 'group-1'], ['tile', 'group-2'], ['box', 'group-2']]);
    expect(read(csvOf('kind,id,text,group', 'sort,s1,plate,round', 'sort,s1,coin,round', 'sort,s1,tile,square', 'sort,s1,box,square')).set.items).toEqual([{ ...item, id: 's1' }]);
  });

  it('become cards when asked, or with a note when they do not fit', () => {
    const cards = read(pairs, { pairsAs: 'term' });
    expect((cards.set.items as TermItem[]).map((item) => [item.front, item.back])).toEqual([['plate', 'round'], ['coin', 'round'], ['tile', 'square'], ['box', 'square']]);
    expect(cards.notes).toEqual([]);
    const few = read(csvOf('text,group,shelf', 'plate,round,top', 'coin,', 'tile,square'));
    expect(few.set.items.map((item) => item.kind)).toEqual(['term', 'term']);
    expect(few.set.items[0]!.ext).toEqual({ csv: { shelf: 'top' } });
    expect([few.notes.length, few.skipped.map(({ row }) => row)]).toEqual([1, [3]]);
  });

  it('say which cells a sort has no place for', () => {
    const { notes } = read(csvOf('text,group,shelf', 'plate,round,top', 'coin,round', 'tile,square', 'box,square'));
    expect(notes).toEqual([{ row: 2, message: expect.stringContaining('shelf "top"') }]);
  });
});

describe('the other cells of text, group pairs', () => {
  it('cards keep their own ids, and a note names the front and back cells they have no place for', () => {
    const { set, notes } = read(csvOf('text,group,front,back,id', 'a,g,F1,B1,card-1', 'b,g,F2,B2,card-2'));
    expect((set.items as TermItem[]).map(({ id, front, back }) => [id, front, back])).toEqual([['card-1', 'a', 'g'], ['card-2', 'b', 'g']]);
    for (const [row, cells] of [[2, ['F1', 'B1']], [3, ['F2', 'B2']]] as const) {
      const said = notes.filter((note) => note.row === row).map((note) => note.message).join(' ');
      for (const cell of cells) expect(said).toContain(`"${cell}"`);
    }
  });

  const four = (ids: string[]) => csvOf('text,group,id', ...['plate,round', 'coin,round', 'tile,square', 'box,square'].map((row, index) => `${row},${ids[index]}`));

  it('cards keep four different ids, and a note says when an id was used twice', () => {
    expect(read(four(['c1', 'c2', 'c3', 'c4']), { pairsAs: 'term' })).toMatchObject({ set: { items: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }] }, notes: [] });
    const twice = read(four(['c1', 'c1', '', 'c4']), { pairsAs: 'term' });
    expect(twice.set.items.map((item) => item.id)).toEqual(['c1', 'row-3', 'row-4', 'c4']);
    expect(twice.notes).toEqual([{ row: 3, message: expect.stringContaining('"c1"') }]);
  });

  it('a sort keeps different ids as the ids of its entries, and one shared id as its own', () => {
    const own = read(four(['c1', 'c2', 'c3', 'c4']));
    expect((own.set.items[0] as SortItem).entries.map((entry) => entry.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect([own.set.items[0]!.id, own.notes]).toEqual(['row-2', []]);
    const shared = read(four(['s1', 's1', 's1', 's1']));
    expect([shared.set.items[0]!.id, shared.notes]).toEqual(['s1', []]);
    const mixed = read(four(['entry-2', '', 'entry-2', 'c4']));
    expect((mixed.set.items[0] as SortItem).entries.map((entry) => entry.id)).toEqual(['entry-2', 'entry-2-2', 'entry-3', 'c4']);
    expect(mixed.notes).toEqual([{ row: 4, message: expect.stringContaining('"entry-2"') }]);
  });
});

describe('the older files (section 1.4)', () => {
  const quizCsv = readFileSync(new URL('../../content/samples/templates/practice-quiz.csv', import.meta.url), 'utf8');
  const deck = [{ front: 'jug, large', back: 'pours "well"' }, { front: '-ish', back: 'nearly' }];
  const lines = ['Fill the [[jug|pitcher]]; then [[pour]].', 'Light the [[lamp]], please.'];

  it('tells them apart by header', () => {
    expect(detectFormat(quizCsv)).toBe('quiz');
    expect(detectFormat(cardsToCsv(deck))).toBe('flashcards');
    expect(detectFormat(toCsv(lines.map((line) => parseLine(line))))).toBe('fill-in');
    expect(detectFormat(CSV_HEADER)).toBe('fill-in');
    expect(detectFormat('Light the [[lamp]]')).toBe('fill-in');
    expect(detectFormat('kind,question,correct,option 1,option 2')).toBe('set');
    expect(detectFormat('jug,pours')).toBeNull();
  });

  it('a quiz file: every option, the answers and the explanation survive, and the header is not an item', () => {
    const { set, skipped } = read(quizCsv);
    const old = csvToQuestions(quizCsv).questions;
    expect(skipped).toEqual([]);
    expect(set.title).toBe('New set');
    expect((set.items as McqItem[]).map((item) => [item.stem, item.rationale, item.choices.map(({ id, text }) => [text, item.answer.includes(id)])]))
      .toEqual(old.map((question) => [question.text, question.explanation, question.choices.map(({ text, correct }) => [text, correct])]));
    expect((set.items as McqItem[]).map((item) => item.answerType)).toEqual(['single', 'multiple']);
  });

  it('a quiz file made by the quiz tool, with guarded cells, tabs or semicolons, blank options and rows it refuses', () => {
    const made = quizToCsv({ title: 'Lost', questions: csvToQuestions(csvOf('question,option 1,option 2,correct,explanation', '=jug?,-one,two,b,+why')).questions });
    expect(read(made).set.items).toMatchObject([{ stem: '=jug?', choices: [{ id: 'a', text: '-one' }, { id: 'b', text: 'two' }], answer: ['b'], rationale: '+why' }]);
    for (const delimiter of ['\t', ';']) {
      const text = [['question', 'choice 1', 'choice 2', 'choice 3', 'correct'], ['Which?', 'jug', '', 'fork', '3']].map((row) => row.join(delimiter)).join('\n');
      expect(read(text).set.items).toMatchObject([{ choices: [{ id: 'a', text: 'jug' }, { id: 'b', text: 'fork' }], answer: ['b'] }]);
    }
    const bad = csvOf('question,option 1,option 2,correct', 'No key?,jug,fork,', 'Blank key?,jug,,2', ',jug,fork,1');
    expect(csvToQuestions(bad).skipped).toHaveLength(3);
    expect(read(bad).skipped.map(({ row }) => row)).toEqual([2, 3, 4]);
    const nine = csvOf(`question,${Array.from({ length: 9 }, (_, index) => `option ${index + 1}`).join(',')},correct`, `Many?,${'jug,'.repeat(9)}1`);
    expect(read(nine).skipped[0]!.reason).toContain('more than 8');
  });

  it('a flashcards file: both sides survive, a line break becomes a space, and the header is not a card', () => {
    const text = `${cardsToCsv(deck)}\r\n"two\nlines",back`;
    const { set } = read(text);
    expect(set.title).toBe('New set');
    expect(set.items.every((item) => item.kind === 'term')).toBe(true);
    expect((set.items as TermItem[]).map(({ front, back }) => ({ front, back }))).toEqual(csvToCards(text).cards);
    expect(read('front\tback\njug\tpours').set.items).toMatchObject([{ front: 'jug', back: 'pours' }]);
  });

  it('a flashcards file without its header is read when asked for, from its first row', () => {
    expect(read('jug,pours,extra\nlamp,lights', { as: 'flashcards' }).set.items)
      .toMatchObject([{ front: 'jug', back: 'pours', ext: { csv: { 'column 3': 'extra' } } }, { front: 'lamp', back: 'lights' }]);
    expect(read('front,back\njug,pours', { as: 'flashcards' }).set.items).toHaveLength(1);
  });

  it('a fill-in file: every line keeps its blanks and other answers, and the header is not a line', () => {
    const text = toCsv(lines.map((line) => parseLine(line)));
    const { set } = read(text);
    expect((set.items as ClozeItem[]).map((item) => item.text)).toEqual(fromCsv(text).map(serializeLine));
    expect((set.items as ClozeItem[]).map((item) => item.text)).toEqual(lines);
    const loose = read('"Light the [[lamp]]; now"\nNo blank here');
    expect((loose.set.items as ClozeItem[]).map((item) => item.text)).toEqual(['Light the [[lamp]]; now']);
    expect(loose.skipped).toMatchObject([{ row: 2, cells: ['No blank here'] }]);
  });
});

describe('apostrophes in front of formula characters', () => {
  const words = ["'=literal", "''=twice", '=sum', '-ish', "'plain"];

  it('are kept in the older files, which the old tools read the same way', () => {
    const cards = cardsToCsv(words.map((front) => ({ front, back: "'+back" })));
    expect((read(cards).set.items as TermItem[]).map(({ front, back }) => ({ front, back }))).toEqual(csvToCards(cards).cards);
    expect((read("'=literal,answer", { as: 'flashcards' }).set.items as TermItem[])[0]!.front).toBe("'=literal");
    const lines = toCsv(words.map((word) => parseLine(`${word} [[jug]]`)));
    expect((read(lines).set.items as ClozeItem[]).map((item) => item.text)).toEqual(fromCsv(lines).map(serializeLine));
    const quiz = csvOf('question,option 1,option 2,correct', ...words.map((word) => `${word},jug,fork,1`));
    expect((read(quiz).set.items as McqItem[]).map((item) => item.stem)).toEqual(csvToQuestions(quiz).questions.map((question) => question.text));
  });

  it('are kept in a file typed by hand with capital letters in its header', () => {
    for (const header of ['Front,Back', 'FRONT,BACK', 'front,Back']) {
      expect((read(csvOf(header, "'+' sign,'=' sign")).set.items as TermItem[]).map(({ front, back }) => [front, back])).toEqual([["'+' sign", "'=' sign"]]);
    }
    const quiz = csvOf('Question,Option 1,Option 2,Correct', "''=twice,jug,fork,1");
    expect((read(quiz).set.items as McqItem[])[0]!.stem).toBe(csvToQuestions(quiz).questions[0]!.text);
  });

  it('are the same for the older tools whatever marks our file as guarded', () => {
    const { csv } = exportCsv(setOf([term('c1'), mcq('q1'), cloze('f1')]), 'quiz');
    expect(csvToQuestions(csv).skipped).toEqual([]);
    expect(csvToQuestions(csv).questions).toHaveLength(1);
  });

  it('come back exactly from the exports in the older shapes', () => {
    const cards = read(exportCsv(setOf(words.map((front, index) => term(`c${index}`, { front }))), 'flashcards').csv);
    expect((cards.set.items as TermItem[]).map((item) => item.front)).toEqual(words);
    const lines = read(exportCsv(setOf(words.map((word, index) => cloze(`f${index}`, { text: `${word} [[jug]]` }))), 'fill-in').csv);
    expect((lines.set.items as ClozeItem[]).map((item) => item.text)).toEqual(words.map((word) => `${word} [[jug]]`));
    const quiz = read(exportCsv(setOf(words.map((stem, index) => mcq(`q${index}`, { stem }))), 'quiz').csv);
    expect((quiz.set.items as McqItem[]).map((item) => item.stem)).toEqual(words);
  });
});

describe('export as an older file', () => {
  const set = setOf([term('c1', { front: '-ish' }), mcq('q1', { answerType: 'multiple' }), cloze('f1', { distractors: ['cup'] })]);

  it('is read by the older tools', () => {
    expect(csvToCards(exportCsv(setOf([term('c1')]), 'flashcards').csv)).toEqual({ cards: [{ front: 'kettle', back: 'boils water' }], hadHeader: true });
    expect(csvToQuestions(exportCsv(set, 'quiz').csv).questions).toMatchObject([{ text: 'Which one pours?', choices: [{ text: 'jug', correct: true }, { text: 'fork' }, { text: 'plate' }] }]);
    expect(fromCsv(exportCsv(set, 'fill-in').csv).map(serializeLine)).toEqual(['Fill the [[jug|pitcher]].']);
  });

  it('guards formula cells in every shape', () => {
    expect(exportCsv(set, 'flashcards').csv).toBe("Front,bacK\r\n'-ish,boils water\r\n");
    expect(exportCsv(setOf([cloze('f1', { text: '=[[jug]]' })]), 'fill-in').csv).toContain("\r\n'=[[jug]]\r\n");
  });

  it('lists what the smaller file drops', () => {
    expect(exportCsv(set, 'quiz').notExported.items).toEqual([{ id: 'c1', kind: 'term', why: 'kind' }, { id: 'f1', kind: 'cloze', why: 'kind' }]);
    expect(exportCsv(set, 'quiz').notExported.fields.map(({ field }) => field)).toContain('answerType');
    expect(exportCsv(set, 'fill-in').notExported.fields.map(({ field }) => field)).toContain('distractors');
    expect(exportCsv(set, 'flashcards').notExported.setFields).toContain('title');
  });
});

describe('the "not exported" warning', () => {
  /** The real difference, worked out here without the exporter: which items are missing, and which fields are not equal. */
  function difference(set: StudySet, back: StudySet, held: (item: StudyItem) => boolean, pair: (item: StudyItem, place: number) => StudyItem | undefined) {
    const json = (value: unknown): string => JSON.stringify(value, (_, entry: unknown) =>
      (typeof entry === 'object' && entry !== null && !Array.isArray(entry) ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1))) : entry));
    const lost = (before: Record<string, unknown>, after: Record<string, unknown>) => Object.keys(before).filter((key) => {
      if (key === 'items') return false;
      if (key !== 'ext') return json(before[key]) !== json(after[key]);
      const ext = (after.ext ?? {}) as Record<string, unknown>;
      return Object.entries(before.ext as object).some(([name, value]) => json(value) !== json(ext[name]));
    });
    const items: string[] = [];
    const fields: string[] = [];
    let place = 0;
    for (const item of set.items) {
      const match = held(item) ? pair(item, place++) : undefined;
      if (match) fields.push(...lost(item as never, match as never).map((field) => `${item.id} ${field}`));
      else items.push(item.id);
    }
    return { items, fields: fields.sort(), setFields: lost(set as never, back as never).sort() };
  }

  it.each<[CsvShape, readonly string[]]>([['set', ['term', 'mcq', 'cloze']], ['flashcards', ['term']], ['quiz', ['mcq']], ['fill-in', ['cloze']]])(
    'equals the real difference for 500 seeded random sets (%s)', (shape, kinds) => {
      let warned = 0;
      for (let seed = 1; seed <= 500; seed += 1) {
        const set = generator(seed).richSet();
        expect(validate(set).filter((problem) => problem.level === 'error'), `seed ${seed}`).toEqual([]);
        const { csv, notExported } = exportCsv(set, shape);
        // Another id and time than any set here has, so a value that is only filled in never looks like one that was kept.
        const back = read(csv, { id: 'set-filled-in', now: '2001-01-01T00:00:00Z' });
        expect(back.format, `seed ${seed}`).toBe(shape);
        expect(back.skipped, `seed ${seed}`).toEqual([]);
        const real = difference(set, back.set, (item) => kinds.includes(item.kind),
          (item, place) => (shape === 'set' ? back.set.items.find(({ id }) => id === item.id) : back.set.items[place]));
        expect({
          items: notExported.items.map(({ id }) => id), fields: notExported.fields.map(({ id, field }) => `${id} ${field}`).sort(), setFields: [...notExported.setFields].sort(),
        }, `seed ${seed}`).toEqual(real);
        const anything = real.items.length + real.fields.length + real.setFields.length > 0;
        expect(notExported.lines.length > 0, `seed ${seed}`).toBe(anything);
        if (anything) warned += 1;
      }
      expect(warned).toBeGreaterThan(400);
    }, 60_000);

  it('says it in plain words with counts', () => {
    const set = setOf([
      sort('s1'), sort('s2'), sort('s3'), { ...base, id: 'n1', kind: 'note', title: 'Shelf', doc: null, courseId: 'anatomy-lab' },
      term('c1', { derivedFrom: 'q1', image: 'img1' }), mcq('q1', { derivedFrom: 'c1' }), term('c2', { back: '' }),
    ], {
      sources: [{ id: 's1', title: '', url: 'https://example.com', license: '' }],
      assets: [{ id: 'img1', kind: 'image', path: '/jug.svg', alt: '', width: 1, height: 1, credit: '' }],
    });
    const { items, lines } = exportCsv(set).notExported;
    expect(items.at(-1)).toEqual({ id: 'c2', kind: 'term', why: 'unreadable' });
    expect(lines).toEqual([
      '3 organizer sorts and 1 note need the JSON file.',
      '1 card cannot be read back from this file, because it is unfinished or over a limit.',
      'Not exported: 1 picture, 1 source, 2 conversion links, 1 picture link.',
    ]);
  });

  it('lists choices that had to move to other letters', () => {
    const set = setOf([mcq('q1', { choices: [{ id: 'c', text: 'jug' }, { id: 'a', text: 'fork' }], answer: ['c'] })]);
    const { csv, notExported } = exportCsv(set);
    expect(notExported.fields).toEqual([{ id: 'q1', field: 'choices' }, { id: 'q1', field: 'answer' }]);
    expect(read(csv).set.items).toMatchObject([{ choices: [{ id: 'a', text: 'jug' }, { id: 'b', text: 'fork' }], answer: ['a'] }]);
  });

  it('says so when the file would be too large to open again', () => {
    const set = setOf(Array.from({ length: 1500 }, (_, index) => term(`c${index}`, { front: 'x'.repeat(500), back: 'y'.repeat(1000) })));
    const { items, lines } = exportCsv(set).notExported;
    expect(items).toHaveLength(1500);
    expect(lines).toEqual([expect.stringContaining('larger than 2 MB')]);
  });
});

describe('large or damaged files', () => {
  // Four times the input may take eight times as long, plus a second for a busy machine. A loop inside a loop takes sixteen.
  it.each<[string, number, (n: number) => string, Partial<ReadSetCsvOptions>?]>([
    ['unknown set rows', 2500, (n) => csvOf('kind,front,back', ...Array.from({ length: n }, (_, index) => `set,k${index},v`))],
    ['one column name repeated', 5000, (n) => `kind,${'a,'.repeat(n)}\nterm`],
    ['one answer with many numbers', 12_000, (n) => csvOf('kind,stem,choice_1,choice_2,answer', `mcq,Which?,jug,fork,${Array.from({ length: n }, (_, index) => index + 1).join(';')}`)],
    ['blanks that never close', 12_000, (n) => csvOf('kind,text', `cloze,${'[['.repeat(n)}`)],
    ['blanks that never close, in a fill-in file', 12_000, (n) => csvOf(CSV_HEADER, '['.repeat(n))],
    ['blanks that close once, in a fill-in file', 12_000, (n) => csvOf(CSV_HEADER, `${'['.repeat(n)}]]`)],
    ['blanks that never close, before any header', 40_000, (n) => csvOf('['.repeat(n), 'Light the [[lamp]]')],
    ['many lines full of brackets', 250, (n) => csvOf(CSV_HEADER, ...Array.from({ length: n }, () => `${'['.repeat(900)}]]`))],
    ['a long run of spaces on a card', 12_000, (n) => csvOf('front,back', `jug${' '.repeat(n)}pours,x`)],
  ])('reads %s in time that grows with the file', (_, size, make, options) => {
    const time = (text: string): number => {
      const start = performance.now();
      read(text, options);
      return performance.now() - start;
    };
    const small = time(make(size));
    expect(time(make(size * 4))).toBeLessThan(small * 8 + 1000);
  }, 120_000);

  it('still keeps every unknown set row and every repeated column', () => {
    const { set } = read(csvOf('kind,front,back', 'set,k1,v1', 'set,title,Shelf', 'set,k2,v2', 'set,k1,again'));
    expect(set).toMatchObject({ title: 'Shelf', ext: { csv: { k1: 'v1', k2: 'v2' } } });
    expect(read(csvOf('kind,front,back,a,a (2),a,a', 'term,jug,pours,1,2,3,4')).set.items[0]!.ext).toEqual({ csv: { a: '1', 'a (2)': '2', 'a (3)': '3', 'a (4)': '4' } });
  });

  it('gives a short reason for a row with very many problems', () => {
    const { skipped } = read(csvOf('kind,stem,choice_1,choice_2,answer', `mcq,Which?,jug,fork,${Array.from({ length: 500 }, (_, index) => index + 1).join(';')}`));
    expect(skipped[0]!.reason).toMatch(/ \d+ more problems\.$/);
    expect(skipped[0]!.reason.length).toBeLessThan(400);
  });
});

describe('fill-in lines a set keeps outside its items', () => {
  const text = (id: string) => ({ at: 0, id, segs: [{ kind: 'text', text: 'Around the kitchen' }] });
  const odd = { at: 1, id: 'fi-9', segs: [{ kind: 'blank', word: 'jug]', alts: [] }] };
  const linesFor = (ext: StudySet['ext'], shape?: CsvShape) => exportCsv(setOf([cloze('f1')], { ext }), shape).notExported.lines;

  it('are named with a count when a CSV leaves them out', () => {
    expect(linesFor({ fillIn: { otherLines: [text('fi-1'), text('fi-2')] } })).toEqual(['Not exported: 2 lines without a blank.']);
    expect(linesFor({ fillIn: { otherLines: [text('fi-1'), odd] } })).toEqual(['Not exported: 1 line without a blank, 1 line with a blank a CSV cannot hold.']);
    expect(linesFor({ fillIn: { otherLines: [text('fi-1')] } }, 'fill-in')[0]).toContain('1 line without a blank');
  });

  it('do not hide other extra details', () => {
    expect(linesFor({ fillIn: { otherLines: [text('fi-1')], title: '' } })).toEqual(["Not exported: 1 line without a blank, the set's extra details."]);
    expect(linesFor({ fillIn: { otherLines: [text('fi-1')] }, flashcards: { nextId: 4 } })).toEqual(["Not exported: 1 line without a blank, the set's extra details."]);
    expect(linesFor({ fillIn: { otherLines: [] } })).toEqual(["Not exported: the set's extra details."]);
  });
});

it('has no literal "rationale" field, which the check for shipped answers would take for an answer', () => {
  const source = ts.createSourceFile('csv.ts', readFileSync(new URL('../../src/study-set/csv.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) && /^['"]?rationales?['"]?$/.test(node.name.getText())
      && (ts.isStringLiteralLike(node.initializer) || ts.isArrayLiteralExpression(node.initializer))) found.push(node.getText());
    ts.forEachChild(node, visit);
  };
  visit(source);
  expect(found).toEqual([]);
});

describe('columns only a few items use', () => {
  const wide = (items: number, columns: number) => setOf(Array.from({ length: items }, (_, at) => term(`c${at}`, {
    hint: 'a hint', ext: { csv: Object.fromEntries(Array.from({ length: columns }, (_, n) => [`x${at}-${n}`, 'v'])) },
  })));

  it('never make a file many times larger than what is in it, and are named when they are left out', () => {
    const { csv, notExported } = exportCsv(wide(1000, 30));
    expect(csv.length).toBeLessThan(MAX_CSV_BYTES);
    const back = read(csv);
    expect(back.set.items).toHaveLength(1000);
    expect(back.set.items.every((item) => item.hint === 'a hint')).toBe(true);
    const kept = back.set.items.reduce((sum, item) => sum + Object.keys((item.ext?.csv ?? {}) as object).length, 0);
    expect(kept).toBeGreaterThan(0);
    expect(notExported.lines[0]).toBe(`${30_000 - kept} extra columns were left out, because they would make the file too large.`);
    expect(notExported.fields.filter(({ field }) => field === 'ext').length).toBeGreaterThan(900);
  });

  it('are all written when they fit', () => {
    expect(exportCsv(wide(20, 30)).notExported).toEqual(NOTHING);
  });
});

it('does not check the rows far past a full set', () => {
  const rows = Array.from({ length: MAX_ITEMS * 2 }, (_, index) => `term,jug ${index},pours`);
  const { set, skipped } = read(csvOf('kind,front,back', 'term,,no front', ...rows, 'term,,past the end'));
  expect(set.items).toHaveLength(MAX_ITEMS);
  expect(skipped).toHaveLength(MAX_ITEMS + 2);
  expect(skipped[0]).toMatchObject({ row: 2, reason: expect.stringContaining('"front"') });
  expect(skipped.at(-1)!.reason).toBe(`A set can hold at most ${MAX_ITEMS} items.`);
});

it('a flashcards file without a header keeps a first card that looks a little like one', () => {
  const { set } = read('Back,Front\njug,pours', { as: 'flashcards' });
  expect((set.items as TermItem[]).map(({ front, back }) => [front, back])).toEqual([['Back', 'Front'], ['jug', 'pours']]);
  expect((read('id,back,front\n1,pours,jug').set.items as TermItem[]).map(({ front, back }) => [front, back])).toEqual([['jug', 'pours']]);
});
