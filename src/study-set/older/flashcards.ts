import { cardsToCsv, serializeCsv } from '../../islands/flashcards/csv';
import { GUARDED, guardCell, needsGuard } from './cells';

/** The flashcards CSV, guarded when it needs to be. Light, so the tool's menu can write it without the study-set readers. */
export function flashcardsCsv(cards: ReadonlyArray<{ front: string; back: string }>): string {
  if (!cards.some(({ front, back }) => needsGuard(front) || needsGuard(back))) return cardsToCsv(cards);
  return serializeCsv([[GUARDED.flashcards, 'Back'], ...cards.map(({ front, back }) => [guardCell(front), guardCell(back)])]);
}
