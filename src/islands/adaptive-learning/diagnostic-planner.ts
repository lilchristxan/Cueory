import { earnedLevel, type AdaptiveAttempt, type AdaptiveQuestion } from '../adaptive';
import { nextInLevelTest } from '../leveltest';
import type { StudyClock } from './calendar';
import {
  calibrate, GATE_LEVELS, PRACTICE_LEVELS, isShown, levelAssessment, recordModuleAnswer, SAME_CONCEPT_RUN,
  type AnswerDetail, type ConceptLevels, type ModuleProgress, type Technique, type ThinkingLevel,
} from './module-path';
import { reviewDue } from './scheduler';
import { selectPractice, SESSION_LIMIT, type PracticeItem, type PracticeSession } from './selector';

/** The public manifest supplies only metadata. Anchor IDs are resolved in the lesson owning `lo`. */
export interface PlannerItem {
  id: string;
  lo: string;
  bloom: ThinkingLevel;
  level: 1 | 2 | 3;
  anchor: string;
  activity: 'diagnostic' | 'practice-exam' | 'matching' | 'flashcard' | 'label-it' | 'fill-in' | 'learning-question';
}

export interface Objective {
  id: string;
  anchors: readonly string[];
}

export interface GradedAnswer extends AdaptiveAttempt {
  clock: StudyClock;
  timedOut?: boolean;
  cued?: boolean;
}

const asQuestion = (item: PlannerItem): AdaptiveQuestion => ({ id: item.id, concept: item.lo, level: item.level });

/** Replay one diagnostic from its original progress and stable seed. Stale submits cannot add evidence. */
export function planDiagnostic(
  objectives: readonly Objective[], bank: readonly PlannerItem[], beforeDiagnostic: ModuleProgress,
  responses: readonly GradedAnswer[], seed: number,
) {
  const missingFirst: string[] = [];
  const questions: AdaptiveQuestion[] = [];
  const diagnostic = new Map<string, PlannerItem>();
  for (const { id } of objectives) {
    const pool = bank.filter(item => item.lo === id && item.activity === 'diagnostic' && GATE_LEVELS.includes(item.bloom));
    if (!pool.some(item => item.level === 2)) {
      missingFirst.push(id);
      continue;
    }
    for (const item of pool.filter(item => item.level >= 2)) {
      questions.push(asQuestion(item));
      diagnostic.set(item.id, item);
    }
  }
  const accepted: AdaptiveAttempt[] = [];
  let progress = beforeDiagnostic;
  const next = () => questions.length ? nextInLevelTest(questions, accepted, seed) : undefined;
  let expected = next();
  for (const response of responses) {
    if (expected === undefined || response.questionId !== expected) continue;
    const item = diagnostic.get(expected)!;
    const right = response.right && !response.timedOut;
    accepted.push({ questionId: item.id, right });
    progress = recordModuleAnswer(progress, item.lo, item.bloom, right, {
      itemId: item.id, source: 'diagnostic', clock: response.clock, timedOut: response.timedOut, cued: response.cued,
    });
    expected = next();
  }
  const missingFollowUp = accepted.flatMap(attempt => {
    const item = diagnostic.get(attempt.questionId)!;
    return attempt.right && item.level === 2 && !questions.some(q => q.concept === item.lo && q.level === 3) ? [item.lo] : [];
  });
  const item = expected === undefined ? undefined : diagnostic.get(expected);
  const complete = !item && objectives.length > 0 && missingFirst.length === 0;
  const reason = item && (item.level === 2 ? 'Check your starting point for this objective.' : 'Your first answer opened a harder item for this objective.');
  return { item, reason, complete, missingFirst, missingFollowUp, accepted, progress: { ...progress, diagnosed: complete } };
}

export type PracticeEvent = AdaptiveAttempt | { lo: string; visitedAnchor: string };
type Family = 'recognition' | 'recall' | 'application';
export interface PlannerProgress extends ModuleProgress {
  /** One accepted submission number per adaptive item, independent of the device clock. */
  practiceReceipts?: ReadonlyMap<string, number>;
}

export interface PracticeAction {
  kind: 'practice';
  item: PlannerItem;
  reason: string;
  purpose: 'practice' | 'scaffold' | 'spaced review';
  sequence: number;
}
type AnchorAction = { kind: 'anchor'; lo: string; anchor: string; reason: string };
type Action =
  | AnchorAction
  | PracticeAction
  | { kind: 'unavailable'; objectives: string[]; reason: string }
  | { kind: 'break'; reason: string }
  | { kind: 'ready'; reason: string; optionalReview?: PracticeAction };

function family(item: PlannerItem): Family | undefined {
  if (item.bloom === 'analyze' || item.bloom === 'evaluate') return;
  switch (item.activity) {
    case 'matching': case 'flashcard': return 'recognition';
    case 'label-it': case 'fill-in': return 'recall';
    case 'learning-question': return item.bloom === 'apply' ? 'application' : 'recall';
  }
}

const reasons = {
  recognition: 'Recognize an example from the segment you revisited.',
  recall: 'Recall the idea without an example to match.',
  application: 'Apply the idea to another item.',
};

/** Events cover the diagnostic and past practice; sessionIds counts only items answered in this adaptive session. */
export function planRemediation(
  objectives: readonly Objective[], bank: readonly PlannerItem[], progress: PlannerProgress,
  events: readonly PracticeEvent[], sessionIds: readonly string[], clock: StudyClock, random: () => number,
): Action {
  if (sessionIds.length >= SESSION_LIMIT) return { kind: 'break', reason: 'You reached the session limit.' };
  const items = new Map(bank.map(item => [item.id, item]));
  const lastObjectiveIds = sessionIds.slice(-SAME_CONCEPT_RUN).map(id => items.get(id)?.lo);
  const paused = lastObjectiveIds.length === SAME_CONCEPT_RUN && lastObjectiveIds.every(lo => lo === lastObjectiveIds[0]) ? lastObjectiveIds[0] : undefined;
  const targets = calibrate({ concepts: objectives.map(lo => lo.id), practiceTechniques: [] }, progress, GATE_LEVELS, clock);
  // Count accepted practice across sessions. A fixed manifest order otherwise gives the first two LOs
  // every turn while a third remains untouched, especially when learners take very short sessions.
  const practised = new Map<string, number>();
  for (const event of events) {
    const item = 'questionId' in event ? items.get(event.questionId) : undefined;
    if (item && item.activity !== 'diagnostic' && item.activity !== 'practice-exam') {
      practised.set(item.lo, (practised.get(item.lo) ?? 0) + 1);
    }
  }
  const active = objectives.filter(lo => lo.id !== paused)
    .sort((a, b) => (practised.get(a.id) ?? 0) - (practised.get(b.id) ?? 0));
  const session: PracticeSession = {
    selections: sessionIds.length, previousId: sessionIds.at(-1), evidence: new Map(), preferredLevels: new Map(),
  };
  const due: PracticeItem[] = [];
  const attemptedDue = new Set<string>();
  for (const item of bank) {
    if (item.activity === 'practice-exam' || !PRACTICE_LEVELS.includes(item.bloom) || !active.some(lo => lo.id === item.lo)) continue;
    const evidence = progress.concepts.get(item.lo)?.[item.bloom];
    const memory = evidence?.cards[item.id];
    if (!memory || memory.lastDay > clock.day) continue;
    const dueDay = reviewDue(memory, clock);
    // A cued answer can leave its review date unchanged. Give each due item one turn per session.
    if (sessionIds.includes(item.id)) {
      if (dueDay <= clock.day) attemptedDue.add(item.id);
      continue;
    }
    due.push({ ...asQuestion(item), dueDay });
  }
  const established = due.filter(card => {
    const item = items.get(card.id)!;
    return isShown(levelAssessment(progress.concepts.get(item.lo)?.[item.bloom]).earned);
  });
  const review = selectPractice(established, session, clock, random);
  const issue = (action: Omit<PracticeAction, 'sequence'>): PracticeAction => ({
    ...action, sequence: (progress.practiceReceipts?.get(action.item.id) ?? 0) + 1,
  });
  const optionalReview = review && issue({ kind: 'practice', item: items.get(review.id)!, reason: 'Due for spaced review.', purpose: 'spaced review' });
  if (targets.size && [...targets.values()].every(level => level === undefined)) {
    return { kind: 'ready', reason: 'Every objective is sufficient at understanding and application.', optionalReview };
  }
  if (optionalReview) return optionalReview;

  const unavailable: string[] = [];
  for (const lo of active) {
    if (!targets.get(lo.id)) continue;
    const localEvents = events.filter(event => 'questionId' in event ? items.get(event.questionId)?.lo === lo.id : event.lo === lo.id);
    const selection = objectivePractice(lo, bank.filter(item => item.lo === lo.id), progress.concepts.get(lo.id), localEvents, session, attemptedDue, clock, random);
    if (selection?.kind === 'anchor' && localEvents.some(event => 'questionId' in event && !event.right)) return selection;
    const scheduled = selectPractice(due.filter(card => card.concept === lo.id), session, clock, random);
    // Alternate new practice and overdue work on a developing objective when both are available.
    if (scheduled && (selection?.kind !== 'practice' || sessionIds.length % 2 === 1)) return issue({ kind: 'practice', item: items.get(scheduled.id)!, reason: 'Due for spaced review.', purpose: 'spaced review' });
    if (selection) return selection.kind === 'practice' ? issue(selection) : selection;
    unavailable.push(lo.id);
  }
  if (paused && targets.get(paused)) return { kind: 'break', reason: 'Pause before another item on the same objective.' };
  return { kind: 'unavailable', objectives: unavailable, reason: 'There is no eligible item for the next practice step.' };
}

/** Follow this objective's own missed anchor and graded sequence, independently of concepts it may share. */
function objectivePractice(
  lo: Objective, pool: readonly PlannerItem[], levels: ConceptLevels | undefined,
  events: readonly PracticeEvent[], session: PracticeSession, attemptedDue: ReadonlySet<string>, clock: StudyClock, random: () => number,
): AnchorAction | Omit<PracticeAction, 'sequence'> | undefined {
  const items = new Map(pool.map(item => [item.id, item]));
  const gap = GATE_LEVELS.some(tier => levelAssessment(levels?.[tier], clock).status === 'gap');
  const miss = events.findLastIndex(event => 'questionId' in event && !event.right);
  const missed = events[miss];
  const missedItem = missed && 'questionId' in missed ? items.get(missed.questionId) : undefined;
  const sinceMiss = events.slice(miss + 1);
  const anchor = missedItem?.anchor ?? lo.anchors[0];
  if ((gap || missedItem) && !sinceMiss.some(event => 'visitedAnchor' in event && event.visitedAnchor === anchor)) {
    if (!anchor) return;
    const reason = missedItem?.activity === 'diagnostic' ? 'You missed this on the diagnostic.' : 'Revisit the segment that teaches this objective.';
    return { kind: 'anchor', lo: lo.id, anchor, reason };
  }
  const successes = sinceMiss.flatMap(event => {
    const item = 'questionId' in event && event.right ? items.get(event.questionId) : undefined;
    const stage = item && family(item);
    return stage ? [stage] : [];
  });
  let stages: Family[];
  if (gap && !successes.includes('recognition')) stages = ['recognition'];
  else if (gap && !successes.includes('recall')) stages = ['recall'];
  else if (gap && !successes.includes('application')) stages = ['application'];
  else if (successes.at(-1) === 'recall') stages = ['application', 'recall'];
  else stages = ['recall', 'application'];

  const answers = events.flatMap(attempt => {
    const item = 'questionId' in attempt ? items.get(attempt.questionId) : undefined;
    return item && 'questionId' in attempt ? [{ question: asQuestion(item), attempt }] : [];
  });
  const preferredLevels = new Map([[lo.id, earnedLevel(answers)]]);
  for (const stage of stages) {
    const matching = pool.filter(item => family(item) === stage && !attemptedDue.has(item.id));
    const fresh = matching.filter(item => !isShown(levelAssessment(levels?.[item.bloom]).earned) && !levels?.[item.bloom]?.seen.includes(item.id));
    const pick = selectPractice(fresh.map(asQuestion), { ...session, preferredLevels }, clock, random);
    if (pick) return { kind: 'practice', item: items.get(pick.id)!, reason: reasons[stage], purpose: 'practice' };
    // A familiar example may support a harder gap. It does not supply new independent evidence.
    if (gap && stage !== 'application' && !successes.includes(stage)) {
      const scaffold = selectPractice(matching.map(asQuestion), { ...session, preferredLevels }, clock, random);
      if (scaffold) return { kind: 'practice', item: items.get(scaffold.id)!, reason: reasons[stage], purpose: 'scaffold' };
    }
  }
}

const techniqueFor: Readonly<Record<PlannerItem['activity'], Technique>> = {
  matching: 'matching', flashcard: 'flashcards', 'label-it': 'label it', 'fill-in': 'fill in the blank',
  'learning-question': 'learning questions', diagnostic: 'learning questions', 'practice-exam': 'learning questions',
};

/** Keep the issued action on submit. A replayed sequence is inert, including after a newer action.
 * A new submission with a backwards clock counts as evidence; the shared memory model preserves newer retention.
 * Append to the practice history only when the returned progress differs (including for a supporting example).
 */
export function recordPracticeAnswer(
  progress: PlannerProgress, action: PracticeAction, right: boolean, clock: StudyClock,
  detail: Pick<AnswerDetail, 'options' | 'cued' | 'timedOut'> = {},
): PlannerProgress {
  const { item } = action;
  const expected = (progress.practiceReceipts?.get(item.id) ?? 0) + 1;
  if (action.sequence !== expected || !Number.isFinite(clock.now)) return progress;
  const practiceReceipts = new Map(progress.practiceReceipts).set(item.id, expected);
  if (action.purpose === 'scaffold') return { ...progress, practiceReceipts };
  const updated = recordModuleAnswer(progress, item.lo, item.bloom, right, { ...detail, itemId: item.id, technique: techniqueFor[item.activity], clock });
  return { ...updated, practiceReceipts };
}
