/**
 * Damaged and hostile study-set files: each is refused with a plain problem, and nothing in the reader, the validator or
 * an adapter ever throws on one. Every set here is built from the labeled samples in content/ or from everyday words, and
 * nothing is random, so a failure always names the same case.
 */
import { afterEach, describe, expect, it } from 'vitest';
import mathCases from '../../content/samples/math-cases.json';
import mathPractice from '../../content/samples/math-practice.json';
import type { PracticeSamples } from '../../src/lib/math-board/problems';
import { casesToSet, setToCaseFile, setToCases } from '../../src/study-set/adapters/cases';
import { setToFillInFile, setToFillInItems, setToLines } from '../../src/study-set/adapters/fill-in';
import { setToCardFile, setToDeck } from '../../src/study-set/adapters/flashcards';
import { practiceToSet, setToPractice, setToProblems, withoutWorking } from '../../src/study-set/adapters/math';
import { setToBackup, setToPages } from '../../src/study-set/adapters/notebook';
import { setToOrganizer, setToOrganizerFile } from '../../src/study-set/adapters/organizer';
import { setToQuiz } from '../../src/study-set/adapters/practice-quiz';
import { setToQuestionFile, setToSampleQuestions } from '../../src/study-set/adapters/questions';
import { MAX_FILE_BYTES, parse, serialize, type ParseResult } from '../../src/study-set/json';
import { CASE_STEP_ANSWER_FIELDS, MATH_ANSWER_FIELDS, type StudySet } from '../../src/study-set/types';
import { validate } from '../../src/study-set/validate';

type Obj = Record<string, any>;
type Path = Array<string | number>;

const T = '2026-12-18T17:00:00Z';
const PROTO_KEYS = ['__proto__', 'constructor', 'prototype'];
/** Through text, so a "__proto__" key stays an ordinary key of the copy. */
const clone = <V>(value: V): V => JSON.parse(JSON.stringify(value)) as V;
const record = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Sets a key as the object's own, which plain assignment does not do for "__proto__". */
function own<V extends object>(obj: V, key: string | number, value: unknown): V {
  return Object.defineProperty(obj, key, { value, enumerable: true, configurable: true, writable: true });
}
const at = (root: unknown, path: Path): any => path.reduce<any>((value, key) => value[key], root);
/** The path as the validator writes it, for example `items[0].choices[1].id`. */
const written = (path: Path): string => path.reduce<string>((text, key) => (typeof key === 'number' ? `${text}[${key}]` : text ? `${text}.${key}` : key), '');
const base = (id: string, kind: string): Obj => ({ id, kind, status: 'sample', tags: ['food'], sourceIds: ['s1'], hint: 'think', created: T, updated: T });

/* ---- one valid sample set of each item kind ---- */

function setOf(items: Obj[], more: Obj = {}): Obj {
  return clone({
    format: 'cueory-study-set', version: 1, id: 'set-hostile-test', title: 'Foods', description: 'Everyday foods', language: 'en',
    created: T, updated: T, author: { name: 'Sam', origin: 'cueory-sample' }, sample: true,
    scope: { course: 'fundamentals', module: 'one', objectives: ['sort foods'] }, tags: ['food'],
    sources: [{ id: 's1', title: 'A book', url: 'https://example.org/book', license: 'CC BY 4.0' }],
    assets: [{ id: 'img1', kind: 'image', path: '/learn/apple.svg', alt: 'An apple', width: 100, height: 80, credit: 'Sam' }],
    items, ...more,
  });
}

const text = (value: string, more: Obj = {}): Obj => ({ type: 'text', text: value, ...more });
const CARD = { ...base('one', 'term'), front: 'A red fruit', back: 'apple', blank: 'apple', image: 'img1' };
const CARD_EXT = { cardFile: { id: 'cards', lesson: 'foods', status: 'sample' }, flashcards: { nextId: 9, title: '' } };
const QUESTION = {
  ...base('one', 'mcq'), stem: 'Which is a fruit?', answerType: 'single', choices: [{ id: 'a', text: 'apple' }, { id: 'b', text: 'bread' }], answer: ['a'],
  rationale: 'Apples grow on trees.', choiceRationales: { a: 'Right.', b: 'Baked.' }, image: 'img1',
};
const QUESTION_EXT = { questionFile: { id: 'questions', lesson: 'foods' }, practiceQuiz: { title: '' } };
const SORT = {
  ...base('sort-1', 'sort'), groups: [{ id: 'fruit', name: 'Fruit' }, { id: 'bread', name: 'Bread' }],
  entries: [['apple', 'fruit'], ['pear', 'fruit'], ['roll', 'bread'], ['bagel', 'bread']].map(([id, group]) => ({ id, text: id, group })),
};
const caseSet = casesToSet(mathCases as unknown as Parameters<typeof casesToSet>[0], T);
const mathSet = practiceToSet(mathPractice as unknown as PracticeSamples, T);
/** The record of the case file. Its spare labels and patients are cut to one each: more of them only cost time. */
const caseExt = (item: Obj): Obj => {
  const { labelIds, patientIds, otherLabels, otherPatients, ...about } = caseSet.ext!.mathCases as Obj;
  // One of the three samples is enough to damage it in.
  return item.caseKind === 'injection' ? { mathCases: { ...about, labelIds: labelIds.slice(0, 2), patientIds: patientIds.slice(0, 2), otherLabels: otherLabels.slice(0, 1), otherPatients: otherPatients.slice(0, 1) } } : { mathCases: {} };
};
/** The first sample case of each kind. Together they use every kind of step. */
const CASES = ['injection', 'oral', 'three-checks'].map((kind) => caseSet.items.find((item) => (item as Obj).caseKind === kind)! as unknown as Obj);

const BUILD: Record<string, () => Obj> = {
  term: () => setOf([CARD], { ext: CARD_EXT }),
  mcq: () => setOf([QUESTION], { ext: QUESTION_EXT }),
  // A lesson's card file and questions file hold no pictures.
  'term: no picture': () => setOf([{ ...CARD, image: undefined }], { ext: CARD_EXT }),
  'mcq: no picture': () => setOf([{ ...QUESTION, image: undefined }], { ext: QUESTION_EXT }),
  cloze: () => setOf([{ ...base('one', 'cloze'), text: 'An [[apple]] is a fruit.', distractors: ['roll', 'bagel'] }], {
    ext: { fillInFile: { id: 'fill', lesson: 'foods' }, fillIn: { title: '', otherLines: [{ at: 0, id: 'head', segs: [{ kind: 'text', text: 'Foods' }, { kind: 'blank', word: '', alts: ['x'] }] }] } },
  }),
  occlusion: () => setOf([{
    ...base('one', 'occlusion'), asset: 'img1', mode: 'all',
    masks: ['m1', 'm2'].map((id) => ({ id, shape: 'polygon', x: 0.1, y: 0.1, w: 0.2, h: 0.2, points: [{ x: 0, y: 1 }], group: 'g', answer: 'stem' })),
    texts: ['t1', 't2'].map((id) => ({ id, x: 0, y: 0, w: 1, h: 0.1, text: 'leaf' })),
  }]),
  sort: () => setOf([SORT], { ext: { organizerFile: { id: 'sort-1', lesson: 'foods' } } }),
  diagram: () => setOf([{
    ...base('one', 'diagram'),
    shapes: ['n1', 'n2'].map((id) => ({ id, kind: 'box', x: 0, y: 0, w: 120, h: 60, text: 'apple', dashed: true, bold: true, soft: false, align: 'center', size: 12, cols: 2, rows: 2, cells: ['a'] })),
    links: ['l1', 'l2'].map((id) => ({ id, from: 'n1', to: 'n2', head: 'filled', dashed: false, route: 'auto' })),
  }]),
  ...Object.fromEntries((mathSet.items as unknown as Obj[]).map((item) => {
    // A practice file of this one activity, so the one problem fills it.
    const about = mathSet.ext!.mathPractice as Obj;
    const ext = { mathPractice: { ...about, activities: { [item.activity]: about.activities[item.activity] } } };
    return [`math: ${item.activity}`, () => clone({ ...mathSet, items: [item], ext }) as Obj];
  })),
  ...Object.fromEntries(CASES.map((item) => [`case: ${item.caseKind}`, () => clone({ ...caseSet, items: [item], ext: caseExt(item) }) as Obj])),
  note: () => setOf([
    {
      ...base('one', 'note'), title: 'Foods', courseId: 'fundamentals',
      doc: { type: 'doc', content: [
        { type: 'paragraph', content: [text('apple', { marks: [{ type: 'bold' }] })] }, { type: 'image', attrs: { src: '/learn/apple.svg', alt: 'An apple' } },
        { type: 'toggle', content: [{ type: 'toggleSummary' }, { type: 'toggleBody', content: [{ type: 'paragraph' }] }] },
      ] },
    },
    { ...base('two', 'note'), title: 'Bread', courseId: 'fundamentals', doc: null, parentId: 'one', trashed: true, trashedAt: T, provenance: { path: '/learn/', title: 'Learn' } },
  ], { ext: { notebookBackup: { version: 1, exportedAt: T } } }),
};
const KINDS = Object.keys(BUILD);
/** Each sample as text, so every test starts from a fresh copy. */
const SAMPLES: Record<string, () => Obj> = Object.fromEntries(KINDS.map((kind) => {
  const source = JSON.stringify(BUILD[kind]!());
  return [kind, () => JSON.parse(source) as Obj];
}));

/* ---- what every file is put through ---- */

/** Every set -> tool function: the items it used, and those it says it left out. A file export may be null. */
const TOOLS: Record<string, (set: StudySet) => { used: string[]; skipped: string[] } | null> = {
  setToDeck: (set) => { const { deck, skipped } = setToDeck(set); return { used: set.items.some((item) => item.kind === 'term') ? deck.cards.map(({ id }) => id) : [], skipped }; },
  setToCardFile: (set) => { const out = setToCardFile(set); return out && { used: out.file.cards.map(({ id }) => id), skipped: out.skipped }; },
  setToLines: (set) => {
    // The set's own other lines come back too: only the items' lines are counted.
    const { lines, skipped, damaged } = setToLines(set); const ids = new Set(set.items.map(({ id }) => id));
    // Every saved other line is a line too, or is named: as damaged, or as one there was no room for.
    const saved = record(set.ext?.fillIn) ? set.ext.fillIn.otherLines : undefined;
    const others = Array.isArray(saved) ? saved.length : saved === undefined ? 0 : 1;
    if (lines.length + skipped.length + damaged.length !== set.items.length + others) expect.fail(`setToLines lost a saved line: ${JSON.stringify([saved, lines, skipped, damaged])}`);
    if (new Set(lines.map(({ id }) => id)).size !== lines.length) expect.fail(`setToLines gave two lines one id: ${JSON.stringify(lines)}`);
    return { used: lines.map(({ id }) => id).filter((id) => ids.has(id)), skipped };
  },
  setToFillInItems: (set) => { const { items, skipped } = setToFillInItems(set); return { used: items.map(({ id }) => id), skipped }; },
  setToFillInFile: (set) => { const out = setToFillInFile(set); return out && { used: out.file.items.map(({ id }) => id), skipped: out.skipped }; },
  setToQuiz: (set) => { const { quiz, skipped } = setToQuiz(set); return { used: quiz.questions.map(({ id }) => id), skipped }; },
  setToSampleQuestions: (set) => { const { items, skipped } = setToSampleQuestions(set); return { used: items.map(({ id }) => id), skipped }; },
  setToQuestionFile: (set) => { const out = setToQuestionFile(set); return out && { used: out.file.items.map(({ id }) => id), skipped: out.skipped }; },
  setToOrganizer: (set) => { const { sorts, skipped } = setToOrganizer(set); return { used: sorts.map(({ id }) => id), skipped }; },
  setToOrganizerFile: (set) => { const out = setToOrganizerFile(set); return out && { used: [out.file.id], skipped: out.skipped }; },
  setToCases: (set) => { const { cases, skipped } = setToCases(set); return { used: cases.map(({ study }) => study.id), skipped }; },
  setToCaseFile: (set) => { const out = setToCaseFile(set); return out && { used: out.file.cases.map(({ id }) => id), skipped: out.skipped }; },
  setToProblems: (set) => { const { problems, skipped } = setToProblems(set); return { used: problems.map(({ id }) => id), skipped }; },
  setToPractice: (set) => { const out = setToPractice(set); return out && { used: Object.values(out.file.problems).map(({ id }) => id), skipped: out.skipped }; },
  setToPages: (set) => { const { pages, skipped } = setToPages(set); return { used: pages.map(({ id }) => id), skipped }; },
  setToBackup: (set) => { const { trashed, skipped, backup } = setToBackup(set); return { used: [...trashed, ...backup.pages.map(() => '')], skipped }; },
};

/**
 * Reads the file as the site would. It must come back with a plain reason, or as a set that every tool can take, that
 * loses no item on the way and that can be saved and opened again. Any throw fails the test.
 */
function read(file: unknown): ParseResult {
  const result = parse(typeof file === 'string' ? file : JSON.stringify(file));
  const vague = result.problems.find(({ message }) => !/\S.*\.$|^"doc" is not a document/s.test(message));
  if (vague) expect.fail(`No plain message: ${JSON.stringify(vague)}`);
  if (!result.ok) {
    if (!result.problems.some((problem) => problem.level === 'error')) expect.fail('Refused without a reason.');
    return result;
  }
  const { set } = result;
  const ids = set.items.map(({ id }) => id).sort();
  for (const [name, tool] of Object.entries(TOOLS)) {
    const view = tool(set);
    if (!view) continue;
    // A backup has no ids, so its pages are only counted.
    const same = name === 'setToBackup' ? view.used.length + view.skipped.length === ids.length : [...view.used, ...view.skipped].sort().join('\n') === ids.join('\n');
    if (!same) expect.fail(`${name} lost or repeated an item: ${JSON.stringify([ids, view])}`);
  }
  const saved = serialize(set);
  const again = parse(saved);
  if (!again.ok || serialize(again.set) !== saved) expect.fail(`Saved, it does not open as it was: ${told(again)}`);
  return result;
}
const told = (result: ParseResult): string[] => result.problems.map((problem) => `${problem.code} ${problem.path}`.trim());
/** Every problem the file has, as "code path", or "ok". */
const reasons = (file: unknown): string[] => { const result = read(file); return result.ok ? ['ok'] : told(result); };
/** The reasons after `change`, which gets a fresh copy of the sample. */
const after = (kind: string, change: (set: Obj) => void): string[] => { const set = SAMPLES[kind]!(); change(set); return reasons(set); };

/**
 * Every place in a value, from the outside in. Of the entries of a list with the same fields and kind, only the first, so
 * that every field of every kind of step, shape or node is reached once.
 */
function places(value: unknown, path: Path = []): Path[] {
  const seen = new Set<string>();
  const first = (entry: unknown): boolean => {
    const look = record(entry) ? JSON.stringify([entry.kind, entry.type, Object.keys(entry)]) : typeof entry;
    return !seen.has(look) && Boolean(seen.add(look));
  };
  const keys: Path = Array.isArray(value) ? [...value.keys()].filter((index) => first(value[index])) : record(value) ? Object.keys(value) : [];
  return [path, ...keys.flatMap((key) => places((value as Obj)[key], [...path, key]))];
}

const builtIns = [Object.prototype, Array.prototype, Function.prototype].map((proto) => [proto, Reflect.ownKeys(proto)] as const);
/** No file may add anything to the objects every other object inherits from. */
afterEach(() => {
  for (const [proto, keys] of builtIns) expect(Reflect.ownKeys(proto)).toEqual(keys);
  expect(({} as Obj).polluted).toBeUndefined();
});

/* ---- the tests ---- */

describe('hostile files: the samples these tests damage', () => {
  it.each(KINDS)('%s: is valid and its own tool can use it', (kind) => {
    expect(reasons(SAMPLES[kind]!())).toEqual(['ok']);
  });
  it('gives every tool at least one set it can use, so none of them is tested on nothing', () => {
    const sets = KINDS.map((kind) => read(SAMPLES[kind]!())).map((result) => (result as { set: StudySet }).set);
    for (const [name, tool] of Object.entries(TOOLS)) expect(sets.some((set) => (tool(set)?.used.length ?? 0) > 0), name).toBe(true);
  });
  it('covers every kind of case step', () => {
    expect(new Set(CASES.flatMap((item) => item.steps.map((step: Obj) => step.kind))).size).toBe(9);
  });
});

describe('hostile files: text that is not a study set', () => {
  const whole = JSON.stringify(SAMPLES.mcq!());
  it('refuses a file cut off at any character', () => {
    for (let end = 0; end < whole.length; end += 1) expect(told(parse(whole.slice(0, end)))).toEqual(['not-json']);
  });
  it('refuses empty text and text that is not JSON', () => {
    const not = ['', ' ', '\n\n', '\u0000', 'undefined', 'NaN', "{'format':1}", '{"a":1,}', `${whole}x`, `${whole}${whole}`, `/* note */${whole}`, '<!doctype html>', 'front,back\napple,fruit', whole.replace('"version":1', '"version":NaN'), whole.replace('"version":1', '"version":0x1')];
    for (const source of not) expect(reasons(source), source.slice(0, 20)).toEqual(['not-json']);
  });
  it('reads past one byte order mark, and refuses two, one in the wrong place or a file saved in another encoding', () => {
    expect(reasons(`\uFEFF${whole}`)).toEqual(['ok']);
    expect(reasons('\uFEFF')).toEqual(['not-json']);
    expect(reasons(`\uFEFF\uFEFF${whole}`)).toEqual(['not-json']);
    expect(reasons(whole.replace(':', ':\uFEFF'))).toEqual(['not-json']);
    expect(reasons([...whole].map((ch) => `${ch}\u0000`).join(''))).toEqual(['not-json']);
  });
  it('refuses any top-level value that is not an object', () => {
    for (const source of ['null', 'true', '0', '1e999', '"cueory-study-set"', '[]', `[${whole}]`]) expect(reasons(source)).toEqual(['not-object']);
  });
  it('refuses another format, whatever else the file says', () => {
    for (const format of [undefined, null, 1, '', 'cueory-deck', 'CUEORY-STUDY-SET', 'cueory-study-set ', ['cueory-study-set'], { toString: 'cueory-study-set' }]) {
      expect(after('term', (set) => { set.format = format; })).toEqual(['wrong-format format']);
    }
  });
  it('refuses a newer version with advice, and a version that is not a whole number', () => {
    for (const version of [2, 3, 1e21, Number.MAX_VALUE]) {
      const result = read({ ...SAMPLES.term!(), version });
      expect(result.problems).toEqual([{ path: 'version', code: 'newer-version', level: 'error', message: 'This study set was made by a newer version of Cueory. Reload the page, then open it again.' }]);
    }
    for (const version of [undefined, null, 0, -1, 1.5, '1', '2', true, [1], { valueOf: 1 }]) {
      expect(after('term', (set) => { set.version = version; })).toEqual(['unsupported-version version']);
    }
    expect(reasons(whole.replace('"version":1', '"version":1e999'))).toEqual(['unsupported-version version']);
  });
  it('uses the last of two fields with one name, so an early good one cannot hide a bad one', () => {
    expect(reasons(whole.replace('"title":"Foods"', '"title":"Foods","title":7'))).toEqual(['wrong-type title']);
  });
});

describe('hostile files: very large ones', () => {
  it('refuses more than 8 MB, even inside one field', () => {
    expect(reasons({ ...SAMPLES.term!(), title: 'x'.repeat(MAX_FILE_BYTES) })).toEqual(['too-large']);
    expect(reasons({ ...SAMPLES.term!(), title: '\u20AC'.repeat(MAX_FILE_BYTES / 3) })).toEqual(['too-large']);
  });
  it('refuses a field of millions of characters by its limit', () => {
    const long = 'x'.repeat(4_000_000);
    expect(after('term', (set) => { set.items[0].front = long; })).toEqual(['too-long items[0].front']);
    expect(after('term', (set) => { set.title = long; })).toEqual(['too-long title']);
    expect(after('mcq', (set) => { set.items[0].stem = ' '.repeat(4_000_000); })).toEqual(['too-short items[0].stem', 'too-long items[0].stem']);
  });
  it('names every one of 100,000 bad entries without running out of stack', () => {
    const many = Array.from({ length: 100_000 }, () => 0);
    const found = (change: (set: Obj) => void) => { const set = SAMPLES.mcq!(); change(set); return told(parse(JSON.stringify(set))); };
    // One for each entry, and one for the length of the list.
    expect(found((set) => { set.items = many; })).toHaveLength(100_001);
    expect(found((set) => { set.items = many; })[0]).toBe('too-many items');
    expect(found((set) => { set.tags = many; }).at(-1)).toBe('wrong-type tags[99999]');
    expect(found((set) => { set.items[0].choices = many; })).toContain('too-many items[0].choices');
    expect(found((set) => { set.items[0].answer = many; })).toContain('answer-count items[0].answer');
    expect(found((set) => { set.items = many.map(() => ({ id: 'same', kind: 'later' })); }).filter((why) => why.startsWith('duplicate-id'))).toHaveLength(99_999);
  });
  it('limits the lists the format gives a limit', () => {
    const more = (list: Obj[], n: number) => Array.from({ length: n }, (_, i) => ({ ...list[0], id: `x${i}` }));
    expect(after('sort', (set) => { set.items[0].entries = more(set.items[0].entries, 5000); })).toEqual(['too-many items[0].entries']);
    expect(after('diagram', (set) => { set.items[0].links = []; set.items[0].shapes = more(set.items[0].shapes, 5000); })).toEqual(['too-many items[0].shapes']);
    expect(after('cloze', (set) => { set.items[0].distractors = Array.from({ length: 5000 }, () => 'roll'); })).toEqual(['too-many items[0].distractors']);
  });
  it('opens 2,000 items, the most a set holds, in every tool that takes them, and refuses more with a plain reason', () => {
    const cards = (n: number) => Array.from({ length: n }, (_, i) => ({ ...base(`card-${i}`, 'term'), front: 'a', back: 'b' }));
    const lines = Array.from({ length: 2000 }, (_, i) => ({ ...base(`line-${i}`, 'cloze'), text: 'An [[apple]].', distractors: [] }));
    expect(reasons(setOf(cards(2000)))).toEqual(['ok']);
    expect(reasons(setOf(lines))).toEqual(['ok']);
    for (const n of [2001, 5000]) {
      expect(read(setOf(cards(n))).problems).toEqual([{ path: 'items', code: 'too-many', level: 'error', message: `This set has ${n === 2001 ? '2,001' : '5,000'} items. A set can hold 2,000 at most, so split it into smaller sets.` }]);
    }
  });
});

describe('hostile files: endless nesting', () => {
  const DEEP = 100_000;
  const lists = '['.repeat(DEEP) + ']'.repeat(DEEP);
  const objects = `${'{"a":'.repeat(DEEP)}1${'}'.repeat(DEEP)}`;
  const quotes = `{"type":"doc","content":[${'{"type":"blockquote","content":['.repeat(DEEP)}${']}'.repeat(DEEP)}]}`;
  const put = (kind: string, path: Path, deep: string): string => {
    const set = SAMPLES[kind]!();
    own(at(set, path.slice(0, -1)), path.at(-1)!, '@deep@');
    return JSON.stringify(set).replace('"@deep@"', () => deep);
  };
  const refusal = [{ path: '', code: 'not-json', level: 'error', message: 'This file is damaged or too deeply nested to read.' }];
  it.each([
    ['the title', 'term', ['title']], ['the list of items', 'term', ['items']], ['one item', 'term', ['items', 0]], ['ext', 'term', ['ext', 'later']],
    ['an unknown field', 'term', ['later']], ['an unknown field of an item', 'term', ['items', 0, 'later']], ['a tag', 'term', ['items', 0, 'tags', 0]],
    ['a "__proto__" key', 'term', ['items', 0, '__proto__']], ['a choice', 'mcq', ['items', 0, 'choices', 0]], ['a solution', 'math: quiz', ['items', 0, 'solution', 'later']],
    ['a case step', 'case: oral', ['items', 0, 'steps', 0, 'later']], ['a notebook document', 'note', ['items', 0, 'doc', 'content']],
  ] as Array<[string, string, Path]>)('refuses it in %s', (_, kind, path) => {
    for (const deep of [lists, objects]) expect(parse(put(kind, path, deep))).toEqual({ ok: false, problems: refusal });
  });
  it('refuses a notebook document of quotes inside quotes, and the validator alone does not throw on it', () => {
    const source = put('note', ['items', 0, 'doc'], quotes);
    expect(parse(source)).toEqual({ ok: false, problems: refusal });
    expect(validate(JSON.parse(source)).map((problem) => `${problem.code} ${problem.path}`)).toEqual(['bad-value items[0].doc']);
  });
  it('refuses nesting that has no end in the file', () => {
    expect(reasons('['.repeat(1_000_000))).toEqual(['not-json']);
    expect(reasons('{"a":'.repeat(1_000_000))).toEqual(['not-json']);
  });
  it('still opens a file nested a hundred deep in every tool', () => {
    const hundred = '['.repeat(100) + ']'.repeat(100);
    for (const kind of KINDS) expect(reasons(put(kind, ['items', 0, 'ext'], `{"later":${hundred}}`)), kind).toEqual(['ok']);
    expect(reasons(put('case: oral', ['items', 0, 'labels', 0, 'later'], hundred))).toEqual(['ok']);
  });
});

describe('hostile files: ids used twice', () => {
  it.each([
    ['source', 'term', ['sources']], ['asset', 'term', ['assets']], ['item', 'note', ['items']], ['choice', 'mcq', ['items', 0, 'choices']],
    ['mask', 'occlusion', ['items', 0, 'masks']], ['picture text', 'occlusion', ['items', 0, 'texts']], ['group', 'sort', ['items', 0, 'groups']],
    ['entry', 'sort', ['items', 0, 'entries']], ['shape', 'diagram', ['items', 0, 'shapes']], ['link', 'diagram', ['items', 0, 'links']],
    ['tile', 'math: step-builder', ['items', 0, 'tray']], ['patient', 'case: injection', ['items', 0, 'patients']], ['label', 'case: injection', ['items', 0, 'labels']],
    ['right', 'case: injection', ['items', 0, 'rights']], ['step', 'case: injection', ['items', 0, 'steps']],
  ] as Array<[string, string, Path]>)('refuses a second %s with the same id', (_, kind, path) => {
    const found = after(kind, (set) => { const list = at(set, path); list.push(clone(list[0])); });
    expect(found).toEqual([`duplicate-id ${written([...path, at(SAMPLES[kind]!(), path).length, 'id'])}`]);
  });
  it('refuses a second clock and a second option inside a step', () => {
    for (const [kind, list] of [['pick-time', 'clocks'], ['pick-choice', 'options']] as const) {
      const sample = CASES.find((item) => item.steps.some((step: Obj) => step.kind === kind))!;
      const step = sample.steps.findIndex((entry: Obj) => entry.kind === kind);
      const found = after(`case: ${sample.caseKind}`, (set) => { const entries = set.items[0].steps[step][list]; entries.push(clone(entries[0])); });
      expect(found).toEqual([`duplicate-id items[0].steps[${step}].${list}[${sample.steps[step][list].length}].id`]);
    }
  });
  it('refuses two items with one id whatever their kinds are, known or not', () => {
    expect(after('term', (set) => { set.items.push({ id: 'one', kind: 'later' }); })).toEqual(['duplicate-id items[1].id']);
    expect(after('term', (set) => { set.items.unshift({ id: '__proto__', kind: 'later' }, { id: '__proto__', kind: 'later' }); })).toEqual(['duplicate-id items[1].id']);
  });
});

/** Every field that names something else in the file. */
const REFERENCES: Array<[string, Path]> = [
  ['term', ['sourceIds', 0]], ['term', ['image']], ['mcq', ['image']], ['mcq', ['answer', 0]], ['occlusion', ['asset']], ['sort', ['entries', 0, 'group']],
  ['diagram', ['links', 0, 'from']], ['diagram', ['links', 1, 'to']], ['case: injection', ['patient']], ['case: injection', ['steps', 0, 'right']],
  ...CASES.flatMap((item) => item.steps.flatMap((step: Obj, index: number): Array<[string, Path]> => [
    ...(step.label === undefined ? [] : [[`case: ${item.caseKind}`, ['steps', index, 'label']] as [string, Path]]),
    ...(step.kind === 'pick-supply' || step.kind === 'pick-patient' ? [[`case: ${item.caseKind}`, ['steps', index, 'options', 0]] as [string, Path]] : []),
  ])),
];

describe('hostile files: references to things that are not there', () => {
  it('refuses a name nothing has, even one that every JavaScript object seems to have', () => {
    for (const [kind, path] of REFERENCES) {
      for (const id of ['nobody', '', '__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
        const found = after(kind, (set) => { own(at(set, ['items', 0, ...path.slice(0, -1)]), path.at(-1)!, id); });
        expect(found, `${kind} ${written(path)} ${id}`).toEqual([`unresolved-reference ${written(['items', 0, ...path])}`]);
      }
    }
  });
  it('refuses a rationale for a choice that is not there', () => {
    for (const id of ['h', ...PROTO_KEYS]) {
      expect(after('mcq', (set) => { own(set.items[0].choiceRationales, id, 'Why.'); })).toEqual([`unresolved-reference items[0].choiceRationales.${id}`]);
    }
  });
  it('refuses every reference at once when what they name is gone', () => {
    expect(after('term', (set) => { set.sources = []; set.assets = []; })).toEqual(['unresolved-reference items[0].sourceIds[0]', 'unresolved-reference items[0].image']);
    expect(after('case: injection', (set) => { set.items[0].labels = []; }).every((why) => why.startsWith('unresolved-reference items[0].steps['))).toBe(true);
    expect(after('case: injection', (set) => { set.items[0].patients = []; })).toContain('unresolved-reference items[0].patient');
    expect(after('case: injection', (set) => { set.items[0].rights = []; })).toHaveLength(CASES[0]!.steps.length);
  });
  it('refuses a parent note that is missing, not a note, or on a name from the prototype', () => {
    for (const parentId of ['nobody', '', '__proto__', 'constructor']) expect(after('note', (set) => { set.items[1].parentId = parentId; })).toEqual(['unresolved-reference items[1].parentId']);
    expect(after('note', (set) => { set.items.push({ ...base('three', 'term'), front: 'a', back: 'b' }); set.items[1].parentId = 'three'; })).toEqual(['unresolved-reference items[1].parentId']);
  });
  it('refuses notes that are each other\'s parents, in a ring of one, two, three or a thousand', () => {
    for (const size of [1, 2, 3, 1000]) {
      const ring = Array.from({ length: size }, (_, i) => ({ ...base(`n${i}`, 'note'), title: 'Foods', courseId: 'fundamentals', doc: null, parentId: `n${(i + 1) % size}` }));
      const code = size === 1 ? 'unresolved-reference' : 'nested-note';
      expect(reasons(setOf(ring))).toEqual(ring.map((_, i) => `${code} items[${i}].parentId`));
    }
  });
  it('only warns when the original of a converted item is gone, and never follows a ring of originals', () => {
    const result = read(setOf(['a', 'b'].map((id) => ({ ...base(id, 'term'), front: 'x', back: 'y', derivedFrom: id === 'a' ? 'b' : 'a' }))));
    expect([result.ok, result.problems]).toEqual([true, []]);
    for (const derivedFrom of ['__proto__', 'constructor', 'one']) {
      const alone = read(setOf([{ ...base('one', 'term'), front: 'x', back: 'y', derivedFrom }]));
      expect([alone.ok, told(alone)]).toEqual([true, ['missing-original items[0].derivedFrom']]);
    }
  });
});

describe('hostile files: "__proto__", "constructor" and "prototype" as field names', () => {
  /** A made-up text field, a flag and fields of the format itself, none of which may be read from here. */
  const PAYLOAD = { polluted: true, title: 'stolen', kind: 'term', sample: true, solution: {}, image: 'nobody', parentId: 'nobody', trashed: 7, hint: 9 };
  it.each(KINDS)('%s: keeps them as plain data at every level, and reads nothing from them', (kind) => {
    for (const path of places(SAMPLES[kind]!())) {
      const set = SAMPLES[kind]!();
      const target = at(set, path);
      if (!record(target) || path.at(-1) === 'choiceRationales') continue;
      // A math problem or a case may not hold a second solution anywhere, under any name.
      const { solution, ...rest } = PAYLOAD;
      const inAnswers = path[0] === 'items' && /^(math|case)/.test(kind);
      for (const key of PROTO_KEYS) own(target, key, inAnswers ? rest : { ...rest, solution });
      const result = read(set);
      expect(told(result), written(path)).toEqual([]);
      const kept = JSON.stringify((result as { set: StudySet }).set);
      for (const key of PROTO_KEYS) expect(kept, written(path)).toContain(`"${key}":{`);
    }
  });
  it.each(KINDS)('%s: a field moved into "__proto__" is missing', (kind) => {
    let moved = 0;
    for (const path of places(SAMPLES[kind]!())) {
      const key = path.at(-1);
      const without = SAMPLES[kind]!();
      if (typeof key !== 'string') continue;
      const holder = at(without, path.slice(0, -1));
      const value = holder[key];
      delete holder[key];
      const expected = told(parse(JSON.stringify(without)));
      if (expected.length === 0) continue;
      own(holder, '__proto__', { [key]: value });
      // Exactly the reasons the file has when the field is nowhere at all.
      if (path.at(-2) !== 'choiceRationales') expect(told(parse(JSON.stringify(without))), written(path)).toEqual(expected);
      moved += 1;
    }
    expect(moved).toBeGreaterThan(20);
  });
});

describe('hostile files: ids and values named like parts of the language', () => {
  const NAMES = ['__proto__', 'constructor', 'toString'];
  /** Gives one thing a new id wherever the file names it. Text that only looks like the id is spelled differently here. */
  const renamed = (kind: string, id: string, name: string): string => JSON.stringify(SAMPLES[kind]!())
    // A case's solution has step ids as field names. In a math problem a tile's id is also the name of a drug label's field, which stays.
    .replaceAll(new RegExp(`"${id}"${kind.startsWith('math') ? '(?!:)' : ''}`, 'g'), () => `"${name}"`);
  it.each([
    ['a card', 'term', 'one'], ['a question', 'mcq', 'one'], ['a sentence', 'cloze', 'one'], ['a note with a page under it', 'note', 'one'], ['a source', 'term', 's1'],
    ['a picture', 'mcq', 'img1'], ['a mask', 'occlusion', 'm1'], ['a group', 'sort', 'fruit'], ['a shape', 'diagram', 'n1'], ['a link', 'diagram', 'l1'],
    ['a tile', 'math: step-builder', String(at(SAMPLES['math: step-builder']!(), ['items', 0, 'solution', 'rightFactor']))], ['a problem', 'math: quiz', SAMPLES['math: quiz']!().items[0].id],
    ['a patient', 'case: injection', CASES[0]!.patient], ['a label', 'case: injection', CASES[0]!.labels[0].id], ['a step', 'case: injection', CASES[0]!.steps[0].id],
    ['a case', 'case: oral', CASES[1]!.id],
  ])('takes one as the id of %s, and every tool still finds it', (_, kind, id) => {
    const usable = (source: string) => { const result = read(source); return Object.entries(TOOLS).filter(([, tool]) => tool((result as { set: StudySet }).set)?.used.length).map(([name]) => name); };
    const before = usable(JSON.stringify(SAMPLES[kind]!()));
    for (const name of NAMES) {
      expect(reasons(renamed(kind, id, name))).toEqual(['ok']);
      // A lesson file has its own, stricter ids; the tools themselves do not.
      const file = (tool: string) => tool.endsWith('File');
      expect(usable(renamed(kind, id, name)).filter((tool) => !file(tool))).toEqual(before.filter((tool) => !file(tool)));
    }
  });
  it('keeps a kind named like one as an unknown kind, which every tool leaves out', () => {
    for (const kind of NAMES) {
      const result = read(setOf([{ id: 'one', kind, front: 'a', back: 'b' }]));
      expect(result.ok && result.set.items[0]).toEqual({ id: 'one', kind, front: 'a', back: 'b' });
      for (const tool of Object.values(TOOLS)) expect((result.ok && tool(result.set)?.used) || []).toEqual([]);
    }
  });
  it('refuses one where the format has a fixed list of words', () => {
    const fixed: Array<[string, Path]> = [
      ['term', ['author', 'origin']], ['term', ['assets', 0, 'kind']], ['term', ['items', 0, 'status']], ['mcq', ['items', 0, 'answerType']], ['mcq', ['items', 0, 'choices', 1, 'id']],
      ['occlusion', ['items', 0, 'mode']], ['occlusion', ['items', 0, 'masks', 0, 'shape']], ['diagram', ['items', 0, 'shapes', 0, 'kind']], ['diagram', ['items', 0, 'shapes', 0, 'align']],
      ['diagram', ['items', 0, 'shapes', 0, 'swatch']], ['diagram', ['items', 0, 'links', 0, 'head']], ['diagram', ['items', 0, 'links', 0, 'route']], ['math: quiz', ['items', 0, 'activity']],
      ['math: step-builder', ['items', 0, 'roundUnit']], ['case: oral', ['items', 0, 'caseKind']], ['case: oral', ['items', 0, 'steps', 0, 'kind']], ['case: oral', ['items', 0, 'labels', 0, 'band']],
      ['case: oral', ['items', 0, 'labels', 0, 'container']], ['case: oral', ['items', 0, 'labels', 0, 'per', 'unit']], ['case: oral', ['items', 0, 'order', 'dose', 'unit']], ['note', ['items', 1, 'courseId']],
    ];
    for (const [kind, path] of fixed) {
      for (const name of NAMES) expect(after(kind, (set) => { at(set, path.slice(0, -1))[path.at(-1)!] = name; }), written(path)).toContain(`bad-value ${written(path)}`);
    }
    for (const name of NAMES) expect(after('note', (set) => { set.items[0].doc.content[0].type = name; })).toEqual(['bad-value items[0].doc']);
    expect(after('term', (set) => { set.id = '__proto__'; })).toEqual(['bad-id id']);
  });
  it('does not take a missing solution from the prototype', () => {
    for (const name of NAMES) {
      const set = JSON.parse(renamed('case: injection', CASES[0]!.steps[0].id, name)) as Obj;
      delete set.items[0].solution[name];
      const result = read(set);
      expect(result.ok && setToCases(result.set)).toEqual({ cases: [], skipped: [CASES[0]!.id] });
    }
  });
});

describe('hostile files: the wrong kind of value in every field', () => {
  const HOSTILE: unknown[] = [null, 0, 1e308, true, 'nobody', '\uD800', [], [null], {}, { id: 'one', kind: 'term', type: 'doc', length: 3 }];
  const typeOf = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
  /** Places the format leaves open: `ext`, what a solution holds, and step wording that only the case screen reads. */
  const open = (path: Path): boolean => {
    const name = written(path);
    return path.length === 0 || /^ext\.|\.solution\.|\.steps\[\d+\]\.title$|\.doc\./.test(name);
  };
  it.each(KINDS)('%s: never throws, and names the field when its type is wrong', (kind) => {
    const sample = SAMPLES[kind]!();
    // What is the same in every sample is damaged in one of them only.
    const paths = places(sample).filter((path) => {
      if (path[0] !== 'items') return kind === 'term' || path[0] === 'ext';
      return !['case: oral', 'case: three-checks'].includes(kind) || ['steps', 'solution'].includes(String(path[2]));
    });
    const wrong: string[] = [];
    let refused = 0;
    for (const path of paths) {
      const name = written(path);
      for (const value of HOSTILE) {
        const set = SAMPLES[kind]!();
        if (path.length > 0) at(set, path.slice(0, -1))[path.at(-1)!] = clone(value);
        const file = path.length > 0 ? set : value;
        const change = `${name} = ${JSON.stringify(value)}`;
        try {
          validate(file);
          const result = read(file);
          // A note's `doc` may be null.
          if (open(path) || typeOf(value) === typeOf(at(sample, path)) || (path.at(-1) === 'doc' && value === null)) continue;
          if (!result.problems.some((problem) => problem.level === 'error' && problem.path.startsWith(name))) wrong.push(`${change}: ${told(result)}`);
          refused += 1;
        } catch (error) {
          wrong.push(`${change}: ${String(error)}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(refused).toBeGreaterThan(50);
    // Thousands of files each: a busy machine needs more than the usual five seconds.
  }, 60_000);
  it('refuses a missing field, or treats it as the optional field it is, without a throw', () => {
    for (const kind of KINDS) {
      for (const path of places(SAMPLES[kind]!()).slice(1)) {
        const set = SAMPLES[kind]!();
        delete at(set, path.slice(0, -1))[path.at(-1)!];
        read(set);
      }
    }
  });
  it('refuses two fields of the wrong kind together, with both named', () => {
    expect(after('mcq', (set) => { set.items[0].stem = null; set.items[0].answer = 'a'; })).toEqual(['wrong-type items[0].stem', 'wrong-type items[0].answer']);
    expect(after('sort', (set) => { set.items[0].groups = {}; set.items[0].entries = 4; })).toEqual(['wrong-type items[0].groups', 'wrong-type items[0].entries']);
  });
});

describe('hostile files: damaged fill-in lines saved beside the items', () => {
  it('names each one, with its words when they can be read, and opens the rest', () => {
    const damage: Array<[(line: Obj) => unknown, Obj]> = [
      [(line) => ({ ...line, at: '0' }), { place: 1, id: 'head', text: 'Foods' }], [(line) => ({ ...line, id: 7 }), { place: 1, text: 'Foods' }],
      [(line) => ({ ...line, segs: 'Foods' }), { place: 1, id: 'head', text: '' }], [() => null, { place: 1, text: '' }], [() => 'Foods', { place: 1, text: '' }],
    ];
    for (const [change, named] of damage) {
      const set = SAMPLES.cloze!();
      set.ext.fillIn.otherLines[0] = change(set.ext.fillIn.otherLines[0]);
      const result = read(set);
      const view = result.ok ? setToLines(result.set) : undefined;
      expect(view?.damaged).toEqual([named]);
      expect(view?.lines.map(({ id }) => id)).toEqual(['one']);
    }
  });
});

describe('hostile files: numbers', () => {
  /** 1e999 is valid JSON, and JavaScript reads it as Infinity. */
  const infinite = (kind: string, path: Path): string => {
    const set = SAMPLES[kind]!();
    at(set, path.slice(0, -1))[path.at(-1)!] = '@big@';
    return JSON.stringify(set).replace('"@big@"', '1e999');
  };
  const NUMBERS: Array<[string, Path]> = [
    ['term', ['assets', 0, 'width']], ['term', ['assets', 0, 'height']], ['occlusion', ['items', 0, 'masks', 0, 'x']], ['occlusion', ['items', 0, 'masks', 0, 'points', 0, 'y']],
    ['occlusion', ['items', 0, 'texts', 0, 'h']], ['diagram', ['items', 0, 'shapes', 0, 'w']], ['diagram', ['items', 0, 'shapes', 0, 'cols']], ['math: pump', ['items', 0, 'volume']],
    ['math: pump', ['items', 0, 'dropFactor']], ['math: measure-it', ['items', 0, 'startV']], ['case: injection', ['items', 0, 'order', 'dose', 'value']], ['case: injection', ['items', 0, 'labels', 0, 'per', 'value']],
  ];
  it('refuses a number too big to hold, one out of range and text that looks like one', () => {
    for (const [kind, path] of NUMBERS) {
      const name = written(path);
      expect(reasons(infinite(kind, path)), name).toEqual([`wrong-type ${name}`]);
      for (const value of ['NaN', 'Infinity', '1']) expect(after(kind, (set) => { at(set, path.slice(0, -1))[path.at(-1)!] = value; }), name).toEqual([`wrong-type ${name}`]);
      for (const value of [-1e300, 1e300]) expect(after(kind, (set) => { at(set, path.slice(0, -1))[path.at(-1)!] = value; }), name).toEqual([`out-of-range ${name}`]);
    }
  });
  it('refuses a clock, a check number or a crossed-out choice that is not a whole number in range', () => {
    const step = CASES[0]!.steps.findIndex((entry: Obj) => entry.kind === 'pick-time');
    for (const hour24 of [-1, 24, 1e300]) expect(after('case: injection', (set) => { set.items[0].steps[step].clocks[0].hour24 = hour24; })).toContain(`out-of-range items[0].steps[${step}].clocks[0].hour24`);
    expect(after('case: injection', (set) => { set.items[0].steps[step].clocks[0].minute = 0.5; })).toEqual([`wrong-type items[0].steps[${step}].clocks[0].minute`]);
    for (const [value, code] of [[-1, 'out-of-range'], [1e300, 'out-of-range'], [0.5, 'wrong-type'], ['0', 'wrong-type']] as const) {
      expect(after('math: quiz', (set) => { set.items[0].crossed = [value]; })).toEqual([`${code} items[0].crossed[0]`]);
    }
  });
  it('refuses a sample answer too big to hold, and does not play one that is not a usable number', () => {
    const answers: Array<[string, string]> = [['math: step-builder', 'result'], ['math: measure-it', 'targetV'], ['math: quiz', 'rightIndex'], ['math: is-this-safe', 'rightIndex']];
    for (const [kind, field] of answers) {
      const result = read(infinite(kind, ['items', 0, 'solution', field]).replace('"rightFactor":1e999', '"rightFactor":"x"'));
      expect(result.ok ? [] : result.problems.map((problem) => problem.code), kind).toEqual(['not-json']);
    }
    for (const rightIndex of [-1, 0.5, 99, 1e300, '0', null, [0]]) {
      const result = read({ ...SAMPLES['math: quiz']!(), items: SAMPLES['math: quiz']!().items.map((item: Obj) => ({ ...item, solution: { ...item.solution, rightIndex } })) });
      expect(result.ok && setToProblems(result.set).problems).toEqual([]);
    }
  });
  it('still numbers a new card safely after ids and saved numbers at the end of the number line', () => {
    for (const nextId of [1e308, -5, 0.5, Number.MAX_SAFE_INTEGER, 'x', null]) {
      const cards = ['card-9007199254740991', 'card-99999999999999999999', 'card-3'].map((id) => ({ ...base(id, 'term'), front: 'a', back: 'b' }));
      const result = read(setOf(cards, { ext: { flashcards: { nextId } } }));
      const next = result.ok ? setToDeck(result.set).deck.nextId : NaN;
      expect(Number.isSafeInteger(next) && Number.isSafeInteger(next + 1000)).toBe(true);
      expect(cards.map((card: Obj) => card.id)).not.toContain(`card-${next}`);
    }
  });
});

describe('hostile files: broken halves of letters', () => {
  const BROKEN = ['\uD800', '\uDC00', 'a\uDFFF\uD800b'];
  it('keeps a lone surrogate in text as it is, through a save and in every tool', () => {
    for (const half of BROKEN) {
      const result = read(setOf([
        { ...base('one', 'term'), front: half, back: half, blank: half }, { ...base('two', 'cloze'), text: `[[${half}]]`, distractors: [half] },
        { ...base('three', 'mcq'), stem: half, answerType: 'single', choices: [{ id: 'a', text: half }, { id: 'b', text: 'b' }], answer: ['a'], rationale: half, choiceRationales: { a: half } },
        { ...SORT, groups: [{ id: half, name: half }, { id: 'other', name: 'b' }], entries: SORT.entries.map((entry) => ({ ...entry, group: half })) },
        { ...base('four', 'note'), title: half, courseId: 'fundamentals', doc: { type: 'doc', content: [{ type: 'paragraph', content: [text(half)] }] } },
      ], { title: half, tags: [half] }));
      expect(told(result)).toEqual([]);
      if (!result.ok) continue;
      expect(result.set.title).toBe(half);
      expect(setToDeck(result.set).deck.cards[0]!.front).toBe(half);
      expect(setToOrganizer(result.set).sorts[0]!.groups[0]!.id).toBe(half);
    }
  });
  it('refuses one in an id', () => {
    for (const half of BROKEN) {
      expect(after('term', (set) => { set.items[0].id = half; })).toEqual(['bad-id items[0].id']);
      expect(after('term', (set) => { set.id = `set-foods-${half}`; })).toEqual(['bad-id id']);
    }
  });
});

describe('hostile files: links', () => {
  const SCRIPT = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x', 'blob:https://example.org/1', 'file:///etc/hosts'];
  const ELSEWHERE = ['//example.org/a.svg', '///example.org/a.svg', '/\\example.org/a.svg', '\\\\example.org\\a.svg', '/\t/example.org/a.svg', '/\r\n/example.org/a.svg', 'http://example.org/a.svg'];
  it('refuses a source that is not an https address', () => {
    for (const url of [...SCRIPT, ...ELSEWHERE, '', '/book', 'https:', 'https:/example.org', 'https:///example.org', 'https:// example.org', ' https://example.org', 'x https://example.org']) {
      expect(after('term', (set) => { set.sources[0].url = url; }), url).toEqual(['not-https sources[0].url']);
    }
  });
  it('refuses a picture or a place that is not on this site', () => {
    const paths: Array<[string, Path]> = [['term', ['assets', 0, 'path']], ['note', ['items', 1, 'provenance', 'path']], ['note', ['items', 0, 'doc', 'content', 1, 'attrs', 'src']]];
    for (const [kind, path] of paths) {
      for (const url of [...SCRIPT, ...ELSEWHERE, '', 'learn/a.svg', 'https://cueory.app/a.svg', '/a\u0000.svg', '/a\u007F.svg']) {
        expect(after(kind, (set) => { at(set, path.slice(0, -1))[path.at(-1)!] = url; }), `${written(path)} ${JSON.stringify(url)}`).toEqual([`not-same-site ${written(path)}`]);
      }
    }
  });
  it('finds a picture from another site at any depth of a note', () => {
    let node: Obj = { type: 'image', attrs: { src: 'javascript:alert(1)' } };
    for (let n = 0; n < 50; n += 1) node = { type: 'blockquote', content: [node] };
    expect(after('note', (set) => { set.items[0].doc = { type: 'doc', content: [node] }; })).toEqual([`not-same-site items[0].doc${'.content[0]'.repeat(51)}.attrs.src`]);
  });
});

describe('hostile files: answers where they must not be', () => {
  const problems = KINDS.filter((kind) => kind.startsWith('math'));
  const cases = KINDS.filter((kind) => kind.startsWith('case'));
  /** The set says it is not a sample, and its math problem has no working, which only a sample may have. */
  const notSample = (set: Obj): void => { set.sample = false; set.items[0] = withoutWorking(set.items[0].activity, set.items[0]); };
  it('refuses an answer on a math problem itself, whatever its value and whether or not the set is a sample', () => {
    for (const kind of problems) {
      for (const field of MATH_ANSWER_FIELDS) {
        for (const value of [null, 0, '', [], {}]) expect(after(kind, (set) => { set.items[0][field] = value; }), `${kind} ${field}`).toEqual([`answer-outside-solution items[0].${field}`]);
        expect(after(kind, (set) => { notSample(set); delete set.items[0].solution; set.items[0][field] = 1; })).toEqual([`answer-outside-solution items[0].${field}`]);
      }
    }
  });
  it('refuses an answer on a case step', () => {
    for (const kind of cases) {
      const steps = SAMPLES[kind]!().items[0].steps.length as number;
      for (let step = 0; step < steps; step += 1) {
        for (const field of CASE_STEP_ANSWER_FIELDS) {
          for (const value of [null, 0, 'x']) expect(after(kind, (set) => { set.items[0].steps[step][field] = value; })).toEqual([`answer-outside-solution items[0].steps[${step}].${field}`]);
        }
      }
    }
  });
  it('refuses a solution, even an empty one, in a set that is not a sample', () => {
    for (const kind of problems) {
      expect(after(kind, notSample)).toEqual(['solution-not-allowed items[0].solution']);
      expect(after(kind, (set) => { notSample(set); set.items[0].solution = {}; })).toEqual(['solution-not-allowed items[0].solution']);
    }
  });
  it('refuses a case in a set that is not a sample, with or without its solution', () => {
    for (const kind of cases) {
      expect(after(kind, (set) => { set.sample = false; })).toEqual(['sample-only items[0]', 'solution-not-allowed items[0].solution']);
      expect(after(kind, (set) => { set.sample = false; delete set.items[0].solution; })).toEqual(['sample-only items[0]']);
    }
  });
  it('is not fooled by a "sample" that only looks true', () => {
    for (const sample of ['true', 1, {}, [true], null]) {
      const found = after('math: quiz', (set) => { notSample(set); set.sample = sample; });
      expect(found).toEqual(['wrong-type sample', 'solution-not-allowed items[0].solution']);
    }
  });
  it('gives the players nothing to check from a set that is not a sample', () => {
    const items = [...KINDS.filter((kind) => !kind.startsWith('case')).map((kind, i) => { const item = SAMPLES[kind]!().items[0]; delete item.solution; return { ...(item.kind === 'math' ? withoutWorking(item.activity, item) : item), id: `i${i}` }; })];
    const result = read(setOf(items, { sample: false }));
    expect(told(result)).toEqual([]);
    if (!result.ok) return;
    expect([setToProblems(result.set).problems, setToCases(result.set).cases, setToSampleQuestions(result.set).items]).toEqual([[], [], []]);
  });
  it('gives the players nothing when a set or an item stops being a sample, even with its answers', () => {
    const played = (set: Obj) => {
      const whole = set as unknown as StudySet;
      return setToProblems(whole).problems.length + setToCases(whole).cases.length + setToSampleQuestions(whole).items.length;
    };
    for (const kind of [...problems, ...cases, 'mcq: no picture']) {
      const set = SAMPLES[kind]!();
      set.items[0].status = 'sample';
      expect(played(set), kind).toBeGreaterThan(0);
      set.items[0].status = 'published';
      expect(played(set), kind).toBe(0);
    }
    for (const kind of [...problems, ...cases]) expect(played({ ...SAMPLES[kind]!(), sample: false }), kind).toBe(0);
  });
});
