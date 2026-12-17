import { describe, expect, it } from 'vitest';
import { addCard, appendCards, deckName, deleteCard, filledCards, hasContent, moveCard, moveCardTo, newDeck, startingCards, swapSides, updateCard } from '../../src/islands/flashcards/deck';
import { chunkPairs, mirrorRows } from '../../src/islands/flashcards/printlayout';
import { advance, back, buildRound, countOf, currentId, flip, isFinished, learningRound, mark, marked, shuffled, startRound } from '../../src/islands/flashcards/study';

const filled = () => {
  let deck = newDeck(3);
  deck = updateCard(deck, 'card-1', { front: 'A', back: 'a' });
  deck = updateCard(deck, 'card-2', { front: 'B', back: 'b' });
  deck = updateCard(deck, 'card-3', { front: 'C', back: 'c' });
  return deck;
};
const order = (deck: ReturnType<typeof newDeck>) => deck.cards.map((card) => card.front).join('');

describe('flashcards deck', () => {
  it('starts with blank cards and no content', () => {
    const deck = newDeck();
    expect(deck.cards).toHaveLength(startingCards);
    expect(hasContent(deck)).toBe(false);
    expect(deckName(deck)).toBe('New set');
  });

  it('adds cards with ids that are never reused', () => {
    const first = addCard(newDeck(1));
    const afterDelete = deleteCard(first.deck, first.card.id);
    expect(addCard(afterDelete).card.id).not.toBe(first.card.id);
  });

  it('edits one card without touching the others', () => {
    const deck = updateCard(newDeck(2), 'card-2', { front: 'Term' });
    expect(deck.cards.map((card) => card.front)).toEqual(['', 'Term']);
  });

  it('moves up, down and to a place, stopping at the ends', () => {
    const deck = filled();
    expect(order(moveCard(deck, 'card-1', -1))).toBe('ABC');
    expect(order(moveCard(deck, 'card-1', 1))).toBe('BAC');
    expect(order(moveCard(deck, 'card-3', -1))).toBe('ACB');
    expect(order(moveCardTo(deck, 'card-3', 0))).toBe('CAB');
    expect(order(moveCardTo(deck, 'card-1', 99))).toBe('BCA');
    expect(moveCard(deck, 'missing', 1)).toBe(deck);
  });

  it('deletes a card, and leaves one blank card when the last is deleted', () => {
    const deck = deleteCard(filled(), 'card-2');
    expect(order(deck)).toBe('AC');
    const single = deleteCard(newDeck(1), 'card-1');
    expect(single.cards).toHaveLength(1);
    expect(single.cards[0]!.id).not.toBe('card-1');
  });

  it('swaps every term and definition', () => {
    expect(swapSides(filled()).cards.map((card) => card.front + card.back)).toEqual(['aA', 'bB', 'cC']);
  });

  it('studies, exports and prints only the cards with writing on them', () => {
    const deck = updateCard(newDeck(3), 'card-2', { back: 'only a back' });
    expect(filledCards(deck).map((card) => card.id)).toEqual(['card-2']);
  });

  it('imports after dropping the blank cards, and never leaves the list empty', () => {
    const deck = appendCards(newDeck(3), [{ front: 'X', back: 'x' }]);
    expect(deck.cards.map((card) => card.front)).toEqual(['X']);
    expect(appendCards(newDeck(2), []).cards).toHaveLength(1);
  });
});

describe('flashcards study round', () => {
  const ids = ['1', '2', '3'];
  const counting = (values: number[]) => {
    let i = 0;
    return () => values[i++ % values.length]!;
  };

  it('shuffles with the random function it is given, and keeps every card', () => {
    const out = shuffled(ids, counting([0, 0]));
    expect([...out].sort()).toEqual(ids);
    expect(out).not.toEqual(ids);
  });

  it('builds the round from the starred cards only when asked', () => {
    const cards = ids.map((id) => ({ id, front: id, back: id }));
    expect(buildRound(cards, new Set(['2']), { shuffle: false, starredOnly: true })).toEqual(['2']);
    expect(buildRound(cards, new Set(['2']), { shuffle: false, starredOnly: false })).toEqual(ids);
  });

  it('flips, goes on, goes back and finishes', () => {
    let round = startRound(ids);
    expect(flip(round).flipped).toBe(true);
    round = advance(flip(round));
    expect(currentId(round)).toBe('2');
    expect(round.flipped).toBe(false);
    expect(currentId(back(round))).toBe('1');
    expect(back(startRound(ids)).index).toBe(0);
    round = advance(advance(round));
    expect(isFinished(round)).toBe(true);
    expect(advance(round).index).toBe(3);
    expect(flip(round).flipped).toBe(false);
  });

  it('counts marks and starts a round from the cards still being learned', () => {
    let round = startRound(ids);
    round = mark(round, 'known');
    round = mark(round, 'learning');
    expect(marked(round)).toBe(2);
    expect(countOf(round, 'known')).toBe(1);
    round = mark(round, 'learning');
    expect(isFinished(round)).toBe(true);
    expect(learningRound(round).order).toEqual(['2', '3']);
  });
});

describe('flashcards print layout', () => {
  it('puts eight cards on a sheet', () => {
    expect(chunkPairs([1, 2, 3, 4, 5, 6, 7, 8, 9]).map((sheet) => sheet.length)).toEqual([8, 1]);
  });

  it('mirrors each row of the backs sheet so a double-sided print lines up', () => {
    expect(mirrorRows([1, 2, 3, 4])).toEqual([2, 1, 4, 3]);
    expect(mirrorRows([1, 2, 3])).toEqual([2, 1, undefined, 3]);
  });
});
