/**
 * Saving and resuming a pre-test sitting on this device (pure; the island passes storage in). A sitting is kept in the
 * existing resume record (src/scripts/resume.ts, tool "pretest"): the seed that makes its questions, and the choice
 * number the student picked for each question so far. It never holds a question, a right answer or a rationale. The
 * questions are rebuilt from the seed, so the answers are only saved as adaptive events when the sitting is finished
 * (see pretest.ts eventsFor): stopping part-way leaves the progress record untouched.
 */
import type { ResumeDraft, ResumeSnapshot } from '../../scripts/resume';
import type { PretestPlan } from './level-pretest';

export type Phase = 'working' | 'results';
export interface Sitting { answers: Record<string, number>; phase: Phase }

/** A new seed for a sitting: lowercase letters and digits, so the resume record accepts it. */
export const newSeed = (now: number, random: number): string =>
  's' + now.toString(36) + Math.floor(random * 36 ** 4).toString(36).padStart(4, '0');

/** How many questions have an answer, in the plan. */
export const answeredCount = (plan: PretestPlan, answers: Readonly<Record<string, number>>): number =>
  plan.questions.filter((question) => Object.hasOwn(answers, question.id)).length;

/** The first question without an answer, or undefined when every one has one. */
export const nextQuestion = (plan: PretestPlan, answers: Readonly<Record<string, number>>) =>
  plan.questions.find((question) => !Object.hasOwn(answers, question.id));

export function toDraft(
  unitId: string, page: string, plan: PretestPlan, answers: Readonly<Record<string, number>>, phase: Phase,
): ResumeDraft {
  const total = plan.questions.length;
  const next = nextQuestion(plan, answers);
  const index = Math.min(Math.max(total - 1, 0), answeredCount(plan, answers));
  return {
    tool: 'pretest', page, module: unitId, step: plan.seed, itemIndex: index,
    ...(next ? { itemId: next.id } : {}), totalItems: total,
    answers: Object.fromEntries(plan.questions.filter((q) => Object.hasOwn(answers, q.id)).map((q) => [q.id, answers[q.id]!])),
    timer: null, phase: phase === 'results' && !next ? 'results' : 'working',
  };
}

/** The seed a saved sitting was made from, when it belongs to this unit and page. */
export function savedSeed(snapshot: ResumeSnapshot | null, unitId: string, page: string): string | undefined {
  return snapshot && snapshot.tool === 'pretest' && snapshot.module === unitId && snapshot.page === page ? snapshot.step : undefined;
}

/**
 * The sitting to carry on with, or undefined when the saved one no longer fits the plan (the pool changed, a question
 * is missing, an answer is out of range): then a fresh sitting starts and nothing is guessed.
 */
export function restoreSitting(snapshot: ResumeSnapshot, plan: PretestPlan, choiceCount: (id: string) => number): Sitting | undefined {
  if (snapshot.totalItems !== plan.questions.length || snapshot.step !== plan.seed) return undefined;
  const ids = new Set(plan.questions.map((question) => question.id));
  const answers: Record<string, number> = {};
  for (const [id, value] of Object.entries(snapshot.answers)) {
    if (!ids.has(id) || typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= choiceCount(id)) return undefined;
    answers[id] = value;
  }
  const complete = answeredCount(plan, answers) === plan.questions.length;
  return { answers, phase: snapshot.phase === 'results' && complete ? 'results' : 'working' };
}
