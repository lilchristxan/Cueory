/**
 * The study round for a flashcards set (pure logic, unit tested): which cards are in the round, in what order, and what
 * the student has marked. Nothing here is saved.
 */
import type { Card } from './deck';

export interface RoundOptions {
  shuffle: boolean;
  starredOnly: boolean;
}

/** Fisher-Yates with an injectable random function, so tests are repeatable. */
export function shuffled<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The ids of the cards in a round, in the order they are shown. */
export function buildRound(cards: readonly Card[], starred: ReadonlySet<string>, options: RoundOptions, random: () => number = Math.random): string[] {
  const ids = cards.filter((card) => !options.starredOnly || starred.has(card.id)).map((card) => card.id);
  return options.shuffle ? shuffled(ids, random) : ids;
}

export type Mark = 'known' | 'learning';

export interface Round {
  order: string[];
  /** Where the student is: `order.length` means the round is finished. */
  index: number;
  flipped: boolean;
  marks: Record<string, Mark>;
}

export function startRound(order: string[]): Round {
  return { order, index: 0, flipped: false, marks: {} };
}

export const isFinished = (round: Round): boolean => round.index >= round.order.length;
export const currentId = (round: Round): string | null => round.order[round.index] ?? null;
export const flip = (round: Round): Round => (isFinished(round) ? round : { ...round, flipped: !round.flipped });

/** Next card without marking the one just seen. */
export function advance(round: Round): Round {
  return isFinished(round) ? round : { ...round, index: round.index + 1, flipped: false };
}

export function back(round: Round): Round {
  return round.index === 0 ? round : { ...round, index: Math.min(round.index, round.order.length) - 1, flipped: false };
}

/** Marks the current card and moves on. */
export function mark(round: Round, how: Mark): Round {
  const id = currentId(round);
  if (id === null) return round;
  return advance({ ...round, marks: { ...round.marks, [id]: how } });
}

/** How many cards in the round have been marked: the progress count. */
export const marked = (round: Round): number => round.order.filter((id) => round.marks[id] !== undefined).length;
export const countOf = (round: Round, how: Mark): number => round.order.filter((id) => round.marks[id] === how).length;

/** A new round from the cards still marked "still learning". */
export function learningRound(round: Round, random: () => number = Math.random, shuffle = false): Round {
  const ids = round.order.filter((id) => round.marks[id] === 'learning');
  return startRound(shuffle ? shuffled(ids, random) : ids);
}
