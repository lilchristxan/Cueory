// The course guide: connects the per-module engine (module-path.ts) to the med-surg I course map, so a student is
// guided through the course and lesson plan. Pure rules, no browser, storage, network or clock access: the caller
// passes a StudyClock in. The order is a recommendation, never a lock: every open lesson stays startable.
// Nothing here predicts a score or a chance of passing. Design: docs/design/module-mastery-path.md ("The course guide").

import type { MapUnit } from '../lessonmap';
import type { StudyClock } from './calendar';
import type { EngineSettingsInput } from './engine-settings';
import {
  levelAssessment, stageOf, summarizeCourse, THINKING_LEVELS,
  type CourseSummary, type ModuleProgress, type ModuleShape, type Stage,
} from './module-path';

/** A lesson the student has started: its shape and what they have shown so far. */
export interface StartedLesson { shape: ModuleShape; progress: ModuleProgress }

export type LessonState = Stage | 'not started' | 'coming soon';

/** The plain status word for a unit, from its open lessons. */
export type UnitStatus = 'coming soon' | 'not started' | 'in progress' | 'complete';

export interface LessonGuide { id: string; title: string; unit: string; topic: string; state: LessonState; reviewDue: boolean }

export interface UnitGuide {
  id: string;
  title: string;
  status: UnitStatus;
  /** Open lessons only count toward the stages; closed ones are counted apart. */
  counts: Readonly<Record<LessonState, number>>;
  lessons: readonly LessonGuide[];
}

export interface Recommendation {
  lesson: string;
  title: string;
  kind: 'review' | 'keep going' | 'start' | 'practice test';
  /** Plain words for the student. Empty when the lesson speaks for itself; the course map does not show it. */
  reason: string;
}

export interface CourseGuide {
  units: readonly UnitGuide[];
  recommended?: Recommendation;
  /** Every open lesson the student may start instead, in map order. Never a lock. */
  alsoOpen: readonly { lesson: string; title: string }[];
  summary: CourseSummary;
}

const STATES: readonly LessonState[] = ['not started', 'coming soon', 'input', 'practice', 'diagnostic', 'adaptive', 'ready', 'deeper', 'exam', 'complete'];

/** Stages where there is still learning to do before the student is ready for the practice test. */
const LEARNING: readonly Stage[] = ['input', 'practice', 'diagnostic', 'adaptive', 'deeper'];

const STAGE_WORDS: Readonly<Record<Stage, string>> = {
  input: 'watch the video and read the lesson',
  practice: 'try the practice activities',
  diagnostic: 'take the short diagnostic quiz',
  adaptive: 'keep up the adaptive practice',
  ready: 'take the practice test',
  deeper: 'keep going deeper into analysis and evaluation',
  exam: 'take the module exam',
  complete: 'review',
};

function overdueCards(lesson: StartedLesson, today: StudyClock, settings?: EngineSettingsInput): number {
  let total = 0;
  for (const levels of lesson.progress.concepts.values()) {
    for (const level of THINKING_LEVELS) total += levelAssessment(levels[level], today, settings, level).overdue;
  }
  return total;
}

export function courseGuide(
  units: readonly MapUnit[],
  open: ReadonlySet<string>,
  started: ReadonlyMap<string, StartedLesson>,
  today: StudyClock,
  settings?: EngineSettingsInput,
): CourseGuide {
  const lessons: LessonGuide[] = [];
  const startedModules: { id: string; shape: ModuleShape; progress: ModuleProgress }[] = [];
  const unitGuides: UnitGuide[] = units.map((unit) => {
    const counts = Object.fromEntries(STATES.map((state) => [state, 0])) as Record<LessonState, number>;
    const unitLessons: LessonGuide[] = [];
    for (const topic of unit.topics) {
      for (const lesson of topic.lessons) {
        const progress = started.get(lesson.lesson_id);
        let state: LessonState = 'coming soon';
        let reviewDue = false;
        if (open.has(lesson.lesson_id)) {
          if (progress) {
            state = stageOf(progress.shape, progress.progress, today, settings);
            reviewDue = overdueCards(progress, today, settings) > 0;
            startedModules.push({ id: lesson.lesson_id, ...progress });
          } else state = 'not started';
        }
        counts[state] += 1;
        const entry = { id: lesson.lesson_id, title: lesson.title, unit: unit.id, topic: topic.id, state, reviewDue };
        unitLessons.push(entry);
        lessons.push(entry);
      }
    }
    const openCount = unitLessons.length - counts['coming soon'];
    const status: UnitStatus = openCount === 0 ? 'coming soon'
      : counts.complete === openCount ? 'complete'
      : counts['not started'] === openCount ? 'not started'
      : 'in progress';
    return { id: unit.id, title: unit.title, status, counts, lessons: unitLessons };
  });

  const openLessons = lessons.filter((lesson) => lesson.state !== 'coming soon');
  const alsoOpen = openLessons.filter((lesson) => lesson.state === 'not started').map((lesson) => ({ lesson: lesson.id, title: lesson.title }));
  const pick = (find: (lesson: LessonGuide) => boolean): LessonGuide | undefined => openLessons.find(find);
  const isStage = (lesson: LessonGuide): lesson is LessonGuide & { state: Stage } => lesson.state !== 'not started';

  let recommended: Recommendation | undefined;
  const review = pick((lesson) => lesson.reviewDue);
  const learning = pick((lesson) => isStage(lesson) && LEARNING.includes(lesson.state));
  const fresh = pick((lesson) => lesson.state === 'not started');
  const finishing = pick((lesson) => lesson.state === 'ready' || lesson.state === 'exam');
  if (review) {
    recommended = { lesson: review.id, title: review.title, kind: 'review', reason: 'Some cards in this lesson are due for review, and a short review now keeps what you have shown.' };
  } else if (learning && isStage(learning)) {
    recommended = { lesson: learning.id, title: learning.title, kind: 'keep going', reason: `You started this lesson; next, ${STAGE_WORDS[learning.state]}.` };
  } else if (fresh) {
    recommended = { lesson: fresh.id, title: fresh.title, kind: 'start', reason: '' };
  } else if (finishing && isStage(finishing)) {
    recommended = { lesson: finishing.id, title: finishing.title, kind: 'practice test', reason: `You have shown enough here to move on; next, ${STAGE_WORDS[finishing.state]}.` };
  }

  return { units: unitGuides, ...(recommended ? { recommended } : {}), alsoOpen, summary: summarizeCourse(startedModules, today, settings) };
}
