/**
 * Plain CSV for the flashcards builder (pure logic, unit tested): a header row `front,back`, then one card per row.
 * Quotes, commas, doubled quotes and line breaks inside quoted cells are handled. Everything happens in the browser.
 */
import type { Card } from './deck';

export const csvHeader = ['front', 'back'] as const;

/** Splits CSV text into rows of cells. `delimiter` is a comma unless the text is tab-separated. */
export function parseCsv(text: string, delimiter: ',' | '\t' = ','): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let touched = false;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
    touched = false;
  };
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"' && cell === '') {
      quoted = true;
      touched = true;
    } else if (char === delimiter) {
      endCell();
      touched = true;
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      endRow();
    } else {
      cell += char;
      touched = true;
    }
  }
  if (touched || cell !== '' || row.length > 0) endRow();
  return rows;
}

const needsQuotes = /[",\r\n]|^\s|\s$/;

export function csvCell(value: string): string {
  return needsQuotes.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** Rows of cells as CSV text, with CRLF line ends and no final line break. */
export function serializeCsv(rows: ReadonlyArray<ReadonlyArray<string>>): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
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
