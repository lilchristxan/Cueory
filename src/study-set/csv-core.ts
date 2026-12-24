/**
 * One shared CSV reader and writer (RFC 4180) for the study-set CSV and the three older CSV formats: flashcards,
 * fill-in and practice quiz (docs/proposals/one-study-app.md, section 3.4). Pure TypeScript, no browser APIs.
 *
 * Reading: UTF-8 text, an optional leading byte order mark is dropped, comma, semicolon or tab as the delimiter
 * (detected from the header line, or given), quoted cells may hold the delimiter, doubled quotes and line breaks,
 * CRLF, LF or CR line ends. A line break at the very end does not make an extra empty row.
 *
 * Writing: comma, RFC 4180 quoting, CRLF line ends, and the spreadsheet formula guard on every cell.
 */

export type CsvDelimiter = ',' | ';' | '\t';

export const CSV_DELIMITERS: readonly CsvDelimiter[] = [',', ';', '\t'];

const BOM = '\uFEFF';

const stripBom = (text: string): string => (text.startsWith(BOM) ? text.slice(BOM.length) : text);

/**
 * The delimiter of a file, judged by its header line (the first line): tab when it has tabs and no commas, semicolon
 * when it has semicolons and no commas, otherwise comma. What stands between quotes does not count.
 */
export function detectDelimiter(text: string): CsvDelimiter {
  const first = (stripBom(text).split(/\r\n|\r|\n/, 1)[0] ?? '').replace(/"[^"]*"/g, '""');
  if (first.includes('\t') && !first.includes(',')) return '\t';
  if (first.includes(';') && !first.includes(',')) return ';';
  return ',';
}

export interface ReadCsvOptions {
  /** The delimiter. When left out, it is detected from the header line. */
  delimiter?: string;
}

/** Splits CSV text into rows of cells. Rows are returned as they are, including blank lines as `['']`. */
export function readCsv(text: string, options: ReadCsvOptions = {}): string[][] {
  const source = stripBom(text);
  const delimiter = options.delimiter ?? detectDelimiter(source);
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

// A cell that starts with one of these can run as a formula when a spreadsheet opens the file, so export puts an
// apostrophe in front and import takes it off again (OWASP "CSV injection"). This is the quiz CSV's guard.
const FORMULA_START = /^[=+\-@\t\r]/;
const GUARDED = /^'[=+\-@\t\r]/;

/** The cell with a leading apostrophe when a spreadsheet could run it as a formula. */
export function guardFormula(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/** The cell with the guard apostrophe taken off again, when it was put there by `guardFormula`. */
export function unguardFormula(value: string): string {
  return GUARDED.test(value) ? value.slice(1) : value;
}

export interface WriteCsvOptions {
  /** Put the formula guard on every cell. On by default. */
  formulaGuard?: boolean;
  /** End the text with a final CRLF. Off by default. */
  finalLineBreak?: boolean;
}

/** One cell as CSV: quoted only when it holds a comma, a quote, a line break or leading or trailing spaces. */
export function writeCsvCell(value: string): string {
  return /[",\r\n]/.test(value) || value !== value.trim() ? `"${value.replaceAll('"', '""')}"` : value;
}

/** Rows of cells as CSV text: comma separated, CRLF line ends, formula guard on unless turned off. */
export function writeCsv(rows: ReadonlyArray<ReadonlyArray<string>>, options: WriteCsvOptions = {}): string {
  const guard = options.formulaGuard ?? true;
  const text = rows.map((row) => row.map((value) => writeCsvCell(guard ? guardFormula(value) : value)).join(',')).join('\r\n');
  return options.finalLineBreak && rows.length > 0 ? `${text}\r\n` : text;
}
