/**
 * The flashcards builder's deck model (pure logic, unit tested). A deck lives in the open tab only: nothing is saved,
 * so a student signed out can build, study, export and print, and nothing is written to the browser.
 */
export interface Card {
  id: string;
  /** The term, shown first when studying. */
  front: string;
  /** The definition, shown after the card is flipped. */
  back: string;
}

export interface Deck {
  title: string;
  cards: Card[];
  /** The number the next card's id is made from. Ids are never reused, so a React key stays with its card. */
  nextId: number;
}

/** How many blank cards a new set starts with. */
export const startingCards = 3;

export function blankCard(id: number): Card {
  return { id: `card-${id}`, front: '', back: '' };
}

export function newDeck(count: number = startingCards): Deck {
  const cards: Card[] = [];
  for (let i = 1; i <= count; i += 1) cards.push(blankCard(i));
  return { title: '', cards, nextId: count + 1 };
}

export function addCard(deck: Deck, front = '', back = ''): { deck: Deck; card: Card } {
  const card: Card = { ...blankCard(deck.nextId), front, back };
  return { deck: { ...deck, cards: [...deck.cards, card], nextId: deck.nextId + 1 }, card };
}

export function setTitle(deck: Deck, title: string): Deck {
  return { ...deck, title };
}

export function updateCard(deck: Deck, id: string, change: Partial<Pick<Card, 'front' | 'back'>>): Deck {
  return { ...deck, cards: deck.cards.map((card) => (card.id === id ? { ...card, ...change } : card)) };
}

/** Deleting the only card leaves one blank card, so the editor never shows an empty list. */
export function deleteCard(deck: Deck, id: string): Deck {
  const cards = deck.cards.filter((card) => card.id !== id);
  if (cards.length === deck.cards.length) return deck;
  if (cards.length > 0) return { ...deck, cards };
  return { ...deck, cards: [blankCard(deck.nextId)], nextId: deck.nextId + 1 };
}

/** Moves a card to a place in the list (0 is first). Out-of-range places stop at the ends. */
export function moveCardTo(deck: Deck, id: string, place: number): Deck {
  const from = deck.cards.findIndex((card) => card.id === id);
  if (from < 0) return deck;
  const to = Math.max(0, Math.min(deck.cards.length - 1, place));
  if (to === from) return deck;
  const cards = [...deck.cards];
  const [moved] = cards.splice(from, 1);
  cards.splice(to, 0, moved!);
  return { ...deck, cards };
}

export function moveCard(deck: Deck, id: string, direction: -1 | 1): Deck {
  const from = deck.cards.findIndex((card) => card.id === id);
  return from < 0 ? deck : moveCardTo(deck, id, from + direction);
}

/** Swaps every card's term and definition. */
export function swapSides(deck: Deck): Deck {
  return { ...deck, cards: deck.cards.map((card) => ({ ...card, front: card.back, back: card.front })) };
}

export const isBlank = (card: Card): boolean => card.front.trim() === '' && card.back.trim() === '';

/** The cards with something written on them: what is studied, exported and printed. */
export function filledCards(deck: Deck): Card[] {
  return deck.cards.filter((card) => !isBlank(card));
}

export function hasContent(deck: Deck): boolean {
  return deck.title.trim() !== '' || filledCards(deck).length > 0;
}

/** Adds imported pairs. Blank cards the editor started with are dropped first, so an import does not leave gaps. */
export function appendCards(deck: Deck, pairs: ReadonlyArray<{ front: string; back: string }>): Deck {
  let next: Deck = { ...deck, cards: deck.cards.filter((card) => !isBlank(card)) };
  for (const pair of pairs) next = addCard(next, pair.front, pair.back).deck;
  if (next.cards.length === 0) next = addCard(next).deck;
  return next;
}

/** The name shown in the breadcrumb and on paper. */
export const deckName = (deck: Deck): string => deck.title.trim() || 'New set';
