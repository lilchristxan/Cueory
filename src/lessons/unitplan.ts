/**
 * The view model of one med-surg unit's plan page: topics, numbered lessons, which are open, and the study modes of
 * each open lesson. Pure (no file reading), so it is unit tested; the page only renders it.
 */
import { sentenceCase } from '../lib/sentence-case';
import type { MapUnit } from '../islands/lessonmap';
import { studyModes } from '../config/modes';
import type { CatalogLesson } from './catalog';
import { draftsAllowed, type BuildEnv } from '../islands/anatomylab';
import type { PlanObjective } from './curriculum-v4-load';

export interface PlanMode { id: string; href: string; label: string }
export interface PlanLesson {
  /** Position inside the unit, like "2.3" (topic 2, lesson 3). */
  number: string;
  title: string;
  open: boolean;
  href?: string;
  /** Empty unless the lesson is open. */
  modes: PlanMode[];
  /** Learning objectives of the lesson from the curriculum; empty when none are written yet. */
  objectives: PlanObjective[];
}
export interface PlanTopic { id: string; title: string; lessons: PlanLesson[] }
export interface UnitPlan { topics: PlanTopic[]; openCount: number; lessonCount: number }

/**
 * The lessons this build actually opens: the live build holds back sample and placeholder (labeled) lessons, the same
 * gate as lessonIsHeldBack, so a plan never links to a page the build serves as coming soon.
 */
export function lessonsOpenOnBuild(lessons: readonly CatalogLesson[], env: BuildEnv): CatalogLesson[] {
  return draftsAllowed(env) ? [...lessons] : lessons.filter((lesson) => !lesson.labeled);
}

/** Library summary line. Coming soon counts only planned blocks that are not open on this build. */
export function curriculumSummary(units: readonly MapUnit[], open: readonly CatalogLesson[]): string {
  const planned = units.flatMap((unit) => unit.topics.flatMap((topic) => topic.lessons.map((lesson) => lesson.lesson_id)));
  const opened = new Set(open.map((lesson) => lesson.curriculumId).filter((id): id is string => !!id));
  const comingSoon = planned.filter((id) => !opened.has(id)).length;
  return `${units.length} planned units · ${comingSoon} ${comingSoon === 1 ? 'lesson' : 'lessons'} coming soon.`;
}

const MODE_LABELS: ReadonlyMap<string, string> = new Map(studyModes.map((mode) => [mode.id, sentenceCase(mode.name)]));

/** A mode with no label in src/config/modes.ts is left out rather than shown under an invented name. */
export function buildUnitPlan(
  unit: MapUnit,
  catalogLessons: readonly CatalogLesson[],
  objectives: ReadonlyMap<string, readonly PlanObjective[]> = new Map(),
): UnitPlan {
  const open = new Map<string, CatalogLesson>();
  for (const lesson of catalogLessons) {
    if (lesson.curriculumId && !open.has(lesson.curriculumId)) open.set(lesson.curriculumId, lesson);
  }
  let openCount = 0;
  let lessonCount = 0;
  const topics = unit.topics.map((topic, topicIndex): PlanTopic => ({
    id: topic.id,
    title: topic.title,
    lessons: topic.lessons.map((lesson, lessonIndex): PlanLesson => {
      lessonCount += 1;
      const found = open.get(lesson.lesson_id);
      const lessonObjectives = [...(objectives.get(lesson.lesson_id) ?? [])];
      const number = `${topicIndex + 1}.${lessonIndex + 1}`;
      if (!found) return { number, title: lesson.title, open: false, modes: [], objectives: lessonObjectives };
      openCount += 1;
      const modes: PlanMode[] = [];
      for (const mode of found.modes) {
        const label = MODE_LABELS.get(mode.id);
        if (label) modes.push({ id: mode.id, href: mode.href, label });
      }
      return { number, title: lesson.title, open: true, href: found.href, modes, objectives: lessonObjectives };
    }),
  }));
  return { topics, openCount, lessonCount };
}
