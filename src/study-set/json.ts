/**
 * The study-set file (`.cueory.json`): canonical writing, tolerant reading and version migrations
 * (docs/proposals/one-study-app.md, sections 3.2 and 3.6). `parse(serialize(set))` gives back `canonicalize(set)`.
 *
 * Canonical means: a fixed key order, NFC and LF in the text people read, lists in file order and ids as they were.
 * Nothing is dropped. A field of the set or of an item that this version does not know moves into its `ext`. An unknown
 * field deeper inside, and an item of an unknown kind, stay exactly where and as they were. One thing does go: whatever a
 * picture inside the set carries besides the picture, such as where a photo was taken (`picture.ts`).
 */
import { cleanPicture, isEmbedded } from './picture';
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

/** Which fields hold text people read. Every other string (an id, an address, a unit, an unknown field) is copied as it is. */
type TextMap = 'text' | readonly [TextMap] | { readonly [field: string]: TextMap };
const texts = (...fields: string[]): Record<string, TextMap> => Object.fromEntries(fields.map((field) => [field, 'text']));
const ROWS: TextMap = [texts('k', 'v')];
/** A notebook document: the text of every node, at any depth. */
const DOC: Record<string, TextMap> = texts('text');
DOC.content = [DOC];

const SET_TEXT: TextMap = {
  ...texts('title', 'description'), author: texts('name'), scope: { objectives: ['text'] }, tags: ['text'],
  sources: [texts('title', 'license')], assets: [texts('alt', 'credit')],
};
const ITEM_TEXT = { ...texts('hint'), tags: ['text'], scope: { objectives: ['text'] } } as const satisfies TextMap;
const KIND_TEXT: Record<ItemKind, { readonly [field: string]: TextMap }> = {
  term: texts('front', 'back', 'blank'),
  // "*" stands for every key: these are keyed by choice id.
  mcq: { ...texts('stem', 'rationale'), choices: [texts('text')], choiceRationales: { '*': 'text' } },
  cloze: { ...texts('text'), distractors: ['text'] },
  occlusion: { masks: [texts('answer')], texts: [texts('text')] },
  sort: { groups: [texts('name')], entries: [texts('text')] },
  diagram: { shapes: [{ ...texts('text'), cells: ['text'] }] },
  // Units and factor values are left alone: the engine compares them with each other.
  math: {
    ...texts('kicker', 'trail', 'alert', 'setup', 'idle', 'reference', 'referenceStrong', 'mathNote'),
    order: ROWS, progress: texts('word'), label: texts('tag', 'name', 'sub', 'strength', 'note'), methods: [texts('name', 'line')],
    notes: texts('pump', 'gravity', 'drop', 'bedside', 'checkLine', 'mathLine', 'gttLine'),
    patient: { ...texts('name', 'tag'), cells: ROWS }, mar: { ...texts('due', 'med', 'dose', 'route', 'freq'), slots: [texts('t')] },
    steps: [texts('t', 'm')], options: ['text'], art: texts('name', 'note'), choices: ['text'],
    solution: { ...texts('feedRight', 'feedWrong'), why: ['text'] },
  },
  case: {
    ...texts('title'), order: texts('drug', 'doseText', 'route', 'frequency', 'indication', 'prescriber'),
    patients: [{ ...texts('name', 'room'), allergies: ['text'] }],
    labels: [texts('generic', 'form', 'strength', 'strengthNote', 'route', 'contents', 'storage', 'maker')], rights: [texts('name')],
    steps: [{ ...texts('title', 'prompt', 'feedRight', 'feedWrong', 'holdText', 'splitRefused', 'moment'), options: [texts('text')] }],
  },
  note: { ...texts('title'), doc: DOC, provenance: texts('title') },
};

const isKnownKind = (kind: unknown): kind is ItemKind => (ITEM_KINDS as readonly unknown[]).includes(kind);

/** LF line ends and NFC letters. A few letters get longer in NFC: those stay, so text never grows past its limit. */
function cleanText(value: string): string {
  const cleaned = value.replace(/\r\n?/g, '\n').normalize('NFC');
  return cleaned.length > value.length ? value : cleaned;
}

function byKey(a: string, b: string): number {
  const rankA = KEY_RANK.get(a) ?? KEY_ORDER.length;
  const rankB = KEY_RANK.get(b) ?? KEY_ORDER.length;
  if (rankA !== rankB) return rankA - rankB;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The map for one field, or undefined when its strings are not text. */
function fieldMap(map: TextMap | undefined, field: string): TextMap | undefined {
  if (typeof map !== 'object' || Array.isArray(map)) return undefined;
  const fields = map as { readonly [field: string]: TextMap };
  return Object.hasOwn(fields, field) ? fields[field] : fields['*'];
}

/**
 * A copy with sorted keys and without `undefined`, with the text named in `map` cleaned. `Object.fromEntries` defines
 * each key as the object's own, so a file with a "__proto__" key cannot change a prototype.
 */
function copy(value: unknown, map?: TextMap): unknown {
  if (typeof value === 'string') return map === 'text' ? cleanText(value) : value;
  // JSON has no negative zero.
  if (value === 0) return 0;
  if (Array.isArray(value)) return value.map((entry) => copy(entry, Array.isArray(map) ? map[0] : undefined));
  if (!record(value)) return value;
  return Object.fromEntries(
    Object.keys(value).filter((name) => value[name] !== undefined).sort(byKey).map((name) => [name, copy(value[name], fieldMap(map, name))]),
  );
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

function withExtLast(obj: Obj, map?: TextMap): Obj {
  const { ext, ...rest } = obj;
  const out = copy(rest, map) as Obj;
  return ext === undefined ? out : { ...out, ext: copy(ext) };
}

/** Cleaning can join the end of `blank` to an accent that follows it in `back`. Then both stay as they were written. */
function blankIsLost(item: Obj): boolean {
  const { back, blank } = item;
  return typeof back === 'string' && typeof blank === 'string' && back.includes(blank) && !cleanText(back).includes(cleanText(blank));
}

function canonicalItem(item: unknown): unknown {
  if (!record(item)) return copy(item);
  if (!isKnownKind(item.kind)) return withExtLast(item);
  const own = KIND_FIELDS[item.kind];
  const map = item.kind === 'term' && blankIsLost(item) ? texts('front') : KIND_TEXT[item.kind];
  return withExtLast(own ? adoptUnknown(item, [...ITEM_FIELDS, ...own]) : item, { ...ITEM_TEXT, ...map });
}

/** Cleans the pictures inside a set and returns the paths of those that lost a color profile. One that cannot be read stays: the validator refuses it. */
function cleanPictures(assets: unknown): string[] {
  if (!Array.isArray(assets)) return [];
  return assets.flatMap((asset: unknown, index) => {
    if (!record(asset) || !isEmbedded(asset.path)) return [];
    const clean = cleanPicture(asset.path);
    if (clean) asset.path = clean.path;
    return clean?.otherColors ? [`assets[${index}].path`] : [];
  });
}

/** Works on anything that looks like a set, so a damaged file still reaches the validator. */
function canonicalObject(set: Obj, recolored: string[] = []): Obj {
  const { items, ext, ...rest } = adoptUnknown(set, SET_FIELDS);
  const out = copy(rest, SET_TEXT) as Obj;
  for (const path of cleanPictures(out.assets)) recolored.push(path);
  if (items !== undefined) out.items = Array.isArray(items) ? items.map(canonicalItem) : copy(items);
  if (ext !== undefined) out.ext = copy(ext);
  return out;
}

/** The one canonical form of a set. The set passed in is not changed. */
export function canonicalize(set: StudySet): StudySet {
  return canonicalObject(set as unknown as Obj) as unknown as StudySet;
}

const tooLarge = (text: string): boolean =>
  // A character is at most three bytes in UTF-8, so most files need no exact count.
  text.length * 3 > MAX_FILE_BYTES && new TextEncoder().encode(text).length > MAX_FILE_BYTES;

/**
 * The set as file text. The same set always gives the same text, whatever order its keys were added in. A set that would
 * be too large to open again with its line breaks and spaces is written without them. A set can still be too large or too
 * deeply nested for a file: before saying it is saved, check that `parse` opens the text.
 */
export function serialize(set: StudySet): string {
  const canonical = canonicalize(set);
  const text = `${JSON.stringify(canonical, null, 2)}\n`;
  return tooLarge(text) ? JSON.stringify(canonical) : text;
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
  code: ProblemCode | 'too-large' | 'not-json' | 'newer-version' | 'color-profile-removed';
}

export type ParseResult =
  /** `problems` holds warnings only. */
  | { ok: true; set: StudySet; problems: ParseProblem[] }
  | { ok: false; problems: ParseProblem[] };

const refuse = (code: ParseProblem['code'], message: string, path = ''): ParseResult =>
  ({ ok: false, problems: [{ path, code, message, level: 'error' }] });

/** Far deeper than any real set, and shallow enough that every reader and `structuredClone` can walk it. */
const MAX_DEPTH = 200;
const TOO_DEEP = 'This file is damaged or too deeply nested to read.';

/** What is wrong with the data anywhere in it, known field or not. It uses no recursion, so depth cannot make it fail. */
function look(data: Obj): { tooDeep: boolean; tooLargeNumber: boolean } {
  let level: unknown[] = [data];
  let tooLargeNumber = false;
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > MAX_DEPTH) return { tooDeep: true, tooLargeNumber };
    // JSON.parse reads a number like 1e999 as Infinity, which JSON cannot write.
    tooLargeNumber ||= level.some((value) => value === Infinity || value === -Infinity);
    level = level.flatMap((value) => (typeof value === 'object' && value !== null ? Object.values(value) : []));
  }
  return { tooDeep: false, tooLargeNumber };
}

/** Reads file text. It never throws: a file that cannot be used comes back with every reason why. */
export function parse(source: string): ParseResult {
  if (tooLarge(source)) {
    return refuse('too-large', 'This file is larger than 8 MB.');
  }
  let data: unknown;
  try {
    data = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    return refuse('not-json', 'This file is not readable JSON.');
  }
  if (!record(data)) return refuse('not-object', 'A study set must be a JSON object.');
  const { tooDeep, tooLargeNumber } = look(data);
  if (tooDeep) return refuse('not-json', TOO_DEEP);
  if (data.format !== FORMAT) return refuse('wrong-format', `This is not a Cueory study set ("format" must be "${FORMAT}").`, 'format');
  const { version } = data;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return refuse('unsupported-version', '"version" must be a whole number, 1 or higher.', 'version');
  }
  if (version > VERSION) {
    return refuse('newer-version', 'This study set was made by a newer version of Cueory. Reload the page, then open it again.', 'version');
  }
  try {
    const recolored: string[] = [];
    const set = canonicalObject(migrate(data), recolored);
    // An unknown field moves one level down, into `ext`: what opens here must open again after a save.
    if (look(set).tooDeep) return refuse('not-json', TOO_DEEP);
    const problems: ParseProblem[] = validate(set);
    if (problems.some((problem) => problem.level === 'error')) return { ok: false, problems };
    // Said last, because the validator names the field when it knows it.
    if (tooLargeNumber) return refuse('not-json', 'This file has a number that is too large to keep.');
    for (const path of recolored) {
      problems.push({ path, code: 'color-profile-removed', message: 'The color profile of this picture was removed, so its colors may look a little different.', level: 'warning' });
    }
    return { ok: true, set: set as unknown as StudySet, problems };
  } catch {
    return refuse('not-json', TOO_DEEP);
  }
}
