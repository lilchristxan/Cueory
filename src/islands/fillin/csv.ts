import { newId, parseLine, serializeLine, type Line } from './model';
import { readCsv as readRows, writeCsvCell } from '../../study-set/csv-core';

/**
 * Fill-in sets as CSV: one line per row, in one column. The blank words sit in the text between double square brackets, and
 * words after a bar inside the brackets are also accepted answers. The first row says so, so the file explains itself.
 */
export const CSV_HEADER = 'Line (mark each blank as [[word]]; accept other answers as [[word|other]])';

export function toCsv(lines: readonly Line[]): string {
  // Fill-in CSV has never guarded formula cells; that stays as it is until the study-set CSV replaces it.
  return [CSV_HEADER, ...lines.map((line) => writeCsvCell(serializeLine(line)))].join('\r\n') + '\r\n';
}

/** A small RFC 4180 reader: quoted cells may hold commas, doubled quotes and line breaks. Comma only. */
export function readCsv(source: string): string[][] {
  // Blank lines (a single empty cell) are skipped, as this reader always did.
  return readRows(source, { delimiter: ',' }).filter((row) => row.length > 1 || row[0] !== '');
}

/** Reads a file made by toCsv (or typed by hand): the first cell of each row is a line; the header row is skipped. */
export function fromCsv(source: string): Line[] {
  const rows = readCsv(source);
  const lines: Line[] = [];
  rows.forEach((row, index) => {
    const cell = (row[0] ?? '').trim();
    if (index === 0 && cell === CSV_HEADER) return;
    if (!cell) return;
    lines.push(parseLine(cell, newId()));
  });
  return lines;
}
