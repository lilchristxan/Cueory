/**
 * Reads any file or pasted text the study tools know (docs/proposals/one-study-app.md, plan P9) and says what one tool can
 * do with it, in the terms of section 3.5: what carries over, what was filled in, what cannot move and what is too long.
 * Every item and every row of the source ends up in exactly one of those lists or in `unread`. Pure functions.
 */
import { CSV_HEADER as FILL_IN_HEADER } from '../islands/fillin/csv';
import { parseLine, serializeLine } from '../islands/fillin/model';
import { importMarkdown, importNotebookJson } from '../islands/notebook/io-import';
import { csvToQuestions, pasteToQuestions } from '../islands/practicequiz/csv';
import { linesToSet, setToLines } from './adapters/fill-in';
import { deckToSet } from './adapters/flashcards';
import { backupToSet } from './adapters/notebook';
import { setToDiagrams } from './adapters/diagram';
import { setToBoards } from './adapters/labelit';
import { quizToSet } from './adapters/practice-quiz';
import { convertSet, type Entry } from './convert';
import { detectFormat, isGuardedHeader, MAX_CSV_BYTES, readSetCsv, type CsvFormat } from './csv';
import { readCsv, writeCsv } from './csv-core';
import { FILE_EXTENSION, MAX_FILE_BYTES, parse } from './json';
import { unguardCell } from './older/cells';
import { leftOutLines, previewOf, toolFor, type Mode, type NewSet, type Preview } from './tools';
import { FORMAT, type McqItem, type StudyItem, type StudySet, type TermItem } from './types';
import { validate, type Problem } from './validate';

export interface Row {
  text: string;
  reason: string;
}

export interface Source {
  text: string;
  /** The file's name, or null for pasted text. */
  name: string | null;
}

export type Read =
  | {
    ok: true;
    set: StudySet;
    /** True when the tool's own reader made the set. A card with one side is then fine, as it is in the tool. */
    native: boolean;
    unread: Row[];
    notes: string[];
  }
  | { ok: false; errors: string[] };

export interface ReadOptions extends NewSet {
  /** The notebook a page without a course goes to. */
  courseId?: string;
}

const fail = (...errors: string[]): Read => ({ ok: false, errors });

// ---- messages ----

const FIELDS: Record<string, string> = {
  '"stem"': 'The question', '"front"': 'The front', '"back"': 'The back', '"rationale"': 'The explanation', '"choices"': 'The list of choices',
  '"title"': 'The title', '"doc"': 'The page',
};

/** A validator message in words: the field names of the file format become the words on the screen. */
export const inWords = (message: string): string =>
  message.replace(/^"(?:stem|front|back|rationale|choices|title|doc)"/, (field) => FIELDS[field] ?? field).replace(/^"text"/, 'The text');

function problemLine({ path, message }: Problem | { path: string; message: string }): string {
  const item = /^items\[(\d+)\]/.exec(path)?.[1];
  return item === undefined ? inWords(message) : `Item ${Number(item) + 1}: ${inWords(message)}`;
}

/** Why a file of this size is not read, or undefined. Asked before the file is opened. */
export function sizeProblem(name: string, bytes: number): string | undefined {
  const json = /\.json$/i.test(name);
  return bytes > (json ? MAX_FILE_BYTES : MAX_CSV_BYTES) ? `This file is larger than ${json ? 8 : 2} MB.` : undefined;
}

/** A name without an ending is read: what is inside decides. */
export function typeProblem(name: string, mode: Mode): string | undefined {
  if (!name.includes('.')) return undefined;
  const types = toolFor(mode).fileTypes.map((type) => (type === FILE_EXTENSION ? '.json' : type));
  if (types.some((type) => name.toLowerCase().endsWith(type))) return undefined;
  const shown = [...toolFor(mode).fileTypes];
  if (shown.length === 1) return 'Use a study set file.';
  return `Use a ${shown.slice(0, -1).join(', ')} or ${shown.at(-1)} file.`;
}

// ---- reading ----

const oneLine = (value: string): string => value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
const filled = (row: readonly string[]): boolean => row.some((cell) => cell.trim() !== '');
const quoted = (cells: readonly string[]): string => cells.filter((cell) => cell.trim() !== '').map((cell) => cell.trim()).join(', ');

/** `[[ ]]` in one row of a table does not make the table a fill-in file. */
function formatOf(text: string, mode: Mode): CsvFormat | null {
  const format = detectFormat(text);
  if (format !== 'fill-in' || mode === 'fill-in') return format;
  const rows = readCsv(text, { delimiter: ',' }).filter(filled);
  const fillIn = rows[0]?.[0]?.trim() === FILL_IN_HEADER || rows.every((row) => row.length === 1 && /\[\[[^\]]*\]\]/.test(row[0]!));
  return fillIn ? format : null;
}

function extraCells(rows: ReadonlyArray<{ row: number; cells: string[] }>, used: number): string[] {
  return rows.flatMap(({ row, cells }) => {
    const extra = quoted(cells.slice(used));
    return extra ? [`Row ${row}: only the first ${used === 1 ? 'column is' : `${used} columns are`} used, so this was left out: ${extra}`] : [];
  });
}

/** Cards from `front,back` rows, with or without that header. A card may have only one side, as in the tool. */
function readCards(text: string, header: boolean, info: NewSet): Read {
  // Without the header only a tab or a comma counts, so a ";" in a card stays in the card.
  const first = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/, 1)[0] ?? '';
  const delimiter = header ? undefined : first.includes('\t') && !first.includes(',') ? '\t' : ',';
  const rows = readCsv(text, delimiter ? { delimiter } : {}).map((cells, index) => ({ row: index + 1, cells })).filter(({ cells }) => filled(cells));
  const decode = header && isGuardedHeader('flashcards', rows.shift()?.cells ?? []) ? unguardCell : (cell: string) => cell;
  const cards = rows.map(({ row, cells }) => ({ id: `card-${row}`, front: decode(oneLine(cells[0] ?? '')), back: decode(oneLine(cells[1] ?? '')) }));
  const deck = { title: '', nextId: 1, cards };
  const unread = rows.filter(({ cells }) => !filled(cells.slice(0, 2))).map(({ cells }) => ({ text: quoted(cells), reason: 'The first two columns are empty.' }));
  return { ok: true, native: true, set: deckToSet(deck, info), unread, notes: extraCells(rows.filter(({ cells }) => filled(cells.slice(0, 2))), 2) };
}

const PAIR_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ['term', 'definition'], ['terms', 'definitions'],
  ['front', 'back'], ['fronts', 'backs'],
  ['question', 'answer'], ['questions', 'answers'],
  ['word', 'definition'], ['words', 'definitions'], ['word', 'meaning'], ['word', 'translation'],
  ['prompt', 'answer'], ['prompt', 'response'],
  ['cue', 'answer'], ['cue', 'response'],
  ['concept', 'definition'], ['item', 'description'], ['name', 'description'], ['name', 'definition'],
  ['key', 'value'], ['vocab', 'definition'], ['vocabulary', 'definition'],
];

const isPairHeader = (cells: readonly string[]): boolean => {
  const first = (cells[0] ?? '').trim().toLowerCase();
  const second = (cells[1] ?? '').trim().toLowerCase();
  return PAIR_HEADERS.some(([a, b]) => first === a && second === b);
};

const headerNote = (row: number, cells: readonly string[]): string =>
  `Row ${row}: header row (${quoted(cells)}) was left out.`;

/** Lines from the first column, with or without the header. Pasted text without the header is taken line by line. */
function readLines(text: string, plain: boolean, info: NewSet): Read {
  const source = text.replace(/^\uFEFF/, '');
  const first = source.split(/\r\n|\r|\n/, 1)[0] ?? '';
  const delimiter = !plain && first.includes('\t') && !first.includes(',') ? '\t' : ',';
  const rows = (plain ? source.split(/\r\n|\r|\n/).map((line) => [line]) : readCsv(source, { delimiter }))
    .map((cells, index) => ({ row: index + 1, cells })).filter(({ cells }) => filled(cells));
  const header = rows[0]?.cells[0]?.trim() === FILL_IN_HEADER ? rows.shift() : undefined;
  const hasBlank = rows.some(({ cells }) => cells.some((cell) => /\[\[[^\]]*\]\]/.test(cell)));
  const hasPairs = rows.some(({ cells }) => Boolean(cells[0]?.trim() && cells[1]?.trim()));
  if (!plain && header === undefined && !hasBlank && hasPairs) {
    const skippedHeader = rows[0] && isPairHeader(rows[0].cells) ? rows.shift() : undefined;
    const notes: string[] = skippedHeader ? [headerNote(skippedHeader.row, skippedHeader.cells)] : [];
    const paired: typeof rows = [];
    const unread: Row[] = [];
    for (const entry of rows) {
      const a = oneLine(entry.cells[0] ?? '');
      const b = oneLine(entry.cells[1] ?? '');
      if (a && b) paired.push(entry);
      else if (!a && !b) unread.push({ text: quoted(entry.cells), reason: 'The first two columns are empty.' });
      else if (!a) unread.push({ text: quoted(entry.cells), reason: 'The first column is empty.' });
      else unread.push({ text: quoted(entry.cells), reason: 'The second column is empty.' });
    }
    const cards = paired.map(({ row, cells }) => ({ id: `line-${row}`, front: oneLine(cells[0] ?? ''), back: oneLine(cells[1] ?? '') }));
    return {
      ok: true, native: false, set: deckToSet({ title: '', nextId: 1, cards }, info),
      unread, notes: [...notes, ...extraCells(paired, 2)],
    };
  }
  const guarded = header !== undefined && isGuardedHeader('fill-in', header.cells);
  const [used, empty] = [rows.filter(({ cells }) => cells[0]!.trim()), rows.filter(({ cells }) => !cells[0]!.trim())];
  const lines = used.map(({ row, cells }) => {
    const cell = cells[0]!.trim();
    return parseLine(guarded ? unguardCell(cell) : cell, `line-${row}`);
  });
  return {
    ok: true, native: true, set: linesToSet({ title: '', lines }, info), notes: extraCells(used, 1),
    unread: empty.map(({ cells }) => ({ text: quoted(cells), reason: 'The first column is empty.' })),
  };
}

function readBlocks(text: string, info: NewSet): Read {
  const { questions, skipped } = pasteToQuestions(text);
  return {
    ok: true, native: true, set: quizToSet({ title: '', questions }, info).set, notes: [],
    unread: skipped.map(({ question, reason }) => ({ text: question, reason })),
  };
}

function readNotebook(source: Source, json: boolean, { courseId, ...info }: ReadOptions): Read {
  try {
    if (!json) {
      const page = importMarkdown(source.text, source.name ?? 'Untitled.md');
      return readPages([{ title: page.title, courseId: courseId ?? '', doc: page.doc }], info);
    }
    return readPages(importNotebookJson(source.text, courseId), info);
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'This file could not be read.');
  }
}

function readPages(pages: ReturnType<typeof importNotebookJson>, info: NewSet): Read {
  return { ok: true, native: true, set: backupToSet({ version: 1, exportedAt: info.now, pages }, { ...info, title: 'Notebook' }), unread: [], notes: [] };
}

function isStudySet(text: string): boolean {
  try {
    return (JSON.parse(text.replace(/^\uFEFF/, '')) as { format?: unknown } | null)?.format === FORMAT;
  } catch {
    return false;
  }
}

/** The readers work the separator out from the first line. In a .tsv file it is a tab even when that line has a comma. */
function tabsToCommas(text: string): string {
  const first = text.replace(/^[\uFEFF\r\n]+/, '').split(/\r\n|\r|\n/, 1)[0] ?? '';
  return first.includes('\t') && first.includes(',') ? writeCsv(readCsv(text, { delimiter: '\t' }), { formulaGuard: false }) : text;
}

/** Reads a file or pasted text for `mode`. It never throws. */
export function readSource(source: Source, mode: Mode, options: ReadOptions): Read {
  const { name } = source;
  const text = name !== null && /\.tsv$/i.test(name) ? tabsToCommas(source.text) : source.text;
  const info: NewSet = { id: options.id, now: options.now };
  if (text.includes('\0')) return fail('This is not a text file.');
  if (!text.replace(/^\uFEFF/, '').trim()) return fail('This file is empty.');
  const garbled = text.includes('\uFFFD') ? ['Some letters could not be read. Save the file as UTF-8, then choose it again.'] : [];
  const read = readText({ name, text }, mode, options, info, name !== null && /\.json$/i.test(name));
  if (!read.ok) return read;
  if (name !== null && read.set.items.length + read.unread.length + looseLines(read.set).length === 0) return fail(`This file has no ${toolFor(mode).words[1]}.`);
  return { ...read, notes: [...garbled, ...read.notes] };
}

function readText(source: Source, mode: Mode, options: ReadOptions, info: NewSet, jsonFile: boolean): Read {
  const { text, name } = source;
  if (jsonFile || (/^\uFEFF?\s*\{/.test(text) && isStudySet(text))) {
    if (mode === 'notebook' && !isStudySet(text)) return readNotebook(source, true, options);
    const parsed = parse(text);
    if (parsed.ok) return { ok: true, native: false, set: parsed.set, unread: [], notes: [] };
    if (parsed.problems.some(({ code }) => code === 'wrong-format' || code === 'not-object')) return fail('This is not a Cueory study set.');
    return fail(...parsed.problems.filter(({ level }) => level === 'error').map(problemLine));
  }

  if (toolFor(mode).jsonOnly) return fail('This is not a Cueory study set.');
  if (mode === 'notebook' && !(name && /\.(csv|tsv)$/i.test(name))) return readNotebook(source, false, options);
  const format = formatOf(text, mode);
  if (mode === 'flashcards' && (format === null || format === 'flashcards')) return readCards(text, format !== null, info);
  if (mode === 'fill-in' && (format === null || format === 'fill-in')) return readLines(text, name === null && format === null, info);
  if (mode === 'quiz' && format === null) {
    if (name === null) return readBlocks(text, info);
    return fail(csvToQuestions(text).error ?? 'The first row must name the columns.');
  }

  const read = readSetCsv(text, { ...info, ...(mode === 'flashcards' ? { pairsAs: 'term' as const } : {}), ...(format ? { as: format } : {}) });
  if (!read.ok) return fail(read.error);
  const firstRow = mode === 'fill-in' && format === 'flashcards'
    ? readCsv(text.replace(/^\uFEFF/, '')).map((cells, index) => ({ row: index + 1, cells })).find(({ cells }) => filled(cells))
    : undefined;
  return {
    ok: true, native: false, set: read.set,
    unread: read.skipped.map(({ reason, cells }) => ({ text: quoted(cells), reason: reason.split(/(?<=\.) (?=")/).map(inWords).join(' ') })),
    notes: [
      ...(firstRow ? [headerNote(firstRow.row, firstRow.cells)] : []),
      ...read.notes.map(({ row, message }) => `Row ${row}: ${message}`),
    ],
  };
}

// ---- the report ----

export interface Filled {
  sourceId: string;
  reason: string;
  items: StudyItem[];
}

export interface Report {
  /** Only items the tool can use, ready to be added. */
  set: StudySet;
  /** Items and rows in the source. */
  total: number;
  carried: Preview[];
  filled: Filled[];
  refused: Row[];
  /** Usable, but past the most the tool holds. */
  full: Row[];
  tooLong: Row[];
  unread: Row[];
  notes: string[];
  /** Details of the used items that this tool has no place for, with counts. */
  left: string[];
}

/** One and many of each detail. Pairs, not an object: the built-site check reads a field called "rationale" as answer data. */
const DETAILS = new Map<string, readonly [string, string]>([
  ['hint', ['hint', 'hints']], ['tags', ['tag list', 'tag lists']], ['scope', ['module or objective setting', 'module or objective settings']],
  ['sourceIds', ['source link', 'source links']], ['blank', ['marked word', 'marked words']], ['image', ['picture', 'pictures']],
  ['choiceRationales', ['set of choice explanations', 'sets of choice explanations']], ['distractors', ['list of wrong words', 'lists of wrong words']],
  ['provenance', ['link to where a page came from', 'links to where pages came from']], ['trashedAt', ['deletion date', 'deletion dates']],
  ['ext', ['set of extra details', 'sets of extra details']], ['front', ['card front', 'card fronts']], ['rationale', ['explanation', 'explanations']],
  ['sources', ['source', 'sources']],
]);
const counted = (field: string, n: number): string => `${n} ${DETAILS.get(field)?.[n === 1 ? 0 : 1] ?? field}`;

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
function holdsSomething(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (record(value)) return Object.values(value).some(holdsSomething);
  return value !== undefined && value !== null && value !== '';
}

/** The parts of one item that are gone once the tool has it. */
function lostFrom(item: StudyItem, drops: readonly string[]): string[] {
  const all = item as Record<string, unknown>;
  const lost = ['hint', 'tags', 'scope', 'sourceIds', ...drops].filter((field) => holdsSomething(all[field]));
  if (!record(item.ext)) return lost;
  // What the conversion put aside, because the new kind has no field for it.
  const { fromTerm, fromMcq, ...ext } = item.ext;
  if (holdsSomething(ext)) lost.push('ext');
  if (record(fromTerm)) {
    if (typeof fromTerm.front === 'string' && typeof all.text === 'string' && !all.text.startsWith(fromTerm.front)) lost.push('front');
    if (holdsSomething(fromTerm.image)) lost.push('image');
  }
  if (record(fromMcq)) for (const field of ['rationale', 'choiceRationales', 'image']) if (holdsSomething(fromMcq[field])) lost.push(field);
  return lost;
}

function leftOut(set: StudySet, drops: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const item of set.items) for (const field of lostFrom(item, drops)) counts.set(field, (counts.get(field) ?? 0) + 1);
  return [
    ...(set.description.trim() ? ['the description'] : []),
    ...(set.author.name.trim() ? ['the author'] : []),
    ...(holdsSomething(set.tags) ? ['the tags of the set'] : []),
    ...(holdsSomething(set.scope) ? ['the course, module and objectives'] : []),
    ...(set.sources.length > 0 ? [counted('sources', set.sources.length)] : []),
    ...(Object.entries(set.ext ?? {}).some(([key, value]) => !TOOL_NOTES.includes(key) && holdsSomething(value)) ? ['extra details of the set'] : []),
    ...[...counts].map(([field, n]) => counted(field, n)),
  ];
}

/** Where the adapters keep a tool's own small details. */
const TOOL_NOTES = ['flashcards', 'practiceQuiz', 'fillIn', 'notebookBackup', 'cardFile', 'fillInFile'];

/** Lines of the fill-in tool that have no blank. They are not items, so no other tool can use them. */
function looseLines(set: StudySet): string[] {
  const saved = record(set.ext?.fillIn) ? set.ext.fillIn.otherLines : undefined;
  // One at a time, because the tool's own view stops at the most lines it holds.
  return Array.isArray(saved) ? saved.flatMap((line) => setToLines({ ...set, items: [], ext: { fillIn: { otherLines: [line] } } }).lines.map(serializeLine)) : [];
}

const withLimit = ({ reason, limit }: Pick<Entry, 'reason' | 'limit'>): string =>
  limit === undefined ? reason : `${reason.replace(/\.$/, '')} (limit ${limit}).`;

/** `convertSet` says what its result keeps in the set. A tool shows only its own fields, so this row needs other words. */
function reasonFor(source: StudyItem | undefined, reason: string): string {
  return source?.kind === 'mcq' && reason.startsWith('The wrong choices') ? 'The wrong choices were left out.' : reason;
}

/** `room` is how many more items the tool can take. What is past it is named in `full`, never listed as something that goes in. */
export function reportFor(read: Extract<Read, { ok: true }>, mode: Mode, room = Infinity): Report {
  const tool = toolFor(mode);
  const source = read.set;
  const byId = new Map(source.items.map((item) => [item.id, item]));
  if (mode === 'label-it' || mode === 'diagram') {
    // These two have readers of their own, which name everything they cannot hold.
    const view = mode === 'label-it' ? setToBoards(source) : setToDiagrams(source);
    const kept = new Set(('boards' in view ? view.boards : view.diagrams).map(({ id }) => id));
    const set: StudySet = { ...source, items: source.items.filter(({ id }) => kept.has(id)) };
    const whole = view.leftOut.filter(({ item, part }) => item !== undefined && part === undefined);
    return {
      set,
      total: source.items.length + read.unread.length,
      carried: tool.previews(set),
      filled: [],
      refused: whole.map(({ item, reason }) => ({ text: byId.has(item!) ? previewOf(byId.get(item!)!).text : item!, reason })),
      full: [],
      tooLong: [],
      unread: read.unread,
      notes: [...read.notes, ...leftOutLines(view.leftOut.filter((entry) => !whole.includes(entry)))],
      left: [],
    };
  }
  const entries = read.native
    ? { set: source, converted: source.items.map((item): Entry => ({ sourceId: item.id, reason: '' })), defaulted: [], refused: [], tooLong: [] }
    : convertSet(source, tool.kind);

  const made = new Map<string, StudyItem[]>();
  for (const item of entries.set.items) {
    const from = byId.has(item.id) ? item.id : item.derivedFrom!;
    made.set(from, [...(made.get(from) ?? []), item]);
  }
  const row = ({ sourceId, ...entry }: Entry): Row => ({ text: previewOf(byId.get(sourceId)!).text, reason: withLimit(entry) });

  // The tool's own limits can be lower than the set's. Then nothing made from that source item is added.
  const over = new Map([...made].flatMap(([id, items]) => {
    const problem = items.map((item) => tool.tooLong?.(item)).find(Boolean);
    return problem ? [[id, problem] as const] : [];
  }));
  const fits = ({ sourceId }: Entry): boolean => !over.has(sourceId);
  const items = entries.set.items.filter((item) => !over.has(item.id) && !over.has(item.derivedFrom ?? ''));
  const filledIds = new Set(entries.defaulted.map(({ sourceId }) => sourceId));
  const loose = looseLines(source);
  const most = Math.min(room, tool.max?.items ?? Infinity);
  // Fill-in's own view of a set stops at the most lines it holds, and takes the lines without a blank first.
  const past = new Set(mode === 'fill-in' ? setToLines({ ...entries.set, items }).skipped : items.slice(most).map(({ id }) => id));
  const full = (text: string): Row => ({ text, reason: tool.max?.reason ?? '' });
  const set = { ...entries.set, items: items.filter(({ id }) => !past.has(id)) };
  const carriedSet = { ...set, items: set.items.filter((item) => !filledIds.has(byId.has(item.id) ? item.id : item.derivedFrom!)) };
  const carried = tool.previews(carriedSet);
  const respaced = mode === 'fill-in' && !read.native ? setToLines(set).changed.length : 0;
  return {
    set,
    total: source.items.length + loose.length + read.unread.length,
    carried,
    filled: entries.defaulted.filter(fits).map(({ sourceId, reason }) => ({
      sourceId, reason: reasonFor(byId.get(sourceId), reason), items: (made.get(sourceId) ?? []).filter(({ id }) => !past.has(id)),
    })).filter(({ items: kept }) => kept.length > 0),
    refused: [...entries.refused.map(row), ...(mode === 'fill-in' ? [] : loose.map((text) => ({ text, reason: 'It has no blank that can be read.' })))],
    full: [
      ...(mode === 'fill-in' ? loose.slice(most).map(full) : []),
      ...items.filter(({ id }) => past.has(id)).map((item) => full(previewOf(item).text)),
    ],
    tooLong: [...entries.tooLong.map(row), ...[...over].map(([sourceId, problem]) => row({ sourceId, ...problem }))],
    unread: read.unread,
    notes: read.notes,
    left: read.native ? [] : [...leftOut(set, tool.drops), ...(respaced ? [`the exact spacing or brackets of ${respaced} ${respaced === 1 ? 'line' : 'lines'}`] : [])],
  };
}

/** True when everything goes in as it was written, so there is nothing to look at first. */
export const isClean = (report: Report): boolean =>
  [report.filled, report.refused, report.full, report.tooLong, report.unread, report.notes, report.left].every((list) => list.length === 0);

// ---- the defaults a student can change ----

export interface EditField {
  label: string;
  value: string;
  set(value: string): StudyItem;
}

export function editFields(item: StudyItem): EditField[] {
  if (item.kind === 'term') {
    const card = item as TermItem;
    return [
      { label: 'Front', value: card.front, set: (front) => ({ ...card, front }) },
      { label: 'Back', value: card.back, set: (back) => ({ ...card, back }) },
    ];
  }
  if (item.kind === 'mcq') {
    const mcq = item as McqItem;
    return [
      { label: 'Question', value: mcq.stem, set: (stem) => ({ ...mcq, stem }) },
      ...mcq.choices.map((choice, index): EditField => ({
        label: `Choice ${String.fromCharCode(65 + index)}${mcq.answer.includes(choice.id) ? ', correct' : ''}`,
        value: choice.text,
        set: (text) => ({ ...mcq, choices: mcq.choices.map((other) => (other.id === choice.id ? { ...choice, text } : other)) }),
      })),
    ];
  }
  if (item.kind === 'cloze') return [{ label: 'Line', value: String(item.text), set: (text) => ({ ...item, text }) }];
  return [];
}

/** What is wrong with an item a student changed, in words. */
export function problemWith(item: StudyItem, set: StudySet, mode: Mode): string | undefined {
  const problem = validate({ ...set, items: [item] }).find(({ level, path }) => level === 'error' && path.startsWith('items[0]'));
  if (problem) return problem.path.includes('.choices[') ? inWords(problem.message).replace(/^The text/, 'A choice') : inWords(problem.message);
  const over = toolFor(mode).tooLong?.(item);
  return over && withLimit(over);
}
