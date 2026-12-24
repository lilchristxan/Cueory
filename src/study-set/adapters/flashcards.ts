/**
 * Flashcards to and from a study set (docs/proposals/one-study-app.md, plan P4a). A card is a `term` item. Two sources:
 * the builder's `Deck`, and a lesson's card file in content/cards.
 *
 * Nothing is cut or repaired here. A card with only one side written goes into the set as it is, and `validate` names the
 * side that is missing. Only a card with nothing on it is left out, as in the builder's own export.
 */
import type { Card, Deck } from '../../islands/flashcards/deck';
import type { ItemStatus, StudyItem, StudySet, TermItem } from '../types';

export interface NewSet {
  /** The set's own id, kept forever. */
  id: string;
  /** ISO 8601 UTC time. */
  now: string;
}

/** The title a deck without one gets, because a set needs a title. The same words the builder shows. */
const UNTITLED = 'New set';

const isTerm = (item: StudyItem): item is TermItem => item.kind === 'term';
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isBlank = (card: Card): boolean => card.front.trim() === '' && card.back.trim() === '';

function termItem(card: { id: string; front: string; back: string; blank?: string }, status: ItemStatus, now: string): TermItem {
  return {
    id: card.id, kind: 'term', status, tags: [], sourceIds: [], created: now, updated: now, front: card.front, back: card.back,
    ...(card.blank === undefined ? {} : { blank: card.blank }),
  };
}

/** How many free numbers in a row a deck needs ahead of it: far more cards than anyone adds in one sitting. */
const ROOM = 1_000_000;

/**
 * The number for the next new card: one more than the highest number in a `card-N` id or in `saved`. When that leaves
 * no room to count on (a file can hold an id near 2^53, where adding one stops working), the next lower number with
 * enough free numbers after it is used instead, so a new card never gets an id that is already in the set.
 */
function nextNumber(items: ReadonlyArray<{ id: string }>, saved = 1): number {
  const used = [...items.map(({ id }) => Number(/^card-(\d+)$/.exec(id)?.[1] ?? 0)), saved - 1, 0]
    .filter((number) => Number.isSafeInteger(number) && number >= 0).sort((a, b) => b - a);
  let above = Number.MAX_SAFE_INTEGER;
  for (const number of used) {
    if (above - number > ROOM) return number + 1;
    above = number;
  }
  return 1;
}

export function deckToSet(deck: Deck, { id, now }: NewSet): StudySet {
  const cards = deck.cards.filter((card) => !isBlank(card));
  // Only what the cards themselves cannot say is kept in `ext`, so an ordinary deck is a plain set.
  const extra = {
    ...(deck.nextId > nextNumber(cards) ? { nextId: deck.nextId } : {}),
    ...(deck.title.trim() === '' ? { title: deck.title } : {}),
  };
  return {
    format: 'cueory-study-set', version: 1, id, title: deck.title.trim() === '' ? UNTITLED : deck.title, description: '', language: 'en',
    created: now, updated: now, author: { name: '', origin: 'user' }, sample: false,
    scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [],
    items: cards.map((card) => termItem(card, 'draft', now)),
    ...(Object.keys(extra).length > 0 ? { ext: { flashcards: extra } } : {}),
  };
}

export interface DeckView {
  deck: Deck;
  /** Ids of the items flashcards cannot use. They stay in the set. */
  skipped: string[];
  /** Ids of cards with a picture, or a word the learn mode blanks out. The builder has no place for either. Both stay in the set. */
  withExtras: string[];
}

export function setToDeck(set: StudySet): DeckView {
  const saved = record(set.ext?.flashcards) ? set.ext.flashcards : {};
  // Every item counts, not only cards: a new card must not take the id of a question in the same set.
  let nextId = nextNumber(set.items, typeof saved.nextId === 'number' ? saved.nextId : undefined);
  const terms = set.items.filter(isTerm);
  const cards: Card[] = terms.map(({ id, front, back }) => ({ id, front, back }));
  // The editor never shows an empty list.
  if (cards.length === 0) {
    cards.push({ id: `card-${nextId}`, front: '', back: '' });
    nextId += 1;
  }
  const title = set.title === UNTITLED && typeof saved.title === 'string' ? saved.title : set.title;
  return {
    deck: { title, cards, nextId }, skipped: set.items.filter((item) => !isTerm(item)).map((item) => item.id),
    withExtras: terms.filter((item) => item.blank !== undefined || item.image !== undefined).map((item) => item.id),
  };
}

export type ContentStatus = 'placeholder' | 'sample' | 'draft' | 'in_review' | 'published';

/** A lesson's card file, as the `cards` collection in src/content.config.ts reads it. */
export interface CardFile {
  id: string;
  lesson: string;
  title: string;
  status: ContentStatus;
  cards: Array<{ id: string; front: string; back: string; blank?: string }>;
}

const ITEM_STATUS: Record<ContentStatus, ItemStatus> = {
  placeholder: 'sample', sample: 'sample', draft: 'draft', in_review: 'draft', published: 'published',
};

export function cardFileToSet(file: CardFile, now: string): StudySet {
  const status = ITEM_STATUS[file.status];
  const sample = status === 'sample';
  return {
    format: 'cueory-study-set', version: 1, // A file in a folder has a "/" in its id, which a set id cannot have.
    id: `set-cards-${file.id.replaceAll('/', '-')}`, title: file.title, description: '', language: 'en',
    created: now, updated: now, author: { name: '', origin: sample ? 'cueory-sample' : 'user' }, sample,
    scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [],
    items: file.cards.map((card) => termItem(card, status, now)),
    ext: { cardFile: { id: file.id, lesson: file.lesson, status: file.status } },
  };
}

/** The `cards` collection's limits in src/content.config.ts, which a file must meet to build. A study set allows more. */
const FILE = { front: 300, back: 600, blank: 120, id: /^[a-z0-9-]+$/ } as const;

function fitsFile({ id, front, back, blank }: CardFile['cards'][number]): boolean {
  const word = blank?.trim();
  return FILE.id.test(id) && front.length <= FILE.front && back.length <= FILE.back
    && (word === undefined || (word !== '' && word.length <= FILE.blank && back.includes(word)));
}

/**
 * The card file a set was made from, with the set's present title and cards, and the ids of the items a file cannot
 * hold. A file has one status for all its cards and no pictures, so a card with another status, or with a picture, is one
 * of those: a draft card never ends up in a published file. Null when the set did not come from one, or no card fits.
 */
export function setToCardFile(set: StudySet): { file: CardFile; skipped: string[] } | null {
  const saved = set.ext?.cardFile;
  if (!record(saved) || typeof saved.id !== 'string' || typeof saved.lesson !== 'string') return null;
  if (typeof saved.status !== 'string' || !Object.hasOwn(ITEM_STATUS, saved.status)) return null;
  const status = ITEM_STATUS[saved.status as ContentStatus];
  const usable = set.items.filter(isTerm).filter((item) => item.status === status && item.image === undefined);
  const cards = usable.map(({ id, front, back, blank }) => ({ id, front, back, ...(blank === undefined ? {} : { blank }) })).filter(fitsFile);
  if (cards.length === 0) return null;
  const kept = new Set(cards.map(({ id }) => id));
  return {
    file: { id: saved.id, lesson: saved.lesson, title: set.title, status: saved.status as ContentStatus, cards },
    skipped: set.items.filter(({ id }) => !kept.has(id)).map(({ id }) => id),
  };
}
