import { describe, expect, it } from 'vitest';
import { addCard, deleteCard, newDeck, setTitle, updateCard, type Deck } from '../../src/islands/flashcards/deck';
import { cardFileToSet, deckToSet, setToCardFile, setToDeck, type CardFile } from '../../src/study-set/adapters/flashcards';
import type { McqItem, StudySet, TermItem } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

const now = '2026-12-18T17:00:00Z';
const info = { id: 'set-flashcards-test', now };
const files = Object.entries(import.meta.glob<CardFile>('../../content/cards/**/*.json', { eager: true, import: 'default' }));
const viaFile = (set: StudySet): StudySet => JSON.parse(JSON.stringify(set)) as StudySet;

function sampleDeck(): Deck {
  let deck = setTitle(newDeck(2), 'Kitchen words');
  deck = updateCard(deck, 'card-1', { front: 'whisk', back: 'adds air' });
  deck = updateCard(deck, 'card-2', { front: ' ladle ', back: 'line one\nline two' });
  return addCard(deck, 'whisk', 'adds air').deck;
}

describe('lesson card files', () => {
  it('finds the samples', () => expect(files.length).toBeGreaterThan(0));
  it.each(files)('%s becomes a valid set and comes back unchanged', (_, file) => {
    const set = cardFileToSet(file, now);
    expect(validate(set)).toEqual([]);
    expect(set.title).toBe(file.title);
    expect(set.items.map((item) => item.id)).toEqual(file.cards.map((card) => card.id));
    set.items.forEach((item, index) => expect(item).toMatchObject({ kind: 'term', ...file.cards[index]! }));
    expect(setToCardFile(viaFile(set))).toStrictEqual({ file, skipped: [] });
  });
  it.each(files)('%s opens in the flashcards builder', (_, file) => {
    const { deck, skipped, withExtras } = setToDeck(cardFileToSet(file, now));
    expect(skipped).toEqual([]);
    expect(withExtras).toEqual(file.cards.filter((card) => card.blank !== undefined).map((card) => card.id));
    expect(deck.cards).toStrictEqual(file.cards.map(({ id, front, back }) => ({ id, front, back })));
  });
  it('marks only placeholder and sample files as samples, and keeps the exact status', () => {
    const file = files[0]![1];
    const seen = (['placeholder', 'sample', 'draft', 'in_review', 'published'] as const).map((status) => {
      const set = cardFileToSet({ ...file, status }, now);
      expect(validate(set)).toEqual([]);
      expect(setToCardFile(set)!.file.status).toBe(status);
      return [set.items[0]!.status, set.sample, set.author.origin];
    });
    expect(seen).toEqual([
      ['sample', true, 'cueory-sample'], ['sample', true, 'cueory-sample'],
      ['draft', false, 'user'], ['draft', false, 'user'], ['published', false, 'user'],
    ]);
  });
  it('is null for a set that did not come from a card file', () => {
    const set = deckToSet(sampleDeck(), info);
    expect(setToCardFile(set)).toBeNull();
    for (const cardFile of [3, null, {}, { id: 'a', lesson: 'b', status: 'toString' }]) expect(setToCardFile({ ...set, ext: { cardFile } })).toBeNull();
  });
});

describe('writing a card file after edits', () => {
  it.each<[string, (item: TermItem) => void]>([
    ['a front over 300 characters', (item) => { item.front = 'x'.repeat(301); }],
    ['a back over 600 characters', (item) => { item.back = 'x'.repeat(601); delete item.blank; }],
    ['a blank over 120 characters', (item) => { item.blank = 'x'.repeat(121); item.back = item.blank; }],
    ['a capital in its id', (item) => { item.id = 'Card.1'; }],
  ])('leaves out a card with %s, by name, and flashcards still open it', (_, change) => {
    const set = cardFileToSet(files.find(([, file]) => file.cards.length > 1)![1], now);
    const item = set.items[0] as TermItem;
    change(item);
    expect(validate(set)).toEqual([]);
    expect(setToDeck(set).skipped).toEqual([]);
    const written = setToCardFile(set)!;
    expect(written.skipped).toEqual([item.id]);
    expect(written.file.cards).toHaveLength(set.items.length - 1);
  });
  it('leaves out, by name, a card with another status or a picture, which the file cannot say', () => {
    const file = files.find(([, one]) => one.cards.length > 1)![1];
    const set = cardFileToSet({ ...file, status: 'published' }, now);
    const [first, second] = set.items as TermItem[];
    set.assets.push({ id: 'pic', kind: 'image', path: '/learn/kitchen/whisk.svg', alt: 'A whisk', width: 10, height: 10, credit: '' });
    second!.image = 'pic';
    set.items.push({ ...structuredClone(first!), id: 'new', status: 'draft' });
    expect(validate(set)).toEqual([]);
    expect(setToDeck(set).withExtras).toContain(second!.id);
    const written = setToCardFile(set)!;
    expect(written.skipped).toEqual([second!.id, 'new']);
    expect(written.file.cards.map(({ id }) => id)).toEqual(file.cards.map(({ id }) => id).filter((id) => id !== second!.id));
  });
  it('gives a file in a folder a valid set id', () => {
    const file = { ...files[0]![1], id: 'm05/l02' };
    const set = cardFileToSet(file, now);
    expect(validate(set)).toEqual([]);
    expect(setToCardFile(set)!.file).toStrictEqual(file);
  });
  it('is null when no card fits, because a file needs at least one', () => {
    expect(setToCardFile({ ...cardFileToSet(files[0]![1], now), items: [] })).toBeNull();
  });
});

describe('the flashcards builder', () => {
  it('writes this exact card item', () => {
    const set = deckToSet(sampleDeck(), info);
    expect(set.items[0]).toStrictEqual({
      id: 'card-1', kind: 'term', status: 'draft', tags: [], sourceIds: [], created: now, updated: now, front: 'whisk', back: 'adds air',
    });
    expect(validate(set)).toEqual([]);
  });
  it('comes back exactly, spaces, line breaks and repeated cards included', () => {
    const deck = sampleDeck();
    const before = structuredClone(deck);
    expect(setToDeck(viaFile(deckToSet(deck, info)))).toStrictEqual({ deck, skipped: [], withExtras: [] });
    expect(deck).toStrictEqual(before);
  });
  it('never gives a new card the id of a deleted one', () => {
    const deck = deleteCard(sampleDeck(), 'card-3');
    const back = setToDeck(viaFile(deckToSet(deck, info))).deck;
    expect(back.nextId).toBe(4);
    expect(addCard(back).card.id).toBe('card-4');
  });
  it('never gives a new card an id that any item in the set has, even without a saved number', () => {
    const set = deckToSet(sampleDeck(), info);
    // An ordinary deck is a plain set.
    expect('ext' in set).toBe(false);
    const question: McqItem = {
      ...(set.items[0] as TermItem), id: 'card-9', kind: 'mcq', stem: 'Which is a fruit?', answerType: 'single',
      choices: [{ id: 'a', text: 'apple' }, { id: 'b', text: 'chair' }], answer: ['a'], rationale: '', choiceRationales: {},
    };
    const view = setToDeck({ ...set, items: [...set.items, question] });
    expect(view.skipped).toEqual(['card-9']);
    const fromFile = { ...set, items: [...set.items, question], ext: { cardFile: { id: 'a', lesson: 'b', status: 'draft' } } };
    expect(setToCardFile(fromFile)!.skipped).toEqual(['card-9']);
    expect(view.deck.cards).toHaveLength(3);
    expect(view.deck.nextId).toBe(10);
  });
  it.each([
    ['at 2^53', ['9007199254740992'], 4],
    ['just below 2^53', ['9007199254740990', '9007199254740991'], 4],
    ['too long to be a number', ['9'.repeat(50)], 4],
    ['in a row at a round number', ['999999999', '1000000000'], 1_000_000_001],
    ['with too little room between them', ['9007199254000000', '9007199254740990'], 4],
    ['far apart', ['5000000', '9007199254740990'], 5_000_001],
  ])('never repeats an id when a file has huge card numbers: %s', (_, huge, expected) => {
    const set = deckToSet(sampleDeck(), info);
    const items = [...set.items, ...huge.map((number) => ({ ...(set.items[0] as TermItem), id: `card-${number}` }))];
    let { deck } = setToDeck({ ...set, items });
    expect(deck.nextId).toBe(expected);
    for (let i = 0; i < 5; i += 1) deck = addCard(deck).deck;
    expect(new Set(deck.cards.map((card) => card.id)).size).toBe(items.length + 5);
  });
  it('ignores a saved number that cannot be counted on from', () => {
    const set = deckToSet(sampleDeck(), info);
    for (const nextId of [Number.MAX_SAFE_INTEGER, 1e300, -5, 2.5, '9', null]) {
      expect(setToDeck({ ...set, ext: { flashcards: { nextId } } }).deck.nextId).toBe(4);
    }
    expect(setToDeck({ ...set, ext: { flashcards: { nextId: 12 } } }).deck.nextId).toBe(12);
  });
  it('leaves out cards with nothing on them, and keeps a half-written card for the validator to name', () => {
    const deck = updateCard(newDeck(3), 'card-2', { front: 'whisk' });
    const set = deckToSet(deck, info);
    expect(set.items.map((item) => item.id)).toEqual(['card-2']);
    expect(validate(set).map((problem) => `${problem.code} ${problem.path}`)).toEqual(['too-short items[0].back']);
    expect(setToDeck(set).deck.cards).toEqual([{ id: 'card-2', front: 'whisk', back: '' }]);
  });
  it('gives a deck without a title a set title, and takes it off again', () => {
    for (const title of ['', '  ']) {
      const set = deckToSet(setTitle(sampleDeck(), title), info);
      expect(set.title).toBe('New set');
      expect(validate(set)).toEqual([]);
      expect(setToDeck(set).deck.title).toBe(title);
      expect(setToDeck({ ...set, title: 'Tools' }).deck.title).toBe('Tools');
    }
    expect(setToDeck(deckToSet(setTitle(sampleDeck(), 'New set'), info)).deck.title).toBe('New set');
  });
  it('opens an empty set with one blank card', () => {
    const set = deckToSet(newDeck(), info);
    expect(set.items).toEqual([]);
    expect(setToDeck(set)).toEqual({ deck: { title: '', cards: [{ id: 'card-4', front: '', back: '' }], nextId: 5 }, skipped: [], withExtras: [] });
  });
  it('does not cut text that is too long: the validator reports it', () => {
    const set = deckToSet(addCard(sampleDeck(), 'x'.repeat(601), 'y').deck, info);
    expect((set.items[3] as TermItem).front).toHaveLength(601);
    expect(validate(set).map((problem) => problem.code)).toEqual(['too-long']);
  });
});
