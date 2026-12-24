/**
 * Turns the items of a study set into another kind: the conversion table of docs/proposals/one-study-app.md,
 * section 3.5. The math and case rows live in `convert-math.ts`. Pure functions: the input set is never changed, nothing is read
 * from the clock and every shuffle is seeded from the item's id, so the same set always converts the same way.
 *
 * Every source item lands in exactly one list of the result. Nothing is truncated: an item that would break a limit of
 * the TARGET kind is reported in `tooLong` and left out.
 *
 * To add a row, add an entry to `RULES`.
 */
import { order, type Random } from '../islands/cards';
import { normalize } from '../islands/learn';
import { DEFAULT_ROUNDING, type RoundingSettings } from '../lib/math-board/rounding';
import { convertCase, convertMath, type MathTarget, type StepReport } from './convert-math';
import {
  CHOICE_IDS, LIMITS,
  type CaseItem, type ClozeItem, type ItemBase, type ItemKind, type MathItem, type McqItem, type SortItem, type StudyItem,
  type StudySet, type TermItem,
} from './types';

export interface Entry {
  sourceId: string;
  reason: string;
  limit?: number;
  /** A case only: what happened to each of its steps, in order. */
  steps?: StepReport[];
}

export interface ConvertResult {
  /** The same set, holding only the items of the target kind. */
  set: StudySet;
  /** Carried over with nothing made up. */
  converted: Entry[];
  /** Converted with a default the student should be able to see and change. */
  defaulted: Entry[];
  refused: Entry[];
  tooLong: Entry[];
}

export interface ConvertOptions {
  /** The `created` and `updated` time of new items. Defaults to the set's own `updated`. */
  now?: string;
  /** Put in front of every new id. */
  idPrefix?: string;
  /** The student's rounding, for the answers of a pump question. */
  rounding?: RoundingSettings;
}

/** A new item before it has its id and time stamps. */
type Draft<T extends ItemBase = ItemBase> = T extends ItemBase ? Omit<T, 'id' | 'created' | 'updated' | 'derivedFrom'> : never;
type NewItem = Draft<TermItem> | Draft<McqItem> | Draft<ClozeItem> | Draft<SortItem>;

type Outcome = (
  | { list: 'converted' | 'defaulted'; reason: string; items: NewItem[] }
  | { list: 'refused'; reason: string }
  | { list: 'tooLong'; reason: string; limit: number }
) & { steps?: StepReport[] };

interface Context {
  /** Every other answer a card's, or a fill-in's, wrong choices can come from. Built once, the first time a rule asks. */
  backs: () => Pool;
  words: () => Pool;
  /** What is right for each question asked, by the form of the question: several items can ask the same one. */
  right: () => ReadonlyMap<string, Right>;
  rounding: RoundingSettings;
}

type Rule = (item: StudyItem, context: Context) => Outcome;

const refuse = (reason: string): Outcome => ({ list: 'refused', reason });
const tooLong = (reason: string, limit: number): Outcome => ({ list: 'tooLong', reason, limit });
const made = (list: 'converted' | 'defaulted', reason: string, items: NewItem[]): Outcome => ({ list, reason, items });

/** The common fields of `item`, carried to what is made from it. */
function base(item: ItemBase): Omit<Draft, 'kind'> {
  return structuredClone({
    status: item.status,
    tags: item.tags,
    sourceIds: item.sourceIds,
    ...(item.scope ? { scope: item.scope } : {}),
    ...(item.hint !== undefined ? { hint: item.hint } : {}),
    ...(item.ext ? { ext: item.ext } : {}),
  });
}

/** A small seeded generator (FNV-1a into mulberry32), so shuffles are the same on every run. */
function seeded(seed: string): Random {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) state = Math.imul(state ^ seed.charCodeAt(i), 0x01000193);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(values: readonly T[], random: Random): T[] {
  return order(values.map((_, i) => i), true, random).map((i) => values[i]!);
}

/** The values that read differently from each other and from everything in `taken`. */
function distinct(values: readonly string[], taken: readonly string[]): string[] {
  const seen = new Set(taken.map(normalize));
  return values.filter((value) => {
    const key = normalize(value);
    if (!value.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Texts that read differently from each other, each with the form it is compared in. */
interface Pool {
  /** The forms of all of them, whatever their length. */
  all: ReadonlySet<string>;
  /** Those short enough to be a choice. */
  fitting: ReadonlyArray<{ key: string; text: string }>;
}

/** Where two texts read the same, the first one that fits stands for both. */
function poolOf(texts: Iterable<string>): Pool {
  const all = new Set<string>();
  const fitting = new Map<string, string>();
  for (const text of texts) {
    if (!text.trim()) continue;
    const key = normalize(text);
    all.add(key);
    if (text.length <= LIMITS.mcq.choiceText.max && !fitting.has(key)) fitting.set(key, text);
  }
  return { all, fitting: [...fitting].map(([key, text]) => ({ key, text })) };
}

/** Every right answer to one question. */
interface Right {
  /** Their forms. */
  keys: Set<string>;
  /** What is left of the pool without them. Made only when they are most of it, so that drawing never has to search. */
  rest?: Pool['fitting'];
}

function rightAnswers(entries: Iterable<[question: string, answers: readonly string[]]>): Map<string, Right> {
  const found = new Map<string, Right>();
  for (const [asked, answers] of entries) {
    const right = found.get(asked) ?? { keys: new Set<string>() };
    for (const answer of answers) right.keys.add(normalize(answer));
    found.set(asked, right);
  }
  return found;
}

/**
 * Up to `count` texts of the pool in random order, none that is right and none that reads like one in `not`. It shuffles
 * only as far as it has to and does not copy the pool for each item, so its cost does not grow with the size of the set.
 */
function draw({ fitting }: Pool, count: number, right: Right, not: readonly string[], random: Random): string[] {
  if (right.keys.size * 2 > fitting.length) right.rest ??= fitting.filter(({ key }) => !right.keys.has(key));
  const from = right.rest ?? fitting;
  const skip = new Set(not.map(normalize));
  const moved = new Map<number, number>();
  const out: string[] = [];
  for (let i = 0; i < from.length && out.length < count; i += 1) {
    const j = i + Math.floor(random() * (from.length - i));
    const picked = from[moved.get(j) ?? j]!;
    moved.set(j, moved.get(i) ?? i);
    if (!skip.has(picked.key) && !right.keys.has(picked.key)) out.push(picked.text);
  }
  return out;
}

const once = <T>(make: () => T): (() => T) => {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
};

/** A question with `right` and `wrong` as its choices, in the order given. No rationale unless one is passed. */
function question(
  item: ItemBase, stem: string, texts: readonly string[], right: number, image?: string, rationale = '',
): Draft<McqItem> {
  // Past eight there is no id left; `overLimit` then reports the question, so the spare ids are never kept.
  const choices = texts.map((text, i) => ({ id: CHOICE_IDS[i] ?? CHOICE_IDS[0], text }));
  return {
    ...base(item), kind: 'mcq', stem, answerType: 'single', choices, answer: [choices[right]!.id], rationale,
    choiceRationales: {}, ...(image !== undefined ? { image } : {}),
  };
}

// --- cloze text -------------------------------------------------------------------------------------------------------

/** The same pattern the validator reads blanks with. */
const BLANK = /\[\[([^\]]*)\]\]/g;
const GAP = '____';

interface Blank {
  start: number;
  end: number;
  word: string;
  alts: string[];
}

/** The blanks of a cloze text, or undefined when it has none or one of them has no word. */
function blanksOf(text: string): Blank[] | undefined {
  const blanks = [...text.matchAll(BLANK)].map((match) => {
    const [word = '', ...alts] = match[1]!.split('|').map((part) => part.trim());
    return { start: match.index, end: match.index + match[0].length, word, alts };
  });
  if (!blanks.length || blanks.some((blank) => !blank.word)) return undefined;
  return blanks.map((blank) => ({ ...blank, alts: [...new Set(blank.alts)].filter((alt) => alt && alt !== blank.word) }));
}

/** `text` with the blank at `gap` shown as a gap and every other blank filled with its first word. */
function withGap(text: string, blanks: readonly Blank[], gap: number): string {
  let out = '';
  let at = 0;
  blanks.forEach((blank, i) => {
    out += text.slice(at, blank.start) + (i === gap ? GAP : blank.word);
    at = blank.end;
  });
  return out + text.slice(at);
}

/** The form of the sentence around the blank at `gap`. The two sides stay apart, so where the blank stands counts. */
function askedBy(text: string, blanks: readonly Blank[], gap: number): string {
  const shown = withGap(text, blanks, gap);
  const start = withGap(text.slice(0, blanks[gap]!.start), blanks.slice(0, gap), -1).length;
  return `${normalize(shown.slice(0, start))}\n${normalize(shown.slice(start + GAP.length))}`;
}

/** `before [[word]] after`, or undefined when the text around it or the word itself would change what is blanked. */
function oneBlank(before: string, word: string, after: string): string | undefined {
  if (/[|\]]|\[\[/.test(word)) return undefined;
  const text = `${before}[[${word}]]${after}`;
  const found = [...text.matchAll(BLANK)];
  return found.length === 1 && found[0]!.index === before.length && found[0]![1] === word ? text : undefined;
}

// --- rows -------------------------------------------------------------------------------------------------------------

const UNWRITABLE_BLANK = 'Its text uses brackets or a bar, so the blank cannot be written.';

const termToMcq: Rule = (item, { backs, right }) => {
  const card = item as TermItem;
  const max = LIMITS.mcq.choiceText.max;
  const pool = backs();
  // The answers of every card that asks the same, this one's too. All of them are in the pool.
  const same = right().get(`term\n${normalize(card.front)}`)!;
  if (pool.all.size - same.keys.size < 3) return refuse('Too few different answers to make choices.');
  if (card.back.length > max) return tooLong('The answer is too long to be a choice.', max);
  const random = seeded(card.id);
  const wrong = draw(pool, 3, same, [], random);
  if (wrong.length < 3) return tooLong('The other answers are too long to be choices.', max);
  const texts = shuffled([card.back, ...wrong], random);
  return made('defaulted', 'We picked the wrong choices from your other cards.', [
    question(card, card.front, texts, texts.indexOf(card.back), card.image),
  ]);
};

const termToCloze: Rule = (item) => {
  const card = item as TermItem;
  const ext = { ...card.ext, fromTerm: { front: card.front, ...(card.image !== undefined ? { image: card.image } : {}) } };
  const at = card.blank?.trim() ? card.back.indexOf(card.blank) : -1;
  const text = at >= 0
    ? oneBlank(card.back.slice(0, at), card.blank!, card.back.slice(at + card.blank!.length))
    : oneBlank(`${card.front}: `, card.back, '');
  if (text === undefined) return refuse(UNWRITABLE_BLANK);
  const out: Draft<ClozeItem> = { ...base(card), kind: 'cloze', text, distractors: [], ext };
  return at >= 0
    ? made('converted', 'The marked word became the blank.', [out])
    : made('defaulted', 'We made the whole answer the blank. Check it.', [out]);
};

const mcqToTerm: Rule = (item) => {
  const mcq = item as McqItem;
  const back = mcq.choices.filter((choice) => mcq.answer.includes(choice.id)).map((choice) => choice.text).join('; ');
  const fromMcq = structuredClone({
    distractors: mcq.choices.filter((choice) => !mcq.answer.includes(choice.id)),
    rationale: mcq.rationale,
    choiceRationales: mcq.choiceRationales,
  });
  const hidden = [
    ...(fromMcq.distractors.length ? ['wrong choices'] : []),
    ...([mcq.rationale, ...Object.values(mcq.choiceRationales)].some((text) => text.trim()) ? ['explanations'] : []),
  ].join(' and ');
  const became = mcq.answer.length === 1 ? 'The correct choice became the back.' : 'The correct choices became the back.';
  return made('defaulted', hidden ? `The ${hidden} are kept, but a card does not show them.` : became, [{
    ...base(mcq), kind: 'term', front: mcq.stem, back, ...(mcq.image !== undefined ? { image: mcq.image } : {}),
    ext: { ...mcq.ext, fromMcq },
  }]);
};

const mcqToCloze: Rule = (item) => {
  const mcq = item as McqItem;
  const answer = mcq.choices.find((choice) => choice.id === mcq.answer[0])?.text.trim() ?? '';
  if (mcq.answerType !== 'single' || !answer || answer.split(/\s+/).length > 3) {
    return refuse('Only a question with one answer of up to three words can become a fill-in.');
  }
  const text = oneBlank(`${mcq.stem} `, answer, '');
  if (text === undefined) return refuse(UNWRITABLE_BLANK);
  const distractors = mcq.choices.filter((choice) => choice.id !== mcq.answer[0]).map((choice) => choice.text);
  const fromMcq = structuredClone({
    rationale: mcq.rationale, choiceRationales: mcq.choiceRationales, ...(mcq.image !== undefined ? { image: mcq.image } : {}),
  });
  return made('defaulted', 'The question became a sentence with the answer blanked. Check it.', [
    { ...base(mcq), kind: 'cloze', text, distractors, ext: { ...mcq.ext, fromMcq } },
  ]);
};

/** Between the accepted answers of one blank, on the back of its card. */
const OR = '; or ';

/** The answers a card made from a blank accepts, or undefined when it has only one or its back has been changed since. */
export function acceptedAnswers(back: string, ext: ItemBase['ext']): string[] | undefined {
  const answers = (ext?.fromCloze as { answers?: unknown } | undefined)?.answers;
  if (!Array.isArray(answers) || !answers.every((answer): answer is string => typeof answer === 'string')) return undefined;
  return answers.length > 1 && answers.join(OR) === back ? answers : undefined;
}

const clozeToTerm: Rule = (item) => {
  const cloze = item as ClozeItem;
  const blanks = blanksOf(cloze.text);
  if (!blanks) return refuse('It has no blank with a word in it.');
  return made('defaulted', 'Each blank became its own card.', blanks.map((blank, i): Draft<TermItem> => ({
    ...base(cloze), kind: 'term', front: withGap(cloze.text, blanks, i), back: [blank.word, ...blank.alts].join(OR),
    ...(blank.alts.length ? { ext: { ...cloze.ext, fromCloze: { answers: [blank.word, ...blank.alts] } } } : {}),
  })));
};

const clozeToMcq: Rule = (item, { words, right }) => {
  const cloze = item as ClozeItem;
  const blanks = blanksOf(cloze.text);
  if (!blanks || blanks.length !== 1) return refuse('Only a fill-in with exactly one blank can become a question.');
  const { word } = blanks[0]!;
  const random = seeded(cloze.id);
  // Another accepted answer, here or in a fill-in with the same sentence, is never offered as a wrong one.
  const same = right().get(`cloze\n${askedBy(cloze.text, blanks, 0)}`)!;
  const wrong = distinct(cloze.distractors, []).filter((text) => !same.keys.has(normalize(text)));
  if (wrong.length < 2) wrong.push(...draw(words(), 2 - wrong.length, same, wrong, random));
  if (wrong.length < 2) return refuse('Too few different answers to make choices.');
  const texts = shuffled([word, ...wrong], random);
  return made('defaulted', 'We made the choices from the answer and the wrong words. Check them.', [
    question(cloze, withGap(cloze.text, blanks, 0), texts, texts.indexOf(word)),
  ]);
};

const sortToTerm: Rule = (item) => {
  const sort = item as SortItem;
  const names = new Map(sort.groups.map((group) => [group.id, group.name]));
  return made('converted', 'Each entry became a card with its group on the back.', sort.entries.map((entry): Draft<TermItem> => ({
    ...base(sort), kind: 'term', front: entry.text, back: names.get(entry.group) ?? '',
  })));
};

const sortToMcq: Rule = (item) => {
  const sort = item as SortItem;
  const names = sort.groups.map((group) => group.name);
  if (distinct(names, []).length !== names.length) return refuse('Two of its groups have names that read the same.');
  return made('converted', 'Each entry became a question about its group.', sort.entries.map((entry) =>
    question(sort, `Which group does “${entry.text}” belong to?`, names, sort.groups.findIndex((group) => group.id === entry.group))));
};

const mathTo = (target: MathTarget): Rule => (item, { rounding }) => convertMath(item as MathItem, target, rounding);
const caseTo = (target: MathTarget): Rule => (item) => convertCase(item as CaseItem, target);

/** One row of the table per `source>target`. `term` to `sort` works on all the cards at once: see `termsToSort`. */
const RULES: Partial<Record<`${ItemKind}>${ItemKind}`, Rule>> = {
  'term>mcq': termToMcq,
  'term>cloze': termToCloze,
  'mcq>term': mcqToTerm,
  'mcq>cloze': mcqToCloze,
  'cloze>term': clozeToTerm,
  'cloze>mcq': clozeToMcq,
  'sort>term': sortToTerm,
  'sort>mcq': sortToMcq,
  'math>mcq': mathTo('mcq'),
  'math>cloze': mathTo('cloze'),
  'math>term': mathTo('term'),
  'case>mcq': caseTo('mcq'),
  'case>cloze': caseTo('cloze'),
  'case>term': caseTo('term'),
};

const KIND_NAMES: Record<ItemKind, string> = {
  term: 'cards', mcq: 'questions', cloze: 'fill-in lines', occlusion: 'Label it pictures', sort: 'organizer sorts', diagram: 'diagrams',
  math: 'math problems', case: 'case studies', note: 'notebook pages',
};

/**
 * Why a pairing with no rule is refused. Cards to a page waits for a table block, which the notebook's document schema
 * (`islands/notebook/extensions.ts`) does not have (section 3.5).
 */
function noRule(source: string, target: ItemKind): string {
  if (source === 'occlusion' && target === 'term') return 'Label it sets stay in Label it.';
  if (!Object.hasOwn(KIND_NAMES, source)) return 'Cueory cannot use this kind of item here.';
  const name = KIND_NAMES[source as ItemKind];
  return `${name[0]!.toUpperCase()}${name.slice(1)} cannot become ${KIND_NAMES[target]}.`;
}

/** The first limit of its own kind that `item` breaks. */
function overLimit(item: NewItem | StudyItem): number | undefined {
  const texts: Array<[string, number]> = [];
  const counts: Array<[number, number]> = [];
  if (item.kind === 'term') {
    const card = item as TermItem;
    texts.push([card.front, LIMITS.term.front.max], [card.back, LIMITS.term.back.max]);
  } else if (item.kind === 'mcq') {
    const mcq = item as McqItem;
    counts.push([mcq.choices.length, LIMITS.mcq.choices.max]);
    texts.push([mcq.stem, LIMITS.mcq.stem.max], [mcq.rationale, LIMITS.mcq.rationale.max]);
    for (const choice of mcq.choices) texts.push([choice.text, LIMITS.mcq.choiceText.max]);
    for (const text of Object.values(mcq.choiceRationales)) texts.push([text, LIMITS.mcq.choiceRationale.max]);
  } else if (item.kind === 'cloze') {
    const cloze = item as ClozeItem;
    counts.push([cloze.distractors.length, LIMITS.cloze.distractors.max]);
    texts.push([cloze.text, LIMITS.cloze.text.max]);
    for (const text of cloze.distractors) texts.push([text, LIMITS.cloze.distractor.max]);
  }
  return counts.find(([n, max]) => n > max)?.[1] ?? texts.find(([text, max]) => text.length > max)?.[1];
}

/** True when a text the target kind requires is empty. */
function hasEmptyText(item: NewItem): boolean {
  if (item.kind === 'term') return !item.front.trim() || !item.back.trim();
  if (item.kind === 'mcq') return !item.stem.trim() || item.choices.some((choice) => !choice.text.trim());
  if (item.kind === 'cloze') return item.distractors.some((text) => !text.trim());
  return false;
}

/**
 * All the cards of the set make one `sort` item, grouped by identical backs. The item is derived from the first card.
 * Every card gets the same outcome, so each is still counted once.
 */
function termsToSort(cards: readonly TermItem[]): Outcome {
  // Answers that read the same are one group, under the first spelling.
  const names = new Map<string, string>();
  const keys = cards.map((card) => normalize(card.back));
  cards.forEach((card, i) => { if (!names.has(keys[i]!)) names.set(keys[i]!, card.back); });
  const groupKeys = [...names.keys()];
  const { groups, entries } = LIMITS.sort;
  if (names.size < groups.min || names.size > groups.max || cards.length < entries.min || cards.length > entries.max) {
    return refuse(`A sort needs ${entries.min} to ${entries.max} cards that share ${groups.min} to ${groups.max} answers.`);
  }
  const first = cards[0]!;
  const sameScope = cards.every((card) => JSON.stringify(card.scope) === JSON.stringify(first.scope));
  return made('defaulted', names.size < cards.length ? 'Cards with the same answer became one group.' : 'Each answer became a group.', [{
    kind: 'sort',
    status: cards.every((card) => card.status === first.status) ? first.status : 'draft',
    tags: [...new Set(cards.flatMap((card) => card.tags))],
    sourceIds: [...new Set(cards.flatMap((card) => card.sourceIds))],
    ...(sameScope && first.scope ? { scope: structuredClone(first.scope) } : {}),
    groups: [...names.values()].map((name, i) => ({ id: `g${i + 1}`, name })),
    entries: cards.map((card, i) => ({ id: `e${i + 1}`, text: card.front, group: `g${groupKeys.indexOf(keys[i]!) + 1}` })),
  }]);
}

/** A new id from `source`, shortened if needed to stay a valid item id, and not yet in `taken`. */
function newId(source: string, target: ItemKind, prefix: string, taken: Set<string>): string {
  const stem = `${prefix}${source}`.replace(/[^A-Za-z0-9._-]/g, '-');
  for (let n = 1; ; n += 1) {
    const suffix = `-to-${target}${n > 1 ? `-${n}` : ''}`;
    const id = stem.slice(0, LIMITS.item.id.max - suffix.length) + suffix;
    if (!taken.has(id)) {
      taken.add(id);
      return id;
    }
  }
}

export function convertSet(set: StudySet, target: ItemKind, opts: ConvertOptions = {}): ConvertResult {
  const now = opts.now ?? set.updated;
  const out: StudyItem[] = [];
  const result: Omit<ConvertResult, 'set'> = { converted: [], defaulted: [], refused: [], tooLong: [] };
  // New ids avoid every source id, not only the copied ones: otherwise `derivedFrom` could point at a new item.
  const taken = new Set(set.items.map((item) => item.id));

  const report = (sourceId: string, outcome: Outcome) => {
    const entry: Entry = { sourceId, reason: outcome.reason };
    if (outcome.list === 'tooLong') entry.limit = outcome.limit;
    if (outcome.steps) entry.steps = outcome.steps;
    result[outcome.list].push(entry);
  };
  const full = (more: number): boolean => out.length + more > LIMITS.set.items.max;
  const noRoom = (): Outcome => refuse(`The new set is full: it can hold at most ${LIMITS.set.items.max} items.`);
  /** Checks what a rule made against the target's limits, then adds it: all of a source's items, or none. */
  const add = (outcome: Outcome, sourceId: string): Outcome => {
    if (outcome.list !== 'converted' && outcome.list !== 'defaulted') return outcome;
    for (const item of outcome.items) {
      const limit = overLimit(item);
      if (limit !== undefined) return tooLong('Part of it would be over a limit.', limit);
      if (hasEmptyText(item)) return refuse('Part of it would be empty.');
    }
    if (full(outcome.items.length)) return noRoom();
    for (const item of outcome.items) {
      out.push({ ...item, id: newId(sourceId, target, opts.idPrefix ?? '', taken), derivedFrom: sourceId, created: now, updated: now });
    }
    return outcome;
  };

  /** What is missing from a card or question that is not finished. It is left out of everything, so it never spoils a whole sort. */
  const missing = (item: StudyItem): string | undefined => {
    if (item.kind === 'term' && (!(item as TermItem).front.trim() || !(item as TermItem).back.trim())) return 'One side is empty.';
    if (item.kind !== 'mcq') return undefined;
    if (!(item as McqItem).stem.trim()) return 'It has no question text.';
    return (item as McqItem).answer.length ? undefined : 'No correct choice is ticked.';
  };
  const terms = set.items.filter((item): item is TermItem => item.kind === 'term' && !missing(item));
  const clozes = once(() => set.items.flatMap((item) => {
    const { text } = item as ClozeItem;
    const blanks = item.kind === 'cloze' ? blanksOf(text) : undefined;
    return blanks ? [{ text, blanks }] : [];
  }));
  const context: Context = {
    backs: once(() => poolOf(terms.map((card) => card.back))),
    words: once(() => poolOf(clozes().flatMap(({ blanks }) => blanks.map((blank) => blank.word)))),
    right: once(() => rightAnswers([
      ...terms.map((card): [string, string[]] => [`term\n${normalize(card.front)}`, [card.back]]),
      ...clozes().flatMap(({ text, blanks }) => blanks.map(({ word, alts }, i): [string, string[]] => [`cloze\n${askedBy(text, blanks, i)}`, [word, ...alts]])),
    ])),
    rounding: opts.rounding ?? DEFAULT_ROUNDING,
  };

  const cards = target === 'sort' ? terms : [];
  const sorted = cards.length ? add(termsToSort(cards), cards[0]!.id) : undefined;

  for (const item of set.items) {
    const lacks = missing(item);
    if (lacks) {
      report(item.id, refuse(lacks));
    } else if (item.kind === target) {
      const limit = overLimit(item);
      if (limit !== undefined) report(item.id, tooLong('It is over a limit.', limit));
      else if (full(1)) report(item.id, noRoom());
      else {
        out.push(structuredClone(item));
        report(item.id, made('converted', 'Already this kind.', []));
      }
    } else if (sorted && item.kind === 'term') {
      report(item.id, sorted);
    } else {
      const rule = RULES[`${item.kind as ItemKind}>${target}`];
      report(item.id, rule ? add(rule(item, context), item.id) : refuse(noRule(item.kind, target)));
    }
  }

  return { set: { ...structuredClone({ ...set, items: [] }), items: out }, ...result };
}
