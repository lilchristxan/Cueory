/**
 * The practice quiz's data and rules (Christian's approved boards, 2026-12-05). Plain functions, no page code, so they
 * can be unit tested. A quiz lives only in the open tab: nothing here reads or writes storage.
 *
 * The question type is never chosen by the author. One ticked choice is a single-answer question; two or more ticked
 * choices make it select-all-that-apply (Christian, 2026-12-06).
 */

import type { Asset } from '../../study-set/types';

export const LIMITS = {
  questions: 100,
  choices: 8,
  minChoices: 2,
  title: 100,
  question: 500,
  choice: 200,
  explanation: 1000,
} as const;

export interface Choice {
  id: string;
  text: string;
  correct: boolean;
}

export interface Question {
  id: string;
  text: string;
  explanation: string;
  /** A picture the author added, as a data address read in the browser. */
  image: string;
  /** The picture's own size in pixels, so the page keeps its space while it loads. */
  imageWidth?: number;
  imageHeight?: number;
  /** Embedded study-set asset record for `image`, so the picture travels with `.cueory.json`. */
  asset?: Asset;
  /** Set on an imported select-all question with one correct choice, which the ticks alone would turn into single-answer. */
  answerType?: 'multiple';
  choices: Choice[];
}

export interface Quiz {
  title: string;
  questions: Question[];
}

export type QuestionType = 'single' | 'multiple';

let counter = 0;
/** A short id that is unique in this tab. */
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}${counter}`;
}

export function blankChoice(correct = false): Choice {
  return { id: newId('c'), text: '', correct };
}

export function blankQuestion(): Question {
  return { id: newId('q'), text: '', explanation: '', image: '', choices: [blankChoice(), blankChoice()] };
}

export function blankQuiz(): Quiz {
  return { title: '', questions: [blankQuestion()] };
}

/** A, B, C ... for the choice at this position. */
export function letter(index: number): string {
  return String.fromCharCode(65 + index);
}

/** The choices a student sees: the ones with words in them. */
export function filledChoices(question: Question): Choice[] {
  return question.choices.filter((choice) => choice.text.trim() !== '');
}

/** One ticked choice is single-answer, two or more is select-all-that-apply, unless an imported question says select-all. */
export function inferType(question: Question): QuestionType {
  if (question.answerType === 'multiple') return 'multiple';
  return filledChoices(question).filter((choice) => choice.correct).length >= 2 ? 'multiple' : 'single';
}

export interface Problem {
  /** Index of the question that needs attention. */
  question: number;
  field: 'text' | 'choices' | 'correct';
  message: string;
}

/** What stops a question from being taken: no words, fewer than two choices, or nothing ticked. */
export function problemsOf(question: Question, index: number): Problem[] {
  const number = index + 1;
  const filled = filledChoices(question);
  const found: Problem[] = [];
  if (question.text.trim() === '') found.push({ question: index, field: 'text', message: `Question ${number} needs its question text.` });
  if (filled.length < LIMITS.minChoices) found.push({ question: index, field: 'choices', message: `Question ${number} needs at least two choices.` });
  else if (!filled.some((choice) => choice.correct)) found.push({ question: index, field: 'correct', message: `Question ${number} needs a correct choice ticked.` });
  return found;
}

export function problemsOfQuiz(quiz: Quiz): Problem[] {
  return quiz.questions.flatMap((question, index) => problemsOf(question, index));
}

/** True when nothing has been written yet (a fresh page, or only blank fields). */
/** Adds imported questions up to the quiz limit; a lone blank question is replaced. `left` counts those that did not fit. */
export function mergeImported(quiz: Quiz, imported: Question[]): { quiz: Quiz; added: Question[]; left: number } {
  const blankOnly = quiz.questions.length === 1 && isEmptyQuiz({ ...quiz, title: '' });
  const kept = blankOnly ? [] : quiz.questions;
  const added = imported.slice(0, Math.max(0, LIMITS.questions - kept.length));
  return { quiz: { ...quiz, questions: [...kept, ...added] }, added, left: imported.length - added.length };
}

export function isEmptyQuiz(quiz: Quiz): boolean {
  return quiz.title.trim() === '' && quiz.questions.every((question) => question.text.trim() === '' && question.explanation.trim() === '' && question.image === '' && question.choices.every((choice) => choice.text.trim() === ''));
}

/** The quiz as a student takes or prints it: blank choices dropped. */
export function playable(quiz: Quiz): Quiz {
  return { ...quiz, questions: quiz.questions.map((question) => ({ ...question, choices: filledChoices(question) })) };
}

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export interface QuestionScore {
  /** Every correct choice picked and nothing else. */
  correct: boolean;
  /** Correct choices the student picked. */
  hits: number;
  /** Correct choices in the question. */
  total: number;
  /** Picked choices that are not correct. */
  wrong: number;
}

/**
 * A question counts as right only when the student picked exactly the correct choices. There is no partial credit in the
 * score; the check message says "2 of 3 correct" so a near miss is still visible (the approved boards).
 */
export function scoreQuestion(question: Question, picked: readonly string[]): QuestionScore {
  const chosen = new Set(picked);
  const right = question.choices.filter((choice) => choice.correct);
  const hits = right.filter((choice) => chosen.has(choice.id)).length;
  const wrong = question.choices.filter((choice) => !choice.correct && chosen.has(choice.id)).length;
  return { correct: hits === right.length && wrong === 0 && right.length > 0, hits, total: right.length, wrong };
}

export interface QuizScore {
  right: number;
  total: number;
  percent: number;
}

export function scoreQuiz(quiz: Quiz, answers: Readonly<Record<string, readonly string[]>>): QuizScore {
  const total = quiz.questions.length;
  const right = quiz.questions.filter((question) => scoreQuestion(question, answers[question.id] ?? []).correct).length;
  return { right, total, percent: total === 0 ? 0 : Math.round((right / total) * 100) };
}

/** What each choice shows after a student checks an answer. */
export type ChoiceMark = 'right' | 'yours' | 'missed' | 'wrong' | 'none';

export function markChoice(question: Question, choice: Choice, picked: readonly string[]): ChoiceMark {
  const chosen = picked.includes(choice.id);
  if (inferType(question) === 'single') {
    if (choice.correct) return 'right';
    return chosen ? 'yours' : 'none';
  }
  if (choice.correct) return chosen ? 'right' : 'missed';
  return chosen ? 'wrong' : 'none';
}

/** A random order of the questions, for a shuffled worksheet. `random` is injectable so tests are exact. */
export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const next = [...list];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [next[i], next[j]] = [next[j]!, next[i]!];
  }
  return next;
}

/** "A", "A, C" for the answer key. */
export function keyLetters(question: Question): string {
  return question.choices.flatMap((choice, index) => (choice.correct ? [letter(index)] : [])).join(', ');
}

export function keyAnswers(question: Question): string {
  return question.choices.filter((choice) => choice.correct).map((choice) => choice.text).join(', ');
}

/** True for a question nobody has written anything in (the empty one a new quiz starts with). */
export function isBlankQuestion(question: Question): boolean {
  return question.text.trim() === '' && question.explanation.trim() === '' && question.image === '' && question.choices.every((choice) => choice.text.trim() === '');
}

export interface Ready {
  /** The questions that are written, with blank choices dropped. */
  quiz: Quiz;
  /** What stops the quiz from being used, with each question's number counted in the builder. */
  problems: Problem[];
}

/** The quiz as it is used to take, print or export: untouched blank questions are left out, the rest must be complete. */
export function ready(quiz: Quiz): Ready {
  const written = quiz.questions.map((question, index) => ({ question, index })).filter(({ question }) => !isBlankQuestion(question));
  const problems = written.flatMap(({ question, index }) => problemsOf(question, index));
  return { quiz: playable({ ...quiz, questions: written.map(({ question }) => question) }), problems };
}
