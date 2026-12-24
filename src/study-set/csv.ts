/**
 * The study set as CSV, for spreadsheet users (docs/proposals/one-study-app.md, sections 3.4 and 3.6). It carries `term`,
 * `mcq` and `cloze` items; every other kind needs the JSON file. The three older files (flashcards, practice quiz and
 * fill-in) are read by their header, and a set can be written in their shapes.
 *
 * Nothing is lost quietly. Reading reports every row it cannot use and everything it had to change, and `exportCsv`
 * works out what a file leaves out by reading that file back and comparing it with the set.
 */
import { CSV_HEADER as FILL_IN_HEADER } from '../islands/fillin/csv';
import { parseLine, serializeLine } from '../islands/fillin/model';
import { detectDelimiter, readCsv, unguardFormula, writeCsv, type CsvDelimiter } from './csv-core';
import {
  CHOICE_IDS, FORMAT, ITEM_ID_PATTERN, LIMITS, VERSION,
  type ChoiceId, type ClozeItem, type Ext, type ItemStatus, type McqItem, type SortItem, type StudyItem, type StudySet,
  type TermItem,
} from './types';
import { validate } from './validate';

/** The largest CSV file that is read, and the most items in a set (section 3.7). */
export const MAX_CSV_BYTES = 2 * 1024 * 1024;
export const MAX_ITEMS = LIMITS.set.items.max;

/** The shapes a set can be written in. */
export type CsvShape = 'set' | 'flashcards' | 'quiz' | 'fill-in';
/** What can be read: those, and a sheet of `text, group` pairs. */
export type CsvFormat = CsvShape | 'pairs';

type PlainItem = TermItem | McqItem | ClozeItem;
type PlainKind = PlainItem['kind'];
/** The filled cells of one row, by column name. */
type Cells = Map<string, string>;

const NUMBERS = CHOICE_IDS.map((_, index) => index + 1);
const COMMON_COLUMNS = ['kind', 'id', 'hint', 'tags', 'module', 'objective', 'sources', 'status'];
const KIND_COLUMNS: Record<PlainKind, readonly string[]> = {
  term: ['front', 'back', 'blank'],
  mcq: ['stem', 'answer_type', ...NUMBERS.map((n) => `choice_${n}`), 'answer', 'rationale', ...NUMBERS.map((n) => `rationale_${n}`)],
  cloze: ['text', 'distractors'],
};
/** Every column that is always written, in the order of section 3.4. */
const COLUMNS = [
  'kind', 'id', ...KIND_COLUMNS.term, ...KIND_COLUMNS.mcq, ...KIND_COLUMNS.cloze, 'tags', 'module', 'objective', 'sources', 'status',
];
/** `group` is only ever read, and `hint` is written only when an item has one. */
const KNOWN_COLUMNS = new Set([...COLUMNS, 'group', 'hint']);

const isPlain = (item: StudyItem): item is PlainItem => Object.hasOwn(KIND_COLUMNS, item.kind);
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// ---- cells ----

// The shared guard cannot tell its own apostrophe from one that was already in front of "=", so such text gets one more.
const protect = (value: string): string => (/^'+[=+\-@\t\r]/.test(value) ? `'${value}` : value);
const restore = (value: string): string => (/^''+[=+\-@\t\r]/.test(value) ? value.slice(1) : unguardFormula(value));
const write = (rows: string[][]): string => writeCsv(rows.map((row) => row.map(protect)), { finalLineBreak: true });

/**
 * The older tools wrote flashcards and fill-in files without the guard, so an apostrophe there is the student's own. A
 * file written here says that it is guarded in its header, in a way the older readers accept and nobody types by hand.
 * The quiz and fill-in readers skip a header cell they do not know, so those files say it in words. The flashcards reader
 * takes exactly two cells, in any case, so that file has a header in an odd one.
 */
export const GUARDED_HEADERS = {
  flashcards: ['Front', 'bacK'],
  quiz: 'An apostrophe before = + - or @ is not part of the text',
  'fill-in': 'An apostrophe before = + - or @ is not part of the line',
} as const;

/** True when this header row of an older file says that the file was written with the guard. */
export function isGuardedHeader(format: keyof typeof GUARDED_HEADERS, header: readonly string[]): boolean {
  const cells = header.map((cell) => cell.trim());
  const mark = GUARDED_HEADERS[format];
  return typeof mark === 'string' ? cells.includes(mark) : mark.every((cell, index) => cells[index] === cell);
}

/** How to read the cells of an older file with this header row. */
function legacyDecoder(format: keyof typeof GUARDED_HEADERS, header: readonly string[]): (cell: string) => string {
  if (isGuardedHeader(format, header)) return restore;
  // The quiz tool always had the shared guard, but not the extra apostrophe.
  return format === 'quiz' ? unguardFormula : (cell) => cell;
}

/** A list in one cell, separated by ";". A ";" or "\" inside an entry gets a "\" in front. */
const joinList = (list: readonly string[]): string => list.map((entry) => entry.replace(/[\\;]/g, '\\$&')).join(';');

function splitList(cell: string): string[] {
  const list = [''];
  for (const [part] of cell.matchAll(/\\[\\;]|[^]/g)) {
    if (part === ';') list.push('');
    else list[list.length - 1] += part.length === 2 && part.startsWith('\\') ? part[1]! : part;
  }
  return list.map((entry) => entry.trim()).filter(Boolean);
}

/** Choice numbers from "1;3" or "A, C", in the order they are written, and the parts that are neither. */
function choiceNumbers(cell: string): { numbers: number[]; unread: string[] } {
  const numbers = new Set<number>();
  const unread: string[] = [];
  for (const token of cell.split(/[;,|\s]+/).filter(Boolean)) {
    const number = /^\d+$/.test(token) ? Number(token) : /^[a-z]$/i.test(token) ? token.toLowerCase().charCodeAt(0) - 96 : 0;
    if (number < 1) unread.push(token);
    else numbers.add(number);
  }
  return { numbers: [...numbers], unread };
}

// ---- set-level rows ----

/** The `kind=set` rows: how each key is written, and how it goes back into a set (undefined when it cannot be read). */
const SET_KEYS: ReadonlyArray<{ key: string; get(set: StudySet): string; put(set: StudySet, value: string): StudySet | undefined }> = [
  { key: 'title', get: (set) => set.title, put: (set, title) => ({ ...set, title }) },
  { key: 'description', get: (set) => set.description, put: (set, description) => ({ ...set, description }) },
  { key: 'language', get: (set) => set.language, put: (set, language) => ({ ...set, language }) },
  { key: 'id', get: (set) => set.id, put: (set, id) => ({ ...set, id }) },
  { key: 'created', get: (set) => set.created, put: (set, created) => ({ ...set, created }) },
  { key: 'updated', get: (set) => set.updated, put: (set, updated) => ({ ...set, updated }) },
  { key: 'author', get: (set) => set.author.name, put: (set, name) => ({ ...set, author: { ...set.author, name } }) },
  {
    key: 'origin', get: (set) => (set.author.origin === 'user' ? '' : set.author.origin),
    put: (set, origin) => ({ ...set, author: { ...set.author, origin: origin as StudySet['author']['origin'] } }),
  },
  {
    key: 'sample', get: (set) => (set.sample ? 'true' : ''),
    put: (set, value) => (/^(true|false)$/i.test(value) ? { ...set, sample: value.toLowerCase() === 'true' } : undefined),
  },
  { key: 'course', get: (set) => set.scope.course, put: (set, course) => ({ ...set, scope: { ...set.scope, course } }) },
  { key: 'module', get: (set) => set.scope.module, put: (set, module) => ({ ...set, scope: { ...set.scope, module } }) },
  {
    key: 'objectives', get: (set) => joinList(set.scope.objectives),
    put: (set, value) => ({ ...set, scope: { ...set.scope, objectives: splitList(value) } }),
  },
  { key: 'tags', get: (set) => joinList(set.tags), put: (set, value) => ({ ...set, tags: splitList(value) }) },
];

/** Cells of columns this format does not know, kept in `ext.csv` so the next export writes them back. */
function keptCells(ext: Ext | undefined): Array<[string, string]> {
  return record(ext?.csv) ? Object.entries(ext.csv).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== '') : [];
}
const keptSources = (ext: Ext | undefined): string[] =>
  Array.isArray(ext?.csvSources) ? ext.csvSources.filter((id): id is string => typeof id === 'string') : [];

// ---- writing ----

/** The choice letters when they rise from `a` (gaps allowed), so each keeps its own column. Otherwise choices go in order. */
function choiceColumns(item: McqItem): Map<string, number> {
  const numbers = item.choices.map((choice) => CHOICE_IDS.indexOf(choice.id) + 1);
  const rising = numbers.every((number, index) => number > (numbers[index - 1] ?? 0));
  return new Map(item.choices.map((choice, index) => [choice.id, rising ? numbers[index]! : index + 1]));
}

function itemCells(item: PlainItem): Cells {
  const cells: Cells = new Map();
  const own = [...COMMON_COLUMNS, ...KIND_COLUMNS[item.kind]];
  for (const [name, value] of keptCells(item.ext)) if (!own.includes(columnName(name))) cells.set(columnName(name), value);
  cells.set('kind', item.kind).set('id', item.id).set('status', item.status).set('hint', item.hint ?? '')
    .set('tags', joinList(item.tags)).set('module', item.scope?.module ?? '').set('objective', joinList(item.scope?.objectives ?? []))
    .set('sources', joinList([...item.sourceIds, ...keptSources(item.ext)]));
  if (item.kind === 'term') cells.set('front', item.front).set('back', item.back).set('blank', item.blank ?? '');
  else if (item.kind === 'cloze') cells.set('text', item.text).set('distractors', joinList(item.distractors));
  else {
    const columns = choiceColumns(item);
    cells.set('stem', item.stem).set('answer_type', item.answerType).set('rationale', item.rationale);
    cells.set('answer', item.answer.flatMap((id) => columns.get(id) ?? []).join(';'));
    for (const choice of item.choices) {
      const number = columns.get(choice.id)!;
      if (number > CHOICE_IDS.length) continue;
      cells.set(`choice_${number}`, choice.text).set(`rationale_${number}`, item.choiceRationales[choice.id] ?? '');
    }
  }
  return cells;
}

interface Written {
  csv: string;
  /** The row of each item that was written, counting the header as 1, by its place in `set.items`. */
  rows: Map<number, number>;
  /** How many columns of `ext.csv` cells there was no room for. */
  columnsLeftOut: number;
}

/**
 * Every row has a separator for every column, so columns that only a few items use can make a small set a huge file. The
 * columns we do not know may add this many separators, which leaves most of the 2 MB for what is written in the cells.
 */
const MAX_EXTRA_SEPARATORS = 500_000;

function writeSet(set: StudySet): Written {
  const always = ['title', 'language', 'id', 'created', 'updated'];
  const setCells = SET_KEYS.map(({ key, get }): [string, string] => [key, get(set)]).filter(([key, value]) => value !== '' || always.includes(key));
  const extra = keptCells(set.ext).filter(([key]) => !SET_KEYS.some((known) => known.key === key.toLowerCase()));
  const setRows = [...setCells, ...extra].map(([key, value]): Cells => new Map([['kind', 'set'], ['front', key], ['back', value]]));

  const rows = new Map<number, number>();
  const body = [...setRows];
  set.items.forEach((item, index) => {
    if (!isPlain(item)) return;
    body.push(itemCells(item));
    rows.set(index, body.length + 1);
  });
  const more = new Set(body.flatMap((cells) => [...cells].filter(([name, value]) => value !== '' && !COLUMNS.includes(name)).map(([name]) => name)));
  const ours = [...more].filter((name) => KNOWN_COLUMNS.has(name));
  const others = [...more].filter((name) => !KNOWN_COLUMNS.has(name));
  const written = others.slice(0, Math.floor(MAX_EXTRA_SEPARATORS / (body.length + 1)));
  const header = [...COLUMNS, ...ours, ...written];
  const csv = write([header, ...body.map((cells) => header.map((name) => cells.get(name) ?? ''))]);
  return { csv, rows, columnsLeftOut: others.length - written.length };
}

function writeLegacy(set: StudySet, shape: Exclude<CsvShape, 'set'>): Written {
  const width = Math.max(LIMITS.mcq.choices.min, ...set.items.filter(isPlain).map((item) => (item.kind === 'mcq' ? item.choices.length : 0)));
  const options = Array.from({ length: width }, (_, index) => index);
  const header = {
    flashcards: [...GUARDED_HEADERS.flashcards],
    quiz: ['question', ...options.map((index) => `option ${index + 1}`), 'correct', 'explanation', GUARDED_HEADERS.quiz],
    'fill-in': [FILL_IN_HEADER, GUARDED_HEADERS['fill-in']],
  }[shape];
  const rows = new Map<number, number>();
  const body: string[][] = [];
  set.items.forEach((item, index) => {
    if (!isPlain(item)) return;
    if (shape === 'flashcards' && item.kind === 'term') body.push([item.front, item.back]);
    else if (shape === 'fill-in' && item.kind === 'cloze') body.push([item.text]);
    else if (shape === 'quiz' && item.kind === 'mcq') {
      const numbers = item.answer.map((id) => item.choices.findIndex((choice) => choice.id === id) + 1).filter((number) => number > 0);
      body.push([item.stem, ...options.map((at) => item.choices[at]?.text ?? ''), numbers.join(';'), item.rationale]);
    } else return;
    rows.set(index, body.length + 1);
  });
  return { csv: write([header, ...body]), rows, columnsLeftOut: 0 };
}

// ---- reading ----

export interface ReadSetCsvOptions {
  /** The id a set gets when the file has none. */
  id: string;
  /** ISO 8601 UTC time, for a file without dates. */
  now: string;
  /** The title a set gets when the file has none. */
  title?: string;
  /** Read the file as this format instead of working it out. Needed for a flashcards file without its header row. */
  as?: CsvFormat;
  /** `term` turns `text, group` pairs into cards even when they fit an organizer sort. */
  pairsAs?: 'sort' | 'term';
}

export interface SkippedRow {
  /** The row in the file, counting the first one as 1. */
  row: number;
  reason: string;
  /** What the row holds, so it can be shown and copied. */
  cells: string[];
}

export interface CsvNote {
  row: number;
  message: string;
}

export type CsvRead =
  | {
    ok: true;
    format: CsvFormat;
    /** Always passes `validate`. */
    set: StudySet;
    /** The file row of each item in `set.items`. */
    rows: number[];
    /** Rows that could not become an item. */
    skipped: SkippedRow[];
    /** Rows that were used but not exactly as written. */
    notes: CsvNote[];
  }
  | { ok: false; error: string };

const lower = (cell: string): string => cell.trim().toLowerCase();
const filled = (row: readonly string[]): boolean => row.some((cell) => cell.trim() !== '');
const OPTION = /^(?:option|choice)\s*(\d+)$/;

/** A column's name: ours when it is one of ours in any spelling ("Choice 1"), otherwise as it is written. */
function columnName(name: string): string {
  const known = name.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return KNOWN_COLUMNS.has(known) ? known : name.trim();
}

function quizColumnName(name: string): string {
  const known = lower(name);
  const option = OPTION.exec(known);
  if (option) return `option ${Number(option[1])}`;
  return ['question', 'correct', 'explanation'].includes(known) ? known : name.trim();
}

function formatOf(header: readonly string[], fillInRows: readonly string[][]): CsvFormat | null {
  const names = header.map(lower);
  // No older file ever had a `kind` column, so with one, a column that happens to be called "question" is just a column.
  if (names.includes('kind')) return 'set';
  if (names.includes('question') && names.includes('correct') && names.filter((name) => OPTION.test(name)).length >= LIMITS.mcq.choices.min) return 'quiz';
  if (names.includes('text') && names.includes('group')) return 'pairs';
  if (isCardsHeader(names)) return 'flashcards';
  const first = fillInRows.find(filled)?.[0]?.trim();
  if (first === FILL_IN_HEADER || fillInRows.some((row) => hasBlank(row[0] ?? ''))) return 'fill-in';
  return null;
}

/** Which kind of file this is, judged by its header row. Null when it is none of them. */
export function detectFormat(text: string): CsvFormat | null {
  return formatOf(readCsv(text, { delimiter: delimiterOf(text) }).find(filled) ?? [], readCsv(text, { delimiter: fillInDelimiterOf(text) }));
}

/** Judged by the first line that is not empty. */
const delimiterOf = (text: string) => detectDelimiter(text.replace(/^[\uFEFF\r\n]+/, ''));

/**
 * The fill-in header holds a ";" itself, so it says which delimiter the file has: a spreadsheet puts quotes around it in a
 * file with semicolons. Some apps put quotes around every cell, though, so when a quoted header stands alone the rows
 * decide. Without the header the lines are read with commas, because they can hold a ";" too.
 */
function fillInDelimiterOf(text: string): CsvDelimiter {
  const start = text.replace(/^[\uFEFF\r\n]+/, '');
  const line = start.split(/[\r\n]/, 1)[0]!;
  const others: CsvDelimiter[] = line.includes('\t') ? [';', '\t'] : [';'];
  const found = others.find((delimiter) => readCsv(line, { delimiter })[0]?.[0]?.trim() === FILL_IN_HEADER) ?? ',';
  const alone = readCsv(line, { delimiter: ',' })[0]?.[0]?.trim() === FILL_IN_HEADER;
  return found === ';' && alone && rowsUseCommas(start.slice(line.length)) ? ',' : found;
}

/**
 * Whether these rows can only be from a file with commas: one has a ";" outside quotes, which a file with semicolons would
 * have put in quotes, or a comma right after a closing quote.
 */
function rowsUseCommas(rows: string): boolean {
  let quoted = false;
  let cellStart = true;
  for (let at = 0; at < rows.length; at += 1) {
    const char = rows[at]!;
    if (quoted) {
      if (char !== '"') continue;
      if (rows[at + 1] === '"') at += 1;
      else {
        quoted = false;
        if (rows[at + 1] === ',') return true;
      }
    } else if (char === '"' && cellStart) {
      quoted = true;
      cellStart = false;
    } else if (char === ';') return true;
    else cellStart = char === ',' || char === '\r' || char === '\n';
  }
  return false;
}

/**
 * Whether these are the column names of a flashcards file, in any order and with any others. Two cells that say "back" and
 * then "front" are a card: the older tool never wrote them in that order.
 */
const isCardsHeader = (names: readonly string[]): boolean =>
  names.includes('front') && names.includes('back') && !(names[0] === 'back' && names.filter(Boolean).length === 2);

/** An item before it has an id. `id` is what the file says, which may be nothing. */
interface Draft {
  row: number;
  id: string;
  item: Record<string, unknown> & { kind: string };
}

interface Reading {
  options: ReadSetCsvOptions;
  notes: CsvNote[];
  skipped: SkippedRow[];
  drafts: Draft[];
}

type Row = { row: number; cells: Cells; raw: string[] };

/** The filled cells of each row by column name. A column with no name, or a name used twice, gets one of its own. */
function named(rows: readonly string[][], headerAt: number, nameOf: (name: string) => string, decode: (cell: string) => string): Row[] {
  const taken = new Set<string>();
  // Where each repeated name goes on counting, so a header of one name thousands of times is still read quickly.
  const counts = new Map<string, number>();
  const nameFor = (raw: string, index: number): string => {
    const base = nameOf(raw) || `column ${index + 1}`;
    let name = base;
    let n = counts.get(base) ?? 2;
    for (; taken.has(name); n += 1) name = `${base} (${n})`;
    counts.set(base, n);
    taken.add(name);
    return name;
  };
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
  const names = Array.from({ length: width }, (_, index) => nameFor(decode(rows[headerAt]?.[index] ?? ''), index));
  return rows.flatMap((raw, index) => {
    if (index <= headerAt || !filled(raw)) return [];
    const cells = raw.map((cell, column): [string, string] => [names[column]!, decode(cell)]);
    return [{ row: index + 1, raw, cells: new Map(cells.filter(([, value]) => value !== '')) }];
  });
}

/** `ext` for the cells an item has no field for. */
function extFor(cells: Cells, used: readonly string[], sources: readonly string[] = []): { ext?: Ext } {
  const left = [...cells].filter(([name]) => !used.includes(name));
  if (left.length === 0 && sources.length === 0) return {};
  return { ext: { ...(left.length > 0 ? { csv: Object.fromEntries(left) } : {}), ...(sources.length > 0 ? { csvSources: [...sources] } : {}) } };
}

function readAnswer(reading: Reading, row: number, cell: string): number[] {
  const { numbers, unread } = choiceNumbers(cell);
  if (unread.length > 0) reading.notes.push({ row, message: `"${unread.join(' ')}" in the answer is not a choice number or letter, so it was left out.` });
  return numbers;
}

function plainFields(reading: Reading, kind: PlainKind, { row, cells }: Row): Record<string, unknown> {
  const cell = (name: string): string => cells.get(name) ?? '';
  if (kind === 'term') return { front: cell('front'), back: cell('back'), ...(cells.has('blank') ? { blank: cell('blank') } : {}) };
  if (kind === 'cloze') return { text: cell('text'), distractors: splitList(cell('distractors')) };
  const answer = readAnswer(reading, row, cell('answer')).map((number) => CHOICE_IDS[number - 1] ?? String(number));
  const type = lower(cell('answer_type'));
  return {
    stem: cell('stem'),
    answerType: type === '' ? (answer.length > 1 ? 'multiple' : 'single') : type === 'sata' ? 'multiple' : type,
    choices: NUMBERS.filter((n) => cells.has(`choice_${n}`)).map((n) => ({ id: CHOICE_IDS[n - 1]!, text: cell(`choice_${n}`) })),
    answer,
    rationale: cell('rationale'),
    choiceRationales: Object.fromEntries(NUMBERS.filter((n) => cells.has(`rationale_${n}`)).map((n) => [CHOICE_IDS[n - 1]!, cell(`rationale_${n}`)])),
  };
}

function plainDraft(reading: Reading, kind: PlainKind, line: Row): Draft {
  const { row, cells } = line;
  const module = (cells.get('module') ?? '').trim();
  const objectives = splitList(cells.get('objective') ?? '');
  // A CSV has source ids but not the sources, and an id that points to nothing makes a set invalid. They wait in `ext`.
  const sources = splitList(cells.get('sources') ?? '');
  if (sources.length > 0) reading.notes.push({ row, message: `A CSV has no source details, so the source ids "${sources.join(', ')}" are kept as extra details.` });
  return {
    row,
    id: (cells.get('id') ?? '').trim(),
    item: {
      kind,
      status: lower(cells.get('status') ?? '') || 'draft',
      tags: splitList(cells.get('tags') ?? ''),
      ...(module || objectives.length > 0 ? { scope: { ...(module ? { module } : {}), ...(objectives.length > 0 ? { objectives } : {}) } } : {}),
      ...(cells.has('hint') ? { hint: cells.get('hint') } : {}),
      ...plainFields(reading, kind, line),
      ...extFor(cells, [...COMMON_COLUMNS, ...KIND_COLUMNS[kind]], sources),
    },
  };
}

/** Rows of `text, group`: one organizer sort when they fit one, otherwise a card for each row. */
function readPairs(reading: Reading, lines: readonly Row[]): void {
  const pairs = lines.filter((line) => {
    const complete = Boolean(line.cells.get('text')?.trim() && line.cells.get('group')?.trim());
    if (!complete) reading.skipped.push({ row: line.row, reason: 'This row needs both a text and a group.', cells: line.raw });
    return complete;
  });
  if (pairs.length === 0) return;
  const names = [...new Set(pairs.map(({ cells }) => cells.get('group')!.trim()))];
  const { groups, entries } = LIMITS.sort;
  const fits = names.length >= groups.min && names.length <= groups.max && pairs.length >= entries.min && pairs.length <= entries.max;
  const { row } = pairs[0]!;
  const noteUnused = ({ row: at, cells }: Row, what: string, unused: string[]) => {
    if (unused.length > 0) reading.notes.push({ row: at, message: `${what} has no place for these cells, so they were left out: ${unused.map((name) => `${name} "${cells.get(name)}"`).join(', ')}.` });
  };
  if (!fits || reading.options.pairsAs === 'term') {
    if (!fits && reading.options.pairsAs !== 'term') {
      reading.notes.push({ row, message: `These ${pairs.length} rows became cards, because an organizer sort needs ${groups.min} to ${groups.max} groups and ${entries.min} to ${entries.max} entries.` });
    }
    for (const line of pairs) {
      noteUnused(line, 'A card made from a text and a group', ['front', 'back'].filter((name) => line.cells.has(name)));
      const cells = new Map(line.cells).set('front', line.cells.get('text')!).set('back', line.cells.get('group')!);
      cells.delete('text');
      cells.delete('group');
      reading.drafts.push(plainDraft(reading, 'term', { ...line, cells }));
    }
    return;
  }
  for (const line of pairs) noteUnused(line, 'An organizer sort', [...line.cells.keys()].filter((name) => !['kind', 'id', 'text', 'group'].includes(name)));
  // One id for all the rows is the sort's own. Different ids belong to the entries.
  const ids = pairs.map(({ cells }) => (cells.get('id') ?? '').trim());
  const given = new Set(ids.filter(Boolean));
  const shared = given.size === 1 ? ids.find(Boolean)! : '';
  const used = new Set<string>();
  const entryId = (index: number): string => {
    const own = shared ? '' : ids[index]!;
    let id = own;
    if (!own || used.has(own)) {
      id = `entry-${index + 1}`;
      for (let n = 2; used.has(id) || given.has(id); n += 1) id = `entry-${index + 1}-${n}`;
      if (own) reading.notes.push({ row: pairs[index]!.row, message: `The id "${own}" is used by an earlier row, so this entry got the id "${id}".` });
    }
    used.add(id);
    return id;
  };
  const item: Pick<SortItem, 'kind' | 'groups' | 'entries'> & Record<string, unknown> = {
    kind: 'sort', status: 'draft', tags: [],
    groups: names.map((name, index) => ({ id: `group-${index + 1}`, name })),
    entries: pairs.map(({ cells }, index) => ({ id: entryId(index), text: cells.get('text')!, group: `group-${names.indexOf(cells.get('group')!.trim()) + 1}` })),
  };
  reading.drafts.push({ row, id: shared, item });
}

function blankSet({ id, now, title }: ReadSetCsvOptions): StudySet {
  return {
    format: FORMAT, version: VERSION, id, title: title?.trim() ? title : 'New set', description: '', language: 'en', created: now, updated: now,
    author: { name: '', origin: 'user' }, sample: false, scope: { course: '', module: '', objectives: [] }, tags: [], sources: [],
    assets: [], items: [],
  };
}

const errorsIn = (set: StudySet) => validate(set).filter((problem) => problem.level === 'error');

function readSetRow(reading: Reading, set: StudySet, { row, cells }: Row, seen: Set<string>, extra: Map<string, string>): StudySet {
  const key = (cells.get('front') ?? '').trim();
  const value = cells.get('back') ?? '';
  const note = (message: string) => { reading.notes.push({ row, message }); return set; };
  const unused = [...cells].filter(([name]) => !['kind', 'front', 'back'].includes(name));
  if (unused.length > 0) note(`A set row only uses "front" and "back", so these cells were left out: ${unused.map(([name, text]) => `${name} "${text}"`).join(', ')}.`);
  if (key === '') return note(`This set row has no name in "front", so "${value}" was left out.`);
  const known = SET_KEYS.find((entry) => entry.key === key.toLowerCase());
  const name = known?.key ?? key;
  if (seen.has(name)) return note(`The set already has "${name}", so "${value}" was left out.`);
  seen.add(name);
  if (!known) {
    if (value !== '') extra.set(key, value);
    return set;
  }
  if (value === '' && known.get(set) === '') return set;
  const next = known.put(set, value);
  const problem = next ? errorsIn(next)[0]?.message : 'It must be true or false.';
  return next && problem === undefined ? next : note(`The set's ${name} "${value}" was not used. ${problem}`);
}

function readSetRows(reading: Reading, start: StudySet, lines: readonly Row[]): StudySet {
  let set = start;
  const seen = new Set<string>();
  const extra = new Map<string, string>();
  const sorts = new Map<string, Row[]>();
  for (const line of lines) {
    const kind = lower(line.cells.get('kind') ?? '');
    if (kind === 'set') set = readSetRow(reading, set, line, seen, extra);
    else if (kind === 'term' || kind === 'mcq' || kind === 'cloze') reading.drafts.push(plainDraft(reading, kind, line));
    else if (kind === 'sort') {
      const id = (line.cells.get('id') ?? '').trim();
      const lines = sorts.get(id);
      if (lines) lines.push(line);
      else sorts.set(id, [line]);
    } else {
      const reason = kind === '' ? 'This row has no kind (term, mcq or cloze).' : `"${kind}" cannot be read from a CSV. Use term, mcq or cloze.`;
      reading.skipped.push({ row: line.row, reason, cells: line.raw });
    }
  }
  for (const rows of sorts.values()) readPairs(reading, rows);
  reading.drafts.sort((a, b) => a.row - b.row);
  return extra.size > 0 ? { ...set, ext: { csv: Object.fromEntries(extra) } } : set;
}

const oneLine = (value: string): string => value.split(/[\r\n]+/).map((line) => line.trim()).filter(Boolean).join(' ');

/** True when the text has a closed `[[blank]]`. Each character is looked at once, however many brackets never close. */
function hasBlank(text: string): boolean {
  for (let open = text.indexOf('[['); open >= 0;) {
    const close = text.indexOf(']', open + 2);
    if (close < 0) return false;
    if (text[close + 1] === ']') return true;
    open = text.indexOf('[[', close + 1);
  }
  return false;
}

/** A line far over the limit can never be an item, and looking for blanks in it could take minutes. */
const LONGEST_LINE = LIMITS.cloze.text.max * 2;
/** The shortest blank is five characters, so a line within the limit has no more than this many. */
const MOST_BLANKS = LIMITS.cloze.text.max / '[[x]]'.length;

/** Why a line is not worth looking at any further, or undefined when it is. */
function lineProblem(text: string): string | undefined {
  if (text.length > LONGEST_LINE) return `"text" must be ${LIMITS.cloze.text.max} characters or fewer.`;
  return text.split('[[').length - 1 > MOST_BLANKS ? `"text" has more than ${MOST_BLANKS} opening brackets.` : undefined;
}

/** The older files, read by the same rules as the tools that wrote them. */
function readLegacyRow(reading: Reading, format: 'flashcards' | 'quiz' | 'fill-in', line: Row): void {
  const { row, cells } = line;
  const cell = (name: string): string => cells.get(name) ?? '';
  const add = (item: Draft['item'], used: string[]) =>
    reading.drafts.push({ row, id: '', item: { status: 'draft', tags: [], ...item, ...extFor(cells, used) } });
  if (format === 'flashcards') return void add({ kind: 'term', front: oneLine(cell('front')), back: oneLine(cell('back')) }, ['front', 'back']);
  if (format === 'fill-in') {
    const text = cell('text');
    return void add({ kind: 'cloze', text: lineProblem(text) ? text : serializeLine(parseLine(text, '')), distractors: [] }, ['text']);
  }

  const options = [...cells].flatMap(([name, text]) => {
    const number = /^option (\d+)$/.exec(name)?.[1];
    return number ? [{ number: Number(number), text }] : [];
  }).sort((a, b) => a.number - b.number);
  const skip = (reason: string) => void reading.skipped.push({ row, reason, cells: line.raw });
  if (options.length > CHOICE_IDS.length) return skip(`This question has more than ${CHOICE_IDS.length} choices.`);
  const wanted = readAnswer(reading, row, cell('correct'));
  if (wanted.length === 0) return skip('This question has no correct answer.');
  const places = wanted.map((number) => options.findIndex((option) => option.number === number));
  if (places.includes(-1)) return skip('A correct answer points to a blank choice.');
  const idAt = (index: number): ChoiceId => CHOICE_IDS[index]!;
  add({
    kind: 'mcq', stem: cell('question'), answerType: wanted.length > 1 ? 'multiple' : 'single',
    choices: options.map(({ text }, index) => ({ id: idAt(index), text })), answer: places.map(idAt),
    rationale: cell('explanation'), choiceRationales: {},
  }, ['question', 'correct', 'explanation', ...options.map(({ number }) => `option ${number}`)]);
}

/** The most problems named for one row. The rest are counted. */
const MAX_REASONS = 5;

/** Why the validator refuses each item, by its place in the set. */
function reasonsAgainst(set: StudySet): Map<number, string> {
  const found = new Map<number, { messages: string[]; more: number }>();
  for (const { path, message } of errorsIn(set)) {
    const index = Number(/^items\[(\d+)\]/.exec(path)?.[1] ?? -1);
    const reason = found.get(index) ?? { messages: [], more: 0 };
    if (reason.messages.length < MAX_REASONS) reason.messages.push(message);
    else reason.more += 1;
    found.set(index, reason);
  }
  return new Map([...found].map(([index, { messages, more }]) =>
    [index, [...messages, ...(more > 0 ? [`And ${more} more ${more === 1 ? 'problem' : 'problems'}.`] : [])].join(' ')]));
}

/** Gives every draft its id, then moves the ones the validator refuses to `skipped`. */
function finish(reading: Reading, set: StudySet, raw: readonly string[][]): { set: StudySet; rows: number[] } {
  const { notes, skipped } = reading;
  const usable = (id: string): boolean => ITEM_ID_PATTERN.test(id) && id.length <= LIMITS.item.id.max;
  const reserved = new Set(reading.drafts.map((draft) => draft.id));
  const used = new Set<string>();
  const skip = (row: number, reason: string) => { skipped.push({ row, reason, cells: raw[row - 1]! }); };
  const drafts = reading.drafts.filter(({ row, item }) => {
    const problem = typeof item.text === 'string' ? lineProblem(item.text) : undefined;
    if (problem) skip(row, problem);
    return !problem;
  }).map((draft) => {
    let { id } = draft;
    if (!usable(id) || used.has(id)) {
      const base = `row-${draft.row}`;
      id = base;
      for (let n = 2; used.has(id) || reserved.has(id); n += 1) id = `${base}-${n}`;
      if (draft.id !== '') notes.push({ row: draft.row, message: `The id "${draft.id}" is ${used.has(draft.id) ? 'used by an earlier row' : 'not a valid id'}, so this item got the id "${id}".` });
    }
    used.add(id);
    const item = { ...draft.item, id, status: draft.item.status as ItemStatus, sourceIds: [], created: set.created, updated: set.updated };
    return { row: draft.row, item: item as unknown as StudyItem };
  });
  // One set's worth at a time, so a full set does not wait for the rows after it to be checked.
  const kept: typeof drafts = [];
  for (let at = 0; at < drafts.length; at += MAX_ITEMS) {
    const some = drafts.slice(at, at + MAX_ITEMS);
    const reasons = kept.length < MAX_ITEMS ? reasonsAgainst({ ...set, items: some.map(({ item }) => item) }) : new Map<number, string>();
    some.forEach((draft, index) => {
      const reason = reasons.get(index) ?? (kept.length < MAX_ITEMS ? undefined : `A set can hold at most ${MAX_ITEMS} items.`);
      if (reason) skip(draft.row, reason);
      else kept.push(draft);
    });
  }
  skipped.sort((a, b) => a.row - b.row);
  notes.sort((a, b) => a.row - b.row);
  return { set: { ...set, items: kept.map(({ item }) => item) }, rows: kept.map(({ row }) => row) };
}

/** Reads the study-set CSV, or one of the older files, into a valid set. It never throws. */
export function readSetCsv(text: string, options: ReadSetCsvOptions): CsvRead {
  // A character is at most three bytes in UTF-8, so most files need no exact count.
  if (text.length * 3 > MAX_CSV_BYTES && new TextEncoder().encode(text).length > MAX_CSV_BYTES) return { ok: false, error: 'This file is larger than 2 MB.' };
  const format = options.as ?? detectFormat(text);
  const raw = readCsv(text, { delimiter: format === 'fill-in' ? fillInDelimiterOf(text) : delimiterOf(text) });
  const first = raw.findIndex(filled);
  if (first < 0) return { ok: false, error: 'This file is empty.' };
  if (!format) return { ok: false, error: 'The first row must name the columns, with a "kind" column for a study set.' };

  const reading: Reading = { options, notes: [], skipped: [], drafts: [] };
  let set = blankSet(options);
  if (format === 'set' || format === 'pairs') {
    const lines = named(raw, first, columnName, restore);
    if (format === 'set') set = readSetRows(reading, set, lines);
    else readPairs(reading, lines);
  } else {
    const start = raw[first]!.map((cell) => cell.trim());
    const names = start.map(lower);
    // Without its header row, a flashcards or fill-in file starts with its first card or line.
    const headed = format === 'quiz' || (format === 'fill-in' ? start[0] === FILL_IN_HEADER : isCardsHeader(names));
    const ours: string[] = { flashcards: ['front', 'back'], 'fill-in': ['text'], quiz: [] }[format];
    // The fill-in header is a sentence, so its column gets a name here. Other columns keep the names they have.
    const header = !headed ? ours : format === 'fill-in' ? [...ours, ...raw[first]!.slice(1)] : raw[first]!;
    const nameOf = format === 'quiz' ? quizColumnName : (name: string) => (ours.includes(lower(name)) ? lower(name) : name.trim());
    const decode = legacyDecoder(format, headed ? start : []);
    const above = headed ? first + 1 : 0;
    const lines = named([header, ...raw.slice(above)], 0, nameOf, (cell) => decode(cell.trim()));
    for (const line of lines) readLegacyRow(reading, format, { ...line, row: line.row - 1 + above });
  }
  return { ok: true, format, ...finish(reading, set, raw), skipped: reading.skipped, notes: reading.notes };
}

// ---- what an export leaves out ----

export interface NotExported {
  /** Items the file does not hold (`kind`), and items it holds but that cannot be read back because they break a rule. */
  items: Array<{ id: string; kind: string; why: 'kind' | 'unreadable' }>;
  /** Fields of the items in the file that are missing or different when it is read. */
  fields: Array<{ id: string; field: string }>;
  /** Fields of the set itself that are missing or different when it is read. */
  setFields: string[];
  /** The same in plain words with counts, for the screen. Empty when nothing is left out. */
  lines: string[];
}

export interface CsvExport {
  csv: string;
  notExported: NotExported;
}

function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((entry, index) => same(entry, b[index]));
  if (record(a) && record(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((key) => same(a[key], b[key]));
  }
  return Object.is(a, b);
}

/** The fields of `before` that `after` does not have in the same form. In `ext` only what was there before counts. */
function lostFields(before: object, after: object): string[] {
  const read = after as Record<string, unknown>;
  return Object.entries(before).filter(([field, value]) => {
    if (value === undefined || field === 'items') return false;
    if (field !== 'ext' || !record(value)) return !same(value, read[field]);
    const ext = record(read.ext) ? read.ext : {};
    return Object.keys(value).some((key) => !same(value[key], ext[key]));
  }).map(([field]) => field);
}

const KIND_WORDS: Record<string, [string, string]> = {
  term: ['card', 'cards'], mcq: ['question', 'questions'], cloze: ['fill-in line', 'fill-in lines'],
  sort: ['organizer sort', 'organizer sorts'], occlusion: ['label it picture', 'label it pictures'], diagram: ['diagram', 'diagrams'],
  math: ['math problem', 'math problems'], case: ['case study', 'case studies'], note: ['note', 'notes'],
};
const FIELD_WORDS: Record<string, [string, string]> = {
  id: ['item id', 'item ids'], status: ['status', 'statuses'], tags: ['tag list', 'tag lists'], hint: ['hint', 'hints'],
  scope: ['module or objective setting', 'module or objective settings'], sourceIds: ['source link', 'source links'],
  created: ['creation date', 'creation dates'], updated: ['change date', 'change dates'],
  derivedFrom: ['conversion link', 'conversion links'], ext: ['set of extra details', 'sets of extra details'],
  image: ['picture link', 'picture links'], front: ['card front', 'card fronts'], back: ['card back', 'card backs'],
  blank: ['blank word', 'blank words'], stem: ['question text', 'question texts'],
  answerType: ['select-all setting', 'select-all settings'], choices: ['choice list', 'choice lists'], answer: ['answer', 'answers'],
  // Not a plain `rationale:` field: the check of the built files (built-answer-keys.test.ts) would take it for an answer.
  ...Object.fromEntries([['rationale', ['explanation', 'explanations']]]),
  choiceRationales: ['set of choice explanations', 'sets of choice explanations'],
  text: ['fill-in line', 'fill-in lines'], distractors: ['list of wrong answers', 'lists of wrong answers'],
};
const SET_FIELD_WORDS: Record<string, string> = {
  id: 'id', created: 'creation date', updated: 'change date', scope: 'course, module and objectives', sample: 'sample label', ext: 'extra details',
};

const count = (n: number, words: [string, string]): string => `${n} ${words[n === 1 ? 0 : 1]}`;
const listed = (parts: string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

function tally(values: string[], words: Record<string, [string, string]>, other: (value: string) => [string, string]): string[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([value, n]) => count(n, Object.hasOwn(words, value) ? words[value]! : other(value)));
}

/** The student's fill-in lines that are not items: `ext.fillIn.otherLines`, where the fill-in tool's adapter keeps them. */
function otherLines(set: StudySet): string[] {
  const { fillIn } = set.ext ?? {};
  const lines: unknown[] = record(fillIn) && Array.isArray(fillIn.otherLines) ? fillIn.otherLines : [];
  const odd = lines.filter((line) => record(line) && Array.isArray(line.segs) && line.segs.some((seg) => record(seg) && seg.kind === 'blank')).length;
  return [
    ...(lines.length > odd ? [count(lines.length - odd, ['line without a blank', 'lines without a blank'])] : []),
    ...(odd > 0 ? [count(odd, ['line with a blank a CSV cannot hold', 'lines with a blank a CSV cannot hold'])] : []),
  ];
}

/** True when the set's `ext` holds something the file leaves out besides those lines. */
function losesMore(set: StudySet, back: StudySet): boolean {
  const { fillIn, ...rest } = set.ext ?? {};
  if (lostFields({ ext: rest }, back).length > 0) return true;
  return record(fillIn) && Object.keys(fillIn).some((key) => key !== 'otherLines');
}

function inWords(set: StudySet, back: StudySet, { items, fields, setFields }: Omit<NotExported, 'lines'>): string[] {
  const kinds = (why: 'kind' | 'unreadable') => tally(items.filter((item) => item.why === why).map((item) => item.kind), KIND_WORDS, (kind) => [`"${kind}" item`, `"${kind}" items`]);
  const verb = (why: 'kind' | 'unreadable', one: string, many: string) => (items.filter((item) => item.why === why).length === 1 ? one : many);
  const lines = setFields.includes('ext') ? otherLines(set) : [];
  const unnamed = setFields.filter((field) => field !== 'assets' && field !== 'sources' && (field !== 'ext' || lines.length === 0 || losesMore(set, back)));
  const parts = [
    ...lines,
    ...(setFields.includes('assets') ? [count(set.assets.length, ['picture', 'pictures'])] : []),
    ...(setFields.includes('sources') ? [count(set.sources.length, ['source', 'sources'])] : []),
    ...tally(fields.map(({ field }) => field), FIELD_WORDS, (field) => [`"${field}" field`, `"${field}" fields`]),
    ...unnamed.map((field) => `the set's ${Object.hasOwn(SET_FIELD_WORDS, field) ? SET_FIELD_WORDS[field] : field}`),
  ];
  const left = kinds('kind');
  const unreadable = kinds('unreadable');
  return [
    ...(left.length > 0 ? [`${listed(left)} ${verb('kind', 'needs', 'need')} the JSON file.`] : []),
    ...(unreadable.length > 0 ? [`${listed(unreadable)} cannot be read back from this file, because ${verb('unreadable', 'it is', 'they are')} unfinished or over a limit.`] : []),
    ...(parts.length > 0 ? [`Not exported: ${parts.join(', ')}.`] : []),
  ];
}

/**
 * The set as CSV, and everything that file leaves out. The list comes from reading the file back with `readSetCsv`, so it
 * is what really happens and not a second set of rules.
 */
export function exportCsv(set: StudySet, shape: CsvShape = 'set'): CsvExport {
  const { csv, rows, columnsLeftOut } = shape === 'set' ? writeSet(set) : writeLegacy(set, shape);
  const read = readSetCsv(csv, { id: 'set-from-csv', now: '1970-01-01T00:00:00Z' });
  const byRow = new Map(read.ok ? read.rows.map((row, index) => [row, read.set.items[index]!]) : []);
  const items: NotExported['items'] = [];
  const fields: NotExported['fields'] = [];
  set.items.forEach((item, index) => {
    const row = rows.get(index);
    const back = row === undefined ? undefined : byRow.get(row);
    if (back) fields.push(...lostFields(item, back).map((field) => ({ id: item.id, field })));
    else items.push({ id: item.id, kind: item.kind, why: row === undefined ? 'kind' : 'unreadable' });
  });
  const found = { items, fields, setFields: lostFields(set, read.ok ? read.set : {}) };
  const lines = read.ok ? [
    ...(columnsLeftOut > 0 ? [`${count(columnsLeftOut, ['extra column was', 'extra columns were'])} left out, because they would make the file too large.`] : []),
    ...inWords(set, read.set, found),
  ] : [`This CSV cannot be opened again. ${read.error} Use the JSON file.`];
  return { csv, notExported: { ...found, lines } };
}
