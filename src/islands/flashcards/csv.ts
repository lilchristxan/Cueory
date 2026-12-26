/**
 * Plain CSV for the flashcards builder (pure logic, unit tested): a header row `front,back`, then one card per row.
 * Quotes, commas, doubled quotes and line breaks inside quoted cells are handled. Everything happens in the browser.
 */
import type { Card } from './deck';
import { readCsv, writeCsv, writeCsvCell } from '../../study-set/csv-core';

export const csvHeader = ['front', 'back'] as const;

/** Splits CSV text into rows of cells. `delimiter` is a comma unless the text is tab-separated. */
export function parseCsv(text: string, delimiter: ',' | '\t' = ','): string[][] {
  return readCsv(text, { delimiter });
}

export function csvCell(value: string): string {
  return writeCsvCell(value);
}

/** Rows of cells as CSV text, with CRLF line ends and no final line break. */
export function serializeCsv(rows: ReadonlyArray<ReadonlyArray<string>>): string {
  // Flashcards CSV has never guarded formula cells; that stays as it is until the study-set CSV replaces it.
  return writeCsv(rows, { formulaGuard: false });
}

/** The deck's filled cards as CSV with the `front,back` header row. */
export function cardsToCsv(cards: ReadonlyArray<Pick<Card, 'front' | 'back'>>): string {
  return serializeCsv([[...csvHeader], ...cards.map((card) => [card.front, card.back])]);
}

export interface ImportedCards {
  cards: Array<{ front: string; back: string }>;
  /** True when the first row was the `front,back` header. */
  hadHeader: boolean;
}

const oneLine = (value: string): string => value.replace(/\s*[\r\n]+\s*/g, ' ').trim();

/**
 * Cards from pasted or file text. A first row reading front,back (any case) is the header and is skipped. A cell with a
 * line break becomes one line, because a card's fields are single-line. Rows with nothing in them are skipped.
 */
export function csvToCards(text: string): ImportedCards {
  const firstLine = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] ?? '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  let rows = parseCsv(text, delimiter);
  const first = rows[0]?.map((cell) => cell.trim().toLowerCase());
  const hadHeader = first?.[0] === csvHeader[0] && first[1] === csvHeader[1] && first.length === 2;
  if (hadHeader) rows = rows.slice(1);
  const cards = rows
    .map((row) => ({ front: oneLine(row[0] ?? ''), back: oneLine(row[1] ?? '') }))
    .filter((card) => card.front !== '' || card.back !== '');
  return { cards, hadHeader };
}
