/**
 * The study-set file (`.cueory.json`): canonical writing, tolerant reading and version migrations
 * (docs/proposals/one-study-app.md, sections 3.2 and 3.6). `parse(serialize(set))` gives back `canonicalize(set)`.
 *
 * Canonical means: a fixed key order, NFC text, LF line ends, lists in file order and ids as they were. Nothing is
 * dropped. A field this version does not know moves into the nearest `ext` (the item's or the set's), and an item of an
 * unknown kind stays exactly as it was.
 */
import { FORMAT, ITEM_KINDS, VERSION, type ItemKind, type StudySet } from './types';
import { validate, type Problem, type ProblemCode } from './validate';

type Obj = Record<string, unknown>;

export const FILE_EXTENSION = '.cueory.json';
/** The largest JSON file that is read (section 3.7). */
export const MAX_FILE_BYTES = 8 * 1024 * 1024;

const record = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Known keys come first, in this order; any other key follows in alphabetical order. */
const KEY_ORDER = [
  'format', 'version', 'type', 'id', 'kind', 'activity', 'title', 'description', 'language', 'status', 'created', 'updated',
  'author', 'name', 'origin', 'sample', 'scope', 'course', 'module', 'objectives', 'tags', 'sourceIds', 'hint', 'derivedFrom',
  'front', 'back', 'blank', 'stem', 'answerType', 'text', 'choices', 'answer', 'rationale', 'choiceRationales', 'distractors',
  'image', 'asset', 'mode', 'shape', 'x', 'y', 'w', 'h', 'points', 'masks', 'texts', 'groups', 'entries', 'shapes', 'links',
  'caseKind', 'now', 'patient', 'order', 'patients', 'labels', 'rights', 'steps', 'solution',
  'courseId', 'parentId', 'trashed', 'trashedAt', 'provenance', 'doc', 'sources', 'assets', 'items',
];
const KEY_RANK = new Map(KEY_ORDER.map((key, index) => [key, index]));

const SET_FIELDS = [
  'format', 'version', 'id', 'title', 'description', 'language', 'created', 'updated', 'author', 'sample', 'scope', 'tags',
  'sources', 'assets', 'items', 'ext',
];
const ITEM_FIELDS = ['id', 'kind', 'status', 'tags', 'scope', 'sourceIds', 'hint', 'created', 'updated', 'derivedFrom', 'ext'];
/**
 * Each kind's own fields. `math` has no list because its fields depend on the activity: they all stay on the item, where
 * the validator can see an answer that sits outside `solution`.
 */
const KIND_FIELDS: Record<ItemKind, readonly string[] | null> = {
  term: ['front', 'back', 'blank', 'image'],
  mcq: ['stem', 'answerType', 'choices', 'answer', 'rationale', 'choiceRationales', 'image'],
  cloze: ['text', 'distractors'],
  occlusion: ['asset', 'masks', 'texts', 'mode'],
  sort: ['groups', 'entries'],
  diagram: ['shapes', 'links'],
  math: null,
  case: ['title', 'caseKind', 'now', 'patient', 'order', 'patients', 'labels', 'rights', 'steps', 'solution'],
  note: ['title', 'doc', 'courseId', 'parentId', 'trashed', 'trashedAt', 'provenance'],
};

const isKnownKind = (kind: unknown): kind is ItemKind => (ITEM_KINDS as readonly unknown[]).includes(kind);
const cleanText = (value: string): string => value.replace(/\r\n?/g, '\n').normalize('NFC');
/** Addresses, not prose: another spelling of the same letters can be another file. */
const ADDRESS_KEYS: ReadonlySet<string> = new Set(['path', 'url', 'src', 'href']);

function byKey(a: string, b: string): number {
  const rankA = KEY_RANK.get(a) ?? KEY_ORDER.length;
  const rankB = KEY_RANK.get(b) ?? KEY_ORDER.length;
  if (rankA !== rankB) return rankA - rankB;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * A copy with sorted keys and without `undefined`, with every string passed through `text`. `Object.fromEntries` defines
 * each key as the object's own, so a file with a "__proto__" key cannot change a prototype.
 */
function copy(value: unknown, text: (value: string) => string, key = ''): unknown {
  if (typeof value === 'string') return ADDRESS_KEYS.has(key) ? value : text(value);
  // JSON has no negative zero.
  if (value === 0) return 0;
  if (Array.isArray(value)) return value.map((entry) => copy(entry, text, key));
  if (!record(value)) return value;
  return Object.fromEntries(
    Object.keys(value).filter((name) => value[name] !== undefined).sort(byKey).map((name) => [name, copy(value[name], text, name)]),
  );
}
const asIs = (value: string): string => value;

/** Ids that cleaning would change. They, and every reference to them, are left alone so two ids can never become one. */
function unusualIds(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const entry of value) unusualIds(entry, found);
  else if (record(value)) {
    if (typeof value.id === 'string' && cleanText(value.id) !== value.id) found.add(value.id);
    for (const key of Object.keys(value)) unusualIds(value[key], found);
  }
  return found;
}

/**
 * Moves the fields that are not in `known` into `ext`. A name `ext` already uses for something else gets a number
 * ("color-2"), so neither value is lost. When `ext` is not an object the fields stay put and the validator reports `ext`.
 */
function adoptUnknown(obj: Obj, known: readonly string[]): Obj {
  const unknown = Object.keys(obj).filter((key) => obj[key] !== undefined && !known.includes(key)).sort(byKey);
  if (unknown.length === 0 || (obj.ext !== undefined && !record(obj.ext))) return obj;
  const ext = new Map(Object.entries((obj.ext as Obj | undefined) ?? {}));
  for (const key of unknown) {
    let name = key;
    for (let n = 2; ext.has(name); n += 1) name = `${key}-${n}`;
    ext.set(name, obj[key]);
  }
  const kept = Object.entries(obj).filter(([key]) => known.includes(key) && key !== 'ext');
  return Object.fromEntries([...kept, ['ext', Object.fromEntries(ext)]]);
}

function withExtLast(obj: Obj, text: (value: string) => string): Obj {
  const { ext, ...rest } = obj;
  const out = copy(rest, text) as Obj;
  return ext === undefined ? out : { ...out, ext: copy(ext, asIs) };
}

function canonicalItem(item: unknown, text: (value: string) => string): unknown {
  if (!record(item)) return copy(item, asIs);
  if (!isKnownKind(item.kind)) return withExtLast(item, asIs);
  const own = KIND_FIELDS[item.kind];
  return withExtLast(own ? adoptUnknown(item, [...ITEM_FIELDS, ...own]) : item, text);
}

/** Works on anything that looks like a set, so a damaged file still reaches the validator. */
function canonicalObject(set: Obj): Obj {
  const adopted = adoptUnknown(set, SET_FIELDS);
  const ids = unusualIds(adopted);
  const text = (value: string): string => (ids.has(value) ? value : cleanText(value));
  const { items, ext, ...rest } = adopted;
  const out = copy(rest, text) as Obj;
  if (items !== undefined) out.items = Array.isArray(items) ? items.map((item) => canonicalItem(item, text)) : copy(items, asIs);
  if (ext !== undefined) out.ext = copy(ext, asIs);
  return out;
}

/** The one canonical form of a set. The set passed in is not changed. */
export function canonicalize(set: StudySet): StudySet {
  return canonicalObject(set as unknown as Obj) as unknown as StudySet;
}

/** The set as file text. The same set always gives the same text, whatever order its keys were added in. */
export function serialize(set: StudySet): string {
  return `${JSON.stringify(canonicalize(set), null, 2)}\n`;
}

/** Turns a file of version `n` into version `n + 1`. A pure function: it returns a new object. */
export type Migration = (set: Obj) => Obj;
/** Keyed by the version each one reads. Empty while version 1 is the only version. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

/** Runs every migration from the file's version up to `target`. Throws when a step is missing. */
export function migrate(set: Obj, migrations: Readonly<Record<number, Migration>> = MIGRATIONS, target: number = VERSION): Obj {
  let current = set;
  for (let version = Number(set.version); version < target; version += 1) {
    const step = migrations[version];
    if (!step) throw new Error(`There is no migration from version ${version}.`);
    current = { ...step(current), version: version + 1 };
  }
  return current;
}

export interface ParseProblem extends Omit<Problem, 'code'> {
  code: ProblemCode | 'too-large' | 'not-json' | 'newer-version';
}

export type ParseResult =
  /** `problems` holds warnings only. */
  | { ok: true; set: StudySet; problems: ParseProblem[] }
  | { ok: false; problems: ParseProblem[] };

const refuse = (code: ParseProblem['code'], message: string, path = ''): ParseResult =>
  ({ ok: false, problems: [{ path, code, message, level: 'error' }] });

/** Reads file text. It never throws: a file that cannot be used comes back with every reason why. */
export function parse(source: string): ParseResult {
  // A character is at most three bytes in UTF-8, so most files need no exact count.
  if (source.length * 3 > MAX_FILE_BYTES && new TextEncoder().encode(source).length > MAX_FILE_BYTES) {
    return refuse('too-large', 'This file is larger than 8 MB.');
  }
  let data: unknown;
  try {
    data = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    return refuse('not-json', 'This file is not readable JSON.');
  }
  if (!record(data)) return refuse('not-object', 'A study set must be a JSON object.');
  if (data.format !== FORMAT) return refuse('wrong-format', `This is not a Cueory study set ("format" must be "${FORMAT}").`, 'format');
  const { version } = data;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return refuse('unsupported-version', '"version" must be a whole number, 1 or higher.', 'version');
  }
  if (version > VERSION) {
    return refuse('newer-version', 'This study set was made by a newer version of Cueory. Reload the page, then open it again.', 'version');
  }
  try {
    const set = canonicalObject(migrate(data));
    const problems = validate(set);
    return problems.some((problem) => problem.level === 'error')
      ? { ok: false, problems }
      : { ok: true, set: set as unknown as StudySet, problems };
  } catch {
    // Reached by a file nested so deeply that walking through it runs out of stack.
    return refuse('not-json', 'This file is damaged or too deeply nested to read.');
  }
}
