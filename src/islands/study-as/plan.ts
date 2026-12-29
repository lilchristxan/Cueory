/**
 * "Study this set as..." (docs/proposals/one-study-app.md, plan P10): what one set gives in another study tool. Plain
 * functions, no page code. The set a student is writing is only read; everything here works on copies.
 *
 * Nothing is dropped in silence: every card, question or line of the set is in exactly one list of the plan, and a
 * thing the tool cannot show is named in `notes`.
 */
import { acceptedAnswers, convertSet } from '../../study-set/convert';
import { linesToSet, setToLines, type FillInSet } from '../../study-set/adapters/fill-in';
import { deckToSet, setToDeck } from '../../study-set/adapters/flashcards';
import { setToOrganizer } from '../../study-set/adapters/organizer';
import { quizToSet, setToQuiz } from '../../study-set/adapters/practice-quiz';
import { LIMITS, type ClozeItem, type ItemKind, type McqItem, type SortItem, type StudyItem, type StudySet, type TermItem } from '../../study-set/types';
import { blanksOf, flatText, parseLine, practiceLines, type Line } from '../fillin/model';
import type { Card, Deck } from '../flashcards/deck';
import { normalize, type LearnCard } from '../learn';
import type { OrganizerSet } from '../organizer';
import { LIMITS as QUIZ_LIMITS, type Quiz } from '../practicequiz/quiz';

export type ModeId = 'cards' | 'learn' | 'quiz' | 'fill-in' | 'organizer';

export interface Mode {
  id: ModeId;
  label: string;
  kind: ItemKind;
  /** What it opens, one and many. */
  one: string;
  many: string;
  /** The builders whose sets some rule can turn into this (section 3.5). Every builder's when left out. */
  from?: ReadonlyArray<Source['tool']>;
  /** The most items the tool opens at once, and how it says so. */
  cap?: { max: number; reason: string };
}

/**
 * Matching stays hidden (config/modes.ts). Label it is not here: it needs a picture, no other kind can become one
 * (section 3.5), and none of these builders makes a set with one, so it could not open anything.
 */
export const MODES: readonly Mode[] = [
  { id: 'cards', label: 'Cards', kind: 'term', one: 'card', many: 'cards' },
  { id: 'learn', label: 'Learn', kind: 'term', one: 'card', many: 'cards' },
  { id: 'quiz', label: 'Practice quiz', kind: 'mcq', one: 'question', many: 'questions', cap: { max: QUIZ_LIMITS.questions, reason: `A quiz holds up to ${QUIZ_LIMITS.questions} questions.` } },
  { id: 'fill-in', label: 'Fill-in', kind: 'cloze', one: 'fill-in', many: 'fill-ins', cap: { max: 300, reason: 'A fill-in holds up to 300 lines.' } },
  { id: 'organizer', label: 'Organizer', kind: 'sort', one: 'organizer', many: 'organizers', from: ['cards'], cap: { max: 1, reason: 'The organizer opens one sort at a time.' } },
];

/** What a builder has on screen. */
export type Source =
  | { tool: 'cards'; deck: Deck }
  | { tool: 'quiz'; quiz: Quiz }
  | { tool: 'fill-in'; fillIn: FillInSet };

/** The tools to offer in a builder: not its own, which has its own button there, and none that could never open the set. */
export const modesFor = (tool: Source['tool']): Mode[] => MODES.filter(({ id, from }) => id !== tool && (!from || from.includes(tool)));

export interface Row {
  sourceId: string;
  label: string;
  reason: string;
  limit?: number;
}

export interface Opened {
  set: StudySet;
  /** Written parts that cannot be an item of a study set, so no tool can use them. */
  left: Row[];
  /** Pictures that stay with the builder. */
  pictures: number;
}

export function openSource(source: Source, id: string, now: string): Opened {
  const made = { id, now };
  if (source.tool === 'cards') return { set: deckToSet(source.deck, made), left: [], pictures: 0 };
  if (source.tool === 'quiz') {
    const { set, picturesLeftOut } = quizToSet(source.quiz, made);
    return { set, left: [], pictures: picturesLeftOut.length };
  }
  const set = linesToSet(source.fillIn, made);
  const kept = new Set(set.items.map((item) => item.id));
  const left = source.fillIn.lines.filter((line) => !kept.has(line.id) && flatText(line).trim() !== '').map((line): Row => ({
    sourceId: line.id, label: flatText(line),
    reason: blanksOf(line).length ? 'An answer has a bracket or a bar in it.' : 'It has no blank.',
  }));
  return { set, left, pictures: 0 };
}

/** The words a student knows an item by. */
export function labelOf(item: StudyItem): string {
  if (item.kind === 'term') return (item as TermItem).front.trim() || (item as TermItem).back;
  if (item.kind === 'mcq') return (item as McqItem).stem.trim() || 'Question with no text';
  if (item.kind === 'cloze') return flatText(parseLine((item as ClozeItem).text, item.id));
  const { title } = item as { title?: unknown };
  return typeof title === 'string' && title.trim() ? title : item.kind;
}

export interface Fault {
  reason: string;
  limit?: number;
}

const EMPTY: Fault = { reason: 'Part of it is empty.' };
/** The board's own limits (organizer.ts). */
const SORT_NAME = 200;
const SORT_TEXT = 1000;

/** Why `item` cannot be studied, or undefined when it can. Also checks what a student types into the edit form. */
export function faultOf(item: StudyItem, mode: ModeId): Fault | undefined {
  const texts: Array<[string, number]> = [];
  if (item.kind === 'term') {
    const card = item as TermItem;
    texts.push([card.front, LIMITS.term.front.max], [card.back, LIMITS.term.back.max]);
    if (mode === 'learn' && card.back.trim() && !normalize(card.back)) return { reason: 'Its answer has no word or number to type.' };
  } else if (item.kind === 'mcq') {
    const mcq = item as McqItem;
    texts.push([mcq.stem, LIMITS.mcq.stem.max], ...mcq.choices.map((choice): [string, number] => [choice.text, LIMITS.mcq.choiceText.max]));
    if (mcq.choices.length < LIMITS.mcq.choices.min) return { reason: 'It needs at least two choices.' };
    if (!mcq.answer.some((id) => mcq.choices.some((choice) => choice.id === id))) return { reason: 'It has no correct choice.' };
    if (new Set(mcq.choices.map((choice) => normalize(choice.text) || choice.text)).size < mcq.choices.length) return { reason: 'Two of its choices read the same.' };
  } else if (item.kind === 'cloze') {
    const { text } = item as ClozeItem;
    texts.push([text, LIMITS.cloze.text.max]);
    if (text.trim() && !blanksOf(parseLine(text, item.id)).length) return { reason: 'It has no blank.' };
  } else if (item.kind === 'sort') {
    const sort = item as SortItem;
    texts.push(...sort.groups.map((group): [string, number] => [group.name, SORT_NAME]), ...sort.entries.map((entry): [string, number] => [entry.text, SORT_TEXT]));
  }
  if (texts.some(([text]) => !text.trim())) return EMPTY;
  const over = texts.find(([text, max]) => text.length > max);
  return over && { reason: 'Part of it is too long.', limit: over[1] };
}

/** An item we filled in, for the student to check and change. */
export interface Review {
  item: StudyItem;
  reason: string;
  /** The words of the student's own it was made from, to tell later whether they have changed. */
  source: string;
}

export interface Plan {
  mode: Mode;
  /** Only the items this tool opens. A copy: the student's own set is not in it. */
  set: StudySet;
  total: number;
  converted: Row[];
  defaulted: Row[];
  refused: Row[];
  tooLong: Row[];
  /** The items behind `defaulted`. */
  review: Review[];
  notes: string[];
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function planFor({ set, left, pictures }: Opened, id: ModeId): Plan {
  const mode = MODES.find((each) => each.id === id)!;
  const labels = new Map(set.items.map((item) => [item.id, labelOf(item)]));
  // `convertSet` refuses these itself. Taken out here too, so a half-written card never reaches a study screen.
  const half = new Set(set.items.filter((item) => item.kind === 'term' && [item.front, item.back].some((side) => !String(side).trim())).map((item) => item.id));
  const result = convertSet({ ...set, items: set.items.filter((item) => !half.has(item.id)) }, mode.kind);
  const lists = Object.fromEntries((['converted', 'defaulted', 'refused', 'tooLong'] as const).map((name) =>
    [name, result[name].map(({ sourceId, reason, limit }): Row => ({ sourceId, label: labels.get(sourceId) ?? sourceId, reason, ...(limit === undefined ? {} : { limit }) }))],
  )) as Record<'converted' | 'defaulted' | 'refused' | 'tooLong', Row[]>;
  let items = result.set.items;

  /** The parts of the set that `item` came from. One sort is made from all the cards that were filled in. */
  const sourcesOf = (item: StudyItem): string[] => {
    if (labels.has(item.id)) return [item.id];
    return mode.kind === 'sort' ? lists.defaulted.map((row) => row.sourceId) : [item.derivedFrom!];
  };
  /** Takes the sources out of the plan, whole, and says why. */
  const leaveOut = (sources: ReadonlySet<string>, fault: Fault) => {
    items = items.filter((item) => !sourcesOf(item).some((source) => sources.has(source)));
    const rows = [...lists.converted, ...lists.defaulted].filter((row) => sources.has(row.sourceId));
    lists.converted = lists.converted.filter((row) => !sources.has(row.sourceId));
    lists.defaulted = lists.defaulted.filter((row) => !sources.has(row.sourceId));
    (fault.limit === undefined ? lists.refused : lists.tooLong).push(...rows.map(({ sourceId, label }) => ({ sourceId, label, ...fault })));
  };

  for (const item of [...items]) {
    const fault = items.includes(item) ? faultOf(item, id) : undefined;
    if (fault) leaveOut(new Set(sourcesOf(item)), fault);
  }
  if (mode.cap && items.length > mode.cap.max) {
    // Whole sources only: from the first one that does not fit, the rest stay out.
    const kept = new Set(items.slice(0, mode.cap.max).flatMap(sourcesOf));
    for (const item of items.slice(mode.cap.max)) for (const source of sourcesOf(item)) kept.delete(source);
    leaveOut(new Set(items.flatMap(sourcesOf).filter((source) => !kept.has(source))), { reason: mode.cap.reason });
  }
  lists.refused.unshift(...[...half].map((sourceId): Row => ({ sourceId, label: labels.get(sourceId)!, reason: 'One side is empty.' })));
  lists.refused.push(...left);

  const reasons = new Map(lists.defaulted.map((row) => [row.sourceId, row.reason]));
  const byId = new Map(set.items.map((item) => [item.id, item]));
  const wordsOf = (ids: readonly string[]): string => JSON.stringify(ids.map((each) => ({ ...byId.get(each), created: '', updated: '' })));
  const planned: StudySet = { ...result.set, items };
  const shown = pictures + (id === 'quiz' ? 0 : set.items.filter((item) => 'image' in item && item.image !== undefined).length);
  const notes = [
    ...(shown ? [`${plural(shown, 'picture is', 'pictures are')} not shown here.`] : []),
    ...notesOf(planned, id),
  ];
  return {
    mode, set: planned, total: set.items.length + left.length, ...lists, notes,
    review: items.flatMap((item) => {
      const reason = reasons.get(sourcesOf(item)[0]!);
      return reason === undefined ? [] : [{ item, reason, source: wordsOf(sourcesOf(item)) }];
    }),
  };
}

/** What the tool itself does not show of the items it opens, as its adapter reports it. */
function notesOf(set: StudySet, id: ModeId): string[] {
  if (id === 'quiz') {
    const { choiceNotes } = setToQuiz(set);
    return choiceNotes.length ? [`${plural(choiceNotes.length, 'question has', 'questions have')} notes on single choices that are not shown here.`] : [];
  }
  if (id !== 'fill-in') return [];
  const { withDistractors, changed } = setToLines(set);
  return [
    ...(withDistractors.length ? [`${plural(withDistractors.length, 'fill-in has', 'fill-ins have')} wrong choices that are not shown here.`] : []),
    ...(changed.length ? [`${plural(changed.length, 'fill-in has', 'fill-ins have')} different spacing here.`] : []),
  ];
}

/** The plan's set with the student's changes to the items we filled in. */
export function withEdits(set: StudySet, edits: ReadonlyMap<string, StudyItem>): StudySet {
  return { ...set, items: set.items.map((item) => edits.get(item.id) ?? item) };
}

/** What each tool's study screen takes. */
export type View =
  | { mode: 'cards'; title: string; cards: Card[] }
  | { mode: 'learn'; title: string; cards: LearnCard[] }
  | { mode: 'quiz'; title: string; quiz: Quiz }
  | { mode: 'fill-in'; title: string; lines: Line[] }
  | { mode: 'organizer'; title: string; sort: OrganizerSet };

export function viewOf(set: StudySet, mode: ModeId): View {
  const { title } = set;
  switch (mode) {
    case 'cards': return { mode, title, cards: setToDeck(set).deck.cards };
    case 'learn': return {
      mode, title,
      cards: set.items.map((item) => {
        const { front, back, blank, ext } = item as TermItem;
        const accept = acceptedAnswers(back, ext);
        return { front, back, ...(blank === undefined || !normalize(blank) ? {} : { blank }), ...(accept ? { accept } : {}) };
      }),
    };
    case 'quiz': return { mode, title, quiz: setToQuiz(set).quiz };
    case 'fill-in': return { mode, title, lines: practiceLines(setToLines(set).lines) };
    case 'organizer': return { mode, title, sort: setToOrganizer(set).sorts[0]! };
  }
}

/** Why Study is unavailable for `plan`, or undefined when at least one item is ready. Reuses the plan's own reasons. */
export function unavailableReason(plan: Plan): string | undefined {
  if (plan.set.items.length > 0) return undefined;
  const reasons = [...new Set([...plan.refused, ...plan.tooLong].map((row) => row.reason).filter(Boolean))];
  if (reasons.length === 1) return reasons[0];
  if (reasons.length > 1) return `${reasons[0]} (${reasons.length - 1} more ${reasons.length - 1 === 1 ? 'reason' : 'reasons'} above.)`;
  return `Nothing is ready for ${plan.mode.label} yet.`;
}
