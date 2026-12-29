/**
 * Checks untrusted data against the Cueory study set v1 (docs/proposals/one-study-app.md, sections 3.1 to 3.3).
 * Hand-written in the style of `organizer.parseSet`, but it never throws and never stops at the first problem: it
 * returns every problem it finds, each with a stable `code`, the `path` of the field and a plain-words `message`.
 * Nothing is repaired or truncated here.
 */
import { getSchema } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { KIND_DEFAULTS, LIMITS as DIAGRAM_LIMITS, SWATCH_NAMES } from '../islands/diagram';
import { notebookExtensions } from '../islands/notebook/extensions';
import { courses } from '../islands/notebook/pages';
import { ACTIVITY_IDS, type ActivityId } from '../lib/math-board/problems';
import { SITE_NAMES } from '../lib/medkit/sites';
import { SYRINGE_IDS } from '../lib/medkit/specs';
import { EMBEDDED, embeddedProblem, isEmbedded } from './picture';
import {
  ANSWER_TYPES, AUTHOR_ORIGINS, BODY_VIEWS, CASE_KINDS, CASE_STEP_ANSWER_FIELDS, CASE_STEP_KINDS, CHOICE_IDS, CLOCK_FACES,
  CONTAINER_KINDS, DOSE_UNITS, FORMAT, ITEM_ID_PATTERN, ITEM_KINDS, ITEM_STATUSES, LABEL_BANDS, LABEL_MARKS, LIMITS,
  MASK_SHAPES, MATH_ANSWER_FIELDS, MATH_WORKING, OCCLUSION_MODES, PER_UNITS, PILL_COLORS, PILL_SHAPES, ROUND_UNITS, SET_ID_PATTERN,
  VERSION,
} from './types';

export type ProblemCode =
  | 'not-object' | 'wrong-format' | 'unsupported-version' | 'required' | 'wrong-type' | 'bad-value'
  | 'too-short' | 'too-long' | 'too-few' | 'too-many' | 'out-of-range'
  | 'bad-id' | 'duplicate-id' | 'bad-time' | 'not-https' | 'not-same-site' | 'unresolved-reference'
  | 'answer-count' | 'blank-not-in-back' | 'no-blank' | 'empty-blank' | 'self-link'
  | 'nested-note' | 'course-mismatch' | 'trashed-at-without-trash'
  | 'solution-not-allowed' | 'answer-outside-solution' | 'sample-only'
  | 'missing-original' | 'unsupported-id';

export interface Problem {
  /** Where the problem is, for example `items[2].choices[0].text`. Empty for the whole file. */
  path: string;
  code: ProblemCode;
  message: string;
  /** A warning keeps the set valid (for example a converted item whose original was deleted). */
  level: 'error' | 'warning';
}

type Obj = Record<string, unknown>;
type Range = { readonly min: number; readonly max: number };

const record = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const join = (path: string, key: string | number): string =>
  typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key;
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
/** A time that exists: `Date` reads 31 February as 3 March, so the day must come back the same. */
const isTime = (value: string): boolean => {
  const time = TIME.test(value) ? new Date(value) : undefined;
  return time !== undefined && !Number.isNaN(time.getTime()) && time.toISOString().startsWith(value.slice(0, 10));
};
const CLOCK = /^([01]\d|2[0-3])[0-5]\d$/;
const BLANK = /\[\[([^\]]*)\]\]/g;
/**
 * Whether a note may hold this link: any text that cannot run code or hold a page of its own. Other unusual addresses, such
 * as "file:", are kept, because the editor draws them without an address and one odd link must not cost a student the file.
 * Browsers skip spaces and control characters inside the scheme.
 */
function isNoteLink(href: unknown): boolean {
  if (href === undefined || href === null) return true;
  if (typeof href !== 'string') return false;
  return !/^(javascript|vbscript|data|blob|filesystem):/i.test(href.replace(/[\u0000-\u0020\u007F-\u00A0]/g, ''));
}
const COURSE_IDS: readonly string[] = courses.map((course) => course.id);
const SHAPE_KINDS: readonly string[] = Object.keys(KIND_DEFAULTS);
const SWATCHES: readonly string[] = Object.keys(SWATCH_NAMES);
const SITE_IDS: readonly string[] = Object.keys(SITE_NAMES);
const SYRINGES: readonly string[] = SYRINGE_IDS;
let notebookSchema: Schema | undefined;

/** Why `doc` is not a document the notebook editor can open, or undefined when it is one. */
function notebookDocProblem(doc: Obj): string | undefined {
  notebookSchema ??= getSchema(notebookExtensions());
  try {
    notebookSchema.nodeFromJSON(doc).check();
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Any origin works here: only whether the path stays on it matters. */
const PATH_BASE = 'https://cueory.app';

/** True when `value` is a path on this site. Control characters are refused because URL parsing drops them, which can turn "/\n/host" into "//host". */
function isSameSitePath(value: string): boolean {
  if (!/^\/(?![/\\])/.test(value) || /[\u0000-\u001F\u007F]/.test(value)) return false;
  try {
    return new URL(value, PATH_BASE).origin === PATH_BASE;
  } catch {
    return false;
  }
}

/** `URL.canParse` would do, but Safari 16 does not have it. */
function isWebAddress(value: string): boolean {
  if (!/^https:\/\/[^/\s]/.test(value)) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

class Checker {
  readonly problems: Problem[] = [];

  add(path: string, code: ProblemCode, message: string, level: Problem['level'] = 'error'): void {
    this.problems.push({ path, code, message, level });
  }

  /** A field that must be there (or may be missing when `optional`). Returns the value when it is present. */
  present(obj: Obj, key: string, path: string, optional = false): unknown {
    if (obj[key] === undefined) {
      if (!optional) this.add(join(path, key), 'required', `"${key}" is missing.`);
      return undefined;
    }
    return obj[key];
  }

  str(obj: Obj, key: string, path: string, range?: Range, optional = false): string | undefined {
    const value = this.present(obj, key, path, optional);
    if (value === undefined) return undefined;
    const at = join(path, key);
    if (typeof value !== 'string') { this.add(at, 'wrong-type', `"${key}" must be text.`); return undefined; }
    if (range && value.trim().length < range.min) this.add(at, 'too-short', `"${key}" needs at least ${plural(range.min, 'character')}.`);
    if (range && value.length > range.max) this.add(at, 'too-long', `"${key}" must be ${plural(range.max, 'character')} or fewer.`);
    return value;
  }

  bool(obj: Obj, key: string, path: string, optional = false): boolean | undefined {
    const value = this.present(obj, key, path, optional);
    if (value === undefined) return undefined;
    if (typeof value !== 'boolean') { this.add(join(path, key), 'wrong-type', `"${key}" must be true or false.`); return undefined; }
    return value;
  }

  num(obj: Obj, key: string, path: string, lo: number, hi: number, optional = false): number | undefined {
    const value = this.present(obj, key, path, optional);
    if (value === undefined) return undefined;
    const at = join(path, key);
    if (typeof value !== 'number' || !Number.isFinite(value)) { this.add(at, 'wrong-type', `"${key}" must be a number.`); return undefined; }
    if (value < lo || value > hi) this.add(at, 'out-of-range', `"${key}" must be between ${lo} and ${hi}.`);
    return value;
  }

  /** A whole number from `lo` to `hi`. */
  int(obj: Obj, key: string, path: string, lo: number, hi: number, optional = false): number | undefined {
    const value = this.num(obj, key, path, lo, hi, optional);
    if (value !== undefined && !Number.isInteger(value)) this.add(join(path, key), 'wrong-type', `"${key}" must be a whole number.`);
    return value;
  }

  obj(obj: Obj, key: string, path: string, optional = false): Obj | undefined {
    const value = this.present(obj, key, path, optional);
    if (value === undefined) return undefined;
    if (!record(value)) { this.add(join(path, key), 'wrong-type', `"${key}" must be an object.`); return undefined; }
    return value;
  }

  list(obj: Obj, key: string, path: string, range?: Range, optional = false): unknown[] | undefined {
    const value = this.present(obj, key, path, optional);
    if (value === undefined) return undefined;
    const at = join(path, key);
    if (!Array.isArray(value)) { this.add(at, 'wrong-type', `"${key}" must be a list.`); return undefined; }
    if (range && value.length < range.min) this.add(at, 'too-few', `"${key}" needs at least ${range.min}.`);
    if (range && value.length > range.max) this.add(at, 'too-many', `"${key}" can hold at most ${range.max}.`);
    return value;
  }

  /** A list of records: calls `each` for every entry that is an object and reports the others. */
  records(obj: Obj, key: string, path: string, each: (entry: Obj, at: string) => void, range?: Range, optional = false): Obj[] {
    const value = this.list(obj, key, path, range, optional);
    const out: Obj[] = [];
    value?.forEach((entry, index) => {
      const at = join(join(path, key), index);
      if (!record(entry)) { this.add(at, 'not-object', 'This entry must be an object.'); return; }
      out.push(entry);
      each(entry, at);
    });
    return out;
  }

  /** A list whose every entry is one of `allowed`. */
  oneOfEach(obj: Obj, key: string, path: string, allowed: readonly string[]): void {
    this.list(obj, key, path)?.forEach((entry, index) => {
      if (typeof entry !== 'string' || !allowed.includes(entry)) {
        this.add(join(join(path, key), index), 'bad-value', `Each entry must be one of: ${allowed.join(', ')}.`);
      }
    });
  }

  /** A `{ value, unit }` amount, as in the case engine's doses and label strengths. */
  amount(obj: Obj, key: string, path: string, units: readonly string[]): void {
    const amount = this.obj(obj, key, path);
    if (!amount) return;
    this.num(amount, 'value', join(path, key), 0, Number.MAX_SAFE_INTEGER);
    this.oneOf(amount, 'unit', join(path, key), units);
  }

  /** An object whose named fields are all text. */
  textFields(obj: Obj, key: string, path: string, keys: readonly string[]): Obj | undefined {
    const value = this.obj(obj, key, path);
    if (value) for (const field of keys) this.str(value, field, join(path, key));
    return value;
  }

  texts(obj: Obj, key: string, path: string, optional = false): string[] {
    const value = this.list(obj, key, path, undefined, optional);
    const out: string[] = [];
    value?.forEach((entry, index) => {
      if (typeof entry === 'string') out.push(entry);
      else this.add(join(join(path, key), index), 'wrong-type', 'Each entry must be text.');
    });
    return out;
  }

  oneOf(obj: Obj, key: string, path: string, allowed: readonly string[], optional = false): string | undefined {
    const value = this.present(obj, key, path, optional);
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !allowed.includes(value)) {
      this.add(join(path, key), 'bad-value', `"${key}" must be one of: ${allowed.join(', ')}.`);
      return undefined;
    }
    return value;
  }

  time(obj: Obj, key: string, path: string, optional = false): void {
    const value = this.str(obj, key, path, undefined, optional);
    if (value !== undefined && !isTime(value)) {
      this.add(join(path, key), 'bad-time', `"${key}" must be a UTC time such as 2026-12-18T17:00:00Z.`);
    }
  }

  /** An id that must be non-empty text and unique in `seen`. */
  uniqueId(obj: Obj, key: string, path: string, seen: Set<string>, range?: Range, pattern?: RegExp): string | undefined {
    const value = this.str(obj, key, path, range ?? { min: 1, max: Number.POSITIVE_INFINITY });
    if (value === undefined || !value.trim()) return undefined;
    const at = join(path, key);
    if (pattern && !pattern.test(value)) this.add(at, 'bad-id', `"${value}" may only use the characters ${pattern === SET_ID_PATTERN ? 'a-z, 0-9 and -' : 'A-Z, a-z, 0-9, ".", "_" and "-"'}.`);
    if (seen.has(value)) this.add(at, 'duplicate-id', `The id "${value}" is used more than once.`);
    seen.add(value);
    return value;
  }

  /** `value` must be one of `ids`. */
  ref(value: unknown, at: string, ids: ReadonlySet<string> | readonly string[], where: string): void {
    const has = Array.isArray(ids) ? ids.includes(value as string) : (ids as ReadonlySet<string>).has(value as string);
    if (typeof value !== 'string') this.add(at, 'wrong-type', 'This reference must be text.');
    else if (!has) this.add(at, 'unresolved-reference', `"${value}" is not in ${where}.`);
  }

  refs(obj: Obj, key: string, path: string, ids: ReadonlySet<string> | readonly string[], where: string, optional = false): string[] {
    const value = this.list(obj, key, path, undefined, optional);
    value?.forEach((entry, index) => this.ref(entry, join(join(path, key), index), ids, where));
    return (value ?? []).filter((entry): entry is string => typeof entry === 'string');
  }

  /** A same-site path: starts with one "/" (never "//" or a scheme) and still names this site once a browser resolves it. */
  sameSite(value: string | undefined, at: string): void {
    if (value !== undefined && !isSameSitePath(value)) this.add(at, 'not-same-site', 'This must be a path on this site, starting with "/".');
  }

  /**
   * Answer fields anywhere in the item but its own `solution{}`, and the rule that only a sample set carries a `solution{}`.
   * It keeps a list of what is left to look at instead of calling itself, so no depth of nesting can run it out of stack.
   */
  solution(item: Obj, path: string, sample: unknown): void {
    const left: Array<{ value: Obj | unknown[]; at: string }> = [{ value: item, at: path }];
    for (let next = left.pop(); next; next = left.pop()) {
      const { value, at } = next;
      const inside: typeof left = [];
      for (const [key, entry] of Object.entries(value)) {
        const own = value === item && key === 'solution';
        if (own || entry === undefined) continue;
        const where = join(at, Array.isArray(value) ? Number(key) : key);
        if (!Array.isArray(value) && ANSWER_FIELDS.has(plainName(key))) this.add(where, 'answer-outside-solution', `"${key}" is an answer and belongs in "solution".`);
        else if (Array.isArray(entry) || record(entry)) inside.push({ value: entry, at: where });
      }
      // The first one comes off the list first, so problems are named in the order of the file. One by one, because a list can be very long.
      for (let index = inside.length - 1; index >= 0; index -= 1) left.push(inside[index]!);
    }
    const solution = this.obj(item, 'solution', path, true);
    if (solution && sample !== true) this.add(join(path, 'solution'), 'solution-not-allowed', 'Only a sample set may carry a solution.');
  }
}

/** A field name without capitals, spaces, "_" and "-", so another spelling of an answer field is still found. */
const plainName = (name: string): string => name.replace(/[\s_-]/g, '').toLowerCase();
/** Every field name that gives an answer away in a math problem or a case. A second `solution` could hold any of them. */
const ANSWER_FIELDS: ReadonlySet<string> = new Set([...MATH_ANSWER_FIELDS, ...CASE_STEP_ANSWER_FIELDS, 'solution', 'answers', 'correctIndex'].map(plainName));

interface SetContext {
  sample: unknown;
  sourceIds: Set<string>;
  assetIds: Set<string>;
  itemIds: Set<string>;
  notes: Map<string, Obj>;
}

/** Every problem in `set`. An empty list means the set is valid (warnings aside, which never make it invalid). */
export function validate(set: unknown): Problem[] {
  const c = new Checker();
  if (!record(set)) {
    c.add('', 'not-object', 'A study set must be a JSON object.');
    return c.problems;
  }
  if (set.format !== FORMAT) c.add('format', 'wrong-format', `This is not a Cueory study set ("format" must be "${FORMAT}").`);
  if (set.version !== VERSION) c.add('version', 'unsupported-version', `Only version ${VERSION} study sets can be read.`);
  c.uniqueId(set, 'id', '', new Set(), LIMITS.set.id, SET_ID_PATTERN);
  c.str(set, 'title', '', LIMITS.set.title);
  c.str(set, 'description', '', LIMITS.set.description);
  c.str(set, 'language', '');
  c.time(set, 'created', '');
  c.time(set, 'updated', '');
  const author = c.obj(set, 'author', '');
  if (author) { c.str(author, 'name', 'author'); c.oneOf(author, 'origin', 'author', AUTHOR_ORIGINS); }
  c.bool(set, 'sample', '');
  const scope = c.obj(set, 'scope', '');
  if (scope) { c.str(scope, 'course', 'scope'); c.str(scope, 'module', 'scope'); c.texts(scope, 'objectives', 'scope'); }
  c.texts(set, 'tags', '');
  c.obj(set, 'ext', '', true);

  const sourceIds = new Set<string>();
  c.records(set, 'sources', '', (source, at) => {
    c.uniqueId(source, 'id', at, sourceIds);
    c.str(source, 'title', at);
    const url = c.str(source, 'url', at);
    if (url !== undefined && !isWebAddress(url)) c.add(join(at, 'url'), 'not-https', '"url" must be a web address that starts with https://.');
    c.str(source, 'license', at);
  });

  const assetIds = new Set<string>();
  let embedded = 0;
  c.records(set, 'assets', '', (asset, at) => {
    c.uniqueId(asset, 'id', at, assetIds);
    c.oneOf(asset, 'kind', at, ['image']);
    const path = c.str(asset, 'path', at);
    if (isEmbedded(path)) {
      embedded += 1;
      // Past the limit the set is refused anyway, so a file full of pictures is not read to its end.
      if (embedded <= EMBEDDED.perSet) checkEmbedded(c, asset, path, at, set.sample);
    } else c.sameSite(path, join(at, 'path'));
    c.str(asset, 'alt', at);
    c.num(asset, 'width', at, 1, Number.MAX_SAFE_INTEGER);
    c.num(asset, 'height', at, 1, Number.MAX_SAFE_INTEGER);
    c.str(asset, 'credit', at);
  });
  if (embedded > EMBEDDED.perSet) c.add('assets', 'too-many', `A set can hold at most ${EMBEDDED.perSet} pictures of its own.`);

  const items = c.list(set, 'items', '') ?? [];
  const most = LIMITS.set.items.max;
  if (items.length > most) {
    c.add('items', 'too-many', `This set has ${items.length.toLocaleString('en-US')} items. A set can hold ${most.toLocaleString('en-US')} at most, so split it into smaller sets.`);
  }
  // First pass: what items exist, so references between items (derivedFrom, parentId) resolve in any order.
  const itemIds = new Set<string>();
  const notes = new Map<string, Obj>();
  for (const item of items) {
    if (record(item) && typeof item.id === 'string') {
      itemIds.add(item.id);
      if (item.kind === 'note' && !notes.has(item.id)) notes.set(item.id, item);
    }
  }
  const context: SetContext = { sample: set.sample, sourceIds, assetIds, itemIds, notes };
  const seen = new Set<string>();
  items.forEach((item, index) => {
    const at = join('items', index);
    if (!record(item)) { c.add(at, 'not-object', 'Each item must be an object.'); return; }
    checkItem(c, item, at, seen, context);
  });
  return c.problems;
}

/** A picture inside the file (section 3.7). Everyone can see a sample, so its pictures must be on this site. */
function checkEmbedded(c: Checker, asset: Obj, path: string, where: string, sample: unknown): void {
  const problem = embeddedProblem(path, asset.width, asset.height);
  const at = join(where, 'path');
  if (problem === 'too-long') c.add(at, 'too-long', `A picture in the file must be ${EMBEDDED.chars} characters or fewer.`);
  else if (problem === 'too-large') c.add(at, 'out-of-range', `A picture in the file must be at most ${EMBEDDED.side} pixels on its longer side.`);
  else if (problem === 'wrong-size') c.add(where, 'bad-value', '"width" and "height" must be the size of the picture.');
  else if (problem) c.add(at, 'not-same-site', 'This must be a path on this site, starting with "/", or a PNG, JPEG, WebP or GIF picture.');
  else if (sample === true) c.add(at, 'not-same-site', 'A picture in a sample set must be a path on this site, starting with "/".');
}

function checkItem(c: Checker, item: Obj, at: string, seen: Set<string>, context: SetContext): void {
  const id = c.uniqueId(item, 'id', at, seen, LIMITS.item.id, ITEM_ID_PATTERN);
  const kind = c.str(item, 'kind', at);
  // A kind added after version 1 is kept verbatim: only its id is checked.
  if (kind === undefined || !(ITEM_KINDS as readonly string[]).includes(kind)) return;

  c.oneOf(item, 'status', at, ITEM_STATUSES);
  c.texts(item, 'tags', at);
  const scope = c.obj(item, 'scope', at, true);
  if (scope) { c.str(scope, 'module', join(at, 'scope'), undefined, true); c.texts(scope, 'objectives', join(at, 'scope'), true); }
  c.refs(item, 'sourceIds', at, context.sourceIds, 'the set\'s sources');
  c.str(item, 'hint', at, LIMITS.item.hint, true);
  c.time(item, 'created', at);
  c.time(item, 'updated', at);
  const derivedFrom = c.str(item, 'derivedFrom', at, undefined, true);
  if (derivedFrom !== undefined && (derivedFrom === id || !context.itemIds.has(derivedFrom))) {
    c.add(join(at, 'derivedFrom'), 'missing-original', `The item "${derivedFrom}" this was converted from is no longer in the set.`, 'warning');
  }
  c.obj(item, 'ext', at, true);

  switch (kind) {
    case 'term': return checkTerm(c, item, at, context);
    case 'mcq': return checkMcq(c, item, at, context);
    case 'cloze': return checkCloze(c, item, at);
    case 'occlusion': return checkOcclusion(c, item, at, context);
    case 'sort': return checkSort(c, item, at);
    case 'diagram': return checkDiagram(c, item, at);
    case 'math': return checkMath(c, item, at, context);
    case 'case': return checkCase(c, item, at, context);
    case 'note': return checkNote(c, item, at, id, context);
  }
}

function checkTerm(c: Checker, item: Obj, at: string, context: SetContext): void {
  c.str(item, 'front', at, LIMITS.term.front);
  const back = c.str(item, 'back', at, LIMITS.term.back);
  const blank = c.str(item, 'blank', at, { min: 1, max: LIMITS.term.back.max }, true);
  if (blank && blank.trim() && back !== undefined && !back.includes(blank)) {
    c.add(join(at, 'blank'), 'blank-not-in-back', `"blank" must be a word in "back".`);
  }
  if (item.image !== undefined) c.ref(item.image, join(at, 'image'), context.assetIds, 'the set\'s assets');
}

function checkMcq(c: Checker, item: Obj, at: string, context: SetContext): void {
  c.str(item, 'stem', at, LIMITS.mcq.stem);
  const answerType = c.oneOf(item, 'answerType', at, ANSWER_TYPES);
  const choiceIds = new Set<string>();
  c.records(item, 'choices', at, (choice, where) => {
    const choiceId = c.oneOf(choice, 'id', where, CHOICE_IDS);
    if (choiceId !== undefined) {
      if (choiceIds.has(choiceId)) c.add(join(where, 'id'), 'duplicate-id', `The choice id "${choiceId}" is used more than once.`);
      choiceIds.add(choiceId);
    }
    c.str(choice, 'text', where, LIMITS.mcq.choiceText);
  }, LIMITS.mcq.choices);

  const answer = c.refs(item, 'answer', at, choiceIds, 'the choices');
  if (new Set(answer).size !== answer.length) c.add(join(at, 'answer'), 'duplicate-id', 'A choice is listed twice in "answer".');
  if (Array.isArray(item.answer)) {
    const count = item.answer.length;
    if (answerType === 'single' && count !== 1) c.add(join(at, 'answer'), 'answer-count', 'A single-answer question needs exactly one answer.');
    if (answerType === 'multiple' && count < 1) c.add(join(at, 'answer'), 'answer-count', 'A select-all question needs at least one answer.');
  }
  c.str(item, 'rationale', at, LIMITS.mcq.rationale);
  const rationales = c.obj(item, 'choiceRationales', at);
  if (rationales) {
    for (const key of Object.keys(rationales)) {
      const where = join(join(at, 'choiceRationales'), key);
      if (!choiceIds.has(key)) c.add(where, 'unresolved-reference', `"${key}" is not in the choices.`);
      c.str(rationales, key, join(at, 'choiceRationales'), LIMITS.mcq.choiceRationale);
    }
  }
  if (item.image !== undefined) c.ref(item.image, join(at, 'image'), context.assetIds, 'the set\'s assets');
}

function checkCloze(c: Checker, item: Obj, at: string): void {
  const text = c.str(item, 'text', at, LIMITS.cloze.text);
  // Text over the limit is already refused, and searching a huge one could freeze the tab.
  if (text !== undefined && text.trim() && text.length <= LIMITS.cloze.text.max) {
    const blanks = [...text.matchAll(BLANK)];
    if (blanks.length === 0) c.add(join(at, 'text'), 'no-blank', '"text" needs at least one [[blank]].');
    for (const blank of blanks) {
      if (blank[1]!.split('|').some((word) => !word.trim())) {
        c.add(join(at, 'text'), 'empty-blank', `The blank "${blank[0]}" has an empty answer.`);
      }
    }
  }
  const { min, max } = LIMITS.cloze.distractor;
  c.list(item, 'distractors', at, LIMITS.cloze.distractors)?.forEach((distractor, index) => {
    const where = join(join(at, 'distractors'), index);
    if (typeof distractor !== 'string') c.add(where, 'wrong-type', 'Each distractor must be text.');
    else if (distractor.trim().length < min) c.add(where, 'too-short', 'A distractor cannot be empty.');
    else if (distractor.length > max) c.add(where, 'too-long', `A distractor must be ${plural(max, 'character')} or fewer.`);
  });
}

function checkBox(c: Checker, box: Obj, at: string): void {
  for (const key of ['x', 'y', 'w', 'h']) c.num(box, key, at, 0, 1);
}

function checkOcclusion(c: Checker, item: Obj, at: string, context: SetContext): void {
  c.present(item, 'asset', at);
  if (item.asset !== undefined) c.ref(item.asset, join(at, 'asset'), context.assetIds, 'the set\'s assets');
  const maskIds = new Set<string>();
  c.records(item, 'masks', at, (mask, where) => {
    c.uniqueId(mask, 'id', where, maskIds);
    c.oneOf(mask, 'shape', where, MASK_SHAPES);
    checkBox(c, mask, where);
    c.records(mask, 'points', where, (point, pointAt) => { c.num(point, 'x', pointAt, 0, 1); c.num(point, 'y', pointAt, 0, 1); }, undefined, true);
    c.str(mask, 'group', where, undefined, true);
    c.str(mask, 'answer', where, undefined, true);
  });
  const textIds = new Set<string>();
  c.records(item, 'texts', at, (text, where) => {
    c.uniqueId(text, 'id', where, textIds);
    checkBox(c, text, where);
    c.str(text, 'text', where);
  });
  c.oneOf(item, 'mode', at, OCCLUSION_MODES);
}

function checkSort(c: Checker, item: Obj, at: string): void {
  const groupIds = new Set<string>();
  c.records(item, 'groups', at, (group, where) => {
    c.uniqueId(group, 'id', where, groupIds);
    c.str(group, 'name', where, { min: 1, max: Number.POSITIVE_INFINITY });
  }, LIMITS.sort.groups);
  const entryIds = new Set<string>();
  c.records(item, 'entries', at, (entry, where) => {
    c.uniqueId(entry, 'id', where, entryIds);
    c.str(entry, 'text', where, { min: 1, max: Number.POSITIVE_INFINITY });
    c.present(entry, 'group', where);
    if (entry.group !== undefined) c.ref(entry.group, join(where, 'group'), groupIds, 'this item\'s groups');
  }, LIMITS.sort.entries);
}

/** The rules of `parseDiagram` in `islands/diagram.ts`, reported instead of silently dropped. */
function checkDiagram(c: Checker, item: Obj, at: string): void {
  const L = DIAGRAM_LIMITS;
  const shapeIds = new Set<string>();
  c.records(item, 'shapes', at, (shape, where) => {
    c.uniqueId(shape, 'id', where, shapeIds, { min: 1, max: 64 });
    c.oneOf(shape, 'kind', where, SHAPE_KINDS);
    c.num(shape, 'x', where, -L.coord, L.coord);
    c.num(shape, 'y', where, -L.coord, L.coord);
    c.num(shape, 'w', where, L.minW, L.maxSize);
    c.num(shape, 'h', where, L.minH, L.maxSize);
    c.str(shape, 'text', where, { min: 0, max: L.text });
    c.oneOf(shape, 'swatch', where, SWATCHES, true);
    for (const flag of ['dashed', 'bold', 'soft']) c.bool(shape, flag, where, true);
    c.oneOf(shape, 'align', where, ['center'], true);
    c.num(shape, 'size', where, 8, 96, true);
    c.num(shape, 'cols', where, 1, 8, true);
    c.num(shape, 'rows', where, 1, 12, true);
    c.texts(shape, 'cells', where, true);
    if (Array.isArray(shape.cells)) shape.cells.forEach((cell, index) => {
      if (typeof cell === 'string' && cell.length > L.text) c.add(join(join(where, 'cells'), index), 'too-long', `"cells" must be ${plural(L.text, 'character')} or fewer in each cell.`);
    });
  }, { min: 0, max: L.shapes });
  const linkIds = new Set<string>();
  c.records(item, 'links', at, (link, where) => {
    const linkId = c.uniqueId(link, 'id', where, linkIds);
    if (linkId !== undefined && shapeIds.has(linkId)) c.add(join(where, 'id'), 'duplicate-id', `The id "${linkId}" is already a shape's id.`);
    c.present(link, 'from', where);
    c.present(link, 'to', where);
    if (link.from !== undefined) c.ref(link.from, join(where, 'from'), shapeIds, 'this diagram\'s shapes');
    if (link.to !== undefined) c.ref(link.to, join(where, 'to'), shapeIds, 'this diagram\'s shapes');
    if (typeof link.from === 'string' && link.from === link.to) c.add(where, 'self-link', 'A link must join two different shapes.');
    c.oneOf(link, 'head', where, ['filled', 'open', 'none']);
    c.bool(link, 'dashed', where, true);
    c.oneOf(link, 'swatch', where, SWATCHES, true);
    c.oneOf(link, 'route', where, ['auto', 'straight'], true);
  }, { min: 0, max: L.links });
}

const COUNT = Number.MAX_SAFE_INTEGER;

/** A label card of the math board (`LabelCard` in `lib/math-board/problems.ts`). */
function checkLabelCard(c: Checker, item: Obj, at: string): void {
  const card = c.obj(item, 'label', at);
  if (!card) return;
  const where = join(at, 'label');
  c.str(card, 'tag', where);
  c.str(card, 'name', where);
  for (const key of ['sub', 'strength', 'note']) c.str(card, key, where, undefined, true);
}

/** A `{ n, d }` factor of two `{ value, unit }` quantities, both written as text. */
function checkFactor(c: Checker, obj: Obj, key: string, at: string): void {
  const factor = c.obj(obj, key, at);
  if (!factor) return;
  for (const part of ['n', 'd']) c.textFields(factor, part, join(at, key), ['value', 'unit']);
}

/** The 24-hour time at which a case or a chart is read. */
function checkNow(c: Checker, item: Obj, at: string): void {
  const now = c.str(item, 'now', at);
  if (now !== undefined && !CLOCK.test(now)) c.add(join(at, 'now'), 'bad-time', '"now" must be a 24-hour time such as 2045.');
}

/** The `order` of a case or a chart (`CaseOrder` in `lib/medkit/types.ts`). */
function checkOrder(c: Checker, item: Obj, at: string): void {
  const order = c.textFields(item, 'order', at, ['drug', 'doseText', 'route', 'frequency', 'indication', 'prescriber']);
  if (!order) return;
  const where = join(at, 'order');
  c.amount(order, 'dose', where, DOSE_UNITS);
  const scheduled = c.str(order, 'scheduled', where);
  if (scheduled !== undefined && !CLOCK.test(scheduled)) c.add(join(where, 'scheduled'), 'bad-time', '"scheduled" must be a 24-hour time such as 2100.');
  const site = c.str(order, 'site', where, undefined, true);
  if (site !== undefined && !SITE_IDS.includes(site)) {
    c.add(join(where, 'site'), 'unsupported-id', `"${site}" is not a body site this version knows.`, 'warning');
  }
}

/** A patient (`PatientBand`), its id aside. */
function checkPatient(c: Checker, patient: Obj, at: string): void {
  for (const key of ['name', 'dob', 'mrn']) c.str(patient, key, at);
  c.texts(patient, 'allergies', at);
  c.str(patient, 'room', at, undefined, true);
}

/** A drug label (`DrugLabelData`), its id aside. */
function checkDrugLabel(c: Checker, label: Obj, at: string): void {
  for (const key of ['generic', 'form', 'strength', 'route', 'contents', 'ndc', 'lot', 'exp', 'maker']) c.str(label, key, at);
  for (const key of ['strengthNote', 'storage']) c.str(label, key, at, undefined, true);
  c.oneOfEach(label, 'marks', at, LABEL_MARKS);
  c.oneOf(label, 'band', at, LABEL_BANDS);
  c.oneOf(label, 'container', at, CONTAINER_KINDS);
  c.amount(label, 'amount', at, DOSE_UNITS);
  c.amount(label, 'per', at, PER_UNITS);
}

/** The optional chart and drug label that the math pre-test draws. */
function checkChart(c: Checker, item: Obj, at: string): void {
  const chart = c.obj(item, 'chart', at, true);
  if (chart) {
    const where = join(at, 'chart');
    const patient = c.obj(chart, 'patient', where);
    if (patient) { c.str(patient, 'id', join(where, 'patient')); checkPatient(c, patient, join(where, 'patient')); }
    checkOrder(c, chart, where);
    checkNow(c, chart, where);
  }
  const label = c.obj(item, 'drugLabel', at, true);
  if (label) { c.str(label, 'id', join(at, 'drugLabel')); checkDrugLabel(c, label, join(at, 'drugLabel')); }
}

/** The working says the answer, so only a sample may have it filled in. */
function checkWorking(c: Checker, item: Obj, at: string, activity: ActivityId): void {
  const filled = (value: unknown): boolean => (Array.isArray(value) ? value.length > 0 : typeof value === 'string' && value.trim() !== '');
  const refuse = (where: string, field: string) => c.add(join(where, field), 'solution-not-allowed', `"${field}" shows how the answer is worked out, so only a sample set may have it filled in.`);
  for (const [field, empty] of Object.entries(MATH_WORKING[activity])) {
    const value = item[field];
    if (typeof empty === 'string' || Array.isArray(empty)) {
      if (filled(value)) refuse(at, field);
    } else if (record(value)) {
      for (const name of Object.keys(empty)) if (filled(value[name])) refuse(join(at, field), name);
    }
  }
}

/** The common fields, then the chosen activity's own fields (answers aside: those live in `solution{}`). */
function checkMath(c: Checker, item: Obj, at: string, context: SetContext): void {
  const activity = c.oneOf(item, 'activity', at, ACTIVITY_IDS);
  c.records(item, 'order', at, (row, where) => { c.str(row, 'k', where); c.str(row, 'v', where); c.bool(row, 'bold', where, true); });
  c.str(item, 'kicker', at);
  c.str(item, 'trail', at, undefined, true);
  checkChart(c, item, at);
  const progress = c.obj(item, 'progress', at, true);
  if (progress) {
    const where = join(at, 'progress');
    c.str(progress, 'word', where);
    c.num(progress, 'n', where, 0, COUNT);
    c.num(progress, 'total', where, 0, COUNT);
  }
  switch (activity) {
    case 'step-builder': {
      checkLabelCard(c, item, at);
      checkFactor(c, item, 'given', at);
      const trayIds = new Set<string>();
      c.records(item, 'tray', at, (entry, where) => { c.uniqueId(entry, 'id', where, trayIds); checkFactor(c, entry, 'factor', where); });
      c.str(item, 'unit', at);
      c.texts(item, 'units', at);
      c.oneOf(item, 'roundUnit', at, ROUND_UNITS);
      c.records(item, 'methods', at, (method, where) => { c.str(method, 'name', where); c.str(method, 'line', where); });
      break;
    }
    case 'measure-it':
      checkLabelCard(c, item, at);
      for (const key of ['alert', 'setup', 'idle']) c.str(item, key, at);
      c.num(item, 'startV', at, 0, COUNT);
      break;
    case 'pump':
      for (const key of ['volume', 'hours', 'dropFactor']) c.num(item, key, at, 0, COUNT);
      c.textFields(item, 'notes', at, ['pump', 'gravity', 'drop', 'bedside', 'checkLine', 'mathLine', 'gttLine']);
      break;
    case 'is-this-safe': {
      const patient = c.textFields(item, 'patient', at, ['name', 'tag']);
      if (patient) c.records(patient, 'cells', join(at, 'patient'), (cell, where) => { c.str(cell, 'k', where); c.str(cell, 'v', where); });
      const mar = c.textFields(item, 'mar', at, ['due', 'med', 'dose', 'route', 'freq']);
      if (mar) c.records(mar, 'slots', join(at, 'mar'), (slot, where) => { c.str(slot, 't', where); c.bool(slot, 'due', where); });
      for (const key of ['reference', 'referenceStrong', 'mathNote']) c.str(item, key, at);
      c.records(item, 'steps', at, (step, where) => { c.str(step, 't', where); c.str(step, 'm', where); });
      c.texts(item, 'options', at);
      break;
    }
    case 'quiz': {
      c.textFields(item, 'art', at, ['name', 'note']);
      c.texts(item, 'choices', at);
      // Crossed-out choices are counted against the choices only when there is a list of them to count.
      const count = Array.isArray(item.choices) ? item.choices.length : Number.POSITIVE_INFINITY;
      c.list(item, 'crossed', at)?.forEach((value, index) => {
        const where = join(join(at, 'crossed'), index);
        if (typeof value !== 'number' || !Number.isInteger(value)) c.add(where, 'wrong-type', 'Each entry must be a whole number.');
        else if (value < 0 || value >= count) c.add(where, 'out-of-range', 'Each entry must be the number of one of the choices.');
      });
      break;
    }
  }
  if (activity !== undefined && context.sample !== true) checkWorking(c, item, at, activity as ActivityId);
  c.solution(item, at, context.sample);
}

function checkCase(c: Checker, item: Obj, at: string, context: SetContext): void {
  // Case records are public samples only: a real case is never written to a file (section 3.3).
  if (context.sample !== true) c.add(at, 'sample-only', 'A case can only be in a sample set.');
  c.str(item, 'title', at, { min: 1, max: Number.POSITIVE_INFINITY });
  c.oneOf(item, 'caseKind', at, CASE_KINDS);
  checkNow(c, item, at);
  checkOrder(c, item, at);

  const patientIds = new Set<string>();
  c.records(item, 'patients', at, (patient, where) => {
    c.uniqueId(patient, 'id', where, patientIds);
    checkPatient(c, patient, where);
  });
  const labelIds = new Set<string>();
  c.records(item, 'labels', at, (label, where) => {
    c.uniqueId(label, 'id', where, labelIds);
    checkDrugLabel(c, label, where);
  });
  const rightIds = new Set<string>();
  c.records(item, 'rights', at, (right, where) => { c.uniqueId(right, 'id', where, rightIds); c.str(right, 'name', where); });
  c.present(item, 'patient', at);
  if (item.patient !== undefined) c.ref(item.patient, join(at, 'patient'), patientIds, 'this case\'s patients');

  const stepIds = new Set<string>();
  c.records(item, 'steps', at, (step, where) => {
    c.uniqueId(step, 'id', where, stepIds);
    const kind = c.oneOf(step, 'kind', where, CASE_STEP_KINDS);
    c.present(step, 'right', where);
    if (step.right !== undefined) c.ref(step.right, join(where, 'right'), rightIds, 'this case\'s rights');
    c.str(step, 'prompt', where);
    const unsupportedSyringe = (value: unknown, path: string) => {
      if (typeof value === 'string' && !SYRINGES.includes(value)) c.add(path, 'unsupported-id', `"${value}" is not a syringe this version knows.`, 'warning');
      else if (typeof value !== 'string') c.add(path, 'wrong-type', 'A syringe id must be text.');
    };
    const label = () => { c.present(step, 'label', where); if (step.label !== undefined) c.ref(step.label, join(where, 'label'), labelIds, 'this case\'s labels'); };
    switch (kind) {
      case 'pick-supply': c.refs(step, 'options', where, labelIds, 'this case\'s labels'); break;
      case 'pick-patient': c.refs(step, 'options', where, patientIds, 'this case\'s patients'); break;
      case 'check-label':
        label();
        c.int(step, 'check', where, 1, 3);
        c.str(step, 'moment', where);
        break;
      case 'count-tablets': {
        label();
        const pill = c.obj(step, 'pill', where);
        if (pill) {
          const pillAt = join(where, 'pill');
          c.oneOf(pill, 'shape', pillAt, PILL_SHAPES);
          c.oneOf(pill, 'color', pillAt, PILL_COLORS);
          c.oneOf(pill, 'color2', pillAt, PILL_COLORS, true);
          c.bool(pill, 'scored', pillAt);
          c.str(pill, 'imprint', pillAt, undefined, true);
        }
        c.bool(step, 'splittable', where);
        c.str(step, 'holdText', where);
        c.str(step, 'splitRefused', where);
        break;
      }
      case 'pick-time': {
        const clockIds = new Set<string>();
        c.records(step, 'clocks', where, (clock, clockAt) => {
          c.uniqueId(clock, 'id', clockAt, clockIds);
          c.int(clock, 'hour24', clockAt, 0, 23);
          c.int(clock, 'minute', clockAt, 0, 59);
          c.oneOf(clock, 'face', clockAt, CLOCK_FACES);
        });
        break;
      }
      case 'pick-site': c.oneOf(step, 'view', where, BODY_VIEWS); break;
      case 'draw-dose':
        label();
        c.present(step, 'syringe', where);
        if (step.syringe !== undefined) unsupportedSyringe(step.syringe, join(where, 'syringe'));
        break;
      case 'pick-syringe':
        c.list(step, 'options', where)?.forEach((value, index) => unsupportedSyringe(value, join(join(where, 'options'), index)));
        break;
      case 'pick-choice': {
        const optionIds = new Set<string>();
        c.records(step, 'options', where, (option, optionAt) => { c.uniqueId(option, 'id', optionAt, optionIds); c.str(option, 'text', optionAt); });
        break;
      }
    }
  });
  c.solution(item, at, context.sample);
}

/** Every picture in a note's document must come from this site, as the notebook's clip flow requires, and no link may run code. */
function checkDocAddresses(c: Checker, node: Obj, at: string): void {
  if (node.type === 'image') {
    const attrs = record(node.attrs) ? node.attrs : {};
    const where = join(join(at, 'attrs'), 'src');
    if (typeof attrs.src !== 'string') c.add(where, 'not-same-site', 'A picture must have a path on this site, starting with "/".');
    else c.sameSite(attrs.src, where);
  }
  if (Array.isArray(node.marks)) {
    node.marks.forEach((mark, index) => {
      const href = record(mark) && mark.type === 'link' && record(mark.attrs) ? mark.attrs.href : undefined;
      if (!isNoteLink(href)) {
        c.add(join(join(join(join(at, 'marks'), index), 'attrs'), 'href'), 'bad-value', 'A link in a note must be an address that cannot run code.');
      }
    });
  }
  if (Array.isArray(node.content)) {
    node.content.forEach((child, index) => {
      if (record(child)) checkDocAddresses(c, child, join(join(at, 'content'), index));
    });
  }
}

function checkNote(c: Checker, item: Obj, at: string, id: string | undefined, context: SetContext): void {
  c.str(item, 'title', at, LIMITS.note.title);
  const doc = c.present(item, 'doc', at);
  if (doc !== undefined && doc !== null) {
    if (!(record(doc) && doc.type === 'doc')) c.add(join(at, 'doc'), 'bad-value', '"doc" must be a notebook document (type "doc") or null.');
    else {
      const reason = notebookDocProblem(doc);
      if (reason !== undefined) c.add(join(at, 'doc'), 'bad-value', `"doc" is not a document the notebook can open: ${reason}`);
      else checkDocAddresses(c, doc, join(at, 'doc'));
    }
  }
  const courseId = c.oneOf(item, 'courseId', at, COURSE_IDS);
  const parentId = c.str(item, 'parentId', at, undefined, true);
  if (parentId !== undefined) {
    const parent = parentId === id ? undefined : context.notes.get(parentId);
    if (!parent) c.add(join(at, 'parentId'), 'unresolved-reference', `"${parentId}" is not another note in this set.`);
    else {
      if (parent.parentId !== undefined) c.add(join(at, 'parentId'), 'nested-note', 'A note can only sit under a top-level note.');
      if (courseId !== undefined && parent.courseId !== courseId) c.add(join(at, 'courseId'), 'course-mismatch', 'A note must be in the same course as the note it sits under.');
    }
  }
  const trashed = c.bool(item, 'trashed', at, true);
  c.time(item, 'trashedAt', at, true);
  if (item.trashedAt !== undefined && trashed !== true) c.add(join(at, 'trashedAt'), 'trashed-at-without-trash', '"trashedAt" is only for a note in the Trash.');
  const provenance = c.obj(item, 'provenance', at, true);
  if (provenance) {
    const where = join(at, 'provenance');
    c.sameSite(c.str(provenance, 'path', where), join(where, 'path'));
    c.str(provenance, 'title', where);
  }
}
