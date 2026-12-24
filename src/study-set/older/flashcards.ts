import { cardsToCsv, serializeCsv } from '../../islands/flashcards/csv';
import { GUARDED_HEADERS } from '../csv';
import { guardCell, needsGuard } from './cells';

/** The flashcards CSV, guarded when it needs to be. */
export function flashcardsCsv(cards: ReadonlyArray<{ front: string; back: string }>): string {
  if (!cards.some(({ front, back }) => needsGuard(front) || needsGuard(back))) return cardsToCsv(cards);
  return serializeCsv([[...GUARDED_HEADERS.flashcards], ...cards.map(({ front, back }) => [guardCell(front), guardCell(back)])]);
}
