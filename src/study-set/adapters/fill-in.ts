/**
 * Fill-in to and from a study set (docs/proposals/one-study-app.md, plan P4c). A sentence with blanks is a `cloze` item.
 * Two sources: the builder's lines (many blanks, other accepted answers) and a lesson's fill-in file in content/fill-in
 * (one blank, wrong choices for its dropdown).
 *
 * Nothing is cut or repaired here. What one side cannot hold is named in the result, never dropped in silence.
 */
import type { FillInItem } from '../../islands/fillin';
import { parseLine, serializeSegs, type Line, type Seg } from '../../islands/fillin/model';
import type { ClozeItem, ItemStatus, StudyItem, StudySet } from '../types';

export interface NewSet {
  /** The set's own id, kept forever. */
  id: string;
  /** ISO 8601 UTC time. */
  now: string;
}

/** The title a set without one gets. The same words the builder shows. */
const UNTITLED = 'New fill-in';

const isCloze = (item: StudyItem): item is ClozeItem => item.kind === 'cloze';
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The most lines the builder holds (`MAX_LINES` in FillInApp.tsx). */
const MAX_LINES = 300;

/** The most wrong choices a `cloze` item holds (`LIMITS.cloze.distractors` in ../types). */
const MAX_DISTRACTORS = 8;

/** The accepted answers of each `[[word|other]]` blank, read as the study-set format reads them. */
const blanksIn = (text: string): string[][] => [...text.matchAll(/\[\[([^\]]*)\]\]/g)].map((match) => match[1]!.split('|'));
/** Text with at least one blank, and no blank with an empty answer. */
const isClozeText = (text: string): boolean => {
  const blanks = blanksIn(text);
  return blanks.length > 0 && blanks.every((words) => words.every((word) => word.trim() !== ''));
};

function clozeItem(id: string, text: string, distractors: string[], status: ItemStatus, now: string): ClozeItem {
  return { id, kind: 'cloze', status, tags: [], sourceIds: [], created: now, updated: now, text, distractors };
}

/* ---- the fill-in builder ---- */

export interface FillInSet {
  title: string;
  lines: Line[];
}

/** A written line that is not a cloze, for example a heading with no blank. `at` is its place among the written lines. */
interface OtherLine {
  at: number;
  id: string;
  segs: Seg[];
}

const sameSegs = (a: readonly Seg[], b: readonly Seg[]): boolean => JSON.stringify(a) === JSON.stringify(b);
const isWritten = (line: Line): boolean => line.segs.some((seg) => (seg.kind === 'text' ? seg.text : seg.word).trim() !== '');

/** Empty lines are left out, as in the builder's own export. Lines that cannot be a cloze are kept in the set's `ext`. */
export function linesToSet({ title, lines }: FillInSet, { id, now }: NewSet): StudySet {
  const items: ClozeItem[] = [];
  const others: OtherLine[] = [];
  lines.filter(isWritten).forEach((line, at) => {
    const text = serializeSegs(line.segs);
    // The line must also read back as itself: an answer that ends in "]" does not, for example.
    if (isClozeText(text) && readsTheSame({ id: line.id, text }) && sameSegs(parseLine(text, line.id).segs, line.segs)) items.push(clozeItem(line.id, text, [], 'draft', now));
    else others.push({ at, id: line.id, segs: line.segs });
  });
  const untitled = title.trim() === '';
  const extra = { ...(untitled ? { title } : {}), ...(others.length > 0 ? { otherLines: others } : {}) };
  return {
    format: 'cueory-study-set', version: 1, id, title: untitled ? UNTITLED : title, description: '', language: 'en',
    created: now, updated: now, author: { name: '', origin: 'user' }, sample: false,
    scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [], items,
    ...(Object.keys(extra).length > 0 ? { ext: { fillIn: extra } } : {}),
  };
}

function isSeg(value: unknown): value is Seg {
  if (!record(value)) return false;
  if (value.kind === 'text') return typeof value.text === 'string';
  return value.kind === 'blank' && typeof value.word === 'string' && Array.isArray(value.alts) && value.alts.every((alt) => typeof alt === 'string');
}
const isOtherLine = (value: unknown): value is OtherLine =>
  record(value) && Number.isInteger(value.at) && typeof value.id === 'string' && Array.isArray(value.segs) && value.segs.every(isSeg);

/** A saved extra line that cannot be read, so it is not among the lines. It stays in the set. */
export interface DamagedLine {
  /** Its place in the saved list, counting from 1. */
  place: number;
  id?: string;
  /** The words that can still be read. Empty when there are none. */
  text: string;
}

function damagedLine(value: unknown, index: number): DamagedLine {
  const { id, segs } = record(value) ? value : {};
  const words = (Array.isArray(segs) ? segs : []).map((seg: unknown) => (record(seg) ? seg.text ?? seg.word : undefined));
  return { place: index + 1, ...(typeof id === 'string' ? { id } : {}), text: words.filter((word) => typeof word === 'string').join('') };
}

export interface FillInView extends FillInSet {
  /** Ids of the items fill-in cannot use: another kind, or past the 300 lines it holds, saved extra lines included. They stay in the set. */
  skipped: string[];
  /** Ids of items with wrong choices for a dropdown, which the builder has no place for. They stay in the set. */
  withDistractors: string[];
  /**
   * Ids of items the builder reads or writes differently: a line is one row, an answer has no double spaces, and extra
   * brackets can start or end a blank in another place.
   */
  changed: string[];
  /** Saved extra lines that are damaged. */
  damaged: DamagedLine[];
}

/** True when the builder finds the same blanks and would write the same text. */
function readsTheSame({ id, text }: Pick<ClozeItem, 'id' | 'text'>): boolean {
  const { segs } = parseLine(text, id);
  const blanks = segs.flatMap((seg) => (seg.kind === 'blank' ? [[seg.word, ...seg.alts]] : []));
  return serializeSegs(segs) === text && JSON.stringify(blanks) === JSON.stringify(blanksIn(text));
}

/**
 * The set's fill-in items as lines. Ids are kept, except that a saved extra line whose id is already an item's or an
 * earlier line's gets a new one, because the builder finds a line by its id. The builder numbers new lines from fi-1 in every tab, so whoever adds
 * these to an open set must first check for a repeated id.
 */
export function setToLines(set: StudySet): FillInView {
  const saved = record(set.ext?.fillIn) ? set.ext.fillIn : {};
  const savedLines: unknown[] = Array.isArray(saved.otherLines) ? saved.otherLines : saved.otherLines === undefined ? [] : [saved.otherLines];
  const allOthers = savedLines.filter(isOtherLine);
  const used = new Set(set.items.map((item) => item.id));
  const known = new Set([...used, ...allOthers.map((line) => line.id)]);
  let next = 1;
  const others = allOthers.slice(0, MAX_LINES).map((line) => {
    let { id } = line;
    if (used.has(id)) {
      while (known.has(`line-${next}`)) next += 1;
      id = `line-${next}`;
      known.add(id);
    }
    used.add(id);
    return { ...line, id };
  });
  const clozes = set.items.filter(isCloze).slice(0, MAX_LINES - others.length);
  const shown = new Set(clozes.map((item) => item.id));
  const lines = clozes.map((item) => parseLine(item.text, item.id));
  // In order of place, so each one lands where it stood.
  for (const { at, id, segs } of [...others].sort((a, b) => a.at - b.at)) lines.splice(Math.max(0, at), 0, { id, segs: structuredClone(segs) });
  return {
    title: set.title === UNTITLED && typeof saved.title === 'string' ? saved.title : set.title,
    lines,
    skipped: [...set.items.filter((item) => !shown.has(item.id)), ...allOthers.slice(MAX_LINES)].map(({ id }) => id),
    withDistractors: clozes.filter((item) => item.distractors.length > 0).map((item) => item.id),
    changed: clozes.filter((item) => !readsTheSame(item)).map((item) => item.id),
    damaged: savedLines.flatMap((line, index) => (isOtherLine(line) ? [] : [damagedLine(line, index)])),
  };
}

/* ---- a lesson's fill-in file ---- */

/** As the `fillIn` collection in src/content.config.ts reads it. */
export interface FillInFile {
  id: string;
  lesson: string;
  status: 'sample';
  items: FillInItem[];
}

export interface FillInFileExport {
  set: StudySet;
  /** Ids of items whose answer holds a "|" or "]", which mean something else in a study set, or with over 8 wrong choices. */
  leftOut: string[];
}

export function fillInFileToSet(file: FillInFile, now: string): FillInFileExport {
  // The board reads everything between the brackets as one answer. A study set must read the same single answer.
  const fits = ({ sentence, distractors = [] }: FillInItem): boolean => distractors.length <= MAX_DISTRACTORS && isClozeText(sentence) && blanksIn(sentence).every((words) => words.length === 1);
  return {
    set: {
      format: 'cueory-study-set', version: 1, id: `set-fill-in-${file.id}`, title: file.id, description: '', language: 'en',
      created: now, updated: now, author: { name: '', origin: 'cueory-sample' }, sample: true,
      scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [],
      items: file.items.filter(fits).map((item) => clozeItem(item.id, item.sentence, [...(item.distractors ?? [])], 'sample', now)),
      ext: { fillInFile: { id: file.id, lesson: file.lesson } },
    },
    leftOut: file.items.filter((item) => !fits(item)).map((item) => item.id),
  };
}

export interface FillInItems {
  items: FillInItem[];
  /** Ids of the items the lesson board cannot use: another kind, more than one blank, or more than one accepted answer. */
  skipped: string[];
}

/** The items the lesson's fill-in board can play. */
export function setToFillInItems(set: StudySet): FillInItems {
  const items: FillInItem[] = [];
  const skipped: string[] = [];
  for (const item of set.items) {
    const blanks = isCloze(item) ? blanksIn(item.text) : [];
    // Stray brackets around the one blank would stop the board, which counts "[[" and "]]".
    const plain = isCloze(item) && item.text.split('[[').length === 2 && item.text.split(']]').length === 2;
    if (!isCloze(item) || !plain || blanks.length !== 1 || blanks[0]!.length !== 1 || !blanks[0]![0]!.trim()) skipped.push(item.id);
    else items.push({ id: item.id, sentence: item.text, ...(item.distractors.length > 0 ? { distractors: [...item.distractors] } : {}) });
  }
  return { items, skipped };
}

/** The `fillIn` collection's limits in src/content.config.ts, which a file must meet to build. A study set allows more. */
const FILE = { items: 30, sentence: 400, id: /^[a-z0-9]+(-[a-z0-9]+)*$/ } as const;

/**
 * The fill-in file a set was made from, with the set's present items, and the ids of those a file cannot hold. The
 * file marks everything in it as a sample, so an item with another status is one of those. Null when
 * the set did not come from one, or no item fits.
 */
export function setToFillInFile(set: StudySet): { file: FillInFile; skipped: string[] } | null {
  const saved = set.ext?.fillInFile;
  if (!set.sample || !record(saved) || typeof saved.id !== 'string' || typeof saved.lesson !== 'string') return null;
  const samples = { ...set, items: set.items.filter((item) => item.status === 'sample') };
  const items = setToFillInItems(samples).items.filter(({ id, sentence }) => FILE.id.test(id) && sentence.length <= FILE.sentence).slice(0, FILE.items);
  if (items.length === 0) return null;
  const kept = new Set(items.map(({ id }) => id));
  return {
    file: { id: saved.id, lesson: saved.lesson, status: 'sample', items },
    skipped: set.items.filter(({ id }) => !kept.has(id)).map(({ id }) => id),
  };
}
