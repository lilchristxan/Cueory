/**
 * Another tool's stylesheet, on the page only while its screen is open. Each builder's stylesheet also sets how its own
 * page prints (`@page` and what is hidden), so one that stayed behind would change how the builder underneath prints.
 */
import fillIn from '../../styles/fillin.css?url';
import cards from '../../styles/flashcards.css?url';
import board from '../../styles/math-board.css?url';
import quiz from '../../styles/practice-quiz.css?url';
import studyAs from '../../styles/study-as.css?url';
import type { ModeId } from './plan';

/** The dialog and the top bar. */
export const BASE_SHEETS: readonly string[] = [quiz, studyAs];
export const VIEW_SHEETS: Record<ModeId, readonly string[]> = { cards: [cards], learn: [board], quiz: [], 'fill-in': [fillIn], organizer: [] };

export interface Sheets {
  ready: Promise<void>;
  remove: () => void;
}

export function addSheets(hrefs: readonly string[]): Sheets {
  const links = hrefs.map((href) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    return link;
  });
  const ready = Promise.all(links.map((link) => new Promise<void>((resolve, reject) => {
    link.addEventListener('load', () => resolve());
    link.addEventListener('error', () => reject(new Error('A stylesheet did not load.')));
  }))).then(() => undefined);
  document.head.append(...links);
  return { ready, remove: () => links.forEach((link) => link.remove()) };
}
