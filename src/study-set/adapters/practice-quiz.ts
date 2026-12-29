/**
 * The practice quiz to and from a study set (docs/proposals/one-study-app.md, plan P4b). A question is an `mcq` item.
 *
 * Nothing is cut or repaired here: a question that is not finished goes into the set as it is, and `validate` names what
 * is missing. Only questions and choices with nothing in them are left out, as the quiz itself does.
 */
import type { Choice, Question, Quiz } from '../../islands/practicequiz/quiz';
import { EMBEDDED, isEmbedded } from '../picture';
import type { Asset, ChoiceId, McqItem, StudyItem, StudySet } from '../types';

export interface NewSet {
  /** The set's own id, kept forever. */
  id: string;
  /** ISO 8601 UTC time. */
  now: string;
}

/**
 * A quiz question with two things the quiz does not keep itself. Both are optional, so this is still a `Question`.
 */
export interface QuizQuestion extends Question {
  /**
   * `multiple` when a question with one correct choice was written as select-all-that-apply. The quiz works its type out
   * from the ticks and would otherwise turn it into a single-answer question.
   */
  answerType?: 'multiple';
  /** The set's record of the picture in `image`, with its description and credit. */
  asset?: Asset;
}

export interface QuizView {
  quiz: { title: string; questions: QuizQuestion[] };
  /** Ids of the items the quiz cannot use. They stay in the set. */
  skipped: string[];
  /** Ids of questions with explanations for single choices, which the quiz has no place for. They stay in the set. */
  choiceNotes: string[];
}

export interface QuizExport {
  set: StudySet;
  /** Ids of questions whose own picture is not in the set: a study set holds only pictures that are on this site. */
  picturesLeftOut: string[];
}

/** The title a quiz without one gets, because a set needs a title. */
const UNTITLED = 'New quiz';
const CHOICE_IDS: readonly ChoiceId[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isMcq = (item: StudyItem): item is McqItem => item.kind === 'mcq';
const written = (text: string): boolean => text.trim() !== '';
const isBlank = (question: Question): boolean =>
  !written(question.text) && !written(question.explanation) && question.image === '' && !question.choices.some((choice) => written(choice.text));

function mcqItem(question: QuizQuestion, now: string): McqItem {
  const choices = question.choices.filter((choice) => written(choice.text));
  // The quiz allows eight choices, one for each id. A ninth would get an id the validator refuses, not a repeated one.
  const idOf = (index: number): ChoiceId => CHOICE_IDS[index] ?? (`choice-${index + 1}` as ChoiceId);
  const answer = choices.flatMap((choice, index) => (choice.correct ? [idOf(index)] : []));
  return {
    id: question.id, kind: 'mcq', status: 'draft', tags: [], sourceIds: [], created: now, updated: now, stem: question.text,
    answerType: answer.length >= 2 || question.answerType === 'multiple' ? 'multiple' : 'single',
    choices: choices.map((choice, index) => ({ id: idOf(index), text: choice.text })), answer,
    rationale: question.explanation, choiceRationales: {},
  };
}

const sameAsset = (a: Asset, b: Asset): boolean =>
  a.path === b.path && a.alt === b.alt && a.credit === b.credit && a.width === b.width && a.height === b.height && a.kind === b.kind;

/**
 * Adds a picture and returns its id. Questions from two sets can use one id for two pictures, or for one picture with
 * another description or credit: the second gets a number, so both records are kept.
 */
function addAsset(assets: Map<string, Asset>, asset: Asset): string {
  let id = asset.id;
  for (let n = 2; assets.has(id) && !sameAsset(assets.get(id)!, asset); n += 1) id = `${asset.id}-${n}`;
  assets.set(id, { ...asset, id });
  return id;
}

export function quizToSet(quiz: Quiz, { id, now }: NewSet): QuizExport {
  const assets = new Map<string, Asset>();
  const picturesLeftOut: string[] = [];
  let embeddedCount = 0;
  const items = (quiz.questions as QuizQuestion[]).filter((question) => !isBlank(question)).map((question) => {
    const item = mcqItem(question, now);
    if (question.image === '') return item;
    if (question.asset?.path !== question.image) {
      picturesLeftOut.push(question.id);
      return item;
    }
    const existing = [...assets.values()].find((entry) => sameAsset(entry, question.asset!));
    if (existing) return { ...item, image: existing.id };
    if (isEmbedded(question.asset.path)) {
      if (embeddedCount >= EMBEDDED.perSet) {
        picturesLeftOut.push(question.id);
        return item;
      }
      embeddedCount += 1;
    }
    return { ...item, image: addAsset(assets, question.asset) };
  });
  const untitled = !written(quiz.title);
  return {
    set: {
      format: 'cueory-study-set', version: 1, id, title: untitled ? UNTITLED : quiz.title, description: '', language: 'en',
      created: now, updated: now, author: { name: '', origin: 'user' }, sample: false,
      scope: { course: '', module: '', objectives: [] }, tags: [], sources: [], assets: [...assets.values()], items,
      ...(untitled ? { ext: { practiceQuiz: { title: quiz.title } } } : {}),
    },
    picturesLeftOut,
  };
}

/**
 * The set's questions as a quiz. Question ids are kept, and a choice's id is its question's id and its letter. The quiz
 * numbers new questions from q1 in every tab, so whoever adds these to an open quiz must first check for a repeated id.
 */
export function setToQuiz(set: StudySet): QuizView {
  const saved = record(set.ext?.practiceQuiz) ? set.ext.practiceQuiz : {};
  const assets = new Map(set.assets.map((asset) => [asset.id, asset]));
  const mcqs = set.items.filter(isMcq);
  const questions = mcqs.map((item): QuizQuestion => {
    const choices = item.choices.map((choice): Choice => ({ id: `${item.id}-${choice.id}`, text: choice.text, correct: item.answer.includes(choice.id) }));
    const asset = item.image === undefined ? undefined : assets.get(item.image);
    return {
      id: item.id, text: item.stem, explanation: item.rationale, image: asset?.path ?? '',
      ...(asset ? { imageWidth: asset.width, imageHeight: asset.height, asset } : {}),
      choices,
      ...(item.answerType === 'multiple' && item.answer.length < 2 ? { answerType: 'multiple' as const } : {}),
    };
  });
  return {
    quiz: { title: set.title === UNTITLED && typeof saved.title === 'string' ? saved.title : set.title, questions },
    skipped: set.items.filter((item) => !isMcq(item)).map((item) => item.id),
    choiceNotes: mcqs.filter((item) => Object.keys(item.choiceRationales).length > 0).map((item) => item.id),
  };
}
