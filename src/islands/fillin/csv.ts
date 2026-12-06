import { newId, parseLine, serializeLine, type Line } from './model';

/**
 * Fill-in sets as CSV: one line per row, in one column. The blank words sit in the text between double square brackets, and
 * words after a bar inside the brackets are also accepted answers. The first row says so, so the file explains itself.
 */
export const CSV_HEADER = 'Line (mark each blank as [[word]]; accept other answers as [[word|other]])';

const quote = (cell: string): string => (/[",\r\n]/.test(cell) || cell !== cell.trim() ? `"${cell.replace(/"/g, '""')}"` : cell);

export function toCsv(lines: readonly Line[]): string {
  return [CSV_HEADER, ...lines.map((line) => quote(serializeLine(line)))].join('\r\n') + '\r\n';
}

/** A small RFC 4180 reader: quoted cells may hold commas, doubled quotes and line breaks. */
export function readCsv(source: string): string[][] {
  const text = source.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  const endCell = () => {
    row.push(cell);
    cell = '';
    wasQuoted = false;
  };
  const endRow = () => {
    endCell();
    if (row.length > 1 || row[0] !== '' || wasQuoted) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"' && cell === '') {
      quoted = true;
      wasQuoted = true;
    } else if (char === ',') endCell();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      endRow();
    } else cell += char;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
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
