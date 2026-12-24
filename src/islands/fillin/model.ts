/**
 * The fill-in blank model: a set is a list of lines, and a line is text with blanks in it. Pure functions only, so every rule
 * (marking, unmarking, overlaps, checking, the word bank, pagination) is unit tested without a browser.
 *
 * A line is written in one string form everywhere (the edit box, the CSV file): the blank word between double square brackets,
 * "Whisk the eggs until they are [[frothy|foamy]]." The words after a bar are also accepted answers.
 */

export interface TextSeg { kind: 'text'; text: string }
export interface BlankSeg { kind: 'blank'; word: string; alts: string[] }
export type Seg = TextSeg | BlankSeg;
export interface Line { id: string; segs: Seg[] }

let counter = 0;
export const newId = (): string => `fi-${(counter += 1)}`;

const OPEN = '[[';
const CLOSE = ']]';

/** Collapses a pasted line break or tab into a space: a line is one row. */
export const singleLine = (value: string): string => value.replace(/[\r\n\t]+/g, ' ');

const cleanWord = (value: string): string => singleLine(value).replace(/\||\[\[|\]\]/g, ' ').replace(/\s+/g, ' ').trim();

function pushText(segs: Seg[], text: string) {
  if (!text) return;
  const last = segs[segs.length - 1];
  if (last && last.kind === 'text') last.text += text;
  else segs.push({ kind: 'text', text });
}

/** Merges neighbouring text and drops empty text, so a line has one canonical shape. */
export function normalize(segs: readonly Seg[]): Seg[] {
  const out: Seg[] = [];
  for (const seg of segs) {
    if (seg.kind === 'text') pushText(out, seg.text);
    else out.push({ kind: 'blank', word: seg.word, alts: [...seg.alts] });
  }
  return out;
}

/** Reads the string form. "[[ ]]" with nothing inside, or "[[" with no "]]", stays ordinary text. */
export function parseSegs(raw: string): Seg[] {
  const source = singleLine(raw);
  const segs: Seg[] = [];
  let at = 0;
  while (at < source.length) {
    const open = source.indexOf(OPEN, at);
    if (open < 0) break;
    const close = source.indexOf(CLOSE, open + OPEN.length);
    if (close < 0) break;
    const parts = source.slice(open + OPEN.length, close).split('|').map(cleanWord);
    const word = parts[0] ?? '';
    if (!word) {
      pushText(segs, source.slice(at, open + OPEN.length));
      at = open + OPEN.length;
      continue;
    }
    pushText(segs, source.slice(at, open));
    const alts: string[] = [];
    for (const alt of parts.slice(1)) if (alt && alt !== word && !alts.includes(alt)) alts.push(alt);
    segs.push({ kind: 'blank', word, alts });
    at = close + CLOSE.length;
  }
  pushText(segs, source.slice(at));
  return segs;
}

export function parseLine(raw: string, id: string = newId()): Line {
  return { id, segs: parseSegs(raw) };
}

export function serializeSegs(segs: readonly Seg[]): string {
  return segs.map((seg) => (seg.kind === 'text' ? seg.text : `${OPEN}${[seg.word, ...seg.alts].join('|')}${CLOSE}`)).join('');
}
export const serializeLine = (line: Line): string => serializeSegs(line.segs);

/** The line as a student reads it, with each blank shown as its word. */
export const flatText = (line: Line): string => line.segs.map((seg) => (seg.kind === 'text' ? seg.text : seg.word)).join('');

export interface Span { index: number; start: number; end: number }

/** Where each blank sits in flatText (start inclusive, end exclusive). */
export function blankSpans(line: Line): Span[] {
  const spans: Span[] = [];
  let at = 0;
  line.segs.forEach((seg, index) => {
    const length = seg.kind === 'text' ? seg.text.length : seg.word.length;
    if (seg.kind === 'blank') spans.push({ index, start: at, end: at + length });
    at += length;
  });
  return spans;
}

export const blanksOf = (line: Line): BlankSeg[] => line.segs.filter((seg): seg is BlankSeg => seg.kind === 'blank');
/** Splits the text of a line editor into lines, the first keeping `id`. Null when any line is longer than `max` characters. */
export function splitEdited(raw: string, id: string, max: number): Line[] | null {
  const parts = raw.split(/\r?\n/).map((part) => part.trim()).filter(Boolean);
  const made = parts.map((part, i) => parseLine(part, i === 0 ? id : newId()));
  return made.some((line) => flatText(line).length > max) ? null : made;
}

export const hasText = (line: Line): boolean => flatText(line).trim().length > 0;

export type EditResult = { ok: true; lines: Line[]; follow: Line | null } | { ok: false; reason: 'line' | 'set' };

/**
 * Puts the text of a line editor in place of line `id`. A pasted text may hold several lines. Nothing changes, and the reason
 * comes back, when a line is longer than maxLine or the set would pass maxLines, so no writing is ever cut off. With `next`,
 * an empty line follows for the next one to be written, when the set has room for it.
 */
export function applyEdit(
  lines: readonly Line[],
  id: string,
  raw: string,
  options: { maxLines: number; maxLine: number; next: boolean },
): EditResult {
  const made = splitEdited(raw, id, options.maxLine);
  if (!made) return { ok: false, reason: 'line' };
  const at = lines.findIndex((line) => line.id === id);
  if (at < 0) return { ok: true, lines: [...lines], follow: null };
  const room = options.maxLines - (lines.length - 1);
  if (made.length > room) return { ok: false, reason: 'set' };
  const follow = options.next && made.length && room > made.length ? { id: newId(), segs: [] } : null;
  return { ok: true, lines: [...lines.slice(0, at), ...made, ...(follow ? [follow] : []), ...lines.slice(at + 1)], follow };
}

export type ImportResult =
  | { ok: true; lines: Line[]; added: number }
  | { ok: false; reason: 'set'; room: number }
  | { ok: false; reason: 'line' };

/**
 * Adds imported lines after the lines that have text (empty lines are dropped). Nothing changes when an imported line is
 * longer than maxLine or when the import would take the set past
 * maxLines (the room left comes back), so an import is never cut off part way and every imported line can be edited again.
 */
export function appendImport(lines: readonly Line[], imported: readonly Line[], limits: { maxLines: number; maxLine: number }, openId: string | null = null): ImportResult {
  if (imported.some((line) => flatText(line).length > limits.maxLine)) return { ok: false, reason: 'line' };
  const kept = lines.filter((line) => hasText(line) || line.id === openId); // a line being written stays, though it is still empty here
  const room = Math.max(0, limits.maxLines - kept.length);
  if (imported.length > room) return { ok: false, reason: 'set', room };
  return { ok: true, lines: [...kept, ...imported], added: imported.length };
}

/**
 * Whether a blur leaves the line editor open without committing: only a line that was empty when writing began and is still
 * empty, so tabbing past a new line keeps it. A line that had text and was cleared commits, so the clearing is never lost.
 */
export const blurKeepsEditorOpen = (initial: string, value: string): boolean => !initial.trim() && !value.trim();

/** Whether leaving the page would lose writing: a line with text, or text still in the open line editor. */
export const hasUnsavedWork = (lines: readonly Line[], draft: string): boolean => lines.some(hasText) || draft.trim().length > 0;

const isWordChar = (char: string | undefined): boolean => char !== undefined && /[\p{L}\p{N}'’-]/u.test(char);
const isEdge = (char: string | undefined): boolean => char !== undefined && /[\s.,;:!?()"“”‘’[\]{}]/u.test(char) && char !== '’' && char !== "'";

/**
 * The range a selection really marks: whitespace and punctuation at its ends are dropped, and a selection that stops in the
 * middle of a word grows to the whole word. Returns null when nothing is left.
 */
export function snapRange(text: string, start: number, end: number): [number, number] | null {
  let s = Math.max(0, Math.min(start, end));
  let e = Math.min(text.length, Math.max(start, end));
  while (s < e && isEdge(text[s])) s += 1;
  while (e > s && isEdge(text[e - 1])) e -= 1;
  if (s >= e) return null;
  while (s > 0 && isWordChar(text[s - 1]) && isWordChar(text[s])) s -= 1;
  while (e < text.length && isWordChar(text[e]) && isWordChar(text[e - 1])) e += 1;
  return [s, e];
}

/** What marking this selection would blank, without changing anything (null when it cannot be marked). */
export function markableRange(line: Line, start: number, end: number): [number, number] | null {
  const text = flatText(line);
  const snapped = snapRange(text, start, end);
  if (!snapped) return null;
  let [s, e] = snapped;
  // A blank the selection touches joins the new one whole.
  for (const span of blankSpans(line)) {
    if (span.start < e && span.end > s) {
      s = Math.min(s, span.start);
      e = Math.max(e, span.end);
    }
  }
  const word = cleanWord(text.slice(s, e));
  if (!word || text.slice(s, e).includes('|') || text.slice(s, e).includes(OPEN) || text.slice(s, e).includes(CLOSE)) return null;
  return [s, e];
}

/** Marks the selected words as one blank. Blanks the selection overlaps merge into it; the selection grows to whole words. */
export function markRange(line: Line, start: number, end: number): Line {
  const range = markableRange(line, start, end);
  if (!range) return line;
  const [s, e] = range;
  const text = flatText(line);
  const covered = blankSpans(line).filter((span) => span.start >= s && span.end <= e);
  // The selection is exactly one blank already: nothing to do.
  if (covered.length === 1 && covered[0]!.start === s && covered[0]!.end === e) return line;
  const segs: Seg[] = [];
  let at = 0;
  let placed = false;
  for (const seg of line.segs) {
    const length = seg.kind === 'text' ? seg.text.length : seg.word.length;
    const segStart = at;
    const segEnd = at + length;
    at = segEnd;
    if (segEnd <= s || segStart >= e) {
      if (!placed && segStart >= e) {
        segs.push({ kind: 'blank', word: cleanWord(text.slice(s, e)), alts: [] });
        placed = true;
      }
      segs.push(seg);
      continue;
    }
    if (seg.kind === 'text') {
      if (segStart < s) segs.push({ kind: 'text', text: seg.text.slice(0, s - segStart) });
      if (!placed) {
        segs.push({ kind: 'blank', word: cleanWord(text.slice(s, e)), alts: [] });
        placed = true;
      }
      if (segEnd > e) segs.push({ kind: 'text', text: seg.text.slice(e - segStart) });
    } else if (!placed) {
      segs.push({ kind: 'blank', word: cleanWord(text.slice(s, e)), alts: [] });
      placed = true;
    }
  }
  if (!placed) segs.push({ kind: 'blank', word: cleanWord(text.slice(s, e)), alts: [] });
  return { id: line.id, segs: normalize(segs) };
}

/** Turns one blank back into plain text. */
export function unmarkBlank(line: Line, index: number): Line {
  const seg = line.segs[index];
  if (!seg || seg.kind !== 'blank') return line;
  return { id: line.id, segs: normalize(line.segs.map((s, i) => (i === index ? { kind: 'text' as const, text: seg.word } : s))) };
}

/** Turns every blank the selection touches back into plain text. */
export function unmarkRange(line: Line, start: number, end: number): Line {
  const s = Math.min(start, end);
  const e = Math.max(start, end);
  const hit = new Set(blankSpans(line).filter((span) => span.start < e && span.end > s).map((span) => span.index));
  if (!hit.size) return line;
  return { id: line.id, segs: normalize(line.segs.map((seg, i) => (hit.has(i) && seg.kind === 'blank' ? { kind: 'text' as const, text: seg.word } : seg))) };
}

/** Adds an accepted answer to one blank. Returns the line unchanged for an empty, repeated or unusable answer. */
export function addAlt(line: Line, index: number, value: string): Line {
  const seg = line.segs[index];
  const alt = cleanWord(value);
  if (!seg || seg.kind !== 'blank' || !alt || alt === seg.word || seg.alts.includes(alt)) return line;
  return { id: line.id, segs: line.segs.map((s, i) => (i === index ? { ...seg, alts: [...seg.alts, alt] } : s)) };
}

export function removeAlt(line: Line, index: number, alt: string): Line {
  const seg = line.segs[index];
  if (!seg || seg.kind !== 'blank') return line;
  return { id: line.id, segs: line.segs.map((s, i) => (i === index ? { ...seg, alts: seg.alts.filter((a) => a !== alt) } : s)) };
}

/** Whether a typed answer is right: exactly the blank's word or one of its accepted answers (no case or spacing leniency). */
export function checkAnswer(blank: BlankSeg, typed: string): boolean {
  if (!typed) return false;
  return typed === blank.word || blank.alts.includes(typed);
}

export interface Score { correct: number; total: number }

/** The lines a student practises: those with at least one blank. */
export const practiceLines = (lines: readonly Line[]): Line[] => lines.filter((line) => blanksOf(line).length > 0);

/** The word bank: every blank's word, lower case, each once, in alphabetical order. */
export function wordBank(lines: readonly Line[]): string[] {
  const words = new Set<string>();
  for (const line of lines) for (const blank of blanksOf(line)) words.add(blank.word.toLowerCase());
  return [...words].sort((a, b) => a.localeCompare(b));
}

/** The printed width of a blank in characters: the word plus two. */
export const blankWidth = (word: string): number => word.length + 2;

/* ---- print pagination (a plain estimate in rows, so the page numbers can be drawn before the browser lays the pages out) ---- */

const ROWS_PER_PAGE = 18;
const CHARS_PER_ROW = 58;
const HEADER_ROWS = 3;

/**
 * The printed rows one line takes. Words wrap whole at spaces, as the browser wraps them, and each blank counts as its printed
 * rule (blankWidth), joined to any text touching it, so a line of many short blanks is not undercounted. On a worksheet a rule is
 * at most a full row; in the answer key (`answers`) the answer inside it wraps, so a long one takes as many rows as it needs.
 */
export function rowsFor(line: Line, extra = 0, answers = false): number {
  let rows = 1;
  let col = 3 + extra;
  while (col > CHARS_PER_ROW) {
    rows += 1;
    col -= CHARS_PER_ROW;
  }
  let chunk = 0;
  const place = () => {
    if (!chunk) return;
    if (col > 0 && col + chunk > CHARS_PER_ROW) {
      rows += 1;
      col = 0;
    }
    rows += Math.ceil(chunk / CHARS_PER_ROW) - 1;
    col += chunk - (Math.ceil(chunk / CHARS_PER_ROW) - 1) * CHARS_PER_ROW;
    chunk = 0;
  };
  for (const seg of line.segs) {
    if (seg.kind === 'blank') {
      chunk += answers ? blankWidth(seg.word) : Math.min(blankWidth(seg.word), CHARS_PER_ROW);
      continue;
    }
    for (const char of seg.text) {
      if (/\s/.test(char)) {
        place();
        if (col > 0) col += 1;
      } else chunk += 1;
    }
  }
  place();
  return rows;
}

/**
 * Splits the lines across printed pages. bankRows is the rows the word bank (and the name and date lines) use on the first page,
 * or a list with the rows used on each page (a long word bank carries over to the next pages). Pages are added for any bank left
 * over. No page gets more than ROWS_PER_PAGE rows: a line that does not fit under what a page already holds, lines or bank, moves
 * on to the next page. Only a line taller than a whole page is placed where it overflows, and then alone on a page with no bank.
 */
export function paginate(
  lines: readonly Line[],
  options: { bankRows: number | readonly number[]; extraChars?: (line: Line) => number; answers?: boolean },
): Line[][] {
  const reserved = (page: number): number =>
    typeof options.bankRows === 'number' ? (page === 0 ? options.bankRows : 0) : (options.bankRows[page] ?? 0);
  const startRows = (page: number): number => (page === 0 ? HEADER_ROWS : 0) + reserved(page);
  const pages: Line[][] = [[]];
  let used = startRows(0);
  for (const line of lines) {
    const rows = rowsFor(line, options.extraChars ? options.extraChars(line) : 0, options.answers);
    // A page with neither lines nor bank takes any line, so a line taller than a page still lands, and lands alone.
    while (used + rows > ROWS_PER_PAGE && (pages[pages.length - 1]!.length > 0 || reserved(pages.length - 1) > 0)) {
      pages.push([]);
      used = startRows(pages.length - 1);
    }
    pages[pages.length - 1]!.push(line);
    used += rows;
  }
  if (typeof options.bankRows !== 'number') while (pages.length < options.bankRows.filter((rows) => rows > 0).length) pages.push([]);
  return pages;
}

/** The printed rows the name and date lines add to the first page. */
export const NAME_DATE_ROWS = 1;

/** The most rows a word bank may use on one printed page, so a short question still fits under it with the header and name lines. */
export const BANK_ROWS_PER_PAGE = ROWS_PER_PAGE - HEADER_ROWS - NAME_DATE_ROWS - 3;

/** Splits a word bank into groups that each fit on one printed page. */
export function splitBank(words: readonly string[]): string[][] {
  const groups: string[][] = [];
  for (const word of words) {
    const last = groups[groups.length - 1];
    if (last && bankRowsFor([...last, word]) <= BANK_ROWS_PER_PAGE) last.push(word);
    else groups.push([word]);
  }
  return groups;
}

export const bankRowsFor = (words: readonly string[]): number => (words.length ? Math.max(1, Math.ceil(words.reduce((sum, word) => sum + word.length + 3, 9) / 70)) + 1 : 0);
