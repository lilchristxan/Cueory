/**
 * What the import and export dialog needs to know about each tool that uses it (docs/proposals/one-study-app.md, plan P9):
 * its words, the kind of item it works with, and how its own data becomes a study set and comes back.
 */
import { newId as newLineId, serializeLine, type Line } from '../islands/fillin/model';
import { filledCards, type Deck } from '../islands/flashcards/deck';
import { exportPagesJson } from '../islands/notebook/io';
import { newId as newPageId, type NotebookPage } from '../islands/notebook/pages';
import { isBlankQuestion, LIMITS as QUIZ, newId as newQuizId, type Quiz } from '../islands/practicequiz/quiz';
import { linesToSet, setToLines } from './adapters/fill-in';
import { deckToSet, setToDeck } from './adapters/flashcards';
import { pagesToSet, setToPages } from './adapters/notebook';
import { toDrawioXml } from '../islands/diagramdrawio';
import { diagramToSet, setToDiagrams, type NamedDiagram } from './adapters/diagram';
import { boardToSet, setToBoards, type LabelBoard } from './adapters/labelit';
import { quizToSet, setToQuiz } from './adapters/practice-quiz';
import { fillInCsv } from './older/fill-in';
import { flashcardsCsv } from './older/flashcards';
import { quizCsv } from './older/quiz';
import type { ClozeItem, DiagramItem, ItemKind, McqItem, NoteItem, OcclusionItem, StudyItem, StudySet, TermItem } from './types';

export interface Natives {
  flashcards: Deck;
  quiz: Quiz;
  'fill-in': { title: string; lines: Line[] };
  notebook: { title: string; pages: NotebookPage[] };
  'label-it': { boards: LabelBoard[]; lastId: number };
  diagram: { diagrams: NamedDiagram[] };
}
export type Mode = keyof Natives;

export interface NewSet {
  id: string;
  now: string;
}

/** One row of the preview. */
export interface Preview {
  text: string;
  detail?: string;
  choices?: Array<{ text: string; correct: boolean }>;
}

export interface OlderFile {
  name: string;
  /** Ends the file name, so it never has the same name as another file of the same set. */
  suffix: string;
  extension: string;
  mime: string;
  text: string;
  /** What this file has no place for. */
  left: string[];
}

export interface Tool<N> {
  kind: ItemKind;
  /** One and many: "card", "cards". */
  words: readonly [string, string];
  title: string;
  pasteLabel: string;
  fileLabel: string;
  listLabel: string;
  countId: string;
  fileTypes: readonly string[];
  /** The file name when there is no title. */
  untitled: string;
  /** Fields of an item this tool has no place for. */
  drops: readonly string[];
  /** True when the tool holds one board at a time, so importing replaces after asking and picks one when a file holds several. */
  singleBoard?: boolean;
  /** True when only study-set JSON is supported (no paste tab or CSV export). */
  jsonOnly?: boolean;
  /** The most the tool holds, and how the screen says so. */
  max?: { items: number; reason: string };
  count(native: N): number;
  toSet(native: N, info: NewSet): { set: StudySet; pictures: number; picturesOverCap?: string[]; leftOut?: string[] };
  /** New ids throughout, so nothing in the tool can be replaced by mistake. */
  fromSet(set: StudySet): N;
  /** What is over one of the tool's own limits. */
  tooLong?(item: StudyItem): { reason: string; limit: number } | undefined;
  previews(set: StudySet): Preview[];
  older?(native: N): OlderFile;
}

/** The titles the adapters and the CSV reader give a set without one. They are never taken over as a title. */
const PLACEHOLDERS: readonly string[] = ['New set', 'New quiz', 'New fill-in'];
export const realTitle = (title: string): string => (PLACEHOLDERS.includes(title.trim()) ? '' : title);

const CSV = 'text/csv;charset=utf-8';
const BOM = '\uFEFF';
const TABLE_TYPES = ['.cueory.json', '.csv', '.tsv', '.txt'] as const;

/** What an adapter could not carry, one line for each: the part, when there is one, and why. */
export const leftOutLines = (entries: ReadonlyArray<{ part?: string; reason: string }>): string[] =>
  entries.map(({ part, reason }) => (part ? `${part}: ${reason}` : reason));

export function previewOf(item: StudyItem): Preview {
  if (item.kind === 'term') return { text: (item as TermItem).front, detail: (item as TermItem).back };
  if (item.kind === 'cloze') return { text: (item as ClozeItem).text };
  if (item.kind === 'note') return { text: (item as NoteItem).title };
  if (item.kind === 'mcq') {
    const { stem, choices, answer } = item as McqItem;
    return { text: stem, choices: choices.map(({ id, text }) => ({ text, correct: answer.includes(id) })) };
  }
  if (item.kind === 'occlusion') return { text: 'Picture', detail: counted(((item as OcclusionItem).masks ?? []).length, 'mask') };
  if (item.kind === 'diagram') return { text: 'Diagram', detail: counted(((item as DiagramItem).shapes ?? []).length, 'shape') };
  const title = (item as Record<string, unknown>).title;
  return { text: typeof title === 'string' && title ? title : item.id };
}

const flashcards: Tool<Deck> = {
  kind: 'term', words: ['card', 'cards'], title: 'cards', pasteLabel: 'Paste your cards', fileLabel: 'Study set or CSV file',
  listLabel: 'Cards to import', countId: 'flashcards-import-count', fileTypes: TABLE_TYPES, untitled: 'flashcards', drops: ['blank', 'image'],
  count: (deck) => filledCards(deck).length,
  toSet: (deck, info) => ({ set: deckToSet(deck, info), pictures: 0 }),
  fromSet: (set) => {
    const { deck } = setToDeck(set);
    return { ...deck, title: realTitle(deck.title), cards: filledCards(deck) };
  },
  previews: (set) => set.items.map(previewOf),
  older: (deck) => ({
    name: 'Flashcards CSV', suffix: 'flashcards', extension: 'csv', mime: CSV, text: BOM + flashcardsCsv(filledCards(deck)), left: deck.title.trim() ? ['the title'] : [],
  }),
};

const quiz: Tool<Quiz> = {
  kind: 'mcq', words: ['question', 'questions'], title: 'questions', pasteLabel: 'Paste your questions', fileLabel: 'Choose a file to import',
  listLabel: 'Questions to import', countId: 'pq-import-count', fileTypes: TABLE_TYPES, untitled: 'practice-quiz', drops: ['choiceRationales'],
  max: { items: QUIZ.questions, reason: `A quiz holds up to ${QUIZ.questions} questions.` },
  count: (value) => value.questions.filter((question) => !isBlankQuestion(question)).length,
  toSet: (value, info) => {
    const { set, picturesLeftOut } = quizToSet(value, info);
    const byId = new Map(value.questions.map((q, index) => [q.id, { q, index }]));
    const picturesOverCap = picturesLeftOut
      .filter((qid) => {
        const hit = byId.get(qid)?.q;
        return Boolean(hit && hit.asset?.path === hit.image);
      })
      .map((qid) => {
        const hit = byId.get(qid);
        return hit?.q.text.trim() || `Question ${(hit?.index ?? 0) + 1}`;
      });
    return { set, pictures: picturesLeftOut.length - picturesOverCap.length, ...(picturesOverCap.length ? { picturesOverCap } : {}) };
  },
  fromSet: (set) => {
    const { quiz: { title, questions } } = setToQuiz(set);
    return {
      title: realTitle(title),
      questions: questions.map((question) => ({
        ...question, id: newQuizId('q'), choices: question.choices.map((choice) => ({ ...choice, id: newQuizId('c') })),
      })),
    };
  },
  tooLong: (item) => {
    const { stem, choices, rationale } = item as McqItem;
    if (stem.length > QUIZ.question) return { reason: 'The question is too long.', limit: QUIZ.question };
    if (choices.some(({ text }) => text.length > QUIZ.choice)) return { reason: 'A choice is too long.', limit: QUIZ.choice };
    if (rationale.length > QUIZ.explanation) return { reason: 'The explanation is too long.', limit: QUIZ.explanation };
    return undefined;
  },
  previews: (set) => set.items.map(previewOf),
  older: (value) => {
    const pictures = value.questions.filter((question) => question.image !== '').length;
    const selectAll = value.questions.filter((question) => question.answerType === 'multiple' && question.choices.filter((choice) => choice.correct).length < 2).length;
    return {
      name: 'Quiz CSV', suffix: 'quiz', extension: 'csv', mime: CSV, text: quizCsv({ ...value, questions: value.questions.filter((question) => !isBlankQuestion(question)) }),
      left: [
        ...(value.title.trim() ? ['the title'] : []),
        ...(pictures ? [`${pictures} ${pictures === 1 ? 'picture' : 'pictures'}`] : []),
        ...(selectAll ? [`${selectAll} select-all ${selectAll === 1 ? 'setting' : 'settings'}`] : []),
      ],
    };
  },
};

const written = (lines: readonly Line[]): Line[] => lines.filter((line) => serializeLine(line).trim() !== '');

const fillIn: Tool<Natives['fill-in']> = {
  kind: 'cloze', words: ['line', 'lines'], title: 'lines', pasteLabel: 'Paste your lines', fileLabel: 'Study set or CSV file',
  listLabel: 'Lines to import', countId: 'fill-in-import-count', fileTypes: TABLE_TYPES, untitled: 'fill-in', drops: ['distractors'],
  max: { items: 300, reason: 'A fill-in holds up to 300 lines.' },
  count: ({ lines }) => written(lines).length,
  toSet: (value, info) => ({ set: linesToSet(value, info), pictures: 0 }),
  fromSet: (set) => {
    const { title, lines } = setToLines(set);
    return { title: realTitle(title), lines: lines.map((line) => ({ ...line, id: newLineId() })) };
  },
  // Lines without a blank are not items of the set, so the rows come from the tool's own lines.
  previews: (set) => setToLines(set).lines.map((line) => ({ text: serializeLine(line) })),
  older: ({ title, lines }) => ({
    name: 'Fill-in CSV', suffix: 'fill-in', extension: 'csv', mime: CSV, text: BOM + fillInCsv(written(lines)), left: title.trim() ? ['the title'] : [],
  }),
};

const notebook: Tool<Natives['notebook']> = {
  kind: 'note', words: ['page', 'pages'], title: 'pages', pasteLabel: 'Paste your page', fileLabel: 'Notebook file to import',
  listLabel: 'Pages to import', countId: 'notebook-import-count', fileTypes: ['.cueory.json', '.json', '.md', '.markdown', '.txt', '.csv', '.tsv'],
  untitled: 'notebook', drops: ['provenance', 'trashedAt'],
  count: ({ pages }) => pages.length,
  toSet: ({ title, pages }, info) => ({ set: pagesToSet(pages, { ...info, title }), pictures: 0 }),
  fromSet: (set) => {
    const { pages } = setToPages(set);
    const ids = new Map(pages.map((page) => [page.id, newPageId()]));
    return { title: set.title, pages: pages.map((page) => ({ ...page, id: ids.get(page.id)!, parentId: page.parentId === null ? null : ids.get(page.parentId) ?? null })) };
  },
  previews: (set) => set.items.map(previewOf),
  older: ({ pages }) => {
    const trashed = pages.filter((page) => page.trashed).length;
    return {
      name: 'Notebook backup', suffix: 'backup', extension: 'json', mime: 'application/json;charset=utf-8', text: exportPagesJson(pages),
      left: [
        ...(trashed ? [`${trashed} ${trashed === 1 ? 'page' : 'pages'} in the Trash`] : []),
        ...(pages.some((page) => page.parentId !== null && !page.trashed) ? ['which pages sit under another page'] : []),
      ],
    };
  },
};

const counted = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

const labelIt: Tool<Natives['label-it']> = {
  kind: 'occlusion', words: ['picture', 'pictures'], title: 'study set', pasteLabel: 'Paste your study set', fileLabel: 'Study set file',
  listLabel: 'Pictures to import', countId: 'labelit-import-count', fileTypes: ['.cueory.json'], untitled: 'label-it', drops: [],
  singleBoard: true, jsonOnly: true,
  // A picture with nothing drawn on it is nothing to export.
  count: ({ boards }) => boards.filter(({ shapes }) => shapes.length > 0).length,
  toSet: ({ boards }, info) => {
    const { set, leftOut } = boardToSet(boards[0]!, info);
    return { set, pictures: 0, leftOut: leftOutLines(leftOut) };
  },
  fromSet: (set) => {
    const { boards, lastId } = setToBoards(set);
    return { boards, lastId };
  },
  previews: (set) => setToBoards(set).boards.map((board, index) => ({
    text: board.header.trim() || `Picture ${index + 1}`,
    detail: counted(board.shapes.length, 'shape'),
  })),
};

const diagram: Tool<Natives['diagram']> = {
  kind: 'diagram', words: ['diagram', 'diagrams'], title: 'study set', pasteLabel: 'Paste your study set', fileLabel: 'Study set file',
  listLabel: 'Diagrams to import', countId: 'diagram-import-count', fileTypes: ['.cueory.json'], untitled: 'diagram', drops: [],
  singleBoard: true, jsonOnly: true,
  count: ({ diagrams }) => diagrams.filter((named) => named.diagram.shapes.length > 0).length,
  toSet: ({ diagrams }, info) => ({ set: diagramToSet(diagrams[0]!, info), pictures: 0 }),
  fromSet: (set) => ({ diagrams: setToDiagrams(set).diagrams }),
  previews: (set) => setToDiagrams(set).diagrams.map((named, index) => ({
    text: named.title.trim() || `Diagram ${index + 1}`,
    detail: `${counted(named.diagram.shapes.length, 'shape')}, ${counted(named.diagram.links.length, 'link')}`,
  })),
  older: ({ diagrams }) => ({
    name: 'Diagram (.drawio)', suffix: 'diagram', extension: 'drawio', mime: 'application/xml;charset=utf-8',
    text: toDrawioXml(diagrams[0]!.diagram), left: [],
  }),
};

const TOOLS: { [M in Mode]: Tool<Natives[M]> } = { flashcards, quiz, 'fill-in': fillIn, notebook, 'label-it': labelIt, diagram };

export const toolFor = <M extends Mode>(mode: M): Tool<Natives[M]> => TOOLS[mode];
