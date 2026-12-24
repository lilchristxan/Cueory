import { cardsToCsv } from '../../islands/flashcards/csv';
import { guardCell } from './cells';

/** The flashcards CSV with the formula guard. Light, so the tool's menu can write it without loading the study-set readers. */
export const flashcardsCsv = (cards: ReadonlyArray<{ front: string; back: string }>): string =>
  cardsToCsv(cards.map(({ front, back }) => ({ front: guardCell(front), back: guardCell(back) })));
