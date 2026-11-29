// Sample progress for the course-map preview page. Everything here is a labeled sample built with the real engine's
// helpers (emptyProgress, recordModuleAnswer) and the real guide (courseGuide); no student data, no clinical content.
// Pure rules: the clock is fixed, so the same scenario always gives the same page.

import type { MapUnit } from '../lessonmap';
import { calendarDay, dayNumber, type StudyClock } from './calendar';
import { courseGuide, type CourseGuide, type LessonState, type StartedLesson, type UnitStatus } from './course-guide';
import { emptyProgress, recordModuleAnswer, type ModuleProgress, type ModuleShape, type Stage } from './module-path';

export const SCENARIOS = [
  { id: 'start', label: 'just starting' },
  { id: 'midway', label: 'midway with a review due' },
  { id: 'unit-one', label: 'most of unit 1 done' },
] as const;
export type ScenarioId = (typeof SCENARIOS)[number]['id'];

/** How many units, from the start of the course, are treated as open for the preview. */
export const OPEN_UNITS = 3;

const SAMPLE_DAY = dayNumber('2028-01-01');
const clockOn = (offset: number): StudyClock => ({ day: calendarDay(SAMPLE_DAY + offset), now: (SAMPLE_DAY + offset + 0.5) * 86_400_000 });
export const SAMPLE_TODAY = clockOn(0);

const SHAPE: ModuleShape = { concepts: ['sample-a'], practiceTechniques: ['flashcards'] };

const complete = (): ModuleProgress => ({ ...emptyProgress(), watched: true, read: true, diagnosed: true, examDone: true });
const watchedAndRead = (): ModuleProgress => ({ ...emptyProgress(), watched: true, read: true });
/** Past the diagnostic with answers given long ago, so their cards are due for review today. */
function reviewDue(): ModuleProgress {
  const long = clockOn(-60);
  let progress: ModuleProgress = { ...emptyProgress(), watched: true, read: true, diagnosed: true };
  for (let i = 0; i < 4; i++) {
    progress = recordModuleAnswer(progress, 'sample-a', 'remember', true, { technique: 'learning questions', itemId: `sample-item-${i}`, clock: long });
  }
  return progress;
}

/** The lessons treated as open for the preview, in map order. */
export function sampleOpenLessons(units: readonly MapUnit[]): ReadonlySet<string> {
  return new Set(units.slice(0, OPEN_UNITS).flatMap((unit) => unit.topics.flatMap((topic) => topic.lessons.map((lesson) => lesson.lesson_id))));
}

/** The sample progress for one scenario: lesson id to what the student has shown. */
export function sampleProgress(units: readonly MapUnit[], scenario: ScenarioId): Map<string, StartedLesson> {
  const ids = [...sampleOpenLessons(units)];
  const started = new Map<string, StartedLesson>();
  const put = (index: number, progress: ModuleProgress) => {
    const id = ids[index];
    if (id) started.set(id, { shape: SHAPE, progress });
  };
  if (scenario === 'midway') {
    put(0, complete());
    put(1, watchedAndRead());
    put(2, reviewDue());
  } else if (scenario === 'unit-one') {
    const firstUnit = units[0]?.topics.reduce((sum, topic) => sum + topic.lessons.length, 0) ?? 0;
    const done = Math.max(0, firstUnit - 2);
    for (let i = 0; i < done; i++) put(i, complete());
    put(done, watchedAndRead());
  }
  return started;
}

const STAGE_NAMES: Readonly<Record<Stage, string>> = {
  input: 'watch and read',
  practice: 'practice activities',
  diagnostic: 'diagnostic quiz',
  adaptive: 'adaptive practice',
  ready: 'ready for the practice test',
  deeper: 'going deeper',
  exam: 'module exam',
  complete: 'complete',
};

/** The plain word shown beside a lesson. Words carry the meaning; colour and shape only repeat it. */
export function lessonWord(state: LessonState): string {
  if (state === 'not started' || state === 'coming soon' || state === 'complete') return state;
  if (state === 'ready') return 'ready';
  return `in progress: ${STAGE_NAMES[state]}`;
}

export interface LessonView { id: string; title: string; word: string; state: LessonState; reviewDue: boolean }
export interface TopicView { id: string; title: string; lessons: LessonView[] }
export interface UnitView { id: string; number: number; title: string; status: UnitStatus; lessonCount: number; openCount: number; topics: TopicView[] }
export interface PreviewView {
  scenario: ScenarioId;
  next?: { lesson: string; title: string; reason: string; kind: string };
  /** A few open lessons to start instead of the recommended one. */
  alternatives: { lesson: string; title: string }[];
  units: UnitView[];
}

export const ALTERNATIVES_SHOWN = 4;

export function previewView(units: readonly MapUnit[], scenario: ScenarioId): PreviewView {
  const guide: CourseGuide = courseGuide(units, sampleOpenLessons(units), sampleProgress(units, scenario), SAMPLE_TODAY);
  const unitViews = units.map((unit, index): UnitView => {
    const guided = guide.units.find((entry) => entry.id === unit.id);
    const byId = new Map((guided?.lessons ?? []).map((lesson) => [lesson.id, lesson]));
    const topics = unit.topics.map((topic): TopicView => ({
      id: topic.id,
      title: topic.title,
      lessons: topic.lessons.map((lesson): LessonView => {
        const entry = byId.get(lesson.lesson_id);
        const state: LessonState = entry?.state ?? 'coming soon';
        return { id: lesson.lesson_id, title: lesson.title, state, word: lessonWord(state), reviewDue: entry?.reviewDue ?? false };
      }),
    }));
    const lessonCount = topics.reduce((sum, topic) => sum + topic.lessons.length, 0);
    return { id: unit.id, number: index + 1, title: unit.title, status: guided?.status ?? 'coming soon', lessonCount, openCount: lessonCount - (guided?.counts['coming soon'] ?? 0), topics };
  });
  const recommended = guide.recommended;
  return {
    scenario,
    ...(recommended ? { next: { lesson: recommended.lesson, title: recommended.title, reason: recommended.reason, kind: recommended.kind } } : {}),
    alternatives: guide.alsoOpen.filter((entry) => entry.lesson !== recommended?.lesson).slice(0, ALTERNATIVES_SHOWN),
    units: unitViews,
  };
}
