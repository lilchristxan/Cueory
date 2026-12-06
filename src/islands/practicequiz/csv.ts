import { blankQuestion, filledChoices, LIMITS, newId, type Question, type Quiz } from './quiz';

/**
 * CSV and pasted text in and out of a quiz. Runs in the browser; nothing is uploaded. Columns: question, option 1 to
 * option n, correct (option numbers such as "1;3") and explanation. Quoted cells may hold commas, quotes and new lines.
 */

export const MAX_FILE_BYTES = 1_000_000;

export interface Skipped {
  /** The row, counting the header row as 1 (CSV) or the block number (pasted text). */
  row: number;
  question: string;
  reason: string;
}

/** One row of the preview, in file order: a question that will be added, or one that cannot be. */
export type ImportItem = { question: Question; skipped?: undefined } | { question?: undefined; skipped: Skipped };

export interface Imported {
  questions: Question[];
  skipped: Skipped[];
  items: ImportItem[];
  /** Set when the whole file cannot be read. */
  error?: string;
}

const REASON_NO_CORRECT = 'Not imported: no correct answer.';

/** Splits text into rows of cells (RFC 4180 style: "" is a quote inside quotes). */
export function parseDelimited(text: string, delimiter = ','): string[][] {
  const source = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let started = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]!;
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') {
      quoted = true;
      started = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
      started = true;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      started = false;
    } else {
      cell += ch;
      started = true;
    }
  }
  if (started || cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim() !== ''));
}

/** Comma unless the header line has tabs and no commas (a .tsv file). */
export function detectDelimiter(text: string): string {
  const first = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] ?? '';
  if (first.includes('\t') && !first.includes(',')) return '\t';
  if (first.includes(';') && !first.includes(',')) return ';';
  return ',';
}

// A cell that starts with one of these can run as a formula when a spreadsheet opens the file, so export puts an
// apostrophe in front and import takes it off again (OWASP "CSV injection").
const FORMULA_START = /^[=+\-@\t\r]/;

function safeCell(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

function unsafeCell(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

function quote(value: string): string {
  return /[",\r\n]/.test(value) || value !== value.trim() ? `"${value.replace(/"/g, '""')}"` : value;
}

/** The quiz as CSV text with a header row. Blank choices are left out; the images stay in the page. */
export function quizToCsv(quiz: Quiz): string {
  const questions = quiz.questions.map((question) => ({ ...question, choices: filledChoices(question) }));
  const width = Math.max(LIMITS.minChoices, ...questions.map((question) => question.choices.length));
  const header = ['question', ...Array.from({ length: width }, (_, i) => `option ${i + 1}`), 'correct', 'explanation'];
  const lines = [header.map(quote).join(',')];
  for (const question of questions) {
    const options = Array.from({ length: width }, (_, i) => question.choices[i]?.text ?? '');
    const correct = question.choices.flatMap((choice, i) => (choice.correct ? [String(i + 1)] : [])).join(';');
    lines.push([question.text, ...options, correct, question.explanation].map((value) => quote(safeCell(value))).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** The template people download: the header and two neutral sample rows. */
export function csvTemplate(): string {
  const sample = (text: string, explanation: string, choices: [string, boolean][]) => ({
    ...blankQuestion(),
    text,
    explanation,
    choices: choices.map(([choice, correct]) => ({ id: newId('c'), text: choice, correct })),
  });
  return quizToCsv({
    title: '',
    questions: [
      sample('Which tool beats eggs?', 'A whisk adds air as it mixes.', [['Whisk', true], ['Ladle', false], ['Tongs', false], ['Peeler', false]]),
      sample('Which tools can drain water?', 'Both have holes that let water through.', [['Colander', true], ['Spatula', false], ['Strainer', true], ['Zester', false]]),
    ],
  });
}

function correctNumbers(cell: string): number[] {
  return cell
    .split(/[;,|\s]+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => (/^\d+$/.test(token) ? Number(token) : /^[a-z]$/i.test(token) ? token.toUpperCase().charCodeAt(0) - 64 : NaN))
    .filter((n) => Number.isInteger(n) && n >= 1);
}

function tooLong(question: string, choices: string[], explanation: string): string | null {
  if (question.length > LIMITS.question) return `Not imported: the question is over ${LIMITS.question} characters.`;
  if (choices.some((text) => text.length > LIMITS.choice)) return `Not imported: a choice is over ${LIMITS.choice} characters.`;
  if (explanation.length > LIMITS.explanation) return `Not imported: the explanation is over ${LIMITS.explanation} characters.`;
  return null;
}

/** Reads CSV text (header row required) into questions, with the rows that could not be used. */
export function csvToQuestions(text: string, delimiter?: string): Imported {
  if (text.length > MAX_FILE_BYTES) return { questions: [], skipped: [], items: [], error: 'This file is too large.' };
  const rows = parseDelimited(text, delimiter ?? detectDelimiter(text));
  if (rows.length === 0) return { questions: [], skipped: [], items: [], error: 'This file has no questions.' };
  const header = rows[0]!.map((cell) => cell.trim().toLowerCase());
  const questionCol = header.indexOf('question');
  if (questionCol < 0) return { questions: [], skipped: [], items: [], error: 'The first row needs a "question" column.' };
  const optionCols = header
    .map((name, col) => ({ col, match: /^(?:option|choice)\s*(\d+)$/.exec(name) }))
    .filter((entry): entry is { col: number; match: RegExpExecArray } => entry.match !== null)
    .map((entry) => ({ col: entry.col, number: Number(entry.match[1]) }))
    .sort((a, b) => a.number - b.number);
  const correctCol = header.indexOf('correct');
  const explanationCol = header.indexOf('explanation');
  if (optionCols.length < LIMITS.minChoices || correctCol < 0) return { questions: [], skipped: [], items: [], error: 'The first row needs "option 1", "option 2" and "correct" columns.' };

  const questions: Question[] = [];
  const skipped: Skipped[] = [];
  const items: ImportItem[] = [];
  const skip = (row: number, question: string, reason: string) => {
    const entry = { row, question, reason };
    skipped.push(entry);
    items.push({ skipped: entry });
  };
  rows.slice(1).forEach((cells, offset) => {
    const row = offset + 2;
    const cell = (col: number) => unsafeCell((cells[col] ?? '').trim());
    const text = cell(questionCol);
    const explanation = explanationCol >= 0 ? cell(explanationCol) : '';
    const options = optionCols.map((entry) => ({ number: entry.number, text: cell(entry.col) })).filter((option) => option.text !== '');
    const long = tooLong(text, options.map((option) => option.text), explanation);
    if (text === '') return skip(row, '', 'Not imported: no question.');
    if (options.length < LIMITS.minChoices) return skip(row, text, 'Not imported: needs at least two choices.');
    if (options.length > LIMITS.choices) return skip(row, text, `Not imported: more than ${LIMITS.choices} choices.`);
    if (long) return skip(row, text, long);
    const wanted = new Set(correctNumbers((cells[correctCol] ?? '').trim()));
    const choices = options.map((option) => ({ id: newId('c'), text: option.text, correct: wanted.has(option.number) }));
    if (!choices.some((choice) => choice.correct)) return skip(row, text, REASON_NO_CORRECT);
    const made = { ...blankQuestion(), text, explanation, choices };
    questions.push(made);
    items.push({ question: made });
  });
  return { questions: questions.slice(0, LIMITS.questions), skipped, items };
}

/**
 * Pasted text: a question on the first line of a block, one choice per line after it, a blank line between blocks, and
 * a star in front of every correct choice.
 */
export function pasteToQuestions(text: string): Imported {
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.split('\n').map((line) => line.trim()).filter(Boolean))
    .filter((lines) => lines.length > 0);
  const questions: Question[] = [];
  const skipped: Skipped[] = [];
  const items: ImportItem[] = [];
  const skip = (row: number, question: string, reason: string) => {
    const entry = { row, question, reason };
    skipped.push(entry);
    items.push({ skipped: entry });
  };
  blocks.forEach((lines, index) => {
    const row = index + 1;
    const [first, ...rest] = lines;
    const text = first!;
    const options = rest.map((line) => {
      const correct = line.startsWith('*');
      return { text: (correct ? line.slice(1) : line).trim(), correct };
    }).filter((option) => option.text !== '');
    const long = tooLong(text, options.map((option) => option.text), '');
    if (options.length < LIMITS.minChoices) return skip(row, text, 'Not imported: needs at least two choices.');
    if (options.length > LIMITS.choices) return skip(row, text, `Not imported: more than ${LIMITS.choices} choices.`);
    if (long) return skip(row, text, long);
    if (!options.some((option) => option.correct)) return skip(row, text, REASON_NO_CORRECT);
    const made = { ...blankQuestion(), text, choices: options.map((option) => ({ id: newId('c'), ...option })) };
    questions.push(made);
    items.push({ question: made });
  });
  return { questions: questions.slice(0, LIMITS.questions), skipped, items };
}
